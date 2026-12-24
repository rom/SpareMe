// Package config loads the SpareMe server configuration from built-in
// defaults, an optional JSON file, SPAREME_* environment variables
// and command line flags, in that order of precedence (flags win).
package config

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/netip"
	"os"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"time"
)

// Config is the complete server configuration. Every field can be set in
// the JSON file (camelCase key), as an environment variable
// (SPAREME_UPPER_SNAKE) and as a flag (-kebab-case).
type Config struct {
	Listen string `json:"listen" help:"address to listen on (0.0.0.0 = all IPv4, :: = all)"`
	Port   int    `json:"port" help:"TCP port of the game"`

	DataDir   string `json:"dataDir" help:"directory for scores.json and profiles.json"`
	StaticDir string `json:"staticDir" help:"serve the web client from this directory instead of the embedded copy (development)"`

	TLSCert          string `json:"tlsCert" help:"TLS certificate (PEM, full chain); enables HTTPS together with tlsKey"`
	TLSKey           string `json:"tlsKey" help:"TLS private key (PEM)"`
	HTTPRedirectPort int    `json:"httpRedirectPort" help:"with TLS: plain HTTP port that redirects to HTTPS and serves ACME challenges (0 = off)"`
	ACMEWebroot      string `json:"acmeWebroot" help:"directory served at /.well-known/acme-challenge/ on the redirect port (certbot --webroot)"`

	TrustedProxies string `json:"trustedProxies" help:"comma separated CIDRs of reverse proxies whose X-Forwarded-For is trusted"`
	FrameAncestors string `json:"frameAncestors" help:"space separated origins allowed to frame the game (CSP frame-ancestors), e.g. the arcade launcher"`
	ExitURL        string `json:"exitUrl" help:"where the Exit button goes when the game is not running inside the arcade launcher (empty = hide)"`
	Title          string `json:"title" help:"name shown in the browser title"`

	LogLevel  string `json:"logLevel" help:"debug, info, warn or error"`
	LogFormat string `json:"logFormat" help:"text or json"`

	MaxMatches      int      `json:"maxMatches" help:"maximum number of matches kept in memory"`
	MaxMatchesIP    int      `json:"maxMatchesPerIp" help:"maximum number of live matches per client address"`
	MatchTTL        Duration `json:"matchTtl" help:"idle matches are dropped after this long"`
	MinFrameSeconds int      `json:"minFrameSeconds" help:"a frame won faster than this (server clock) is rejected as implausible"`
	RateLimit       float64  `json:"rateLimit" help:"API requests per second allowed per client address (burst = 4x)"`
	MaxScores       int      `json:"maxScores" help:"high score entries kept per difficulty"`
	TopN            int      `json:"topN" help:"entries in the top list"`
	MaxProfiles     int      `json:"maxProfiles" help:"player profiles (XP) kept"`

	DefaultRules      string `json:"defaultRules" help:"preselected rules: 8ball, 9ball, 10ball, uk8ball, snooker or snooker6"`
	DefaultVenue      string `json:"defaultVenue" help:"preselected venue: pub, cellar, poolhall, beach, riverboat, club, vegas or penthouse"`
	DefaultDifficulty string `json:"defaultDifficulty" help:"superEasy, easy, normal, hard, superHard or insane"`
	DefaultRaceTo     int    `json:"defaultRaceTo" help:"preselected match length: frames needed to win (1-9)"`
	DefaultTheme      string `json:"defaultTheme" help:"UI theme for new players: classic, neon, gold, ice, crimson, emerald, paper or contrast"`

	Sandbox       bool   `json:"sandbox" help:"confine the process (master switch for the options below)"`
	SandboxStrict bool   `json:"sandboxStrict" help:"refuse to start if any sandbox mechanism cannot be applied"`
	Landlock      bool   `json:"landlock" help:"restrict file system and network access with Landlock"`
	Seccomp       bool   `json:"seccomp" help:"install a seccomp filter against dangerous system calls"`
	DropCaps      bool   `json:"dropCaps" help:"drop all Linux capabilities after the listeners are open"`
	NoNewPrivs    bool   `json:"noNewPrivs" help:"set no_new_privs"`
	User          string `json:"user" help:"when started as root: switch to this user after opening the listeners"`
	Group         string `json:"group" help:"group for -user (default: the user's primary group)"`
}

// Duration is a time.Duration that reads "30m" style strings in JSON.
type Duration struct{ time.Duration }

// MarshalJSON writes the duration as a string.
func (d Duration) MarshalJSON() ([]byte, error) { return json.Marshal(d.String()) }

// UnmarshalJSON accepts "90m" or a number of seconds.
func (d *Duration) UnmarshalJSON(b []byte) error {
	var s string
	if err := json.Unmarshal(b, &s); err == nil {
		v, err := time.ParseDuration(s)
		d.Duration = v
		return err
	}
	var n float64
	if err := json.Unmarshal(b, &n); err != nil {
		return errors.New("duration must be a string like \"90m\" or seconds")
	}
	d.Duration = time.Duration(n * float64(time.Second))
	return nil
}

// String implements flag.Value.
func (d *Duration) String() string { return d.Duration.String() }

// Set implements flag.Value.
func (d *Duration) Set(s string) error {
	v, err := time.ParseDuration(s)
	d.Duration = v
	return err
}

// Default returns the built-in defaults.
func Default() Config {
	return Config{
		Listen: "0.0.0.0", Port: 8300, DataDir: "data", Title: "SpareMe",
		FrameAncestors: "'self'",
		LogLevel:       "info", LogFormat: "text",
		MaxMatches: 1000, MaxMatchesIP: 8, MatchTTL: Duration{3 * time.Hour}, MinFrameSeconds: 4, RateLimit: 20,
		MaxScores: 100, TopN: 10, MaxProfiles: 5000,
		DefaultRules: "8ball", DefaultVenue: "pub", DefaultDifficulty: "normal", DefaultRaceTo: 3, DefaultTheme: "classic",
		Sandbox: true, Landlock: true, Seccomp: true, DropCaps: true, NoNewPrivs: true,
	}
}

// Options describe how Load was called.
type Options struct {
	CheckOnly   bool
	PrintConfig bool
	Version     bool
	ConfigPath  string
}

// kebab converts "maxGamesPerIp" to "max-games-per-ip".
func kebab(s string) string {
	var b strings.Builder
	for i, r := range s {
		if r >= 'A' && r <= 'Z' {
			if i > 0 {
				b.WriteByte('-')
			}
			b.WriteRune(r + 'a' - 'A')
		} else {
			b.WriteRune(r)
		}
	}
	return b.String()
}

type field struct {
	key  string // json key
	help string
	v    reflect.Value
}

func fields(c *Config) []field {
	rv := reflect.ValueOf(c).Elem()
	rt := rv.Type()
	var out []field
	for i := 0; i < rt.NumField(); i++ {
		f := rt.Field(i)
		out = append(out, field{key: strings.Split(f.Tag.Get("json"), ",")[0], help: f.Tag.Get("help"), v: rv.Field(i)})
	}
	return out
}

// EnvName is the environment variable for a JSON key.
func EnvName(key string) string {
	return "SPAREME_" + strings.ToUpper(strings.ReplaceAll(kebab(key), "-", "_"))
}

func setString(v reflect.Value, s string) error {
	switch p := v.Addr().Interface().(type) {
	case *string:
		*p = s
	case *int:
		n, err := strconv.Atoi(s)
		if err != nil {
			return err
		}
		*p = n
	case *int64:
		n, err := strconv.ParseInt(s, 10, 64)
		if err != nil {
			return err
		}
		*p = n
	case *float64:
		n, err := strconv.ParseFloat(s, 64)
		if err != nil {
			return err
		}
		*p = n
	case *bool:
		b, err := strconv.ParseBool(s)
		if err != nil {
			return err
		}
		*p = b
	case *Duration:
		return p.Set(s)
	default:
		return fmt.Errorf("unsupported type %T", p)
	}
	return nil
}

// Load builds the configuration from args (without the program name) and
// the environment.
func Load(args []string, env func(string) (string, bool), stderr io.Writer) (Config, Options, error) {
	cfg := Default()
	var opt Options

	fs := flag.NewFlagSet("spareme", flag.ContinueOnError)
	fs.SetOutput(stderr)
	fs.StringVar(&opt.ConfigPath, "config", "", "JSON configuration file")
	fs.BoolVar(&opt.CheckOnly, "check-config", false, "validate the configuration and exit")
	fs.BoolVar(&opt.PrintConfig, "print-config", false, "print the effective configuration as JSON and exit")
	fs.BoolVar(&opt.Version, "version", false, "print the version and exit")

	// Flags write into a scratch copy so that we can apply them last.
	var flagCfg Config = cfg
	flagFields := fields(&flagCfg)
	for _, f := range flagFields {
		name := kebab(f.key)
		help := f.help + " (env " + EnvName(f.key) + ")"
		switch p := f.v.Addr().Interface().(type) {
		case *string:
			fs.StringVar(p, name, *p, help)
		case *int:
			fs.IntVar(p, name, *p, help)
		case *int64:
			fs.Int64Var(p, name, *p, help)
		case *float64:
			fs.Float64Var(p, name, *p, help)
		case *bool:
			fs.BoolVar(p, name, *p, help)
		case *Duration:
			fs.Var(p, name, help)
		}
	}
	fs.Usage = func() {
		fmt.Fprintf(fs.Output(), "Usage: spareme [flags]\n\nSettings are read from the defaults, then -config FILE (JSON), then\nSPAREME_* environment variables, then flags.\n\n")
		fs.PrintDefaults()
	}
	if err := fs.Parse(args); err != nil {
		return cfg, opt, err
	}
	if fs.NArg() > 0 {
		return cfg, opt, fmt.Errorf("unexpected argument %q", fs.Arg(0))
	}
	if opt.ConfigPath == "" {
		if v, ok := env("SPAREME_CONFIG"); ok {
			opt.ConfigPath = v
		}
	}

	// 1. file
	if opt.ConfigPath != "" {
		b, err := os.ReadFile(opt.ConfigPath)
		if err != nil {
			return cfg, opt, err
		}
		dec := json.NewDecoder(bytes.NewReader(stripComments(b)))
		dec.DisallowUnknownFields()
		if err := dec.Decode(&cfg); err != nil {
			return cfg, opt, fmt.Errorf("%s: %w", opt.ConfigPath, err)
		}
	}
	// 2. environment
	for _, f := range fields(&cfg) {
		if v, ok := env(EnvName(f.key)); ok {
			if err := setString(f.v, v); err != nil {
				return cfg, opt, fmt.Errorf("%s: %w", EnvName(f.key), err)
			}
		}
	}
	// 3. flags that were given explicitly
	set := map[string]bool{}
	fs.Visit(func(f *flag.Flag) { set[f.Name] = true })
	dst := fields(&cfg)
	for i, f := range flagFields {
		if set[kebab(f.key)] {
			dst[i].v.Set(f.v)
		}
	}
	return cfg, opt, cfg.Validate()
}

// stripComments removes // line comments outside strings, so the example
// configuration can be documented.
func stripComments(b []byte) []byte {
	var out []byte
	inStr, esc := false, false
	for i := 0; i < len(b); i++ {
		c := b[i]
		if inStr {
			out = append(out, c)
			switch {
			case esc:
				esc = false
			case c == '\\':
				esc = true
			case c == '"':
				inStr = false
			}
			continue
		}
		if c == '"' {
			inStr = true
		}
		if c == '/' && i+1 < len(b) && b[i+1] == '/' {
			for i < len(b) && b[i] != '\n' {
				i++
			}
			out = append(out, '\n')
			continue
		}
		out = append(out, c)
	}
	return out
}

var (
	// Rules, Venues, Difficulties and Themes mirror internal/game and the
	// web client; a test checks that they agree.
	Rules        = []string{"8ball", "9ball", "10ball", "uk8ball", "snooker", "snooker6"}
	Venues       = []string{"pub", "cellar", "poolhall", "beach", "riverboat", "club", "vegas", "penthouse"}
	Difficulties = []string{"superEasy", "easy", "normal", "hard", "superHard", "insane"}
	Themes       = []string{"classic", "neon", "gold", "ice", "crimson", "emerald", "paper", "contrast"}
)

func oneOf(name, v string, list []string) error {
	for _, x := range list {
		if x == v {
			return nil
		}
	}
	return fmt.Errorf("%s must be one of %s, not %q", name, strings.Join(list, ", "), v)
}

// Validate checks the configuration.
func (c *Config) Validate() error {
	var errs []error
	add := func(err error) {
		if err != nil {
			errs = append(errs, err)
		}
	}
	if c.Port < 1 || c.Port > 65535 {
		add(errors.New("port must be 1-65535"))
	}
	if c.Listen != "" && net.ParseIP(c.Listen) == nil && c.Listen != "localhost" {
		add(fmt.Errorf("listen must be an IP address, not %q", c.Listen))
	}
	if (c.TLSCert == "") != (c.TLSKey == "") {
		add(errors.New("tlsCert and tlsKey must be given together"))
	}
	if c.HTTPRedirectPort < 0 || c.HTTPRedirectPort > 65535 || (c.HTTPRedirectPort != 0 && c.HTTPRedirectPort == c.Port) {
		add(errors.New("httpRedirectPort must be 0 or a different port"))
	}
	if c.HTTPRedirectPort != 0 && c.TLSCert == "" {
		add(errors.New("httpRedirectPort needs TLS"))
	}
	if c.DataDir == "" {
		add(errors.New("dataDir must be set"))
	}
	if _, err := c.ProxyPrefixes(); err != nil {
		add(err)
	}
	for _, o := range strings.Fields(c.FrameAncestors) {
		if strings.ContainsAny(o, ";,\"") {
			add(fmt.Errorf("frameAncestors: bad source %q", o))
		}
	}
	if c.ExitURL != "" && !strings.HasPrefix(c.ExitURL, "https://") && !strings.HasPrefix(c.ExitURL, "http://") && !strings.HasPrefix(c.ExitURL, "/") {
		add(errors.New("exitUrl must be an http(s) URL or an absolute path"))
	}
	if c.LogLevel != "debug" && c.LogLevel != "info" && c.LogLevel != "warn" && c.LogLevel != "error" {
		add(errors.New("logLevel must be debug, info, warn or error"))
	}
	if c.LogFormat != "text" && c.LogFormat != "json" {
		add(errors.New("logFormat must be text or json"))
	}
	if c.MaxMatches < 1 || c.MaxMatchesIP < 1 || c.MatchTTL.Duration < time.Minute {
		add(errors.New("maxMatches and maxMatchesPerIp must be >= 1, matchTtl >= 1m"))
	}
	if c.MinFrameSeconds < 0 || c.MinFrameSeconds > 600 {
		add(errors.New("minFrameSeconds must be 0-600"))
	}
	if c.RateLimit <= 0 {
		add(errors.New("rateLimit must be > 0"))
	}
	if c.MaxScores < 1 || c.TopN < 1 || c.TopN > c.MaxScores || c.MaxProfiles < 1 {
		add(errors.New("maxScores, topN (<= maxScores) and maxProfiles must be >= 1"))
	}
	add(oneOf("defaultRules", c.DefaultRules, Rules))
	add(oneOf("defaultVenue", c.DefaultVenue, Venues))
	add(oneOf("defaultDifficulty", c.DefaultDifficulty, Difficulties))
	add(oneOf("defaultTheme", c.DefaultTheme, Themes))
	if c.DefaultRaceTo < 1 || c.DefaultRaceTo > 9 {
		add(errors.New("defaultRaceTo must be 1-9"))
	}
	if c.Title == "" || len(c.Title) > 64 {
		add(errors.New("title must be 1-64 characters"))
	}
	if c.Group != "" && c.User == "" {
		add(errors.New("group needs user"))
	}
	return errors.Join(errs...)
}

// ProxyPrefixes parses TrustedProxies.
func (c *Config) ProxyPrefixes() ([]netip.Prefix, error) {
	var out []netip.Prefix
	for _, s := range strings.FieldsFunc(c.TrustedProxies, func(r rune) bool { return r == ',' || r == ' ' }) {
		if !strings.Contains(s, "/") {
			a, err := netip.ParseAddr(s)
			if err != nil {
				return nil, fmt.Errorf("trustedProxies: %w", err)
			}
			out = append(out, netip.PrefixFrom(a, a.BitLen()))
			continue
		}
		p, err := netip.ParsePrefix(s)
		if err != nil {
			return nil, fmt.Errorf("trustedProxies: %w", err)
		}
		out = append(out, p.Masked())
	}
	return out, nil
}

// TLS reports whether HTTPS is configured.
func (c *Config) TLS() bool { return c.TLSCert != "" }

// Keys lists all configuration keys with their help, for documentation.
func Keys() []string {
	c := Default()
	var out []string
	for _, f := range fields(&c) {
		out = append(out, fmt.Sprintf("%s\t-%s\t%s\t%s", f.key, kebab(f.key), EnvName(f.key), f.help))
	}
	sort.Strings(out)
	return out
}
