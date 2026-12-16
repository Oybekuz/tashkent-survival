#!/bin/bash
# Throwaway game server for tests on :8090 (GAME_TEST_GIVE=1: tests may give themselves materials; never on the live server).
# Everything it keeps is in data/test/: database, config (the default config with zombies off, made on first run),
# tile cache, log. Restarts it if it runs. Usage: tools/testserver.sh [--build] [--fresh]   (--fresh: new database and cache)
# GEN=n tile generator workers (default 3: each takes 0.3-0.8 GB, and test lanes run beside browsers).
# More than one at a time (tools/test.mjs runs test lanes in parallel): PORT=8091 TESTDIR=data/test2 tools/testserver.sh ...
set -e
G="$(cd "$(dirname "$0")/.." && pwd)"; P="${PORT:-8090}"; D="$G/${TESTDIR:-data/test}"; mkdir -p "$D"
# stop the running one first: --fresh removes its files (Windows cannot delete a database that is open)
if [ -f "$D/pid" ]; then kill -TERM "$(cat "$D/pid")" 2>/dev/null || true; sleep 2; fi
for a in "$@"; do
  [ "$a" = --build ] && (cd "$G/server" && go build -o "$D/srvtest" .)
  [ "$a" = --fresh ] && rm -rf "$D"/build.db* "$D/gamedata"
done
[ -x "$D/srvtest" ] || (cd "$G/server" && go build -o "$D/srvtest" .)
cd "$G/server"
if [ ! -f "$D/game.json" ]; then
  # the server writes its default config when the file is missing: start it once without the simulation to get one
  if [ -f "$G/data/game.json" ]; then cp "$G/data/game.json" "$D/game.json"; else
    "$D/srvtest" -addr 127.0.0.1:$((P + 100)) -root .. -db "$D/cfg.db" -config "$D/game.json" -gen 0 > /dev/null 2>&1 & p=$!
    for i in $(seq 1 30); do [ -s "$D/game.json" ] && break; sleep 0.5; done
    kill -TERM $p 2>/dev/null || true; wait $p 2>/dev/null || true; rm -f "$D"/cfg.db*
  fi
  node -e "const fs=require('fs'),f=process.argv[1],c=JSON.parse(fs.readFileSync(f));Object.assign(c.zombies,{density:0,max:1,respawn:false});fs.writeFileSync(f,JSON.stringify(c,null,2))" "$D/game.json"
fi
GAME_TEST_GIVE=1 nohup "$D/srvtest" -addr :$P -root .. -db "$D/build.db" -config "$D/game.json" -cache "$D/gamedata" -gen "${GEN:-3}" >> "$D/server.log" 2>&1 &
echo $! > "$D/pid"
for i in $(seq 1 30); do curl -s -o /dev/null localhost:$P/index.html && break; sleep 1; done
