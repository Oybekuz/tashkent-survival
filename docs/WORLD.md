# The world: map data, patches, generator

The city is **built on your machine** from data in this repository; no built world is downloaded. Three parts:

| Part | Where | What |
|---|---|---|
| Map data | `map/data/` (in git, ~65 MB) | the parts of one frozen OpenStreetMap extract (Geofabrik `uzbekistan-261112`, 2026-11-12) that the generator reads: outlines and tags of buildings, roads, water, land use, parks, points of interest, metro; the SRTM relief of the city; the 12 power districts |
| Map patches | `map/patches/` (in git) | reviewed corrections and additions on top of the frozen data: see [map/README.md](../map/README.md) |
| Generator | `tools/world/` (+ `public/src/kit/`, `public/src/w/` in the game) | fixed rules that turn the map into terrain, streets, buildings, trees, metro |

The same data, patches and generator give the same city on every machine (every random choice is seeded by the map object
it belongs to, every list is in a fixed order). The extract stays frozen: a newer one would move and renumber buildings and
break saved worlds. The raw extract and relief tile (dated 2026-11-13) are the only file of the GitHub release `data-2026-11-27` (`node tools/setup.mjs --inputs`)
only for writing `map/data/` again on purpose.

## Building it

`./start.sh` (Windows `start.cmd`) builds the city on the first run and again whenever the map data, the patches or the
generator changed. By hand:

```
node tools/build_world.mjs                  # the whole city (about 7 minutes on a fast machine)
node tools/build_world.mjs --if-needed      # only if world/ was built from other data or generator code
node tools/build_world.mjs --from roads     # only from a stage down (after one whole build), while working on that stage
node tools/build_world.mjs --verify         # and compare the result with tools/world.sha256 (the reference city)
```

It needs Python 3.11–3.13 and creates `tools/.venv` with the pinned packages of `tools/requirements.txt` on the first run
(`tools/build_world.sh` does the same on Linux / macOS). Outputs: `public/world/tiles/`, `public/world/meta.json`, `public/world/metro/` (the city),
`world/build/` (intermediate files of the stages), `world/source.sha256` (what the city was built from). The game server
keeps a cache of generated tile data per city version in `data/gamedata/`; a new city gets a new cache by itself.

The stages, in order (names for `--from`):

| Stage | Script | Output |
|---|---|---|
| relief | `tools/world/s1_relief.py` | `world/build/relief8.npy` (8 m grid, y = 0 at Amir Timur square) |
| water | `tools/world/s2_water.py` | rivers, canals, lakes and the water table |
| roads | `tools/world/s3_roads.py`, `s3b_streets.py` | 3D road profiles, bridges, tunnels, street polygons per tile |
| plots | `tools/world/s7_plots.py` | walled mahalla house plots |
| green | `tools/world/s5_green.py` | ground cover, 1.1 million trees, street furniture |
| buildings | `tools/world/s8_buildings.py` | building footprints as 1.5 m cell masks, building pads, stable ids |
| pads | `tools/world/tvtower_pads.mjs` | extra level pads (the TV tower site) |
| bake | `tools/world/bake_terrain.py` | `public/world/tiles/*.bin.gz`: 2 m heights and ground cover |
| pack | `tools/world/pack_tiles.py` | `public/world/tiles/*.json`, `public/world/meta.json` |
| metro | `tools/world/s9_metro.py --install` | `public/world/metro/*.json`: tunnels, stations, viaducts |
| overview | `tools/world/s10_overview.py` | `public/overview.json` (in git): the map screen's roads, rails, water, parks, place / street / metro labels |

All stages read the map through `tools/world/mapdata.py` (`load()`: map data + patches, `relief()`, `districts()`). Details of
each stage: `HANDOFF.md` sections 5 and 13, and `design/wip/*/NOTES.md`.

## Ids and saved worlds

Every building and house plot has an id from its map object: `w123456` (an OSM way), `r123` (a relation; `.1`, `.2` for its
further outlines), `x-name` (added by a patch), `hw123456` (the yard of house `w123456`). Doors, containers and furniture are
named after their building. So a patch or a generator change that adds, removes or reshapes one building leaves the ids of
every other building as they were: saved worlds stay valid except for what was changed.

## Rules for the generator

- **Deterministic.** Seed random choices by the object (`h01(osm id, …)`), never by position in a list or by
  `random` / time; spatial index queries go through `qsorted()` (common.py) so their order does not depend on other objects.
- **Local.** A change to one object must change only the tiles around it. Check with two builds and
  `node tools/world_hash.mjs --check`.
- **Tags.** `map/data/` keeps only the tag keys listed in `KEYS` (tools/world/mapdata.py). A stage that reads a new key
  needs it added there and `map/data/` written again (`node tools/build_world.mjs --extract`, which needs
  `node tools/setup.mjs --inputs`); `tools/tests/mapkeys_test.mjs` catches a key that was forgotten.

## Changing the world on purpose

A pull request that changes the city (generator or patches) says so, with the output of `node tools/world_hash.mjs --check`
(which tiles changed) and why. When the owner merges it they update `tools/world.sha256` (`node tools/world_hash.mjs`); servers
rebuild the city from the new data on their next start.

## Licence

The map data and everything built from it are under the ODbL, © OpenStreetMap contributors (see `NOTICE.md`).
