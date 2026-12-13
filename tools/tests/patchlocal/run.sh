#!/bin/bash
# Slow check (two whole builds, ~15 min): map patches change only the tiles around them and renumber nothing.
# Makes four test patches near the centre (remove, reshape, add a building, add a lane) in data/test/patches, builds the city
# without and with them, and compares (tools/tests/patchlocal/compare.mjs). Leaves world/ built WITHOUT the test patches.
set -euo pipefail
cd "$(dirname "$0")/../../.."
node tools/build_world.mjs --if-needed
rm -rf data/test/pw data/test/patches; mkdir -p data/test/pw
node tools/tests/patchlocal/make_patches.mjs
MAP_PATCHES=data/test/patches node tools/build_world.mjs > data/test/pw/patched.log 2>&1 || { echo "patched build failed: data/test/pw/patched.log"; exit 1; }
cp -r public/world/tiles data/test/pw/patched_tiles
node tools/build_world.mjs > data/test/pw/base.log 2>&1 || { echo "base build failed: data/test/pw/base.log"; exit 1; }
cp -r public/world/tiles data/test/pw/base_tiles
node tools/tests/patchlocal/compare.mjs
