//go:build !linux

package sandbox

import (
	"errors"
	"log/slog"
)

// Apply does nothing outside Linux. In strict mode it fails when any
// mechanism was requested, so that a strict configuration is never silently
// unconfined.
func Apply(opts Options) (Report, error) {
	requested := opts.NoNewPrivs || opts.Landlock || opts.Seccomp || opts.DropCaps || opts.User != ""
	if !requested {
		return Report{}, nil
	}
	if opts.Strict {
		return Report{}, errors.New("sandbox: not supported on this operating system")
	}
	log := opts.Log
	if log == nil {
		log = slog.Default()
	}
	log.Warn("sandbox: not supported on this operating system; running unconfined")
	return Report{}, nil
}

// LandlockABI always returns 0 outside Linux.
func LandlockABI() int { return 0 }
