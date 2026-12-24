// Package sandbox confines the running SpareMe server on Linux.
//
// Apply is called once, after every listening socket is open and the
// configuration, embedded assets and TLS material have been loaded. From then
// on the process only accepts connections on the sockets it already has,
// reads a few files and writes its data directory. It never connects
// anywhere, never binds a new port and never executes a program, and the
// sandbox makes all of that impossible rather than merely unused.
//
// Mechanisms, in the order they are applied:
//
//  1. When started as root and DropCaps is set: the secure bits
//     (SECBIT_NOROOT, SECBIT_NO_CAP_AMBIENT_RAISE, SECBIT_KEEP_CAPS off, all
//     locked) and an empty capability bounding set. Both need CAP_SETPCAP,
//     so they happen before the user switch.
//  2. Switch to User/Group (only when running as root). Verified: a later
//     setuid(0) must fail.
//  3. RLIMIT_CORE=0 and PR_SET_DUMPABLE=0: no core dumps, and no ptrace
//     attach or /proc/PID/mem access by other processes of the same user.
//  4. PR_SET_NO_NEW_PRIVS on every thread.
//  5. Capabilities: ambient, inheritable, permitted and effective sets
//     cleared on every thread (and the bounding set when still possible).
//  6. Landlock: file access limited to ReadOnly and ReadWrite, every TCP
//     bind and connect denied (ABI >= 4), abstract unix sockets scoped
//     (ABI >= 6) and signals scoped (ABI >= 6 on kernels whose Landlock ABI
//     is >= 7, which always allow signals between threads of one process).
//  7. seccomp-bpf, synchronised to all threads: kills on a foreign
//     architecture, rejects the x32 ABI, denies execve/execveat, fork and
//     vfork (clone is only allowed with CLONE_THREAD), ptrace, mounts,
//     namespaces, bpf, io_uring, keyrings, kernel modules, kexec, set*id,
//     capset and more, and only allows AF_UNIX, AF_INET and AF_INET6
//     sockets.
//
// Go is multi-threaded before main runs and most of these attributes are
// per thread. The package uses syscall.AllThreadsSyscall, which requires a
// binary built with CGO_ENABLED=0, and SECCOMP_FILTER_FLAG_TSYNC.
//
// The sandbox nests: it works when the process is already confined by a
// parent (for example the arcade launcher, which starts games under its own
// Landlock domain and seccomp filter without capabilities). Landlock domains
// and seccomp filters stack, so the result is the intersection; capabilities
// that are already gone are not an error.
package sandbox

import (
	"fmt"
	"log/slog"
	"strings"
)

// Options selects what Apply does.
type Options struct {
	// ReadOnly are files or directories that stay readable (directories
	// recursively). Missing paths are skipped with a log line.
	//
	// Landlock rules are bound to inodes. A file that is replaced by
	// rename (certbot deploy hooks, editors, "mv cert.pem.new cert.pem")
	// is a new inode and is no longer covered by a rule on the old file.
	// Pass the directory of files that must stay readable across such
	// replacements, e.g. /etc/spareme/tls rather than its cert.pem.
	ReadOnly []string
	// ReadWrite are directories that stay readable and writable (files can
	// be created, written, truncated, renamed and removed below them).
	ReadWrite []string

	// User and Group to switch to when the process runs as root. Group ""
	// means the user's primary group. Ignored (with a log line) when not
	// running as root.
	User, Group string

	NoNewPrivs bool
	Landlock   bool
	Seccomp    bool
	DropCaps   bool

	// Strict turns every mechanism that cannot be applied into an error.
	// Otherwise a warning is logged and the remaining mechanisms are
	// applied.
	Strict bool

	// Log receives warnings and debug output (slog.Default() when nil).
	Log *slog.Logger
}

// Report describes what was actually applied.
type Report struct {
	UserSwitched bool
	NoNewPrivs   bool
	Seccomp      bool
	CapsDropped  bool
	// LandlockABI is the Landlock ABI version the ruleset was built for,
	// 0 when Landlock was not applied.
	LandlockABI int
}

// String gives a one-line summary for the startup log, e.g.
// "user=switched no_new_privs=on caps=dropped landlock=abi6 seccomp=on".
func (r Report) String() string {
	onOff := func(b bool, on, off string) string {
		if b {
			return on
		}
		return off
	}
	ll := "off"
	if r.LandlockABI > 0 {
		ll = fmt.Sprintf("abi%d", r.LandlockABI)
	}
	return strings.Join([]string{
		"user=" + onOff(r.UserSwitched, "switched", "unchanged"),
		"no_new_privs=" + onOff(r.NoNewPrivs, "on", "off"),
		"caps=" + onOff(r.CapsDropped, "dropped", "kept"),
		"landlock=" + ll,
		"seccomp=" + onOff(r.Seccomp, "on", "off"),
	}, " ")
}

// Active reports whether any mechanism was applied.
func (r Report) Active() bool {
	return r.UserSwitched || r.NoNewPrivs || r.Seccomp || r.CapsDropped || r.LandlockABI > 0
}
