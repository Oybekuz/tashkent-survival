# World build in Go instead of Python (owner, 2026-12-12) — trial on branch `go-worldgen`

Owner: the map build took long on a 6-core 5 GHz machine and needs Python, Go and Node; "lets test rewriting python fully in
go"; if it works it replaces the Python pipeline, if not we see. Python 3.12 + tools/.venv (numpy, shapely, scipy, osmium,
pillow) go away; Go (the server's toolchain) + Node stay.

## Baseline (Python, 2026-12-12, WORLD_JOBS=6, this machine): 9 min 42 s
relief 1 s, water 10, roads 17, streets ~40, plots 340, green 43, buildings 35, pads 0 (node), bake 35, pack 3, metro 32,
aprons 22, overview 5. Result matched tools/world.sha256 (deterministic). Reference copy: data/worldref/ (build/, public_world/,
overview.json, build_times.log) and the intermediate files as neutral JSON in data/worldref/json/ (tools/world/dump_json.py:
every pickle / npy, plus features.json.gz = mapdata.load(), classify.json.gz = classify.B / BOUND / LANDMARKS).

## Layout
- `server/worldgen/` (package worldgen): geometry (Clipper 6 port github.com/ctessum/go.clipper for buffer / union /
  intersection / difference, own STR tree, nearest, line ops, simplify, hulls, rotated rectangles), the neutral JSON format
  (same as dump_json.py, so a Go stage can read a Python stage's output and the other way round while both exist), npy,
  rasters (gaussian, distance transform, ...), common.py constants, mapdata + patches, classify.
- `server/cmd/worldgen`: `go run ./cmd/worldgen <stage>`; tools/build_world.mjs runs the built binary.
- Intermediate files: world/build/<name>.json.gz in the neutral format (instead of pickles), big rasters as .npy.

## Order
1. Geometry kit + IO + common (tests against shapely on fixtures).
2. mapdata + patches + classify (equal to features.json.gz / classify.json.gz, up to float noise).
3. plots (the slow one) — reads the Python roads / water / classify outputs, writes plots.json.gz for the Python stages.
4. The rest in pipeline order: relief, water, roads, streets, green, buildings, bake, pack, metro, aprons, overview; then
   extract (the raw OSM extract, owner only) and the helpers (census, check_grades).
5. Remove Python: scripts, tools/.venv, requirements.txt, build_world.mjs Python set-up, HANDOFF / docs.

## Accepted differences
The geometry engine differs (GEOS vs Clipper): plot outlines and cuts can move slightly, the world hash changes, the server's
tile cache must be cleared after the switch. Each stage is checked by counts against Python (plots kept / dropped, houses
absorbed, trees, pads ...), overlap checks and renders; the build must stay deterministic (same output on every run and
machine: fixed orders, integer Clipper coordinates, no map iteration order in outputs).

## Result (2026-12-12): done, Python removed on the branch
Every stage, the extract and the helpers are Go (`server/worldgen`, `server/cmd/worldgen`); tools/build_world.mjs builds
the binary (`server/tashkent-worldgen`) and runs one stage per process; start.mjs and the docs need only Node and Go.
- Full build from a fresh checkout, no Python on the path: **3 min 34 s** on all cores (peak 8.9 GB in the bake),
  **3 min 06 s** with WORLD_JOBS=6 (6.5 GB), against 9 min 42 s for Python. Stages (6 workers): relief 1 s, water 4, roads
  with streets 34, plots 80, green 17, buildings 14, bake 18, pack 3, metro 7, second pass, aprons 5, overview 2.
- Deterministic: the all-core and the 6-worker builds give the same 12,565 world files and the same intermediate files.
- Against Python: buildings (stage 8) and the overview byte for byte; roads identical; street surfaces within 0.1 % per
  kind (0.7 % for the bare-soil strips); green identical except trees on canal banks (1.3 % of trees move); 6 more
  buildings at the playable boundary (the boundary buffer rounds differently); aprons the same buildings and areas.
- World tests on the new city pass: mapkeys, metro, roadtunnel, metroentry, tvtower, power, gamedata (browser vs node).
- The extract is checked against pyosmium on a small file (testdata/extract.osm.pbf); not yet on the whole raw extract.
- After merging: update tools/world.sha256, and every server deletes data/gamedata/ once (the city changed).
