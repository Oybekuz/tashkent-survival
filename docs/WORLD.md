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
node tools/build_world.mjs                  # the whole city (a few minutes)
node tools/build_world.mjs --if-needed      # only if world/ was built from other data or generator code
node tools/build_world.mjs --from roads     # only from a stage down (after one whole build), while working on that stage
node tools/build_world.mjs --verify         # and compare the result with tools/world.sha256 (the reference city)
```

The stages are one Go program, `server/cmd/worldgen` (package `server/worldgen`); the script builds it into
`server/tashkent-worldgen` when its source changed and runs it once per stage (`WORLD_JOBS=n` limits its parallel workers). Outputs: `public/world/tiles/`, `public/world/meta.json`, `public/world/metro/` (the city),
`world/build/` (intermediate files of the stages), `world/source.sha256` (what the city was built from). The game server
keeps a cache of generated tile data per city version in `data/gamedata/`; a new city gets a new cache by itself.

The stages, in order (names for `--from`):

| Stage | Code (`server/worldgen/`) | Output |
|---|---|---|
| relief | `relief.go` | `world/build/relief8.npy` (8 m grid, y = 0 at Amir Timur square) |
| water | `water.go` | rivers, canals, lakes and the water table |
| roads | `s3roads.go`, `s3streets.go` | 3D road profiles, bridges, tunnels, street polygons per tile |
| plots | `plots.go`, `classify.go` | walled mahalla house plots |
| green | `s5green.go` | ground cover, 1.1 million trees, street furniture |
| buildings | `s8buildings.go` | building footprints as 1.5 m cell masks, building pads, stable ids |
| pads | `tools/world/tvtower_pads.mjs` | extra level pads (the TV tower site) |
| bake | `bake.go` | `public/world/tiles/*.bin.gz`: 2 m heights and ground cover |
| pack | `pack.go` | `public/world/tiles/*.json`, `public/world/meta.json` |
| metro | `metro*.go` | `public/world/metro/*.json`: tunnels, stations, viaducts |
| aprons | `s11aprons.go` | the `ap` records of the tiles: free ground for cafe terraces and car parks |
| overview | `s10overview.go` | `public/overview.json` (in git): the map screen's roads, rails, water, parks, place / street / metro labels |

All stages read the map through `server/worldgen/mapdata.go` (`LoadMap`: map data + patches, `Relief`, and `ReadDistricts` in
pack.go). Map patches are checked with `(cd server && go run ./cmd/worldgen patches)`; roads steeper than possible are listed by
`(cd server && go run ./cmd/worldgen grades)`. Details of
each stage: `HANDOFF.md` sections 5 and 13, and `design/wip/*/NOTES.md`.

## Ids and saved worlds

Every building and house plot has an id from its map object: `w123456` (an OSM way), `r123` (a relation; `.1`, `.2` for its
further outlines), `x-name` (added by a patch), `hw123456` (the yard of house `w123456`). Doors, containers and furniture are
named after their building. So a patch or a generator change that adds, removes or reshapes one building leaves the ids of
every other building as they were: saved worlds stay valid except for what was changed.

## Rules for the generator

- **Deterministic.** Seed random choices by the object (`H01(osm id, …)`), never by position in a list, map iteration order,
  goroutine scheduling or time; spatial index queries (`STRTree.Query`) return sorted indices so their order does not depend
  on other objects; parallel work writes its results by index.
- **Local.** A change to one object must change only the tiles around it. Check with two builds and
  `node tools/world_hash.mjs --check`.
- **Tags.** `map/data/` keeps only the tag keys listed in `MapKeys` (server/worldgen/mapwrite.go). A stage that reads a new key
  needs it added there and `map/data/` written again (`node tools/build_world.mjs --extract`, which needs
  `node tools/setup.mjs --inputs`); `tools/tests/mapkeys_test.mjs` catches a key that was forgotten.

## Changing the world on purpose

A pull request that changes the city (generator or patches) says so, with the output of `node tools/world_hash.mjs --check`
(which tiles changed) and why. When the owner merges it they update `tools/world.sha256` (`node tools/world_hash.mjs`); servers
rebuild the city from the new data on their next start.

## Licence

The map data and everything built from it are under the ODbL, © OpenStreetMap contributors (see `NOTICE.md`).
