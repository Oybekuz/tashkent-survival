# apt9: plan for converting the 9-storey panel slabs to the construction grid

Status: `src/kit/fam_apt9.js` still holds the old section-module version (`def` / `defFamily`, 40 parts, 4 families). The file
loads, but none of its builders have been rendered. Nothing below is implemented yet. This plan is meant to be complete
enough for someone else to carry out.

Sources: `design/research/typologies/NOTES.md` §1.2 and §1.5, the `apt9_*.jpg` photos beside it, `design/ref/19_*.jpg` and `15_*.jpg`.
API: the "Construction grid" section of `src/kit/README.md`, `src/kit/grid.js` and `src/kit/grid_base.js`.

## 0. Frame conversion (applies to every reused helper)
The old helpers draw in facade space: the wall plane is z = 0 and faces +z, u runs along x, and y is storey-local.
A grid wall piece uses the edge frame: x runs 0..1.5, y runs 0..c.h, and the outside face is at z = +WT/2 = +0.125.
To reuse a helper, wrap it in `g.push(M.translate(0, 0, WT / 2)); helper(...u in 0..1.5...); g.pop();`.
Glass that sat at z = -0.17 in the old code now sits at reveal 0.17 below the outside face.

Use `c.R` for per-edge randomness (frame colours, panes, curtains). Use `RNG(c.opt.seed)` for anything that must agree
across the cells of one flat (the tenant's glazing type, open or glazed, the frame colour). The generator passes
`opt.seed = flat id`.

## 1. Pieces (all prefixed `apt9_`, `player: true` unless stated otherwise)
Wall pieces (`type: 'wall'`, `lods: 2`). Each has a lod 0 triangle target and must keep lod 1 under 20 % of it.

| Piece | What it is | open / door | lod 0 target |
|---|---|---|---|
| `apt9_panel` | blank panel wall with joint strips; `opt.joint` = `'l' / 'r' / 'lr'` for vertical joints, plus a horizontal joint at y = 0 | – | 10–20 |
| `apt9_loggia` | recessed loggia cell, 1.5 m wide, reaching 1.35 m behind the outside face. Parts: a solid parapet panel 1.0 m high at the face (`style.par` material, `style.parTint`); side reveals drawn only where `opt.end` says (`'l' / 'r'`); the soffit of the slab above; a loggia floor. Behind it: tenant glazing (`glazing()`) or, when open, the back wall with a balcony door and window, washing line and laundry, a cupboard, and sometimes a rug over the parapet. `opt = { seed, kind: 'glazed' / 'open' / 'random', arch, grille, pier: 'l' / 'r' }`; `pier` draws the 0.14 m post where two flats meet | window | 90–140 |
| `apt9_loggia_glazed`, `apt9_loggia_open` | the same builder with `kind` fixed, so the player can choose | window | |
| `apt9_win` | room window 1.4 × 1.5, sill 0.9, concrete sill; welded grille (`bars()`) on level 0 | window | 60–80 |
| `apt9_kitchen` | kitchen window 1.2 × 1.5; `opt.gas` adds a yellow gas riser at x = 0.15 with a branch into the kitchen | window | 70–90 |
| `apt9_arch_win` | window with a pointed head (`arch()`), used on the first residential floor of the ornament skin | window | 80 |
| `apt9_stair_win` | stair-landing window 1.3 × 1.3 at sill 0.15, a 3 × 2 grid of panes (`win(..., { nx: 3, ny: 2 })`), cream frame, lit 12 % of the time | window | 60 |
| `apt9_entry` | yard entrance: steel door leaf recessed 0.2 m with a closer bar, a glazed vision panel, an intercom panel (steel box with a dark screen), a blue house-number plate and a lamp over the door. Steps and canopy are in `apt9_porch` | door `[0.1, 1.4]` | 70 |
| `apt9_orn` | one half (1.5 m) of the 3 m terracotta relief stack. `opt = { half: 0 / 1, motif: 0 / 1 / 2, win }`. Motifs: 0 = zig-zag bands plus side diamonds, 1 = eight-point stars, 2 = stepped diamond frame. The right half is the left half mirrored (`g.push(M.mul(M.translate(1.5, 0, 0), M.scale(-1, 1, 1)))`; `geo.js` flips the winding when det < 0). Shapes that cross the joint are drawn as their left half, a convex polygon with `relief(..., skip=[joint edge])`. When `opt.win` is set, a narrow pointed window 0.6 m wide sits at the inner side | window if win | 100–150 |
| `apt9_rib` | fluted panel (`ribbed()`), the solid strips beside the lattice fields | – | 30 |
| `apt9_recess` | white skin: a recessed 0.12 m stack painted in the style's loggia colour (gables and stair bays) | – | 20 |
| `apt9_gable_win` | small gable window 1.2 × 1.5 with a sill | window | 60 |
| `apt9_shop` | shop-front cell on the 4.5 m ground floor: glazing from 0.3 to 3.0 m, a mullion per cell, a plinth strip, and a sometimes curtained pane (a poster) | window | 40 |
| `apt9_shop_door` | shop door cell: a glazed door leaf set 0.12 m behind the front, a fanlight and a pull bar | door `[0.25, 1.25]` | 60 |
| `apt9_shutter` | closed shop cell with a rolled-down steel shutter (15 % of shop cells) | – | 15 |
| `apt9_attic` | wall of the technical slot storey (c.h = 1.5): a vent slot 1.6 × 0.36 at y = 0.5 with a dark louvre at reveal 0.3, and a concrete band at the bottom | – | 30 |
| `apt9_lift` | interior lift-shaft wall with lift doors (steel, 0.9 m), `player: false` | door `[0.3, 1.2]` | 30 |

Attachments (`type: 'att'`, drawn at z ≥ +WT/2):

| Piece | What it is | lod 0 target |
|---|---|---|
| `apt9_lattice` | **The signature piece.** One 1.5 m sun-screen unit per cell, standing 0.45–0.65 m in front of the face. Each storey has two rows: an X of two bars, 0.32 m thick and 0.2 m deep, spanning y −0.5..1.0 so that it crosses the floor line, then a sill beam at 1.0, then an elongated-hexagon panel 1.0 m wide centred on the cell's x = 0 edge. The hexagon is drawn only when `opt.odd` is false, so hexagons sit every 3 m and leave a 2 m opening per loggia. `opt.endL / endR` draws half hexagons at run ends. `opt.top` closes y 2.5..h with a band. `opt.bottom` (lowest lattice level) drops the X row below y = 0. Two 0.12 m ties per cell run back to the slab. Material `apt9_lattice` is two-sided so it casts shadows; tint `style.latTint`. **lod 1:** one face quad plus one dark diamond, 4 triangles | 35–45 |
| `apt9_plinth` | the raised base face, drawn on every level-0 perimeter edge from y = −bp.base to 0 at z +0.125..+0.175, with a basement vent (dark recess 0.7 × 0.4) when `opt.vent`. Needed because of shared issue 2 below | 6–14 |
| `apt9_porch` | yard entrance porch for the `apt9_entry` edge. Steps from ground up to the raised floor: n = round(base / 0.16), in a 2.6 m wide flight that runs outward. A 1.5 m deep landing, a 3.4 × 1.9 m concrete canopy on two pipe posts at landing + 2.7, a side kerb wall, a notice board, a bench beside it (`bench()`) and a bin post. `opt.base` = bp.base | 120–160 |
| `apt9_ac` | air-conditioner unit on a bracket (`ac()`), `opt = { x, y }` | 20 |
| `apt9_gas` | yard gas pipe run at y = 2.55 on level 0; `opt.riser` adds a vertical riser to the top | 10–20 |
| `apt9_fascia` | shop fascia from y = 2.95 to 3.9 (plastic, `opt.tint`), a sign quad (`signUV(opt.sign)`, width `opt.a..opt.b`), a 1.0 m concrete canopy slab at 3.9, and an awning when `opt.awn`. Put one on the middle cell of each shop unit and stretch the sign across the unit | 30 |
| `apt9_steps` | 2–3 concrete steps in front of a shop door (base 0.45) | 12 |
| `apt9_dish` | satellite dish on an arm | 25 |

## 2. Styles: four sets (custom fields `par`, `parTint`, `logg`, `latTint`, `relief`, `reliefTint` are read by the pieces)
Common to all four: `int: 'plaster_white'`, `floor: 'wood'`, `trim: 'concrete'`, `reveal: 0.17`, `window: { w: 1.4, h: 1.5, sill: 0.9 }`,
`glassLit: 0.08`, `plinth: 'plaster_worn'`, `plinthTint: [0.5, 0.47, 0.43]`, `plinthH: 0` (the base face is `apt9_plinth`),
`frames: FRAME_COLS + TIMBER`, `grilles: 0.9`.
Keep the `defMaterial` block already in the file: `apt9_wall`, `apt9_tile`, `apt9_parapet`, `apt9_loggia`, `apt9_lattice`, `apt9_relief`.
In the table, `C(h)` means `hex(h) × 1.6` (the helper already in the file).

| Set (share) | Styles | ext / extTint | parapet (`par`, `parTint`) | other |
|---|---|---|---|---|
| **Banded** (40 %) | `apt9_band_ochre`, `_gold`, `_terra`, `_cream` | `apt9_tile` `[1, 1, 1]` (grey small tile `#b4b7ba`) | `apt9_parapet`: `C(0xd6b25e)` / `C(0xc9a25a)` / `C(0xb8553f)` / `C(0xe0c878)` | `logg C(0xe2dccb)` |
| **Lattice** (20 %) | `apt9_lat_white`, `_grey`, `_warm` | `apt9_wall` `C(0xe4e1da)` | `C(0xb9b6b0)` (dirt-streaked grey) | `latTint` `[1, 1, 1]` / `[0.94, 0.93, 0.91]` / `[1.03, 1.0, 0.94]`; `logg C(0xd9d4c8)` |
| **Ornament** (20 %) | `apt9_orn_ochre`, `_cream`, `_sand` | `apt9_wall` `C(0xc9a25a)` / `C(0xdcc79a)` / `C(0xd2b070)` | same as ext | `relief: 'apt9_relief'` (red `#a8503c`), base tint `[0.92, 0.86, 0.84]`, raised parts `[1.2, 1.12, 1.06]`; `logg C(0xe6dcc0)` |
| **White** (20 %) | `apt9_white_blue`, `_green`, `_terra`, `_sky`, `_ochre` | `apt9_wall` `C(0xe6e4de)` | `C(0xe9e7e1)` | `logg` `C(0x6f9fc0)` / `C(0x7fae8c)` / `C(0xb8553f)` / `C(0x5f8fb8)` / `C(0xd6b25e)` |

## 3. Generators
There are four generators: `apt9_band` (weight 4), `apt9_lattice` (2), `apt9_orn` (2) and `apt9_white` (2). All four take
`use: { struct: ['BLOCK'], levels: [6, 10], depth: [10, 17], weight }` and share one function `gen9(skin, spec)`. It picks one
style from the skin's set with `RNG(spec.seed)`.

**Decline (return null)** when, after wing decomposition, any wing is narrower than 7 cells or deeper than 11 cells, or when
the longest wing is shorter than 12 cells.

**Levels.** `L = clamp(spec.levels, 6, 10)`. The blueprint has `L + 1` levels: levels 0..L−1 are storeys and level L is the
technical slot storey (`h = 1.5`, floor = mask, `apt9_attic` walls, no partitions). Level 0 is either:
- raised flats: `h = 3.0` and `bp.base = 1.2`; or
- when `spec.shop`, a shop floor: `h = 4.5` and `bp.base = 0.45`.

`bp.roofMask = mask`, `bp.roof = { type: 'flat', parapet: true }`, `bp.seed = spec.seed`.

**Wings.** Run `rects()` on the mask and on its transpose, and keep whichever decomposition has fewer rectangles. Within a
tie, prefer the larger minimum side. Each rectangle is a wing:
- Its axis is its long side.
- Its yard side faces the empty part of the bounding box. For x-oriented wings with no concavity the yard side is −z,
  because +z is the street.
- Its street side is the other long side.
- Corner squares belong to the longer wing. Their outward edges get the gable pattern.

**Sections** run along each wing's axis: `n = max(1, round(len / 13))` sections, with lengths that differ by at most 1
(13 cells = 19.5 m; 14 when stretched).

**Core per section.** It sits in the middle 3 columns (c0, c1, c2) and the 4 rows next to the yard edge (y0..y3).
- c0, rows y0..y2: flight A, rising toward the street on even levels.
- c1, rows y3..y1: flight B, rising toward the yard on odd levels. Together they make a switchback in two columns, because
  a single straight flight stacked on every level would start over the hole left by the flight below.
- On level k + 1, open the cells of the flight that rises from level k (floor 0). Rail the open edge between c0 and c1
  with `rail` pieces (face 0).
- Before building on this, verify which cells a dir 3 flight occupies by rendering a single core (dir 3 should cover
  j, j−1, j−2).
- c2: the entry / landing cell is y0. The lift shaft is y1 (`apt9_lift` door facing y0, and plain walls on its other sides).
  Rows y2..y3 hold the rubbish chute and the landing.
- Core walls are face-0 `wall` pieces, with grid `door` pieces from the landings into flats.
- Stairs run on every level up to the attic floor (there is no stair to the roof).

**Flats per section and level.** There are 3 flats:
- A: the columns left of the core, full depth.
- B: the columns right of the core, full depth.
- C: the core columns, rows y4 to the street edge (a 1-room flat).

Each flat gets a door from the core. Between flats, put face-0 `wall` party walls. Inside each flat, run
`partition(level, nx, nz, flatMask, R, { span: 3 })` on a mask restricted to that flat. That gives the spine wall that
divides the yard rooms (kitchen and bath) from the street rooms (loggia rooms), plus cross walls with doors.

**Perimeter picks** (`perimeter(level, nx, nz, mask, pick)`, with the position measured along the section):
- Street side, residential, 13 cells:
  - banded and white skins: `LLLL w p w p w LLLL` (L = `apt9_loggia` with `opt.seed` per flat and `pier` at the flat
    boundary between the two loggia halves, w = `apt9_win`, p = `apt9_panel`);
  - ornament skin: `LLLL p w o o w LLLL` (o o = `apt9_orn` halves 0/1; `apt9_arch_win` on level 1);
  - lattice skin: all 13 cells are L, plus an `apt9_lattice` attachment on every one of them (with `odd`, `endL/R`,
    `top`, and `bottom` on the lowest lattice level), and `apt9_rib` on the run's first and last cell.
  - On level 0 (raised): loggias get `grille`, and `apt9_arch_win` replaces `apt9_win` in the ornament skin.
- Street side, shop floor: shop units of 3–5 cells, each with one `apt9_shop_door` (and `apt9_steps`), the rest
  `apt9_shop` or (15 %) `apt9_shutter`. Put `apt9_panel` piers at section joints and `apt9_fascia` on each unit's middle
  cell with a sign from `SHOP_SIGNS`.
  - Inside the shop floor: unit cross walls, and a spine wall with a door to the yard-side storage rooms.
  - The core keeps its yard entrance at grade: `apt9_entry` plus a one-step porch (`opt.base = 0.45`).
- Yard side, 13 cells: `k w p k p [core] p k p w k`. Here k = `apt9_kitchen` (with `gas` on the first and last), and the
  core cells are:
  - level 0: `apt9_entry` on c1 plus an `apt9_porch` attachment; `apt9_panel` on c0 and c2;
  - above: `apt9_stair_win` on c0 and c1, and `apt9_panel` on c2 (the lift).
  - Add `apt9_ac` to about 45 % of yard windows, `apt9_gas` along level 0, and an `apt9_dish` on about 10 % of
    kitchens.
- Gables (x-facing ends of wings) and corner squares: mostly `apt9_panel` with joints. Add `apt9_gable_win` on one cell
  in three, staggered. The 2 middle cells get the skin's feature stack: `apt9_orn` (ornament), `apt9_recess` (white),
  `apt9_rib` (lattice), `apt9_panel` (banded).
- Inner corners of L and U masks: edges that face into the yard count as yard side. Use the kitchen/window pattern
  without a core unless a core lies behind them.
- On every level-0 perimeter edge, add the `apt9_plinth` attachment, with `vent` on every 4th edge.

**Roof (`bp.draw(g, lod)`).** Compute the roof height in the generator:
`ytop = base + Σ h` over all levels, including the 1.5 m attic.

For each core, draw a lift machine room about 4.0 × 5.0 × 2.8 m over the core cells, toward the yard. It has:
- walls in the ext material;
- a concrete roof slab with a 0.15 m overhang;
- a steel door;
- a small cream-framed window;
- louvres on both sides.

Per section, also draw two vent stacks (1.0 × 1.2 × 0.9 m with caps) at mid-depth and one TV antenna mast.

Port this from the old `roof()` helper, changing it to grid-frame coordinates. Targets: about 70 triangles at lod 0,
about 12 at lod 1.

**Budgets** for a 60 × 13.5 m (40 × 9 cells), 9-storey slab:
- lod 0: under about 10,000 triangles per storey, including interiors, and under about 100,000 for the whole building
  including the attic and roof. A storey is about 2,600 street + 2,800 yard + 1,400 lattice + 360 gables + about 1,500
  interior.
- lod 1: under 20 % of lod 0.

## 4. lod 1 window holes (the workaround)
At lod 1, `grid.js` `wallSlab` still draws the reveals: they are skipped only when lod > 1. That costs 8 faces, or 16
triangles, per hole, plus the extra rectangles the face is split into. A window piece then ends up at about 26
triangles at lod 1, which breaks the 20 % rule.

In every `apt9_` piece, when `lod >= 1`:
- call `wallSlab(g, lod, c, [])` with **no holes** (one face, 2 triangles);
- draw the glass yourself as a single quad just in front of the face:
  `g.box(pickGlass(c.R, style.glassLit), u0, v0, WT/2 + 0.003, u1, v1, WT/2 + 0.004, { only: 'Z', fit: true, color: glassTint(c.R) })`;
- do **not** call `glaze()` at lod 1, because it puts the glass at the recessed plane, behind the solid face, where it
  cannot be seen;
- for loggias, draw the parapet face quad and one glass or dark-interior quad (4 triangles).

Shared-file fix to propose to the owner of `grid.js` (do not make it ourselves): in `wallSlab`, change
`if (lod > 1) return;` before the reveals to `if (lod) return;`.

## 5. Helpers in `src/kit/fam_apt9.js`
Reuse these, wrapped as described in §0:
- `win()` for all windows; it has the lean frames, `nx`/`ny` pane grids, sill and grille.
- `bars()`, `ac()`, `laundry()`, `glazing()` (timber, PVC or aluminium tenant glazing), `joint()`, `bench()`.
- `relief()`, `diamond()`, `arch()`.
- `half()`: split it into a per-cell `loggiaCell()` that takes `opt.seed`.
- `lattice()`: rewrite it per cell, and keep its lod 1 diamonds.
- `ribbed()`, `ornament()` (convert to a half panel plus the mirror), `attic()` → `apt9_attic`, `roof()` → `bp.draw`.
- `pwall()` → `apt9_plinth`, `entrance()` → `apt9_entry` + `apt9_porch`.
- From `shopFront()`: the frame, door and fascia code, split into `apt9_shop`, `apt9_shop_door`, `apt9_fascia` and
  `apt9_steps`. Keep `shopPlan()` and `SHOP_SIGNS` for choosing units and signs.
- Constants and palettes: `C()`, `mulc()`, `TIMBER`, `PVC`, `ALU`, `SHEET`, `FASCIA`, `PLINTH`, `JOINT`, and the
  `defMaterial` block.

Delete these:
- `level()`, `street()`, `yard()`, `endCap()`, `front` / `back`, `VAR`, `TINTS`, `WEIGHT`, `yardDoor`, `shopDoors`, and the
  whole `def` / `defFamily` registration loop.
- The dead function `plinth()`, which calls `wall()` with the arguments in the wrong order and is never used.

The imports change to `grid.js` (`CELL`, `WT`, `defPiece`, `defStyle`, `defGenerator`, `newBlueprint`, `perimeter`, `rects`,
`wallSlab`, `glaze`) and `grid_base.js` (`partition`). Drop `def` / `defFamily`.

## 6. Shared-file issues (report them; do not edit the shared files)
1. `wallSlab` draws reveals at lod 1 (see §4).
2. `assemble()` draws the raised base block (−0.6..base) flush with the edge line, 0.125 m *behind* the outside wall face,
   so the plinth reads as recessed under the wall. The workaround is the `apt9_plinth` attachment. A real fix would push
   that block out by WT/2.
3. `addStairs` makes only straight dir 1 flights in one column. It cannot make a switchback core, so stair placement
   is our own (see §3).
4. `bp.draw` receives no roof height, so the generator computes `ytop` itself.
5. Attachments are drawn in the building style (`S0`) and ignore per-wall styles. That is fine here, with one style per
   building.
6. Collision for `apt9_loggia` is the outer edge line, so the player cannot step into a loggia. Later option: model the
   loggia as a row of real cells, with the window wall one cell in and `half` parapets on the outer edge.

## 7. Checks before calling it done
For each generator, run rect, L and U masks at levels 6, 9 and 10, at lod 0 and lod 1, by day and at `&time=22`, with and
without `&shop=1`. Do at least three rounds of looking at the images and fixing. Screenshots go to `design/kitshots/apt9/`.
Then run `node tools/kit_build.mjs` and confirm it reports no ERROR for `fam_apt9.js`.

```
node tools/cshot.mjs design/kitshots/apt9/band_rect.jpg "kit.html?gen=apt9_band&nx=40&nz=9&levels=9&struct=BLOCK&kind=APT&seeds=1,2&shape=rect&shop=1" 800
node tools/cshot.mjs design/kitshots/apt9/lat_L.jpg     "kit.html?gen=apt9_lattice&nx=40&nz=22&levels=10&struct=BLOCK&kind=APT&seeds=3&shape=L" 800
node tools/cshot.mjs design/kitshots/apt9/orn_U.jpg     "kit.html?gen=apt9_orn&nx=40&nz=22&levels=6&struct=BLOCK&kind=APT&seeds=4&shape=U&time=22" 800
```
With `nz=22` the viewer's L and U masks give 13-cell-wide legs and an 11-row bar, which fall inside `use.depth`. At
nz = 9, the U mask's arms would be only 4 rows deep.
