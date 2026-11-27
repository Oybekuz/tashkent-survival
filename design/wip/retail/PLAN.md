# Retail on the construction grid: rewrite plan for `src/kit/fam_retail.js`

Status: not started. The file still holds the old `def`/`defFamily` parts (shop boxes, kiosks, shop rows) and loads cleanly.
Replace it in one pass: pieces, then styles, then generators; delete every old `def`/`defFamily` call at the end; keep the helpers listed in §8.

Grid facts this plan relies on (from `grid.js`):
- `CELL` = 1.5 m and `WT` = 0.25. Write `Z0 = WT/2` for the outside face.
- Edge frame: x runs 0..1.5 along the edge, y runs from 0 (the floor of the level) to `c.h`, and +z is outside.
- `c.opt` = `walls[i][6]` / `att[i][5]`.
- The assembler adds a post at every wall end and corner, at the full storey height (`e.h = L.h`). Therefore:
  - a run of walls must not end in mid-air;
  - an opening that has no geometry needs a `retail_void` piece so that the neighbouring walls continue;
  - low rails must be attachments, not walls.
- `bp.draw(g, lod)` is called at lod 0 and lod 1, never at lod 2 (the assembler draws only the shell there).

## 1. Pieces (prefix `retail_`, all `lods: 2`)

### Lod rule for every wall piece
- At lod 1, call `wallSlab` with no holes.
- Put flat glass, shutters and doors 5–12 mm in front of it.
- Draw no frames, goods or reveals.
- Target: lod 1 under 10 % of lod 0. Lod 0 target: 60–150 triangles per piece.

### Wall pieces

**`retail_front`** (`open: 'window'`): one 1.5 m cell of a recessed shopfront.
- Wall: head wall from `ht` up to `c.h`, where `ht = clamp(c.h - 1.15, 2.2, 3.35)`. Draw it with a local `headWall(g, lod, c, ht, ends)`, not `wallSlab`:
  - front face, back face and soffit;
  - jamb reveals only at run ends (`opt.ends` contains `'l'`/`'r'`; default `'lr'`, so a single piece placed by the player is closed). This avoids reveal fins at every joint between cells.
  - At ground level, a tiled threshold from z = 0 to Z0+0.03 and from −base to 0, which hides the foundation step.
- Glass: plane at `Z0 - 0.24`, faces `'Zz'`, material `glass` or `glass_lit`.
- Frames: mullions at x 0..0.04 and 1.46..1.5 (0.07 at run ends), head bar, transom at `min(ht - 0.4, 2.4)`.
- Riser panel: `opt.r` 0 / 0.45 / 0.6 high, material `opt.rm`, tint `opt.rc`.
- Goods painted 6 mm in front of the glass: `goods()` with `opt.goods` = shelves / racks / display / cafe / blind.
- Poster: drawn with chance `opt.posters`.
- Gun shops (`opt.gun`): box bars instead of `grille()`, to save triangles.
- Roller shutter:
  - box at `ht-0.3..ht`, projecting 0.14, drawn when `opt.box` or `opt.shut > 0`;
  - curtain `metal_shutter` lowered by the fraction `opt.shut`, tint `opt.sc`;
  - guides only at run ends;
  - lock when fully down;
  - goods are skipped when `shut >= 0.99`.

**`retail_front_door`** (`open: 'door'`, `door: [0.12, 1.38]`): same cell with a glazed leaf at the glass plane − 0.05.
- Leaf frame, kick plate, pull handle, a small OCHIQ / YOPIQ sign, top light above the transom.
- `opt.solid` gives a steel leaf instead (gun shops).
- `opt.hinge` `'l'`/`'r'`: two adjacent door cells read as one double door.

**Shutter variants** (named so the player can place them):
- `retail_shutter`: `retail_front` with `shut: 1`, `open: 'door'`, `door: [0, 1.5]`.
- `retail_shutter_up`: `retail_front` with `box: true`, `shut: 0`.

**`retail_service`** (`open: 'door'`, `door: [0.3, 1.3]`): back door.
- Built with `wallSlab` and a hole [0.3, 1.3] × [0, 2.1].
- Steel leaf at Z0−0.12 with two raised panels, a handle, a hood box 0.5 deep at 2.25, and a `lamp_lens` lamp under the hood.
- A concrete step down to the ground when `c.bp.base > 0.1`.

**`retail_panel`**: blank aluminium composite cladding.
- Material `retail_panel`, tinted by `opt.col`, else `style.acp`, else grey(0.6), sitting 2 cm proud of the wall.
- Interior face with `S.int`.
- At ground level, a plinth strip 0.35 m.
- Seams: a vertical joint at x = 0 and horizontal joints every ~1.5 m.
- About 12 triangles. When `!c.outside`, fall back to `wallSlab`.

**`retail_curtain`** and **`retail_curtain_door`**: curtain wall for mall atria.
- Bluish glass at Z0−0.05, faces `'Zz'`, from 0 to `c.h - sp`.
- Dark spandrel band of height `sp = min(0.9, 0.2 h)` at the top.
- Mullions at x 0..0.03 and 1.47..1.5 through the full wall depth, so they cover the slab ends of neighbouring walls.
- The door version adds a pair of sliding leaves.

**`retail_kiosk_win`** (`open: 'window'`): kiosk serving window, for storeys of `c.h` = 3.0.
- Hole [0.12, 1.38] × [0.95, `min(c.h - 0.55, 2.3)`].
- Two sashes: a fixed pane and a sliding pane 3 cm in front.
- Goods behind, a steel counter shelf 0.32 deep on brackets, optional shutter.

**`retail_bay`** (`open: 'door'`, `door: [0, 1.5]`) and **`retail_bay_up`** (`open: 'opening'`): one cell of a 3-cell (4.5 m) sectional lifting door.
- Opening height `ht = min(c.h - 0.9, 3.6)`, drawn with `headWall`, jambs only on the end cells (`opt.ends`).
- Closed: a panel at Z0−0.18 with groove lines every 0.5 m and a strip of dark windows in the third panel.
- Open: the door lies under the ceiling, as a horizontal box running inward.
- `opt.col` sets the colour. `opt.nodoor` gives the open car-wash bay; register it as **`retail_wash`**.

**`retail_arch_l`** / **`retail_arch_r`** (`open: 'opening'`): the two halves of a pointed bazaar arch. A pair makes one 3 m arch.
- The right half is the left half drawn mirrored: push `translate(CELL,0,0)·scale(-1,1,1)` (geo flips the winding when the determinant is negative).
- Pier width `pw` = 0.3; springing `ys` = `opt.ys` ?? `c.h - 2.6`.
- Left arc: centre `cx = span·CELL + 0.4`, radius `r = cx - pw`, angle from π down to `acos(-0.4/r)`, 6 segments (3 at lod 1).
- Faces:
  - front and back faces as vertical strips from the arc up to `c.h`, with world-metre uvs (`x + c.u0`, `y + c.v0`);
  - soffit quads in the order (a, d, c, b) so that they face into the opening;
  - inner face of the pier.
- Trim: green archivolt band at Z0+0.03 and an impost block.
- `opt.span = 2` gives the main gate: each half then covers 2 cells, and the cells in between get `retail_void`.

**`retail_void`** (`open: 'opening'`): draws nothing. It keeps wall runs continuous so that the assembler adds no posts.

**`retail_choy_window`**: tall timber window for the choyxona.
- Hole [0.2, 1.3] × [0.5, `min(c.h - 0.9, 2.9)`].
- Pane grid 3 × 4, a carved transom panel, frame colour from `style.frames`.

**`retail_choy_door`** (`door: [0.15, 1.35]`): double timber door with raised panels, glazed upper lights and a lattice transom.

**`retail_toy_window`**: tall window with a round head, for the to'yxona.
- Rectangular hole up to the apex.
- Corner fills fanned from the corner point at Z0 (the region is star-shaped, so a fan works).
- Soffit quads following the arc down to the glass, a keystone, an archivolt band and a sill.

**`retail_toy_door`**: tall double door with an arched fanlight.

### Attachments (`type: 'att'`, drawn at z ≥ Z0)

**`retail_fascia`**: one cell of the fascia band.
- Height: `y0 = opt.y0 ?? min(c.h - 1.04, 3.42)`, `y1 = y0 + 0.98`.
- Projection `p` = 0.2. Draw faces `'ZyY'`, plus `x`/`X` at run ends (`opt.ends`).
- On the sign cell only: backing box and sign quad over `opt.a..opt.b` (in this cell's x; the quad may run into the neighbouring cells). Sign width ≤ (y1 − y0 − 0.16) × 4.
- Top cap, light lower strip, one `lamp_lens` downlight per cell.
- `opt.lit`: the sign uses `retail_sign_lit` (see §2).

**`retail_awning`**: one cell of a striped awning.
- 4 stripes per cell, sloping from (y, Z0) to (y − 0.5, Z0 + 1.15), with a valance 0.2.
- Front bar; side cheeks and folding arms only at run ends.
- `opt.y` defaults to the fascia `y0` − 0.04.

**`retail_canopy`**: flat composite canopy, 1.2 m deep (`opt.d`), 0.16 thick, at `opt.y` (default fascia `y0` − 0.02). Downlights underneath, tie rods at run ends.

**`retail_blade`**: blade sign projecting 1.05 m on a bracket at `opt.x` (0.2), double-sided `opt.sign`.

**`retail_steps`**: steps from the floor (y = 0) down to `-c.bp.base`.
- Landing `opt.land`: 0.3 gives steps only, 1.4 gives a podium.
- `n = round(base / 0.16)` stacked boxes, each with faces Y and Z, plus `x`/`X` at run ends.
- Steel rails on the end cells when `opt.rail`.

**`retail_board`**: wall-mounted sign board at `opt.y` over `opt.a..b`. Use it on upper storeys and for the AVTOSERVIS signs over the bays.

**`retail_roofsign`**: sign standing on the roof edge at `c.h + 0.1`, with steel legs, over `opt.a..b`. Use it for kiosks, mall atria and BOZOR.

**`retail_billboard`**: large poster panel on a blank upper wall, over `opt.a..b × y0..y1`. Frame plus 3–5 `retail_gloss` blocks; lamp arms at lod 0.

**`retail_pilaster`** and **`retail_cornice`** (to'yxona):
- Pilaster: a strip 0.4 wide centred on x = 0, with base and capital.
- Cornice: three stepped boxes at the top of the storey.

**`retail_ayvon_rail`**: timber balustrade 0.9 m high, with top and bottom rails, 6 balusters and a corner post. It is an attachment so that no full-height wall posts appear (see the grid facts above).

### Materials and clutter
- Materials (`defMaterial`):
  - `retail_panel` and `retail_gloss`: keep the existing definitions.
  - Add `retail_sign_lit`: `{ canvas: 'signs', tile: 1, emissive: 'windows', emissiveCanvas: 'signs' }`, so that fascia signs glow at night. Check that its UVs match `sign`.
- Street clutter is not a piece. It goes in `bp._cl` as `{ i, j, axis, face, k, kind, u, y, z }` and is drawn by `bp.draw` at lod 0 only:
  - push a local copy of `edgeMatrix` (call it `edgeM`, same code as in `grid.js`);
  - push `translate(0, 0, Z0)`;
  - call the existing `clutter()`.

## 2. Styles (prefix `retail_`)
Custom field `acp` = the cladding tint used by `retail_panel`.

| Style | ext / tint | plinth | trim | floor | Notes |
|---|---|---|---|---|---|
| `retail_acp_white` | `retail_panel` grey(0.78) | `plaster_worn` grey(0.25), 0.35 | `metal_paint` grey(0.55) | `tiles_floor` | glassLit 0.15, grilles 0.2 |
| `retail_acp_grey` | `retail_panel` grey(0.38) | same | same | `tiles_floor` | |
| `retail_acp_dark` | `retail_panel` #3a3d42 ×1.2 | same | same | `tiles_floor` | |
| `retail_plaster_white` | `plaster_white` | #5a5c5e | `concrete` | `tiles_floor` | |
| `retail_plaster_cream` | `plaster` #dbc7a6 ×1.5 | #6b3a30 | `concrete` | `tiles_floor` | |
| `retail_brick` | `brick_yellow` | grey granite (`tiles_floor` grey) | `concrete` | `concrete` | car service and building materials |
| `retail_ochre` | `plaster` #d9b24a ×1.5 | #5a3a2a | `metal_paint` #2f6b4a (green) | `concrete` | bazaar |
| `retail_choy` | `plaster_white` | #5a6a72 | `metal_paint` #2f5f8a | `wood` | frames blue / brown timber |
| `retail_toy` | `plaster_white` | `marble` grey(0.75), 0.6 | `marble` | `marble` | frames dark brown and gold |
| `retail_mall` | `retail_panel` grey(0.7) / beige | dark grey | `metal_paint` | `marble` | |
| `retail_garage` | `plaster` cream / `brick_yellow` | grey | `concrete` | `concrete` | interior `tiles_blue` for the car wash |

Theme to style:

| Theme | Styles |
|---|---|
| groc | acp_white, acp_grey, plaster_white, plaster_cream |
| ret | acp_white, acp_dark, plaster_cream |
| food | plaster_cream, plaster_white, acp_white |
| hard | brick, plaster_cream, acp_grey |
| gun | plaster_cream, brick, acp_dark |

Themes: keep the existing `TH` table (signs, `big`, goods, clutter, awning chance, `fascia`, `bars`) and add the new atlas words:
- food: KAFE, OSHXONA, LAG'MON, SHASHLIK, SOMSA, MUZQAYMOQ;
- hard: AVTOSERVIS, SHINA, USTAXONA, AVTO QISMLAR, QURILISH MOLLARI;
- ret: DORIXONA as well;
- gun: SPORT (the atlas has no hunting word) plus paper targets and bars.

Theme from kind: GROCERY → groc, RETAIL → ret, MALL → ret, FOOD → food, HARDWARE → hard, GUNSHOP → gun.

## 3. Generators and their `use`
Every generator sets:
- shop floor `L.h` = 4.5;
- `bp.base` = 0.3–0.45;
- floors copied from the mask;
- one entrance at least on the street side (+z) and signs on the street side;
- stairs when `levels > 1`;
- rooms reachable (§6);
- `return null` when the footprint does not suit.

| Generator | use | Notes |
|---|---|---|
| `retail_kiosk` | struct SMALL, PUBLIC; kinds GROCERY RETAIL FOOD HARDWARE GUNSHOP; levels [1,2]; area [0, 48]; weight 4 | always 1 level, h 3.0, base 0.15, style acp |
| `retail_shop` | struct PUBLIC; kinds GROCERY RETAIL HARDWARE; levels [1,3]; area [36, 2500]; weight 3 | 1–3 units, unit width 4–6 cells |
| `retail_supermarket` | PUBLIC; GROCERY RETAIL; levels [1,3]; area [500, 6000]; weight 3 | one unit, SUPERMARKET, posters, double doors, roofsign |
| `retail_row` | PUBLIC; RETAIL GROCERY FOOD HARDWARE GUNSHOP MALL; levels [1,5]; area [60, 8000]; depth [6, 26]; weight 2 | units of 4 cells; return null if length < 1.4 × depth |
| `retail_mall` | PUBLIC; MALL RETAIL GROCERY; levels [1,6]; area [1500, 60000]; weight 3 (MALL is served by mall and row only) | all levels 4.5 m |
| `retail_cafe` | PUBLIC; FOOD; levels [1,3]; area [40, 1500]; weight 2 | shop core with theme food; tables and umbrellas |
| `retail_choyxona` | PUBLIC; FOOD; levels [1,2]; area [60, 1500]; weight 2 | ayvon veranda |
| `retail_toyxona` | PUBLIC; FOOD; levels [1,3]; area [500, 6000]; weight 3 | portico, hall h 6.0 |
| `retail_autoservis` | PUBLIC INDUSTRIAL SMALL; HARDWARE; levels [1,2]; area [40, 3000]; weight 2 | lifting-door bays |
| `retail_moyka` | same; weight 1 | open wash bays |
| `retail_bazaar` | PUBLIC INDUSTRIAL CANOPY; GROCERY; levels [1,3]; area [1500, 200000]; weight 4 | gate arcade and sheds |
| `retail_shed` | PUBLIC CANOPY INDUSTRIAL; GROCERY; levels [1,2]; area [100, 20000]; weight 1 | sheds only |
| `retail_fuel` | (any struct); FUEL; levels [1,2]; area [20, 5000]; weight 5 | |
| `retail_gunshop` | PUBLIC SMALL; GUNSHOP; levels [1,3]; area [30, 2000]; weight 5 | shop core forced to theme gun |

That is fourteen registrations from ten generator bodies. The shared shop core serves shop, supermarket, row, cafe and gunshop.

### Shop core (`shopGen(s, o)`, options `unitW`, `th`, `signs`, `maxLevels`, …)
1. **Style and storeys.** Pick the style from the theme. Level 0 h = 4.5, upper storeys 3.0.
2. **Ground walls.** See §4 for the street front.
   - Side edges: `retail_panel` on acp styles, else `wall` / `win_small`.
   - Corner wrap: when `U.wrap`, the side edge of the frontmost cell of a unit's end column becomes `retail_front`, with a fascia that has no sign.
   - Back edges that are clear to the back: one `retail_service` per unit; the rest `wall`, or `win_small` with 30 % chance.
   - Courtyard edges: `wall` / `win`.
3. **Ground attachments.**
   - Fascia on every unit cell, with the sign on the centre cell spanning the unit.
   - Awning or canopy (per unit).
   - Steps: `retail_steps` with `land` 1.4 along the whole front when base ≥ 0.3 (podium), else `land` 0.3 at the door cells only.
   - Optional blade sign.
   - Core `ac` (`opt.y` 2.4) on side and back walls.
   - Clutter beside the doors, standing on the podium or on the pavement.
4. **Upper storeys.**
   - Front: per building, one of `win_band` everywhere; `win` alternating with `wall`; or `retail_panel` with `win_band`.
   - Side and back: `win` / `wall`.
   - `retail_board` sign boards on level 1.
   - `partition(L, nx, nz, L.floor, R, { span: 4 })` from `grid_base`.
   - Rooftop units: AC boxes and vents drawn by `bp.draw` at the roof height.
5. **Roof.** Flat with parapet.

### Kiosk
- Front cells: `retail_kiosk_win`. Runs of 3 cells or more get one `retail_front_door`; otherwise `retail_service` goes on the right side edge of the frontmost cell.
- Side and back: `retail_panel`.
- `retail_roofsign` spanning the front; optional `retail_awning` at y 2.55, d 0.8.
- Roof: flat, no parapet. `bp.draw` adds a canopy slab overhanging 0.6 at the front and 0.15 elsewhere.
- Food kiosks: menu board, gas bottle, table with umbrella.

### Mall
- **Atrium bays.** One atrium of 4 cells at the centre of each front run of 12 cells or more, plus one every ~30 cells. Atrium columns get `retail_curtain` on every level, with `retail_curtain_door` on the 2 centre cells at ground level.
- **Atrium entrance.** Deep `retail_canopy` (d 2.5), and `retail_roofsign` on the top level.
- **Ground floor.**
  - Other front cells: shop units of 4 cells, as in the shop core.
  - Upper front: `retail_panel`, with a `retail_billboard` over 4 cells every ~6 cells, alternating per level.
  - Sides: front-corner units, then panels.
  - Back: `retail_service`, plus 2-cell `retail_shutter` loading doors.
  - Interior: front unit strip 4 cells deep, each unit with an `opening` onto the hall; service strip 3 cells deep at the back; open hall in between.
- **Upper floors.**
  - Floor cleared over the atrium cells within 4 cells of the front (a void).
  - Units along the front strip, each with an `opening`.
  - Service strip at the back.
  - Stairs every ~14 cells.
- **Rooftop.** AC units and a skylight box.

### Choyxona
- **Veranda (ayvon).**
  - Depth `dv` = 2 cells when nz ≥ 6, else 1; only in columns whose depth is at least dv + 2.
  - Veranda cells are part of the floor but have no walls.
  - Hall = mask minus veranda. Walls go on the perimeter of the hall.
  - The edges between hall and veranda get face +1, with `retail_choy_door` in the centre and `retail_choy_window` elsewhere.
  - Rail and steps: `retail_ayvon_rail` (attachment) on the veranda front and sides, except 2 entrance cells, which get `retail_steps`.
  - Base 0.45.
- **Posts and beam** (`bp.draw`): carved timber posts at the veranda front vertices every 2 cells and at the ends.
  - Each post: base bulb (lathe), octagonal shaft (`cyl` with 8 segments), and a flared capital made of stacked boxes.
  - Height: all levels.
  - Beam along the front.
  - Sign board hung at the centre: CHOYXONA / OSHXONA / LAG'MON / SHASHLIK.
- **Veranda furniture.** Tapchans (2.2 × 1.4 × 0.45 timber platform, low rail on 3 sides, red carpet, low table) on the veranda when dv = 2. A mangal grill at one side.
- **Two levels.** Level 1 covers the full mask; the veranda part becomes a gallery with rails, and the posts run through both storeys.
- **Interior.** Kitchen strip of 2 cells at the back of the hall with a door; split into 2 rooms when nx > 10.
- **Roof.** Hip in 70 % of cases (pitch 0.3, tint green / blue / red), else flat.

### To'yxona
- Ground hall h = 6.0, upper storeys 4.5, base 0.6, style `retail_toy`.
- **Portico.** Recessed inside the footprint: the front 2 cells of the 4–6 centre columns form an open loggia.
  - `bp.draw`: round columns (lathe base and capital) at the front vertices, running through all levels.
  - Entablature, pediment and a dark sign box TO'YXONA with a gold frame.
  - `retail_steps` across the portico, `land` 0.3.
- **Hall walls.**
  - Front: `retail_toy_window`, with `retail_toy_door` on 2 cells at the back of the portico.
  - `retail_pilaster` on every second cell boundary; `retail_cornice` on the top level.
  - Sides: windows.
  - Back: `retail_service` and `win_small`.
- **Interior.** Main hall, a kitchen strip of 3 cells at the back with doors, stairs.
- **Roof.** Flat with parapet.

### Autoservis and car wash
- h 4.5, base 0.08, style `retail_garage`.
- **Front.** Each front run is split into bays of 3 cells:
  - car service: `retail_bay` or `retail_bay_up` (50 / 50), `opt.part` 0/1/2, `ends`;
  - car wash: `retail_wash`.
  - A leftover of 1–2 cells becomes the office (`retail_front_door` + `win`), or an AVTO QISMLAR shop.
- **Signs.** `retail_board` above each bay: AVTOSERVIS, SHINA, AVTO QISMLAR, USTAXONA; MOYKA for the car wash.
- **Rooms.** Bays are units: walls with face 0 between them, a back strip of rooms with doors to each bay when the depth is 8 cells or more.
- **Inside the bays** (`bp.draw`): car lift posts and arms, oil stain, red tool cabinet. Car wash: wet floor, hose and pressure washer.
- **Outside** (`bp.draw`): tyre stacks, half-buried tyres as kerb markers, a gravel apron 2.5 m deep in front.

### Bazaar
- **Gate strip.** Depth `dg` = 4 cells at the front of each column, style `retail_ochre`, level 0 h 6.0.
  - When the maximum depth is under 9 cells, the whole mask is the gate building.
- **Gallery row.** The front row of the gate strip.
  - Street edges: arch pairs (`retail_arch_l` / `retail_arch_r`), built segment by segment around the passage. An odd cell left over → `wall`.
- **Main passage.** 2 or 4 centre columns through the whole strip.
  - Front and back edges: span-2 big arch with `retail_void` on the cells between, or a normal pair when 2 columns wide.
  - For edges facing −z, take the cells in descending i, because the local x is reversed.
  - Side walls of the passage: `wall`, face 0.
- **Shops behind the gallery.** Units of 2–3 cells.
  - On the gallery / shop edge (face +1): `retail_front` / `retail_front_door`, with the fascia `y0` capped at 3.42.
  - Unit walls with face 0.
  - Toward the market (face −1): `retail_service` and `wall`.
- **Gate upper storey.** When `levels ≥ 2`: level 1 h 3.0 over all gate cells, `win` / `wall`, `partition()`, and a large BOZOR `retail_board` over the gate. When `levels = 1`: BOZOR as a `retail_roofsign`, and `bp.roofMask` = gate cells.
- **Sheds** (mask minus gate cells): floored, no walls, roof drawn by `bp.draw`.
  - Split the `rects()` into sheds at most 10 cells deep, with aisles of 2 cells.
  - Posts every 4 cells along both long edges (and the middle when deeper than 8 cells), triangular steel trusses, 3 purlins.
  - Gable sheet roof: eave 5.5 m, ridge +1.5 m, blue / green / galvanised.
  - Two counter rows per shed (1 × 1 m, breaks every 6 cells) with produce boxes.
  - Lod 1: roofs and 4-segment posts only.

### Market shed
Sheds over the whole mask. Roof `none`, everything in `bp.draw`, 1 level.

### Fuel station
- **When area ≥ 120 m², nx ≥ 6 and nz ≥ 7:**
  - Shop: a block of `clamp(nx/2, 4, 10)` columns × `clamp(0.35 nz, 3, 5)` rows at the back. Analyse that sub-mask on its own and dress it like a small shop:
    - front toward the canopy;
    - fascia KASSA / 24 SOAT / BENZIN / METAN;
    - panel sides and back, `retail_service` at the back;
    - floor and `roofMask` = shop cells.
  - The rest of the footprint is the forecourt.
- **Forecourt** (`bp.draw`):
  - Concrete pad and canopy box over the largest rectangle: fascia 0.9 m at 5.0 m clear, lamp panels underneath, square clad columns at the islands.
  - Islands in rows across z every ~6 m, every ~8 m along x: curb 3.6 × 1.0 × 0.2, two dispensers with screens and hoses, yellow bollards.
  - METAN look: green / white fascia, concrete blast walls 2 m high between lanes, cylinder rack and yellow pipes.
  - Price pylon at the front corner, 7 m tall: BENZIN / METAN sign on both faces, 3 price rows with small `lamp_lens` digits.
  - Fictional colour schemes only: green / white, blue / yellow, red / white, orange / dark grey.
- **Otherwise:** the whole mask is a fuel kiosk shop, plus a small canopy, one island and a pylon in front.

## 4. Street-front runs and units
`analyse(s)` returns `{ at, jf, jb, runs, edges, area }`, where `at(i, j)` returns 0 or 1 (never `false`, so that `a !== b` compares correctly).
- `jf[i]` / `jb[i]` = frontmost / backmost cell of column i, or −1 when the column is empty.
- Edge loops are the same as `perimeter()`. Each edge is tagged:
  - `'front'`: axis 0, face +1, and `j - 1 === jf[i]` (clear line to the street, so courtyard edges never get shopfronts);
  - `'back'`: axis 0, face −1, and `j === jb[i]`;
  - `'innerf'` / `'innerb'`: other axis-0 edges (courtyards);
  - `'left'` / `'right'`: axis-1 edges.
- Runs: consecutive columns with the same `jf`, giving `{ j: jf + 1, i0, i1 }`. A step in `jf` starts a new run, so L, T, U and H masks all work.
- Units: per run, `k = max(1, round(n / unitW))` units, widths spread evenly.
- `unitProps(R, T, U, o)` sets, per unit:
  - sign (`big` list when the unit is 7 cells or wider);
  - fascia colour (60 % the sign's own colour, via `signCol`);
  - door cells: 1 door, or 2 centred doors when the unit is 8 cells or wider;
  - shutter state: 12 % closed (all cells `retail_shutter`, which still counts as a door), 16 % half, otherwise up; plus `box` (shutter box drawn with the shutter up);
  - shared cell options `U.cell` (goods, lit, glass tint, frame colour, riser height / material / colour, shutter colour, posters, cloth, gun);
  - awning or canopy, blade sign, corner wrap left / right.
- Each front cell gets `opt = { ...U.cell, ends }`, with `'l'` on the first cell of the unit and `'r'` on the last.

## 5. Sales and back rooms (ground floor)
- Each unit owns the columns i0..i1 (every column with cells belongs to exactly one run, hence to one unit).
- Back depth `db`:
  - 0 when the unit's maximum column depth is under 6 cells;
  - otherwise `clamp(round(0.3 × depth), 2, 5)`.
- Sales depth `dS = maxDepth - db`. A cell is a back cell when `jf[i] - j >= dS`.
- Back zone wider than 5 columns: split it every 4 columns into sub-rooms.
- Zone id = (unit, sales | back sub-room).
- Every interior edge (both cells inside) between different zones gets a `wall` with face 0. This follows any outline, including steps.
- Doors: one `door` near the middle of each sales ↔ back-sub-room boundary of the same unit. There are no doors between units.

## 6. Stairs and door-reachability check
**Stairs.** Use our own `stairsAt(bp, i, j)` instead of `addStairs` (whose column choice can land in a bazaar passage):
- for each level k below the top, push `[i, j, 1]`;
- clear the floor of level k+1 at (i, j..j+2);
- remove the face-0 walls that cross those cells on levels k and k+1, with the same filter as `addStairs`.

`findStair(mask, nx, nz, prefCols)`:
- go through the preferred columns (inside a unit, not a passage);
- take the lowest j with 3 cells inside, and preferably a 4th cell as landing;
- place one stair per ~12–14 cells of frontage.

**Reachability.** `connect(L, nx, nz, sources)`:
1. Flood-fill regions over the floor cells. An edge can be crossed when it has no wall, or its piece has `open` = `'door'` or `'opening'`, or `blocks === false`. Look walls up through a map keyed `"i,j,axis"`.
2. Reached regions:
   - ground floor: regions that touch the outside through a passable edge;
   - upper floors: regions holding floor cells next to the stair-hole cells.
3. While a region is unreached:
   - turn an interior `wall` (face 0) between it and a reached region into `door`;
   - if there is none, and on the ground floor, turn one of its outside edges into `retail_service`;
   - if neither exists, connect it to any neighbouring region.
4. Run it on every level after the stairs are placed.

## 7. Checks still to do after writing
- Masks: tiny (1×1, 2×2, 3×2), rect, L, T, U, H, O and deep (e.g. 10×40).
- Storeys 1–5; lod 0 and lod 1; day and `&time=22`. At least three review rounds per generator.
  - Viewer URL: `kit.html?gen=retail_shop&nx=13&nz=9&levels=2&struct=PUBLIC&kind=GROCERY&seeds=1,2&shape=L`.
- Budgets:
  - wall pieces 60–150 triangles at lod 0, under 20 % at lod 1;
  - 20 × 14 m shop about 5 k triangles;
  - 60 × 40 m supermarket about 12–15 k;
  - mall 150 × 80 m × 4 storeys about 55 k (that is over the README's 45 k for a 60 m block, so thin out its upper units if needed).
- `node tools/kit_build.mjs` must show no ERROR. Screenshots go to `design/kitshots/retail/`.

## 8. Existing helpers to reuse (in the current `fam_retail.js`)
- **Keep as they are:**
  - `grey`, `mul`, `signCol`, `sign`, `fv`, `fh`, `seams`, `tyreStack`, `clutter` (facade space: push `translate(0, 0, Z0)` in the edge frame), `goods`, `poster`;
  - the palettes `FASCIA`, `FRAMES`, `SHUT`, `AWN`, `GOODS`, `TOOLS`, `DOORS`, `TILE_*`, `PLINTH`;
  - `SI` (word → atlas index), `TH`, and both `defMaterial` calls.
- **Port into pieces:**
  - `shopfront` → `retail_front` / `retail_front_door`;
  - `fascia` → `retail_fascia`;
  - `awning` → `retail_awning`;
  - the unit canopy and blade code in `unit` → `retail_canopy` / `retail_blade`;
  - `steps` / `podium` → `retail_steps`;
  - the door part of `backWall` → `retail_service`;
  - the kiosk window code in `kiosk` → `retail_kiosk_win`;
  - the rooftop units in `flatRoof` → `bp.draw` rooftop helper.
- **The unit planning in `planFront`** becomes `unitProps`.
- **Delete:** `face`, `SIDE`, `on`, `frontWall`, `backWall`, `sideWall`, `flatRoof`, `planShop`, `shopBox`, `planKiosk`, `kiosk`, `planRow`, `rowGround`, `rowUpper`, `rowEnd`, `unitDoors`, `backDoorU`, and every `def`/`defFamily` call.
- **From the grid:**
  - `grid.js`: `CELL`, `WT`, `PIECES`, `defPiece`, `defStyle`, `defGenerator`, `newBlueprint`, `wallSlab`, `glaze`, `rects`;
  - `grid_base.js`: `partition`;
  - `bld.js`: `grille`, `acUnit`.
