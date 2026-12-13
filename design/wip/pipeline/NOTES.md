# World-data pass "pipeline" (2026-11-25): finer OSM tags, metro exclusions, road tunnels

## 1. Finer OSM tags for the generators
- `tools/world/classify.py`: per building `tag` (the amenity / shop value that set the kind: the building's own tags, or the
  highest-priority POI inside when that POI decided the kind), `brand` (`brand` or `brand:en`), `cuisine`, `sub` and `pp`.
  - `sub` (from the building's own tags, else the POIs inside in priority order): `supermarket` (shop=supermarket | wholesale,
    building=supermarket), `mall` (shop=mall | department_store, or building=retail > 3,000 m2 with >= 2 levels), `market`
    (amenity=marketplace), `buildmat` (shop=building_materials | doityourself | trade), `carparts` (shop=car_parts | tyres),
    `fuel` / `cng` (amenity=fuel; cng when fuel:cng or fuel:lpg = yes or a name / brand / operator matches
    metan|метан|cng|propan|пропан), `cinema` (a MALL with an amenity=cinema POI inside). Canopies (building=roof) also take
    fuel / cng from an enclosing amenity=fuel area.
  - `pp`: POIs inside or within 6 m of a BLOCK footprint (each POI goes to its nearest building), `[(tag, name)]`, at most 8.
- `tools/world/s8_buildings.py`: per-tile string table `bs` (`bs[0] = ''`). Record `b` keeps its layout; field 12 is now always
  written when field 13 follows (landmark key or 0), field 13 = `[name, tag, brand, cuisine, sub, poiTag, poiName, ...]` as
  indices into `bs`, trailing zeros dropped; POI pairs only for BLOCK buildings with shops (flag 1).
- `src/w/tilebuild.js` (shared, small edit): passes them to the generators as `spec.name / tag / brand / cuisine` (strings, ''
  when unknown), `spec.sub` (or null) and `spec.pois = [[tag, name], ...]`; `place()` gets `use.pois` too. Names match what
  `fam_retail.js` (`spec.tag/brand/cuisine/name`, `use.pois` entries as `[tag, name]`) and `fam_market.js` (`spec.sub`) read.
- Counts in the current map: 8,746 grid buildings carry tags; subs: supermarket 233, mall 66, fuel 69, cng 23, buildmat 35,
  carparts 37, market 26, cinema 5; 546 shop-front BLOCK buildings carry POI lists.

## 2. Metro exclusions
- Stage 8 skips every OSM building id in `world/build/metro_exclude.json` (22 grid records in the playable area; 4 of the 27
  ids are not map buildings here, 1 was absorbed into a house plot and draws nothing of its own). Re-running stage 9 gave the same
  27 ids.

## 3. Road tunnels
- **Stage 3** (`s3_roads.py`): ways tagged tunnel (not building_passage / culvert, which stay at grade) are `under`. Each
  connected tunnel structure sits `depth` below the natural ground (main roads clear 5.0 + roof 0.8 + cover 1.2 = 7.0 m; minor
  4.2 + 0.6 + 1.0; service 3.4 + 0.5 + 0.8). From each structure end the road walks on along the straightest continuation
  (turn < 60°, roads only) and ramps up at 6 % / 8 % / 12 %; where no long enough continuation exists, the tunnel's own end
  becomes the ramp. Per way: `dr` (depth under the surface per dense sample), `ys` (surface), `y = ys - dr`, `cov` (roof fits
  under the ground), `tp = (clear, roof)`. 72 ways below ground in 63 structures, 114 ramps (5.3 km), 4.7 km covered.
- **Stage 3b** (`s3b_streets.py`): depressed parts of a way get no street polygons; at-grade parts are built as before.
  Open cuts get a footprint (trench + 6 m pavement slab beside each wall, 3.5 m over the tunnel past each portal; joints between
  ways are rounded). At-grade polygons of every way are clipped by the footprints. New tile records (documented in the file):
  `rt` (depressed pieces: deck, walls, states, slab heights, directions), `rh` (portals, in every tile the portal's terrain hole
  touches), `rs` (slab polygons with heights), `rf` (walkable slab strips). `r` flag 16 = below its surface. Also writes
  `world/build/roadcuts.pkl` (trenches, footprints, open-cut centre lines).
- **Bake** (`bake_terrain.py`): depressed segments are not graded as streets; after the building pads, the ground within
  wall + 2.9 m of every open cut drops 0.3 m under the deck (flat ends at portals and where the ramp leaves the ground). The
  terrain above covered tunnels stays continuous (natural ground, crossing streets graded as before).
- **Stage 8** also drops buildings standing > 30 % in an open-cut trench (5: four canopies over garage ramps, one small shed).
- **Pack** (`pack_tiles.py`): trees and street objects in open-cut footprints are dropped, parking / plaza polygons cut back
  (they were drawn on the carved ground).
- **Drawing + collision**: `src/kit/fam_roadtunnel.js` (new, mine) `buildRoadTunnels(json, ctx)`, called from `buildKit` in
  `src/w/tilebuild.js` (shared, small edit) for the browser and `tools/gamegen.mjs` alike: asphalt deck, service ledges, retaining
  walls with coping and parapet (open cut), tunnel walls + ceiling + lamps on the power grid (covered), headwall at each portal,
  pavement slabs. Gameplay: deck as sloped surfaces (overlapping at bends), walls / parapets / headwall as wall segments, slab
  strips as surfaces, a TRANSPORT building record over each portal so floorAt prefers the deck to the carved slope there. Portal
  holes go first in the tile's hole list (the terrain draws 16).
- Why slabs and portal holes: the 2 m terrain raster cannot hold a vertical wall; the slope between carved and natural samples
  (up to 2.9 m) lies under the slabs beside the cut and, at a portal, inside the terrain hole.

## Building ids that shift (records skipped; ids are `'b' + index` per tile)
20 tiles: -24_39 -25_36 -27_25 -28_31 -2_8 -4_35 -7_38 -7_9 13_7 14_7 15_31 1_-14 1_28 22_5 24_8 25_23 26_12 27_19 6_28 9_28.
House plots (`p` ids) unchanged everywhere. Saved state of these tiles should be reset.

## How to rerun (from the project root)
```
tools/.venv/bin/python -I tools/world/s3_roads.py       # roads.pkl with tunnel profiles
tools/.venv/bin/python -I tools/world/s3b_streets.py    # street tiles, tunnel records, roadcuts.pkl (~25 s)
tools/.venv/bin/python -I tools/world/s8_buildings.py   # buildings, tags, exclusions (~25 s)
tools/.venv/bin/python -I tools/world/bake_terrain.py   # heights incl. carved cuts (~30 s)
tools/.venv/bin/python -I tools/world/pack_tiles.py     # tile JSON (~3 s)
tools/.venv/bin/python -I tools/world/s9_metro.py --install   # metro reads the baked heights
node tools/tests/roadtunnel_test.mjs                    # [--all]
```
Stages 5 and 7 were not re-run (their outputs do not depend on the new road fields).

## Tests (all run after the rebuild)
Pass: apt9, aptpanel, gamedata (browser vs node identical), house, interior, market, metroentry, newbuild, power, religious,
retail, stair, tvtower, roadtunnel (new). Not passing, both unchanged by this pass (same result on the previous tiles):
- metro_test `--dir world/metro`: 4 of 256,286 checks — "walk: no wall across the way" at openings Chorsu m33BE, Oybek m38BR,
  Do'stlik m41AL: the metro-entrance seals (blank walls closing unbuilt openings, `fam_metroentry.js`) stand where the test walks.
- industrial_test: `map -25_13 INDUSTRIAL/SCHOOL 61x26 L2: level 1 room 0 cannot be reached` (fam_industrial).

## Known problems
- Very short tunnels (one covered sample) get two portals back to back: a 1 m beam over the cut.
- Buildings overlapping a trench by less than 30 % stay (e.g. a corner of a supermarket); their corner hangs over the cut.
- Tiles already over 16 terrain holes (basements + metro, e.g. -13_-10 with 47) lose two more basement holes to the portals.
- Pedestrian underpasses (382 mapped) are still not modelled; building passages stay at grade (no arch cut in the building).
- No lane markings in the tunnels; cars / zombie spawns along ramps use the at-grade road records as before.

## Shared edits
- `src/w/tilebuild.js`: building record field 13 -> spec fields + `use.pois`; import + call of `buildRoadTunnels` after the metro
  block in `buildKit` (holes unshifted).
- Renders: `design/progress/pipeline/` (tunnel_aq_*: Abdulla Qodiriy underpass, tunnel_kh_*: Kichik Halqa).
