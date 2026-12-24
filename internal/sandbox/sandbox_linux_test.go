//go:build linux

package sandbox

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"
	"unsafe"

	"golang.org/x/sys/unix"
)

// The sandbox is irreversible, so it is exercised in a child process: the
// test binary re-executes itself with childEnv set to a mode. The child
// prints one JSON line (childResult), then serves one HTTP request on a
// listener it opened before the sandbox was applied.

const (
	childEnv   = "SPAREME_SANDBOX_CHILD"
	dirEnv     = "SPAREME_SANDBOX_DIR"
	exitCgo    = 77
	exitApply  = 11
	exitListen = 10
)

type childResult struct {
	Report Report            `json:"report"`
	Port   int               `json:"port"`
	Checks map[string]string `json:"checks"` // "ok", "skip: why" or "FAIL: why"
}

func TestMain(m *testing.M) {
	if mode := os.Getenv(childEnv); mode != "" {
		os.Exit(child(mode, os.Getenv(dirEnv)))
	}
	os.Exit(m.Run())
}

// layout of the directory the parent prepares
func paths(base string) (ro, rw, secret string) {
	return filepath.Join(base, "ro"), filepath.Join(base, "rw"), filepath.Join(base, "secret")
}

func child(mode, base string) int {
	ro, rw, secret := paths(base)
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return exitListen
	}
	// a port that is free now, to test that binding it is denied later
	freePort := 0
	if l, err := net.Listen("tcp", "127.0.0.1:0"); err == nil {
		freePort = l.Addr().(*net.TCPAddr).Port
		l.Close()
	}
	log := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelDebug}))
	opts := Options{
		// /proc/self/task only so that the checks below can read every
		// thread's status; the server itself needs nothing from /proc.
		ReadOnly:   []string{ro, filepath.Join(base, "does-not-exist"), "/proc/self/task"},
		ReadWrite:  []string{rw},
		NoNewPrivs: true, Landlock: true, Seccomp: true, DropCaps: true,
		Log: log,
	}
	switch mode {
	case "nested":
		// Simulate a parent sandbox such as the arcade launcher: no caps,
		// no_new_privs, a broad Landlock domain and a seccomp filter that
		// forbids capset and set*id. Apply must still succeed in strict mode.
		if err := simulateParent(base, rw); err != nil {
			if errors.Is(err, syscall.ENOTSUP) {
				return exitCgo
			}
			fmt.Fprintln(os.Stderr, "parent simulation:", err)
			return 12
		}
		opts.Strict = true
	case "user":
		opts.User = "nobody"
	}
	rep, err := Apply(opts)
	if errors.Is(err, errCgo) {
		return exitCgo
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "Apply:", err)
		return exitApply
	}
	if !rep.NoNewPrivs && !rep.Seccomp && rep.LandlockABI == 0 && !rep.CapsDropped {
		// cgo build in non-strict mode or nothing available at all
		if _, _, e := syscall.AllThreadsSyscall(unix.SYS_GETPID, 0, 0, 0); e == syscall.ENOTSUP {
			return exitCgo
		}
	}
	res := childResult{Report: rep, Port: ln.Addr().(*net.TCPAddr).Port, Checks: map[string]string{}}
	check := func(name string, cond bool, skipWhy string, failWhy string, args ...any) {
		switch {
		case skipWhy != "":
			res.Checks[name] = "skip: " + skipWhy
		case cond:
			res.Checks[name] = "ok"
		default:
			res.Checks[name] = "FAIL: " + fmt.Sprintf(failWhy, args...)
		}
	}
	skipUnless := func(on bool, why string) string {
		if on {
			return ""
		}
		return why
	}
	noLL := skipUnless(rep.LandlockABI > 0, "landlock not applied")
	noNet := skipUnless(rep.LandlockABI >= 4, "landlock ABI < 4 (no network rules)")
	noSC := skipUnless(rep.Seccomp, "seccomp not applied")

	// --- allowed access keeps working
	b, err := os.ReadFile(filepath.Join(ro, "allowed.txt"))
	check("read_allowed_file", err == nil && string(b) == "hello", "", "%v", err)
	_, err = os.ReadDir(ro)
	check("list_allowed_dir", err == nil, "", "%v", err)
	err = atomicWrite(filepath.Join(rw, "scores.json"), []byte(`{"a":1}`))
	if err == nil {
		err = atomicWrite(filepath.Join(rw, "scores.json"), []byte(`{"a":2}`))
	}
	check("atomic_write_rw", err == nil, "", "%v", err)
	err = os.WriteFile(filepath.Join(rw, "trunc"), []byte("long content"), 0o600)
	if err == nil {
		err = os.WriteFile(filepath.Join(rw, "trunc"), []byte("x"), 0o600) // O_TRUNC
	}
	check("truncate_rw", err == nil, "", "%v", err)
	err = os.MkdirAll(filepath.Join(rw, "sub", "dir"), 0o700)
	if err == nil {
		err = os.RemoveAll(filepath.Join(rw, "sub"))
	}
	check("mkdir_remove_rw", err == nil, "", "%v", err)
	_ = time.Now().Local().String()
	check("time_zone", true, "", "")

	// --- everything else is denied by Landlock
	err = os.WriteFile(filepath.Join(ro, "new.txt"), []byte("x"), 0o600)
	check("write_ro_denied", errors.Is(err, unix.EACCES), noLL, "got %v", err)
	_, err = os.ReadFile(filepath.Join(secret, "secret.txt"))
	check("read_outside_denied", errors.Is(err, unix.EACCES), noLL, "got %v", err)
	_, err = os.ReadFile("/etc/passwd")
	check("read_etc_passwd_denied", errors.Is(err, unix.EACCES), noLL, "got %v", err)
	c, err := net.DialTimeout("tcp", ln.Addr().String(), 2*time.Second)
	if c != nil {
		c.Close()
	}
	check("tcp_connect_denied", errors.Is(err, unix.EACCES), noNet, "got %v", err)
	l2, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", freePort))
	if l2 != nil {
		l2.Close()
	}
	check("tcp_bind_denied", errors.Is(err, unix.EACCES), noNet, "got %v", err)

	// --- seccomp
	_, err = syscall.ForkExec("/bin/true", []string{"true"}, &syscall.ProcAttr{})
	check("exec_denied", errors.Is(err, unix.EPERM), noSC, "got %v", err)
	if noSC == "" {
		check("fork_denied", rawFork() == unix.EPERM, "", "clone without CLONE_THREAD not denied")
		path, _ := unix.BytePtrFromString("/bin/true")
		_, _, e := unix.RawSyscall(unix.SYS_EXECVE, uintptr(unsafe.Pointer(path)), 0, 0)
		check("execve_denied", e == unix.EPERM, "", "got %v", e)
		_, _, e = unix.RawSyscall(unix.SYS_PTRACE, unix.PTRACE_TRACEME, 0, 0)
		check("ptrace_denied", e == unix.EPERM, "", "got %v", e)
		_, _, e = unix.RawSyscall(unix.SYS_SETUID, 0, 0, 0)
		check("setuid_denied", e == unix.EPERM, "", "got %v", e)
		_, _, e = unix.RawSyscall(unix.SYS_UNSHARE, unix.CLONE_NEWUSER, 0, 0)
		check("unshare_denied", e == unix.EPERM, "", "got %v", e)
		_, err = unix.MemfdCreate("x", 0)
		check("memfd_denied", errors.Is(err, unix.EPERM), "", "got %v", err)
		fd, err := unix.Socket(unix.AF_NETLINK, unix.SOCK_RAW, 0)
		if err == nil {
			unix.Close(fd)
		}
		check("netlink_socket_denied", errors.Is(err, unix.EAFNOSUPPORT), "", "got %v", err)
		fd, err = unix.Socket(unix.AF_PACKET, unix.SOCK_RAW, 0)
		if err == nil {
			unix.Close(fd)
		}
		check("packet_socket_denied", errors.Is(err, unix.EAFNOSUPPORT), "", "got %v", err)
		fd, err = unix.Socket(unix.AF_INET, unix.SOCK_STREAM, 0)
		if err == nil {
			unix.Close(fd)
		}
		check("inet_socket_allowed", err == nil, "", "got %v", err)
		fd, err = unix.Socket(unix.AF_INET, unix.SOCK_STREAM, unix.IPPROTO_MPTCP)
		if err == nil {
			unix.Close(fd)
		}
		check("mptcp_socket_denied", errors.Is(err, unix.EPROTONOSUPPORT), "", "got %v", err)
	} else {
		for _, n := range []string{"fork_denied", "execve_denied", "ptrace_denied", "setuid_denied", "memfd_denied", "netlink_socket_denied"} {
			check(n, false, noSC, "")
		}
	}

	// --- process attributes on every thread
	st := allThreadStatus()
	check("no_new_privs_all_threads", allEqual(st, "NoNewPrivs", "1"), skipUnless(rep.NoNewPrivs, "no_new_privs not applied"), "%v", pick(st, "NoNewPrivs", "Seccomp", "CapEff", "CapPrm", "CapInh", "CapAmb"))
	check("seccomp_all_threads", allEqual(st, "Seccomp", "2"), noSC, "%v", pick(st, "NoNewPrivs", "Seccomp", "CapEff", "CapPrm", "CapInh", "CapAmb"))
	zero := "0000000000000000"
	capsOK := allEqual(st, "CapEff", zero) && allEqual(st, "CapPrm", zero) && allEqual(st, "CapInh", zero) && allEqual(st, "CapAmb", zero)
	check("caps_empty_all_threads", capsOK, skipUnless(rep.CapsDropped, "caps not dropped"), "%v", pick(st, "NoNewPrivs", "Seccomp", "CapEff", "CapPrm", "CapInh", "CapAmb"))
	d, _, _ := unix.RawSyscall(unix.SYS_PRCTL, unix.PR_GET_DUMPABLE, 0, 0)
	check("not_dumpable", d == 0, "", "dumpable=%d", d)
	var rl unix.Rlimit
	_ = unix.Getrlimit(unix.RLIMIT_CORE, &rl)
	check("no_core_dumps", rl.Cur == 0 && rl.Max == 0, "", "%+v", rl)

	if mode == "user" {
		check("uid_switched", os.Getuid() != 0 && os.Geteuid() != 0, skipUnless(rep.UserSwitched, "not switched"), "uid=%d", os.Getuid())
		capSkip := skipUnless(rep.UserSwitched && rep.CapsDropped, "not switched or caps not dropped")
		check("bounding_set_empty", allEqual(st, "CapBnd", zero), capSkip, "%v", st["CapBnd"])
		sb, _, _ := unix.RawSyscall(unix.SYS_PRCTL, unix.PR_GET_SECUREBITS, 0, 0)
		check("securebits_locked", sb&lockedSecureBits == lockedSecureBits, capSkip, "securebits=%#x", sb)
	}

	// --- the Go runtime still works: preemption signals between threads
	// (Landlock signal scoping), GC, many threads.
	runtimeOK := exerciseRuntime()
	check("go_runtime", runtimeOK, "", "goroutines did not finish")

	out, _ := json.Marshal(res)
	fmt.Println(string(out))

	// Serve one request on the listener that was opened before Apply.
	done := make(chan struct{})
	var once sync.Once
	srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, "pong")
		once.Do(func() { close(done) })
	})}
	go func() { _ = srv.Serve(ln) }()
	select {
	case <-done:
	case <-time.After(10 * time.Second):
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
	return 0
}

// atomicWrite writes via temp file + fsync + rename, as the server does.
func atomicWrite(path string, data []byte) error {
	f, err := os.CreateTemp(filepath.Dir(path), ".tmp-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if _, err := f.Write(data); err != nil {
		f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	return os.Rename(f.Name(), path)
}

// rawFork tries to create a process with clone(SIGCHLD). If the filter
// failed to deny it, the child exits immediately.
func rawFork() unix.Errno {
	r, _, e := unix.RawSyscall6(unix.SYS_CLONE, uintptr(unix.SIGCHLD), 0, 0, 0, 0, 0)
	if e == 0 && r == 0 {
		unix.RawSyscall(unix.SYS_EXIT_GROUP, 0, 0, 0)
	}
	if e == 0 {
		var ws unix.WaitStatus
		_, _ = unix.Wait4(int(r), &ws, 0, nil)
	}
	return e
}

func exerciseRuntime() bool {
	var wg sync.WaitGroup
	deadline := time.Now().Add(150 * time.Millisecond)
	for i := 0; i < 4*runtime.GOMAXPROCS(0); i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			x := 0
			for time.Now().Before(deadline) { // tight loop: needs async preemption
				x++
			}
			_ = make([]byte, 1<<16)
		}()
	}
	ch := make(chan struct{})
	go func() { wg.Wait(); runtime.GC(); close(ch) }()
	select {
	case <-ch:
		return true
	case <-time.After(10 * time.Second):
		return false
	}
}

// allThreadStatus returns field -> values of every thread's status file.
func allThreadStatus() map[string][]string {
	out := map[string][]string{}
	tasks, _ := filepath.Glob("/proc/self/task/*/status")
	for _, t := range tasks {
		b, err := os.ReadFile(t)
		if err != nil {
			out["error"] = append(out["error"], err.Error())
			continue
		}
		for _, line := range strings.Split(string(b), "\n") {
			k, v, ok := strings.Cut(line, ":")
			if ok {
				out[k] = append(out[k], strings.TrimSpace(v))
			}
		}
	}
	return out
}

func pick(st map[string][]string, keys ...string) map[string][]string {
	out := map[string][]string{}
	for _, k := range keys {
		out[k] = st[k]
	}
	return out
}

func allEqual(st map[string][]string, key, want string) bool {
	vs := st[key]
	if len(vs) == 0 {
		return false
	}
	for _, v := range vs {
		if v != want {
			return false
		}
	}
	return true
}

// simulateParent confines the process the way a parent sandbox (the arcade
// launcher's game helper) would before our Apply runs.
func simulateParent(base, rw string) error {
	if _, _, e := syscall.AllThreadsSyscall(unix.SYS_PRCTL, unix.PR_SET_NO_NEW_PRIVS, 1, 0); e != 0 {
		return e
	}
	if err := dropCapabilities(); err != nil {
		return err
	}
	if LandlockABI() > 0 {
		if _, err := applyLandlock([]string{base, "/etc", "/usr", "/proc/self/task"}, []string{rw}, slog.New(slog.NewTextHandler(io.Discard, nil))); err != nil {
			return err
		}
	}
	// parent filter: capset and setuid fail with EPERM, everything else allowed
	ret := func(v uint32) unix.SockFilter { return unix.SockFilter{Code: bpfRetK, K: v} }
	f := []unix.SockFilter{
		{Code: bpfLdWAbs, K: offNr},
		{Code: bpfJeqK, Jt: 2, Jf: 0, K: uint32(unix.SYS_CAPSET)},
		{Code: bpfJeqK, Jt: 1, Jf: 0, K: uint32(unix.SYS_SETUID)},
		ret(unix.SECCOMP_RET_ALLOW),
		ret(unix.SECCOMP_RET_ERRNO | uint32(unix.EPERM)),
	}
	prog := unix.SockFprog{Len: uint16(len(f)), Filter: &f[0]}
	if _, _, e := unix.Syscall(unix.SYS_SECCOMP, unix.SECCOMP_SET_MODE_FILTER, unix.SECCOMP_FILTER_FLAG_TSYNC, uintptr(unsafe.Pointer(&prog))); e != 0 {
		return fmt.Errorf("parent seccomp: %w", e)
	}
	return nil
}

func prepare(t *testing.T, worldWritable bool) string {
	t.Helper()
	base := t.TempDir()
	ro, rw, secret := paths(base)
	for _, d := range []string{ro, rw, secret} {
		if err := os.Mkdir(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(ro, "allowed.txt"), []byte("hello"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(secret, "secret.txt"), []byte("s3cret"), 0o644); err != nil {
		t.Fatal(err)
	}
	if worldWritable {
		// for the user switch test: the unprivileged user must reach these
		for _, d := range []string{base, filepath.Dir(base)} {
			_ = os.Chmod(d, 0o755)
		}
		_ = os.Chmod(rw, 0o777)
	}
	return base
}

func runChild(t *testing.T, mode string, base string) childResult {
	t.Helper()
	cmd := exec.Command(os.Args[0], "-test.run=^$")
	cmd.Env = append(os.Environ(), childEnv+"="+mode, dirEnv+"="+base)
	var stderr strings.Builder
	cmd.Stderr = &stderr
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	lines := make(chan string, 1)
	go func() {
		sc := bufio.NewScanner(stdout)
		sc.Buffer(make([]byte, 1<<20), 1<<20)
		for sc.Scan() {
			if strings.HasPrefix(sc.Text(), "{") {
				lines <- sc.Text()
				break
			}
		}
		_, _ = io.Copy(io.Discard, stdout)
		close(lines)
	}()
	var line string
	select {
	case line = <-lines:
	case <-time.After(30 * time.Second):
		_ = cmd.Process.Kill()
		t.Fatalf("child timed out; stderr:\n%s", stderr.String())
	}
	var res childResult
	if line != "" {
		if err := json.Unmarshal([]byte(line), &res); err != nil {
			t.Fatalf("bad child output %q: %v", line, err)
		}
		// The child serves one HTTP request on its pre-opened listener.
		cl := &http.Client{Timeout: 5 * time.Second}
		resp, err := cl.Get(fmt.Sprintf("http://127.0.0.1:%d/", res.Port))
		if err != nil {
			t.Errorf("HTTP request to sandboxed child: %v", err)
		} else {
			body, _ := io.ReadAll(resp.Body)
			resp.Body.Close()
			if string(body) != "pong" {
				t.Errorf("HTTP body %q", body)
			}
		}
	}
	err = cmd.Wait()
	code := 0
	var ee *exec.ExitError
	if errors.As(err, &ee) {
		code = ee.ExitCode()
	} else if err != nil {
		t.Fatal(err)
	}
	if code == exitCgo {
		t.Skip("test binary built with cgo; run with CGO_ENABLED=0")
	}
	if code != 0 || line == "" {
		t.Fatalf("sandbox child (%s) exited with %d; stderr:\n%s", mode, code, stderr.String())
	}
	t.Logf("report: %s", res.Report)
	for name, v := range res.Checks {
		switch {
		case v == "ok":
			t.Logf("  ok    %s", name)
		case strings.HasPrefix(v, "skip"):
			t.Logf("  SKIP  %s (%s)", name, strings.TrimPrefix(v, "skip: "))
		default:
			t.Errorf("  FAIL  %s: %s", name, v)
		}
	}
	return res
}

func TestApplyInChild(t *testing.T) {
	base := prepare(t, false)
	res := runChild(t, "full", base)
	if _, err := os.Stat(filepath.Join(base, "rw", "scores.json")); err != nil {
		t.Error("child could not write to the read-write dir")
	}
	if res.Report.LandlockABI == 0 {
		t.Logf("Landlock unavailable here (kernel ABI %d)", LandlockABI())
	}
}

func TestApplyNestedStrict(t *testing.T) {
	runChild(t, "nested", prepare(t, false))
}

func TestApplyUserSwitch(t *testing.T) {
	if os.Geteuid() != 0 {
		t.Skip("needs root")
	}
	if _, err := user.Lookup("nobody"); err != nil {
		t.Skip("no user nobody")
	}
	base := prepare(t, true)
	// the unprivileged user must be able to traverse to the temp dir
	for d := filepath.Dir(base); d != "/"; d = filepath.Dir(d) {
		if fi, err := os.Stat(d); err == nil && fi.Mode().Perm()&0o001 == 0 {
			t.Skipf("%s is not traversable by other users", d)
		}
	}
	res := runChild(t, "user", base)
	if !res.Report.UserSwitched {
		t.Error("user not switched")
	}
}

func TestLandlockABI(t *testing.T) {
	t.Logf("kernel Landlock ABI: %d (package uses up to %d)", LandlockABI(), maxKnownABI)
}
