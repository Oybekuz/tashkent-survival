# aptpanel → construction grid: implementation plan

Target file: `src/kit/fam_aptpanel.js` (the only file to edit). This plan covers 4–5 storey walk-ups (brick and plaster looks
from `fam_apt4.js` plus panel blocks, families A and B) and the 2–3 storey stalinka (family F). It replaces the old section
parts (`def` / `defFamily`) with grid pieces, styles and generators. The old file is in `fam_aptpanel_sections_old.js`
next to this plan.

Status: nothing below is implemented yet. The live file still holds the old section parts and loads cleanly.

## 0. Imports and constants
```js
import { M, RNG, hex } from './geo.js';
import { defMaterial } from './materials.js';
import { windowUnit, grille, acUnit, pickGlass, glassTint, FRAME_COLS, WALL_COLS, CLOTH, DOOR_COLS } from './bld.js';
import { CELL, WT, SLAB, defPiece, defStyle, defGenerator, newBlueprint, perimeter, rects, wallSlab, glaze, STYLES } from './grid.js';
import { partition, addStairs } from './grid_base.js';
import { signUV, signIndex } from '../w/kitcanvas.js';
const ZF = WT / 2;                 // outside face of a wall in the edge frame
const JOINT = [0.3, 0.29, 0.28];   // panel joint colour
const T = (h, k = 1.6) => hex(h).map((v) => v * k);   // tints for light textures
```
Keep the existing `defMaterial` calls: `aptpanel_paint` (painted_plaster_wall 3.0), `aptpanel_pebble` (gravel_floor 1.3, colour
[1.22, 1.42, 1.9]; **check the look in a render**, it may read too sandy), `aptpanel_tile` (floor_tiles_06 0.3, ×1.5; the
checker pattern may need replacing), `aptpanel_stucco` (painted_plaster_wall 3.0) and `aptpanel_roof` (corrugated_iron_02 1.4, ×2.3).

## 1. Helpers to reuse from the old file
Keep these as they are, unless a change is noted:
- `grey`, `mulc`
- `visor(g, R, u0, u1, y, z)`
- `laundry(g, R, u0, u1, y, z0, z1, n)`
- `frameGrid(g, us, ys, z, t, col, dz)`
- `downpipe(g, u, y0, y1, o)`: it draws at facade z = 0.1, so call it inside `g.push(M.translate(0, 0, ZF))`.
- `balc(g, seed, u0, u1, y0, o)`, the projecting balcony with tenant variants glazed, brick, open and cage. **Drop the `o.rec`
  loggia branch**, because the loggia becomes a wall piece.
- `shopPorch(g, R, uc, fy, dir, lod, tc)`: draws from ground y = 0 up to floor height `fy`.
- `doorCanopy(g, R, uc, y, col)`
- `pharmacyCross(g, u, y)`
- `SHOP_SIGNS`, `FASCIA`, `FELT`, `RUST`, `PIPE`

Delete these:
- the section code: `sideF`, `sideB`, `W`, `D`, `SH`, `PL`, `BX`, `SKINS`, `panelWall`, `joints`, `plinth`, `pWindow`,
  `pStreet`, `pShops`, `pYard`, `pRoof`, `pLevel`, `pEnd`, `SHOP_DOORS`
- the `def` / `defFamily` loop
- `shopOpening` and `shopFascia`, which are replaced by pieces

Keep `entrancePanel` only as a source for the code of the `aptpanel_canopy` attachment.

New small helpers:
- `toneOf(c, k)`: `c.opt.t` is a number or `[left, right]`; the default is 1.
- `tinted(c, v)`: returns `c` with `style.extTint × v`.
- `flatWall(g, c, glassRects)`: lod 1 version of every exterior wall piece. It draws one `S.ext` quad over 0..CELL × 0..c.h at
  ZF, plus glass quads at ZF + 0.004 using `pickGlass(c.R, S.glassLit)`, so windows still light up at night. That is 4 tris
  per window piece, under 20 % of lod 0.
- `deco(g, c, holes)`, exterior only and lod 0 only:
  - panel joint: an `S.joints` strip at y 0..0.03, `only: 'Z'`, colour JOINT
  - painted floor band: an `S.band` box at y −0.05..0.05, `ZYy` faces, skipped on the ground level
  - rustication: on the ground level when `S.rustic` is set, dark lines every `S.rustic` metres (0.5), split around the holes
    by `hsegs(holes, y)` and coloured `S.ext × 0.62`
- `winRect(c)`: `[CELL/2 − w/2, CELL/2 + w/2, sill, min(h − 0.35, sill + wh)]` from `S.window`. When `c.h > 3.6`, i.e. the
  4.5 m shop ground level seen from the yard, raise the sill by 0.3 and the top to `min(h − 0.6, …)`.
- `ends(c, proj)`: x range of an attachment that continues around corners. `c.opt.l` and `c.opt.r` take +1 for a convex
  corner (extend by ZF + proj), −1 for a concave corner (shrink by ZF), or 0.
- `edgeFrame(i, j, axis, face)` gives `{o: vertex, d: local +x direction, n: outward}`, with these cases:
  - axis 0, face +1: o (i, j), d (1, 0)
  - axis 0, face −1: o (i+1, j), d (−1, 0)
  - axis 1, face +1: o (i, j+1), d (0, −1)
  - axis 1, face −1: o (i, j), d (0, 1)

  `posDir(e)` is true for axis 0 face +1 and axis 1 face −1.
- `cornerFlags(mask, e)`: take the In cell (centre = mid − n/2) and the Out cell (mid + n/2), where mid = o + d/2. At each end
  (s = −1 or +1) look at In + s·d and Out + s·d. If that In neighbour is outside the mask the end is a convex corner (+1). If
  both neighbours are inside it is a concave corner (−1). Otherwise the wall runs straight on (0). Returns `[l, r]` in local
  order.

Attachments receive no `u0`. Where a texture must continue across cells (the plinth), the generator passes
`opt.u0 = posDir ? along·CELL : −along·CELL` and the piece uses it as `uvo`.

## 2. Styles (`defStyle`, all with `family: 'aptpanel'`)
Shared base for all of them:
- `int: 'plaster_white'`, `plinth: 'plaster_worn'`, `plinthH: 0`. The plinth is drawn by the `aptpanel_plinth` attachment
  below floor level, not by `wallSlab`.
- `trim: 'concrete'`, `reveal: 0.16`, `glassLit: 0.09`, `floor: 'wood'`

Custom fields the pieces read: `joints`, `tone` (± amplitude of per-panel tint), `band`, `rustic`, `accent` (stair spandrel
colour), `mode` (front pattern), `eave`, `parCols` (loggia parapet tints), `gableWin`, `hut`.

| Style | ext / tint | plinth tint | window w×h, sill | other |
|---|---|---|---|---|
| `aptpanel_white` | `aptpanel_paint`, T(0xe6e4de, 1.55) | 0x3d5a4c green | 1.3×1.45, 0.9 | joints, tone 0.045, mode `p0`, eave, accent T(0x8fa9b4, 1.4), gableWin, grilles 0.85 |
| `aptpanel_grey` | `aptpanel_paint`, T(0xcfcfcb, 1.6) | 0x55585a grey | same | as white, accent T(0xb9c2c0) |
| `aptpanel_cream` | `aptpanel_pebble`, [1, 1, 1] | 0x6b3a30 red-brown | same | joints, tone 0.04, mode `lg`, parCols [T(0xa8503c, 1.3), T(0xb4b7ba, 1.4), T(0xd6b25e, 1.4)], accent T(0xa8503c, 1.3) |
| `aptpanel_cream_b` | `aptpanel_pebble`, [1.04, 0.97, 0.86] | 0x6b3a30 | same | as cream |
| `aptpanel_brick` | `brick_yellow`, [1, 1, 1] | 0x6b3a30 | 1.4×1.5, 0.9 | mode `p1` (fam_apt4 brick skin) |
| `aptpanel_brick_b` | `brick_yellow`, [0.94, 0.93, 0.9] | raw cement 0x8a8680 | same | mode `p1` |
| `aptpanel_pl_cream` | `plaster`, T(0xdbc7a6) | 0x6b3a30 | same | mode `p1`, band T(0xa0503c, 1.3) on half of the buildings (or a separate `_band` style) |
| `aptpanel_pl_ochre` | `plaster`, T(0xb1a26a) | 0x5a3a2a | same | mode `p1` |
| `aptpanel_pl_white` | `plaster`, T(0xd8cdb4) | 0x6b3a30 | same | mode `p1`, gableWin |
| `aptpanel_st_cream` | `aptpanel_stucco`, T(0xe3cfa8) | 0x8a7f72 | 1.15×1.65, 0.8 | trim `plaster_white`, trimTint [1.05, 1.05, 1.0], rustic 0.5, reveal 0.2, mode `st`, frames: old timber (white, brown 0x5c4028, 0x4f7797) |
| `aptpanel_st_ochre` | `aptpanel_stucco`, T(0xc9a35a) | 0x6b5a48 | same | as st_cream |
| `aptpanel_st_pink` | `aptpanel_stucco`, T(0xd9a890) | 0x7a5a50 | same | as st_cream |
| `aptpanel_clad_dark` / `_stone` / `_white` / `_red` / `_tile` | `plaster_beige` T(0x3a3c40, 1.2) / `marble` T(0xc2b3a3, 1.1) / `plaster_white` / `plaster_beige` T(0x8a3a30, 1.3) / `aptpanel_tile` T(0x9a9690, 1) | ext tint × 0.8 | — | shop cladding, applied per wall through the wall entry's style slot |

Real colour references are in NOTES §5: white panel #f0eeea / #cfcfcb, cream #dbc7a6, ochre #b1a26a, yellow brick #c9b27a,
plinths #6b3a30 / #3d5a4c, roof metal red #8c4a44, green #3f8a5a, grey #8b9096, felt #b5b2aa.

## 3. Wall pieces (`defPiece`, edge frame, outside at z = +ZF; `lods: 2`; lod 1 = `flatWall`)
- `aptpanel_win`
  - lod 0: `wallSlab` with `winRect` and the style tone, `glaze`, a grille on the ground level with chance `S.grilles`
    (bars, diamond or sun), then `deco`
  - `open: 'window'`, about 110 tris at lod 0
- `aptpanel_wall`, a blank wall
  - With `S.joints` and `opt.jm` (default true), it has a recessed vertical joint at x = 0.75.
  - Build the joint from two `wallSlab` calls: `{x1: 0.732, noBack}` with tone `t[0]` and `{x0: 0.768, noBack}` with tone `t[1]`.
  - Add a full back face, a groove floor at ZF − 0.03 in JOINT colour, and two 0.002 cheek faces (`X` and `x`).
  - About 14 tris.
- `aptpanel_bdoor`, balcony door and side light
  - door [0.12, 0.82, 0, 2.2] glazed above a solid kick panel 0..0.9; window [0.92, 1.38, sill, 2.2]
  - `door: [0.12, 0.82]`. The `aptpanel_balcony` attachment is centred on this cell.
- `aptpanel_loggia`, recessed 1.15 m; `opt = { side: 'l' | 'r' | undefined, kind, seed, pc }`. A pair l + r forms one 3 m
  loggia, and a piece with no side is a single 1.5 m loggia.
  - Opening a..b (l: 0.24..1.5, r: 0..1.26, single: 0.24..1.26), from y 0 to h − 0.3.
  - **Draw the outer wall by hand, not with `wallSlab`**, because `wallSlab` would put a jamb at the pair joint. That means:
    the lintel with front, back and soffit faces; the piers; jamb faces only at a and b (an `X` face at a, an `x` face at b).
  - Back wall: `g.push(translate(0, 0, −1.15))`, then `wallSlab` over x a..b with a tenant paint style (`plaster`,
    `WALL_COLS`). Holes: l gets door [0.45, 1.2, 0, 2.15], r gets window [0.2, 1.25, 0.9, 2.15], single gets door
    [0.35, 1.1, 0, 2.15]. Glaze them.
  - Cheeks: 0.12 thick at a (l or single) and at b (r or single), z from −1.15 + ZF to −ZF, with a paint face toward the loggia
    and an int face toward the room.
  - Solid parapet: `aptpanel_tile` tinted `opt.pc`, y 0..1.0, z ZF − 0.1..ZF + 0.03, plus a concrete coping.
  - Front fill by `kind`, decided first from `RNG(opt.seed)` so both halves of a pair match:
    - glazed (50 %): panes and `frameGrid` from 1.05 to the lintel at ZF − 0.05
    - brick (15 %): infill with a window
    - cage (15 %, 60 % on the ground level): bars
    - open (20 %): laundry
  - About 130 tris.
  - Loggias rely on the floor slab above for their ceiling; nothing extra is needed.
- `aptpanel_stair`, the stair window strip on the yard side
  - Holes [0.2, 1.3, 0, 0.35] (not on the ground level) and [0.2, 1.3, h − 0.85, h]; on the top level the upper hole is
    [h − 1.05, h − 0.3]. Together these give one window per half-landing, straddling the floor line.
  - Glass: `pickGlass(R, 0.25)`, plain frames.
  - Spandrel between the holes: a `plaster` quad tinted `S.accent`, only when the style has one.
- `aptpanel_entr`, the yard entrance
  - Hole [0.2, 1.3, 0, 2.2] with a steel leaf recessed at ZF − 0.16 (`DOOR_COLS`, ribs, handle, code lock) and a header.
  - If h − 0.85 > 2.6, add the strip window [h − 0.85, h] and the accent spandrel.
  - `open: 'door', door: [0.2, 1.3]`.
  - The leaf is drawn by the piece. **If the assembler starts adding door leaves, remove it.**
- `aptpanel_shopwin`: hole [0.12, 1.38, 0.4, min(h − 0.35, 3.1)], plain glaze with reveal 0.1, a transom, a poster on 60 % of
  them.
- `aptpanel_shopdoor`: hole [0.15, 1.35, 0, top], glazed leaf in `frameGrid` with fanlight from 2.2 to top, handle;
  `door: [0.15, 1.35]`.
- `aptpanel_shut`: hole [0.12, 1.38, 0, top] with a `metal_shutter` quad and a roll box on top.
- `aptpanel_swin`, the stalinka window. Its window top must stay at 2.45 so the cornice fits.
  - `wallSlab` and `glaze` (split 0.5).
  - Architrave f = 0.11, proud 0.04, faces `Zx` / `ZX` / `ZYy`.
  - Sill 0.09 thick, proud 0.1, on 2 consoles.
  - Upper non-top levels get a hood (proud 0.14, y top + f .. + 0.09). Other levels get a keystone, except the top level,
    which gets nothing, again for the cornice.
  - `deco`, with the holes enlarged by the surround.
- `aptpanel_sdoor`: stalinka balcony door [0.27, 1.23, 0, 2.45], same surround and hood, no sill.

## 4. Attachments (`type: 'att'`, `lods: 2`; return early or draw a single quad at lod 1)
- `aptpanel_plinth`: the coloured raised base from −base − 0.1 to 0.03, proud 0.05, x from `ends(c, 0.05)`, faces `ZY`.
  - `opt.vent`: a basement vent 0.44 × 0.25 with 3 bars.
  - `opt.rustic`: groove lines.
  - `opt.col` / `opt.mat` for shop cladding.
  - Needed because the assembler's plinth block sits 0.125 behind the wall face.
- `aptpanel_balcony`: `push(ZF)`, then `balc(seed from c.R, CELL/2 ± w/2, 0, { dep, par, h: c.h, roof: c.top, kind })`.
  - `p0`: w 2.6, dep 0.75, bars
  - `p1`: w 2.8, dep 1.0, bars or sheet
  - `cells: 2`
- `aptpanel_sbalc`, the stalinka balcony
  - Trim slab 2.1 × 0.75 on two stepped consoles.
  - Rail: concrete balusters (cyl seg 4, r 0.045, every 0.22 m, 2 per side) with a handrail, or an iron rail of flat bars.
  - lod 1: slab and a solid front quad.
- `aptpanel_ac`: `acUnit` at `opt.x` / `opt.y`, default under the sill; lod 1 draws the front quad only.
- `aptpanel_visor`: `visor()` above `winRect` top + 0.04.
- `aptpanel_rack`: `laundry()` under the sill, z ZF..ZF + 0.5.
- `aptpanel_gas`: yellow gas pipe. A horizontal run (`opt.y`, default h − 0.35 on the ground level) and/or a riser at
  `opt.x`.
- `aptpanel_pipe`: `downpipe` at `opt.x`, with a foot down to −base on the ground level and a head at h + 0.62 on the top level.
- `aptpanel_canopy`, the yard entrance porch (from `entrancePanel`)
  - Landing 2.8 × 1.3 at floor level, with steps n = round(base / 0.17) down outwards, 0.3 m runs.
  - Concrete canopy at 2.5 above the floor, 3.0 × 1.6, felt on top.
  - Slatted screen on the left, pipe post on the right, lamp (`lamp_lens`) above the door, blue house-number plate, bench on
    the ground beside the steps, notice board.
- `aptpanel_porch`, the shop porch: `push(0, −base, ZF)`, then `shopPorch(CELL/2, base, opt.dir, tc)` and `doorCanopy` at
  floor + 2.7.
- `aptpanel_fascia`, a band segment per cell
  - y 3.3..4.2 when h ≥ 4, otherwise h − 0.05 + 0.9; z ZF..ZF + 0.14; `opt.col`.
  - The sign quad goes only on the centre cell of a shop (`opt.sign`): 3.2 × 0.8 at ZF + 0.145, overhanging the neighbours.
  - lod 1: the front quad and the sign.
- `aptpanel_cross`: `pharmacyCross` for DORIXONA shops.
- `aptpanel_eave`, panel white and grey: y h − 0.12..h + 0.02, projecting 0.3, `ends(c, 0.3)`.
- `aptpanel_cornice`, stalinka top level
  - bed mould h − 0.42..h − 0.34, projecting 0.10
  - corona h − 0.34..h − 0.24, projecting 0.42
  - dentils under the corona at lod 0
  - all with `ends()`
  - The corona top at 2.76 sits just under the hip roof plane when the roof is `{pitch: 0.4, overhang: 0.6}`. **Keep these
    numbers together.**
- `aptpanel_band`: stalinka string course at the floor line of level 1, −0.1..0.06, projecting 0.07.
- `aptpanel_quoin`: stalinka corner blocks; `opt.end` is −1, 1 or 2. Courses of h / 6, alternating 0.55 / 0.35 long, proud
  0.03, extended by ZF at the corner; on the top level stop below h − 0.45.

## 5. Generators
### `aptpanel_walkup`: `use: { struct: ['BLOCK'], levels: [2, 5], weight: 4 }`
### `aptpanel_stalinka`: `use: { struct: ['BLOCK'], levels: [2, 3], weight: 2 }`
Both run one shared `genBlock(spec, K)`.

1. **Decline** (return null) when the mask has fewer than 24 cells or nx or nz is under 4. The generic generator then takes
   over.
2. **Style.** Pick a weighted skin from `R = RNG(seed·2654435761)`.
   - walk-up: brick 3, brick_b 1, pl_cream 2, pl_ochre 1, pl_white 1, white 2, grey 1, cream 2, cream_b 1 (roughly 55 % brick
     or plaster, 45 % panel)
   - stalinka: st_cream 2, st_ochre 1, st_pink 1
3. **Blueprint.**
   - Clamp the levels to the generator range and call `newBlueprint(nx, nz, style, levels)`.
   - Set `bp.base = 0.9`, `bp.seed = seed`, `bp.roofMask = mask`. This matters: the default roof mask would carry the stair holes.
   - Set every level's floor to the mask. If `spec.shop`, set `levels[0].h = 4.5`.
   - Roof: walk-up `{type: 'flat', parapet: true}`; stalinka `{type: 'hip', pitch: 0.4, overhang: 0.6, mat: 'aptpanel_roof',
     tint: ROOF}`. ROOF is red T(0x8c4a44), green T(0x3f8a5a) or grey T(0x8b9096), each ×1.4–1.6.
4. **Stairs** (section 6) give `stairs[] = {i, j0, c = i + 1}`. The pattern centres are each section's stair c, or its target
   column when no stair fits that section.
5. **Edges.**
   - Collect them with `perimeter(tmp, nx, nz, mask, () => 'x')`.
   - For each edge set its side: front = axis 0 face +1, back = axis 0 face −1, gable = axis 1. Also set `along`, the
     `cornerFlags`, and its run, i.e. consecutive edges on the same axis, face and line, with pos and len.
   - Keep a Set of edge keys for neighbour lookups.
6. **Piece per edge and level k.** d = along − nearest centre.
   - Front, by mode:
     - `p0`: d even → bdoor if k > 0 and |d| = 4, else win; d odd → wall
     - `p1`: as `p0` but balconies at |d| = 2
     - `lg`: d ∈ {−4, −3, 3, 4} → loggia pair (−4 / 3 = 'l', −3 / 4 = 'r'; single when the partner edge is missing), loggias on
       the ground level too; d = ±1 → win; else wall
     - `st`: d even → swin; sdoor at d = 0 (and d = ±4 on level 1) on k > 0; d odd → wall
   - Back:
     - the edge at (st.c, st.j0) → entr on the ground level, stair above
     - the edge at (st.i, st.j0) → wall
     - otherwise d even → win (bdoor at |d| = 4 on k > 0 for yard balconies, 50 % of buildings), d odd → wall
   - Gable: a run with len ≥ 7 is treated as a long side (win at odd pos). Otherwise wall, with one centre window when
     `S.gableWin`, or always for the stalinka.
   - Shop ground (k = 0, front, `spec.shop`), per front run:
     - Split the run into shops of 4–8 cells, each with a random cladding style in the wall entry's style slot and a random
       `FASCIA` colour.
     - The even-d cell nearest the middle becomes shopdoor. Other even cells become shopwin, or shut 12 % of the time. Odd
       cells become wall in the cladding.
     - One in 7 shops stays residential (win with grille, no fascia).
     - Attachments: `aptpanel_fascia` on every cell, the sign on the centre cell, `aptpanel_porch` on the door (dir 0 or ±1),
       and `aptpanel_cross` if the sign is DORIXONA.
7. **Panel joints and tone** (styles with `joints`), per run per level in global order:
   - A segment counter steps at the middle of every blank cell.
   - Blank cells get `opt = {jm: true, t: [tl, tr]}`, swapped when `!posDir`. Openings get `t = tone(seg)`.
   - tone = 1 ± S.tone from `RNG(hash(seed, run, k, seg))`.
   - Loggia pairs stay single panels because they contain no blank cell.
8. **Attachments per level.**
   - `aptpanel_plinth` on every ground exterior edge: `{l, r, u0, vent: window cell, rustic: stalinka}`.
   - balcony / sbalc on bdoor / sdoor cells with k > 0.
   - AC on 35 % of window cells; visors on 30 % of top-level windows and 8 % of others; racks on 10 % of upper windows.
   - Gas: a run along every back ground edge; risers on back edges with |d| = 2 on all levels.
   - Downpipes at front and back run ends (x 0.25 or CELL − 0.25 by local end) and at |d| = 5.
   - `aptpanel_canopy` on the entrance edge.
   - Eave on top-level edges for styles with `eave`.
   - Stalinka: cornice on the top level, band on level 1, quoins at convex corners on every level.
9. **Interior** (section 6) and stairs.
10. **`bp.draw(g, lod)`**, roof extras at top = base + Σh:
    - Walk-up:
      - stair-head hut 3.0 × 2.6 × 2.3 over each stair (x st.i..st.i + 2, z j0·CELL + 0.3 …) in the style's ext material and
        tint, with an overhanging concrete roof slab, a rusty door facing +z and a small window. Used for 5 storeys, and for
        50 % of the rest, which get a 1.4 × 1.0 × 1.4 corrugated hatch instead.
      - 2 vent stacks per section at c ± 3, in mid-depth cells inside the mask, brick or concrete 0.8 × 1.2 × 1.1 with a cap.
      - lod 0 only: a collective TV aerial on the hut and a tenant dish at the front parapet.
      - **Parapet corner posts**: the assembler's parapet leaves an ZF × ZF notch at every corner of the roof mask. Draw a
        box ±(ZF + 0.05) from top to top + 0.62 at every perimeter vertex where both axes meet.
    - Stalinka, per `rects(mask)`, using the assembler's own roof geometry (ov 0.6, pitch 0.4, ridge along the longer side,
      yb = top − ov·pitch, roof height at distance t from the eave = yb + t·pitch):
      - dormer vents every ~6 m on both long slopes at t ≈ 2.2, keeping out of the hip ends. Each dormer is 3 triangles: the
        front louvre triangle (±0.45, 0)–(0, 0.6) and two roof triangles back to (0, 0.6, −0.6 / pitch); plus 3 slat quads at
        lod 0.
      - 1–2 brick chimneys per rect near the ridge, from the wall top to ridge + 0.5, with a concrete cap.

## 6. Stairs and how they connect
- **findStairs.** n = max(1, round(nx·1.5 / 14.5)) sections. For section k the target door column is
  round((k + 0.5)·nx / n) − 1 + 1. Search i (the flight column) at the target, ±1 … ±4, keeping at least 5 columns from the
  previous stair. Accept the smallest j0 where columns i and i+1 are both inside for rows j0..j0+3 and both outside at j0 − 1,
  so the stairwell backs onto the yard wall. The stairwell is 2 × 4 cells (3 × 6 m).
- **Flights.** For k = 0 … levels − 2:
  - even k: `levels[k].stairs.push([i, j0, 1])` (rises +z) and clear floor (i, j0..j0+2) on level k+1. You arrive at (i, j0+3).
  - odd k: `levels[k].stairs.push([i+1, j0+3, 3])` (rises −z) and clear floor (i+1, j0+1..j0+3) on level k+1. You arrive at
    (i+1, j0).

  Checked against `stairFlight` in grid.js: dir 3 starting at row j0+3 occupies rows j0+3..j0+1. Every flight's start cell
  keeps its floor.
- **Enclosure partitions** (add only edges with both cells inside; dedupe by key):
  - left wall x = i, rows j0..j0+3, door at row j0+3
  - right wall x = i+2, rows j0..j0+3, door at row j0
  - front wall row j0+4, columns i and i+1, door at column i

  The doored cells (i, j0+3) and (i+1, j0) have a floor on every level, and the door cell of the front wall leads to (i, j0+3).
- **Entrance.** The ground-level back edge (i+1, j0) is `aptpanel_entr` and opens into (i+1, j0). Flight 0 starts beside it
  at (i, j0).
- **Flats.**
  - Cross walls without doors at the section boundaries x = round((sa.i + 2 + sb.i) / 2), along all rows.
  - In each section, spine walls along x at row j0 + 4 outside the stair columns, with one door per contiguous run. These
    separate yard rooms from street rooms or shops.
  - Do not put walls inside loggia pairs; the boundaries above never fall there with the d patterns in section 5.
- **Fallback when no stair fits** (ring or O masks, thin arms): use `partition(L, nx, nz, mask, R, {span: 4})` on every level
  plus `addStairs(bp, mask)`. Put a ground back door on the first back edge, or any edge.
- Shop ground level (4.5 m): the same stairs work. `stairFlight` adapts its rise, making a steep 4.5 m flight.

## 7. Showcase and tests
- Showcase generator `aptpanel_show`, with `use: { struct: ['__none'] }` so it is never picked. `spec.kind` names a style,
  and it lines up every piece on one row, each attachment on a `wall` or `win` cell.
- Checks, at levels 3, 4 and 5, lod 0 and 1, day and `&time=22`:
  - `kit.html?gen=aptpanel_walkup&nx=39&nz=8&levels=4&struct=BLOCK&kind=APT&seeds=1,2,3&shape=rect|L|U&shop=1&cam=...`
  - `gen=aptpanel_stalinka&nx=11&nz=9&levels=2|3`
- Budget: a 58 × 12 m, 4-storey block under 45,000 tris at lod 0. That is about 94 exterior edges per level: windows ~110,
  blanks ~14, balconies 200–400, loggias ~130, plus interiors. If over budget, cheapen `glaze` frames on stair or yard windows
  first.
- Pieces must stay under 20 % of lod 0 at lod 1, which `flatWall` gives. Blank walls cannot (4 → 2 tris), which is acceptable.
- Finish with `node tools/kit_build.mjs`, which must print no ERROR for `fam_aptpanel.js`. Remove all old `def` / `defFamily`
  calls.

## 8. Known risks
- The `aptpanel_pebble` and `aptpanel_tile` colours have not been seen on the grid yet.
- The 4.5 m shop ground level makes yard-side ground windows float. `winRect` raises them; check the result.
- Hip roofs over L / U masks come from the assembler as overlapping per-rect hips. That is acceptable and not this file's
  job.
- Wall pieces get `c.u0` in global metres, but on reversed edges the local x runs backward, so textures do not continue
  across cells on back and right faces. That is an assembler matter: report it, do not fix it here.
