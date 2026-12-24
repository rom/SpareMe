//go:build linux

package sandbox

// Classic BPF opcodes.
const (
	bpfLdWAbs = 0x20 // BPF_LD | BPF_W | BPF_ABS
	bpfJeqK   = 0x15 // BPF_JMP | BPF_JEQ | BPF_K
	bpfJgeK   = 0x35 // BPF_JMP | BPF_JGE | BPF_K
	bpfJsetK  = 0x45 // BPF_JMP | BPF_JSET | BPF_K
	bpfRetK   = 0x06 // BPF_RET | BPF_K

	// struct seccomp_data { int nr; u32 arch; u64 ip; u64 args[6]; }
	offNr   = 0
	offArch = 4
	// low 32 bits of args[0] (both supported architectures are little endian)
	offArg0 = 16
	offArg2 = 32
)
