# Entrance routes without walls across them (2026-11-30)

Follow-up of `design/wip/olmazor_underpass/NOTES.md`. Goal: no walking route from a stair to its vestibule opening has a
wall across it, no steps between corridors, and `tools/tests/metroentry_test.mjs` is strict about it.

## What was wrong
- **10 shared openings had their automatic network rejected** (`ME.NET_BAD`), so their entrances kept separate corridors
  that met at the opening (walls of one inside the other; Chilonzor 854338142 had a 0.5 m step): om44AE, om44BE, om44BE2
  (Abdulla Qodiriy), om03BE (Amir Temur xiyoboni), om10BE (Chilonzor), om08BR (Novza), om11BE (Olmazor north pair),
  om36BE2 (O'zbekiston), om39AE, om39AE2 (Toshkent). The T-join layout (longest route as trunk, the others follow their
  own route until near it) fails where stairs face each other, stand side by side, or the trunk starts with a hairpin.
  Two of them also failed a rule that rejects a stair exactly as wide as the corridor (5-6 m stairs).
- **Spurs overrun by deeper stairs** (Milliy bog 1636120010, Buyuk ipak yo'li 4185804596, and the new layouts): a network
  is planned without terrain; where a stair must go deeper than usual, each extra riser moves its foot 0.33 m toward the
  junction and eats the room its flights would need, so the foot ended past the junction (a cap wall across the trunk).
- **Opening beside the stair foot** (Bodomzor 1775804037, Novza 1636108186, Beruniy 5323228264): the corridor had to
  double back past its own stair (squeezed, walls crossing the first legs).
- **Minor 1772595543** (end-wall lobby with a skewed stair): the lobby's back wall stood at the foot centre, so the return
  wall to one pit corner stood across the walk (and the other corner left a floorless sliver).
- **Paxtakor 5185753347**: a false report; the test took the closed pavilion's walls (street level, 1.5 m above the
  corridor ceiling) as crossing the corridor.
- Found by the new wall-visibility check: at sharp turns of separate corridors (mostly the hairpin right after the stair
  foot) one leg's wall stands at the edge of the other leg's floor and was drawn only toward its own leg (seen through
  from the other side); closed pavilions had a collision wall along the stair well marked only by a tube railing.

## What changed (`src/kit/fam_metroentry.js`)
- **More network layouts** (`tryAlt` in `mentryNets`, used only where the T-join layout fails, so accepted networks are
  unchanged): each member's spur runs a chosen length down its stair axis to its first node V.
  - *trunk*: one member's V, optionally a 4-7 m kick ahead or to a side, then round the vestibules and stairs
    (`visRoute`, one or two box corners) to the point 4 m before the opening; every other member goes straight from its V
    to the nearest point of the trunk that keeps the network valid (angle pre-checks before the full check).
  - *hub* (pairs): both spurs meet at one junction (one member's V, between the two Vs, or where the axes cross); a
    member's link to it is routed round obstacles; the trunk leaves the junction square to the spurs.
  - Candidates are built lazily in order of a straight-line estimate and checked with `finish(net, ext)`; new layouts
    also keep clear of the other corridors and every stair of the station, compare exact outlines (plates are convex
    polygons; separating-axis test) instead of discs, and accept a stair as wide as the corridor.
  - `mentryNets()` takes ~155 ms once per process / worker (most of it the new search for the 11 hard openings).
- **Room for flights**: `ENTRANCES[].y` (terrain height at the stair head, sampled by `make_data.py` from `world/tiles`)
  lets `finish` check that each member's own legs hold the risers it needs (`risersNeeded`; the stair first absorbs up to
  its riser range 0.135-0.16 m at the same length, `stairRange`) and lets `tryAlt` offer spur lengths that fit them.
  `memberPlan` first makes the same stair steeper or flatter (same riser count) before anything else. Without `y` the
  planner assumes 0.6 m extra. Rerun `make_data.py` after the terrain changes.
  The Milliy bog network (om07AR) is re-laid by this; Buyuk ipak yo'li (om00BR) keeps its layout, its 4185804596 now
  takes the extra drop with a steeper stair of the same length. All 46 network members have spurs of 0.67 m or more and
  no forced flight.
- **Side halls** (`sideOf`, `buildSide`): where the opening is in a wall beside the lower end of the stair and the usual
  corridor is squeezed or has no room for its flights: an L-shaped hall (the strip between the vestibule wall and the
  stair, plus a landing across the stair beyond its foot), walled on its outline except the opening and the stair mouth.
  The stair takes the drop with risers 0.135-0.16 m (more risers when needed). Used by Bodomzor 1775804037, Novza
  1636108186, Beruniy 5323228264.
- **End-wall lobbies** (`stubOf` / `buildLobby`): the hall reaches the farther pit corner; its back wall meets each pit
  wall's outer face where that face crosses the back line, with a tile face 2 cm off the pit's concrete; the walk passes
  in front of both corners.
- Separate corridor runs (`buildRun`) draw their walls two-sided (legs, flights, turning rooms); routes unchanged.
- Closed pavilions: a steel infill panel under the stair-well railing (two-sided).
- A forced flight on a network member now marks its route tight (the test fails on it).

## Test (`tools/tests/metroentry_test.mjs`), now strict
Removed the KNOWN station set, the `<= 27` allowance, the BADNET / `knownJumps` exemptions and the skip of squeezed
corridors. New / changed checks: every network valid and none rejected; no corridor tight; the wall-across-route check
covers every leg (first and last too) and counts a wall only if it reaches 0.2-1.8 m over the floor where the route is
walked; every collision wall of the entrance parts has a front face toward each side with floor beside it (ray at 0.9 m).
| | before | after |
|---|---|---|
| rejected networks | 10 | 0 |
| routes with a wall across them (strict check) | 27 | 0 |
| steps between corridors | 1 (Chilonzor 854338142) | 0 |
| squeezed corridors (walk not tested) | 2 | 0 |
| wall rays without a face toward a walkable side | 897 | 0 |
`metro_test` passes (258,513 checks); `gamedata_test` identical (default spawn, Toshkent, Abdulla Qodiriy, Bodomzor,
Milliy bog); `kit_build` adds no errors for mentry. Not run: `tools/olmazortest.mjs` (needs the test server on :8090).

## Renders (`design/progress/entrance_routes/`, `node design/wip/entrance_routes/shots.mjs [name]`)
toshkent_m39AE2_hub / _spur / _trunk_out, abdulla_m44BE2_link / _trunk, amir_temur_m03BE_junction,
milliy_bog_m07AR_junction, chilonzor_m10BE_junction, bodomzor_side_hall / _stair / _up, novza_side_hall / _stair,
beruniy_side_hall, minor_lobby; ref_toshkent_m39AR_* are an unchanged network for comparison.

## Tools (run from the project root)
- `node design/wip/entrance_routes/diag.mjs [station]`: rejected networks and walls crossing routes.
- `node design/wip/entrance_routes/dump.mjs <station> > d.json; tools/.venv/bin/python -I design/wip/entrance_routes/plot.py d.json out.png [pad] [cx cz half]`:
  plan of stairs, vestibules, walls, routes, networks and the OSM underground footways.

## Known / next
- In world.html some corridor and junction walls render grey (concrete-like) when away from the lit side; the same in
  unchanged networks (ref_toshkent_m39AR_junction.jpg), so it is lighting, not geometry.
- Layouts are automatic, not from the OSM footways; mapped networks (networks.json) remain possible per station.
- Long private links (Amir Temur 1777051513, Toshkent 1765136913: ~100 m) run where the old separate corridors ran.
- Ids: runtime segment ids (`mentry<id>:r<i>`, `mentrynet<net>:<i>`) and part names of the changed entrances differ;
  no buildings, furniture or containers are involved. Server gamedata of tiles with these entrances must be regenerated.
