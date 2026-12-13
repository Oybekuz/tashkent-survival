# Large retail ("market" task): work notes

File: `src/kit/fam_market.js` (prefix `mkt_`), registered in `src/kit/all.js` and `src/kit/load.js`.
Test: `node tools/tests/market_test.mjs` (150 buildings: 18 generator cases x footprints x storeys x 3 seeds, with and without
`spec.sub`; `--quick` = seed 1 only). Research: `design/research/market/NOTES.md`. Renders: `design/progress/market/`.

## What is built
- **Pieces (player pieces):** `mkt_glass` (tall shopfront glazing with posters), `mkt_glass_door` (automatic sliding doors, parked
  open), `mkt_panel` (composite / sandwich cladding), `mkt_loading` (2-cell roller-shutter loading door with bumpers and hood
  lamp), `mkt_curtain` (curtain wall with spandrel), `mkt_unit_glass` / `mkt_unit_door` (interior mall shopfronts),
  `mkt_shutter` (lock-up unit front), `mkt_louvre`, `mkt_gate` (2-cell bazaar gate). Attachments: `mkt_fascia` (fascia band, sign,
  lit at night), `mkt_canopy`, `mkt_fin`, `mkt_billboard`.
- **Custom (player: false, also def() parts for export):** `mkt_escalator` (balustrades over walkable stair flights),
  `mkt_skylight` (atrium glass pyramid), `mkt_fuel_canopy`, `mkt_totem`, `mkt_truss`.
- **Styles:** `mkt_super_white/cream`, `mkt_box_grey`, `mkt_mall_white/beige/dark`, `mkt_bazaar_ochre/white/brick`,
  `mkt_units_block/sheet`, `mkt_fuel_white`. Materials: `mkt_acp`, `mkt_sign_lit` (signs glow at night), `mkt_ceil`, `mkt_deck`,
  `mkt_skylight`.
- **Furniture (instanced, looted)** with loot tables via `FURN_LOOT`: checkout (register), chiller wall (fridge / drinks),
  chest freezer (freezer), produce stand (crate = produce at groceries), bread rack, drinks gondola, tall goods rack
  (food / tools / misc by kind), trolleys, bazaar counter (crate), butcher counter (freezer), stall cabin (misc), tent stall,
  clothes rail (clothes), display counter, pharmacy shelf (med), food-court table and kiosk counter (counter), cinema seats and
  screen, bench, pump, CNG cylinder rack, blast wall, vending machine (vending), bricks / cement (crate), pipe rack / tyre rack /
  parts shelving (metalshelf), parking column.
- **Interiors:** every level has a zone per cell (`L.mz`); `bp.roomType` gives a room the programme of its main zone (corridors
  keep the furnisher's 'corridor'); `bp.fixedFurn` hands planned rows (checkout lanes, gondola aisles, chillers, rack aisles,
  bazaar counter rows, food-court tables, cinema rows, pumps, parking columns) to the furnisher, which still walk-tests each.
  `connectLevel` turns walls into doors until every floor cell can be reached (checked again by the test).

## Generators and `use`
| Generator | use (struct / kinds / levels / area m2 / weight) | What |
|---|---|---|
| `mkt_supermarket` | PUBLIC INDUSTRIAL BLOCK(depth >= 20 m) / GROCERY (RETAIL, MALL only with sub 'supermarket') / 1-3 / 450-5,000 / 30 | glazed front + red-style fascia, sales hall, stockroom, staff + WC, loading door; upper floors shops / offices round a stair core |
| `mkt_hypermarket` | PUBLIC INDUSTRIAL BLOCK(>= 30 m) / GROCERY RETAIL MALL HARDWARE / 1-2 / 4,000-40,000 / 30 | 6 m hall, racks, checkout bank, 2-5 docks; untagged GROCERY declines 45 % (bazaars) |
| `mkt_mall` | any / MALL / 1-10 / 1,200-90,000 / 60 | atrium + skylight, galleries with rails, escalators, units, food court, cinema (4+ storeys), parking basement (> 5,000 m2, 65 %), fire stair cores; falls back to 3.0 m storeys, then 1 storey, when no 4.5 m core fits |
| `mkt_mall_small` | any / MALL / 1-10 / 100-1,200 / 60 | department store (store layout, clothes rails) |
| `mkt_tradecentre` | PUBLIC BLOCK INDUSTRIAL / GROCERY RETAIL / 3-8 / 3,000-60,000, depth >= 28 m / 20 | mall layout |
| `mkt_bazaar` | PUBLIC INDUSTRIAL BLOCK(>= 24 m) / GROCERY RETAIL / 1-3 / 1,200-200,000 (untagged: GROCERY >= 2,500) / 30 | gate building (shutter shops, gate, offices above, stairs) + covered hall (hip roof, clerestory, trusses) / open sheds / modern hall; counter rows, stall cabins |
| `mkt_bazaar_tagged` | sub 'market' only / 80 | bazaar (>= 900 m2) or unit market |
| `mkt_shed` | CANOPY / 250-50,000 / 5 | open steel shed; counters only with sub 'market' |
| `mkt_units`, `mkt_units_big` | PUBLIC INDUSTRIAL SMALL / HARDWARE / 1-2 / 250-1,500 w 3 and 1,500-20,000 w 20 | lock-up rows (building materials / car parts), covered alley when deep |
| `mkt_units_tagged` | sub 'buildmat' / 'carparts' / 80 | same |
| `mkt_fuel` | PUBLIC HOUSE SMALL INDUSTRIAL BLOCK / FUEL / 1-2 / 15-4,000 / 40 | shop at the back + forecourt with canopy, pumps, totem; methane: blast walls, cylinder yard |
| `mkt_fuel_canopy` | CANOPY with sub 'fuel' / 'cng' / 80 | canopy + pumps only |
`spec.sub` (agreed with main, not in the tiles yet): 'supermarket', 'mall', 'market', 'buildmat', 'carparts', 'fuel', 'cng', 'cinema'.

## Map buildings served now (current tiles, no `sub`)
supermarket 205, hypermarket 33, mall 38, mall_small 11, tradecentre 39, bazaar 15, units 18 + 21, fuel 36, shed 155 (canopies)
= 571 buildings. Still elsewhere: FUEL 3-4 storey footprints (POI inside an office / block), GROCERY / RETAIL inside apartment
blocks (apartment families), small HARDWARE (car services of the industrial family), small GROCERY (retail family).

## Known problems
- Untagged canopies cannot be told apart: fuel canopies stay plain until `spec.sub` arrives; the forecourt of a station mapped
  as one footprint is drawn by `mkt_fuel`, but a station whose canopy and shop are separate OSM buildings shows only the shop.
- Car parks are outside the footprint and are not drawn (needs the map's parking areas).
- The mall escalators are stone stair flights with escalator balustrades (walkable); steps do not look metallic.
- Supermarket / hypermarket footprints mapped as part of a bigger trade centre (ground-floor chain) are served by the mall
  generator only when tagged MALL.
- Furnishing a 100 x 60-cell, 5-storey mall takes ~6 s in Node (the furnisher's fine doorway check over huge rooms);
  a spatial grid for furniture boxes in `doorsConnected` would fix it (shared file, not changed).
- `tools/tests/interior_test.mjs` with its default tiles fails on an apartment building (`2,-5 b7 APT/BLOCK gondola in a corridor`),
  not one of these generators; on tiles with markets (`-9,-3 -5,21 23,-19 -42,11`) it passes.
- `kit_build` errors are in other families' pieces (`pub_clinic_win`, `retail_steps`, `school_door` in foreign styles); every
  `mkt_` piece builds in every style.

## Shared edits made
- `src/kit/furnish.js`: `export function defProgram(name, list)` (families add room programmes); before the programme loop,
  `bp.fixedFurn(k, room, type)` items are placed (each walk-tested).
- `src/kit/furniture.js`: `export const FURN_LOOT = {}` (loot type per furniture name, or a function of the building kind).
- `src/gamedata.js`: `containerType` falls back to `FURN_LOOT`.
- `src/kit/viewer.js`: `&furn=1` draws the furniture of generator views (with the existing `&eye=` for interior shots).
- `src/kit/all.js`, `src/kit/load.js`: `fam_market.js` added.

## Shared changes requested
- To main (accepted): `spec.sub` from OSM tags (list above), passed by tilebuild from `meta.subs`; also for fuel canopies.
