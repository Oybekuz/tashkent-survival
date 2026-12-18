# Toshkent: So'nggi Kunlar (The Last Days)

A multiplayer, first-person zombie survival game set in a 1:1 model of modern Tashkent. Everything inside the big ring road
(about 390 km²) is playable: every mapped building can be entered, the metro runs under the city, and you can build, barricade
and clear places to live in. One authoritative Go server runs the shared, persistent world; the browser draws it.

> Work in progress. There is no public server yet: run your own (below).

## Quick start

You need two free programs: **Node.js 20+** and **Go 1.22+**, plus Chrome or Edge to play. About 3 GB of disk space and
an internet connection for the first start (Go downloads a few small libraries once, then the city is built from the map data
in this repository, which takes a few minutes).

| | Install Node.js | Install Go |
|---|---|---|
| Windows | `winget install --id OpenJS.NodeJS.LTS -e` or [nodejs.org](https://nodejs.org) | `winget install --id GoLang.Go -e` or [go.dev/dl](https://go.dev/dl/) |
| macOS | `brew install node` or [nodejs.org](https://nodejs.org) | `brew install go` or [go.dev/dl](https://go.dev/dl/) |
| Ubuntu / Debian | [nodejs.org](https://nodejs.org) (the apt version is often too old) | `sudo snap install go --classic` |

After installing, open a **new** terminal window. Then:

```
git clone https://github.com/Oybekuz/tashkent-survival.git
cd tashkent-survival
./start.sh          # Windows: start.cmd (or double-click it)
```

The start script checks everything, explains anything that is missing, builds the city on the first run, builds and starts the server. When it says **"The game is running"**, open <http://localhost:8080/>, create an account and play.
Keep the window open while playing; `Ctrl+C` stops the server. Friends on the same network can join with your computer's
address instead of `localhost`.

No git? Download the ZIP from the green **Code** button on GitHub, unpack it, open a terminal in the folder and run
`sh start.sh` (Windows: double-click `start.cmd`).

## Running a server for others

- **One download** without Go: `node tools/package.mjs` packs the committed project with prebuilt programs for Linux,
  Windows and macOS (x64 and ARM) into `dist/tashkent-survival-<date>-<commit>.zip`; unpacked, the start script needs only
  Node.js.

- **Settings** of the world (power, water, weather, zombie numbers, how long bodies stay: `zombies.corpseMinutes` and
  `players.bodyDays`, 0 = for ever) are in `data/game.json`, written with the defaults on the first start and re-read when it changes.
- **HTTPS**: start the server with a certificate, e.g. from Let's Encrypt:
  `server/tashkent-server -addr :443 -root .. -tls-cert fullchain.pem -tls-key privkey.pem -http-redirect :80`
  (or put any HTTPS reverse proxy in front of `:8080`; the game then connects over `wss://` by itself).
- **Backups**: every 6 hours a copy of the database goes to `data/backups/` (the newest 10 are kept; `-backup-hours`,
  `-backup-keep`). To restore one: stop the server, copy the backup over `data/server.db`, delete `server.db-wal` and
  `server.db-shm`, start it.
- **Admin** (on the server's machine): `node tools/admin.mjs players | accounts | kick <name> | ban <name> [reason] |
  unban <name> | password <name> <new> | say <text> | backup`. It talks to the server on `127.0.0.1` (game port + 1000)
  with the token the server writes to `data/admin-token`.

## Controls

| | |
|---|---|
| Move / sprint / sneak | `W A S D` / `Shift` / `C` or `Ctrl` |
| Attack / aim / reload | left mouse / right mouse / `R` |
| Shove, or stomp when looking down | `Space` |
| Interact / more actions | `E` / `G` (at a window: hold `E` to climb through) |
| Pick up / put down a body, throw it | `X` / `X`, left mouse while carrying |
| Switch weapon / light | mouse wheel / `F` |
| Inventory, health, crafting, map | `Tab`, `H`, `B`, `M` |
| Build menu | `N` |
| Chat / log out | `Enter` / `Shift+L` |
| Car | `W S A D`, `Space` brake, `F` headlights, `E` get out |

## What is in it

- **The city** from OpenStreetMap: terrain, canals, streets and bridges, 240,000 buildings assembled from construction-grid
  pieces with rooms, stairs, furniture and loot that fits the place; walled mahalla houses; the metro with its stations,
  tunnels and elevated sections; the TV tower with working lifts and ladders.
- **Survival**: hunger, thirst, fatigue, wounds, infection; power and water that fail by district; weather and day/night.
- **The infected** see, hear and remember, batter doors, climb through windows and follow noise through buildings.
- **Building**: walls, floors, roofs of 1, 4 and 9 cells, stairs, doors and barricades on a 1.5 m grid; everything needs
  support, and unsupported pieces collapse. City doors can be taken off their hinges and hung elsewhere.
- **Cars**, campfires and cooking, crafting, skills that grow with use.

## Repository layout

| Path | What |
|---|---|
| `public/` | everything the browser loads, and nothing else is served: `index.html`, `style.css`, `src/` (the client, three.js; `src/w/` world rendering, `src/kit/` the building kit), `vendor/`, `assets/`, the built `world/` |
| `server/` | the Go game server: accounts, the shared simulation, persistence (SQLite); the world generator that builds the city from the map data (`worldgen/`, `cmd/worldgen/`) |
| `map/patches/` | corrections on top of the frozen OpenStreetMap data ([how](map/README.md)) |
| `tools/` | setup, the city build script (`build_world.mjs`), the tile generator the server calls, tests |
| `design/` | art direction (`design/concepts/c01`, `c02`), plans and status |
| `docs/` | how to contribute: [design rules](docs/DESIGN.md), [rebuilding the world](docs/WORLD.md) |
| `HANDOFF.md` | the full technical reference (architecture, conventions, every system) |

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) first, and [AGENTS.md](AGENTS.md) if a coding agent is doing the work. The design
rules are in [docs/DESIGN.md](docs/DESIGN.md).

**No developer coordinates.** Never put a developer's own position into code, tests, docs, logs, screenshots' URLs, issues or
commit messages: no debug-info pastes, view links, game x / z or latitude / longitude of where someone lives or tests from (game
coordinates convert straight to a street address). Use public places (squares, metro stations, the TV tower) or points picked
from the map data, and strip positions from debug output before you share it.

## Licence

The game's code and original content: **all rights reserved** (see [LICENSE](LICENSE)). You may read the code, run it
locally to play or test, and send pull requests. Third-party parts keep their own licences: map data © OpenStreetMap
contributors (ODbL), textures from Poly Haven (CC0), three.js (MIT). Details: [NOTICE.md](NOTICE.md).
