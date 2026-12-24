//go:build linux && (amd64 || arm64)

package sandbox

import (
	"testing"

	"golang.org/x/sys/unix"
)

// runBPF is a tiny classic-BPF interpreter for the instructions the filter
// uses, so the filter's decisions can be tested without loading it.
func runBPF(t *testing.T, f []unix.SockFilter, arch uint32, nr int, arg0, arg2 uint32) uint32 {
	t.Helper()
	data := map[uint32]uint32{offNr: uint32(nr), offArch: arch, offArg0: arg0, offArg2: arg2}
	var a uint32
	for pc := 0; pc < len(f); pc++ {
		in := f[pc]
		switch in.Code {
		case bpfLdWAbs:
			v, ok := data[in.K]
			if !ok {
				t.Fatalf("load from unexpected offset %d", in.K)
			}
			a = v
		case bpfJeqK, bpfJgeK, bpfJsetK:
			var cond bool
			switch in.Code {
			case bpfJeqK:
				cond = a == in.K
			case bpfJgeK:
				cond = a >= in.K
			default:
				cond = a&in.K != 0
			}
			if cond {
				pc += int(in.Jt)
			} else {
				pc += int(in.Jf)
			}
		case bpfRetK:
			return in.K
		default:
			t.Fatalf("unexpected opcode %#x at %d", in.Code, pc)
		}
	}
	t.Fatal("fell off the end of the filter")
	return 0
}

func TestFilterDecisions(t *testing.T) {
	f := buildFilter()
	if len(f) > 4096 {
		t.Fatalf("filter too long: %d", len(f))
	}
	allow := uint32(unix.SECCOMP_RET_ALLOW)
	errno := func(e unix.Errno) uint32 { return unix.SECCOMP_RET_ERRNO | uint32(e) }
	cases := []struct {
		name string
		arch uint32
		nr   int
		arg0 uint32
		arg2 uint32
		want uint32
	}{
		{"read", auditArch, unix.SYS_READ, 0, 0, allow},
		{"accept4", auditArch, unix.SYS_ACCEPT4, 0, 0, allow},
		{"openat", auditArch, unix.SYS_OPENAT, 0, 0, allow},
		{"renameat", auditArch, unix.SYS_RENAMEAT, 0, 0, allow},
		{"futex", auditArch, unix.SYS_FUTEX, 0, 0, allow},
		{"tgkill", auditArch, unix.SYS_TGKILL, 0, 0, allow},
		{"execve", auditArch, unix.SYS_EXECVE, 0, 0, errno(unix.EPERM)},
		{"execveat", auditArch, unix.SYS_EXECVEAT, 0, 0, errno(unix.EPERM)},
		{"ptrace", auditArch, unix.SYS_PTRACE, 0, 0, errno(unix.EPERM)},
		{"bpf", auditArch, unix.SYS_BPF, 0, 0, errno(unix.EPERM)},
		{"io_uring_setup", auditArch, unix.SYS_IO_URING_SETUP, 0, 0, errno(unix.EPERM)},
		{"setuid", auditArch, unix.SYS_SETUID, 0, 0, errno(unix.EPERM)},
		{"unshare", auditArch, unix.SYS_UNSHARE, 0, 0, errno(unix.EPERM)},
		{"mount", auditArch, unix.SYS_MOUNT, 0, 0, errno(unix.EPERM)},
		{"landlock_restrict_self", auditArch, unix.SYS_LANDLOCK_RESTRICT_SELF, 0, 0, errno(unix.EPERM)},
		{"clone3", auditArch, unix.SYS_CLONE3, 0, 0, errno(unix.ENOSYS)},
		{"clone thread", auditArch, unix.SYS_CLONE, unix.CLONE_VM | unix.CLONE_FS | unix.CLONE_FILES | unix.CLONE_SIGHAND | unix.CLONE_SYSVSEM | unix.CLONE_THREAD, 0, allow},
		{"clone fork", auditArch, unix.SYS_CLONE, uint32(unix.SIGCHLD), 0, errno(unix.EPERM)},
		{"clone vfork", auditArch, unix.SYS_CLONE, unix.CLONE_VM | unix.CLONE_VFORK | uint32(unix.SIGCHLD), 0, errno(unix.EPERM)},
		{"socket inet", auditArch, unix.SYS_SOCKET, unix.AF_INET, 0, allow},
		{"socket inet6", auditArch, unix.SYS_SOCKET, unix.AF_INET6, 0, allow},
		{"socket unix", auditArch, unix.SYS_SOCKET, unix.AF_UNIX, 0, allow},
		{"socket netlink", auditArch, unix.SYS_SOCKET, unix.AF_NETLINK, 0, errno(unix.EAFNOSUPPORT)},
		{"socket inet mptcp", auditArch, unix.SYS_SOCKET, unix.AF_INET, unix.IPPROTO_MPTCP, errno(unix.EPROTONOSUPPORT)},
		{"socket inet6 mptcp", auditArch, unix.SYS_SOCKET, unix.AF_INET6, unix.IPPROTO_MPTCP, errno(unix.EPROTONOSUPPORT)},
		{"socket inet tcp", auditArch, unix.SYS_SOCKET, unix.AF_INET, unix.IPPROTO_TCP, allow},
		{"socket packet", auditArch, unix.SYS_SOCKET, unix.AF_PACKET, 0, errno(unix.EAFNOSUPPORT)},
		{"foreign arch", 0x40000003 /* AUDIT_ARCH_I386 */, unix.SYS_READ, 0, 0, unix.SECCOMP_RET_KILL_PROCESS},
	}
	if x32Bit != 0 {
		cases = append(cases, struct {
			name string
			arch uint32
			nr   int
			arg0 uint32
			arg2 uint32
			want uint32
		}{"x32 read", auditArch, x32Bit | unix.SYS_READ, 0, 0, errno(unix.EPERM)})
	}
	for _, c := range cases {
		if got := runBPF(t, f, c.arch, c.nr, c.arg0, c.arg2); got != c.want {
			t.Errorf("%s: got %#x, want %#x", c.name, got, c.want)
		}
	}
	for _, nr := range DeniedSyscalls() {
		if got := runBPF(t, f, auditArch, int(nr), 0, 0); got != errno(unix.EPERM) {
			t.Errorf("syscall %d: got %#x, want EPERM", nr, got)
		}
	}
}
