# Map generation v2: the world built from compact map data in git (planned and done 2026-12-01; state: STATUS.md item 0)

## Goal
Anyone who clones the repository can build exactly the same city, and improve it through a pull request (map patches or
generator code) without access to releases. The world is generated from a small extract of OpenStreetMap kept in git, by
fixed rules; nothing built is stored in git or needed from a release.

## Pieces
1. **Frozen raw data, archived.** The OSM extract (`uzbekistan-261112`) and the SRTM tile stay as they are, in the
   map-inputs release, only for re-extracting later. Nobody needs them to build or play.
2. **Compact map data in git** (`map/data/`): only what the generator reads, inside the playable area plus a margin:
   building footprints and their tags of interest, roads / paths / rails with their tags, water, land use and green areas,
   points of interest, metro (ways, stations, entrances), the relief window (SRTM, cropped, quantised), the 12 power
   districts (now hand-made pickles: become plain data). Coordinates quantised (e.g. 1 cm in game metres), tags reduced to
   the keys the generator uses. Text-friendly and split by area (e.g. one file per 1 km cell) so pull requests show readable
   diffs. Target: a few tens of MB in git; to be measured.
   - `tools/map_extract.py` makes it from the raw extract once (re-run only on purpose, with a new world).
3. **Map patches** (`map/patches/`, exists for remove / tags): add `add` (a new building, road, wall, area, with its
   geometry and tags) and `move` / `reshape` (new geometry for an existing object). Patches apply to the compact data
   before generation, as today. Each patch says why; one file per district or topic.
4. **Generator** (`tools/world/` stages, `src/kit/` builders): reads only `map/data/` + `map/patches/`, deterministic
   (fixed seeds per object, fixed orders; done for trees, plots and the terrain bake), builds `world/` locally in minutes.
   No pipeline snapshot any more: every build runs all stages from the compact data.
5. **Stable ids.** Buildings, plots, furniture and containers get ids from what they are (OSM id or patch id + part), not
   from list positions, so adding or removing one object never renumbers the others and saved worlds stay valid. Needed
   before contributors change the map.
6. **Releases** shrink to textures / models (and optional pre-built worlds for convenience). `tools/setup.mjs` builds the
   world when no pre-built one matches the data.

## Contributions
- A player can improve the map (their own street, home, a missing building) with a patch, or improve a building type /
  street rule in the generator code, check it locally (build, look, tests), and send a pull request. Nobody publishes
  anything; the owner merges, the server rebuilds the world from the same data.
- Checks for pull requests: patch validation (`tools/world/patches.py --check`), a full build, tests, and a report of which
  tiles / ids changed.
- Docs: `map/README.md` (patches), `docs/WORLD.md` (data, generator, building), CONTRIBUTING.md (map PRs).

## Steps for tomorrow
1. Measure what the generator reads from `features.pkl` and the other inputs; design the compact format; write
   `tools/map_extract.py`; check size.
2. Switch every stage to read the compact data (with patches); build; compare with today's world (expected: identical, or
   explained differences).
3. Stable ids; extend patches with add / reshape; tests.
4. Setup and docs; remove the pipeline-snapshot release step; one clean build from a fresh clone.
