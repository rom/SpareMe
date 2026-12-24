//go:build linux && (amd64 || arm64)

package sandbox

import (
	"fmt"
	"unsafe"

	"golang.org/x/sys/unix"
)

// deniedCommon are system calls the server never makes once it runs. They
// fail with EPERM.
var deniedCommon = []uintptr{
	// program execution (fork/vfork are in deniedArch, clone is checked
	// separately: only threads may be created)
	unix.SYS_EXECVE, unix.SYS_EXECVEAT,
	// fileless payloads
	unix.SYS_MEMFD_CREATE, unix.SYS_MEMFD_SECRET,
	// tracing and memory of other processes
	unix.SYS_PTRACE, unix.SYS_PROCESS_VM_READV, unix.SYS_PROCESS_VM_WRITEV,
	unix.SYS_PROCESS_MADVISE, unix.SYS_KCMP, unix.SYS_PIDFD_GETFD,
	// kernel modules, kexec, reboot
	unix.SYS_INIT_MODULE, unix.SYS_FINIT_MODULE, unix.SYS_DELETE_MODULE,
	unix.SYS_KEXEC_LOAD, unix.SYS_KEXEC_FILE_LOAD, unix.SYS_REBOOT,
	// mounts, namespaces, root changes
	unix.SYS_MOUNT, unix.SYS_UMOUNT2, unix.SYS_PIVOT_ROOT, unix.SYS_CHROOT,
	unix.SYS_UNSHARE, unix.SYS_SETNS, unix.SYS_OPEN_TREE, unix.SYS_MOVE_MOUNT,
	unix.SYS_FSOPEN, unix.SYS_FSCONFIG, unix.SYS_FSMOUNT, unix.SYS_FSPICK,
	unix.SYS_MOUNT_SETATTR,
	// kernel attack surface a web server never needs
	unix.SYS_BPF, unix.SYS_PERF_EVENT_OPEN, unix.SYS_USERFAULTFD,
	unix.SYS_KEYCTL, unix.SYS_ADD_KEY, unix.SYS_REQUEST_KEY,
	unix.SYS_IO_URING_SETUP, unix.SYS_IO_URING_ENTER, unix.SYS_IO_URING_REGISTER,
	unix.SYS_OPEN_BY_HANDLE_AT, unix.SYS_NAME_TO_HANDLE_AT,
	unix.SYS_FANOTIFY_INIT, unix.SYS_QUOTACTL, unix.SYS_QUOTACTL_FD, unix.SYS_ACCT,
	unix.SYS_SWAPON, unix.SYS_SWAPOFF, unix.SYS_SYSLOG, unix.SYS_VHANGUP,
	unix.SYS_LOOKUP_DCOOKIE, unix.SYS_MOVE_PAGES, unix.SYS_MBIND,
	unix.SYS_SET_MEMPOLICY, unix.SYS_MIGRATE_PAGES, unix.SYS_MKNODAT,
	// clock and host identity
	unix.SYS_SETTIMEOFDAY, unix.SYS_CLOCK_SETTIME, unix.SYS_CLOCK_ADJTIME, unix.SYS_ADJTIMEX,
	unix.SYS_SETHOSTNAME, unix.SYS_SETDOMAINNAME,
	// identity and privilege changes (already dropped when the filter loads)
	unix.SYS_SETUID, unix.SYS_SETGID, unix.SYS_SETREUID, unix.SYS_SETREGID,
	unix.SYS_SETRESUID, unix.SYS_SETRESGID, unix.SYS_SETFSUID, unix.SYS_SETFSGID,
	unix.SYS_SETGROUPS, unix.SYS_CAPSET, unix.SYS_PERSONALITY,
	// the sandbox is sealed: no further Landlock changes
	unix.SYS_LANDLOCK_CREATE_RULESET, unix.SYS_LANDLOCK_ADD_RULE, unix.SYS_LANDLOCK_RESTRICT_SELF,
}

// DeniedSyscalls returns the system call numbers the filter answers with
// EPERM (in addition to clone without CLONE_THREAD, clone3 = ENOSYS and
// sockets other than AF_UNIX/AF_INET/AF_INET6 = EAFNOSUPPORT, MPTCP sockets =
// EPROTONOSUPPORT).
func DeniedSyscalls() []uintptr {
	return append(append([]uintptr{}, deniedCommon...), deniedArch...)
}

func buildFilter() []unix.SockFilter {
	ret := func(v uint32) unix.SockFilter { return unix.SockFilter{Code: bpfRetK, K: v} }
	errno := func(e unix.Errno) unix.SockFilter { return ret(unix.SECCOMP_RET_ERRNO | uint32(e)) }
	jeq := func(k uint32, jt, jf uint8) unix.SockFilter {
		return unix.SockFilter{Code: bpfJeqK, Jt: jt, Jf: jf, K: k}
	}
	allow := ret(unix.SECCOMP_RET_ALLOW)

	f := []unix.SockFilter{
		// A foreign architecture (e.g. i386 via int 0x80) kills the process.
		{Code: bpfLdWAbs, K: offArch},
		jeq(auditArch, 1, 0),
		ret(unix.SECCOMP_RET_KILL_PROCESS),
		{Code: bpfLdWAbs, K: offNr},
	}
	if x32Bit != 0 {
		// Reject the x32 ABI entirely on amd64.
		f = append(f,
			unix.SockFilter{Code: bpfJgeK, Jt: 0, Jf: 1, K: x32Bit},
			errno(unix.EPERM),
		)
	}
	f = append(f,
		// clone3 cannot be inspected (flags are behind a pointer): ENOSYS
		// makes Go and libc fall back to clone.
		jeq(uint32(unix.SYS_CLONE3), 0, 1),
		errno(unix.ENOSYS),

		// clone: only new threads, never new processes.
		jeq(uint32(unix.SYS_CLONE), 0, 4),
		unix.SockFilter{Code: bpfLdWAbs, K: offArg0},
		unix.SockFilter{Code: bpfJsetK, Jt: 0, Jf: 1, K: unix.CLONE_THREAD},
		allow,
		errno(unix.EPERM),

		// socket: only the families the server uses, and no MPTCP. Landlock's
		// TCP bind/connect rules do not apply to MPTCP sockets, which Go
		// 1.24 uses for listeners by default; when MPTCP is refused, Go
		// falls back to plain TCP, which Landlock controls.
		jeq(uint32(unix.SYS_SOCKET), 0, 9),
		unix.SockFilter{Code: bpfLdWAbs, K: offArg0},
		jeq(unix.AF_UNIX, 4, 0),
		jeq(unix.AF_INET, 1, 0),
		jeq(unix.AF_INET6, 0, 3),
		unix.SockFilter{Code: bpfLdWAbs, K: offArg2},
		jeq(unix.IPPROTO_MPTCP, 2, 0),
		allow,
		errno(unix.EAFNOSUPPORT),
		errno(unix.EPROTONOSUPPORT),
	)
	for _, nr := range DeniedSyscalls() {
		f = append(f, jeq(uint32(nr), 0, 1), errno(unix.EPERM))
	}
	return append(f, allow)
}

// applySeccomp installs the filter on every thread of the process.
func applySeccomp() error {
	f := buildFilter()
	prog := unix.SockFprog{Len: uint16(len(f)), Filter: &f[0]}
	r, _, e := unix.Syscall(unix.SYS_SECCOMP, unix.SECCOMP_SET_MODE_FILTER, unix.SECCOMP_FILTER_FLAG_TSYNC,
		uintptr(unsafe.Pointer(&prog)))
	if e != 0 {
		return fmt.Errorf("seccomp: %w", e)
	}
	if r != 0 {
		return fmt.Errorf("seccomp: thread %d could not be synchronised", r)
	}
	return nil
}
