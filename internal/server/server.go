// Package server serves the SpareMe web client and its JSON API.
package server

import (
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
	matches *matches
	limiter *limiter
	proxies []netip.Prefix
	csp     string
	mux     *http.ServeMux
	now     func() time.Time
}

// New builds the server.
func New(cfg config.Config, static fs.FS, st *store.Store, log *slog.Logger) (*Server, error) {
	proxies, err := cfg.ProxyPrefixes()
	if err != nil {
		return nil, err
	}
	s := &Server{cfg: cfg, log: log, static: static, store: st, proxies: proxies,
		matches: newMatches(cfg.MaxMatches, cfg.MaxMatchesIP, cfg.MatchTTL.Duration),
		limiter: newLimiter(cfg.RateLimit, cfg.RateLimit*4), now: time.Now}
	fa := strings.TrimSpace(cfg.FrameAncestors)
	if fa == "" {
		fa = "'none'"
	}
	s.csp = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' data: blob:; " +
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
	mux.HandleFunc("POST /api/matches", s.api(s.handleCreate))
	mux.HandleFunc("POST /api/matches/{id}/frames", s.api(s.handleFrame))
	mux.HandleFunc("POST /api/matches/{id}/quit", s.api(s.handleQuit))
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

// Janitor drops idle matches until stop is closed.
func (s *Server) Janitor(stop <-chan struct{}) {
	t := time.NewTicker(time.Minute)
	defer t.Stop()
	for {
		select {
		case <-stop:
			return
		case <-t.C:
			s.matches.sweep()
			s.limiter.sweep()
		}
	}
}

// Shutdown is called once the listeners are closed. XP is credited frame
// by frame, so there is nothing to flush.
func (s *Server) Shutdown() {
	s.log.Info("matches dropped at shutdown", "count", s.matches.count())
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
	}
	if ct == "" {
		ct = "application/octet-stream"
	}
	w.Header().Set("Content-Type", ct)
	if strings.HasPrefix(name, "fonts/") {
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
	w.Header().Set("Content-Length", strconv.Itoa(len(b)))
	if r.Method == http.MethodHead {
		return
	}
	_, _ = w.Write(b)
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
			"rules": c.DefaultRules, "venue": c.DefaultVenue, "difficulty": c.DefaultDifficulty,
			"raceTo": c.DefaultRaceTo, "theme": c.DefaultTheme,
		},
		"rules": game.Rules, "venues": game.Venues, "difficulties": game.Difficulties,
		"opponents": game.Opponents, "tour": game.Tour,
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
	tour := p.Tour
	if tour == nil {
		tour = map[string]int{}
	}
	return map[string]any{"name": p.Name, "xp": p.XP, "level": l, "title": store.Title(l),
		"levelXp": store.LevelXP(l), "nextXp": store.LevelXP(l + 1), "matches": p.Matches, "matchesWon": p.MatchesWon,
		"framesPlayed": p.FramesPlayed, "framesWon": p.FramesWon, "ballsPotted": p.BallsPotted,
		"bestBreak": p.BestBreak, "bestScore": p.BestScore, "tour": tour}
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
	if su.Tour > 1 {
		// a tour level must have been unlocked by clearing the one before
		if p := s.store.Profile(name); p.Tour[su.Difficulty] < su.Tour-1 {
			return nil, &httpError{http.StatusForbidden, fmt.Sprintf("tour level %d is still locked", su.Tour)}
		}
	}
	id, _, err := s.matches.create(su, s.clientIP(r))
	if err != nil {
		return nil, err
	}
	s.log.Info("match started", "rules", su.Rules, "venue", su.Venue, "difficulty", su.Difficulty, "raceTo", su.RaceTo, "tour", su.Tour)
	return map[string]any{"id": id, "player": playerInfo(s.store.Profile(name))}, nil
}

func (s *Server) lookup(r *http.Request, id string) (*liveMatch, error) {
	if len(id) != 32 {
		return nil, &httpError{http.StatusNotFound, "no such match"}
	}
	lm := s.matches.get(id)
	if lm == nil {
		return nil, &httpError{http.StatusNotFound, "this match has ended or expired"}
	}
	if lm.owner != s.clientIP(r) {
		return nil, &httpError{http.StatusNotFound, "no such match"}
	}
	return lm, nil
}

func (s *Server) handleFrame(w http.ResponseWriter, r *http.Request) (any, error) {
	var rep game.FrameReport
	if err := decode(r, &rep); err != nil {
		return nil, err
	}
	lm, err := s.lookup(r, r.PathValue("id"))
	if err != nil {
		return nil, err
	}
	lm.mu.Lock()
	defer lm.mu.Unlock()
	m := lm.m
	f, err := m.AddFrame(rep, s.now(), time.Duration(s.cfg.MinFrameSeconds)*time.Second)
	switch {
	case errors.Is(err, game.ErrOver):
		return nil, &httpError{http.StatusConflict, err.Error()}
	case errors.Is(err, game.ErrImplausible):
		s.log.Warn("frame report rejected", "ip", s.clientIP(r), "err", err)
		return nil, &httpError{http.StatusUnprocessableEntity, err.Error()}
	case err != nil:
		return nil, err
	}
	before := s.store.Profile(m.Setup.Name)
	xp := f.XP + m.BonusXP
	p, err := s.store.Update(m.Setup.Name, func(p *store.Profile) {
		p.XP += xp
		p.FramesPlayed++
		p.BallsPotted += rep.Pots
		p.BestBreak = max(p.BestBreak, rep.BestBreak)
		if rep.Winner == 0 {
			p.FramesWon++
		}
		if m.Over {
			p.Matches++
			if m.PlayerWon() {
				p.MatchesWon++
				if m.Setup.Tour > p.Tour[m.Setup.Difficulty] {
					p.Tour[m.Setup.Difficulty] = m.Setup.Tour
				}
			}
		}
	})
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"frame": len(m.Frames), "won": m.Won, "lost": m.Lost, "matchOver": m.Over, "matchWon": m.PlayerWon(),
		"frameScore": f.Score, "matchScore": m.Score(), "xp": f.XP, "bonusXp": m.BonusXP,
		"levelUp": store.Level(p.XP) > store.Level(before.XP), "player": playerInfo(p),
	}, nil
}

func (s *Server) handleQuit(w http.ResponseWriter, r *http.Request) (any, error) {
	lm, err := s.lookup(r, r.PathValue("id"))
	if err != nil {
		return nil, err
	}
	lm.mu.Lock()
	lm.m.Quit = true
	lm.mu.Unlock()
	s.matches.drop(r.PathValue("id"))
	return map[string]any{"ok": true}, nil
}

// handleSubmit records a finished match in the top list. The arcade
// launcher watches POSTs to this path to learn that a round ended. The
// client's "score" is informational: the server uses its own.
func (s *Server) handleSubmit(w http.ResponseWriter, r *http.Request) (any, error) {
	var req struct {
		Match string `json:"match"`
		Name  string `json:"name"`
		Score int64  `json:"score"`
	}
	if err := decode(r, &req); err != nil {
		return nil, err
	}
	lm, err := s.lookup(r, req.Match)
	if err != nil {
		return nil, err
	}
	lm.mu.Lock()
	defer lm.mu.Unlock()
	m := lm.m
	if !m.Over {
		return nil, &httpError{http.StatusConflict, "the match is not over"}
	}
	if lm.submitted {
		return nil, &httpError{http.StatusConflict, "this score was already submitted"}
	}
	lm.submitted = true
	score := m.Score()
	prof, err := s.store.Update(m.Setup.Name, func(p *store.Profile) { p.BestScore = max(p.BestScore, score) })
	if err != nil {
		return nil, err
	}
	result := "lost"
	if m.PlayerWon() {
		result = "won"
	}
	e := store.Entry{Name: m.Setup.Name, Score: score, Date: s.now().UTC(), Difficulty: m.Setup.Difficulty, Rules: m.Setup.Rules,
		Venue: m.Setup.Venue, Opponent: m.Setup.Opponent, Result: result, Frames: fmt.Sprintf("%d-%d", m.Won, m.Lost),
		BestBreak: m.BestBreak(), Tour: m.Setup.Tour, Level: store.Level(prof.XP)}
	rank := 0
	if score > 0 {
		if rank, err = s.store.Add(e); err != nil {
			return nil, err
		}
	}
	overall := 0
	for i, x := range s.store.Top("all", s.cfg.TopN) {
		if x.Date.Equal(e.Date) && x.Name == e.Name && x.Score == e.Score {
			overall = i + 1
		}
	}
	s.log.Info("match finished", "result", result, "frames", e.Frames, "score", score, "rank", rank)
	return map[string]any{"rank": rank, "overallRank": overall, "entry": e, "player": playerInfo(prof)}, nil
}
