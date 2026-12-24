# Spare Me! – design and architecture

- [1. Overview](#1-overview)
- [2. Where things are](#2-where-things-are)
- [3. Physics](#3-physics)
- [4. The game](#4-the-game)
- [5. Graphics](#5-graphics)
- [6. Sound](#6-sound)
- [7. Server and trust](#7-server-and-trust)
- [8. Languages](#8-languages)
- [9. Tools and tests](#9-tools-and-tests)

## 1. Overview

```
 browser                                              server (one Go binary)
 ┌────────────────────────────────────────────┐       ┌──────────────────────────┐
 │ main.js   screens, settings, start-up      │ HTTP  │ internal/server  API     │
 │ game.js   turns, throws, reactions         │ JSON  │ internal/game    scoring │
 │   ├ core/   physics, rules, levels, AI     │◄─────►│ internal/store   files   │
 │   ├ gfx/    3D stage   │ view2d.js 2D view │       │ internal/sandbox         │
 │   └ audio.js, music.js, film.js, hud.js    │       │ web/ (embedded client)   │
 └────────────────────────────────────────────┘       └──────────────────────────┘
```

The client is plain JavaScript modules without a build step. three.js and
Rapier are vendored in `web/vendor`, so the game needs no network but its own
server. `core/` never touches the page: the same files run in Node for the
tests, the level solver and the self-play tool.

## 2. Where things are

| Path | Contents |
|------|----------|
| `cmd/spareme`, `internal/` | server: configuration, API, scoring, storage, sandbox |
| `web/js/core/` | `specs` sizes and oil, `ball`, `sim`, `lane`, `rules`, `levels`, `data`, `ai` |
| `web/js/gfx/` | `stage`, `lane3d`, `pins`, `character`, `anim`, `props`, venues, materials |
| `web/js/` | `game`, `controls`, `hud`, `view2d`, `film`, `audio`, `music`, `help`, `settings`, `input` |
| `web/models/` | baked characters, a detailed and a crowd version of each |
| `tools/` | character baker, level solver, self-play, picture tools |
| `deploy/`, `scripts/` | systemd, SELinux, AppArmor, arcade entry, install and certificate scripts |

## 3. Physics

Units are metres, kilograms and seconds. The foul line is z = 0, the ball rolls
towards −z and the head pin stands at z = −18.29, as on a real lane.

**Pins** are Rapier rigid bodies made from the profile of each real pin type
(ten-pin, duckpin, candlepin, five-pin, nine-pin), with the right mass and
centre of gravity. The simulation runs 240 steps a second, with several solver
sub-steps, and always gives the same result for the same throw and seed.

**The ball** collides through Rapier, but its friction with the lane is our
own model. While the contact point slips, friction acts against the slip and
changes both speed and spin; when the slip ends, the ball rolls. The friction at
each spot comes from the oil map, so a spinning ball skids on oil and hooks on
dry boards. The ball has its own floor without seams, because small balls would
trip over the joints between the lane's slabs.

**Alleys** change forces rather than rules: a swaying gravity on the ship, less
grip on ice, 1.62 m/s² on the moon, a hollow lane in the longhouse, sideways
belts in the sushi bar, wind in the manor and heavier pins in the palace.

**Personality** acts on the bodies. A ducker's pin is lowered, a runner is
pushed, a fainter is tipped over, and hand-holders are joined by a rope that
breaks.

## 4. The game

`game.js` is one asynchronous story: whose turn, aim, throw, watch, react, sweep.
It waits on game time, so pausing, fast forward and leaving work everywhere. It
draws through a *view*; the 3D stage and the 2D board have the same methods and
can be swapped in the middle of a throw.

`controls.js` turns a swipe or three presses into the same four numbers: place,
angle, power and spin. The difficulty sets the speed of the meters, the length
of the aiming line and how much the aim is nudged towards the pins.

**Computer players** use `ai.js`: they predict the ball with the physics above,
find the angle that meets the pocket or the best remaining pin, and then miss
by an amount that depends on their skill. They know nothing a player cannot see.

**Solo levels** are data in `levels.js`. `tools/solve.mjs` searches for a throw
that wins each trick level, so none is impossible.

## 5. Graphics

- **Characters** are sculpted in code as distance fields, turned into a mesh
  and baked with colour, skeleton weights and fur length by `tools/bake`. The
  game draws fur and feathers as shells. Animations are written as functions
  over the bones and blended.
- **The crowd** uses a light version of the same models, drawn in one call per
  animal, with the bone poses stored in a texture.
- **Materials** (wood, ice, brick, tiles, fabric) are computed in the shader.
  The lane mirrors the pins and the lights.
- **Quality** has four levels; without a choice, the game lowers it when the
  frame rate drops.
- **Films** are played live on the stage with their own cameras and subtitles.
- **The 2D view** draws the lane from above and the pins from the front on an
  ordinary canvas, and is also used where WebGL is missing.

## 6. Sound

Nothing is recorded. `audio.js` makes effects from oscillators and noise: each
pin contact is a small wooden knock whose loudness follows the physics.
`music.js` is a sequencer with a style per alley. A level's number is the seed
for key, tempo, chords and melody, so every level has its own tune.

## 7. Server and trust

The ball rolls in the browser; the score is decided on the server. A client
starts a game (`POST /api/games`), plays it and reports the throws. The server
plays them through its own score sheet in Go and computes the points.
[SECURITY.md](SECURITY.md#the-trust-model) lists the checks and what
they cannot stop.

`tools/catalog.mjs` writes rules, levels and bowlers from the client's tables
to `internal/game/catalog.json`, and a test fails when that file is out of date.
Both score sheets are tested with the same games (`web/test/scores.json`).

Scores and profiles are two JSON files, written atomically.

## 8. Languages

The English text is the key and `web/js/lang/sv.js` holds the Swedish. A test
reads every text from the source and fails when a translation is missing or
left over. To add a language, add a file like `sv.js`, a line in `i18n.js` and a
flag in `flags.js`.

## 9. Tools and tests

| Command | What it does |
|---------|--------------|
| `make test` | Go tests and client tests |
| `make selfplay` | average scores of the computer at every difficulty |
| `make solve` | proves that the solo levels can be done |
| `node tools/bake/bake.mjs` | builds the character models |
| `make art` | portraits and alley pictures |
| `node tools/shots.mjs` | the pictures in this documentation |

`tools/view.html` and `tools/stage.html` show single characters and alleys while
working on them; serve the repository's root with any static server.
