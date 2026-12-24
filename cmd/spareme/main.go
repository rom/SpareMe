// Command spareme serves "Spare Me!", a bowling game for the browser in
// which the animals bowl and the pins have opinions.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"syscall"
	"time"

	"github.com/rom/spareme/internal/config"
	"github.com/rom/spareme/internal/sandbox"
	"github.com/rom/spareme/internal/server"
	"github.com/rom/spareme/internal/store"
	"github.com/rom/spareme/web"
)

var version = "dev"

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "spareme:", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, opt, err := config.Load(os.Args[1:], os.LookupEnv, os.Stderr)
	if opt.Version {
		fmt.Println("spareme", version)
		return nil
	}
	if err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return nil
		}
		return err
	}
	if opt.PrintConfig {
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		return enc.Encode(cfg)
	}
	if opt.CheckOnly {
		fmt.Println("configuration OK")
		return nil
	}
	server.Version = version

	var level slog.Level
	_ = level.UnmarshalText([]byte(cfg.LogLevel))
	hopts := &slog.HandlerOptions{Level: level}
	var log *slog.Logger
	if cfg.LogFormat == "json" {
		log = slog.New(slog.NewJSONHandler(os.Stderr, hopts))
	} else {
		log = slog.New(slog.NewTextHandler(os.Stderr, hopts))
	}
	slog.SetDefault(log)

	// web client: embedded, or from disk for development
	var static fs.FS = web.FS
	if cfg.StaticDir != "" {
		static = os.DirFS(cfg.StaticDir)
	}

	dataDir, err := filepath.Abs(cfg.DataDir)
	if err != nil {
		return err
	}
	st, err := store.Open(dataDir, cfg.MaxScores, cfg.MaxProfiles)
	if err != nil {
		return fmt.Errorf("data dir: %w", err)
	}
	srv, err := server.New(cfg, static, st, log)
	if err != nil {
		return err
	}

	// open all listeners before the sandbox removes the right to bind
	addr := net.JoinHostPort(cfg.Listen, strconv.Itoa(cfg.Port))
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	var redirLn net.Listener
	if cfg.HTTPRedirectPort != 0 {
		redirLn, err = net.Listen("tcp", net.JoinHostPort(cfg.Listen, strconv.Itoa(cfg.HTTPRedirectPort)))
		if err != nil {
			return err
		}
	}
	var certs *server.CertReloader
	if cfg.TLS() {
		certs, err = server.NewCertReloader(cfg.TLSCert, cfg.TLSKey, log)
		if err != nil {
			return fmt.Errorf("tls: %w", err)
		}
	}

	if cfg.Sandbox {
		ro := []string{}
		for _, p := range []string{opt.ConfigPath, cfg.StaticDir, cfg.ACMEWebroot} {
			if p != "" {
				ro = append(ro, p)
			}
		}
		if cfg.TLS() {
			// certificates are usually replaced by renaming files in their directory
			ro = append(ro, filepath.Dir(cfg.TLSCert), filepath.Dir(cfg.TLSKey))
		}
		rep, err := sandbox.Apply(sandbox.Options{
			ReadOnly: ro, ReadWrite: []string{dataDir}, User: cfg.User, Group: cfg.Group,
			NoNewPrivs: cfg.NoNewPrivs, Landlock: cfg.Landlock, Seccomp: cfg.Seccomp, DropCaps: cfg.DropCaps,
			Strict: cfg.SandboxStrict, Log: log,
		})
		if err != nil {
			return fmt.Errorf("sandbox: %w", err)
		}
		log.Info("sandbox: " + rep.String())
	}

	stop := make(chan struct{})
	go srv.Janitor(stop)

	hs := &http.Server{Handler: srv.Handler(), ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 30 * time.Second,
		WriteTimeout: 60 * time.Second, IdleTimeout: 120 * time.Second, MaxHeaderBytes: 32 << 10,
		ErrorLog: slog.NewLogLogger(log.Handler(), slog.LevelWarn)}
	errc := make(chan error, 2)
	scheme := "http"
	if certs != nil {
		scheme = "https"
		hs.TLSConfig = certs.TLSConfig()
		go certs.Watch(stop)
		go func() { errc <- hs.ServeTLS(ln, "", "") }()
	} else {
		go func() { errc <- hs.Serve(ln) }()
	}
	var rs *http.Server
	if redirLn != nil {
		rs = &http.Server{Handler: server.RedirectHandler(cfg.Port, cfg.ACMEWebroot), ReadHeaderTimeout: 10 * time.Second,
			ReadTimeout: 10 * time.Second, WriteTimeout: 10 * time.Second}
		go func() { errc <- rs.Serve(redirLn) }()
	}
	log.Info("SpareMe is open", "url", fmt.Sprintf("%s://%s/", scheme, displayAddr(cfg.Listen, cfg.Port)), "version", version, "data", dataDir)

	sig := make(chan os.Signal, 4)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM, syscall.SIGHUP)
	for {
		select {
		case s := <-sig:
			if s == syscall.SIGHUP {
				if certs != nil {
					if err := certs.Reload(); err != nil {
						log.Warn("tls: reload failed", "err", err)
					} else {
						log.Info("tls: certificate reloaded")
					}
				}
				continue
			}
			log.Info("shutting down", "signal", s.String())
			close(stop)
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			_ = hs.Shutdown(ctx)
			if rs != nil {
				_ = rs.Shutdown(ctx)
			}
			cancel()
			srv.Shutdown()
			return nil
		case err := <-errc:
			if errors.Is(err, http.ErrServerClosed) {
				continue
			}
			return err
		}
	}
}

func displayAddr(host string, port int) string {
	if host == "" || host == "0.0.0.0" || host == "::" {
		host = "localhost"
	}
	return net.JoinHostPort(host, strconv.Itoa(port))
}
