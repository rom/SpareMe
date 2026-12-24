# Spare Me!

Bowling for animals who behave like people. Mostly.

A moose who bought a bowling alley for its wide doors, a flamingo who bowls on
one leg, a lion who owns the league, and ten pins with opinions. Underneath is
proper bowling: real 3D pin physics, hook, oil patterns and correct scoring.

It runs in the browser on phones, tablets, computers and TVs. The server is
one static Go binary with everything inside. It runs on its own or as a game in
[arcadelauncher](https://github.com/rom/arcadelauncher).

![A strike at Bosse's Bowl-O-Rama](docs/images/strike.jpg)

## What is in it

- **The throw.** Flick up the screen, or press three times for aim, power and
  spin. The first throw hits something; spin and oil take longer to master.
- **The pins.** They topple, spin and slide in the
  [Rapier](https://rapier.rs) physics engine. They also duck, faint, hold hands
  and run away, and the last one standing gets very smug.
- **The strike.** Slow motion, a crash, a replay from another angle and a
  cheering crowd.
- **Nine rule sets.** Ten-pin, a three-frame cup game, world scoring, nine-pin
  no-tap, nine-pin, duckpin, candlepin, five-pin and low-ball (fewest pins win).
- **Eight alleys.** A neon bowling hall, a ship that tilts, an ice rink, a moon
  base, a Viking longhouse, a sushi bar with conveyor belts, a haunted manor
  and a palace. Each plays differently and has its own music.
- **Sabotage.** A strike lets you leave a banana peel, a moved gutter, a cat,
  soap or spilt cola for the next player.
- **Solo.** Forty levels: trick shots, impossible splits and eight bosses.
  **Cup night:** eight bowlers, three matches. **Quick game:** one to four
  bowlers, friends or computer.
- **Six difficulties,** from Super easy (with bumpers) to Insane.
- **3D and 2D views,** films, a demo mode, built-in help and a top 10.
- **English and Swedish.** Pick a flag in the top right corner.
- **Settings** for keys, eight colour themes, graphics, ball, pin costumes,
  sound, large text and less motion.
- **A hardened server.** Landlock, seccomp, dropped capabilities, a sandboxed
  systemd unit, SELinux and AppArmor profiles, a strict CSP and TLS.

## Pictures

| | |
|---|---|
| ![Title screen](docs/images/title.jpg) | ![Aiming in the longhouse](docs/images/aim.jpg) |
| ![The last pin standing](docs/images/smug.jpg) | ![The moon base](docs/images/moon.jpg) |
| ![A film: the Kingpin arrives](docs/images/film.jpg) | ![The 2D view](docs/images/view-2d.jpg) |
| ![The solo levels](docs/images/solo.jpg) | ![Candlepin in the haunted manor, on a tablet](docs/images/tablet.jpg) |
| ![Settings, with the neon theme](docs/images/settings.jpg) | ![Built-in help](docs/images/help.jpg) |

**The bowlers**

![Twelve animals](docs/images/bowlers.jpg)

**The alleys**

![Eight alleys](docs/images/alleys.jpg)

**On a phone, and on a 4K TV**

<p>
  <img src="docs/images/phone-title.jpg" alt="The title on a phone, in Swedish" width="230">
  <img src="docs/images/phone-game.jpg" alt="Aiming on a phone" width="230">
</p>

![4K TV](docs/images/tv-4k.jpg)

## Quick start

You need Go 1.24 or newer.

```bash
make build
```

```bash
./bin/spareme
```

Open <http://localhost:8300/>. To use another port:

```bash
./bin/spareme -port 9000
```

To install it as a hardened systemd service:

```bash
sudo ./scripts/install.sh
```

Every setting can be given as a flag, in a JSON file (`-config`) or as an
environment variable; `./bin/spareme -help` lists them.

## Controls

| | Touch or mouse | Keyboard | Gamepad |
|---|---|---|---|
| Step sideways | drag sideways | ← → | stick |
| Bowl | flick up, or tap three times | Space three times | A three times |
| Pause | ☰ | Esc | Start |

All keys can be changed. The rest is in the game under **How to play**.

## Documentation

- [docs/USAGE.md](docs/USAGE.md): installation, configuration, certificates
  (self-signed and Let's Encrypt), the arcade launcher, controls, HTTP API
- [docs/DESIGN.md](docs/DESIGN.md): architecture, physics, graphics, sound
- [docs/SECURITY.md](docs/SECURITY.md): threat model and hardening

## Licence

GPL-3.0, see [LICENSE](LICENSE). The game includes
[three.js](https://threejs.org) (MIT), [Rapier](https://rapier.rs)
(Apache-2.0) and the fonts Lilita One and Inter (SIL OFL 1.1). All characters,
sounds and music are made by the code in this repository.
