# TV tower — what was built (2026-11-25)

File: `src/kit/fam_tvtower.js` (registered through `all.js` / `load.js`, which already listed it). Test: `node tools/tests/tvtower_test.mjs`.
Renders: `design/progress/tvtower/` (01 from 1 km at lod 2, 02 entrance plaza, 03 observation deck at eye level, 04 night, 05 from the
tower foot, 06 on the lattice stair, 07 antenna deck looking up the mast, 08 aerial of the grounds, 09 plaza gate and pavilion).
Plan and deviations from the research notes: `PLAN.md` (still valid; the changes below are additions).

## Parts (all `kind: 'merge'`, `lods: 3`, `player: false`, drawn in the tower frame: origin at the axis on the base pad, +x east, +z south)

| part | what | tris lod 0 / 1 / 2 |
|---|---|---|
| `tvtower_base` | stylobate, roof disc, leg pads; inside: granite floors, mosaic drum, lift lobby with 3 lift doors, foyer ring, four halls with doors, upper technical storey (slab 4.5), inside stair, roof hatch + ladder | 13.3k / 0.3k / 64 |
| `tvtower_legs`, `tvtower_rosette` | cone legs (down to the ground inside the base at lod 0), trefoil rosette with arches, mouths and portholes | 1.9k, 3.2k |
| `tvtower_pod_lower` | collars, observation band, glazed storeys, honeycomb flag screen (rewritten: tall hexagons, rows offset), terraces, drums, stair well, lift lobbies on every floor | 17.8k / 2.9k / 448 |
| `tvtower_lattice` | twin-tube lattice, rings, X bracing, core, gates; lod 1 has rings per tier and one X per tier | 30.5k / 3.7k / 128 |
| `tvtower_stair` | the curved double-lane stair 8.6 → 224, steel stair on the base wall, steps onto the disc | 37.2k / 1.5k / 0 |
| `tvtower_booms` | three boom levels: ring catwalk, rails, cantilever platforms, stayed truss booms; balconies, drum dishes, dipole frame, feeders | 8.3k / 0.5k / 0 |
| `tvtower_pod_upper` | bowl, two screened tiers, floors 212 / 216.5 with lobby, trapdoor plate at 212, stair well, open antenna deck 224 with rail and hatch, rim antennas | 7.2k / 1.3k / 190 |
| `tvtower_mast` | five tubes (two skins with door openings for sections 1–3), joint steps, collar decks with rails and hatches, stayed booms, inside caged ladders with rest gratings, doors, balcony 322.6, step pegs, ledges, dipole stubs, flag | 23.6k / 0.8k / 90 |
| `tvtower_lights` | red warning lamps (3 per level, tip) and floodlight boxes | 1.6k |
| `tvtower_site_fence` | F1–F5 fences on the terrain (lod 1: one band per 12 m), substation mesh fence | 32.8k / 0.5k / 0 |
| `tvtower_site_gates` | boom barrier, double leaves, sliding gate, turnstile, wicket (closed) | 1.2k |
| `tvtower_site_pavilion` | crescent entrance pavilion: podium and steps, facade bands, blue portal, glass doors, back door to the gallery, hall floor and ceilings, tower models, planters | 3.1k |
| `tvtower_site_gallery` | covered gallery with backlit photo panels, timber floor, steps up to the pavilion | 0.3k |
| `tvtower_site_service` | service buildings, guard booths, north annex (3 blocks, stacks), fuel tank and bund | 4.8k |
| `tvtower_site_ground` | car park, drive with kerbs, plaza, west plaza with 9 beds (draped on the terrain) | 1.2k |
| `tvtower_site_dishes` | 8 lawn dishes, dish deck with 10 dishes + ladder, dish yard with 7 dishes and 2 sheds | 8.1k / 0.3k |
| `tvtower_site_furniture` | flags, 12 globe lamps (`street_lamp_globes`), billboard (no lettering), solar array | 2.1k |
| `tvtower_furn` | the 156 entries of `TOWER.furniture` drawn with the shared furniture parts (viewing / export only) | 34.7k |
| `tvtower_all`, `tvtower_site`, `tvtower_complete` | viewing groups; `tvtower_complete` = everything the world draws | 233k / 16.2k / 1.4k |

Budgets (PLAN): lod 0 ≤ 250k, lod 1 ≤ 25k, lod 2 ≤ 1.5k for tower + site + furniture — met (checked by the test).

## Exports

- `TOWER` = `{ anchor, parts, decks (153), links (154: stair, door, ladder, hatch, lift), fence (with ground heights), gates, buildings
  (base, pavilion, 6 service boxes, 4 booths, each with doors), lights (red / flood positions), furniture (156, stable ids tvf0…),
  safeRooms, physics }`.
- `TOWER.physics` = `{ floors, ramps, segs }` in the format of `tilebuild.js` `phys` (floors `[cx, cz, ux, uz, hx, hz, y]`, ramps
  `[cx, cz, ux, uz, hx, hz, ymid, gx, gz]`, segs `[x0, z0, x1, z1, y0, y1, kind]`), tower frame: 2,232 floor rectangles (every deck),
  239 ramps (curved flights as chords of four treads), 738 wall / glass / rail segments.
- New lift data: `LIFT_AZ` 20 / 110 / 200, stops 0, 100, 105, 110; lift 1 also 115, 212, 216.5 (links of type `lift`, `power: true`).

## Placement in the world (no shared file edited for it)

Generator `tvtower` (`defGenerator` in this file). Its `use` (struct INDUSTRIAL, kind FOOD, 2 levels, area 4,950–5,130 m², depth
81–84 m) matches only the landmark record `b[0]` of `world/tiles/1_-15.json` in the whole map (checked against every tile), and `gen`
also requires `spec.landmark === 'tv_tower'` and the record's 67 × 55 cells. Weight 1e9 so it always wins for that record; no other
building's generator choice changes (the test checks the neighbouring tiles). The blueprint has one empty level and `bp.draw` draws
`tvtower_complete` under `towerToRecord()` (tower frame → record frame, from `ANCHOR`). Built through the real `buildKit` for tile
1_-15: detail 0 = 250k tris (tower in block 1 set '0', lod 1 in set '1'), detail 1 = 16.5k, detail 2 = 1.6k; top at y 392.4 (pad 16.95 + 375).

Site terrain: the site falls about 9 m from north-west to south-east and the game canal runs 4–40 m further north than the real one.
`TER` (10 m table of terrain relative to the pad, made by `design/wip/tvtower/terrain_sample.mjs` from the frozen tiles) puts fences,
gates, buildings, paving and dishes on the ground; the south fence (E1 / S1 / S2) now follows the top of the game's canal bank.

## Shared edits made

- `src/kit/viewer.js`: `&eye=x,y,z&at=x,y,z&fov=deg` — fixed camera in the frame of the first part shown (eye-level shots inside big
  parts; STATUS listed it as wanted). Two additive lines.

## Shared changes requested from `main` (sent)

1. Physics: `tilebuild.js` `place()` should add `bp.towerPhysics` (transformed by `mat · bp.towerMatrix`) to `phys`, so the
   server and client can walk the tower; then the cached game data of tile 1_-15 must be rebuilt (it is stale since the generator
   changed what the tile draws).
2. Skyline: tiles beyond `rings` are not loaded, so the tower vanishes past ~1.4 km. Keep one `tvtower_complete` lod-2 mesh (1.4k tris)
   at the axis (FAR_MARKS in public/src/w/world.js) while tile 1_-15 is not loaded.
3. Terrain pads under `TOWER.buildings` (pavilion floor 1.0 above the plaza, gallery, booths, service boxes) — the terrain shows
   through the gallery floor by up to ~0.8 m; drop the 6 map trees standing inside site buildings.
4. Ladders, hatches and powered lifts in the game (links of type `ladder`, `hatch`, `lift`).
5. Night: lamp lenses glow amber (emissive colour is fixed per kind), so the warning lamps are not red; the golden floodlit look needs a
   weak night emissive or real lights at `TOWER.lights` floods.
6. Found while testing: tile 1_-15 at detail 0 has NaN positions in `k:frame|10` / `k:frame|20` without the tower (house plots).

## Known problems / not done

- No new photographs were gathered this session; the research notes (40 images) were enough for what was built. Thin spots for a later
  pass: the north and west fences (unseen), the stylobate walls and interior plan, the upper pod interior.
- The pavilion's upper storeys are closed (no stair); the hall is one storey with a double-height centre.
- Interiors of service boxes are empty shells with a floor (no furniture except booth desks).
- In the kit viewer the ground plane sits at y 0, so site parts below the pad (south and west) are hidden there; in the world they sit on
  the terrain.
- Gates are drawn closed; `TOWER.gates` gives the game what it needs to open them. Base doors are closed recessed leaves.
- `kit_build` writes 48 MB of glTF for the family because the viewing groups repeat the parts.

## In the game (2026-11-26, coordinator)

- Physics, links, furniture, lamps and site buildings reach the tile through `bp.towerPhysics` / `bp.tower` in `src/w/tilebuild.js`
  (walls, floors, ramps; `phys.links` for ladders and lifts; `TOWER.furniture` as instanced, lootable, dismantlable furniture
  (the mesh no longer bakes it: `drawTower(g, lod, false)`); `TOWER.lights` as real lights kind 2 (red) / 3 (flood) in
  `src/w/lights.js`; site buildings in `foot`, so map trees inside them are dropped).
- Ladders and lifts (`server/gametower.go`, `src/links.js`): E at either end of a ladder, or in a lift at a stop ("Lift to 100 m").
  The server checks the player is there (a lift: power in the district), ignores their moves for the time it takes (ladders
  0.55 m/s, slower when overloaded; lifts 4 m/s + 3 s for the doors), then puts them at the other end. Zombies do not follow.
- Ring decks leave an opening over the curved flights that arrive at them (`wells` in `towerPhysics`): before, the 224 m deck
  covered the stair well and nobody could walk back down.
- Red warning lamps use the new material `lamp_red` (red emissive); far tiles draw them bigger.
- Terrain pads under the site buildings and the gallery: `node tools/world/tvtower_pads.mjs` -> `world/build/extra_pads.json`, read
  by `bake_terrain.py` (they level footpaths under them too). Rebake order: bake_terrain, pack_tiles, s9_metro --install.
- Skyline: `src/w/world.js` `FAR_MARKS` draws `tvtower_complete` lod 2 while tile 1_-15 is not drawn.
- Test: `tools/testserver.sh --fresh; node tools/towertest.mjs` (lift to 216.5 m, stair well to 224 m, mast ladder up and down,
  lift down; screenshots in `design/progress/tvtower_game/`).
- Still open: gates drawn closed are not doors you can open; hatches and the 212 m trapdoor are always open; floodlights light only
  near the camera (the real-light pool), not the whole shaft from afar.
