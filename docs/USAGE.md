# Spare Me! – installation and usage

- [1. Quick start](#1-quick-start)
- [2. Building](#2-building)
- [3. Configuration](#3-configuration)
- [4. Installing as a hardened service](#4-installing-as-a-hardened-service)
- [5. TLS certificates](#5-tls-certificates)
- [6. Running inside the arcade launcher](#6-running-inside-the-arcade-launcher)
- [7. Behind a reverse proxy](#7-behind-a-reverse-proxy)
- [8. Playing](#8-playing)
- [9. HTTP API](#9-http-api)
- [10. Troubleshooting](#10-troubleshooting)

## 1. Quick start

You need Go 1.24 or newer.

```bash
make build
```

```bash
./bin/spareme
```

Open <http://localhost:8300/>. Scores and profiles are written to `./data`.

To use another port:

```bash
./bin/spareme -port 9000
```

## 2. Building

| Command | What it does |
|---------|--------------|
| `make build` | static binary `bin/spareme` (`CGO_ENABLED=0`, `-trimpath`, version from `git describe`) |
| `make test` | all Go tests and, with Node.js 18+, the client tests (physics, rules, catalogue) |
| `make test-js` | only the client tests (`node --test web/test/*.test.mjs`) |
| `make selfplay RULES=duckpin ALLEY=moon N=5` | the computer playing by itself at every difficulty (Node.js) |
| `make solve FROM=1 TO=10` | search for a winning throw on every solo level (Node.js) |
| `make catalog` | write `internal/game/catalog.json` from the client's rules and levels |
| `make art` | render the portraits and alley pictures again (Playwright) |
| `make vet` | `go vet` |
| `make run` | build and run on `127.0.0.1:8300` with `./data` |
| `make dev` | as `run`, but serves the client from `web/` on disk so edits need only a browser reload |
| `make release` | static Linux binaries for amd64 and arm64 in `dist/` |
| `make install` | build and run `scripts/install.sh` with sudo |
| `make selinux` | compile the SELinux module |

The binary embeds the complete web client and has no runtime dependencies. It
runs on any Linux. The sandbox is Linux-only; on other systems it reports
itself as unavailable and the game runs normally.

## 3. Configuration

Every setting can be given in four ways. Later sources override earlier ones:

1. built-in defaults;
2. a JSON file passed with `-config FILE`;
3. environment variables `SPAREME_<NAME>`;
4. command-line flags.

Useful helpers:

```bash
./bin/spareme -print-config            # effective configuration as JSON
```

```bash
./bin/spareme -config my.json -check-config   # validate and exit
```

```bash
./bin/spareme -version
```

The JSON file uses the camelCase names below. It may contain `//` comment
lines, and unknown keys are rejected so typos do not go unnoticed.
`configs/spareme.json` is a complete example.

### Network and files

| JSON | Flag | Default | Meaning |
|------|------|---------|---------|
| `listen` | `-listen` | `0.0.0.0` | address to listen on (`127.0.0.1` local only, `::` all IPv4 and IPv6) |
| `port` | `-port` | `8300` | TCP port |
| `dataDir` | `-data-dir` | `data` | directory for `scores.json` and `profiles.json` |
| `staticDir` | `-static-dir` | (embedded) | serve the client from a directory (development) |
| `tlsCert`, `tlsKey` | `-tls-cert`, `-tls-key` | | PEM certificate (full chain) and key; both enable HTTPS |
| `httpRedirectPort` | `-http-redirect-port` | `0` | with TLS: plain HTTP port that redirects to HTTPS and answers ACME challenges |
| `acmeWebroot` | `-acme-webroot` | | directory served at `/.well-known/acme-challenge/` on the redirect port |
| `trustedProxies` | `-trusted-proxies` | | CIDRs whose `X-Forwarded-For` is believed (for rate limits) |
| `frameAncestors` | `-frame-ancestors` | `'self'` | origins allowed to frame the game |
| `exitUrl` | `-exit-url` | | target of an *Exit* button when not inside the arcade (empty = no button) |
| `title` | `-title` | `Spare Me!` | browser tab title |
| `logLevel` | `-log-level` | `info` | `debug`, `info`, `warn`, `error` |
| `logFormat` | `-log-format` | `text` | `text` or `json` |

### Limits

| JSON | Flag | Default | Meaning |
|------|------|---------|---------|
| `maxGames` | `-max-games` | `2000` | games kept in memory |
| `maxGamesPerIp` | `-max-games-per-ip` | `16` | live games per client address (the oldest is dropped) |
| `gameTtl` | `-game-ttl` | `3h` | idle games are dropped after this long |
| `minThrowSeconds` | `-min-throw-seconds` | `1.5` | a game with less time per throw than this (server clock) is rejected as implausible |
| `rateLimit` | `-rate-limit` | `20` | API requests per second per client address (burst 4×) |
| `maxScores` | `-max-scores` | `100` | score entries kept per difficulty |
| `topN` | `-top-n` | `10` | entries shown in a top list |
| `maxProfiles` | `-max-profiles` | `5000` | player profiles (XP, solo progress) kept |

### Game defaults

These preselect the quick game screen and the theme of new players; players can change them.

| JSON | Flag | Default | Values |
|------|------|---------|--------|
| `defaultRules` | `-default-rules` | `tenpin` | `tenpin`, `cup`, `world`, `notap`, `ninepin`, `duckpin`, `candlepin`, `fivepin`, `lowball` |
| `defaultAlley` | `-default-alley` | `classic` | `classic`, `ship`, `ice`, `moon`, `viking`, `sushi`, `haunted`, `palace` |
| `defaultDifficulty` | `-default-difficulty` | `normal` | `super-easy`, `easy`, `normal`, `hard`, `super-hard`, `insane` |
| `defaultLength` | `-default-length` | `0` | frames (nine-pin: throws); 0 = the usual length of the rules |
| `defaultTheme` | `-default-theme` | `retro` | `retro`, `neon`, `candy`, `ice`, `gold`, `forest`, `paper`, `contrast` |
| `demoSeconds` | `-demo-seconds` | `60` | idle seconds on the title screen before the demo starts; 0 = never |

### Sandbox

| JSON | Flag | Default | Meaning |
|------|------|---------|---------|
| `sandbox` | `-sandbox` | `true` | master switch |
| `sandboxStrict` | `-sandbox-strict` | `false` | refuse to start if any mechanism cannot be applied |
| `landlock` | `-landlock` | `true` | file system and network restrictions |
| `seccomp` | `-seccomp` | `true` | system call filter |
| `dropCaps` | `-drop-caps` | `true` | drop all capabilities after binding |
| `noNewPrivs` | `-no-new-privs` | `true` | `PR_SET_NO_NEW_PRIVS` |
| `user`, `group` | `-user`, `-group` | | when started as root: switch to this account after binding |

Durations accept Go syntax (`90s`, `30m`, `2h`). Environment variables use
upper snake case, for example `SPAREME_PORT=9000` or
`SPAREME_DEFAULT_DIFFICULTY=hard`.

Example configuration:

```jsonc
{
  // a public server with TLS on the standard ports
  "listen": "::",
  "port": 443,
  "httpRedirectPort": 80,
  "tlsCert": "/etc/spareme/tls/cert.pem",
  "tlsKey": "/etc/spareme/tls/key.pem",
  "acmeWebroot": "/var/lib/spareme/acme",
  "dataDir": "/var/lib/spareme",
  "defaultAlley": "ship",
  "defaultRules": "duckpin",
  "defaultDifficulty": "hard"
}
```

**Signals:**

- `SIGHUP` reloads the TLS certificate and key.
- `SIGINT` and `SIGTERM` shut down gracefully: open requests finish, and the
  scores are already on disk.

## 4. Installing as a hardened service

On a systemd-based Linux:

```bash
make build
```

```bash
sudo scripts/install.sh
```

The installer:

- creates the system user `spareme`;
- installs `/usr/local/bin/spareme`;
- creates `/etc/spareme/config.json` from `configs/spareme.json`;
- sets up `/var/lib/spareme` for the data;
- installs and starts `spareme.service`;
- loads the SELinux module or the AppArmor profile, whichever the system uses.

Running it again upgrades the installation and keeps your configuration and
data. `--dry-run` shows what it would do, and `--help` lists the options.

```bash
systemctl status spareme
```

```bash
journalctl -u spareme -f
```

The first log lines report the sandbox, for example
`sandbox: user=unchanged no_new_privs=on caps=dropped landlock=abi6 seccomp=on`.

To change the port, edit `/etc/spareme/config.json` and restart the
service. For ports below 1024 the unit already grants
`CAP_NET_BIND_SERVICE` only for binding; the capability is dropped right
after. If SELinux is enforcing, label the new port as well:

```bash
sudo deploy/selinux/build.sh -p 9000
```

Remove the service (add `--purge` to delete the configuration and scores too):

```bash
sudo scripts/uninstall.sh
```

[SECURITY.md](SECURITY.md) explains every hardening measure and how to verify
it, for example with `systemd-analyze security spareme`.

## 5. TLS certificates

### Self-signed (LAN, testing)

```bash
sudo scripts/gen-selfsigned.sh -n bowling.lan,192.168.1.20
```

This writes `/etc/spareme/tls/cert.pem` and `key.pem` (as a normal user
`./tls/`). Point `tlsCert` and `tlsKey` at them and restart. Browsers warn
until you accept the certificate or import `cert.pem` into the trust store.

### Let's Encrypt

The server must be reachable from the internet on port 80 for the http-01
challenge.

1. Start once with a self-signed certificate (as above), with
   `"port": 443, "httpRedirectPort": 80, "acmeWebroot": "/var/lib/spareme/acme"`.
2. Request the real certificate:

   ```bash
   sudo scripts/letsencrypt.sh -d bowling.example.com -m you@example.com
   ```

The script uses the running server's webroot, installs the certificate and
reloads the server. It also installs a certbot deploy hook, so renewals are
copied and reloaded automatically. `spareme-certs-reload.path` reloads
the server whenever the certificate files change, and the server watches
their modification time as well.

Use `--staging` while testing. If you cannot use the webroot,
`--standalone` lets certbot bind port 80 itself, but the server must not be
using that port at the time.

## 6. Running inside the arcade launcher

Spare Me! is ready for the
[arcade launcher](https://github.com/rom/arcadelauncher):

1. Build and copy the binary into the launcher's games directory, or let the
   launcher build it from the `source` section of the catalog entry.
2. Add the entry from `deploy/arcade/catalog-entry.json` to the `games` list of
   the launcher's `arcade.json`.
3. Copy `deploy/arcade/spareme.jpg` to the launcher's
   `web/img/covers/`.

The launcher then:

- starts the game on a loopback port and passes
  `-listen {address} -port {port} -data-dir {data}`;
- checks `/healthz`;
- shows the top scores from `/api/scores?difficulty=all`;
- frames the game in its own origin.

Inside the launcher:

- The title and pause menus show **Back to the arcade**.
- Holding **Esc** (or the launcher's gamepad exit combination) returns to the
  launcher at any time.
- A finished game is posted to `/api/scores`, which the launcher uses to
  notice the game over and to refresh its high score list.
- Gamepads are read by the game itself (`nativeGamepad: true`).

Run it with `-frame-ancestors` set to the launcher's origin so the browser
allows the frame, for example
`-frame-ancestors "'self' https://arcade.example.com"`.

Started on its own (no launcher), the same binary behaves as a normal web
game. Set `-exit-url` if you want an *Exit* button that leads somewhere.

## 7. Behind a reverse proxy

The client uses only relative URLs, so it works under any path prefix, for
example nginx with `location /bowling/ { proxy_pass http://127.0.0.1:8300/; }`.
Set `-trusted-proxies 127.0.0.1/32,::1/128` so the rate limiter sees the real
client addresses from `X-Forwarded-For`. If another site frames the game, add
its origin to `-frame-ancestors`.

## 8. Playing

1. **Your name.** The first time you play, choose a name. It keeps your XP,
   level and solo stars on the server and goes on the top 10.
2. **Solo.** Forty levels in eight alleys, five each: four trick shots and a
   boss. One star opens the next level. Every difficulty has its own stars.
3. **Quick game.** Pick rules, difficulty, length and alley, and up to three
   more bowlers: friends on the same screen (they take turns) or the computer.
4. **Cup night.** Eight bowlers, three matches of three frames.
5. **Demo.** The computer plays; any key or press ends it.
6. **Films.** The intro, the rivals and the ending, once you have earned them.

### Controls

| | Touch or mouse | Keyboard (default) | Gamepad |
|-|----------------|--------------------|---------|
| Step sideways | drag sideways | ← → (or A D) | left stick, d-pad |
| Bowl by swipe | flick up: direction = aim, speed = power, curve = spin | | |
| Bowl by presses | tap three times | Space: aim, power, spin | A |
| Start the throw over | | R or Backspace | X |
| Show the oil | drop button | O | Y |
| 3D or 2D | 2D/3D button | V | LB |
| Fast forward, skip a replay | | hold Shift, Space | RB, A |
| Help, music, full screen | | H, M, F | Select |
| Pause | ☰ button | Esc or P | Start, B |

Every key can be changed in **Settings → Keys**. The rules, the alleys and the
scoring are described in the game under **How to play**.

### Settings

- **Game:** name, language, aiming line, meter speed, pins with personality,
  sabotage, replays, films and speech bubbles.
- **Looks:** eight colour themes, 3D or 2D, graphics quality (automatic, or
  Low to Ultra for 4K screens), ball colour, pin costumes, pin camera, large
  text and less motion.
- **Sound:** music and effects volumes, mute, and a jukebox.
- **Keys:** two keys for every action.

Settings are stored in your browser.

## 9. HTTP API

JSON over HTTP; POST bodies must be `application/json` and come from the same
origin. All responses carry strict security headers.

| Method and path | Purpose |
|-----------------|---------|
| `GET /healthz` | liveness (`ok`) |
| `GET /api/info` | `{title, version, exitUrl, topN, defaults}` |
| `GET /api/scores?difficulty=all\|<id>&limit=` | `{entries:[{name, score, date, difficulty, mode, rules, alley, bowler, total, stars, won, level}]}` |
| `GET /api/profile?name=` | XP, level, title, statistics, best results and solo stars of a player |
| `POST /api/games` | start a game: `{name, mode, rules, difficulty, alley, length, level, bowler, rivals}`; returns `{id, player}` |
| `POST /api/games/{id}/finish` | the throws of a finished game: `{rounds, won, rival}`, or `{throws, pins, done}` for a trick level; returns the result, records and XP |
| `POST /api/scores` | `{game, name, score, difficulty}`: put a finished game on the top list once; returns its rank. The arcade launcher watches this path. |

[DESIGN.md](DESIGN.md#7-server-and-trust) describes how results are checked and scored.

## 10. Troubleshooting

| Symptom | Cause and fix |
|---------|---------------|
| `bind: permission denied` on port 80/443 | run through the systemd unit (it grants `CAP_NET_BIND_SERVICE`), or use a port ≥ 1024 |
| the log says `landlock=off` | kernel older than 5.13 or Landlock not enabled (`lsm=` boot parameter), or a binary built with cgo (use `make build`); the game still runs |
| `-sandbox-strict` refuses to start | one mechanism is unavailable; the log names it |
| no sound | browsers allow audio only after the first click or key press; check the M key and the volumes in Settings |
| the game stutters on an old device | Settings → Looks → graphics *Low*, or the 2D view (V) |
| `429 Too Many Requests` | many players behind one address: raise `-rate-limit`, or set `-trusted-proxies` for your proxy |
| "that was too fast to be true" | less than `-min-throw-seconds` per throw on the server's clock; a clock jump can cause it, 0 turns the check off |
| scores not saved | the data directory must be writable by the service user; see the log |
| the game is blank inside another site's frame | add that site's origin to `-frame-ancestors` |
