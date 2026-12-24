//go:build linux

package sandbox

import (
	"encoding/binary"
	"fmt"
	"log/slog"
	"syscall"
	"unsafe"

	"golang.org/x/sys/unix"
)

// maxKnownABI is the highest Landlock ABI whose access rights this package
// (and golang.org/x/sys) knows. ABI 7 only added logging flags; newer kernels
// are used at this level, which is still fully enforced for the known rights.
const maxKnownABI = 6

// llThreadSignalFixABI is the first kernel ABI (Linux 6.15) that always
// allows signals between threads of the same process. Go installs Landlock
// per thread (each thread gets its own sibling domain), and the runtime
// signals its own threads (preemption, AllThreadsSyscall), so signal
// scoping is only enabled on kernels with that fix.
const llThreadSignalFixABI = 7

const (
	llFSReadFile = unix.LANDLOCK_ACCESS_FS_READ_FILE
	llFSReadDir  = unix.LANDLOCK_ACCESS_FS_READ_DIR
	llFSWrite    = unix.LANDLOCK_ACCESS_FS_WRITE_FILE
	llFSTruncate = unix.LANDLOCK_ACCESS_FS_TRUNCATE
	llFSRefer    = unix.LANDLOCK_ACCESS_FS_REFER
	llFSIoctlDev = unix.LANDLOCK_ACCESS_FS_IOCTL_DEV

	// rights that apply to regular files (others are directory-only and
	// are rejected by landlock_add_rule on a file)
	llFileRights = unix.LANDLOCK_ACCESS_FS_EXECUTE | llFSWrite | llFSReadFile | llFSTruncate | llFSIoctlDev
)

// LandlockABI returns the kernel's Landlock ABI version (0 = unsupported or
// disabled).
func LandlockABI() int {
	r, _, e := unix.Syscall(unix.SYS_LANDLOCK_CREATE_RULESET, 0, 0, unix.LANDLOCK_CREATE_RULESET_VERSION)
	if e != 0 {
		return 0
	}
	return int(r)
}

// handledFS returns every file system right known at the given ABI. All of
// them are handled, i.e. denied unless a rule grants them.
func handledFS(abi int) uint64 {
	m := uint64(unix.LANDLOCK_ACCESS_FS_EXECUTE | llFSWrite | llFSReadFile | llFSReadDir |
		unix.LANDLOCK_ACCESS_FS_REMOVE_DIR | unix.LANDLOCK_ACCESS_FS_REMOVE_FILE |
		unix.LANDLOCK_ACCESS_FS_MAKE_CHAR | unix.LANDLOCK_ACCESS_FS_MAKE_DIR |
		unix.LANDLOCK_ACCESS_FS_MAKE_REG | unix.LANDLOCK_ACCESS_FS_MAKE_SOCK |
		unix.LANDLOCK_ACCESS_FS_MAKE_FIFO | unix.LANDLOCK_ACCESS_FS_MAKE_BLOCK |
		unix.LANDLOCK_ACCESS_FS_MAKE_SYM)
	if abi >= 2 {
		m |= llFSRefer
	}
	if abi >= 3 {
		m |= llFSTruncate
	}
	if abi >= 5 {
		m |= llFSIoctlDev
	}
	return m
}

// readRights and writeRights are granted on ReadOnly and ReadWrite paths
// (masked by what the ABI handles and, for files, by llFileRights).
const (
	readRights  = llFSReadFile | llFSReadDir
	writeRights = readRights | llFSWrite | llFSTruncate | llFSRefer |
		unix.LANDLOCK_ACCESS_FS_REMOVE_FILE | unix.LANDLOCK_ACCESS_FS_REMOVE_DIR |
		unix.LANDLOCK_ACCESS_FS_MAKE_REG | unix.LANDLOCK_ACCESS_FS_MAKE_DIR
)

// applyLandlock restricts every thread to the given paths and forbids all
// TCP bind/connect. It returns the ABI the ruleset was built for.
func applyLandlock(ro, rw []string, log *slog.Logger) (int, error) {
	kernelABI := LandlockABI()
	if kernelABI < 1 {
		return 0, fmt.Errorf("not supported or disabled by the kernel (needs Linux >= 5.13 with landlock in lsm=)")
	}
	abi := min(kernelABI, maxKnownABI)
	fs := handledFS(abi)

	// struct landlock_ruleset_attr { u64 handled_access_fs; u64
	// handled_access_net; u64 scoped; } grows with the ABI: pass only what
	// the kernel understands.
	var attr [3]uint64
	attr[0] = fs
	size := 8
	if abi >= 4 {
		// Handled but never granted: no bind, no connect.
		attr[1] = unix.LANDLOCK_ACCESS_NET_BIND_TCP | unix.LANDLOCK_ACCESS_NET_CONNECT_TCP
		size = 16
	}
	if abi >= 6 {
		attr[2] = unix.LANDLOCK_SCOPE_ABSTRACT_UNIX_SOCKET
		if kernelABI >= llThreadSignalFixABI {
			attr[2] |= unix.LANDLOCK_SCOPE_SIGNAL
		}
		size = 24
	}
	rfd, _, e := unix.Syscall(unix.SYS_LANDLOCK_CREATE_RULESET, uintptr(unsafe.Pointer(&attr[0])), uintptr(size), 0)
	if e != 0 {
		return 0, fmt.Errorf("landlock_create_ruleset: %w", e)
	}
	defer unix.Close(int(rfd))

	for _, p := range ro {
		if err := addPathRule(int(rfd), p, readRights&fs); err != nil {
			return 0, err
		}
	}
	for _, p := range rw {
		if err := addPathRule(int(rfd), p, writeRights&fs); err != nil {
			return 0, err
		}
	}
	if _, _, e := syscall.AllThreadsSyscall(unix.SYS_LANDLOCK_RESTRICT_SELF, rfd, 0, 0); e != 0 {
		return 0, fmt.Errorf("landlock_restrict_self: %w", e)
	}
	log.Debug("sandbox: landlock applied", "abi", abi, "kernelABI", kernelABI, "ro", ro, "rw", rw,
		"tcp", abi >= 4, "scoped", attr[2])
	return abi, nil
}

// addPathRule grants access below path (or to the file itself).
func addPathRule(rulesetFD int, path string, access uint64) error {
	fd, err := unix.Open(path, unix.O_PATH|unix.O_CLOEXEC, 0)
	if err != nil {
		return fmt.Errorf("open %s: %w", path, err)
	}
	defer unix.Close(fd)
	var st unix.Stat_t
	if err := unix.Fstat(fd, &st); err != nil {
		return fmt.Errorf("stat %s: %w", path, err)
	}
	if st.Mode&unix.S_IFMT != unix.S_IFDIR {
		access &= llFileRights
	}
	// struct landlock_path_beneath_attr is packed: u64 allowed_access, s32 parent_fd.
	var buf [12]byte
	binary.NativeEndian.PutUint64(buf[0:], access)
	binary.NativeEndian.PutUint32(buf[8:], uint32(int32(fd)))
	if _, _, e := unix.Syscall6(unix.SYS_LANDLOCK_ADD_RULE, uintptr(rulesetFD), unix.LANDLOCK_RULE_PATH_BENEATH,
		uintptr(unsafe.Pointer(&buf[0])), 0, 0, 0); e != 0 {
		return fmt.Errorf("landlock_add_rule %s: %w", path, e)
	}
	return nil
}
