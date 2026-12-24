package server

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/rom/spareme/internal/config"
	"github.com/rom/spareme/internal/store"
)

type testEnv struct {
	ts  *httptest.Server
	srv *Server
	now time.Time
}

func newTestServer(t *testing.T) *testEnv {
	t.Helper()
	cfg := config.Default()
	cfg.DataDir = t.TempDir()
	cfg.RateLimit = 10000
	st, err := store.Open(cfg.DataDir, cfg.MaxScores, cfg.MaxProfiles)
	if err != nil {
		t.Fatal(err)
	}
	static := fstest.MapFS{"index.html": {Data: []byte("<!DOCTYPE html><title>t</title>")}, "js/main.js": {Data: []byte("1")}}
	s, err := New(cfg, static, st, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	env := &testEnv{srv: s, now: time.Now()}
	s.now = func() time.Time { return env.now }
	env.ts = httptest.NewServer(s.Handler())
	t.Cleanup(env.ts.Close)
	return env
}

func (e *testEnv) post(t *testing.T, path string, body any) (int, map[string]any) {
	t.Helper()
	b, _ := json.Marshal(body)
	req, _ := http.NewRequest("POST", e.ts.URL+path, bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var out map[string]any
	_ = json.NewDecoder(res.Body).Decode(&out)
	return res.StatusCode, out
}

func (e *testEnv) get(t *testing.T, path string) (int, map[string]any, http.Header) {
	t.Helper()
	res, err := http.Get(e.ts.URL + path)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var out map[string]any
	_ = json.NewDecoder(res.Body).Decode(&out)
	return res.StatusCode, out, res.Header
}

func TestHealthAndHeaders(t *testing.T) {
	e := newTestServer(t)
	res, err := http.Get(e.ts.URL + "/healthz")
	if err != nil || res.StatusCode != 200 {
		t.Fatal(err, res)
	}
	res, _ = http.Get(e.ts.URL + "/")
	csp := res.Header.Get("Content-Security-Policy")
	if !strings.Contains(csp, "script-src 'self'") || !strings.Contains(csp, "frame-ancestors 'self'") {
		t.Errorf("csp %q", csp)
	}
	if res.Header.Get("X-Content-Type-Options") != "nosniff" {
		t.Error("nosniff missing")
	}
	if ct := res.Header.Get("Content-Type"); !strings.HasPrefix(ct, "text/html") {
		t.Errorf("index content type %q", ct)
	}
	res, _ = http.Get(e.ts.URL + "/js/main.js")
	if ct := res.Header.Get("Content-Type"); !strings.HasPrefix(ct, "text/javascript") {
		t.Errorf("js content type %q", ct)
	}
	res, _ = http.Get(e.ts.URL + "/../../etc/passwd")
	if res.StatusCode != 404 {
		t.Errorf("traversal: %d", res.StatusCode)
	}
	req, _ := http.NewRequest("DELETE", e.ts.URL+"/", nil)
	res, _ = http.DefaultClient.Do(req)
	if res.StatusCode != 405 {
		t.Errorf("DELETE: %d", res.StatusCode)
	}
}

func TestInfo(t *testing.T) {
	e := newTestServer(t)
	code, info, _ := e.get(t, "/api/info")
	if code != 200 || info["title"] != "SpareMe" {
		t.Fatalf("%d %v", code, info)
	}
	if n := len(info["rules"].([]any)); n != 6 {
		t.Errorf("%d rule sets", n)
	}
	if n := len(info["difficulties"].([]any)); n != 6 {
		t.Errorf("%d difficulties", n)
	}
}

func setupBody(name string) map[string]any {
	return map[string]any{"name": name, "rules": "8ball", "venue": "vegas", "difficulty": "hard", "raceTo": 2, "opponent": "lou"}
}

func TestMatchToTopList(t *testing.T) {
	e := newTestServer(t)
	code, m := e.post(t, "/api/matches", setupBody("Ada"))
	if code != 200 {
		t.Fatalf("create: %d %v", code, m)
	}
	id := m["id"].(string)
	win := map[string]any{"winner": 0, "playerScore": 8, "cpuScore": 4, "pots": 7, "bestBreak": 5, "shots": 11, "durationMs": 200000}

	// too early: the server clock says the frame took no time
	code, out := e.post(t, "/api/matches/"+id+"/frames", win)
	if code != http.StatusUnprocessableEntity {
		t.Fatalf("instant frame accepted: %d %v", code, out)
	}
	// the score cannot be submitted before the end
	if code, _ := e.post(t, "/api/scores", map[string]any{"match": id, "name": "Ada", "score": 1}); code != http.StatusConflict {
		t.Errorf("early submit: %d", code)
	}

	e.now = e.now.Add(3 * time.Minute)
	code, out = e.post(t, "/api/matches/"+id+"/frames", win)
	if code != 200 || out["xp"].(float64) <= 0 || out["matchOver"] != false {
		t.Fatalf("frame 1: %d %v", code, out)
	}
	xp1 := out["player"].(map[string]any)["xp"].(float64)
	e.now = e.now.Add(3 * time.Minute)
	code, out = e.post(t, "/api/matches/"+id+"/frames", win)
	if code != 200 || out["matchOver"] != true || out["matchWon"] != true {
		t.Fatalf("frame 2: %d %v", code, out)
	}
	if out["player"].(map[string]any)["xp"].(float64) <= xp1 {
		t.Error("XP did not grow")
	}
	code, out = e.post(t, "/api/scores", map[string]any{"match": id, "name": "Ada", "score": 99999999})
	if code != 200 || out["rank"].(float64) != 1 {
		t.Fatalf("submit: %d %v", code, out)
	}
	entry := out["entry"].(map[string]any)
	if entry["score"].(float64) >= 99999999 || entry["frames"] != "2-0" || entry["result"] != "won" {
		t.Errorf("entry %v", entry)
	}
	if code, _ := e.post(t, "/api/scores", map[string]any{"match": id, "name": "Ada", "score": 1}); code != http.StatusConflict {
		t.Errorf("double submit: %d", code)
	}
	_, top, _ := e.get(t, "/api/scores?difficulty=all")
	if n := len(top["entries"].([]any)); n != 1 {
		t.Errorf("top list has %d entries", n)
	}
	_, prof, _ := e.get(t, "/api/profile?name=ada")
	if prof["matchesWon"].(float64) != 1 || prof["framesWon"].(float64) != 2 {
		t.Errorf("profile %v", prof)
	}
}

func TestTourLock(t *testing.T) {
	e := newTestServer(t)
	b := map[string]any{"name": "Bo", "rules": "9ball", "venue": "cellar", "difficulty": "easy", "raceTo": 2, "opponent": "vik", "tour": 2}
	if code, _ := e.post(t, "/api/matches", b); code != http.StatusForbidden {
		t.Fatalf("locked tour level started: %d", code)
	}
	b1 := map[string]any{"name": "Bo", "rules": "uk8ball", "venue": "pub", "difficulty": "easy", "raceTo": 2, "opponent": "reg", "tour": 1}
	_, m := e.post(t, "/api/matches", b1)
	id := m["id"].(string)
	for i := 0; i < 2; i++ {
		e.now = e.now.Add(time.Minute)
		code, out := e.post(t, "/api/matches/"+id+"/frames", map[string]any{"winner": 0, "pots": 7, "shots": 9})
		if code != 200 {
			t.Fatalf("%d %v", code, out)
		}
	}
	if code, out := e.post(t, "/api/matches", b); code != 200 {
		t.Fatalf("tour level 2 still locked: %d %v", code, out)
	}
}

func TestBadRequests(t *testing.T) {
	e := newTestServer(t)
	bad := setupBody("<script>")
	if code, _ := e.post(t, "/api/matches", bad); code != 400 {
		t.Errorf("bad name: %d", code)
	}
	bad = setupBody("Ada")
	bad["rules"] = "croquet"
	if code, _ := e.post(t, "/api/matches", bad); code != 400 {
		t.Errorf("bad rules: %d", code)
	}
	bad = setupBody("Ada")
	bad["extra"] = 1
	if code, _ := e.post(t, "/api/matches", bad); code != 400 {
		t.Errorf("unknown field: %d", code)
	}
	if code, _ := e.post(t, "/api/matches/0123456789abcdef0123456789abcdef/frames", map[string]any{"winner": 0}); code != 404 {
		t.Errorf("unknown match: %d", code)
	}
	// cross-site POST
	b, _ := json.Marshal(setupBody("Ada"))
	req, _ := http.NewRequest("POST", e.ts.URL+"/api/matches", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "https://evil.example")
	res, _ := http.DefaultClient.Do(req)
	if res.StatusCode != 403 {
		t.Errorf("cross-origin: %d", res.StatusCode)
	}
	// wrong content type
	req, _ = http.NewRequest("POST", e.ts.URL+"/api/matches", bytes.NewReader(b))
	req.Header.Set("Content-Type", "text/plain")
	res, _ = http.DefaultClient.Do(req)
	if res.StatusCode != 415 {
		t.Errorf("text/plain: %d", res.StatusCode)
	}
	if code, _, _ := e.get(t, "/api/scores?difficulty=godlike"); code != 400 {
		t.Errorf("bad difficulty: %d", code)
	}
}

func TestQuit(t *testing.T) {
	e := newTestServer(t)
	_, m := e.post(t, "/api/matches", setupBody("Cy"))
	id := m["id"].(string)
	if code, _ := e.post(t, "/api/matches/"+id+"/quit", map[string]any{}); code != 200 {
		t.Fatalf("quit: %d", code)
	}
	if code, _ := e.post(t, "/api/matches/"+id+"/frames", map[string]any{"winner": 1}); code != 404 {
		t.Errorf("frame after quit: %d", code)
	}
}

func TestRedirectHandler(t *testing.T) {
	h := RedirectHandler(8443, "")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "http://example.com:8080/x?y=1", nil))
	if rec.Code != 301 || rec.Header().Get("Location") != "https://example.com:8443/x?y=1" {
		t.Errorf("%d %s", rec.Code, rec.Header().Get("Location"))
	}
}
