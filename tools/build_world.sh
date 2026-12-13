#!/bin/bash
# Builds the city from map/data + map/patches: the same as  node tools/build_world.mjs  (see there and docs/WORLD.md).
exec node "$(dirname "$0")/build_world.mjs" "$@"
