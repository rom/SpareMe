// Package server serves the SpareMe web client and its JSON API.
package server

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"mime"
	"net"
	"net/http"
	"net/netip"
	"path"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/rom/spareme/internal/config"
	"github.com/rom/spareme/internal/game"
	"github.com/rom/spareme/internal/store"
)

// Version is set at build time.
var Version = "dev"

// Server is the HTTP application.
type Server struct {
	cfg     config.Config
	log     *slog.Logger
	static  fs.FS
	store   *store.Store
	games   *games
	limiter *limiter
	proxies []netip.Prefix
	csp     string
	mux     *http.ServeMux
	gz      sync.Map // compressed files by ETag
	now     func() time.Time
}

// New builds the server.
func New(cfg config.Config, static fs.FS, st *store.Store, log *slog.Logger) (*Server, error) {
	proxies, err := cfg.ProxyPrefixes()
	if err != nil {
		return nil, err
	}
	s := &Server{cfg: cfg, log: log, static: static, store: st, proxies: proxies,
		games:   newGames(cfg.MaxGames, cfg.MaxGamesIP, cfg.GameTTL.Duration),
		limiter: newLimiter(cfg.RateLimit, cfg.RateLimit*4), now: time.Now}
	fa := strings.TrimSpace(cfg.FrameAncestors)
	if fa == "" {
		fa = "'none'"
	}
	s.csp = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' data: blob:; " +
		"font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; " +
		"form-action 'self'; frame-ancestors " + fa
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		io.WriteString(w, "ok\n")
	})
	mux.HandleFunc("GET /api/info", s.api(s.handleInfo))
	mux.HandleFunc("GET /api/scores", s.api(s.handleScores))
	mux.HandleFunc("POST /api/scores", s.api(s.handleSubmit))
	mux.HandleFunc("GET /api/profile", s.api(s.handleProfile))
	mux.HandleFunc("POST /api/games", s.api(s.handleCreate))
	mux.HandleFunc("POST /api/games/{id}/finish", s.api(s.handleFinish))
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeErr(w, http.StatusNotFound, "no such API")
	})
	mux.HandleFunc("/", s.handleStatic)
	s.mux = mux
	return s, nil
}

// Handler returns the root handler with the security middleware.
func (s *Server) Handler() http.Handler {
	return s.securityHeaders(s.mux)
}

// Janitor drops idle games until stop is closed.
func (s *Server) Janitor(stop <-chan struct{}) {
	t := time.NewTicker(time.Minute)
	defer t.Stop()
	for {
		select {
		case <-stop:
			return
		case <-t.C:
			s.games.sweep()
			s.limiter.sweep()
		}
	}
}

// Shutdown is called once the listeners are closed. Everything is written
// when a game ends, so there is nothing to flush.
func (s *Server) Shutdown() {
	s.log.Info("games dropped at shutdown", "count", s.games.count())
}

func (s *Server) securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", s.csp)
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Cross-Origin-Resource-Policy", "same-origin")
		h.Set("Cross-Origin-Opener-Policy", "same-origin")
		h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=(), fullscreen=(self), gamepad=(self), autoplay=(self)")
		if s.cfg.TLS() {
			h.Set("Strict-Transport-Security", "max-age=31536000")
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodPost {
			writeErr(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// clientIP returns the address of the client, honouring X-Forwarded-For
// only from trusted proxies.
func (s *Server) clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	addr, err := netip.ParseAddr(host)
	if err != nil {
		return host
	}
	addr = addr.Unmap()
	trusted := func(a netip.Addr) bool {
		for _, p := range s.proxies {
			if p.Contains(a) {
				return true
			}
		}
		return false
	}
	if !trusted(addr) {
		return addr.String()
	}
	// walk X-Forwarded-For from the right, skipping trusted proxies
	parts := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
	for i := len(parts) - 1; i >= 0; i-- {
		a, err := netip.ParseAddr(strings.TrimSpace(parts[i]))
		if err != nil {
			break
		}
		a = a.Unmap()
		if !trusted(a) {
			return a.String()
		}
		addr = a
	}
	return addr.String()
}

type apiFunc func(w http.ResponseWriter, r *http.Request) (any, error)

type httpError struct {
	code int
	msg  string
}

func (e *httpError) Error() string { return e.msg }

func badRequest(format string, a ...any) error {
	return &httpError{http.StatusBadRequest, fmt.Sprintf(format, a...)}
}

// api wraps a JSON handler with rate limiting, CSRF checks and errors.
func (s *Server) api(fn apiFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		ip := s.clientIP(r)
		if !s.limiter.allow(ip) {
			w.Header().Set("Retry-After", "1")
			writeErr(w, http.StatusTooManyRequests, "slow down")
			return
		}
		if r.Method == http.MethodPost {
			ct, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
			if ct != "application/json" {
				writeErr(w, http.StatusUnsupportedMediaType, "JSON expected")
				return
			}
			if !sameOrigin(r) {
				writeErr(w, http.StatusForbidden, "cross-origin request refused")
				return
			}
			r.Body = http.MaxBytesReader(w, r.Body, 16<<10)
		}
		v, err := fn(w, r)
		if err != nil {
			var he *httpError
			switch {
			case errors.As(err, &he):
				writeErr(w, he.code, he.msg)
			case errors.Is(err, errTooMany):
				writeErr(w, http.StatusServiceUnavailable, err.Error())
			default:
				s.log.Error("api", "path", r.URL.Path, "err", err)
				writeErr(w, http.StatusInternalServerError, "internal error")
			}
			return
		}
		writeJSON(w, http.StatusOK, v)
	}
}

// sameOrigin rejects browser requests sent from other sites.
func sameOrigin(r *http.Request) bool {
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" && site != "none" {
		return false
	}
	o := r.Header.Get("Origin")
	if o == "" || o == "null" {
		return o == ""
	}
	i := strings.Index(o, "://")
	return i >= 0 && strings.EqualFold(o[i+3:], r.Host)
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	enc := json.NewEncoder(w)
	_ = enc.Encode(v)
}

func writeErr(w http.ResponseWriter, code int, msg string) {
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, code, map[string]string{"error": msg})
}

func decode(r *http.Request, v any) error {
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return badRequest("bad request: %v", err)
	}
	return nil
}

// ---------------------------------------------------------------------------
// static files

func (s *Server) handleStatic(w http.ResponseWriter, r *http.Request) {
	p := path.Clean("/" + r.URL.Path)
	if p == "/" {
		p = "/index.html"
	}
	name := strings.TrimPrefix(p, "/")
	st, err := fs.Stat(s.static, name)
	if err != nil || st.IsDir() {
		http.NotFound(w, r)
		return
	}
	b, err := fs.ReadFile(s.static, name)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	ext := path.Ext(name)
	ct := mime.TypeByExtension(ext)
	switch ext {
	case ".js":
		ct = "text/javascript; charset=utf-8"
	case ".webmanifest":
		ct = "application/manifest+json"
	case ".woff2":
		ct = "font/woff2"
	case ".svg":
		ct = "image/svg+xml"
	case ".html":
		ct = "text/html; charset=utf-8"
	case ".css":
		ct = "text/css; charset=utf-8"
	case ".webp":
		ct = "image/webp"
	case ".bin":
		ct = "application/octet-stream"
	}
	if ct == "" {
		ct = "application/octet-stream"
	}
	w.Header().Set("Content-Type", ct)
	if strings.HasPrefix(name, "fonts/") || strings.HasPrefix(name, "vendor/") {
		w.Header().Set("Cache-Control", "public, max-age=604800")
	} else {
		w.Header().Set("Cache-Control", "no-cache")
	}
	etag := fmt.Sprintf("\"%x-%x\"", len(b), fnv(b))
	w.Header().Set("ETag", etag)
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	w.Header().Add("Vary", "Accept-Encoding")
	if packable(ext) && len(b) > 1400 && strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
		b = s.packed(etag, b)
		w.Header().Set("Content-Encoding", "gzip")
	}
	w.Header().Set("Content-Length", strconv.Itoa(len(b)))
	if r.Method == http.MethodHead {
		return
	}
	_, _ = w.Write(b)
}

// packable tells which files shrink: the physics engine goes from 4.3 to
// 1.5 MB, the models by a third. Images and fonts are compressed already.
func packable(ext string) bool {
	switch ext {
	case ".js", ".css", ".html", ".svg", ".webmanifest", ".bin":
		return true
	}
	return false
}

// packed returns the compressed file, compressing it the first time only.
func (s *Server) packed(etag string, b []byte) []byte {
	if v, ok := s.gz.Load(etag); ok {
		return v.([]byte)
	}
	var buf bytes.Buffer
	zw, _ := gzip.NewWriterLevel(&buf, gzip.BestCompression)
	_, _ = zw.Write(b)
	_ = zw.Close()
	s.gz.Store(etag, buf.Bytes())
	return buf.Bytes()
}

func fnv(b []byte) uint64 {
	h := uint64(14695981039346656037)
	for _, c := range b {
		h ^= uint64(c)
		h *= 1099511628211
	}
	return h
}

// ---------------------------------------------------------------------------
// API

func (s *Server) handleInfo(w http.ResponseWriter, r *http.Request) (any, error) {
	c := s.cfg
	return map[string]any{
		"title": c.Title, "version": Version, "exitUrl": c.ExitURL, "topN": c.TopN,
		"defaults": map[string]any{
			"rules": c.DefaultRules, "alley": c.DefaultAlley, "difficulty": c.DefaultDifficulty,
			"length": c.DefaultLength, "theme": c.DefaultTheme, "demoSeconds": c.DemoSeconds,
		},
	}, nil
}

func (s *Server) handleScores(w http.ResponseWriter, r *http.Request) (any, error) {
	d := r.URL.Query().Get("difficulty")
	if d == "" {
		d = "all"
	}
	if _, err := game.FindDifficulty(d); err != nil && d != "all" {
		return nil, badRequest("unknown difficulty")
	}
	n := s.cfg.TopN
	if v, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil && v > 0 && v <= s.cfg.MaxScores {
		n = v
	}
	return map[string]any{"difficulty": d, "entries": s.store.Top(d, n)}, nil
}

func playerInfo(p store.Profile) map[string]any {
	l := store.Level(p.XP)
	solo := p.Solo
	if solo == nil {
		solo = map[string]map[int]store.Best{}
	}
	return map[string]any{"name": p.Name, "xp": p.XP, "level": l, "title": store.Title(l),
		"levelXp": store.LevelXP(l), "nextXp": store.LevelXP(l + 1), "games": p.Games, "wins": p.Wins,
		"cups": p.Cups, "strikes": p.Strikes, "bestScore": p.BestScore, "best": p.Best, "solo": solo}
}

func (s *Server) handleProfile(w http.ResponseWriter, r *http.Request) (any, error) {
	name, err := store.CleanName(r.URL.Query().Get("name"))
	if err != nil {
		return nil, badRequest("%s", err.Error())
	}
	return playerInfo(s.store.Profile(name)), nil
}

func (s *Server) handleCreate(w http.ResponseWriter, r *http.Request) (any, error) {
	var su game.Setup
	if err := decode(r, &su); err != nil {
		return nil, err
	}
	name, err := store.CleanName(su.Name)
	if err != nil {
		return nil, badRequest("%s", err.Error())
	}
	su.Name = name
	if err := su.Validate(); err != nil {
		return nil, badRequest("%s", err.Error())
	}
	if su.Mode == "solo" && su.Level > 1 {
		// a level must have been unlocked by clearing the one before
		if p := s.store.Profile(name); p.Solo[su.Difficulty][su.Level-1].Stars < 1 {
			return nil, &httpError{http.StatusForbidden, fmt.Sprintf("level %d is still locked", su.Level)}
		}
	}
	id, err := s.games.create(su, s.clientIP(r))
	if err != nil {
		return nil, err
	}
	s.log.Info("game started", "mode", su.Mode, "rules", su.Rules, "alley", su.Alley, "difficulty", su.Difficulty, "level", su.Level)
	return map[string]any{"id": id, "player": playerInfo(s.store.Profile(name))}, nil
}

func (s *Server) lookup(r *http.Request, id string) (*liveGame, error) {
	if len(id) != 32 {
		return nil, &httpError{http.StatusNotFound, "no such game"}
	}
	g := s.games.get(id)
	if g == nil {
		return nil, &httpError{http.StatusNotFound, "this game has ended or expired"}
	}
	if g.owner != s.clientIP(r) {
		return nil, &httpError{http.StatusNotFound, "no such game"}
	}
	return g, nil
}

// handleFinish scores a finished game and credits the player.
func (s *Server) handleFinish(w http.ResponseWriter, r *http.Request) (any, error) {
	var rep game.Report
	if err := decode(r, &rep); err != nil {
		return nil, err
	}
	g, err := s.lookup(r, r.PathValue("id"))
	if err != nil {
		return nil, err
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.result != nil {
		return nil, &httpError{http.StatusConflict, "this game is already over"}
	}
	res, err := game.Finish(g.setup, rep, s.now().Sub(g.started), time.Duration(s.cfg.MinThrowSeconds*float64(time.Second)))
	if err != nil {
		s.log.Warn("report rejected", "ip", s.clientIP(r), "err", err)
		return nil, &httpError{http.StatusUnprocessableEntity, err.Error()}
	}
	g.result = &res
	su := g.setup
	before := s.store.Profile(su.Name)
	record := false
	p, err := s.store.Update(su.Name, func(p *store.Profile) {
		p.Games++
		p.XP += res.Points/5 + 5
		p.Strikes += strikes(su, rep)
		if res.Won {
			p.Wins++
			if su.Mode == "cup" {
				p.Cups++
			}
		}
		if su.Mode == "solo" {
			if p.Solo[su.Difficulty] == nil {
				p.Solo[su.Difficulty] = map[int]store.Best{}
			}
			b := p.Solo[su.Difficulty][su.Level]
			record = res.Points > b.Points
			if res.Stars > 0 {
				p.Solo[su.Difficulty][su.Level] = store.Best{Stars: max(b.Stars, res.Stars), Points: max(b.Points, res.Points)}
			}
		} else if su.Mode == "quick" {
			rules, _ := game.FindRules(su.Rules)
			key := fmt.Sprintf("%s-%d", su.Rules, su.Length)
			if b, ok := p.Best[key]; !ok || (rules.Low && res.Total < b) || (!rules.Low && res.Total > b) {
				p.Best[key] = res.Total
				record = ok
			}
		}
	})
	if err != nil {
		return nil, err
	}
	return map[string]any{"result": res, "record": record, "levelUp": store.Level(p.XP) > store.Level(before.XP), "player": playerInfo(p)}, nil
}

func strikes(su game.Setup, rep game.Report) (n int) {
	r, err := game.FindRules(su.Rules)
	if err != nil {
		return 0
	}
	for _, list := range rep.Rounds {
		for _, x := range list {
			if x.Points == r.Full {
				n++
			}
		}
	}
	return n
}

// handleSubmit records a finished game in the top list. The arcade
// launcher watches POSTs to this path to learn that a round ended. The
// client's "score" and "difficulty" are informational: the server uses
// its own.
func (s *Server) handleSubmit(w http.ResponseWriter, r *http.Request) (any, error) {
	var req struct {
		Game       string `json:"game"`
		Name       string `json:"name"`
		Score      int64  `json:"score"`
		Difficulty string `json:"difficulty"`
	}
	if err := decode(r, &req); err != nil {
		return nil, err
	}
	g, err := s.lookup(r, req.Game)
	if err != nil {
		return nil, err
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.result == nil {
		return nil, &httpError{http.StatusConflict, "the game is not over"}
	}
	if g.submitted {
		return nil, &httpError{http.StatusConflict, "this score was already submitted"}
	}
	g.submitted = true
	su, res := g.setup, g.result
	e := store.Entry{Name: su.Name, Score: res.Points, Date: s.now().UTC(), Difficulty: su.Difficulty, Mode: su.Mode, Rules: su.Rules,
		Alley: su.Alley, Bowler: su.Bowler, Total: res.Total, Won: res.Won}
	if su.Mode == "solo" {
		p := s.store.Profile(su.Name)
		e.Stars, e.Score = p.SoloTotal(su.Difficulty)
		e.Rules, e.Alley, e.Total, e.Won = "", "", 0, false
	}
	prof, err := s.store.Update(su.Name, func(p *store.Profile) { p.BestScore = max(p.BestScore, e.Score) })
	if err != nil {
		return nil, err
	}
	e.Level = store.Level(prof.XP)
	rank, overall := 0, 0
	if e.Score > 0 {
		if rank, err = s.store.Add(e); err != nil {
			return nil, err
		}
	}
	for i, x := range s.store.Top("all", s.cfg.TopN) {
		if x.Date.Equal(e.Date) && x.Name == e.Name && x.Score == e.Score {
			overall = i + 1
		}
	}
	s.log.Info("game finished", "mode", su.Mode, "rules", su.Rules, "total", res.Total, "score", e.Score, "rank", rank)
	return map[string]any{"rank": rank, "overallRank": overall, "entry": e, "player": playerInfo(prof)}, nil
}
