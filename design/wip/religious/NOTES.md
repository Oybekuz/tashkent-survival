# Religious buildings on the construction grid: status (2026-11-25)

`src/kit/fam_religious.js` is now the grid version. It merges `grid_part.js` and `keep.js`, so the old prefab families are gone
(the copy is `fam_religious_prefab.js`). The madrasa content is removed. The palace of culture, sports hall and museum generators
from `grid_part.js` were not merged, because they are CULTURE, not this task. They stay in `grid_part.js` if wanted.
Research: `design/research/religious/NOTES.md`. Test: `node tools/tests/religious_test.mjs`. Renders: `design/progress/religious/`.

## Generators and `use` rules (all: kinds RELIGIOUS, any struct, any levels)
| Generator | area | weight | What |
|---|---|---|---|
| `relig_mahalla` | 0–1,500 m² | 40 | neighbourhood mosque. Tiers: < 250 small hall (no veranda in 35 %); < 700 adds a veranda and one minaret; larger adds a women's gallery and sometimes a portal. Declines church seeds and landmarks. |
| `relig_friday` | ≥ 900 m² | 20 | Friday mosque: white marble / brick / white, portal (pishtaq), 2 minarets, marble arcade or white portico, gallery on 2 storeys (4.5 + 4.5 m), columns, corner domes when ≥ 2,600 m². Landmarks minor (marble), hazrati_imam and kukeldash (brick) |
| `relig_church` | any | 5 | Orthodox: nave, belfry, drum and onion (gold, blue or green), iconostasis with royal doors; tiny footprints become a chapel |
| `relig_kirche` | any | 5 | red-brick lancet church with a spire, pews (Catholic cathedral, Lutheran) |
| `relig_prayer` | any | 5 | plain prayer house (Protestant: white cross on the front; synagogue: plain), 2 storeys from 450 m² |

Faith comes from the `FAITH` seed table: 16 non-mosque seeds matched to OSM religion tags. A spec without a `landmark` key
(the viewer) accepts every faith; tests pass `faith`. Every footprint shape works: the hall is the largest rectangle of the
outline, the rest becomes rooms, and `connect()` opens walls until every floor cell is reachable.

Pieces: player pieces `relig_arch_win`, `relig_niche`, `relig_arch_door`, `relig_tile_panel`, `relig_gate` (2-cell yard gate),
`relig_wicket`, and attachments `relig_eave`, `relig_ayvon`, `relig_portico`, `relig_arcade`, `relig_rib`, `relig_sign`.
Custom pieces (`player: false`): `relig_mihrab` (2 cells), `relig_blank` (collision round minaret bases and portal pylons),
`relig_icons`. Custom parts (kit export): `relig_dome_s/m/l`, `relig_minaret_s/l`, `relig_pishtaq_s/l`, `relig_belfry`, `relig_onion`.
Styles: `relig_brick`, `relig_cream`, `relig_sand`, `relig_white`, `relig_marble`, `relig_church_cream/blue/white`, `relig_kirche`,
`relig_prayer`. Prayer halls have carpet floors (`relig_carpet`).

Interior: carpet with row lines, mihrab, minbar, ceiling rosette and ring chandelier, columns in big Friday halls, and a women's
gallery reached by a 5-cell flight along the hall's left wall. Rooms are typed through `bp.roomTypes`: ablution (row of basins),
toilet, office, store. The prayer hall itself gets no generic furniture.

## Map coverage (pickGenerator over all 132 RELIGIOUS records)
relig_mahalla 58, relig_friday 49, relig_church 8, relig_prayer 5, relig_kirche 2. The other 10 are taken by generators that accept
every kind: aptpanel_walkup 4, ind_office 3, ind_hall 2, ind_wh 1. Exterior lod 0: median 23.6k, max 47k triangles.

## Known problems
- 10 RELIGIOUS records go to apartment or industrial generators, at random by weight (see the requested change below).
- Columns, the minbar, the chandelier and the court canopy posts are drawn geometry with no collision. Minarets and portal pylons
  do have collision (`relig_blank`).
- The mihrab is on the back wall of the hall, not oriented to the real qibla.
- Domes are seen from inside as a flat ceiling with a rosette (no open dome interior).
- Landmarks (Hazrati Imam square, Minor) are generic Friday mosques. They need their own set pieces.
- Footprints with many random holes produce many outer walls. The budget is tested only on small plans of that kind.

## Shared edits made
- `src/kit/furnish.js`: a hook at the start of the room typing, `if (bp.roomTypes) { ... return t }` with
  (k, rm, info, level), and `PROG.ablution`.

## Shared changes requested (sent to main)
- Generators without `use.kinds` take RELIGIOUS buildings (apt9_*, aptpanel_*, ind_hall/wh/admin/boiler/ws). Either pickGenerator
  tries generators that name the kind first, or the owners exclude RELIGIOUS.
- grid.js: `meta.leaf: true` (boolean) on fam_house doors and gates crashes the assembler at `DOOR_COLOURS[lf.look]`. The family
  uses its own gate pieces for now.
- kit_build: the errors in `relig_*` styles all come from other families' pieces that fail in every style (`retail_steps`,
  `school_door`, `pub_clinic_win`). No relig piece fails.
