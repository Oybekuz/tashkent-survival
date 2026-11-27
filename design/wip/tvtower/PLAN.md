# TV tower — handover plan (paused 2026-11-17)

Task: `src/kit/fam_tvtower.js` — the Tashkent TV tower (375 m) and its secured grounds as kit parts, plus an exported `TOWER` description the game trusts for walking, climbing, collision and the map. The spec is `design/research/tv_tower/NOTES.md`. Screenshots go in `design/kitshots/tvtower/` (not created yet). Edit no other file, and run nothing under `tools/world/`.

## 1. Status

- `fam_tvtower.js` is 838 lines and imports cleanly under Node. **No `def()` call and no `TOWER` export exist yet**, so the viewer and exporter see nothing from this file.
- None of the builders below has been executed or rendered. Only the module-level code has run: the tables, `fenceRuns()` and `buildRoute()`. Expect first-render bugs (see §9).
- The route data passes the continuity check (§7): 115 main links, 0 problems, from 0 m to 370 m.

## 2. File map (line numbers as of the pause)

| lines | what |
|---|---|
| 1–18 | header, imports, extra materials `tvtower_paint` (tinted steel), `tvtower_glass` (pavilion blue), `tvtower_cloth` (flags); short names `PAINT`, `GRATE` = `metal_sheet`, `DARK`, `LENS` = `lamp_lens` |
| 23–45 | `K`: master dimensions (base, legs, rosette, lattice, core, lower pod, booms, upper pod) |
| 46–48 | `BAYS` (bay-centre azimuths), `RC` (tube-centre radius 5.425), `TWIN` (half-angle between twin tubes) |
| 50–57 | `ST`: annulus stair (lanes, landing sectors A/B, tread angle, door size) |
| 59–66 | `MAST`: sections, collars, rest gratings, ladder/door/peg azimuths |
| 68–74 | `C`: colours (all from NOTES hex values) |
| 79–228 | helpers: `pol`/`xz`, `ringSlab` (annular sector slab), `arcWall`, `arcWallOpen` (curved wall with openings + reveals), `rail` (1.1 m, mid-rail, posts), `disc`, `sheet` (smooth parametric surface with cell skipping), `ladder` (rungs every 0.3 m, cage from 2.5 m), `pegLadder`, `flight` (straight stair, grating or solid treads), `doorLeaf` |
| 233–299 | grounds data: `PAV` (crescent pavilion), `SITE` (fence lines, heights, modules, gates, booths, gallery, annex, service boxes, car park, drive, plaza, beds, dishes, dish deck/yard, solar, billboard, flags, lamps, fuel tank), `fenceRuns()` → `FENCE` (fence polylines cut at the gates; it also fills each gate's `at`, `dir` and `yaw`) |
| 304–313 | `EXT` (steel stair on the base's north wall, then the steps onto the roof disc), `F4AZ`/`DRUM1_AP` (caged-ladder face, drum apothem), `SHIP` (ship ladder) |
| 315–427 | `buildRoute()` → `ROUTE = { decks, links, flights, landings }`: **the single source** for both the geometry and the future `TOWER.decks` / `TOWER.links` |
| 433–510 | lattice + core: `OPEN` (unbraced panels where people pass), `RINGS`/`HALVES`, `latticeHalf` (one 5.4 m half-tier of X bracing and tie plates; a 10.8 m tier is two calls), `latticeRing`, `bayMesh` (mesh infill + gate at the roof disc), `buildLattice(g, lod)` |
| 515–566 | stairs: `curvedFlight`, `stairLanding`, `buildStair(g, lod)` (annulus stair, the base's external stair, the disc steps) |
| 571–646 | base building: `BASE_EDGES`, `BASE_DOORS` (13 doors: steel, loading, glazed), `BASE_RIBBON`/`BASE_WIN1` windows, `doorRecord()` (→ `[x, z, yaw, w]`, for `TOWER.buildings`; not used yet), `glazing`, `facadeDoor`, `buildBase(g, lod)` |
| 652–695 | legs and rosette: `porthole`, `buildLegs`, sleeve maths `SLV`/`slvPoint`/`inSleeve`, `archEdge` (pointed arches), `buildRosette(g, lod)` |
| 700–838 | lower pod: `facing`, `member` (flat strip on a cylinder), `SCR` + `podScreen` (36-bay flag-coloured hexagon screen), `parapetRun`, `buildPodLower(g, lod)` (collars, observation band, glazed storeys, terrace 1 + parapet, 14-sided drum with the open door, caged ladder, terrace 2, round drum, ship ladder, floors/ceilings, stair well with a door at 100/105/110/115/120) |

Conventions in the file: azimuth `a` in degrees with `x = r cos a`, `z = r sin a`, so `a` = compass bearing − 90 (north −90, east 0, south 90). Each part is drawn in the tower frame (origin at the axis on the ground, +x east, +z south), so the game places it at the origin with no rotation. Colours are vertex tints.

## 3. Deviations from NOTES, with reasons

| item | NOTES | built | why |
|---|---|---|---|
| Core Ø | 7.2 ±0.5 (M) | 6.7 (`K.coreR` 3.35) | Two 0.90 m flights must fit side by side in the core/lattice gap (inner lane 3.38–4.28, outer 4.32–5.22). This is inside the measurement error. |
| Stair plan | dog-leg in a 2-bay (60°) sector, flights 0.8 wide, ~45° | Curved flights in the annulus, 0.90 wide, one lane up each way. Landing A sector −110…−96.5, landing B −47.5…−34 (about 76° overall). Tread 3.77°, which is 0.252 m going at the lane centre. | The brief requires rise ≤ 0.2, going ≥ 0.25 and width ≥ 0.9. NOTES' 0.8 m at 45° fails all three. Landings stay at every 2.7 m and on the N/NNE side (M). |
| Base roof / disc | ~8 (E) / +1.5 | roof 7.1, disc 8.6 | At 8 + 1.5 the lattice ring at 10.8 would leave less than 2 m of headroom for the gate at disc level. 7.1 is inside the "~8" estimate. |
| Faceted drum (terrace 1 inner wall) | Ø17 (E) | Ø19.2 (`drum1R` 9.6, 14 sides) | Matches the measured 2.5–3 m terrace walk inside the Ø25.5 parapet. Terrace 2 becomes 6.0–9.5. |
| Boom levels | 133, 168, 195 (E ±4) | 135, 167.4, 194.4 | Snapped to A-side stair landings (129.6 + 2.7 n) so that the ring catwalk leaves from a landing. Inside the error. |
| Boom brackets | 2 × 3 m platform | radial platform from the lattice (r 5.62) to r 8.6, 2 m wide, at azimuths −102, 18, 138 | One bracket per level faces the stair landing (bay −102); the other two are 120° away. |
| Lower stair, 97–120 | "enclosed well 2.0 × 5.8" (I) | Same annulus stair continued inside a curved steel well (r 5.25) up to 123.2. Landings every 2.5 m; a door at 100/105/110/115/120 on bay −42. | Keeps one continuous stair and makes the storey heights work (0.2 m rises). |
| Lattice in the pod | not described | Twin columns run on to y 224 (inside the pods); the stair continues through the bowl (199.8–212) and up the upper pod (212 → 216.5 → 224) in the same annulus | This replaces NOTES L7/L8 (a separate bowl stair, then two flights) with the same stair, which is simpler and continuous. Hatches are recorded at 212 and 224. |
| Mast rest platforms | every 10 m (I) | every 7.25–8 m (`MAST.rest1..3`) | The brief requires a rest platform at least every 9 m. |
| Mast ladder | internal 224 → 325, pegs 325 → 370 | Internal caged ladders 224 → 322.6, staggered between two azimuths. A door then leads to a small balcony at 322.6, pegs go up to the 325 collar, pegs continue 325 → 356 with ledges every 7.75 m, and pegs 356 → 370 lead to the flag bracket. | Section 3 (Ø2.2) is too tight to come out through a collar hatch, so the climber leaves by a door below it. Section 1's door at deck level faces bearing −13°. |
| Pavilion | crescent x 89…117, z −95…−35 | arc about centre (148.5, −65), facade r 43.5, back r 59.5, from 142° to 209° | This reproduces the measured extent with a concave east facade. |
| Fence | NOTES §5.4 polyline | E1 now starts at (122.83, −42.45) so it meets the plaza fence. N1 ends at (94, −89.1), at the pavilion's back tip. Added a metro-side F5 run and gate G6 (wicket by the white booth). G4 moved to x 80 so it stays clear of the pavilion. | Closes the ring onto the pavilion. |
| F3 height | 2.5 + 0.4 wire | 2.9 total | Same thing, stored as one height. |

Everything above the lift-served floors (stair continuation, ladders, hatches, catwalks) is invention per NOTES §3.3. Measured items are the leg geometry, the lattice, the pod screen, terrace 1 and its door, the landings every 5.4 m below 65 m, the base plan and the east fence.

## 4. The climb as built (main route; heights in m)

ground 0 → steel stair on the base's north wall (2 × 18 risers of 0.197, landing at 3.55) → 7.1 base roof → gate in the parapet → 8 concrete steps → 8.6 roof disc → mesh gate in the lattice (bay −42) → annulus stair, 33 landings at 10.8 + 2.7 n → 97.2 pod base → inside the well, landings every 2.5 m → 120 well door → drum room → terrace door → **120 terrace 1** → caged ladder on drum face `F4AZ` → 125.5 terrace 2 (gap in the parapet) → ship ladder (68°, 0.7 wide) → 129.6 roof of the round drum → gate in the lattice (bay −102) → annulus stair, landings at 129.6 + 2.7 n (boom ring catwalks at 135 / 167.4 / 194.4) → 199.8 → through the bowl (202.24 … 209.56) → hatch → **212 upper floor 1** → 216.5 → hatch → **224 open antenna deck** → mast door → internal caged ladders: 232, 240, 248, 256, 264, 271.25, 278.5, 285.75, 293, 300.4, 307.8, 315.2, 322.6 → door → balcony 322.6 → pegs → hatch onto **collar 325** → pegs 332.75, 340.5, 348.25 → hatch onto **collar 356** → pegs 363 → **flag bracket 370** (the highest reachable point).

`ROUTE` has 130 decks, 132 links (81 stair, 24 door, 22 ladder, 5 hatch), 78 flights and 80 landings. The maximum rise is 0.2 and the minimum going 0.252.

## 5. Remaining work

### 5.1 Builders still to write (dimensions from `K` / `MAST` / `SITE` unless noted)

- **`buildBooms(g, lod)`**: at each `K.boomY`:
  - a ring catwalk in the annulus [3.38, 5.22] (grating), open over the stair sector, with a rail on the inner edge where it is not a landing;
  - for each `K.boomAz`: a radial platform r 5.62 → 8.6, 2.0 wide, grating, rails 1.1 on three sides, and a diagonal strut to the lattice 3 m below;
  - a truss boom 13 m long, 0.4 deep, with two stays to the lattice about 4 m above, and a sensor at the tip.

  The doorways in the lattice are already left open in `OPEN` and framed by `portal()` in `buildLattice`.
- **Equipment** (A16–A18): 6 balconies (2 × 1.5 m with rail and 0.3 × 2 m panel antennas), 6 drum dishes Ø2–3 × 0.8 m with flat radomes bolted to columns at y 135–145, a 4 × 4 m dipole frame at y 180 on the west side (az 180), and a feeder-cable run on one column from 130 to 200.
- **`buildPodUpper(g, lod)`**:
  - bowl lathe `K.bowl` (Ø12 at 199.8 → Ø23 at 212, one step ring, colour `C.bowl`), with a slot open over the stair annulus;
  - tier 1: Ø23 (`up1R` 11.5) for y 212–220.5; tier 2: Ø21 (`up2R` 10.5) for 220.5–229, set back to leave a ledge;
  - screens of 28 I-shaped / rounded-rectangle openings, about 1.2 × 4 m per ring, colour `C.upper`;
  - floors at 212 and 216.5 as rings [5.25, 11.1], with ceilings;
  - the stair well wall (r 5.25) from 212 to 224 with doors on bay −42, plus hatch frames at 212 and 224;
  - open roof deck at 224, ring [2.0, 10.3], with a 1.1 m rail at r 10.3 behind the screen. The screen openings are a fall hazard, so the rail is required;
  - whip, panel and small dish antennas round the rim.
- **`buildMast(g, lod)`**:
  - tubes from `MAST.sec`: radius 2.0 (223.5–264), 1.5 (264–293), 1.1 (293–325), 0.75 (325–356), 0.36 (356–375), colour `C.mast`, wall 0.05;
  - collar ring decks [section radius, `collarR`] at 264/293/325/356, with 1.1 m rails and 3 stayed booms 8 m long each;
  - internal rest gratings at `MAST.rest1..3`: full discs, with a hatch cut-out (0.7 × 0.7) beside each ladder top;
  - internal caged ladders at `ladR` 1.27 / 0.9 / 0.9, alternating between az 77 and −103 (use `ladder()`; the stagger is in `ROUTE.links`);
  - doors at `MAST.doorAz`: 224 (az −103), 264 and 293 (az 137, onto the collars), 322.6 (az 17, onto the balcony);
  - the balcony at 322.6: sector r 1.1–2.1, az −13…72, with a rail;
  - `pegLadder()` at az 52 (322.6 → 325, on section 3), az 107 (325 → 356, section 4) and az −163 (356 → 370, section 5);
  - small ledges with rails at 332.75 / 340.5 / 348.25 / 363, and the flag bracket at 370;
  - 2–4 columns of dipole stubs, about one per metre between joints;
  - the flag, 2 × 4 m at 370 (material `tvtower_cloth`; national-flag colours from `C`).
- **`buildLights(g, lod)`**, using material `lamp_lens` tinted `C.red`: red domes Ø0.35 on 0.4 m posts. Three per level: on the terrace-1 parapet (121.2), the upper-pod rim (229), and each collar (264/293/325/356); plus one at the tip (375). Keep them at all lods (lod 2 as small boxes). Also about 40 floodlight boxes, 0.4 × 0.3 m, tinted `C.amber`, on the pods, collars and roof disc.
- **Site builders** (all from `SITE`/`PAV`/`FENCE`; part names `tvtower_site_*`):
  - fences: one module function per kind, repeated along each `FENCE` run at `SITE.module[kind]` spacing:
    - F1 ornamental picket 2.2 m, spear tops, scroll band, 0.3 m plinth, `C.fenceT`;
    - F2 vertical-bar fence 2.3 m, posts every 3 m, `C.fenceG`;
    - F3 concrete panel wall 2.5 m plus 0.4 m of barbed wire;
    - F4 low wall 0.6 m plus 1.7 m of bars;
    - F5 brown fence 1.1 m with geometric infill.
  - gates:
    - G1: boom barrier, 6 m arm, red/white, cabinet 0.4 × 0.4 × 1.1;
    - G2: double leaf, 6 × 2.2;
    - G2p: turnstile, 1.6 wide;
    - G4: sliding, 6 × 2.3, on a track, with a run-back length of fence;
    - G5: double leaf, 5 × 2.2;
    - G6: wicket door.
  - booths `SITE.booths`: 2.5 × 2.5 × 2.6 m, white, door and windows. Each gets a `buildings` entry.
  - pavilion `PAV`: 3 storeys, 14.5 m high; central portal 14 m wide × 16 m high in blue `tvtower_glass` with white 0.6 m panels; granite podium 1.0 m with 5 steps; glass double door 2.0 × 2.4 at the arc centre (az 180 on r0). Parapet signs must use generic words from `SIGNS` only: **no brand names**.
  - covered gallery along `SITE.gallery`, 5.5 wide, 3.5 high, white roof.
  - north annex: on edge 1 of the base, u 32–50 (4.5 m), 50–56 link (3.4 m), 56–77 generator house (4.8 m, with 2 exhaust stacks), 14 m deep. Fuel tank (10 m³, bunded) at `SITE.tank`.
  - service boxes `SITE.boxes`: the garage has 6 roller doors; the substation (kiosk #15) gets a 2 m mesh fence.
  - car park `SITE.carpark`: bays 2.5 × 5 as painted lines, kerbs. Drive 7 m at z −60, x 128–158, with white kerbs. Plaza slabs.
  - planting beds: 9 beds 15 × 5 m (kerb 0.2) on the `SITE.beds` grid.
  - flagpoles `SITE.flags`: 13–15 m.
  - globe lamps: 12, posts 3.5 m, globe Ø0.4 in `lamp_lens`, round the plaza and drive at 12 m spacing.
  - ground dishes `SITE.dishes`: white, on galvanised frames, aimed SE–SW at 30–45° elevation. Plus the dish deck (10 × 16 m, 3 m high, 10 dishes) and the dish yard (7 dishes).
  - solar array: 9 rows × 21 m, 30° tilt, 1.5 m high.
  - billboard: 16 × 3.2 × 0.4 m, hedge-green face, no lettering or generic words only.
  - Trees are excluded; another system places them.

### 5.2 Part registration (all `kind: 'merge'`, `lods: 3`, drawn at the origin)

```
tvtower_base      buildBase          tvtower_legs       buildLegs         tvtower_rosette   buildRosette
tvtower_pod_lower buildPodLower      tvtower_lattice    buildLattice      tvtower_stair     buildStair
tvtower_booms     buildBooms (+equipment)                tvtower_pod_upper buildPodUpper     tvtower_mast      buildMast
tvtower_lights    buildLights
tvtower_all       every builder above in one G (for viewing; not in TOWER.parts)
tvtower_site_fence, _gates, _pavilion, _gallery, _service (annex, boxes, booths, tank), _ground (car park, drive, plaza, beds), _furniture (flags, lamps, billboard, solar), _dishes
```

Budgets:

| lod | limit | rule |
|---|---|---|
| 0 | ≤ 250,000 tris, tower + site together | spend on stairs, rails, the lattice near the stair, pod exteriors; keep the mast top light |
| 1 | ≤ 25,000 | same silhouette, no treads or rungs; the lattice needs **fewer members**, not only fewer sides. As written, lod 1 keeps every ring and every half-tier X at 3 sides (about 7k tris): drop the mid rings and use one X per full tier |
| 2 | ≤ 1,500 for everything | lod 2 branches exist in the base, legs, rosette, lattice and lower pod; the site should be almost empty at lod 2 |

Check the totals with `?part=` listing all parts in the viewer HUD.

## 6. TOWER export shape

Build every field from `ROUTE` / `FENCE` / `SITE` / `PAV`, never from new literals:

```js
export const TOWER = {
  parts: ['tvtower_base', 'tvtower_legs', 'tvtower_rosette', 'tvtower_pod_lower', 'tvtower_lattice', 'tvtower_stair',
          'tvtower_booms', 'tvtower_pod_upper', 'tvtower_mast', 'tvtower_lights', 'tvtower_site_*' ...],
  decks: ROUTE.decks,      // { id, y, ring: [r0, r1] } | { id, y, poly: [[x, z], ...] }; extra: stair: true on landings, note
  links: ROUTE.links,      // { type, from: [x,y,z], to: [x,y,z], width, id, main?, risers?, rise?, going?, arc?: [r, a0, a1],
                           //   zone?: 'open'|'well'|'bowl', height? (doors), cage?, inside?, pitch? }  main = on the continuous climb
  fence: FENCE.map(({ line, height, kind }) => ({ line, height, kind })),
  gates: SITE.gates.map(({ at, yaw, width, kind, id, leaf }) => ({ at, yaw, width, kind, id, leaf })),   // yaw = direction through the opening
  buildings: [ base (K.basePoly, 7.7, BASE_DOORS via doorRecord), pavilion (PAV arc polygon, 14.5), gallery, annex blocks, SITE.boxes, booths ],
  safeRooms: [
    { id: 'drum_room_120', deck: 'drum_room_120', note: 'two doors only (stair well, terrace); 120 m up, every way in is a narrow stair' },
    { id: 'pod_115', deck: 'pod_115', note: 'technical floor: no glazing to the public halls, plant and stores' },
    { id: 'upper_212', deck: 'upper_212', note: 'reached only through the bowl stair and a trapdoor that can be weighted shut' },
    { id: 'base_upper', deck: 'base_roof', note: 'technical storey of the base: steel doors, ribbon windows above head height' } ],
};
```

Known overlaps the game must accept, or that the builders should fix:
- Ring decks (boom rings, `upper_deck`, `pod_base`) cover the stair opening; the notes say "open over the stair sector".
- `ground` is a coarse polygon of the fenced area.

## 7. Route check

The route check was a one-off script (not kept); the method is below.

1. Take `links.filter(l => l.main)` in array order, which is climb order.
2. Each link's `from` must lie on a deck or be within 0.3 m of the previous link's `to`. "On a deck" means |y − deck.y| ≤ 0.3 and the point is inside the poly or within 0.3 m of its edge, or inside the ring ±0.3.
3. Stairs must have rise ≤ 0.2, going ≥ 0.25, width ≥ 0.9.
4. Ladder runs must be ≤ 9 m.
5. Doors must be ≥ 0.9 × 2.0; hatches ≥ 0.9 wide.
6. The last `to` must be on a deck.

Until `TOWER` exists, the check runs against a probe copy of the file with absolute imports and `export { ROUTE }` appended (`tv_probe.mjs`, same folder). Current output:

```
115 main links, 0 problems; ground 0 m -> top 370 m (ends on deck flag_bracket)
```

Without the 0.3 m edge tolerance, `ext_2` fails, because it starts exactly on the edge of the `ext_mid` landing polygon. Keep the tolerance, or pad that polygon. After `TOWER` exists, point the script at `src/kit/fam_tvtower.js`; it reads `mod.TOWER`.

## 8. Camera limits hit

- `tools/cshot.mjs` + `kit.html?part=…&cam=DIST,YAW,PITCH,TARGET_Y` always orbits the **bounding-box centre in x/z** of the parts shown. You cannot put the eye on the stair (r ≈ 4 m) inside `tvtower_all`. The near plane is 0.1 m and the far plane 3000 m. With several parts named, the viewer lays them **side by side** in x, so they do not overlap at the origin.
- A scratch free-camera viewer (a second static server on another port, serving a copy of the viewer with `&eye=&at=`) was **denied by the permission system**. It was not retried.

Workarounds within the rules:
- Render `part=tvtower_stair` alone (its bbox centre is near the axis) with a small `DIST` and `TARGET_Y` at the stair height, for the "standing on the stair" shot.
- Use `part=tvtower_pod_lower` with `cam=12,…,…,121` for the terrace.
- Use `part=tvtower_site_gates` (or `tvtower_site_fence`) for the gate view.
- Use `tvtower_all` at DIST 500 for the whole tower; pitch up to about 1.5 rad for the view under the legs.
- Night: `&time=22`. Lods: `&lod=1` / `&lod=2`. The shadow range is only 70 m, so the tower's shadow is clipped in wide shots.

## 9. Risks to check on the first render

- `podScreen` zig-zag endpoints: the `member()` calls for the hexagon diagonals are convoluted, so verify they meet at the vertical members.
- The `ladder()` cage hoop shape: `pts()`.
- Rosette sleeve and neck cell skipping (`inSleeve`, `archEdge`): look for holes or overlaps at the arches and mouths.
- Facade orientation in `facadeM` (walls must face out), and that `BASE_DOORS` land where the external stair and annex sit.
- The lower-pod drum: the door must be on face 0 at bay −42 + 360/14/2, and the caged ladder on face 1 with the terrace-2 parapet gap above it.
- Stair landings at boom levels skip the outer rail (A side): the boom ring catwalk must supply it.
- Upper pod: the stair landings 212–224 are flagged `zone 'well'` but the well wall there is not built yet.
- Finish with `node tools/kit_build.mjs`, which must show no ERROR for `fam_tvtower.js`. Other families' errors can be ignored.
