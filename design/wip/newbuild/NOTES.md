# fam_newbuild.js — tall housing on the construction grid (done 2026-11-25)

File: `src/kit/fam_newbuild.js` (rewritten; the old section parts are kept in `design/wip/newbuild/old/`).
Test: `node tools/tests/newbuild_test.mjs` (passes: 17 footprint cases x 2–3 seeds x shop/no shop).
Research: `design/research/newbuild/NOTES.md` + 26 images (Soviet towers, Sergeli 18-storey point blocks, Tashkent City,
modern complexes; interiors are mostly estimated — no real lobby/flat photos could be fetched).
Renders (looked at): `design/progress/newbuild/` — street_day / street_night (pavement), skyline_500m_lod1 / _lod2,
lobby_nb (lobby, eye level), flat_tower / flat_hr (flats with furniture, eye level), tower_round_closeup, tower_round_fin_aerial,
newbuild_skins_aerial, highrise_day / highrise_night.

## Generators and use rules
| Generator | use | What |
|---|---|---|
| `tower` | struct BLOCK, kinds APT HOUSE GROCERY FOOD RETAIL HARDWARE MALL, levels 11–18, depth 13.5–60 m, area 250–2600 m², weight 2 | Soviet 1975–90 towers: `round` look (white, quarter-round corner balconies with every third parapet terracotta, terracotta spandrels, lattice stack, solid brick balconies at back corners) and `fin` look (cream/sand, fins every 6 m, precast ochre bands, glazed loggias); raised ground floor (base 0.9 m) with steel double door, deep canopy, steps and ramp; shop ground floor 4.5 m with `shop`; 1.5 m technical attic band; machine room + antennas |
| `newbuild` | same kinds, levels 9–30, depth ≥ 12 m, weight 1.2 | 2005–2026 blocks, skins `stripe` (white/cream + grey/terracotta/teal/ochre stripes), `brick`, `stone` (stone base 2 floors, glass rails, crown frame), `vent` (porcelain panels, floor-to-ceiling windows, 55 % glazed balconies); 4.5 m commercial ground floor (80 %, always with `shop`), fascia band with signs per unit; 1–3 lifts by height |
| `highrise` | kinds + HOTEL, levels 20–60, depth ≥ 15 m, weight 1 | Tashkent City type: curtain-wall cells between stone piers every 6 m, glass-rail balconies, glass lobby + cantilever canopy, stone crown 4.5 m with a lit line |
| `nbshow` | struct NONE | every piece once, for review |

Every footprint shape works (rect, L, U, T, H, O, stepped) as long as a 3 x 5 (4–5 x 7) core fits; thinner wings decline.

## Floor plans (all generators)
- Cores: 2 stair columns + 1–3 lift shafts (1-cell shafts, `nb_lift` doors on the lift lobby side), switchback flights by
  `stairCells(h)` (5 cells on the 4.5 m ground floor, so cores are 7 rows), placed by farthest-point choice (1 per ~230 cells).
- Corridor ring one cell round each core; flats seeded on the ring and grown by BFS (~34 cells ≈ 75 m²), each with an entrance
  door, a 2-cell bathroom by the entrance, rooms cut recursively with a door in every cut. A repair pass turns walls into doors
  until every cell is reachable. Ground floor: lobby path (2 cells wide) from the entrance on the yard side, mailboxes, stone
  floor, plant, concierge desk (new-builds); shop units 4 edges wide grown 5–6 cells deep, each with its own glass door.
- Roof level (1.5 m attic band / 1.2 m parapet) is an open-air level: the stair arrives in a hut (`nb_hut`, door onto the roof),
  felt roof, lift overrun; flagged `L.open` (no lamps, no furniture).
- `bp.roomType` retypes rooms for furnish.js: lobby → `lobby`, shop units → `shop`, stair/lift core → bare.

## Budgets (triangles)
- 25-storey 25.5 x 21 m new-build: lod 0 exterior 90 k, interior 149 k, lod 1 13.9 k, lod 2 836.
- 16-storey point tower 25.5 x 21 m: exterior 44 k, interior 104 k, lod 1 13 k, lod 2 548. 40-storey high-rise: ext 185 k, lod 1 23 k, lod 2 1.7 k.
- Five 30-storey towers at 500 m (lod 2): 5.7 k total. Pieces: lod 1 ≤ 20 % of lod 0 (≤ 35 % for pieces under 50 tris).

## Map buildings served (world/tiles, BLOCK)
11–18 storeys: tower 475, newbuild 291 (generic 15, public 17, 5 errors in fam_public MED). 19–30: newbuild 23, highrise 13.
31+: highrise 2. 9–10 storeys (one fifth sampled): apt9 313, newbuild 300 — newbuild mostly takes the deep 9–10 storey
footprints apt9 declines (they went to `generic` before); lower the weight or depth range if fewer modern blocks are wanted.

## Shared edits (small, additive)
- `src/kit/grid.js`: LEAF entries `nb_door`, `tower_door`, `nb_shop_door`, `hr_door` (swinging leaves); `L.open` level flag →
  rooms never lit and no ceiling lamps (two conditions).
- `src/kit/furnish.js`: `if (L.open || L.bare) return out;`, `bp.roomType(k, room, type)` hook, room programme `lobby`.

## Known problems / next
- Interior walls are plain plaster everywhere (shared look); lobby has no wall finish beyond the stone floor.
- Facade windows are chosen per edge, not from the room behind (a partition can meet a window; balcony doors are 'window' for
  walking because balcony slabs have no collision).
- kit_build: no errors from these pieces; other families' pieces (`pub_clinic_win`, `school_door`) error in my styles because
  they read style fields only their own styles define (same for apt9 styles) — fix belongs in those pieces.
- High-rise curtain wall reads busy at mid distance (interior floors show through clear glass); the crown is modest.
- Interior budget ~27 tris per cell and storey (doors, frames, switches) — the world shows interiors only within 45 m.
