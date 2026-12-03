# Sunset Ridge Grand Prix

[![make.fun bounty](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/robyaryansah42-art/racing-game-20261203/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/robyaryansah42-art/racing-game-20261203/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)

A top-down circuit racing game built for the [make.fun best racing game bounty](https://make.fun/bounty/best-racing-game-20261202-2000).

## The game

Sunset Ridge is a 3-lap, 4-car race around one hand-built sunset circuit:
a long start straight, a hairpin, an S-bend and a fast sweeper back to the
checkered line. You drive the orange Comet (#7) against three rivals with
different personalities — Vela carries speed through corners, Brum brakes
late and grips hard, Kite is fastest on the straights but loose in the bends.

- **Track you can read at a glance** — asphalt ribbon with kerbs, a
  checkered start/finish line, a grandstand, tyre stacks and a live minimap.
- **Lap counter, speed readout, position and best lap** in the HUD;
  a 3-2-1-GO countdown and a results table with gaps when the race ends.
- **Arcade handling** — brake early for the hairpin, drift with the
  handbrake, and stay off the grass: it is slow and it slides.
- **Synthesised sound** — engine hum, tyre scrub and countdown beeps,
  generated with WebAudio. No audio files.
- **Keyboard + mouse** — W/↑ accelerate, S/↓ brake/reverse, A/D steer,
  Space handbrake, R restart, M mute. Click or press Enter to start.

## Play it

Serve `game/` with any static server and open `index.html` in a desktop
browser — the game loads no network resources at all:

```sh
cd game && python3 -m http.server 8080
# open http://localhost:8080
```

## Layout

- `game/index.html` — page, canvas and HUD.
- `game/src/track.js` — the Sunset Ridge circuit (Catmull-Rom spline).
- `game/src/car.js` — arcade car physics (player and AI share it).
- `game/src/opponents.js` — AI drivers with distinct racing lines.
- `game/src/render.js` — all canvas drawing: track, cars, minimap, screens.
- `game/src/game.js` — race state, laps, positions, HUD, screenshot setups.
- `game/src/audio.js` — synthesised engine and tyre sounds (WebAudio).
- `game/src/main.js` — boot, input, game loop.
- `screenshots/` — four real renders of the game (title, mid-race, final
  lap duel, results).
- `main.ts` — the entry program: copies `game/` and `screenshots/` to
  `/output` and writes `dossier.json` with the vendored make.fun library.

## License

MIT — see [LICENSE](LICENSE).
