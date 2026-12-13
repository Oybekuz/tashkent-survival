# Car models (2026-11-30)

Owner's request: "Improve cars model. They are too weird." The old cars were extruded side profiles with box parts
(`design/progress/cars_model/before_35.jpg`, `before_street.jpg`). They are now lofted bodies of believable everyday
vehicles, with invented designs and no brand names, badges or logos.

## What changed
- **New `src/carmodels.js`**: `buildCar(type, color, wreck, lod)`, `carMaterial()`, `tyreGeometry()`, `rimGeometry()`,
  `wheelSpots()`, `steeringWheelGeometry()`.
  - Body = a loft: stations along z, a ring of 18 rows per half section (underbody, sill, door, shoulder, belt, window
    frame, glass, roof rail, roof), mirrored. Profiles per type (`specFor`) are monotone cubics: sill, shoulder, belt and
    greenhouse top lines, plus a plan-view corner taper. The ends are rounded by an affine shrink toward the section
    centre, which cannot fold, and are closed by a face grid with regions (grille with bars, lamps, plate, intake, fog
    lamps, rear windows, boot line).
  - Glass, window reveals, door shut lines (V grooves), the hood and boot lines and the windshield frit are rows and
    stations of the same grid, set back 4 to 12 mm, so frames are real geometry. Glass goes into its own geometry (the
    see-through material).
  - Wheel arches cut the sill rows. Two-sided wheelhouse liners. SUV: black arch flares and sill cladding, and roof rails.
  - Parts: mirrors, door handles, wipers, taxi sign (yellow sedans and hatchbacks), pickup bed (floor, walls, ribs),
    mini-truck deck with drop sides and a cab guard, lorry box (ribs, roll-up door, chassis rails, tank, under-run bar,
    twin rear wheels), minibus twin rear wheels.
  - Interior: floor, inner shell (door trims, pillars, headliner) for the view from the seat, a dashboard with an
    instrument hood, gauges, screen and console, bucket seats with headrests, rear bench (minibus: rows with an aisle),
    and a parcel shelf on the sedan. Rear seat backs are kept below the glass. The steering wheel is last in the body
    buffer, so the driven car hides it (`drawRange`) and shows the game's turning one.
  - Per-vertex roughness / metalness (`rm` attribute, `carMaterial`): metallic paint (white, beige and yellow are solid
    paints), plastic, gloss black, chrome, lenses, cloth.
  - Lamps: head (lens and dark housing), tail (two reds). A `lamps` geometry glows (MeshBasicMaterial, not tone mapped)
    when the car's lights are on: my car with F, others from the drive stream's light flag (`car.lit`).
  - Wrecks: per-vertex burnt colours (dark rust, soot, ash on top, some paint low down), dents, a sagging roof, no
    glass, dark lamps, no tyres. The body sits on its rims (`S.sink`).
  - Types (all keep L / W / H from `src/cartypes.js`): sedan (mid-size three-box), hatch (small tall 5-door),
    microvan (small box van with a short nose, sliding door, rear hatch glass), mini truck (small cab-over with a deck),
    marshrutka (light van-based minibus, semi-bonnet, window band, big mirrors, twin rear doors), SUV, single-cab pickup, cab-over
    box lorry.
- **`src/vehicles.js`**: uses the new models. Near / far swap per car at about 45 m (`NEAR_D`, `setLod`). Wheels are 4
  instanced meshes (detailed and cheap tyres and rims). Right-side wheels are turned round so the rims face out, and
  their roll is negated. Twin rear wheels. Wrecks get rims only. The glow mesh, `driveGeo`, and the headlight spot at
  the lamp height (`model.lampY`). `model.S` is now `{ wr, tw, axF, axR, rimR, dual, sink }` (axles are in metres, so
  `S.ax` is gone). `seat` / `wheelAt` keep their meaning (used by `src/mp.js` for passengers).
- **`cars.html`**: look-dev with an environment map (sky PMREM) and the instanced wheels.
  `?a=&wreck=1&far=1&night=1&only=<type>&d=&h=&seat=1&look=<deg>&many=<n>`.
- **Tools**: `tools/cartris.mjs` (triangles per type and wheels), `tools/carperf.mjs` (cars in the game: count, drawn,
  car triangles, draw calls, frame time; `BASE=http://localhost:8090`).

No shared files were edited. `src/cartypes.js` is unchanged. Cars are not part of any glTF export. The geometries are
plain BufferGeometry (position, normal, color, rm) if that is ever needed.

## Triangles per car (body + glass; plus 4 or 6 wheels)
| type | before (body+glass) | after near (body+glass) | after far | wreck near / far |
|---|---|---|---|---|
| hatch | 1764 | 11566 + 208 | 1318 | 10946 / 1362 |
| sedan | 1764 | 11534 + 120 | 1392 | 10942 / 1444 |
| microvan | 1786 | 11932 + 302 | 1306 | 11190 / 1328 |
| suv | 1788 | 12626 + 224 | 1518 | 11640 / 1562 |
| pickup | 1660 | 8800 + 88 | 1272 | 8228 / 1332 |
| minitruck | 1552 | 8112 + 120 | 1178 | 7298 / 1200 |
| minibus | 1920 | 14758 + 344 | 1534 | 13208 / 1560 |
| lorry | 1620 | 8510 + 104 | 1186 | 7328 / 1200 |

Wheels: before, 108 per wheel (one LOD). After: near 528 tyre + 718 rim, far 140 + 40. Near cars therefore cost about
14 to 22k triangles each, and far cars 2 to 2.6k. The near body includes about 3 to 4k of interior and inner shell.

## Measurements (RTX 3060, headless Chrome, 1600x900)
- In the game (`node tools/carperf.mjs`, :8090, spawn 3, the densest spot found: at most 7 cars within 60 m). 182 cars
  are loaded and 13 are drawn (none within 40 m). Car triangles drawn: 23.7k before, 19.7k after (far versions are cheaper
  than the old models). Scene: about 3.4k to 3.9k draw calls and 5.3 to 5.5M triangles. Frame time median 30 ms before,
  27 ms after (34 fps vs 36 fps; the world dominates, so the difference is noise).
- Look-dev, 160 cars: all near is 399 calls, 3.18M triangles (with shadows), 60 fps (vsync cap, 16.7 ms median and p95).
  All far is 152 calls, 0.33M triangles, 60 fps.
- Draw calls per car are unchanged: near body + glass (+ glow when lit), far body only; wheels are 4 instanced calls in total.

## Checks
- `node tools/cartest.mjs` (against :8080): same results as before the change (storage tabs, locks through the server,
  start; in this test the car is blocked in its spot both before and after). Views: `car_seat`, `car_chase_turn` and
  `car_outside` were looked at.
- `BASE=http://localhost:8090 node tools/gametest.mjs … "auto=1&spawn=1&occ=driver"`: no page errors. A transient
  "G is not defined" during development was mine and is fixed.
- Renders in `design/progress/cars_model/`: `after_35`, `after_0`, `after_90`, `after_160`, `after_wreck_35`,
  `after_far_35`, `after_night_35`, `after_sedan_close`, `after_sedan_side`, `after_sedan_seat`,
  `after_minibus_close`, `after_lorry_close`, `after_street` (in the game, beside a parked sedan).

## Known issues / next
- Interiors are dark and plain (one dash colour, cloth seats). The view from the seat is believable but not detailed.
- Headlamps on the end faces are rectangles. They join the lamp band that wraps round the corner, but the shape is
  simple.
- The lorry box is a plain white box with ribs. The far version keeps the box full size, which is fine.
- A hairline of ground can show at the minibus wheelhouse edge from the passenger seat.
- Looking straight back from the driver's seat puts the camera in the headrest (as before).
- Wrecks lack missing panels or doors; they are burnt shells of the intact shape.
- Far-version glass is opaque dark (beyond 45 m).

## Service vehicles (2026-12-10)
Owner: "add cars of milliy gvardiya" (two photos), then ambulances and fire engines. Four types at the end of `CAR_TYPES`
(`special: 1`, weight 0, so the roll of every ordinary car id is unchanged; `col` paint, `lk` loot kind, `ins`, `dmg`):
- `guardtruck` armoured tactical truck (6.2 m): matte navy-grey, short bonnet, ram frame with steel mesh over the front,
  mesh grilles on the box windows, firing ports, split windscreen, roof railing, hatch and a turret with a machine gun (prop).
- `guard4x4` armoured patrol car (5.7 m): long bonnet with a centre bulge, vertical-slot grille, round lamps in a bull-bar with
  a winch, mesh over all side windows, roof hatches and rack, spare wheel and jerry cans at the back.
- `ambulance` high-roof panel van: white, red band, "03" on the sides and rear doors, blue/red light bar, stretcher inside.
- `firetruck` crew-cab fire engine: red, white stripe, locker body with roll-up shutters, roof ladder, light bar, "01".
Guard vehicles carry a red disc in a gold ring (abstract) and a unit number; numbers are seven-segment strokes (no text, no
logos). Black steel wheels: `S.rim` tints the instanced rims (`Vehicles.rimTint`, rims have their own material).
Placement: `public/src/specialcars.js` (see its header), called at the end of `deriveGame`; ids end in `s<n>` (`carId`), and
`rollCar` / Go `RollCar` read the type from that. Boots roll `trunk@<lk>` (items.js). Armour: `dmg` scales crash, run-over
and zombie damage and the chance a zombie breaks the glass (vehicles.js, server/gamecar.go).
`L` of these types is the whole length with ram frame / bull-bar / spare wheel / steps (collision and parking), `Lb` the
body's (the loft). Triangles near body+glass / far / wreck: guardtruck 17752+160 / 2276 / 15510, guard4x4 15618+192 / 2138 /
13968, ambulance 13192+136 / 1448 / 12260, firetruck 10860+112 / 1640 / 9450. Renders: `design/progress/cars_guard/`
(`<type>_35`, `<type>_rear`, `<type>_seat`, `all_35`, `all_wreck`, `all_far`, `all_night`, `ingame_firestation`).
