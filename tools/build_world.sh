#!/bin/bash
# Rebuilds the city (world/tiles, world/meta.json, world/metro) from the frozen map inputs. See docs/WORLD.md.
#   node tools/setup.mjs --inputs            once: map inputs + the pipeline snapshot (world/build as released)
#   tools/build_world.sh                     re-run from the terrain bake down (bake, pack, metro)
#   tools/build_world.sh --from roads        re-run from a stage down: extract relief water roads plots green buildings pads bake pack metro
#   tools/build_world.sh --all               everything from the OSM extract with today's code (a NEW world: ids change)
#   add --verify to compare the result with tools/world.sha256 (the released world)
# Map patches (map/patches/*.json, see map/README.md) apply from stage "water" on; the script refuses to skip them.
# Needs Python 3.12 (tools/.venv is made on first run) and Node 20+.
set -euo pipefail
cd "$(dirname "$0")/.."
export PYTHONHASHSEED=0          # string set / dict order must not change between runs
FROM=bake; VERIFY=0
while [ $# -gt 0 ]; do
  case "$1" in
    --from) FROM="$2"; shift ;;
    --all) FROM=extract ;;
    --verify) VERIFY=1 ;;
    *) echo "unknown option $1"; exit 1 ;;
  esac
  shift
done
STAGES=(extract relief water roads plots green buildings pads bake pack metro)
case " ${STAGES[*]} " in *" $FROM "*) ;; *) echo "unknown stage $FROM (one of: ${STAGES[*]})"; exit 1 ;; esac

PY=tools/.venv/bin/python
if ! command -v python3 >/dev/null; then echo "Python 3.12 is needed for the map pipeline (python3 not found)."; exit 2; fi
if [ ! -x $PY ]; then
  echo "Creating tools/.venv (Python packages for the pipeline, once)…"
  python3 -m venv tools/.venv || { echo "python3 -m venv failed: on Ubuntu / Debian install it with  sudo apt install python3-venv"; exit 2; }
  $PY -m pip install -q -r tools/requirements.txt
fi
need=(tools/osm_raw/uzbekistan.osm.pbf tools/dem/N41E069.hgt world/build/districts.pkl world/build/districts_ll.pkl)
[ "$FROM" = extract ] || need+=(world/build/roads.pkl world/build/plots.pkl tools/cache/features.pkl)
for f in "${need[@]}"; do
  [ -f "$f" ] || { echo "missing $f: run  node tools/setup.mjs --inputs  first"; exit 1; }
done
mkdir -p tools/cache world/build

# map patches (map/patches/*.json) are read by every stage from "water" on: when they changed since the last build, those
# stages must run again, or the world would silently ignore them
PATCHES=$($PY -I tools/world/patches.py --digest) || { $PY -I tools/world/patches.py --check; exit 1; }
APPLIED=$(cat world/build/patches.sha256 2>/dev/null || $PY -I -c "import hashlib; print(hashlib.sha256(b'[]').hexdigest())")
idx() { local i=0; for s in "${STAGES[@]}"; do [ "$s" = "$1" ] && echo $i && return; i=$((i + 1)); done; }
if [ "$PATCHES" != "$APPLIED" ] && [ "$(idx "$FROM")" -gt "$(idx water)" ]; then
  echo "The map patches (map/patches/) changed since the world was last built with them."
  echo "Rebuild from the first stage that reads the map:   tools/build_world.sh --from water"
  exit 1
fi

run=0
step() { # step <name> <command...>
  local name=$1; shift
  [ "$name" = "$FROM" ] && run=1
  [ $run = 1 ] || return 0
  echo; echo "== $name: $*"; local t=$SECONDS; "$@"; echo "   ($((SECONDS - t)) s)"
}
step extract   $PY -I tools/extract.py tools/osm_raw/uzbekistan.osm.pbf tools/cache/features.pkl
step relief    $PY -I tools/world/s1_relief.py
step water     $PY -I tools/world/s2_water.py
step roads     $PY -I tools/world/s3_roads.py
[ $run = 1 ] && { echo; echo "== streets"; $PY -I tools/world/s3b_streets.py; }
step plots     $PY -I tools/world/s7_plots.py
step green     $PY -I tools/world/s5_green.py
step buildings $PY -I tools/world/s8_buildings.py
step pads      node tools/world/tvtower_pads.mjs
step bake      $PY -I tools/world/bake_terrain.py
step pack      $PY -I tools/world/pack_tiles.py
step metro     $PY -I tools/world/s9_metro.py --install
if [ "$FROM" = extract ]; then
  # stage 8 skips the map buildings the metro stage lists (metro_exclude.json), which only exists after stage 9: run 8 .. 9 again
  echo; echo "== second pass for the metro exclusions"
  $PY -I tools/world/s8_buildings.py && $PY -I tools/world/bake_terrain.py && $PY -I tools/world/pack_tiles.py && $PY -I tools/world/s9_metro.py --install
fi
[ "$(idx "$FROM")" -le "$(idx water)" ] && echo "$PATCHES" > world/build/patches.sha256
echo
echo "World rebuilt. Delete data/gamedata/ (the server's tile cache) before starting the server on it."
if [ $VERIFY = 1 ]; then node tools/world_hash.mjs --check; fi
