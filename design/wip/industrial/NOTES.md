# Industrial family — notes (2026-11-25)

File: `src/kit/fam_industrial.js` (pieces and styles from before, generators new). Test: `node tools/tests/industrial_test.mjs`
(`--quick` for a short run). Renders: `design/progress/industrial/`. Research: `design/research/industrial/NOTES.md` + 16 images.

## What was built
- **Generator toolkit** (end of the file): straight runs of outside edges (`runsOf`, split by region), `lay()` (pieces along a run with
  wanted positions + filler), `placeCore` / `coreSpot` (switchback stair core along z or x, `stairCells`), `stackCores` (split
  footprints: pieces that hold a core rise to all storeys, the rest stay one storey with their own roof), `enclose` (partition around
  a set of cells with a door), `hallRoof` (flat / low gable with trusses / saw-tooth / barrel, one per rectangle of the mask; ragged
  outlines get one flat roof), `parapetRuns`, overhead crane, flue stacks, `ensureFront` (street-side entrance) and `fixReach` (every
  room of every level reachable from outside: adds doors where a room is cut off).
- **Halls with an office annex**: 3.0 m levels; hall walls on level 0 stand H high (`opt.h`), upper levels exist only over the annex,
  whose walls facing the hall get office windows (style `ind_white`); hall roof in `bp.draw`, lod 2 band drawn above 3 m.
  Without an annex: one level H high, sometimes an office cabin (3.0 m partitions + ceiling slab) in a corner.
- **Piece changes**: removed the `ind_span` filler pieces (grid supports `meta.cells`); `ind_door`, `ind_gdoor`, `ind_gate_swing`,
  `ind_tpdoor` skip their baked leaf when the assembler adds a swinging leaf; closed roller doors (`ind_roll2/3/4`) and the sliding
  gate are now solid (they were walk-through gaps); new `ind_rollup2/3/4` = rolled-up roller door (open bay).
- **Styles added**: `ind_two_green`, `ind_two_dkgreen`, `ind_two_blue` (the Sergeli two-tone painted hall: corrugated lower wall to
  4.5 m, cream upper panels, high ribbon windows; `body()` draws `style.lower`). `ind_canopy` / `ind_site` got a zero-height concrete
  plinth (null plinth broke other families' pieces in the export).
- **Interiors** (via `bp.roomHint`): machine shop (lathes, benches, lockers), store (racks, pallets), workshop, car shop (benches,
  tyres, racks, lockers), car wash bays, garage boxes (bench, cabinet, tyres, pallet), boiler room (boilers, pumps), transformer /
  pump rooms, offices, locker rooms, toilets. Containers: workbench -> toolcab, rack -> metalshelf, pallet -> crate, cabinet ->
  filing, desk -> desk, lathe -> toolcab, locker -> locker (mapping added by the coordinator in gamedata.js).

## Generators and use rules
| Generator | use | What |
|---|---|---|
| `ind_hall` | INDUSTRIAL, levels 1-2, area >= 120 m², w 5 | production hall / workshop: two-tone painted, precast panel, brick (piers, tall steel windows), sandwich, sheet; 4.5-9 m; gable 8-12°, flat, rare saw-tooth / arch; gates, roller doors, gas pipe at 3.8 m, sign; annex 2-4 storeys (50 % from 450 m²) or office cabin; crane in halls >= 7.5 m |
| `ind_wh` | INDUSTRIAL, levels 1-2, area >= 250, w 3 | warehouse / logistics box: sandwich or two-tone; raised dock floor (1.2 m) with dock doors, shelters, canopies (50 % of large ones); racks |
| `ind_boiler` | INDUSTRIAL, levels 1-2, 90-1400 m², w 0.5 | boiler house: brick / plaster, 6-7.5 m, swing gate, 1-3 banded steel flues 9-18 m with guy wires; boilers and pumps |
| `ind_ws` | INDUSTRIAL, levels 1-2, 30-700 m², w 2.5 | small brick / plaster workshop, roller bays, office corner |
| `ind_autoservice` | INDUSTRIAL / PUBLIC / SMALL / HOUSE, kind HARDWARE, levels 1-2, 30-2500, w 6 | car repair: roller bays (60 % open), office with glass door, AVTOSERVIS / SHINA / AVTO QISMLAR sign |
| `ind_carwash` | same structs, HARDWARE, 40-1500, w 3 | open wash bays with partitions, office, MOYKA sign |
| `ind_garage` | SMALL / INDUSTRIAL, kinds SHED / INDUSTRIAL, w 4 (INDUSTRIAL only for long thin footprints) | lock-up garage rows: 3.0 m boxes with steel double doors (random leaf colour), back-to-back in deep rows, every cell in a box |
| `ind_shed` | SMALL / INDUSTRIAL, kinds SHED / INDUSTRIAL / TRANSPORT / CONSTRUCTION, area <= 300, w 3 | shed / outbuilding: brick, block or sheet, mono-pitch or flat roof |
| `ind_shedhall` | SMALL / SHED, area >= 300, w 2 | big sheds and covered storage (warehouse generator) |
| `ind_tp` | SMALL / INDUSTRIAL, 2-120 m², w 1 | transformer kiosk (steel cabinet when <= 12 m²), brick TP with louvres and line insulators, pump house |
| `ind_admin` | INDUSTRIAL, levels 3-12, w 4 | factory admin block / multi-storey works (machine shop on the ground floor above 1200 m²) |
| `ind_admin2` | INDUSTRIAL, levels 2, 150-2500 m², depth 9-24 m, w 1.2 | 2-3 storey admin block |
| `ind_office` | INDUSTRIAL with a non-industrial kind (OFFICE, MED, SCHOOL ...), w 4 | office building in an industrial zone |
| `ind_site` | CONSTRUCTION, w 2 | building site: slabs, stair core, brick infill rising floor by floor, open top storeys, frame columns, tower crane on large sites |

## Map coverage (all tiles, `pickGenerator`, before the last weight tweaks)
- INDUSTRIAL/INDUSTRIAL 7,397: ind_hall 3,478, ind_wh 1,697, ind_ws 854, ind_shed 459, ind_garage 333, ind_admin2 253, ind_boiler 243,
  ind_admin 67, ind_tp 12, generic 1 (the generic's own tiny weight).
- SMALL/SHED 1,149: ind_garage 597, ind_shed 409, ind_tp 120 (the 23 that fell to generic now go to ind_shedhall / wider levels).
- CONSTRUCTION 229: ind_site 229. INDUSTRIAL with other kinds (~550): ind_office / ind_hall / ind_wh, plus retail and religious
  families where they claim them. HARDWARE: autoservice / carwash share PUBLIC/HARDWARE with the retail family's `mkt_units`.
- Slowest blueprint ~1.3 s (a 22,000 m² footprint); 9,663 buildings in 12 s.

## Budgets (full test, 1,540 blueprints incl. 500 real map footprints)
lod0 averages: hall 13.8 k, warehouse 17.7 k, boiler 5.8 k, workshop 3.0 k, car service 3.6 k, garage row 3.6 k, shed 1.1 k,
TP 1.1 k, admin 35 k (max 91 k for a 6-storey 60 x 48 m block, exterior under 80 k), site 13.8 k. lod1 about 12 %, lod2 < 300.

## Known problems / not done
- Yards (precast fences, gates, gatehouses) are not built: the blueprint covers only the building footprint. Needs the plot /
  `landuse=industrial` polygons in the map pipeline (see research notes §5 for fence specs) — coordinator's call.
- Canopies (struct CANOPY, 336) are left to the generic generator.
- In halls with an annex the hall's ceiling lamp hangs at 2.5 m (room lamps follow the level height, 3.0 m).
- Hall wall collision above 3.0 m in annex halls is not recorded (physics uses the level height); unreachable anyway.
- Windows look opaque from inside (renderer), so big halls are dark at eye level.
- Research coverage is partial (pano slots were busy): chimneys, garage rows from inside and interiors are estimates.
- `tools/tests/interior_test.mjs` currently fails on an APT/BLOCK gondola in a corridor — not from this work (my furnish change only
  applies to blueprints that set `bp.roomHint`).

## Shared edits made (all small, additive)
- `src/kit/grid.js`: LEAF entries `ind_door`, `ind_gdoor`, `ind_gate_swing`, `ind_tpdoor`; leaf colour may be set by the generator
  with `opt.leafCol`.
- `src/kit/furnish.js`: PROG `machine`, `garage`, `carshop`, `wash`, `locker`, `boiler`, `tp`, `pumps`; in `roomTypes` a `bp.roomHint`
  override (per cell, level counted from the ground floor; small hinted offices become toilets; stairwells stay clear).
- `src/kit/furniture.js`: `lathe`, `locker`, `tyres`, `boiler`, `pump`, `transformer`.
- `src/kit/viewer.js`: `&leaves=1` draws the swinging door leaves in generator views.
- `src/gamedata.js` (done by the coordinator on request): `lathe` -> toolcab, `locker` -> locker.

## Shared changes requested / suggested
- Yard walls and gates for industrial plots (needs map data).
- Room lamps at the room's real ceiling height (halls with `opt.h` walls).
