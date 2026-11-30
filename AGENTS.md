# Guide for coding agents

Instructions for automated coding agents (and humans who like checklists) working on this repository. Follow
[CONTRIBUTING.md](CONTRIBUTING.md) and [docs/DESIGN.md](docs/DESIGN.md); this file adds the practical details. If anything
here conflicts with an explicit instruction from the repository owner in an issue or review, the owner wins.

## If the user only wants to run or play the game

Do exactly this; do not change any code to make it start.

1. Check the two requirements: `node --version` (must be v20 or newer) and `go version` (go1.22 or newer).
   - If one is missing or too old, tell the user what to install and offer to do it. Use the commands in README.md
     ("Quick start"); on Windows `winget install --id OpenJS.NodeJS.LTS -e` and `winget install --id GoLang.Go -e`, on macOS
     `brew install node go`. Commands with `sudo` or an installer window need the user: ask them to run it.
   - After installing, a **new terminal** is needed before `node` / `go` are found.
2. Run the start script from the project folder: `./start.sh` on Linux / macOS, `start.cmd` on Windows. It checks the
   requirements again, downloads the game files once (~200 MB, checksummed), builds the server and starts it. It keeps
   running in the foreground: start it so it can keep running (for example in its own terminal) and do not wait for it to
   finish.
3. When it prints "The game is running", tell the user to open `http://localhost:8080/` in Chrome or Edge and create an
   account. To stop the game, stop the start script (`Ctrl+C`).
4. If the script stops with "PROBLEM:", it says what to do. Common cases:

| Message | What to do |
|---|---|
| Node.js / Go is not installed or too old | install it (step 1), open a new terminal, run the start script again |
| the game files could not be downloaded | check the internet connection and run again (finished downloads are kept in `dist/`) |
| port 8080 is used by another program | `PORT=8081 ./start.sh` (Windows: `set PORT=8081` then `start.cmd`), then open `http://localhost:8081/` |
| the server did not build | make sure `go version` is 1.22+; Go downloads its libraries on the first build, so it needs internet |
| the page is black or says WebGL is unavailable | use Chrome or Edge, enable hardware acceleration in the browser settings, update the graphics driver |

`node tools/start.mjs --check` checks everything without starting the server. The server log is `data/server.log`. Nothing
else (Python, Chrome for tests, npm packages) is needed just to play.

## Read first, in this order

1. [docs/DESIGN.md](docs/DESIGN.md): the owner's rules. Breaking one means the PR is closed.
2. [design/wip/STATUS.md](design/wip/STATUS.md): what is done, in progress and next. Do not start what someone else owns.
3. [HANDOFF.md](HANDOFF.md): the technical reference. Section 4 (coordinates and conventions) before touching geometry;
   section 13 (the world pipeline) and 13f–13i (server, game, build mode) for the systems; section 14 (owner's decisions).
4. For building work: [src/kit/README.md](src/kit/README.md) (construction grid, kit API, budgets), then one finished family
   as an example (`src/kit/fam_apt9.js`, `src/kit/fam_house.js`).

Notes and comments sometimes point to `design/research/` or `design/ref/`: that is the owner's private research (photos,
street panoramas, surveys used to build the places). It is not in the repository and is never published; do not ask for it
or try to recreate it from map services.

## Setup

```
./start.sh                           # play (checks requirements, downloads the game files, builds, starts on :8080)
node tools/setup.mjs --dev           # for development: also the npm packages of the tests and tools (puppeteer-core, three)
node tools/setup.mjs --inputs        # only for rebuilding the world: map inputs + pipeline snapshot (docs/WORLD.md)
```
Playing needs Node 20+ and Go 1.22+. Development also needs npm (comes with Node) and Google Chrome for the browser tests
(`CHROME=/path/to/chrome` if it is not `/usr/bin/google-chrome`); the map pipeline needs Python 3.12. No GPU: set `SOFTGL=1`
for screenshots (slow).

## How the project fits together

- **Client** (`index.html`, `src/`): three.js, ES modules, no bundler. `src/main.js` starts the game, `src/gworld.js` gives the
  game systems the world, `src/w/` streams and draws tiles, `src/kit/` builds every building from grid pieces. Tiles are built
  in web workers (`src/w/tilework.js` → `src/w/tilebuild.js`).
- **Server** (`server/`): Go, authoritative. `server/game/` is the simulation (zombies, loot, building, support, collisions),
  `server/game*.go` the network layer and persistence. It generates each tile's gameplay data by running
  `node tools/gamegen.mjs`, which uses **the same** `src/w/tilebuild.js` code as the browser, so client and server agree.
- **World data** (`world/`, from the release): terrain, streets, buildings, metro per 256 m tile. Built by `tools/world/`
  from the frozen OSM extract. `data/gamedata/` is the server's cache of generated tiles (delete it after changing generators).

## Rules that are easy to break

- **Determinism.** Generators take a seed and use `RNG(seed)` from `src/kit/geo.js`. Never `Math.random()`, `Date`, object
  key order of unordered sources, or anything that depends on what was loaded before. `tools/tests/gamedata_test.mjs` checks
  that the browser and the server build identical tiles.
- **Stable ids.** Buildings, furniture, containers and doors are identified by their position in generation. Adding,
  removing or reordering generated items in an existing building changes ids and breaks saved worlds: avoid it, or say
  clearly in the PR that it happens and where.
- **Server authority.** A new player action is a message the server validates (type, range, reach, line of sight, rate) and
  answers; the client only shows the result. Do not add client-side state that the server does not know about.
- **One code path.** No single-player branches. `world.html` (the world viewer) and the old `src/world.js` /
  `src/tileworker.js` (the retired flat map) are legacy: do not extend them.
- **Shared files.** `src/kit/grid.js`, `grid_base.js`, `geo.js`, `materials.js`, `furnish.js`, `furniture.js`, `src/w/*.js` are
  used by everything: keep edits small and additive; never reformat them.
- **Budgets.** Triangle budgets per piece and building are in `src/kit/README.md`; check them in tests.
- **No large or foreign files.** Nothing over 1 MB in git; no photos, panoramas or screenshots of map services, no
  textures or models from the web. Research material stays on your machine (`design/research/` is git-ignored).
- **No attribution.** Do not mention AI systems, assistants or agents in code, comments, docs or commit messages, and do not
  add "generated with" lines or co-author trailers.

## Tests

Run what covers your change and paste the summary lines into the PR.

| What you touched | Run |
|---|---|
| Go server | `cd server && gofmt -l . && go vet ./... && go test ./...` |
| a building family / the kit | `node tools/tests/<family>_test.mjs` (apt9, aptpanel, house, industrial, market, newbuild, religious, retail, tvtower, metroentry), then `node tools/kit_build.mjs` (no new errors) |
| stairs, interiors, furniture | `node tools/tests/stair_test.mjs`, `node tools/tests/interior_test.mjs` |
| tile building (`src/w/tilebuild.js`, `src/gamedata.js`) | `node tools/tests/gamedata_test.mjs` (browser and server agree), `node tools/tests/power_test.mjs` |
| gameplay over the network | start a throwaway server: `tools/testserver.sh --build --fresh` (port 8090, its own data in `data/test/`), then e.g. `node tools/chartest.mjs http://localhost:8090`, `node tools/buildtest.mjs http://localhost:8090`, `node tools/supporttest.mjs`, `node tools/towertest.mjs` |
| movement, health hints, melee feel | `node tools/movetest.mjs http://localhost:8090` (sprint speed vs the server, climbing a yard wall, the health hint, swing screenshots) |
| two players | `node tools/mptest.mjs <outdir> http://localhost:8090`, `node tools/synctest.mjs …`, `node tools/nettest.mjs …` |
| map patches (`map/patches/`) | `tools/.venv/bin/python -I tools/world/patches.py --check` (after `node tools/setup.mjs --inputs`) |
| metro entrances / underpasses | `node tools/tests/metroentry_test.mjs`, in the game: `node tools/olmazortest.mjs http://localhost:8090` (walks Olmazor's underpass and plaza) |
| map pipeline | rebuild ([docs/WORLD.md](docs/WORLD.md)), `tools/.venv/bin/python -I tools/world/check_grades.py` (roads steeper than possible), then `node tools/tests/metro_test.mjs`, `node tools/tests/roadtunnel_test.mjs`, `node tools/world_hash.mjs --check` (expected to differ only where you meant it) |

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
- Do not commit generated output (`world/`, `kit/`, `export/`, `data/`, `dist/`), lockfile churn or formatting-only changes.
- Do not merge, force-push `main`, create releases, or edit `tools/release.json`; the owner does that.
