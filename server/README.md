# Tashkent game server (Go)

Serves the whole game (code, textures, map tiles) and runs one shared world for all players.

```
cd server
go build -o tashkent-server .
./tashkent-server -addr :8080 -root .. -db ../data/server.db -day 60
```
Open `http://<host>:8080/` (redirects to `world.html`). Each player logs in or creates an account; everyone is in the same city.

| Flag | Default | Meaning |
|---|---|---|
| `-addr` | `:8080` | listen address |
| `-root` | `..` | the project folder (must contain `public/index.html`); the browser gets only its `public/` folder |
| `-db` | `../data/server.db` | SQLite file: accounts, sessions, world state, last player positions |
| `-day` | `60` | real minutes per game day |
| `-config` | `../data/game.json` | power grid, tap water and weather (written with the defaults if missing; edit it while the server runs, it is re-read within 3 s) — see `gameworld.go` |

**What is shared:** player positions (sent 10 times a second to players within 450 m), the clock (day and hour, so the power grid
fails for everyone at the same time), doors, light switches, smashed and boarded windows, generators (fuel runs on the shared
clock), chat. World changes are saved per map tile; the clock, generators and positions every 30 s and on logout.

**Security:** passwords are bcrypt-hashed; sessions are random 192-bit tokens (30 days); login/register is rate-limited per
address; every message from a client is validated (tile keys, paths, value types, sizes); the server never serves `server/`,
`tools/`, `node_modules/` or hidden files. Put it behind HTTPS (a reverse proxy) for a public server.

**Files:** `main.go` (flags, routes), `static.go` (static files, gzip, caching), `auth.go` (accounts), `store.go` (SQLite),
`world.go` (the shared world: one goroutine owns all state; message list at the top). Client side: `public/src/w/net.js` + `public/src/w/view.js`.
Test: `node tools/mptest.mjs <outdir>` (two browsers, two accounts, checks positions, doors, switches).

**The game** (`index.html`, `mode=game`): the server also simulates zombies, doors, windows, barricades, containers and ground
piles (`gamenet.go`, `game/`), and keeps each player's character (inventory, health, needs, skills: `gamechar.go`,
`game/char.go`). Tests: `node tools/mpgame.mjs <dir>` (two browsers), `node tools/chartest.mjs` (the character, protocol only),
`go test ./game/`. Not on the server yet: campfires and cars (HANDOFF 13h lists what is still trusted from the browser).
