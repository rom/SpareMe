//go:build linux && arm64

package sandbox

import "golang.org/x/sys/unix"

const (
	auditArch = unix.AUDIT_ARCH_AARCH64
	x32Bit    = 0 // no x32-like ABI on arm64
)

// deniedArch are arm64-only system calls that are denied as well (arm64
// has no fork, vfork or mknod; clone covers them).
var deniedArch = []uintptr{unix.SYS_NFSSERVCTL}
