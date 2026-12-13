# Guide for coding agents

Instructions for automated coding agents (and humans who like checklists) working on this repository. Follow
[CONTRIBUTING.md](CONTRIBUTING.md) and [docs/DESIGN.md](docs/DESIGN.md); this file adds the practical details. If anything
here conflicts with an explicit instruction from the repository owner in an issue or review, the owner wins.

## If the user only wants to run or play the game

Do exactly this; do not change any code to make it start.

1. Check the two requirements: `node --version` (v20 or newer) and `go version` (go1.22 or newer).
   - If one is missing or too old, tell the user what to install and offer to do it. Use the commands in README.md
     ("Quick start"); on Windows `winget install --id OpenJS.NodeJS.LTS -e` and `winget install --id GoLang.Go -e`, on macOS
     `brew install node go`, on Ubuntu / Debian `sudo snap install go --classic`. Commands with `sudo` or an installer window
     need the user: ask them to run it.
   - After installing, a **new terminal** is needed before `node` / `go` are found.
2. Run the start script from the project folder: `./start.sh` on Linux / macOS, `start.cmd` on Windows. It checks the
   requirements again, builds the city from the map data on the first run (a few minutes; again only after map changes), builds the server and starts it. It keeps
   running in the foreground: start it so it can keep running (for example in its own terminal) and do not wait for it to
   finish.
3. When it prints "The game is running", tell the user to open `http://localhost:8080/` in Chrome or Edge and create an
   account. To stop the game, stop the start script (`Ctrl+C`).
4. If the script stops with "PROBLEM:", it says what to do. Common cases:

| Message | What to do |
|---|---|
| Node.js / Go is not installed or too old | install it (step 1), open a new terminal, run the start script again |
| port 8080 is used by another program | `PORT=8081 ./start.sh` (Windows: `set PORT=8081` then `start.cmd`), then open `http://localhost:8081/` |
| the city could not be built | make sure `go version` is 1.22+; the first build compiles the world generator and Go downloads its libraries, so it needs internet |
| the server did not build | make sure `go version` is 1.22+; Go downloads its libraries on the first build, so it needs internet |
| the page is black or says WebGL is unavailable | use Chrome or Edge, enable hardware acceleration in the browser settings, update the graphics driver |

`node tools/start.mjs --check` checks everything without starting the server. The server log is `data/server.log`. Nothing
else (Chrome for tests, npm packages) is needed just to play.

## Read first, in this order

1. [docs/DESIGN.md](docs/DESIGN.md): the owner's rules. Breaking one means the PR is closed.
2. [design/wip/STATUS.md](design/wip/STATUS.md): what is done, in progress and next. Do not start what someone else owns.
3. [HANDOFF.md](HANDOFF.md): the technical reference. Section 4 (coordinates and conventions) before touching geometry;
   section 13 (the world pipeline) and 13f–13i (server, game, build mode) for the systems; section 14 (owner's decisions).
4. For building work: [public/src/kit/README.md](public/src/kit/README.md) (construction grid, kit API, budgets), then one finished family
   as an example (`public/src/kit/fam_apt9.js`, `public/src/kit/fam_house.js`).

Notes and comments sometimes point to `design/research/` or `design/ref/`: that is the owner's private research (photos,
street panoramas, surveys used to build the places). It is not in the repository and is never published; do not ask for it
or try to recreate it from map services.

## Setup

```
./start.sh                           # play (checks requirements, builds the city and the server, starts on :8080)
node tools/setup.mjs --dev           # for development: also the npm packages of the tests and tools (puppeteer-core, three)
node tools/build_world.mjs           # the city from map/data + map/patches (start.sh does it when needed; docs/WORLD.md)
```
Playing needs Node 20+ and Go 1.22+. Development also needs npm (comes with Node) and Google Chrome for the browser tests
(`CHROME=/path/to/chrome` if it is not `/usr/bin/google-chrome`). No GPU: set `SOFTGL=1`
for screenshots (slow).

## How the project fits together

- **Client** (`public/index.html`, `public/src/`): three.js, ES modules, no bundler. `public/src/main.js` starts the game, `public/src/gworld.js` gives the
  game systems the world, `public/src/w/` streams and draws tiles, `public/src/kit/` builds every building from grid pieces. Tiles are built
  in web workers (`public/src/w/tilework.js` → `public/src/w/tilebuild.js`).
- **Server** (`server/`): Go, authoritative. `server/game/` is the simulation (zombies, loot, building, support, collisions),
  `server/game*.go` the network layer and persistence. It generates each tile's gameplay data by running
  `node tools/gamegen.mjs`, which uses **the same** `public/src/w/tilebuild.js` code as the browser, so client and server agree.
- **World data** (`public/world/`, built locally by `node tools/build_world.mjs`; intermediate files in `world/build/`): terrain, streets, buildings, metro per 256 m tile. Built by `tools/world/`
  from the frozen OSM extract. `data/gamedata/` is the server's cache of generated tiles (delete it after changing generators).

## Rules that are easy to break

- **Determinism.** Generators take a seed and use `RNG(seed)` from `public/src/kit/geo.js`. Never `Math.random()`, `Date`, object
  key order of unordered sources, or anything that depends on what was loaded before. `tools/tests/gamedata_test.mjs` checks
  that the browser and the server build identical tiles.
- **Stable ids.** Buildings, furniture, containers and doors are identified by their position in generation. Adding,
  removing or reordering generated items in an existing building changes ids and breaks saved worlds: avoid it, or say
  clearly in the PR that it happens and where.
- **Server authority.** A new player action is a message the server validates (type, range, reach, line of sight, rate) and
  answers; the client only shows the result. Do not add client-side state that the server does not know about.
- **One code path.** No single-player branches: the game needs the server (`index.html?offline` is for render tools only:
  nothing can be played). `world.html` (the world viewer) is legacy: do not extend it.
- **Shared files.** `public/src/kit/grid.js`, `grid_base.js`, `geo.js`, `materials.js`, `furnish.js`, `furniture.js`, `public/src/w/*.js` are
  used by everything: keep edits small and additive; never reformat them.
- **Budgets.** Triangle budgets per piece and building are in `public/src/kit/README.md`; check them in tests.
- **Public files.** The browser gets `public/` and nothing else (the game server and `server.js` serve only it). Put a file
  there only when the browser must load it; never data, logs, notes, research, tools or anything private.
- **No large or foreign files.** Nothing over 1 MB in git (except textures and models in `public/assets/`); no photos, panoramas or screenshots of map services, no
  textures or models from the web. Research material stays on your machine (`design/research/` is git-ignored).
- **No developer coordinates.** A position the owner or a developer gives you from their own play (debug info, view links,
  x / z, lat / lon) stays in the conversation: never write it into code, tests, notes, logs or commit messages. Tests and notes
  use public places or points picked from the map data (README, Contributing).
- **No attribution.** Do not mention AI systems, assistants or agents in code, comments, docs or commit messages, and do not
  add "generated with" lines or co-author trailers.

## Tests

Two stages, one command each (they start their own test servers on :8090-8092, never touch :8080):

```
node tools/test.mjs light     # ~1.5 min: server build + Go tests, fast kit tests, every page loads without a script error,
                              # character / inventory, movement / climbing / health / melee, world settings
node tools/test.mjs full      # ~10 min: every test (Node tests in parallel on all cores, the browser tests in three lanes)
node tools/test.mjs full --only metro,roadtunnel     # some tests of a stage;  --list shows them
```
Run `light` after every change and `full` before a pull request that touches the generators, the map pipeline, the server or
the tile code. Logs go to `data/test/runs/`. Tests with a known, tracked failure are listed in `KNOWN` in tools/test.mjs and
do not fail the run. Single tests (below) are for working on one part.

| What you touched | Run |
|---|---|
| Go server | `cd server && gofmt -l . && go vet ./... && go test ./...` |
| a building family / the kit | `node tools/tests/<family>_test.mjs` (apt9, aptpanel, house, industrial, market, newbuild, religious, retail, tvtower, metroentry), then `node tools/kit_build.mjs` (no new errors) |
| stairs, interiors, furniture | `node tools/tests/stair_test.mjs`, `node tools/tests/interior_test.mjs` |
| tile building (`public/src/w/tilebuild.js`, `public/src/gamedata.js`) | `node tools/tests/gamedata_test.mjs` (browser and server agree), `node tools/tests/power_test.mjs` |
| gameplay over the network | start a throwaway server: `tools/testserver.sh --build --fresh` (port 8090, its own data in `data/test/`), then e.g. `node tools/chartest.mjs http://localhost:8090`, `node tools/buildtest.mjs http://localhost:8090`, `node tools/supporttest.mjs`, `node tools/towertest.mjs` |
| windows: open, stuck, shut, clear the glass, climb through (server accepts) | `node tools/wintest.mjs http://localhost:8090` |
| movement, health hints, melee feel | `node tools/movetest.mjs http://localhost:8090` (sprint speed vs the server, climbing a yard wall, the health hint, swing screenshots) |
| two players | `node tools/mptest.mjs <outdir> http://localhost:8090`, `node tools/synctest.mjs …`, `node tools/nettest.mjs …` |
| map patches (`map/patches/`) | `(cd server && go run ./cmd/worldgen patches)`, then `node tools/build_world.mjs` and `node tools/world_hash.mjs --check` (only the tiles around the patch change) |
| metro entrances / underpasses | `node tools/tests/metroentry_test.mjs`, in the game: `node tools/olmazortest.mjs http://localhost:8090` (walks Olmazor's underpass and plaza) |
| map pipeline | rebuild ([docs/WORLD.md](docs/WORLD.md)), `(cd server && go run ./cmd/worldgen grades)` (roads steeper than possible), `(cd server && go test ./worldgen)` (stage tests), then `node tools/tests/metro_test.mjs`, `node tools/tests/roadtunnel_test.mjs`, `node tools/world_hash.mjs --check` (expected to differ only where you meant it) |

Never point tests at a server other people play on; use `tools/testserver.sh`.

## Looking at your work

Visual changes need screenshots. The game: `BASE=http://localhost:8090 node tools/gametest.mjs out.jpg "auto=1&x=<x>&z=<z>&time=11&occ=builder"`
(against the test server; see the file for options). A single building or piece: `kit.html?gen=<generator>&nx=8&nz=6&levels=4&seeds=1,2,3`
or `kit.html?part=<name>` served by `node server.js 8123`, captured with
`node tools/cshot.mjs out.jpg "kit.html?..." 800`. Look at every image you make before you report it, and compare with
`design/concepts/c01` / `c02`.

## Pull requests

- Branch from `main`, one topic per PR, small commits with plain imperative messages.
- Fill in `.github/pull_request_template.md`: what and why, tests run (with output), screenshots, budgets, saved-world impact.
- Do not commit generated output (`world/`, `public/world/`, `kit/`, `export/`, `data/`, `dist/`), lockfile churn or formatting-only changes.
- Do not merge, force-push `main`, create releases, or edit `tools/release.json`; the owner does that.
