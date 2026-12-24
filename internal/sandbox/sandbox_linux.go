//go:build linux

package sandbox

import (
	"errors"
	"fmt"
	"log/slog"
	"mime"
	"os"
	"os/user"
	"path/filepath"
	"strconv"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/unix"
)

// errCgo is returned in strict mode when the binary was built with cgo:
// per-thread attributes then cannot be applied to every thread.
var errCgo = errors.New("sandbox: this binary was built with cgo; rebuild with CGO_ENABLED=0 " +
	"(or disable the sandbox with -sandbox=false)")

// systemReadOnly are read-only paths every Go program may touch lazily
// (time zone data). They are added when they exist.
var systemReadOnly = []string{"/etc/localtime", "/usr/share/zoneinfo"}

// Secure bits (include/uapi/linux/securebits.h).
const (
	secbitNoroot                 = 1 << 0
	secbitNorootLocked           = 1 << 1
	secbitNoSetuidFixupLocked    = 1 << 3
	secbitKeepCapsLocked         = 1 << 5
	secbitNoCapAmbientRaise      = 1 << 6
	secbitNoCapAmbientRaiseLock  = 1 << 7
	lockedSecureBits             = secbitNoroot | secbitNorootLocked | secbitNoSetuidFixupLocked | secbitKeepCapsLocked | secbitNoCapAmbientRaise | secbitNoCapAmbientRaiseLock
	pidThread                    = 0 // capget/capset on the calling thread
	linuxCapabilityVersion3Words = 2
)

// Apply confines the process according to opts. It must be called after the
// listeners are open and before serving. It is irreversible.
func Apply(opts Options) (Report, error) {
	var rep Report
	log := opts.Log
	if log == nil {
		log = slog.Default()
	}
	soft := func(what string, err error) error {
		if opts.Strict {
			return fmt.Errorf("sandbox: %s: %w", what, err)
		}
		log.Warn("sandbox: mechanism not applied", "mechanism", what, "err", err)
		return nil
	}

	// Per-thread operations need AllThreadsSyscall (CGO_ENABLED=0). The
	// probe is harmless: PR_SET_DUMPABLE=0 is wanted anyway.
	allThreads := true
	if _, _, e := syscall.AllThreadsSyscall(unix.SYS_PRCTL, unix.PR_SET_DUMPABLE, 0, 0); e == syscall.ENOTSUP {
		if opts.Strict {
			return rep, errCgo
		}
		log.Warn("sandbox: binary built with cgo; only seccomp (with thread sync) and no_new_privs are applied")
		allThreads = false
	}
	_ = unix.Prctl(unix.PR_SET_DUMPABLE, 0, 0, 0, 0)
	_ = unix.Setrlimit(unix.RLIMIT_CORE, &unix.Rlimit{Cur: 0, Max: 0})

	// Everything that needs files outside the sandbox happens now: path
	// resolution, user lookup (/etc/passwd), the system MIME table and the
	// local time zone, which the standard library loads lazily.
	_ = mime.TypeByExtension(".html")
	_ = time.Now().Local().Location().String()
	ro := resolvePaths(append(append([]string{}, opts.ReadOnly...), systemReadOnly...), log)
	rw := resolvePaths(opts.ReadWrite, log)

	isRoot := os.Geteuid() == 0
	var uid, gid int
	if opts.User != "" && isRoot {
		var err error
		if uid, gid, err = lookupUser(opts.User, opts.Group); err != nil {
			return rep, fmt.Errorf("sandbox: user %q: %w", opts.User, err)
		}
	}

	// Secure bits and the bounding set need CAP_SETPCAP, which is lost with
	// the user switch, so they come first.
	if opts.DropCaps && allThreads {
		setSecureBits(log)
		dropBoundingSet()
	}

	switch {
	case opts.User != "" && isRoot:
		if err := switchUser(uid, gid); err != nil {
			return rep, fmt.Errorf("sandbox: switching to user %q: %w", opts.User, err)
		}
		rep.UserSwitched = true
		log.Debug("sandbox: switched user", "uid", uid, "gid", gid)
	case opts.User != "":
		log.Info("sandbox: not running as root, user switch skipped", "user", opts.User, "uid", os.Geteuid())
	case isRoot:
		log.Warn("sandbox: running as root and no user to switch to is configured")
	}

	if opts.NoNewPrivs || opts.Landlock || opts.Seccomp {
		var e syscall.Errno
		if allThreads {
			_, _, e = syscall.AllThreadsSyscall6(unix.SYS_PRCTL, unix.PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0, 0)
		} else {
			// seccomp's TSYNC copies no_new_privs to the other threads.
			_, _, e = unix.RawSyscall6(unix.SYS_PRCTL, unix.PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0, 0)
		}
		if e != 0 {
			if err := soft("no_new_privs", e); err != nil {
				return rep, err
			}
		} else {
			rep.NoNewPrivs = true
		}
	}

	if opts.DropCaps {
		if !allThreads {
			if err := soft("capabilities", errors.New("needs CGO_ENABLED=0")); err != nil {
				return rep, err
			}
		} else if err := dropCapabilities(); err != nil {
			if err := soft("capabilities", err); err != nil {
				return rep, err
			}
		} else {
			rep.CapsDropped = true
		}
	}

	if opts.Landlock {
		var err error
		if !allThreads {
			err = errors.New("needs CGO_ENABLED=0")
		} else if !rep.NoNewPrivs {
			err = errors.New("needs no_new_privs")
		} else {
			rep.LandlockABI, err = applyLandlock(ro, rw, log)
		}
		if err != nil {
			if err := soft("landlock", err); err != nil {
				return rep, err
			}
		}
	}

	if opts.Seccomp {
		var err error
		if !rep.NoNewPrivs {
			err = errors.New("needs no_new_privs")
		} else {
			err = applySeccomp()
		}
		if err != nil {
			if err := soft("seccomp", err); err != nil {
				return rep, err
			}
		} else {
			rep.Seccomp = true
		}
	}
	log.Debug("sandbox applied", "report", rep.String())
	return rep, nil
}

// resolvePaths returns cleaned absolute paths of existing files, adding
// symlink targets so that Landlock (which checks the resolved inode) covers
// both.
func resolvePaths(in []string, log *slog.Logger) []string {
	seen := map[string]bool{}
	var out []string
	add := func(p string) {
		if !seen[p] {
			seen[p] = true
			out = append(out, p)
		}
	}
	for _, p := range in {
		if p == "" {
			continue
		}
		abs, err := filepath.Abs(p)
		if err != nil {
			log.Info("sandbox: path skipped", "path", p, "err", err)
			continue
		}
		if _, err := os.Stat(abs); err != nil {
			log.Info("sandbox: path skipped", "path", abs, "err", err)
			continue
		}
		add(abs)
		if r, err := filepath.EvalSymlinks(abs); err == nil && r != abs {
			add(r)
		}
	}
	return out
}

func lookupUser(name, group string) (uid, gid int, err error) {
	u, err := user.Lookup(name)
	if err != nil {
		// numeric uid
		if u, err = user.LookupId(name); err != nil {
			return 0, 0, err
		}
	}
	if uid, err = strconv.Atoi(u.Uid); err != nil {
		return 0, 0, err
	}
	if gid, err = strconv.Atoi(u.Gid); err != nil {
		return 0, 0, err
	}
	if group != "" {
		g, err := user.LookupGroup(group)
		if err != nil {
			if g, err = user.LookupGroupId(group); err != nil {
				return 0, 0, err
			}
		}
		if gid, err = strconv.Atoi(g.Gid); err != nil {
			return 0, 0, err
		}
	}
	if uid == 0 {
		return 0, 0, errors.New("refusing to switch to uid 0")
	}
	if gid == 0 {
		return 0, 0, errors.New("refusing to switch to gid 0")
	}
	return uid, gid, nil
}

// switchUser drops all supplementary groups and switches real, effective and
// saved ids. Since Go 1.16 these calls apply to every thread.
func switchUser(uid, gid int) error {
	if err := syscall.Setgroups([]int{}); err != nil {
		return fmt.Errorf("setgroups: %w", err)
	}
	if err := syscall.Setresgid(gid, gid, gid); err != nil {
		return fmt.Errorf("setresgid: %w", err)
	}
	if err := syscall.Setresuid(uid, uid, uid); err != nil {
		return fmt.Errorf("setresuid: %w", err)
	}
	if os.Getuid() != uid || os.Geteuid() != uid || os.Getgid() != gid || os.Getegid() != gid {
		return errors.New("id change did not take effect")
	}
	if err := syscall.Setuid(0); err == nil {
		return errors.New("regained root after switching user")
	}
	return nil
}

// setSecureBits locks the process out of root-based capability gains. It
// needs CAP_SETPCAP; failure is silently accepted (the bits matter only for
// execve, which seccomp denies anyway).
func setSecureBits(log *slog.Logger) {
	cur, _, e := unix.RawSyscall(unix.SYS_PRCTL, unix.PR_GET_SECUREBITS, 0, 0)
	if e != 0 {
		return
	}
	if _, _, e := syscall.AllThreadsSyscall(unix.SYS_PRCTL, unix.PR_SET_SECUREBITS, cur|lockedSecureBits, 0); e != 0 {
		log.Debug("sandbox: secure bits not set", "err", e)
	}
}

// dropBoundingSet empties the capability bounding set as far as allowed
// (needs CAP_SETPCAP; stops at the first failure).
func dropBoundingSet() {
	for c := 0; c <= 63; c++ {
		r, _, e := unix.RawSyscall(unix.SYS_PRCTL, unix.PR_CAPBSET_READ, uintptr(c), 0)
		if e != 0 {
			return // past the last capability the kernel knows
		}
		if r == 0 {
			continue
		}
		if _, _, e := syscall.AllThreadsSyscall(unix.SYS_PRCTL, unix.PR_CAPBSET_DROP, uintptr(c), 0); e != 0 {
			return
		}
	}
}

// dropCapabilities clears the ambient, inheritable, permitted and effective
// sets on every thread. Capabilities that are already gone (an unprivileged
// user, or a parent sandbox that dropped them and forbids capset) are fine.
func dropCapabilities() error {
	// Ambient set (needs no privilege; EINVAL before Linux 4.3).
	_, _, _ = syscall.AllThreadsSyscall6(unix.SYS_PRCTL, unix.PR_CAP_AMBIENT, unix.PR_CAP_AMBIENT_CLEAR_ALL, 0, 0, 0, 0)
	if capsEmpty() {
		return nil
	}
	hdr := unix.CapUserHeader{Version: unix.LINUX_CAPABILITY_VERSION_3, Pid: pidThread}
	var data [linuxCapabilityVersion3Words]unix.CapUserData
	if _, _, e := syscall.AllThreadsSyscall(unix.SYS_CAPSET, uintptr(unsafe.Pointer(&hdr)), uintptr(unsafe.Pointer(&data[0])), 0); e != 0 {
		if capsEmpty() {
			return nil
		}
		return fmt.Errorf("capset: %w", e)
	}
	if !capsEmpty() {
		return errors.New("capabilities still present after capset")
	}
	return nil
}

// capsEmpty reports whether the calling thread has no effective, permitted
// or inheritable capability.
func capsEmpty() bool {
	hdr := unix.CapUserHeader{Version: unix.LINUX_CAPABILITY_VERSION_3, Pid: pidThread}
	var data [linuxCapabilityVersion3Words]unix.CapUserData
	if err := unix.Capget(&hdr, &data[0]); err != nil {
		return false
	}
	for _, d := range data {
		if d.Effective|d.Permitted|d.Inheritable != 0 {
			return false
		}
	}
	return true
}
