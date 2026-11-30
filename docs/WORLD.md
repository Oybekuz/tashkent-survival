# The world: download or rebuild

The city is generated from **one frozen OpenStreetMap extract** (Geofabrik `uzbekistan-261112`, 2026-11-12). A newer
extract would move, add and renumber buildings, so every saved world would break. The extract and every other large input
are kept in this repository's releases, with checksums in `tools/release.json`.

## Just run the game

`node tools/setup.mjs` downloads the **built** world (`world/tiles`, `world/meta.json`, `world/metro`), so there is nothing
to build. This is the same world the reference server runs.

## Rebuild it from the map

Needed when you change the pipeline (`tools/world/`) or want to check that the published world comes from the published
inputs. Needs Python 3.12 (on Ubuntu / Debian also `sudo apt install python3-venv`).

```
node tools/setup.mjs --inputs        # map inputs (~140 MB) + the pipeline snapshot (~340 MB)
tools/build_world.sh --verify        # bake, pack, metro from the snapshot, then compare with tools/world.sha256
tools/build_world.sh --from roads    # re-run from the stage you changed down (stages in the table below)
```

The world was built up stage by stage while the pipeline code changed, so **the snapshot of every stage's output
(`world/build/`) is part of the frozen inputs**: a rebuild starts from it and re-runs only the stages from the one you changed
down. `tools/build_world.sh --all` also re-reads the OSM extract and runs every stage (a few minutes more; that it gives
the identical world has not been checked yet, so compare with `--verify`).

Since release `data-2026-11-30` the released world is built with today's pipeline: re-running bake + pack + metro from the
snapshot gives it byte for byte (`--verify`), and a full rebuild with the same inputs gives the same world on every run.
Trees and house plots are seeded per object and the terrain bake draws overlapping shapes in a fixed order, so a map patch
changes only the tiles it touches.

`build_world.sh` creates `tools/.venv` with the pinned packages of `tools/requirements.txt` on first run and sets
`PYTHONHASHSEED=0`. The stages, in order (names for `--from`):

| Stage | Script | Output |
|---|---|---|
| extract | `tools/extract.py` | `tools/cache/features.pkl`: buildings, roads, water, land use, POIs of greater Tashkent |
| relief | `tools/world/s1_relief.py` | `world/build/relief8.npy` (8 m grid, y = 0 at Amir Timur square) |
| water | `tools/world/s2_water.py` | rivers, canals, lakes and the water table |
| roads | `tools/world/s3_roads.py`, `s3b_streets.py` | 3D road profiles, bridges, tunnels, street polygons per tile |
| plots | `tools/world/s7_plots.py` | walled mahalla house plots |
| green | `tools/world/s5_green.py` | ground cover, 1.1 million trees, street furniture |
| buildings | `tools/world/s8_buildings.py` | building footprints as 1.5 m cell masks, building pads |
| pads | `tools/world/tvtower_pads.mjs` | extra level pads (the TV tower site) |
| bake | `tools/world/bake_terrain.py` | `world/tiles/*.bin.gz`: 2 m heights and ground cover |
| pack | `tools/world/pack_tiles.py` | `world/tiles/*.json`, `world/meta.json` |
| metro | `tools/world/s9_metro.py --install` | `world/metro/*.json`: tunnels, stations, viaducts |

Details of each stage: `HANDOFF.md` sections 5 and 13, and `design/wip/*/NOTES.md`.

After a rebuild, delete the server's tile cache (`data/gamedata/`) and use a fresh database: the server's saved world state
refers to the old ids.

## Fixing map data

The extract stays frozen; corrections (remove an object, change its tags) are JSON patches in `map/patches/`, applied by
every stage that reads the map. How to write one: [map/README.md](../map/README.md). After changing patches the world must be
rebuilt from the `water` stage (`tools/build_world.sh --from water`); the script refuses a shorter rebuild.

## Changing the world on purpose

A pipeline change that alters `world/` must say so in its PR, with the output of `node tools/world_hash.mjs --check`
(which tiles changed) and why. When the owner accepts it, they publish a new world release, update `tools/release.json`
and `tools/world.sha256` together, and reset the reference server.

## Licence

The extract and everything built from it are under the ODbL, © OpenStreetMap contributors (see `NOTICE.md`).
