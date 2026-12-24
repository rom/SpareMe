# SpareMe: security

SpareMe is a game, but it is also a network service that strangers can
reach. A web game seldom holds valuable data. The risk is that the host it
runs on gets compromised through it. This document gives the threat model
and every layer of defence, from the browser down to the kernel, and how to
verify each one. Installation and configuration are in
[USAGE.md](USAGE.md), and the architecture is in [DESIGN.md](DESIGN.md).

## 1. Threat model

| Asset | Threats |
|-------|---------|
| The host | A remotely exploitable bug in the server (or in a library it uses) leading to code execution, reading files, lateral movement into the local network, persistence |
| TLS private key | Theft through a compromised process or careless file permissions |
| Top 10 list, profiles, XP | Forged scores, a hostile or oversized request corrupting `scores.json` / `profiles.json`, a crash during a write leaving a truncated file |
| Players | Script injection through player names, clickjacking, the page being framed by a hostile site, data leaking to third parties |
| Availability | Request floods, slow clients, huge bodies, memory exhaustion |

**Out of scope:** network-level DoS, a malicious administrator, and the
security of the browser itself. Cheating by the local human player is
mostly out of scope too: the physics and the computer opponent run in the
browser (see below), so a determined player can always forge a good
result. The server makes this unattractive and keeps it from hurting
anyone else (see "The trust model").

**Design principles:**

- **The server owns the score.** The browser plays the game, because a
  smooth physics simulation at 60 frames per second has to run next to the
  screen. The server decides everything that is shared: it keeps the game
  (rules, alley, difficulty, length, level), replays every throw on its own
  score sheet, computes the points and the XP
  itself and ignores any score the client sends.
- **The process needs almost nothing.** It is one static binary with
  embedded assets. It accepts connections on sockets it opened at startup,
  reads a few files and writes one directory. It never connects anywhere,
  never binds a new port and never executes a program. Every layer below
  turns "does not" into "cannot".
- **Defence in depth.** The built-in sandbox, systemd, and SELinux or
  AppArmor each enforce this independently. Each still holds if another
  is disabled, misconfigured or bypassed.

## 2. Layers at a glance

```
 browser   strict CSP (no inline script, no JS eval, 'self' only) · frame-ancestors
           COOP/CORP · nosniff · Referrer-Policy · Permissions-Policy · HSTS (TLS)
 HTTP      body and header limits · timeouts · per-IP rate limits · input validation
           atomic JSON writes · trusted-proxy allow-list for client IPs
 TLS       TLS 1.2+ · ECDSA certificates · key 0640 root:spareme · hot reload
 process   user switch · no capabilities · no_new_privs · not dumpable · no core
           Landlock (files, no TCP bind/connect, scoping) · seccomp (no exec/fork/ptrace …)
 service   systemd: ProtectSystem=strict, NoExecPaths, PrivateUsers, SocketBindAllow,
           SystemCallFilter, empty CapabilityBoundingSet …  (exposure 1.1 "OK")
 MAC       SELinux domain spareme_t   ·   AppArmor profile spareme
```

## 3. Browser and HTTP

The server sets the following on every response. The server code holds the
exact values.

| Header | Purpose |
|--------|---------|
| `Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob: data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors …` | Only the game's own scripts run, with no inline script, no `style=` attributes, no JavaScript `eval` and no third-party hosts. `'wasm-unsafe-eval'` lets the page compile WebAssembly, which the Rapier physics engine needs; it does not allow JavaScript from strings. The UI follows the same rules (the table, the balls, the venues, the music and the sound are all generated in the browser), so an injected `<script>` or `onerror=` does nothing. |
| `frame-ancestors` (part of the CSP, set with `-frame-ancestors`) | Who may embed the game in a frame. The default is `'self'`. Inside the arcade launcher, set it to the launcher's origin. This stops clickjacking by other sites. |
| `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin` | Isolates the page's browsing context and stops other sites from loading its resources. |
| `X-Content-Type-Options: nosniff` | No MIME sniffing of responses. |
| `Referrer-Policy: no-referrer` | Nothing leaks to other sites (there are no external links anyway). |
| `Permissions-Policy` | Turns off camera, microphone, geolocation, payment, USB and similar browser features. Full screen and autoplay stay available to the game itself. |
| `Strict-Transport-Security` | With TLS only. Browsers then never use plain HTTP again. |

**Request handling:**

- **Limits.** Request bodies are capped (the game's JSON messages are small)
  and so is the header size. Read, write and idle timeouts protect against
  slowloris-style clients.
- **Rate limits.** Each client IP has a token bucket. Requests beyond it get
  `429 Too Many Requests`. Client IPs come from `X-Forwarded-For` only when
  the direct peer is listed in `-trusted-proxies`, for example the arcade
  launcher or your reverse proxy on `127.0.0.1/32,::1/128`. Otherwise the
  header is ignored and cannot be used to dodge the limit.
- **Input validation.** Every value from the client is checked against an
  allow-list or a range before use: player names (length, printable
  characters, no bidi or control characters), rules, alley, difficulty,
  bowler, length, level and every throw in a report.
  Key bindings, colours and costumes never reach the server: they live
  in the browser's `localStorage`. Unknown JSON fields are rejected. Names are always inserted as
  text, never as HTML.
- **Atomic writes.** `scores.json` and `profiles.json` are written to a
  temporary file in the same directory (mode 0600), flushed with `fsync` and
  then renamed over the old file. A crash or a full disk never leaves a
  half-written file. The files are size-limited when read back.
- **No secrets in the browser.** The client stores only settings in
  `localStorage`. There are no cookies to steal.

### The trust model

A report lists the throws of a finished game: the points of each and whether
it cleared the pins. Before the server accepts one:

- the game must exist, belong to the same client address and not be over;
- the Go twin of the client's score sheet (`internal/game/score.go`) must
  accept every throw: no more pins than are standing, no throw after the end,
  and no frame missing. The total is the server's own sum, not the client's;
- trick levels must stay within their balls and pins and reach their goal;
- at least `-min-throw-seconds` (default 1.5) per throw must have passed on
  the server's clock since the game started.

The points and the XP come from the server's own formula
(`internal/game/match.go`), scaled by the difficulty. A finished game goes on
the top list once (`POST /api/scores`); a second submission is refused. Solo
levels unlock on the server, per difficulty, only after the level before was
won. Someone who forges a report can still claim a good game, since the pins
fall in the browser, but never an arbitrary number, and they cannot
change anybody else's entries.


## 4. TLS

- Built-in TLS (`-tls-cert`, `-tls-key`) with TLS 1.2 as the minimum and
  modern cipher suites only. Both helper scripts create ECDSA P-256 keys.
- `/etc/spareme/tls/` is `root:spareme 0750`, `key.pem` is
  `0640` and `cert.pem` is `0644`. The service can read the key but cannot
  change or replace it. Under SELinux the files are `spareme_cert_t`,
  which the domain can only read.
- **Hot reload.** The server re-reads the certificate and key on `SIGHUP`
  (`systemctl reload spareme`) and when their modification time
  changes. `spareme-certs-reload.path` triggers the reload as soon as
  the files change. If the new pair is invalid, the server keeps the old one
  and logs an error.
- `scripts/gen-selfsigned.sh` creates a self-signed certificate for a LAN or
  for testing. `scripts/letsencrypt.sh` gets a Let's Encrypt certificate
  with certbot. In webroot mode the running server answers the http-01
  challenge on `-http-redirect-port 80` from `-acme-webroot` (default
  `/var/lib/spareme/acme`), so renewals cause no downtime. The deploy
  hook copies the certificate atomically and reloads the server.
- `-http-redirect-port` serves only redirects to HTTPS and files below
  `/.well-known/acme-challenge/`. Challenge names are checked against the
  ACME token alphabet, so `..` or other paths cannot get through.

## 5. Process sandbox (`internal/sandbox`)

The server confines itself once all listeners are open and the
configuration and TLS files have been loaded, before it serves its first
request. It is on by default (`-sandbox=true`). Each mechanism has its own
switch: `-landlock`, `-seccomp`, `-drop-caps`, `-no-new-privs`. If a
mechanism is not available (an old kernel, Landlock not in `lsm=`), the
server logs a warning and continues with the rest. With `-sandbox-strict`
it refuses to start instead.

The startup log summarises what was applied, for example:

```
sandbox: user=unchanged no_new_privs=on caps=dropped landlock=abi6 seccomp=on
```

These are the steps, in order:

1. **Secure bits and bounding set** (only with `CAP_SETPCAP`, i.e. when
   started as root). `SECBIT_NOROOT`, `SECBIT_NO_CAP_AMBIENT_RAISE` and
   `SECBIT_KEEP_CAPS` off are set and locked, and the capability bounding
   set is emptied.
2. **User switch** (only when started as root). The server switches to
   `-user`/`-group` (default `spareme`) on all threads. It drops
   supplementary groups and sets the real, effective and saved IDs. The
   switch is verified: a later `setuid(0)` must fail. Under systemd the
   service already starts unprivileged, so this step is skipped.
3. **No core dumps, not dumpable.** `RLIMIT_CORE=0` and `PR_SET_DUMPABLE=0`.
   Memory (and with it the TLS key) never lands in a core file, and other
   processes of the same user cannot `ptrace` it or read `/proc/PID/mem`.
4. **`no_new_privs`** on every thread. Nothing can gain privileges again,
   neither through setuid binaries nor through file capabilities.
5. **Capabilities.** The ambient, inheritable, permitted and effective sets
   are cleared on every thread. If the port needed `CAP_NET_BIND_SERVICE`,
   the socket is already bound and the capability goes here.
6. **Landlock** (Linux ≥ 5.13; the best ABI that both the kernel and the
   code know is negotiated, currently up to ABI 6):

   | Access | Allowed |
   |--------|---------|
   | read | the configuration file, the TLS directory, the ACME webroot, `-static-dir` (development only), `/etc/localtime`, `/usr/share/zoneinfo` |
   | read + write (create, truncate, rename, delete) | only the data directory (`/var/lib/spareme`) |
   | execute | nothing |
   | TCP bind (ABI ≥ 4) | nothing. The listeners are already open. |
   | TCP connect (ABI ≥ 4) | nothing. The server has no outbound connections, so a compromised process cannot reach the local network, cloud metadata endpoints or the internet. |
   | abstract unix sockets (ABI ≥ 6) | only inside its own domain |
   | signals (ABI ≥ 6) | only inside its own domain. This is enabled on kernels with Landlock ABI ≥ 7, which always allow signals between threads of one process. The Go runtime relies on those. |

   The rights are handled by ABI: `REFER` from ABI 2, `TRUNCATE` from ABI 3
   and `IOCTL_DEV` from ABI 5. Rules are tied to inodes, so the server grants
   the TLS **directory**, not the files. A certificate replaced by rename
   (as the deploy hooks do) therefore stays readable. Everything Go loads
   lazily (the time zone, the MIME table) is loaded before the sandbox is
   applied.
7. **seccomp-bpf**, synchronised to all threads (`TSYNC`):
   - a system call from a foreign architecture (e.g. i386 via `int 0x80`)
     kills the process, and the x32 ABI is rejected;
   - `clone` is only allowed with `CLONE_THREAD`, so no `fork` and no
     `vfork`. `clone3` returns `ENOSYS`, because its flags cannot be
     inspected, and Go falls back to `clone`;
   - `socket` is allowed only for `AF_INET`, `AF_INET6` and `AF_UNIX`, and
     not with `IPPROTO_MPTCP`. Landlock's TCP rules do not cover MPTCP
     sockets, which Go 1.24 uses for listeners by default. Go falls back to
     plain TCP.
   - these fail with `EPERM`: `execve`, `execveat`, `memfd_create`,
     `memfd_secret`, `ptrace`, `process_vm_readv`/`writev`,
     `process_madvise`, `kcmp`, `pidfd_getfd`; kernel modules, `kexec`,
     `reboot`; `mount` and the new mount API, `umount2`, `pivot_root`,
     `chroot`, `unshare`, `setns`; `bpf`, `perf_event_open`,
     `userfaultfd`, `io_uring_*`, keyrings, `open_by_handle_at`,
     `fanotify_init`, `quotactl`, `acct`, `swapon`/`swapoff`, `syslog`,
     `mknod*`, NUMA memory policy calls; clock and host name changes; all
     `set*id`, `setgroups`, `capset` and `personality`; the Landlock calls
     (the sandbox is sealed); on amd64 also `iopl`, `ioperm`,
     `modify_ldt`, `uselib` and the obsolete calls.

The sandbox needs `syscall.AllThreadsSyscall`, which only works in binaries
built with `CGO_ENABLED=0` (the default build). A cgo build still gets
`no_new_privs` and seccomp, through seccomp's thread sync. It logs a warning,
or with `-sandbox-strict` refuses to start.

### Inside the arcade launcher (nested sandbox)

When [Arcade](https://github.com/rom/arcadelauncher) runs SpareMe as
one of its games, the launcher already confines the process before
SpareMe's `main` runs:

- an unprivileged helper with `no_new_privs` and no capabilities;
- rlimits;
- its own Landlock domain: read the game directory, read and write only
  `dataDir/games/spareme`, bind only the game's loopback port, no
  connect;
- a seccomp filter that also forbids `capset` and `set*id`.

SpareMe's own sandbox then nests inside it:

| Step | Inside the launcher |
|------|---------------------|
| user switch | skipped (not root) |
| secure bits, bounding set | not possible without `CAP_SETPCAP`; silently skipped |
| `no_new_privs` | already set; setting it again is harmless |
| capabilities | already empty, so `capset` is not called at all. A parent filter that forbids `capset` is no problem. |
| Landlock | stacks: a second domain is added and the result is the intersection of both. The game ends up even narrower than the launcher made it. |
| seccomp | stacks: both filters run and the stricter answer wins |

So `-sandbox-strict` works under the launcher as well. Start the game with
the launcher's placeholders, e.g.
`-listen {address} -port {port} -data-dir {data} -trusted-proxies 127.0.0.1/32,::1/128 -frame-ancestors <launcher origin> -exit-url <launcher URL>`.
The launcher is the reverse proxy, hence `-trusted-proxies`.
`-frame-ancestors` lets the launcher frame the game, and nobody else.
In this setup the launcher's systemd unit and its MAC domain
(`arcade_game_t` / `arcade//game`) apply instead of the ones below.

## 6. systemd

`deploy/systemd/spareme.service` puts a second, independent box
around the process. `systemd-analyze security spareme.service` rates
it **1.1 "OK"** (lower is better; an unhardened service scores 9.6). With the
optional `CAP_NET_BIND_SERVICE` for ports 80/443 the score is about 1.4.

| Settings | Effect |
|----------|--------|
| `User=spareme` (a static system user, not `DynamicUser=`, so the TLS directory can be group-readable), `PrivateUsers=yes`, `CapabilityBoundingSet=` (empty), `AmbientCapabilities=`, `NoNewPrivileges=yes`, `SecureBits=noroot-locked` | No root and no capabilities, not even inside a user namespace |
| `ProtectSystem=strict`, `StateDirectory=spareme` (0700), `ConfigurationDirectory=spareme` (read-only), `ProtectHome=yes`, `PrivateTmp=yes`, `InaccessiblePaths=…`, `UMask=0077` | Read-only OS. The only writable place is the state directory, and new files are private. |
| `NoExecPaths=/`, `ExecPaths=/usr/local/bin/spareme` | Nothing else can be executed: no shell, no interpreter, no downloaded payload. `ExecReload=` uses `+/bin/kill`, which runs outside this rule. |
| `PrivateDevices=yes`, `DevicePolicy=closed`, `ProtectKernelTunables/Modules/Logs`, `ProtectControlGroups`, `ProtectClock`, `ProtectHostname`, `ProtectProc=invisible`, `ProcSubset=pid` | No devices and no kernel knobs. Other processes are invisible. |
| `RestrictNamespaces=yes`, `RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX`, `PrivateIPC=yes`, `RestrictRealtime`, `RestrictSUIDSGID`, `RemoveIPC`, `LockPersonality`, `MemoryDenyWriteExecute`, `KeyringMode=private` | No namespace tricks, no raw/netlink/packet sockets, no W^X violations |
| `SocketBindDeny=any` + `SocketBindAllow=tcp:8300 tcp:443 tcp:80` | Even with a bug, no other port can be bound. Adjust it when you change `-port`. |
| `SystemCallArchitectures=native`, `SystemCallFilter=@system-service` minus `@privileged @resources @mount @debug @cpu-emulation @obsolete @raw-io @reboot @swap @module @clock @keyring @setuid @pkey`, plus `prlimit64 prctl seccomp landlock_*` | A system call allow-list at the service level. It re-allows exactly what the built-in sandbox needs to tighten things further. |
| `ExecStartPre=… -check-config` | A broken configuration never starts |
| `MemoryMax=512M`, `MemoryHigh=384M`, `TasksMax=256`, `CPUQuota=200%`, `LimitNOFILE=8192`, `LimitCORE=0`, `LimitFSIZE=256M`, `MemorySwapMax=0` | A runaway process cannot take the host down |
| `IPAddressDeny=` / `IPAddressAllow=` (commented) | Optional: restrict who may play, e.g. LAN only. This also filters incoming traffic, so it is not on by default. |

Ports below 1024: uncomment the `CAP_NET_BIND_SERVICE` lines and
`SystemCallFilter=capset`, and set `PrivateUsers=no`. A capability inside a
private user namespace does not count for the host's network namespace. The
server drops the capability right after binding. An alternative that keeps
the score at 1.1 is a firewall redirect (443 → 8443, 80 → 8080).

## 7. SELinux

`deploy/selinux/` (`spareme.te`, `.fc`, `.if`; built and loaded by
`build.sh`, which `scripts/install.sh` calls when SELinux is enabled)
defines the domain **`spareme_t`**. systemd enters it when it runs
`/usr/local/bin/spareme` (`spareme_exec_t`).

| Type | Labels | Access from `spareme_t` |
|------|--------|-------------------------------|
| `spareme_etc_t` | `/etc/spareme(/.*)?` | read |
| `spareme_cert_t` | `/etc/spareme/tls(/.*)?` | read |
| `spareme_var_lib_t` | `/var/lib/spareme(/.*)?` | manage (scores, profiles, ACME webroot) |
| `spareme_port_t` | tcp 8300 (`build.sh -p PORT` labels other ports) | `name_bind` only |
| `http_port_t` | tcp 80, 443 (from the base policy) | `name_bind` only |

There is no `name_connect` permission at all, so no outbound connections.
There is no `execute` permission on any file type: the only executable is
the entrypoint, run by systemd. `neverallow` rules guard that the domain
can never execute or write its configuration and certificates. Interfaces
for other domains: `spareme_read_config`,
`spareme_manage_certs` (e.g. for a certbot domain) and
`spareme_manage_var_lib` (ACME webroot).

```bash
sudo deploy/selinux/build.sh -p 8300
ps -eZ | grep spareme_t
semanage port -l | grep spareme
sudo ausearch -m AVC -ts recent -c spareme   # should be empty
```

## 8. AppArmor

On Debian, Ubuntu and SUSE, `deploy/apparmor/usr.local.bin.spareme`
holds the profile `spareme`, which attaches to
`/usr/local/bin/spareme`. It allows:

- reading `/etc/spareme/**`;
- `owner` read/write under `/var/lib/spareme/**`;
- reading the ACME webroot (written by root/certbot);
- TCP over inet and inet6;
- the few runtime files Go reads (`somaxconn`, `hpage_pmd_size`, the time
  zone, `mime.types`, its own `/proc` entries).

It denies all execution (`deny /** x`), raw, packet and netlink sockets,
ptrace, mount, kernel sysctl writes, shadow files and home directories.

```bash
sudo aa-status | grep spareme
cat /proc/$(pidof spareme)/attr/current      # spareme (enforce)
sudo journalctl -k | grep 'apparmor="DENIED"'      # should be empty
```

## 9. Verifying the hardening

After `scripts/install.sh`:

```bash
pid=$(systemctl show -p MainPID --value spareme)

# systemd's view (expect 1.1 "OK")
systemd-analyze security spareme.service

# built-in sandbox: what was applied
journalctl -u spareme -b | grep -i sandbox

# no_new_privs=1, seccomp mode 2 (filter), two or more filters (systemd's
# and the server's), all capability sets zero
grep -E 'NoNewPrivs|Seccomp|Cap(Inh|Prm|Eff|Bnd|Amb)' /proc/$pid/status

# user, groups
ps -o user,group,pid,cmd -p "$pid"

# only the expected listening sockets, no outbound connections
ss -tnp | grep "pid=$pid"
ss -tlnp | grep "pid=$pid"

# Landlock is available (kernel side)
cat /sys/kernel/security/lsm            # must contain "landlock"

# security headers
curl -skI https://localhost:8300/ | grep -iE \
  'content-security-policy|cross-origin|x-content-type|referrer-policy|permissions-policy|strict-transport'

# TLS
openssl s_client -connect localhost:8300 -servername localhost </dev/null 2>/dev/null \
  | openssl x509 -noout -subject -dates -ext subjectAltName

# certificate hot reload (look for the reload line in the log)
sudo systemctl reload spareme && journalctl -u spareme -n 5

# rate limiting: expect some 429 responses
for i in $(seq 300); do curl -sk -o /dev/null -w '%{http_code}\n' https://localhost:8300/; done | sort | uniq -c
```

The sandbox has its own tests. They apply it in a child process and check
the following:

- the allowed file is readable and the data directory is writable (atomic
  rename, truncate, mkdir);
- everything else is denied: other files, `/etc/passwd`, TCP bind and
  connect;
- `execve`, `fork`, `ptrace`, `setuid`, `unshare`, `memfd_create`, netlink,
  packet and MPTCP sockets fail;
- `no_new_privs`, seccomp and empty capability sets are in place on every
  thread;
- the Go runtime (preemption, GC) and an HTTP request on the pre-opened
  listener still work.

They also cover the nested case, a simulated parent sandbox in strict mode,
and the user switch:

```bash
CGO_ENABLED=0 go test -v ./internal/sandbox/        # as root, the user switch test also runs
```

Checks that the kernel cannot support (e.g. no Landlock) are reported as
skipped, not as failures.

## 10. Build and supply chain

- `CGO_ENABLED=0`: a static binary with no libc and no dynamic loader. This
  is also required for the sandbox's `AllThreadsSyscall`.
- Build with `-trimpath` for reproducible builds.
- One Go dependency, `golang.org/x/sys`. The web client is vanilla ES
  modules without npm, a bundler or CDNs. Fonts are bundled, and images,
  music and sound effects are generated at run time. No request ever leaves
  the player's browser for a third party.
- All web assets are embedded in the binary (`go:embed`). The service
  cannot modify its own code, and there is no writable web root.
- The installer installs the binary `root:root 0755` and replaces it
  atomically. The configuration is `root:spareme 0640`, so the
  service can read it but not change it.

## 11. Operating securely

- Use TLS for anything beyond a LAN: `scripts/letsencrypt.sh -d DOMAIN`.
- Keep `-sandbox` on. Use `-sandbox-strict` once you have seen the startup
  log report everything as applied on your kernel.
- Set `-trusted-proxies` only to your own reverse proxy or launcher
  addresses.
- Keep the default ports, or update `SocketBindAllow=` (and the SELinux port
  label: `deploy/selinux/build.sh -p PORT`) when you change them.
- Watch `journalctl -u spareme` for sandbox warnings, `429` storms and
  AVC/AppArmor denials.

To report a vulnerability, open a private security advisory on the project's
GitHub page instead of a public issue.
