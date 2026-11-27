# metroentry — street entrances of the underground metro (state 2026-11-25)

## What is built
- `src/kit/fam_metroentry.js` (prefix `mentry_`, registered in `src/kit/all.js` and `src/kit/load.js`), all parts `player: false`.
  - Entrance types: `vault` (form *shell*: lattice head house + translucent roof sinking down the stair — the standard
    Tashkent design; form *barrel*: half-round vault on arches), `flat` (flat canopy on posts), `open` (parapets only),
    `pav_glass` / `pav_stone` (closed pavilions with doors), `bldg` (portal of a station hall inside a building; Minor).
  - Every stair entrance: grey granite treads (riser 0.15 / going 0.33, ≤ 16 risers a flight, 1.6 m landings), stone-faced
    pit walls, parapets with cap, steel handrails on brackets (+ centre rail ≥ 4 m), grated drainage channel at the top
    and the foot, wall and ceiling lamps, the mouth lintel, the blue **M** sign (lit), station name in raised steel letters
    (own stroke font, real geometry, no atlas).
  - `meta.pit = [x0, z0, x1, z1, depth]` (ground cut), `meta.stair` (flights), `meta.foot`, `meta.mouth` on each part.
  - Underpass: `mentryRoute(e)` routes each entrance from its stair foot to the `fam_metro` vestibule opening that lists
    it (design/wip/metro/INTERFACE.md): straight legs joined by 16-sided turning rooms, round the vestibule boxes and the
    station's stairs; the last 4 m straight along the opening normal at the vestibule floor `y`, width 4.5 m; level
    differences taken by corridor flights on the longest legs; when there is no room the stair itself goes deeper
    (`entranceDepth`). One run part per entrance (`mentry_run_<id>`, built on first use). Openings no built entrance
    continues get `mentry_seal` (grille + blank wall 0.15 m outside the plane).
  - `mentryTile(tx, tz, ground)` returns everything for one tile: draws (parts + tile-local matrices), terrain holes (one
    per stair, tilebuild's basement-hole format), physics (`segs`/`segIds`/`floors`/`ramps` in tilebuild formats),
    `buildings` records (kind TRANSPORT over stair and corridor, so `floorAt` accepts the floors under the terrain like a
    basement — no change to gworld.js or the Go server's FloorAt), lights, seals.
  - Viewer sets: `kit.html?part=mentry_type_<vault|barrel|flat|open|pav_glass|pav_stone>`, `mentry_demo_<type>` (with two
    corridor bays and vestibule doors), `mentry_demo_route` (stair + routed corridor with a turn and a flight).
- Data: `src/kit/metroentry_data.js` (generated; do not edit) = `TYPES`, `STATIONS`, `ENTRANCES` (one record per OSM entrance
  id: station, type, walk-down bearing, stair head lon/lat, overrides) and `OPENINGS` (copied from
  `world/build/metro_openings.json`). Regenerate: `python3 design/research/metroentry/make_data.py` (after survey edits,
  `overrides.json`, or after `tools/world/s9_metro.py` moves openings).
- Research: `design/research/metroentry/NOTES.md` (+ `img/`, `survey/*.json`, `osm_metro.json`).
- Test: `node tools/tests/metroentry_test.mjs` (data, budgets, stair rules, headroom, pits, every entrance placed once,
  walkable chain pavement → stair → corridor → opening floor, interface rules). Renders: `design/progress/metroentry/`.

## Map coverage
135 OSM entrances at 31 underground stations (survey table in the research NOTES): vault 90 (of which barrel 9), open 26,
flat 11, pav_glass 2 (Paxtakor round hall, Bunyodkor; drawn as rectangular pavilions), pav_stone 1, bldg 2 (Minor portal,
Chorsu market building), none 3 (bus shelter / nothing found: Dostlik 13538956795, Amir Temur 1777051516, Oybek 1579080936).
130 stairs, 130 corridors to metro's 100 openings, 4 openings sealed (m33BE, m38BR, m41AL, m45AE). 9 more mapped entrances
belong to elevated / surface stations (metro's).

## Shared edits made
- `src/kit/all.js`: one import line. `src/kit/load.js`: `"fam_metroentry.js"` added to `FILES` (the viewer and exporter
  load from that list).
- `src/kit/viewer.js`: the ground plane gets a hole under the first part when it has `meta.pit` (so stairs into the ground
  can be seen in kit.html). Additive; parts without `pit` are unchanged.

## Shared changes requested from main (runtime only; no world rebuild)
1. Place the entrances in the tile builder (`src/w/tilebuild.js`):
   ```js
   import { mentryTile } from '../kit/fam_metroentry.js';
   // buildTile(): const meta = { ...meta0, tx, tz, h: bin.h };   tilework.js kitOnly path: meta.h = d.bin.h
   // buildKit(), before `const part = g.part()`:
   if (meta.h) {
     const E = mentryTile(meta.tx || 0, meta.tz || 0, (x, z) => heightAt(meta.h, x, z));
     for (const d of E.draws) {
       if (d.under && detail > 0) continue;                                   // underground corridors: near tiles only
       const t = split ? target(d.m[3], d.m[11], '0') : g; t.push(d.m); t.add(getPart(d.name, Math.min(detail, 2))); t.pop();
       if (split && !d.under) { const t1 = target(d.m[3], d.m[11], '1'); t1.push(d.m); t1.add(getPart(d.name, 1)); t1.pop(); }
     }
     if (detail < 2) holes.push(...E.holes);
     for (const k of ['segs', 'segIds', 'floors', 'ramps']) phys[k].push(...E.phys[k]);
     phys.buildings.push(...E.buildings);
     for (let i = 0; i < E.lights.length; i += 5) { const tag = powerTag(json, meta, E.lights[i], E.lights[i + 2]); lights.push(E.lights[i], E.lights[i + 1], E.lights[i + 2], tag === 'g' ? -1 : +tag, 0); }
   }
   ```
2. Street surfaces over the pits: the terrain hole only discards the terrain; pavements / plazas (`sw`, `pp`, `sv` meshes)
   are drawn over some stair pits. Either apply the same hole uniforms to the street-surface materials of the tile, or
   skip street-surface triangles inside `E.holes` in `buildStreets`.
3. Terrain holes share 16 slots per tile with basements and metro's open cuts; the busiest tile has 2 entrance holes, but
   check the sum where basements are dense.
4. The server's gamedata (`tools/gamegen.mjs` → `data/gamedata/`) must be regenerated for the tiles with entrances, runs or
   seals once (1) is in, so server walls / floors match the client.
5. The old flat-map path (`src/tileworker.js`, records `p` type 2 pylons) is untouched; it can be dropped when the old map goes.

## Known problems
- 12 entrances whose opening lies right beside or behind their own stair get a corridor squeezed past the stair (clearance
  < corridor half-width; the test lists them): 1777051522, 1775804041, 1142950027, 1765081836, 1772595543, 1636108186,
  1636108219, 1777846001, 1777846003, 1777846008, 1777846030, 9368644898 (5 at Olmazor). The vestibule openings there face
  away from the real stairs — for metro (an opening on the stair side would fix it).
- Most bearings are estimates (satellite axis + "the M / lattice end is the top"); about half are low confidence.
- Corridors of different entrances of one station may cross at different levels (geometry overlaps where they are less
  than 3.1 m apart vertically). No merging of corridors yet.
- Terrain cover over corridors is not checked against the real terrain (corridor roof at stair-foot level + 3.1 m).
- Low-confidence bearings (see the survey table) may be reversed; fix in `survey/<station>.json` or `overrides.json`.
- Lattice screens are a diamond lattice, not the real star pattern; letters are a simple stroke font.

## Fix 2026-11-26 (owner's reports near Bodomzor, entrance 1775804041 → opening m46BE)
- Entrance stairs: treads now sit where the walkable flight is (they were drawn one riser high) and are solid blocks with
  their riser on the downhill face; the first riser is closed. Under every flight and landing there is a concrete soffit,
  and the pit walls have outer faces, so a corridor passing beside a stair no longer shows floating treads.
- Corridor flights: solid blocks plus a closed first riser; the white wedge at the top of a descending flight is gone.
- Turning rooms: 24 sides; an edge is left open only when it lies wholly inside the corridor's width (the slits beside the
  corridor walls are gone); the floor and ceiling of each room reach past its walls; corridor pieces are drawn 0.3 m into
  the rooms; a leg shorter than its two rooms is drawn whole.
- The deeper stair that `entranceDepth` picks is now exact (no leftover 1-riser flights); a stair foot within 6 cm of the
  vestibule floor joins it without a flight.
- Test: new check that horizontal rays from every room and leg middle hit our walls or leave through the opening (no gaps).
- Renders: design/progress/metroentry/fix2/after_a2|a3|a4.jpg (owner's views), kit_flight_from_below.jpg.

## Reroute 2026-11-26 (metro moved its openings: 94 openings at 58 vestibules)
- `make_data.py` re-run (OPENINGS from world/build/metro_openings.json). All 130 stairs routed, none falls back to a straight
  line through a box (a vestibule or stair box that the route must start or end in is no longer treated as an obstacle).
- An entrance listed by two openings (Alisher Navoiy 1777740171 / 1777740172 in both m05BR and m35AE) takes the nearer one;
  every opening no corridor continues is sealed: m05BR, m33BE (Chorsu, entrance in a building), m38BR (Oybek, nothing there),
  m41AL (Dostlik bus shelter), m45AE (Minor portal). The test checks: each opening continued or sealed, exactly one.
- Still squeezed past their own stair: 1142950027, 1765081836, 1772595543, 1636108186, and 4 Olmazor entrances that share
  one opening (m11AR serves 1777846003, 1777846008, 1777846030, 9368644898: corridors up to 180 m long converge there).
- For metro: s9_metro takes the stair head from the OSM point; the surveyed stair heads in ENTRANCES (lon/lat) differ by
  up to 78 m (1777744047) and 5–8 m at Olmazor; using ENTRANCES lon/lat would put the openings in front of the real feet.
- Renders: design/progress/metroentry/fix3/<id>_opening.jpg (toward the vestibule opening), <id>_stair.jpg (down the stair).

## Reroute 2026-11-26, metro round 4 (110 openings at 58 vestibules)
- make_data.py re-run; routes: the first room either straight ahead of the stair foot or right at it, whichever keeps the
  wider clearance; a lead-in room is skipped when the next point is straight ahead. Only dropping our own stair's box marks
  a route as squeezed. 106 openings continued, 4 sealed (m33BE, m38BR, m41AL, m45AE).
- Squeezed (opening beside the stair foot): 1775804037, 1765081836, 1636108186, 1777846008; 1772595543 (Minor) lies wholly
  inside vestibule m45B's box (stair head a 62, r 4.7; foot a 52, r 9.0 in the station frame) — metro_test's one remaining
  failure (walk platform -> m45BR crosses our stair wall) is that overlap; the vestibule B of Minor must move or shrink.
- The two long Olmazor passages (1777846030, 9368644898 -> m11AR) are straight legs with room turns, flights near the start,
  ceiling lamps every 3 m and a light record every 6 m; they walk cleanly (test).
- Renders: design/progress/metroentry/fix4/.

## Final round 2026-11-26 (metro round 5)
- End-wall entrances (opening facing the stair foot, 0.3-9 m in front: Minor 1772595543, Do'stlik 1765081836, Bodomzor
  1775804041, Bunyodkor 1142950027): no corridor. The stair keeps its riser count and length and takes the whole drop to the
  vestibule floor (risers 0.15-0.19 m; `stubOf`), and lands in a small hall between its foot and the vestibule wall (front at
  0.02 m outside the opening plane, wide enough for stair and opening, closed on the stair's pit walls).
- `stairPlan(depth, { risers, going, landing })`; all users pass the entrance spec.
- New test check: no vertex, triangle sample or wall segment of ours inside any vestibule box (58 boxes) — passes.
- metroentry_test and metro_test --dir world/metro both pass (metro: all 261,553 checks).
