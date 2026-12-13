# Mahalla plots on the construction grid — implementation plan for `src/kit/fam_house.js`

Status: design complete, **no code written yet** (`fam_house.js` is still the 2-line stub). Spec sources:
`design/research/mahalla/NOTES.md` sections 3, 4, 7.1, 7.2, 8 (read the photos it names) and `src/kit/README.md`
"Construction grid". All names below use the family prefix `house_`. Everything random derives from `RNG(seed)`.

---------------------------------------------------------------------------------------------------------------------

## 0. Framework facts this plan relies on (grid.js as of the last read + coordinator messages)

- Cell 1.5 m, storey 3.0 m, wall thickness WT 0.25, wall centred on the edge, outside at local z = +WT/2.
- Edge frame: x 0..1.5 along the edge, y from the level floor (level 0 floor = `bp.base`), +z = outside.
  Axis 0 edge `[i, j, 0]` runs +x from vertex (i, j); axis 1 `[i, j, 1]` runs +z. face +1 = outside on the positive side.
- **Wall height** now = `(opt && opt.h) ?? P.h ?? L.h`, passed as `c.h` and used for the post (post takes the tallest wall at
  the vertex). So every yard / gate entry carries `opt.h` (local height = world height − base, see 6.1).
- **Multi-cell pieces**: `meta.cells: N` covers N edges, placed on the first edge, runs +i (axis 0) or +j (axis 1) for either
  face, drawn x 0..N·1.5, `c.cells` = N, no posts inside the span, one collision segment, door record at middle of `meta.door`.
  No filler pieces needed.
- Assembler: level-0 floor slabs + foundation block (`S0.plinth`, −0.6 → base) under all level-0 floor cells; posts at corners /
  T-junctions; interiors (face 0) skipped at lod ≥ 1; `bp.roof` drawn over `bp.roofMask` at lod 0/1 **and** by the lod-2 shell;
  `bp.draw(g, lod)` is called after the roof at lod 0/1 only (not at lod 2).
- The grid is centred on the plot by the world: plot frame x = gridX − nx·1.5/2, z = gridZ − nz·1.5/2; +z (row nz−1) = lane.

---------------------------------------------------------------------------------------------------------------------

## 1. Public API

```js
export const ARCHETYPES = ['O1','O2','O3','O4','O5','O6','G1','G2','G3','G4','G5','G6','G7','G8','W1','W2','W3','W4','W5'];
export function planPlot(p)        // pure: p -> plan (layout, colours, gate, roofs, objects, trees). Shared by everything below.
export function plotBlueprint(p)   // plan -> blueprint (newBlueprint + walls + att + stairs + draw + trees)
export function plotTreeSpots(p)   // [[x, z, kind]] in the PLOT frame (origin = plot centre), kind 'fruit'|'big'|'thuja'|'vine'
export function plot(g, lod, p)    // old API kept: assemble(g, plotBlueprint(p), lod) shifted so the plot centre is the origin
defGenerator('plot', { use: { struct: ['PLOT'] }, gen(spec) })
//   spec = { struct:'PLOT', nx, nz, mask, seed, plot: { arch, W, D, left, right, rear, narrow, gas, verge, mt? } }
//   If spec.plot is missing (viewer: kit.html?gen=plot&nx=..&nz=..&kind=O1&seeds=1,2,3): arch = spec.kind if it is an
//   archetype id, else drawn from the seed; W = nx·1.5, D = nz·1.5, left = right = rear = true, gas = 1, verge = 0.
//   Generator returns bp with bp.trees in GRID frame ([x, z, kind], origin at vertex (0,0)).
```
Also a viewing generator `house_gallery` (use: { struct: ['NONE'] }) that lines every `house_*` piece up in one style
(`?gen=house_gallery&kind=<style>`).

Clamp, never throw: W 6–25 → nx = clamp(round(W/1.5), 4, 17); D 10–50 → nz = clamp(round(D/1.5), 7, 33); unknown arch → G1;
every rect clamped to the grid; skip a body whose rect is empty or overlaps an existing body. Wrap the archetype layout in a
try/catch that falls back to an O6-style walled yard with one shed (so plot() never fails); test with a Node loop over all
19 archetypes × W 6–25 × D 10–50 × random flags.

---------------------------------------------------------------------------------------------------------------------

## 2. plan(p) structure

```js
plan = {
  arch, mt,                 // mahalla type 'old' | 'grid' | 'fringe' | 'rebuilt' (p.mt overrides; default from arch, see 3)
  nx, nz, W, D, seed, R,    // R = RNG(seed)
  flip,                     // canonical layout has the gate at the LEFT (low i); flip mirrors i -> nx-1-i at the end
  base,                     // level-0 floor height above the lane (0.2–0.35 old, 0.3–0.5 grid, 0.6–0.9 W2/W1 granite plinth)
  yardY,                    // courtyard surface height (0.06–0.12: courtyard slightly above the lane, below the house floor)
  left, right, rear,        // party flags after flipping (left = -x side seen from the lane)
  narrow, gas, verge,
  bodies: [{                // all built volumes, rectangles in cells, exclusive ends
    r: [i0, j0, i1, j1], lv: 1 | 2, role: 'street'|'main'|'wing'|'shed'|'shop'|'garage'|'lean',
    style,                  // style name for its walls
    roof: { t: 'mono'|'gable'|'hip'|'none'|'rafters', dir: '+z'|'-z'|'+x'|'-x' (mono fall), mat, tint, pitch,
            rafters (exposed rafter ends on lane eave), gutter, extras: { flue, chimney, dish, aerial, dormer } },
    lane: 'blind'|'win'|'upper'|'many'|'shop'|'garage2',   // lane-face mode for its lane edges
    ayvon: '+z'|'-z'|'+x'|'-x'|null,                        // side with a timber-post veranda
    overhang: bool          // O3 upper floor on beam ends
  }],
  gate: { kind: 'metal'|'wood'|'forged'|'sheet'|'plank'|'garage'|'ped', i0, n, house (in a house wall), w, h, col,
          canopy: null|'mono'|'fret'|'gatehouse', transom, lion, lanterns, wicket: i|null },
  sideGate: { side: 'left'|'right', j, kind: 'ped'|'metal' } | null,
  front: { kind: 'wall'|'fence'|'sheet'|'none', h, top, style },   // lane treatment for yard cells
  sideWall: { h, top, style }, rearWall: { h, top, style },
  yard: { surface: 'paver'|'conc'|'soil'|'lawn', zones: [...] },  // per-cell surface
  objects: [{ k: 'topchan'|'tandoor'|'tank'|'trellis'|'beds'|'laundry'|'pool'|'carport'|'planter', r|x,z, ... }],
  trees: [[x, z, kind]],    // grid frame
  num,                      // house number 1–140
}
```
Pipeline: `planPlot` (layout in canonical orientation, then flip) → `plotBlueprint` builds:
1. `own` = Int16Array nx·nz (−1 yard, else body index); `own1` = lv-2 bodies only.
2. Level 0 floor = all body cells; level 1 floor = lv-2 cells minus stair cells.
3. Walls by walking every edge (section 6), gate/side gate pieces, partitions, stairs.
4. Attachments: gas run + portal, meter, plate, AC, ayvon, canopy / gate-house, overhang, pilasters, vents.
5. `bp.draw`: all wing roofs, courtyard surface, courtyard objects; `bp.trees`.

---------------------------------------------------------------------------------------------------------------------

## 3. Mahalla type and archetype → defaults

| arch | mt default | notes |
|---|---|---|
| O1–O6 | old | |
| G1, G2, G3, G4, G5, G8 | grid, 25 % fringe treatment by seed (unless p.mt) | fringe → raw block / sheet walls, earth yards, vegetable beds |
| G6, G7 | fringe | |
| W1–W5 | rebuilt | |

Interpretation: p has no mahalla-type field; optional `p.mt` overrides.

---------------------------------------------------------------------------------------------------------------------

## 4. Per-archetype layouts (canonical: gate at the left end of the lane; d = wing depth in cells)

Cells: i 0..nx−1 (left→right), j 0..nz−1 (rear→lane). `B(i0,j0,i1,j1,{...})` adds a body.
Gate width gw = 2 cells (forged 3; ped door 1). `p.narrow` → every archetype gets a ped door instead of a vehicle gate.

**O1 Hovli ring, limewashed mud** (12–16 × 15–20; nx 8–11, nz 10–13). d = 3 (4 if nz ≥ 13 at 40 %).
- street wing `B(gw, nz−d, nx, nz)` lv1, role street, lane 'blind' (10 % one tiny high shutter window), roof mono falling to
  the lane (+z) 60 % else gable, rafters on the lane eave (ov 0.5–0.8).
- rear (main) wing `B(0, 0, nx, d)` roof mono falling to the courtyard (+z) 70 % / gable 30 %, ayvon on +z 60 %.
- right side wing `B(nx−d, d, nx, nz−d)` if nx ≥ 7 and nz − 2d ≥ 3, mono falling to −x.
- left wing (ring 56 %, only if nx ≥ 9) `B(0, d, d, nz−d−1)` mono falling to +x; row nz−d−1 stays open so the entry cells
  (0..gw−1, nz−d..nz−1) connect to the courtyard.
- style: limewash white 60 / pink 25 / clay 15; no plinth or 0.5 m grey cement plinth; gate plain metal 2.2–2.4 × 2.2,
  canopy 45 %; colours pale-blue / turquoise mostly. Yard surface paved 90 %. One 'big' tree centred in the courtyard, 70 %.
**O2 re-rendered**: layout as O1. Style: painted render (cream/white/salmon/pale blue/ochre/terracotta/lilac) with plinth band
  0.5–0.9 (maroon paint / blue / grey-blue / ceramic tiles) 55 %, cement 25 %. Roofs slate 60 %, red or galvanised 40 %, gutter +
  downpipe 30 %. Gate metal 70 % (white/black/grey) / carved wood 30 %.
**O3 old 2-storey with upper room** (10–14 × 15–20): street wing lv2 (L or U: right side wing always, rear wing 50 %).
  Lane: ground blind, upper 1–2 small openings 0.6 × 1.0 with shutters. 20 %: upper floor overhanging 0.6–0.8 on round beam
  ends (`house_overhang` attachments on the level-1 lane edges, upper lane pieces blind behind the skin). Roof mono/gable slate,
  eave 0.8–1.0. Gate plank or plain metal 2.2–3.0 × 2.0, or ped door 25 %. Limewash or ochre clay; timber brown / pale blue.
  Stairs: inside the street wing at its right end, along x (dir 2 = −x, cells i1−1..i1−3, arrival i1−4; needs length ≥ 4).
**O4 new infill 2–2.5 storeys** (10–15 × 15–20, 85–90 % built): block `B(0, 3, nx, nz)` lv2 (light well = rear 3 rows), rear
  1-storey shed over half the well width 50 %. Lane: ground blind except the garage gate in the facade (`house_gate_metal`
  house:true, 2 cells at i 0, dark) + `house_ped` black door at i 2; upper floor windows 2.0 × 1.6 wide ('wide') with black box
  grilles; ceramic tile plinth 0.8. Roof hip/gable galvanised or dark-grey. Lilac-grey / beige / white render. Partitions:
  garage room = cells 0..1 × first 4 rows.
**O5 dead-end micro-house** (6–10 × 10–14; nx 4–6, nz 7–9): L: street wing `B(1, nz−3, nx, nz)`, side wing
  `B(nx−3, 2, nx, nz−3)` (skip if < 2 rows); yard ≈ 3 × 5 m. Ped door only, at i 0. Finishes as O1/O2. Mono slate.
**O6 open yard / fenced gap**: shed `B(nx−3, 0, nx, 2 or 3)` mono falling +z; lane = corrugated sheet fence 2 m (blue/grey,
  60 %) or bare clay wall 2.2 (40 %); sheet gate 2.5 × 2.0; earth yard; one 'big' or 'fruit' tree 50 %.

**G1 Soviet standard house** (13–15 × 28–30; nx 9–10, nz 19–20).
- body bw = clamp(nx−3, 5, 7) (gate strip ≥ 2 cells), bd = bw + 1 (60 %, so the ridge runs along z and the gable faces the
  lane) else bw; setback sb = verge ≥ 2 ? 0 : 1–2 cells. `main = B(nx−bw, nz−sb−bd, nx, nz−sb)` gable 65 % / hip 35 %.
- rear L wing `B(nx−3, jb−L, nx, jb)` (jb = body back, L 6–9 cells) mono falling −x (or gable), ayvon 40 % on −x.
- garage 10 % (only if sb = 0): `B(0, nz−4, 2, nz)` role garage with `house_garage` on the lane; otherwise gate in the 2–3
  cell strip at i 0 (wooden panelled 50 % / plain metal 40 %), a 3rd strip cell = yard wall.
- lane: body 'win' — 2–4 windows 1.0 × 1.4 sill 1.1 on alternate cells, surrounds 30 %, grilles 50 % (box black or diamond
  white); set-back → forged fence 0.9 on a kerb in front of the body, yard wall 2.4 around the gate.
- left side of body (faces the drive) windows + front door; shed in a rear corner 50 %; garden at the rear (earth, 2–5 fruit
  trees); render cream / yellow / white / pale blue / grey; frames brown 60 / white 30 / green 10.
**G2 courtyard house behind a blind wall** (13–18 × 28–32): lane = perimeter wall 2.4 (cream/salmon/grey render or cement),
  top sheet / tile / lean-to; arched grille vents near the top 15 %. Carved wooden gate 2.6–3.0 × 2.4 recessed 0.5 at i 0,
  gate-house roof 10 %, canopy 15 %. Lean-to outbuilding against the lane wall `B(gw+1, nz−2, gw+1+3..5, nz)` role 'lean',
  its lane wall in the yard style, mono falling to the courtyard. Main wing at the back `B(0, jr, nx, jr+4)` (jr 2–5 rows of
  garden behind) gable, ayvon 40 %; right side wing `B(nx−3, jr+4, nx, nz−2−(1..3))` mono; U variant 40 %: short left wing.
**G3 large family ring** (18–22 × 30–35; nx 12–15, nz 20–23): street wing `B(gw, nz−3, nx, nz)` lane 'win' sparse (1 small
  window per 3 cells) or as G1; right wing `B(nx−4, jr+4, nx, nz−3)`; main rear wing `B(0, jr, nx, jr+4)` 4 deep with ayvon;
  left wing 35 % `B(0, jr+5, 3, nz−4)`; garden behind (jr 3–6) with 1–2 sheds; trellis in the courtyard; roofs mixed slate /
  galvanised / pink sheet, 5–8 pieces (each wing 50 % different material). Gate wooden or metal 2.6–3.0 × 2.4.
**G4 subdivided strip** (6–10 × 28–30; nx 4–7): bar `B(nx−3, nz−L, nx, nz)` L = min(nz−2, 13–17), gable with ridge along z
  (gable end on the lane, 1 window in the gable wall); passage-yard i 0..nx−4; plain metal gate 2 cells if nx−3 ≥ 2 else ped
  door. Every strip a different colour / roof material (follows from the seed).
**G5 grey self-build 1.5–2 storeys** (13–16 × 28–32): block bw = min(nx−3, 8) (≥ 6), bd 8–10, lv2; on the lane line 60 %,
  else set back 2–3 cells behind a 1.8 m wall + garden. Unpainted grey cement render, few windows, stone-strip plinth 30 %.
  Forged 4-leaf gate (3 cells, 4.0–4.5 × 2.6) at i 0 + separate wicket `house_ped` (forged look) if a cell is left, else metal
  2 cells. Roof gable dark-grey or red profiled with a louvred dormer (drawn in bp.draw).
**G6 long bar on an orchard strip** (12–15 × 40–50): bar `B(nx−3 or nx−4, nz−sb−L, nx, nz−sb)` L 13–23, sb 0–1, gable ridge
  along z (gable end on the lane, 1 window); garden strip on the left with vegetable beds (30 %+) and fruit trees; lane wall raw
  block or render 1.5–2.0 (top raw, stepped); plain metal gate 2.5 × 2.0–2.4, blue or brown.
**G7 raw shell / unfinished**: block bw 7–8, bd 8–9, sb 1–3, lv1 60 % / lv2 40 %; raw block over raw brick (style
  `house_brickblock`: block above, raw brick plinth to 1.2 m); windows as empty openings (`house_win` opt.empty, no glass);
  roof 50 % grey sheet on exposed rafters (no soffit), 50 % none (open room grid, wall tops visible). Lane wall raw block
  1.5–2.0, stepped tops (± 0.2 per cell); sheet gate 1.6–2.5 × 2.0 blue; earth yard, building rubble optional.
**G8 house with shop or garage on the lane**: G1 with sb = 3; 50 % shop box `B(nx−2, nz−3, nx, nz)` role shop (lane piece
  `house_shop`, mono sheet roof, fascia black or green, sign from the atlas: OZIQ-OVQAT / NON / MEVA-SABZAVOT / XO'JALIK
  MOLLARI / SARTAROSH / 24 SOAT); 50 % garage row `B(nx−4, nz−3, nx, nz)` with two `house_garage` (2 cells each). Rest of the
  frontage: fence + gate as G1.

**W1 rebuilt 2-storey, facing brick** (12–18 × 30–35): compact block bw = min(nx−0..2, 7–9), bd 8–11, lv2 (+ steep attic
  roof), set back 2–4 cells behind a forged fence 1.0 on a granite kerb (`house_fence`), lawn + paved drive. Garage gate in
  the facade (`house_gate_forged` or `house_gate_wood` with house:true, 2–3 cells at i 0, dark metal or wood-look
  2.6–3.5 × 2.6–3.0), fence opening in front of it = `house_fencegate` (low forged double gate, 2 cells). Yellow/cream brick
  with bands or red-brown brick with cream quoins, stone window surrounds, granite plinth 0.8–1.0, cornice. Roof hip or
  multi-gable metal tile maroon / brown / dark grey. Windows 4–6 per floor 1.2 × 1.6–1.8, forged grilles 30 %.
**W2 white classical villa** (15–20 × 30–35): as W1 with white/cream render, pilasters (`house_pilaster`) on alternate lane
  edges, moulded surrounds + keystones, arched heads 40 %, small forged balcony on level 1 20 % (`house_balc`), grey granite
  plinth 1.0 with basement vents (`house_bvent`), base 0.8, hip roof + front pediment gable (dark brown or anthracite metal
  tile), ornate dark garage gate 3.5 × 2.8 in the facade, front lawn 3–6 m, thuja tree spots along the fence.
**W3 compound behind a decorated wall** (18–25 × 30–35; nx 12–17): lane wall 3.0–3.5 rusticated (`house_rustic`), dentil
  cornice + metal cap, blind arched niches every 3 m (alternate cells); black forged double gate 3.2 × 3.0 (3 cells) with lion
  knockers + wicket 1.0 × 2.4 + lanterns each side; house = compact 2-storey block set back 4–6 cells, paved yard + lawn, pool
  4 × 2 cells 1 in 10, thuja in granite planters along the wall inside. Roof complex multi-hip red or light-grey metal.
**W4 rebuilt row house** (8–10 × 30–35; nx 5–7): body full width `B(0, nz−2−bd, nx, nz−2)` bd 8–11, lv2, touching both
  neighbours, gable to the street (ridge along z because bd > nx); front apron 2 cells paved with vine trellis over it; dark grey
  metal gate 2.6 × 2.6 in the facade (`house_gate_metal` house:true at i 0, garage room behind); cream render with pink panels
  or red-brown brick, arched windows, maroon gable; low fence with a gap at the drive.
**W5 modernised single-storey**: G1 body re-clad — cream facing brick with bands, dentil cornice, portico with curved
  brackets (`house_portico`), forged grilles, red granite plinth 0.8; arched steel-and-polycarbonate carport 6 m over a
  patterned paving apron in the gate strip; brown wood-look gate 3.0 × 2.4; low hip brown metal roof.

2-storey extra: G1/G2/G3/G6 main body lv2 at 15 % if its area ≥ 60 m²; old O1/O2 none (O3 is the 2-storey one).

---------------------------------------------------------------------------------------------------------------------

## 5. Materials (defMaterial in fam_house.js) and the measured texture calibration

Average **linear** albedo of each scanned set (48 × 48 downsample of `<tex>_d.jpg`, sRGB → linear):

| texture | avg linear R, G, B | used as |
|---|---|---|
| painted_plaster_wall | 0.407, 0.365, 0.350 | `house_render` (smooth painted render), tile 3.0 |
| worn_plaster_wall | 0.182, 0.154, 0.110 | `house_lime` (limewash with patches fallen to mud), tile 3.2 |
| white_plaster_02 | 0.270, 0.244, 0.197 | `house_cement` (grey cement render, mottled), tile 3.1 |
| clay_plaster | 0.169, 0.102, 0.045 | `house_clay` (bare somon plaster), tile 2.4 |
| blue_floor_tiles_01 | 0.309, 0.266, 0.180 | `house_block` (raw 20 × 40 block), tile 3.6 |
| yellow_brick | 0.379, 0.255, 0.152 | `house_brick_y` (facing brick, also raw mixed brick), tile 2.2 |
| red_brick_03 | 0.148, 0.091, 0.074 | `house_brick_r`, tile 1.8 |
| precast_concrete_wall | 0.311, 0.243, 0.177 | `house_rustic` (W3 rusticated wall), tile 3.0 |
| corrugated_iron_02 | 0.099, 0.097, 0.082 | `house_sheet` tile 1.4 (sheet roofs, fences, gates), `house_slate` tile 2.6 (asbestos slate) |
| roof_09 | 0.247, 0.181, 0.125 | `house_mtile` (metal tile, tile caps), tile 2.0 |
| wood_floor_worn | 0.252, 0.099, 0.028 | `house_wood` (varnished darvoza), tile 1.5 |
| weathered_planks | 0.080, 0.057, 0.043 | `house_planks` (plank gates, gable boards, ayvon ceiling), tile 1.6 |
| marble_01 | 0.442, 0.337, 0.194 | `house_granite` (plinths, kerbs, planters), tile 2.0 |
| floor_tiles_06 | 0.202, 0.168, 0.154 | `house_tile` (ceramic plinth tiles), tile 0.6 |
| concrete_pavers | 0.137, 0.113, 0.087 | `house_paver` (yard), tile 1.3 |
| dry_ground_01 | 0.231, 0.193, 0.143 | `house_soil` (earth yards, beds), tile 3.0 |
| leafy_grass | 0.311, 0.229, 0.101 | `house_lawn`, tile 2.0 |
| concrete_wall_008 | 0.266, 0.236, 0.161 | `house_conc` (poured concrete yard, steps, decks), tile 2.6 |
| others measured | gravel_floor 0.362/0.237/0.130; rusty_metal_02 0.412/0.284/0.125; painted_metal_shutter 0.214/0.227/0.238; sparse_grass 0.079/0.048/0.008; beige_wall_001 0.341/0.262/0.188; damaged_plaster 0.298/0.229/0.173; peeling_painted_wall 0.305/0.150/0.109; herringbone_pavement_03 0.056/0.044/0.031; brick_pavement_02 0.080/0.067/0.054 | |

Calibration: material `color = K / avg` per channel (K ≈ 0.85, tune on screenshots), so the **vertex tint = target albedo
(linear, from the NOTES hex)** and stays ≤ 1. Notes:
- glTF export clamps baseColorFactor to ≤ 1, so these factors are lost in the export (the exact factor survives in
  `extras.tint`); the game viewer uses the full factor.
- box_profile_metal_sheet is unusable for tinting (G 0.019, B 0.009 → red only); use corrugated_iron_02 for every sheet.
- corrugated_iron_02 metalness ≈ 0.2 (arm B channel), so slate reads very slightly metallic. Ribs run along v, so on a roof quad
  drawn eave-first they run down the slope (correct). roof_09 rows run along u (parallel to the eave, correct).
- Base styles in grid_base.js use `plaster` × hex × 1.5 ≈ 0.6 × albedo; check that mine are not much brighter.

---------------------------------------------------------------------------------------------------------------------

## 6. Pieces (`defPiece`, prefix `house_`; every one also works alone for the player with sensible defaults)

All pieces call `latch(c)` first (see 8). `base = c.bp?.base ?? 0.15`; ground (lane) in local y = −base; courtyard ground =
yardY − base. Budgets: lod 0 ≈ 4–200 tris per piece (gates are the hero pieces), lod 1 ≤ 20 % (flat quads only).

### 6.1 Walls
| piece | meta | what it draws |
|---|---|---|
| `house_yard` | wall, P.h 2.4, opt { h (local), top, party, capTint, niche, vent, dy } | free-standing yard / perimeter wall from −base−0.25 to h. Outside face in style ext with plinth band (style plinth) or a darker 0.35 m damp band; inside face ext; tops: `flat` (render + projecting coping), `sheet` (profiled mono cap 0.45 falling outward, maroon 7a2f33 / green 2f6257), `tile` (two-slope roof_09 cap red-brown 8a3a2a), `brick` (one projecting red brick course), `raw` (no cap, stepped by opt.dy), `rustic` (dentil cornice + metal cap), `mudsheet` (1.2 m band of rusty sheet nailed on the outer face top). `party`: inner half only (z −WT/2 .. 0) + outer face at z = 0, so neighbouring plots' halves make one wall without overlap. `niche`: blind arched niche (W3). `vent`: small arched grille opening near the top (G2). lod 1: front + back quad (party: inner only). |
| `house_fence` | wall, blocks:false, P.h 1.1, opt { h, kerb mat, pier } | low forged fence on a 0.3 m kerb (granite / concrete): rails + pickets as flat two-sided strips every 0.12 m, brick or granite pier at x = 0 if opt.pier. lod 1: kerb quad + dark semi-quad. |
| `house_sheetfence` | wall, P.h 2.0 | corrugated sheet on pipe rails, post at x = 0; blue 3f6f9a / grey 8a8f92 / beige c8b48c. |
| `house_party` | wall | blind house wall on a shared boundary: inner face (int) at z = −WT/2, outer face (ext) at z = 0, nothing beyond the plot line. lod 1: outer face only. |
| `house_win` | wall, open 'window', opt { k: 'std'|'small'|'tall'|'wide', grille: 0|'diamond'|'box'|'bars', sur (surround tint), arch, key, shutter, empty, frame } | wallSlab with one hole + cheap frame (front quads), glass (pickGlass) + inner glass face, sill, flat-strip grille (diamond = X per column, ≈ 44 tris; box = bulging 0.2 m black), raised render surround (front quads), arched moulding + keystone (W2), timber shutters instead of glass (old city small windows, pale turquoise 7fb2c9 / brown 5c4028), empty opening (G7). Sizes: std = style.window (grid 1.0 × 1.4 sill 1.1; old 0.9 × 1.3 sill 1.0; W 1.2 × 1.7 sill 0.8); small 0.7 × 0.9 high (2.2 m+); wide 1.25 × 1.45. lod 1: wallSlab flat + glass quad (≈ 6 tris). |
| `house_door` | wall, open 'door', door [0.3, 1.2], leaf: true | courtyard door: hole 0.9 × 2.15, double timber leaf with glazed upper half drawn closed, concrete step(s) down to the courtyard when base > 0.15. |
| `house_ped` | wall, cells 1, open 'door', door [0.3, 1.2], leaf: true, opt { house, h, kind 'steel'|'timber'|'forged' } | pedestrian door 0.9 × 2.0–2.1 in a raised white frame (old-city lanes < 3 m, wickets beside forged gates); in a yard wall (piers to opt.h) or a house wall (wall to c.h). |
| `house_gate_metal` | cells 2, open 'door', door [0.3, 2.7], leaf: true, opt { house, h, w 2.2–2.6, oh 2.0–2.4, col, transom, rhomb, wicket } | plain sheet-metal double gate in an angle-iron frame, barred transom 0.3–0.5, welded rhombus appliqué 1 in 4, wicket outline 0.8 × 1.8 in the right leaf; piers to max(h, oh + 0.2) in the yard style, or in a house wall (garage in facade, wall to c.h). |
| `house_gate_wood` | cells 2, opt { house, h, w 2.4–3.0, oh 2.2–2.5, col, recess 0.5, transom } | carved darvoza: rendered portal frame 0.2–0.3 proud, reveals into a 0.5 m recess, two leaves of raised panels + arched top panels + carved centre boss, glazed/forged transom on some. |
| `house_gate_forged` | cells 3, opt { house, h, w 3.2–4.5, oh 2.6–3.0, col, lion, lanterns, gold } | 2 or 4 dark steel leaves with raised panels, gold-painted ornaments, openwork top band; lion-head knockers (gold disc) and wall lanterns optional. |
| `house_gate_sheet` | cells 2, opt { h, w 2.5, oh 2.0, col } | corrugated-sheet leaves on a pipe frame. |
| `house_gate_plank` | cells 2, opt { h, w 2.2–3.0, oh 1.6–2.2, col } | vertical boards (planks tinted pale blue / green / beige), Z braces, slight sag. |
| `house_garage` | cells 2, open 'door', opt { kind 'swing'|'roller', col, rust } | garage door in a house wall: sheet-steel swing doors 2.4–2.5 × 2.1–2.2 (white, rusty) or roller 3.0 × 2.6 with box housing. |
| `house_shop` | cells 2, open 'door', opt { sign, fascia col, awning 'flat'|'arch' } | shop front in a house wall: glass door + window, awning 1 m, fascia + sign quad from the SIGNS atlas, AC unit. |
| `house_fencegate` | cells 2, blocks:false | low forged double gate matching `house_fence`. |

### 6.2 Attachments (type 'att')
| piece | opt | what |
|---|---|---|
| `house_gas` | y (world height of this segment), yPrev, z (offset from the wall face, 0.14 on walls, 0.5 on posts), zPrev, posts, col | Ø 90 mm pipe along x at y; vertical at x = 0 when yPrev ≠ y; short jog in z when zPrev ≠ z; steel post Ø 60 at x = 0.75 when on posts. |
| `house_gas_portal` | cells n, yL, yR, top 3.5, col | goal-post over a gate: verticals at both span ends from the run height to 3.5 m and the cross pipe. |
| `house_meter` | pipeY, x | white steel box 0.45 × 0.55 × 0.18 at 1.4–1.95 m with door seam and window, rust-brown riser Ø 30 mm up to the main. |
| `house_plate` | n, x, y 2.0 | blue enamel plate 0.25 × 0.15 with white digits drawn as 7-segment quads (no digit texture exists). |
| `house_canopy` | cells n, kind 'mono'|'fret', y, d 0.5–0.7, mat, tint | small sheet canopy over a gate on two brackets, fretwork valance on old ones. |
| `house_gatehouse` | cells n, y0, mat, tint | gabled gate-house roof ≈ 4 m tall over the gate piers, gable facing the lane. |
| `house_ayvon` | post0, post1, d 2.25, y, mat, tint, deck | timber-post veranda section: raised concrete deck, 0.14 posts with carved capitals every 2 cells, beam at 2.6, lean-to roof from the wall top to the beam, plank ceiling. Adjacent edges join into one veranda. |
| `house_overhang` | d 0.7, endL, endR, win | O3 upper storey projecting over the lane: skin wall at z = WT/2 + d, underside boards, round beam ends Ø 0.13 every 0.5 m, end returns, optional shuttered opening. |
| `house_balc` | | small forged balcony (W2): slab 1.0 deep + flat-strip rail. |
| `house_pilaster` | | pilaster strip at x = 0 to c.h with capital (W1/W2). |
| `house_portico` | | W5 entrance canopy with curved brackets. |
| `house_bvent` | | basement vent grille in a granite plinth (W2). |
| generic `ac` | y | AC unit on 25 % (old) / 20 % (grid) / 50 % (W) of lane house walls at 2.5–3 m world. |

### 6.3 Not pieces (drawn in bp.draw)
Wing roofs (section 8), courtyard surface, trellis, topchan, tandoor, water tank, vegetable beds, lawn, laundry line,
pool, carport, granite planters, flues / chimneys / dishes / aerials / dormers, gutters and downpipes.

---------------------------------------------------------------------------------------------------------------------

## 7. Styles (`defStyle`, prefix `house_`, registered programmatically; about 65)

Common: int 'plaster_white' warm tint, ceil 'plaster_white', floor 'carpet' (old) / 'wood' (grid, W), reveal 0.12,
window per type (above), frames per type, `grilles` 0.5 (grid) / 1.0 on existing old-city ground windows / 0.3 (W).
Extra fields I add: `yardH`, `cap`, `capTint`.

| family | material | colours (sRGB hex → tint = linear) | plinths |
|---|---|---|---|
| `house_lime_<c>[_grey]` | house_lime | white e6e2d8, pink e3c4b8 | none / 0.5 m cement 8f8a82 |
| `house_clay_<c>` | house_clay | buff b09f86, light c9b596, dark a8906e | none (clay 0.3) |
| `house_render_<c>_<p>` | house_render | cream d9c9a3, ochre d6b25e, white e8e4da, salmon d9a58e, terra c2895e, blue a9c0cc, lilac c9c4cc, yellow e0d09a | none, maroon 9b3a21, pblue 8fa9b8, gblue 646e7a (painted, house_render, 0.5–0.9 m), tile (house_tile tan/grey/pink, 0.6–0.8) |
| `house_cement_<c>` | house_cement | grey 8f8a82, light a29d94 | damp: darker cement 6c6660 0.4 m |
| `house_block` | house_block | 8b7d68 | none |
| `house_brickblock` | house_block above, house_brick_y plinth 1.2 m tinted 95724f | | |
| `house_brickraw` | house_brick_y | 95724f | none |
| `house_brick_<c>_<g>` | house_brick_y / house_brick_r | yellow c9b27a, cream d8c8a0 (W5), red 8a4a35 (+ cream quoin trim e0d6c0) | granite red 7a4038, black 2b2b2e, grey 77787a (0.8–1.0 m) |
| `house_rustic_<c>` | house_rustic | cream d9cfb8, white e6e2da | black granite 2b2b2e |
| `house_classic_<c>` | house_render | white e9e6dc, cream e6dcc4 | grey granite 77787a 1.0 m |
| `house_sheet_<c>` (fences) | house_sheet | blue 3f6f9a, grey 8a8f92, beige c8b48c | none |

Shares (NOTES 4.3): old — render 44 %, cement 18 %, limewash 13 % (O1 mostly), clay 10 %; grid — render 47 %, cement
25 %, brick yellow 12 %, red brick 6 %, block 8 %; fringe — block 35 %, cement / render rest, raw brick 2 %; rebuilt — white /
cream classic 60 %, brick 40 %. Plinth band on 55 % of rendered walls: painted 30 %, tiles 20 %, granite 5 %.
Frames: old white PVC on new / brown timber on old; grid brown 5c4028 60 %, white e9e6da 30 %, green 55705a / 9fbf9a 10 %;
rebuilt dark brown 3f312a / anthracite 3a3d40.

---------------------------------------------------------------------------------------------------------------------

## 8. Palettes

**Gates** (NOTES 4.5): pale blue 7fb2c9, turquoise 3fa9a5, blue 2c739c, white e8e6e0, grey 6f7478, black 2a2a2c,
brown wood 644131, dark wood 3f312a, mustard c79a2a, pale green 9fbf9a, cream cdbb95.
Old-city metal gates by count: pale blue / turquoise 6, white 4, black 4, grey 5, cream 1, blue 1, brown 2.
Gate type shares: old metal 46 / wood 13 / plank 8 / forged 8 / sheet 4 / ped 21 %; grid metal 36 / wood 36 / forged 9 /
plank 5 / garage 14 %; rebuilt metal 33 (dark grey 2.6 × 2.6) / wood 17 / forged 50 %. Canopy 45 % old, 15 % grid; gate-house
roof 10 % of G2; portal frame proud 0.2–0.3 on 30 %; recess 0–1.0 m on 6 of 30.

**Roofs** (NOTES 4.8) — material per wing, main wing from the type table, each further wing 50 % different:
slate a89c86 (variants 958b78, b8ae98; house_slate); galvanised 8c979d (white f0efea on rebuilt); red aa362b, faded c9a38b,
maroon 7a2f33; dark grey 4a5358; brown 6b4a3c; teal 2f6257; blue 3b6ea5 (all house_sheet; rebuilt use house_mtile).
Shares: old slate 70 / galv 14 / red 11 / brown 4 / teal 2; grid slate 30 / galv 45 / red 15 / brown 5 / teal 5 / dark 3;
fringe slate 25 / galv 35 / red 12 / dark 15 / teal 8 / blue 5; rebuilt slate 10 / white 15 / red tile 15 / dark 35 / brown 10 /
teal 5. Form: mono 60/30/35/5 %, gable 30/45/50/15 %, hip 8/20/12/40 % (old/grid/fringe/rebuilt); pitch mono 0.25–0.35,
gable 0.35–0.5, hip 0.35–0.45, W attic 0.6.
Roof furniture: steel flue Ø 0.12 with cone cap 1.0–1.5 m above the roof, 1–2 per house; red brick chimney 1 in 8; satellite
dish Ø 0.9–1.2 on the roof edge 35 % old / 10 % grid; TV aerial on a 2–3 m mast 20 % old / 10 % grid; gutter + downpipe on
30 % of lane eaves (all on W); louvred gable vent 0.6 on 50 % of gables.

**Wall heights**: old free-standing 2.2–2.6; grid perimeter 2.2–2.6 (mode 2.4); fringe raw block 1.5–2.0 stepped; rebuilt
decorated 2.5–3.5 (W3 3.0–3.5); low front fence 0.8–1.2 on a 0.2–0.3 kerb; house wall to eave = base + 3.0 (3.2–3.35).
Neighbours must differ: wall colour or height, roof material per wing, gate type and colour all come from the seed.

**Courtyard** (NOTES 3.3): paved 90 % old / 60 % grid / 30 % fringe (pavers or poured concrete), rest earth; trellis 15 %
old / 40 % grid (steel pipe frame 2.2–2.5 m, bays 3 m, leaf-card canopy 3 × 6 … 5 × 12 m); topchan 50 % of courtyards ≥ 40 m²
(2 × 2 … 2 × 3 m, deck 0.45, railing 0.4 on 3 sides, carpet, optional roof on 4 posts 2.3 m); tandoor 10 % old / 20 % grid +
fringe (clay dome Ø 1.0, 0.9 high, 1.2 × 1.2 brick base); 1–3 sheds 2 × 3 … 4 × 6 m in corners (as grid bodies); water tank
1 in 40 (Ø 1.2 white on a 2 m steel stand); vegetable beds 30 % fringe / 5 % grid; laundry line 40 % (CLOTH colours from
bld.js); pool 1 in 10 of W3; lawn + thuja for W types; carport for W5.
**Trees** (`bp.trees` grid frame, `plotTreeSpots` plot frame): old — exactly one 'big' centred in the courtyard, 70 %; grid —
2–5 'fruit' in the yard / rear garden; fringe — fruit trees in the garden strip; W — 2–4 'thuja' along the front fence + 1
'fruit'; a 'vine' at the foot of every trellis (the tree system grows the vine; I draw the frame and its leaf canopy). Tree
cells are kept clear of objects and of the entry path from the gate.

---------------------------------------------------------------------------------------------------------------------

## 9. Wall assignment (plotBlueprint)

Walk every edge (axis 0: j 0..nz, i 0..nx−1, cells (i, j−1) | (i, j); axis 1: i 0..nx, j 0..nz−1, cells (i−1, j) | (i, j)):
- **Boundary edge** (one side outside the grid). Side = lane (axis 0, j = nz), rear (axis 0, j = 0), left (axis 1, i = 0),
  right (axis 1, i = nx).
  - inner cell = body: lane → lane-face pick for that body (below); party (left/right/rear flag true) → `house_party`; open side →
    `wall` in the body style (G1 open side: windows), open rear → `wall`.
  - inner cell = yard: lane → front treatment (`house_yard` / `house_fence` / `house_sheetfence`, opt.h/top/style from the plan);
    side/rear → `house_yard` with opt.party when the neighbour flag is true; W front gardens use `house_fence` on the side
    boundaries inside the setback zone.
- **Internal edge**: body | yard → body wall facing the yard (face toward the yard): courtyard pick; body | other body →
  partition face 0 (`wall`, `door` when both are rooms of the house and the room has no other door).
- **Lane-face pick** (level 0): 'blind' → `wall` (10 % one `house_win` k:'small' shutter); 'win' → `house_win` on alternate
  cells (grille 50 % box/diamond, surround 30 %), never within 1 m of the gate; 'upper' → ground `wall`; 'many' → windows on
  every non-gate cell; 'shop' / 'garage2' → the multi-cell pieces.
- **Courtyard pick**: rooms = partitions every 2–3 cells along the body's long axis (compact blocks: grid_base `partition()` on
  the body mask). Each room's yard-facing run gets one `house_door` at its middle cell and `house_win` (no grille) at 60 % of
  the other cells; sheds get one door + maybe one small window.
- **Level 1**: same walk on `own1`; boundary party → `house_party`; lane → archetype's upper pick; facing a lower body's roof →
  `wall`; facing the yard → windows.
- **Gates**: vehicle gate on the lane at the gate cells (`gate.i0`, n cells, multi-cell piece, opt.h = wall height − base);
  ped doors, wicket, side gate (30 % of open sides, ped or metal near the front) likewise.
- **Stairs** for lv-2 bodies: long wing (short side 3) → along the long axis at the end (dir 2, cells i1−1..i1−3, needs
  length ≥ 4, arrival cell must have level-1 floor); compact block (both sides ≥ 4) → along z at a side column, arrival
  inside. Remove level-1 floor on the 3 stair cells; filter partitions crossing them (as `addStairs` does).

---------------------------------------------------------------------------------------------------------------------

## 10. Gas pipe and verge rules

- p.gas 0 → none; 1 yellow d6b02a; 2 cream d8cfae; 3 rust 8a5e5c (material metal_paint, tint).
- Runs along every lane edge as `house_gas`, at **2.3 m world at both plot ends** (x = ±W/2) so neighbours join; steps to
  2.85 m across the run of any body with lane windows (window top ≈ 2.8 world); on low fences / walls under 2.2 m it runs on
  its own posts 0.5 m in front of the plot line (z offset 0.5, post every 2 cells). Vertical step / z jog drawn by the segment
  where height or offset changes.
- Over every vehicle gate and garage gate in a facade: `house_gas_portal` from the run height to 3.5 m. Two parallel pipes
  (2.3 + 2.6) on 5 % of old-city plots.
- Meter box on the lane wall next to the gate (cell after the gate span, else before it; skipped if that edge is a low fence),
  riser to the main. House-number plate on the gate's right pier or the wall beside it at 2.0 m.
- Nothing drawn beyond z = +D/2 except: eaves ≤ 0.8 m, gate canopies / gate-house, O3 overhang, gas pipe + posts + portal and
  meter box (≤ 1.2 m). The apron across the verge, verge trees, benches, ariq and the lane itself belong to the street system.
- **Verge interpretation**: `p.verge` is outside the plot. If verge ≥ 2 m, G1 / G8 houses stand on the plot line (the front
  garden is the public verge); if verge < 2 m they are set back 1–2 cells behind a low forged fence inside the plot. W types
  always keep their own lawn (2–4 cells) behind a fence on the plot line. Old city ignores verge.

---------------------------------------------------------------------------------------------------------------------

## 11. Roof handling

- **All wing roofs are drawn by my own `drawRoof()` in bp.draw** (lod 0 and 1). Per body: type mono / gable / hip /
  rafters-only / none; mono falls away from the boundary the wing stands on (to the courtyard), street wings fall to the lane
  60 % or gable; gable ridge along the long side (so a body deeper than wide shows its gable to the lane); hip for compact bodies.
- Local roof frame: a = along the ridge, b = across; 4 orientations via translate + rotY(0, π, ±π/2) so handedness is kept.
- Per-side overhang: lane 0.5–0.8 (old) / 0.4 (grid, W), courtyard 0.45, open side 0.35, **party boundary 0** and **abutting
  another body 0** (nothing crosses into the neighbour's plot).
- Eaves sit at the wall top at the outer edge (planes rise from y_wall); vertical frieze quads in the wall style fill the gap
  between the wall top and the roof along each wall line; mono high side gets a full frieze + end triangles. Gable ends in the
  wall style, raw clay or boards (old), louvred vent 50 %.
- lod 0 extras: fascia strip, verge strips, ridge cap, exposed rafter ends under old-city lane eaves (0.55 m centres), gutters +
  downpipes, flue / chimney / dish / aerial, G5 dormer, W2 pediment, G7 bare rafters. lod 1: roof planes + end triangles only.
- **lod 2 workaround**: the shell draws only `bp.roof` over `bp.roofMask` and does not call bp.draw. So `bp.roofMask` = union of
  all body cells and `bp._roof2` = { type 'gable', main wing's mat/tint, pitch 0.4, overhang 0.2 } (assembler roof splits the mask
  into rects, one roof per rect, ≈ one per wing). To stop that roof also being drawn at lod 0/1, every house piece calls
  `latch(c)`: `if (c.bp?._roof2) c.bp.roof = NOROOF` ({type:'none'}), and bp.draw restores `bp.roof = bp._roof2` at the end, so a
  following lod-2 call sees the real roof. Weakness: on 2-storey plots the lod-2 roofs of 1-storey wings sit at the 2-storey
  height. Proper fix requested from the coordinator: call bp.draw at lod 2, or accept `bp.roofs = [{ mask, y, type, dir, mat,
  tint, pitch, overhang }]`. Then remove the latch.

---------------------------------------------------------------------------------------------------------------------

## 12. lod budgets and how to meet them

- Targets (coordinator): ordinary plot lod 0 ≈ 3,000 tris including the interior; lod 1 < 300; lod 2 by the assembler.
- Estimates lod 0: yard walls ≈ 16–20 per edge (party 8), house window ≈ 65 (lane with grille ≈ 120), door ≈ 60, blind
  wall 4–14, gate 80–220, gas ≈ 12 per edge + portal 36, roofs 60–150 per wing (rafters ≈ 100 on a lane eave), courtyard
  objects 30–80 each.
- lod 1: windows ≈ 6, yard wall 2–4. Posts cost 10 each at lod 1, about 150 per ring plot. If over budget, draw yard walls as
  merged runs in bp.draw at lod 1 (pieces return early when opt.merged), and ask the coordinator to skip outer posts at lod ≥ 1
  (they are 2.5 cm proud of the wall, invisible beyond 130 m).
- Never use bld.js `grille` / `acUnit` bars-with-8-tris for grilles; grilles, fences, rails, trellis as flat two-sided strips
  (box only 'Zz').

---------------------------------------------------------------------------------------------------------------------

## 13. Demo parts and checks

- `def('house_<arch>_<n>', { kind:'merge', lods:3, size:[W,H,D], arch, plot:{W,D} }, (g, lod) => plot(g, lod, {...}))`: 3 seeds
  per archetype at typical size (O 13 × 17, O5 8 × 12, G1 14 × 29, G3 20 × 33, G4 8 × 29, G6 13 × 45, W3 22 × 33, W4 9 × 32 …).
- Row demos `house_row_old|grid|fringe|rebuilt` (demo: true): 5–6 plots side by side with left/right = true between them,
  for lane views at eye height (cam pitch ≈ 2°, target 1.6) and from above, lod 0 / 1, day and `&time=22`.
- Node loop: import the file, call plotBlueprint for every archetype over W 6–25 × D 10–50 with random flags; assemble at
  lod 0/1/2; assert no throw, count triangles, report worst cases.
- Finish: `node tools/kit_build.mjs` with no ERROR for fam_house.js. Screenshots go to `design/kitshots/house/`.

---------------------------------------------------------------------------------------------------------------------

## 14. Interpretations and open points

1. The plot frame from the old brief becomes the grid frame: nx = round(W/1.5), nz = round(D/1.5); `plot()` and
   `plotTreeSpots()` keep the centred plot frame, `bp.trees` uses the grid frame.
2. Party walls are half-thickness on my side of the boundary (inner half + outer face at the line), so two neighbouring plots
   never overlap or z-fight.
3. Gates and pedestrian doors draw their own closed leaves (`meta.leaf: true`); if the assembler later adds leaves for
   `meta.door`, one of the two must go.
4. House number digits are drawn as 7-segment quads. **Blocker-lite**: a digit atlas (0–9 white on blue) in kitcanvas
   would look better.
5. The 'vine' tree spot is at the trellis foot; I draw the trellis frame and a leaf-card canopy, and the tree system should
   draw only the vine stem there.
6. p.mt (optional) chooses the mahalla flavour; default from the archetype with 25 % fringe treatment for G1–G5, G8.
7. Gas follows p.gas even for W types (NOTES says pipes are mostly hidden in rebuilt streets; the world can pass gas 0).
8. Sheds, garages, shop boxes and lean-tos are grid bodies (enterable, with collision), not props.
