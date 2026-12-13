# fam_newbuild.js — plan for the construction-grid rewrite

Status: not started in code. `src/kit/fam_newbuild.js` still holds the old section-based parts (8 `defFamily` block families,
80 `def` parts, loads cleanly, never rendered). This plan replaces all of them with grid pieces, styles and two generators.
Read first: `src/kit/README.md` (section "Construction grid"), `src/kit/grid.js`, `src/kit/grid_base.js`,
`design/research/typologies/NOTES.md` §1.2, §1.6, §1.7 and the photos named there.

## 0. Conventions used below
- Edge frame (grid.js): x 0..1.5 along the edge, y 0..`c.h`, wall centred on z = 0, outside face at `ZF = WT / 2 = 0.125`.
  Attachments draw at z ≥ ZF and may extend past x 0..1.5 (balconies spanning 2 cells, round balcony past the corner).
- Attachments receive `c.style` = the **blueprint** style only (not a per-wall style), so anything colour-specific for an
  attachment comes from custom style fields (`accent`, `accentTint`, `rail`, `railTint`) or from `opt`.
- lod 1 trick for every wall piece: call `wallSlab(g, lod ? 2 : 0, c, holes)`. With lod 2 it draws only the front face (no
  back face, no reveals, no plinth trim), which keeps lod 1 near 15 % of lod 0. Glass at lod 1 sits in the hole at
  z = ZF − 0.01 (no overlap with the wall, so no flicker).
- Window hole for a style: `[0.75 − w/2, 0.75 + w/2, sill, min(c.h − 0.35, sill + h)]`; on storeys taller than 3.6 m
  use sill 1.4 and top `c.h − 0.95`.
- Per-edge randomness: pieces use `c.R` (seeded per edge and level by the assembler). Per-building decisions that must be
  stable across levels (AC columns, balcony states) use a hash `hsh(seed, i, j, axis, k)` in the generator and are passed
  in `opt`.
- Budgets: wall pieces 60–150 triangles at lod 0 (plain wall 4), lod 1 under 20 % of lod 0. Target per level: about
  3,500–5,000 triangles for a 25 × 21 m tower including interiors.

## 1. Materials (keep the `defMaterial` calls already at the top of the file)
| Name | Texture | Colour multiplier | Notes |
|---|---|---|---|
| `newbuild_clad` | painted_plaster_wall, tile 3.4 | [1.53, 1.70, 1.77] | averages neutral 0.62; tint gives the colour |
| `newbuild_tint` | same | same | can be dropped (styles replace family tints) |
| `newbuild_brick` | yellow_brick, tile 1.9 | [1.0, 1.3, 1.8] | facing brick, tinted |
| `newbuild_stone` | marble_01, tile 2.4 | [1.2, 1.5, 2.3] | stone-look slabs |
| `tower_wall` | white_plaster_02, tile 3.1 | [2.3, 2.55, 3.16] | weathered painted concrete, averages 0.62 |

Tint helpers (keep): `CLAD(h) = hex(h) / 0.62`, `TW(h) = hex(h) / 0.62`, `BRICK(h) = hex(h) / [0.376, 0.326, 0.266]`,
`STONE(h) = hex(h) / [0.53, 0.50, 0.44]`, `PLA(h)` (for `plaster`), `CONC(h)` (for `concrete`), `PRECAST(h)`, `WORN(h)`.
Constants: `TERRA = PLA(0xa8503c)`, `TCON = CONC(0xc9c5ba)`, `PLINTH = WORN(0x6b3a30, 1.3)`, `BANDC = PRECAST(0xb88a5c)`,
`FELT = [0.62, 0.61, 0.58]`.

## 2. Styles (14), all registered with `defStyle(name, { family: 'newbuild', ... })`
Shared new-build base `NB_BASE`: int `plaster_white`, plinth `newbuild_stone` tint `STONE(0x8f897d)`, plinthH 0.45, trim
`concrete` tint `CONC(0xd8d6d0)`, frames dark grey `[0x34373b, 0x3a3d42, 0x2f3134]`, reveal 0.16,
window `{ w: 1.25, h: 1.6, sill: 0.85 }`, floor `tiles_floor`, glassLit 0.08, grilles 0, rail `'bars'`, railTint grey 0.03,
accent `newbuild_clad` tint `CLAD(0x55585c)`, sill false.

| Style | ext | Colour (sRGB) | Other fields |
|---|---|---|---|
| `nb_white` | newbuild_clad | `#ece9e2` | body of stripe skin |
| `nb_cream` | newbuild_clad | `#e6dcc8` | body of stripe skin (alt) |
| `nb_acc_grey` | newbuild_clad | `#4a4d52` | stripe accent; also stripe-skin ground piers |
| `nb_acc_terra` | newbuild_clad | `#a5533d` | stripe accent |
| `nb_acc_teal` | newbuild_clad | `#3f7f86` | stripe accent |
| `nb_acc_yellow` | newbuild_clad | `#d2a53c` | stripe accent |
| `nb_brick_beige` | newbuild_brick | `#b89a7a` | frames white `#e9e6da`/`#f3f2ec`, sill true, railTint grey 0.22 |
| `nb_brick_brown` | newbuild_brick | `#a5754f` | same as beige |
| `nb_light` | newbuild_clad | `#d8d6d4` | frames brown `#4a3a2e`, rail `'glass'`, sill true |
| `nb_stone` | newbuild_stone | `#c2b3a3` | base of stone skin (levels 0–1) and ground of brick skin; frames `#4a3a2e`, rail `'glass'` |

Shared tower base `TW_BASE`: int `plaster_white`, plinth `plaster_worn` tint `PLINTH`, plinthH 0.3, trim `concrete` tint `TCON`,
frames `FRAME_COLS` (mixed resident replacements), reveal 0.2, window `{ w: 1.2, h: 1.5, sill: 0.9 }`, floor `wood`,
glassLit 0.08, grilles 0.8, rail `'bars'`, railTint grey 0.25, sill true.

| Style | ext | Colour (sRGB) | accent |
|---|---|---|---|
| `tower_white` | tower_wall | `#f0eeea` | `plaster`, `TERRA` (`#a8503c`) |
| `tower_grey` | tower_wall | `#e0e0dc` | `plaster`, `TERRA` |
| `tower_cream` | tower_wall | `#dbc7a6` | `concrete_precast`, `BANDC` (`#b88a5c`) |
| `tower_sand` | tower_wall | `#cdb98e` | `concrete_precast`, `BANDC` |

## 3. Pieces (all `defPiece`, `lods: 2`, `player: true`)
### Wall pieces (edge frame)
| Piece | Meta | Content |
|---|---|---|
| `nb_win` | open window | lean window: wallSlab with one hole + `leanWin` (glass, glass back face, 4 frame bars drawing only visible faces, 1 mullion at 0.5/0.38/0.62, sill if `style.sill`). Ground + outside: steel bars (`grilleBars`) with chance `style.grilles`. About 60 tris. |
| `nb_win_tall` | open window | full-height window `[0.2, 1.3, 0.05, 2.35]`, mullion 0.5, transom 0.8 (second cell behind a 2-cell balcony) |
| `nb_french` | open window | same hole + `railFlat` bar railing 1.1 m at z = ZF + 0.02 |
| `nb_balcdoor` | open door, door [0.2, 1.3] | glazed balcony door `[0.2, 1.3, 0.02, 2.35]`, transom 0.75. `opt.void`: no glass or frames, dark grey 0.16 quad 0.3 m inside (unfinished flat) |
| `nb_loggia` | open window | deep loggia 1.2 m into the cell: lintel (`wallSlab` y0 = h − 0.35), side strips unless `opt.jl` / `opt.jr` (joined to a neighbour loggia), 1.0 m parapet in `style.accent`, recess ceiling / floor / side walls, back wall with door (or window if `opt.back = 'win'`), an interior-material box around the recess facing the room (skip x / X faces when joined, or the joined loggia shows a wall in the middle). Front: resident glazing (`glazeStrip`) or open with laundry; `opt.state` shared by a joined pair. lod 1: front plane only plus flat glazing or a dark quad. About 80 tris. |
| `nb_glazed` | open window | resident glazing strip as a wall: solid 1.0 m parapet, glazing panes to h − 0.2 with transom 0.7 (balcony / terrace enclosure for the player) |
| `nb_shop` | open window | 4.5 m storey: hole full cell width `[0, 1.5, 0.12, 3.3]`, glass (8 % shutter `metal_shutter`; 30 % `glass_lit`, 20 % curtain), half-mullions at both ends so neighbours read as one storefront, head and bottom rails, transom 2.5 |
| `nb_shop_door` | open door, door [0.2, 1.3] | same, with a double glass door: glass only above 2.5, two glass leaves drawn swung inward |
| `nb_door` | open door, door [0.15, 1.35] | residents' entrance: hole `[0.15, 1.35, 0, 2.6]`, transom glass 2.25–2.6, dark aluminium frame, leaves open inward |
| `tower_door` | open door, door [0.1, 1.4] | Soviet steel double door `[0.1, 1.4, 0, 2.3]`, leaves (colour from `DOOR_COLS`) open inward, trim above |
| `tower_attic` | — | 1.5 m technical attic wall: two vents `[0.25, 0.65, 0.45, 0.85]`, `[0.85, 1.25, 0.45, 0.85]` with dark quads 0.15 m in, cornice at y −0.14..0 projecting 0.12 |
| `tower_liftdoor` | — (interior, closed) | partition wall with steel lift doors `[0.3, 1.2] x [0, 2.1]` on the +z face only, frame, call button |
| `nb_rail_bars` | blocks false | free-standing steel bar railing 1.1 m centred on z = 0 (stair well, terraces) |
| `nb_rail_glass` | blocks false | glass panel 0.1–1.0 m, steel cap and end posts |
| `nb_parapet` | blocks false | 1.1 m roof parapet: a box in `style.ext` with both faces (roof side in the exterior colour, not interior plaster) and a dark coping 0.06 m |

### Attachments (`type: 'att'`)
| Piece | opt | Content |
|---|---|---|
| `nb_balcony` | `w` (1 or 2 cells), `state` (`open` / `glazed` / `raw`), `rail` (`bars` / `glass`, default `style.rail`), `c0` / `c1` (at a corner: extend to −ZF / w·1.5 + ZF) | projecting slab 1.2 deep × 0.16; x0 = c0 ? −ZF : (w > 1 ? 0.1 : −0.35), x1 = w·1.5 + (c1 ? ZF : (w > 1 ? −0.1 : 0.35)). Bar railing (rails + balusters every 0.16 + side bars every 0.2) or glass panels with steel cap and posts. `glazed`: 4 resident panes, transom 0.7, side glass. `raw` (unfinished): slab only. `open`: laundry 25 %. Port `nbBalcony` from the old file. |
| `tower_balcony` | `w`, `c0`, `c1`, `mat` (default `brick_red`, tint [1.5, 1.25, 1.15]) | solid-parapet balcony 1.2 deep, parapet 1.05 × 0.1, resident glazing 70 % (`glazeStrip`, 3–5 panes, 7 % boarded with planks), else laundry. `opt.cap` on the last living level adds a roof slab. Port `boxBalc`. |
| `tower_round` | `at: 'start'` or `'end'` (which end of the edge is the building corner), `cap` | quarter-round corner balcony 2 cells long: straight part 1.5–3.0 m from the corner, then a quarter circle of radius 1.5 (5 segments) meeting the side facade at the corner. Polygon `RB_OUT = [[3, 0], [3, 1.5], ...arc]`, arc centre (1.5, 0), angles π/2 → π, inner offset 0.1 for the parapet. Frame: `at = 'end'` → `push(translate(1.5 + ZF, 0, ZF) · scale(−1, 1, 1))`; `at = 'start'` → `push(translate(−ZF, 0, ZF))`, so the arc ends flush with the outer corner. Slab = `prism` with caps; parapet = `cyl` with `arc` plus quads for its top and inner face; glazing on arc = one-segment `cyl` per pane, frame posts at arc points. Parapet in `style.ext` (white). Glazed 72 %. Port `roundBalc` (geometry checked: prism winding gives outward normals with this point order). |
| `tower_fin` | `end` (fin at x = 1.5 instead of 0) | vertical fin 0.3 wide × 0.45 deep in `style.ext`, y from `−bp.base` on the ground to `c.h` (+0.62 with a top cap on the top level) |
| `tower_band` | `y0`, `y1` (default 0..0.9), `c0`, `c1` | horizontal spandrel band 0.03 proud in `style.accent` / `accentTint`; with x / X end faces at corners |
| `tower_lattice` | — | precast lattice screen 0.55 m in front of the wall: two side posts 0.1, 2 rows of diagonal bars (front quad + one side quad each; old `lattice` helper), two brackets at the top. lod 1: posts only |
| `tower_entrance` | — | deep canopy 4.4 × 3.0 at y 2.5–2.72 on two concrete piers, terracotta fascia, landing 2.0 deep from `−bp.base` to 0, steps of 0.17 rise outward, ramp along +x with a tube rail (lod 0). Port `towerEntrance`. |
| `nb_porch` | — | steel canopy (dark frame) 3.1 × 2.0 at y 3.05–3.2 on two steel posts, stone landing one step down to the ground |
| `nb_fascia` | `tint`, `sign` (atlas index), `a`, `b` (sign extent in edge-frame x), `uv` | sign band 1.0 m high at y 3.38–4.38, 0.16 proud, in `newbuild_clad` tinted per shop unit; sign quad (`signUV`) from a to b, height (b − a)/4, at z = ZF + 0.165 with a dark backing box. Only generic `SIGNS` words. |
| `nb_ac` | `u` (0.35), `y` (0.3) | AC unit on a steel shelf (14 tris; port `ac`) |

## 4. Helpers to reuse from the current file (port to the edge frame, delete the rest)
- `win` → rename `leanWin(g, lod, c, u0, u1, v0, v1, o)`: glass at `ZF − reveal`, visible-face-only frame bars, `o.mull`,
  `o.trans`, `o.sill`, `o.hollow`, `o.glass`.
- `glaze` → rename `glazeStrip(g, R, lod, u0, u1, y0, y1, z, n, frameCol, o)` (rename because grid.js exports `glaze`).
- `ac`, `grilleBars`, `railFlat`, `laundry`, `recess` (becomes the inside of `nb_loggia`), `shopUnit` (split into
  `nb_shop` / `nb_shop_door` + `nb_fascia`), `nbBalcony`, `boxBalc`, `roundBalc` with `RB_OUT` / `RB_IN` / `rArc`,
  `lattice`, `towerEntrance`, `doorPane`.
- Delete: `fwall`, `front` / `back` / `mirrored`, `nbFacade`, `nbLevel`, `nbGround`, `nbCap`, `nbRoofEdge`, `rFront`,
  `rBack`, `rCap`, `fFront`, `fBack`, `fCap`, `fins`, `fLoggia`, `attic`, `towerRoof`, `towerShops`, `tower`, all
  `def(...)` / `defFamily(...)` calls and the `index.js` import.
- Imports needed: `M, RNG, hex` (geo), `defMaterial` (materials), `pickGlass, glassTint, FRAME_COLS, WALL_COLS, CLOTH,
  DOOR_COLS, AC_COLS` (bld), `CELL, WT, defPiece, defStyle, defGenerator, newBlueprint, perimeter, wallSlab, PIECES,
  STYLES` (grid), `partition` (grid_base), `signUV` (kitcanvas).

## 5. Facade analysis shared by both generators
`facadeEdges(s)`: call `perimeter` on a dummy level with `() => 'x'` to get every outside edge, then for each edge:
- inside cell: axis 0 → (i, face > 0 ? j − 1 : j); axis 1 → (face > 0 ? i − 1 : i, j).
- outward normal (ox, oz): axis 0 → (0, face); axis 1 → (face, 0).
- frame +x direction (dx, dz): axis 0 → (face, 0); axis 1 → (0, −face). (Checked against grid.js `edgeMatrix`.)
- same facade continues at cell q if `inMask(q) && !inMask(q + outward)`. Walk back for `t` (index from the frame-start
  end of the run) and forward for the rest; `n` = run length; `cs` / `ce` = convex corner at start / end
  (= the next cell along the wall is outside the mask; otherwise the run ends at a concave corner).
- side: axis 0 face +1 = `front` (street, +z), axis 0 face −1 = `back` (yard), axis 1 face +1 = `right`, −1 = `left`.
- distance from the front for side walls: `right` → t, `left` → n − 1 − t.
Token sequences are built per run from (look, side, n, cs, ce), symmetric about the run centre using
`p = min(t, n − 1 − t)`, then `pairUp`: `B B` → `B1 B2` (lone `B` → `F`), `S S` → `S1 S2` (lone → `w`), `L L` → `L1 L2`
(lone → `L0`). Attachments that span 2 cells go on the first edge of the pair in frame order.
Roof extras go in `bp.draw` with a local `edgeM(i, j, axis, face, y)` that copies grid.js `edgeMatrix` (not exported).

## 6. Stair and lift core (both generators)
Core block = 3 columns × 5 rows of cells: cols ci..ci+2, rows cj..cj+4 (4.5 × 7.5 m).
- Stair in cols ci and ci+1: landings in rows cj and cj+4, flights in rows cj+1..cj+3. Lift shaft at (ci+2, cj+1..cj+2);
  lobby cells (ci+2, cj), (ci+2, cj+3), (ci+2, cj+4).
- Alternating flights (`L.stairs` is `[i, j, dir]`, with (i, j) the bottom cell; dir 1 covers rows j..j+2, dir 3 covers
  j−2..j — checked against `stairFlight`):
  - even level k: `[ci, cj+1, 1]`; open floor on level k+1 at (ci, cj+1..cj+3); you arrive on landing row cj+4.
  - odd level k: `[ci+1, cj+3, 3]`; open floor on level k+1 at (ci+1, cj+1..cj+3); you arrive on landing row cj.
  - departure on even levels is from landing row cj, on odd levels from row cj+4, so each arrival landing is the next
    departure landing. Flights only up to the last living level (not into the attic / roof).
- Core walls (face 0; skip any edge that is also a perimeter edge, which happens when the core touches a facade):
  - −z side (ci+c, cj, axis 0), c = 0..2: door at c = 1 (corridor from the entrance), walls else.
  - +z side (ci+c, cj+5, axis 0): doors at c = 0 and 2, wall at 1.
  - −x side (ci, cj+r, axis 1) and +x side (ci+3, cj+r, axis 1), r = 0..4: doors at r = 0 and 4, walls else.
  - lift: walls on (ci+2, cj+1, axis 0), (ci+2, cj+1, axis 1), (ci+2, cj+2, axis 1); `tower_liftdoor` on
    (ci+2, cj+3, axis 0) so the doors face the +z lobby cell. The lift keeps its floors (closed shaft).
  - `nb_rail_bars` between the flights on (ci+1, cj+1..cj+3, axis 1).
- Placement `findCores(s, max, spacing)`: candidates where all 15 core cells plus a 1-cell margin are inside the mask
  (retry with margin 0 if none); sort by distance of the core centre (ci + 1.5, cj + 2.5) to the mask centroid; pick
  greedily, dropping candidates within `spacing` cells (Chebyshev). Tower: 1 core. New-build: up to 8, spacing 14 cells
  (21 m): a 60 m slab gets cores near cells 6, 20, 34. No core → return `null` (decline).

## 7. Corridor and partitions
- Rooms: `partition(L, nx, nz, roomMask, RNG(seed + 77), { span: 4 })` from grid_base, where `roomMask` = the mask minus
  the 15 core cells. A fresh RNG with the same seed on every level gives the same plan on every floor. Walls that would
  touch the core are not generated because core cells are outside `roomMask`; cross walls every 4–5 cells with a door,
  plus a spine wall with one door per bay when nz ≥ 7, so all rooms connect to each other and to the core doors.
- Entrance corridor (ground level, per core): from cell (ci+1, cj−1) walk −z while inside the mask to the back facade
  row jb; the edge (ci+1, jb, 0, −1) is the residents' entrance (try cols ci and ci+2 if ci+1 fails; if the core touches
  the back, the entrance opens straight into the landing). Remove partition walls on (ci+1, j, axis 0) for jb < j < cj,
  so the column runs clear to the core's −z door through the spine.
- New-build ground floor: shops are cut into units by the same partition (each about 6–7.5 m), separate from the core.
- The attic level (towers) has no partitions and no stairs.

## 8. Generator `tower` (family D, Soviet point towers 1975–90)
`defGenerator('tower', { use: { struct: ['BLOCK'], levels: [11, 18], depth: [15, 36], area: [280, 1100], weight: 2 }, gen })`
- Decline (return null) if the mask bounding box is longer than 2.2 × its width or no core fits.
- Look: `fin` with 75 % chance when the bbox aspect > 1.35 (30 × 18 m 12-storey type), else 30 %; otherwise `round`.
  Style: round → `tower_white` (×2) / `tower_grey`; fin → `tower_cream` / `tower_sand`.
- Levels: `s.levels` storeys + 1 attic level of h 1.5. Normal: `bp.base = 0.9` (raised ground floor), level 0 h 3.0.
  With `s.shop`: base 0.15, level 0 h 4.5 with `nb_shop` / `nb_shop_door` (door at t % 4 === 1) + `nb_fascia` on the
  front side. All levels have `floor.set(mask)` minus stair holes.
- Round look tokens (front / back runs, n ≥ 7): p 0 → `R` (front) or `S` (back) at a convex corner, else `w`; p 1 → `D`
  (front) or `S` (back) at a convex corner, else `x`; the centre 3 cells when n ≥ 13 → `T`; otherwise
  `['x', 'w', 'w'][(p − 2) % 3]`. Short runs: alternate `w` / `x`. Left / right: p 0 → `w`, else
  `['x', 'w', 'w'][(p − 1) % 3]`.
- Fin look tokens (all sides): bays of 4 cells from the run start, `b = floor(t / 4)`, `q = t % 4`, `nb = ceil(n / 4)`;
  inner odd bays (0 < b < nb − 1, b odd) → `L` at q 1–2 (joined pair), else `w` at q 1–2, `x` at q 0 and 3. `tower_fin` on
  every edge with t % 4 === 0 (at x = 0) and on the last edge of a run (`end: true`), on all levels including attic and
  ground.
- Living levels k ≥ 1 mapping: `w` → `nb_win` (+ `tower_band` 0..0.85 in the round look); `x` → `wall` (+ `nb_ac` on AC
  columns); `R` → `nb_win` + `tower_round { at: t === 0 ? 'start' : 'end' }`; `D` → `nb_balcdoor`; `S1` / `S2` →
  `nb_win` / `nb_balcdoor` + `tower_balcony { w: 2, c0: t === 0 && cs, c1: t + 1 === n − 1 && ce }` on S1; `T` → `nb_win` +
  `tower_lattice`; `L1` / `L2` / `L0` → `nb_loggia { jr / jl / none, state }`. Fin look: `tower_band` 0..0.9 on every edge
  except loggias (continuous ochre bands). `cap: true` on balconies of the last living level.
- Ground (no shop): `R`, `D`, `S*`, `T`, `L*`, `w` → `nb_win` (grilles come from the style); `x` → `wall`; entrance
  edge → `tower_door` + `tower_entrance`.
- Attic level: every perimeter edge `tower_attic`; roof `{ type: 'flat', parapet: true }` (grid's 0.62 parapet in the
  tower style).
- `bp.draw`: machine room over the core (4.5 × 7.5 × 3 m in `style.ext`, concrete roof slab with 0.2 overhang, steel door
  on +z), at lod 0 two antenna masts (6.5 and 4.5 m, steel bars with cross arms), brick vent stacks, roof hatch.

## 9. Generator `newbuild` (family E, 2005–2026)
`defGenerator('newbuild', { use: { struct: ['BLOCK'], levels: [6, 40], depth: [10.5, 400], weight: 1 }, gen })`
- One generator covers 6–40: weight 1 keeps the Soviet 9-storey slabs dominant at 6–10, and nothing else claims more
  than 18 storeys, so it is the only choice there. Decline when no core fits (wings narrower than 5 cells).
- Skin: `stripe` (×2), `brick`, `stone`. Stripe: body `nb_white` / `nb_cream`, accent one of `nb_acc_grey` / `terra` /
  `teal` / `yellow`, ground walls `nb_acc_grey`. Brick: body `nb_brick_beige` / `nb_brick_brown`, ground `nb_stone`.
  Stone: body `nb_light`, levels 0–1 `nb_stone`. Uppercase tokens (`W`, `X`) use the accent style through the wall's
  style slot (`[i, j, axis, face, piece, style, opt]`).
- Levels: `s.levels`; `bp.base = 0.15`; level 0 h 4.5, others 3.0; `floor.set(mask)` minus stair holes.
- Ground: commercial on the front side and on side walls within 4 cells of a convex front corner (always when
  `s.shop`, else 80 %): `nb_shop`, `nb_shop_door` at t % 4 === 1; `nb_fascia` on all of them, tint per 4-cell unit
  (dark `#2b2d30` half the time, else red / green / blue / orange), sign on the t % 4 === 1 edge with a = −0.3, b = 3.3
  when t + 2 < n. Back side: `nb_win` (high window on the 4.5 m storey) on even t, `wall` on odd t; residents' entrance
  edges → `nb_door` + `nb_porch`.
- Upper-level tokens: corner token, then a repeating unit from p = 1:

| Skin | front | back | sides |
|---|---|---|---|
| stripe | `W` + `xwBBwxW` | `W` + `xwLLwxW` | `W` + `xwxW` |
| brick | `w` + `xFxwBBw` | `w` + `xwBBwxF` | `w` + `xwxF` |
| stone | `w` + `xLLxwBBw` | `w` + `xwBBwxF` | `w` + `xwx` |

  Mapping: `w` / `W` → `nb_win`; `x` / `X` → `wall` (+ `nb_ac` at u 0.35, y 0.3 on AC columns: hash < 0.55 per column, 85 %
  per level → rows of AC units); `F` → `nb_french`; `B1` → `nb_balcdoor { void: raw }` + `nb_balcony { w: 2, state, c0, c1 }`;
  `B2` → `nb_win_tall`; `L*` → `nb_loggia`. Balcony state per balcony and level: glazed 20 %, raw (unfinished, no glass,
  no railing) 8 %, else open.
- Roof: `{ type: 'flat', parapet: false }`; `bp.draw` puts `nb_parapet` (1.1 m) on every perimeter edge of the mask at
  the roof height (y = base + sum of level heights) with a corner post at every vertex where edges of both axes meet,
  and a lift overrun / stair hut box over each core (4.5 × 7.5 × 3 m in the body style, slab with overhang, door). Stone
  skin may add the decorative crown frame from the old `nbRoofEdge`.

## 10. Showcase generator (for review shots only)
`defGenerator('nbshow', { use: { struct: ['NONE'] }, gen })`: never auto-picked. Style = `s.kind` if it names a style.
16 × 4 cells, 3 levels: level 0 (4.5 m) front edges 0–3 shops + fascia with sign, 4 `nb_door` + `nb_porch`,
6 `tower_door` + `tower_entrance`, others `nb_win`; level 1 front edges: 0 `nb_win` + `tower_round { at: 'start' }`,
1 `nb_balcdoor`, 2 `nb_win` + band, 3 `nb_win` + lattice, 4 `nb_french`, 5 `nb_balcdoor` + `nb_balcony { w: 2 }`,
6 `nb_win_tall`, 7–8 `nb_loggia` joined, 9 `nb_glazed`, 10 `nb_balcdoor` + `tower_balcony { w: 2 }`, 11 `nb_win`,
12 `wall` + `nb_ac`, 13 `nb_win` + `tower_fin`, 14 `nb_balcdoor` + `nb_balcony { w: 1, rail: 'glass' }`, 15 `nb_win`;
level 2 (h 1.5) `tower_attic`. View: `kit.html?gen=nbshow&nx=16&nz=4&levels=3&kind=tower_white`.

## 11. Checks once rendering is allowed again
- `kit.html?gen=tower&nx=17&nz=14&levels=16&struct=BLOCK&kind=APT&seeds=1,2` (25 × 21 m), `nx=20&nz=12&levels=12`
  (30 × 18 m), `shape=L`, `&shop=1`; `gen=newbuild` with `nx=17&nz=11` (25 × 16 m), `nz=13` (25 × 20 m), `nx=40&nz=11`,
  `shape=L|U|O`, at levels 9, 16, 25; each at `&lod=1` and `&time=22`, plus a pavement-height camera (`cam=25,20,5,6`).
- Report lod 0 / lod 1 triangles for a 25 × 21 m 16-storey tower and a 25 × 16 m 20-storey new-build.
- Things to watch: round balcony flush at the corner (mirrored frame); loggia interior box not showing from inside
  joined loggias; stair holes vs. flights (no floor over a flight, landings connected); doubled walls where a core touches
  a facade; lod 1 per piece under 20 %; parapet corner posts; sign text only from `SIGNS`.
- Finish with `node tools/kit_build.mjs` showing no ERROR for `fam_newbuild.js`.
