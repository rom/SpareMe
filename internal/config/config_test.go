package config

import (
	"io"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func noEnv(string) (string, bool) { return "", false }

func TestDefaultsValid(t *testing.T) {
	c := Default()
	if err := c.Validate(); err != nil {
		t.Fatalf("defaults do not validate: %v", err)
	}
}

func TestPrecedence(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "c.json")
	body := "{\n  // comment lines are allowed\n  \"port\": 7000,\n  \"defaultDifficulty\": \"hard\",\n  \"gameTtl\": \"45m\",\n  \"maxGames\": 50\n}\n"
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	env := func(k string) (string, bool) {
		if k == "SPAREME_PORT" {
			return "7100", true
		}
		if k == "SPAREME_DEFAULT_ALLEY" {
			return "sushi", true
		}
		return "", false
	}
	c, opt, err := Load([]string{"-config", path, "-port", "7200"}, env, io.Discard)
	if err != nil {
		t.Fatal(err)
	}
	if opt.ConfigPath != path {
		t.Errorf("config path %q", opt.ConfigPath)
	}
	if c.Port != 7200 {
		t.Errorf("flag should win: port %d", c.Port)
	}
	if c.DefaultAlley != "sushi" {
		t.Errorf("env should apply: alley %q", c.DefaultAlley)
	}
	if c.DefaultDifficulty != "hard" || c.MaxGames != 50 || c.GameTTL.Duration != 45*time.Minute {
		t.Errorf("file values not applied: %+v", c)
	}
	if c.TopN != 10 {
		t.Errorf("default lost: topN %d", c.TopN)
	}
}

func TestUnknownKeyRejected(t *testing.T) {
	path := filepath.Join(t.TempDir(), "c.json")
	os.WriteFile(path, []byte(`{"prot": 1}`), 0o600)
	if _, _, err := Load([]string{"-config", path}, noEnv, io.Discard); err == nil {
		t.Fatal("typo in the config file was accepted")
	}
}

func TestValidation(t *testing.T) {
	bad := [][]string{
		{"-port", "0"},
		{"-port", "70000"},
		{"-default-difficulty", "godlike"},
		{"-default-alley", "garage"},
		{"-default-rules", "croquet"},
		{"-default-length", "21"},
		{"-default-theme", "plaid"},
		{"-http-redirect-port", "8080"},
		{"-trusted-proxies", "not-a-cidr"},
	}
	for _, args := range bad {
		if _, _, err := Load(args, noEnv, io.Discard); err == nil {
			t.Errorf("%v accepted", args)
		}
	}
}

func TestEnvName(t *testing.T) {
	if got := EnvName("maxGamesPerIp"); got != "SPAREME_MAX_GAMES_PER_IP" {
		t.Errorf("EnvName = %q", got)
	}
	if got := kebab("maxGamesPerIp"); got != "max-games-per-ip" {
		t.Errorf("kebab = %q", got)
	}
}
