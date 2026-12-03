# Road tunnels: what the failing checks of roadtunnel_test were, and the fixes (2026-11-30)

`node tools/tests/roadtunnel_test.mjs` failed 497 of 89,434 checks on the released world (data-2026-11-30) with the current
code. Every group was looked at point by point (diagnostic copies of the test that print the surface, building record and
wall behind each failure; terrain, pads, cuts from `world/build/`). Findings, grouped by cause:

## 1. The ground over the first metres of every tunnel was dug out (pipeline bug) — most groups
`s3b_streets.py` gave an open cut a round end ("the cut goes on in the next way") when its last sample was on a way end
with depth. A ramp way that ends where its tunnel way begins is exactly that, so every such portal got a round end: the
trench and the carve (`bake_terrain.py`, radius wf + 2.9 m) reached 5-10 m past the portal into the tunnel, down to 0.3 m
under the deck. Seen as:
- "covered: roof under the ground" (≈45 of 103): first covered sample 6 m in, ground 4-6 m under the roof;
- "ground over a covered tunnel holds" (≈60): the ground there was the carved pit (deck - 0.3);
- "walk: stays on the deck" (≈35): 3-5 m inside the tunnel the raster blended the pit with the natural ground, a body
  walked on that slope 0.3-0.5 m above the deck;
- a pit in the terrain over the tunnel past the portal hole, and no pavement slab over its first wf metres.
Fix: a portal end is always flat (`s3b_streets.py`, the portal test now runs before the caps rule).

## 2. Test measuring the wrong thing (changed in the test, with the reason)
- "no street surface over a depressed road" (96): all 96 points are covered samples under the carriageway of an at-grade
  road that crosses over the tunnel (checked against roads.pkl: every point lies inside an at-grade way's carriageway).
  Streets over a covered tunnel are right; the check now covers open cuts only (state 1), where a street would hide the
  trench.
- "covered: roof under the ground" / "open cut: ground carved" at the portal sample itself (≈50): the terrain is carved
  up to the portal line and the 2 m raster blends it with the natural ground; that spot is inside the portal's terrain hole
  (not drawn, the slab is the ground). Samples inside a portal hole are skipped.
- "ground over a covered tunnel holds" demanded |floor - terrain| < 0.3. Inside a map building over the tunnel the body
  stands on the building's floor (0.45 m above the pad, -10_-1), which is correct. The check now demands that the body does
  not drop: floor > terrain - 0.3 (floorAt never returns more than a step above). Points inside a portal hole are skipped
  (the slab over the portal is the ground there, the terrain under it is carved).

## 3. Real problems fixed in the tunnel family / tile builder
- **Portal building record** (`fam_roadtunnel.js`): the 'TRANSPORT' record over each portal reached 3.75 m into the
  tunnel; a body on the ground there got the deck 5-12 m below. Now 4.5 m over the cut and 3 m in (as far as the raster
  can lie within a step of the deck: a carved node at the portal line blended across one cell).
- **Ground over covered pieces is solid** (`fam_roadtunnel.js`): a sloped surface 0.08 m under every terrain sample (1 m
  apart) over each covered segment, or at the roof top + 0.03 where a building pad lies lower than that. A body on the
  ground over a tunnel inside any building record (map building, portal record, a metro entrance corridor) stays on the
  ground instead of being handed the deck below. In the open floorAt still returns the terrain (the surface is under it).
- **Deck surfaces follow the drawn deck** (`fam_roadtunnel.js`): one rectangle per segment, extended by up to wf at bends,
  reached 0.3-0.5 m above the deck on the inside of steep sharp bends (a body walked on air). The deck quads meet on the
  line through each sample square to its direction; the surfaces now do the same: strips across the way, each from the
  cut line at one sample to the next (+0.1 m), as many strips as needed to keep the overlap error under 0.08 m (1 on
  straight or flat pieces).
- **Walls at forks and junctions** (`fam_roadtunnel.js`): the walls and ledges of one piece ran across the lanes of the
  piece it meets (a fork inside a tunnel, ramps joining). Wall and ledge parts lying inside another piece's corridor at
  about the same level (within 1.5 m) are left out, drawn and in the physics (tested every ~1 m).
- **No basement over a covered tunnel** (`tilebuild.js`, shared, small): `maybeBasement` gave podvals to buildings over
  tunnels (-10_-2: basement floor 1.6 m under the ground, inside the tunnel's roof zone, its walls hanging into the tunnel).
  `roadTunnelBelow(json, cells, y)` (new export of `fam_roadtunnel.js`) marks the building's basement as tried first.
- **Buildings over an open cut** (`s8_buildings.py`): a building overlapping a trench by < 30 % kept its whole footprint;
  its ground floor and walls hung over the ramp (18_30: a 47 m floor slab 0.3 m over the deck, a wall across it). Mask cells
  within 1.15 m of a trench are now left out (43 buildings notched map-wide; 5 still dropped, as before).
- **Pavement strips over other cuts** (`s3b_streets.py`): the walkable strips on the slabs were skipped only when their
  centre lay in a trench; at bends, hairpins and neighbouring cuts a strip lay over another cut's deck (a step 0.27 m above
  it). Strips are now tested in ~1 m pieces against all trenches and their walls; the free pieces are kept.
- **Ground never under a tunnel roof** (`bake_terrain.py`): after the pads, the ground over covered segments is kept at
  least 0.05 m above the roof (a large building pad on a slope left the roof of -10_-1 5 cm out of it).

## 4. Abdulla Qodiriy: the metro and its underpasses ran through the road tunnel (0_-5)
The Abdulla Qodiriy street tunnel (OSM layer -2) lies under the station's pedestrian underpasses (layer -1); the
Yunusobod line (layer -5) under both. The pipeline put the road tunnel at the usual 7 m, so the entrance corridors
(floor ~4.8 m down) and the metro running tunnel (box top 5 m down) stood inside it: 31 "wall across the way" failures,
and a marble corridor visibly cutting the road tunnel (`design/progress/roadtunnel/aq_crossing_before.jpg`).
- `s3_roads.py`: a tunnel structure mapped at layer <= -2 gets 4.2 m more cover (roof top 5.4 m down, under the corridors).
  Only two structures in the map: Abdulla Qodiriy street (0_-5) and the Small Ring Road by the O'zbekiston line (1_8, 2_7).
- `s9_metro.py`: where a line crosses a depressed road it passes under the deck (road slab 0.6 + box + 0.3 m; a station
  hall near the crossing goes under as a whole). Only one crossing in the map (Yunusobod line at Abdulla Qodiriy); the
  station hall sinks accordingly (vestibule rise 13.5 m, under the metro test's 14 m).

## 5. Ramps that meet (pipeline)
`s3_roads.py` gave depth only to the ways on each ramp's walk path. In the -16_-6 car park, the east portal's ramp arrives
2.4 m deep at a node of the service road 25593, which is itself the west portal's ramp but at grade there: a 2.4 m step
and the deeper cut's parapet across the shallower lane (the 3 "wall across the way" failures there). Now depth spreads from
such nodes along ways that are already ramps, at their ramp grade (9 ways map-wide). Roads with no ramp of their own are
left at grade (they meet the cut at its wall, as before).
Tried and dropped: spreading into every road that meets a ramp (57 ways; 150 new failures at new junctions, e.g. -12_28),
and ending every ramp at the first junction (79 of 112 ramps; several mapped tunnels lost their cover). Both changed far
too much of the map.

## 6. Decks that overlap where depressed ways meet (2026-12-01; the last 20 failures)
The 20 "walk: stays on the deck" failures were at four junctions, not one: the -16_-6 ramp fork (31604 leaving the trench
25593 at 38 degrees, 10 checks), the -16_-6 hairpin (-4072, -1371; 2), the east end of the same car park where ramp 31605
meets 25593 and 25596 (-3992, -1456; 5) and the 18_30 hairpin where 57764 turns away from its ramp 63554 (4615, 7873; 3).
Cause, in every case: near the shared node the deck of one way lies inside the other way's corridor, and the two decks have
different grades there (one ramp at 12-14 %, the other almost level). Two kinds:
- **Small-angle forks:** the corridors overlap over the whole wedge, (wf_a + wf_b) / sin(angle) long (7.8 m at -16_-6). A
  deck descending beside a level one is up to a step below it inside its own lanes, and the test's left lane at 2 m from the
  node lies 0.36 m from the other way's centre line: the two profiles must agree there; no split of the area can fix it.
- **Junction corners (60-100 degrees, mostly the outer corner of a sharp bend beside the way that goes on straight):** the
  overlap is a patch of about 2.4 x 2.4 m by the node. There the other deck is at about the node's height whatever its grade
  (it starts there), so no profile within the ramp grade agrees; only a flat junction would, which moves whole ramps.
Fixes (general rules, no map patch: the map data is right, the cut geometry at junctions was not):
- `s3_roads.py` (after the dense profiles): at a node where two depressed ways leave less than 60 degrees apart, over the
  wedge length the shallower branch takes the deeper one's depth at the same distance from the node, and returns to its own
  at its ramp grade. A branch that climbs away from the node (another ramp going up) is left alone. Map-wide this deepens
  one dense sample (25593 next to the -16_-6 fork, 2.08 -> 2.76 m): the trench floor slopes into the fork with the ramp.
- `fam_roadtunnel.js` (drawn deck and deck surfaces, no data change): a part of a deck that lies inside another piece's
  corridor, nearer that piece's centre line than its own and above that piece's deck (by 0.05-1.5 m) is left out; only the
  affected segments are cut, in cells of about 0.5 x 0.6 m (a cell goes only when all of it lies in the other corridor, so
  no holes). Applies in 10 tiles (junctions and sharp bends); the corner patch then carries the nearer way's deck.
Tried in thought and dropped: a flat plateau at every junction (needs the -16_-6 ramp moved: 31604 needs the node >= 2.72 m
deep, 25593 west of it allows <= 2.07 m at 12 %); the deeper-wins rule at all angles (cannot fix the corners, see above, and
at the 25-degree fork at (-929, -7319), where one branch climbs away, it would have moved a whole ramp).

## 7. Seams at junctions (2026-12-03; the -16_-6 fork the owner looked at)
The -16_-6 car-park fork and hairpin were drivable and walkable but showed four flaws (`fork_16_6_*.png`). All came from
`fam_roadtunnel.js`, all were general (13 junction nodes map-wide), no data change:
1. **Gap at the fork's nose, trees seen through it:** walls inside another piece's corridor were left out in 1 m steps, so
   both walls stopped up to a metre before the point where their faces meet; between them the carved ground and the sky.
2. **Dashed seam on the walls:** the pavement slab's hole is the trench (its edge on the wall faces, `s3b_streets.py`) and every
   slab ring had a 0.5 m skirt; on straight runs that skirt lay in the plane of the wall's inner face and z-fought with it, a
   dashed line about a metre under the wall top. Next to it a hairline: ring points (decimetres) up to 0.12 m in front of the
   face showed the slab's edge across the wall.
3. **Seam across the road:** where decks overlap (the fork's wedge), cells of 0.5 x 0.6 m were left out: a staircase edge
   with steps of a few cm, and strips where both decks stayed within 5 cm of each other (z-fighting).
4. **Kerb end over a dark hole:** each record cuts its pieces on the line through the sample square to its own direction; at a
   junction the pieces of different records ended on different lines, leaving wedge-shaped holes (no deck, kerb, wall) at the
   corners between arms, and the 1 m cutting notched the inside of the sharp bends there.

Fixes, all in `fam_roadtunnel.js`:
- **Junction nodes** (a sample shared by 3+ arms of 2+ records): the arms are sorted round the node. Between two neighbours
  60 degrees or more apart (the angle under which `s3_roads.py` makes branch profiles agree) both end on the gap's bisector at
  the true mitre of their edges (deck edges, kerbs and walls meet in one corner, at the mean of the two profiles there; wall
  tops take the higher). Under 60 degrees (or when the mitre would lie past an arm's first piece) both end square at the node
  and overlap. A piece at a junction is drawn as a fan from the node (no hole round it).
- **Overlaps split exactly:** a deck leaves out the part lying in another piece's outline nearer that piece's centre line,
  unless the other deck is > 0.5 m higher or > 1.5 m lower (another level), by polygon clipping instead of cells; along the
  split the higher deck gets an asphalt riser down to the other. Same for tunnel ceilings (riser up).
- **Walls** are cut exactly: the face line at the other piece's wall face, the back line at its wall back, so two walls
  meeting at an angle close in a mitre (cut ends closed). Kerb tops are cut as areas (this piece's kerb runs to the other
  deck's edge if it comes first in the tile, else stops at the other's wall line), so the kerbs meet without overlap or gap.
- **Slabs:** no skirt where the ring's edge lies in a wall; ring points just in front of a wall face move 3 cm behind it.
- **Game surfaces:** ordinary pieces keep their strips (unchanged); pieces at a junction or with an overlap get cells of about
  0.5 x 0.6 m over what is left of their corridor, sloped like the drawn deck (a cell is kept if a corner or its centre lies in
  it: no holes along a split). A cell whose centre lies past the split takes a flat top at the lowest of its corners inside:
  first run of the test, a sloped one extrapolated a twisted corner's plane 0.2 m above the deck (1 failure at the -16_-6 east
  junction, -3992.5, -1454.4). Walls (segments) follow the drawn walls.
Checked with a small software renderer and a top-down map of all horizontal faces (scratch tools, not in the project): at all
13 junction nodes no holes and no two decks within 3 cm of each other; at -16_-6 coplanar overlapping faces went from 24 to
6 (the rest enclosed: mitre end faces, wall ends at the portals behind the headwalls).
Results: `node tools/tests/roadtunnel_test.mjs`: all 87,749 checks pass (current world, unchanged data). The family takes
29 ms on the slowest tile (1_8; was 11 ms). Renders (`design/progress/roadtunnel/fork_16_6_before_*.png` / `_after_*.png`,
same cameras, before = git HEAD code, made with `data/test/roadtunnel/views.mjs` on a static server): trench (no recess, no
dashed seam, no step across the road), corner (the node's outer corner: one kerb and wall instead of a broken kerb and an offset
wall), hairpin (no seam along the wall, kerbs turn the corners, no wall stub), forktop and hairtop (no holes, mitred corners).
Left as it is: at the 25-degree fork at -4_-29 (one branch climbs away) the walls between the two levels still stand free
where the decks are > 1.5 m apart (as before); one of them now ends in a long mitre point.

## Results (final world, built in the worktree with `tools/build_world.sh --from roads`)
| check | before (released world, current code) | after |
|---|---|---|
| `node tools/tests/roadtunnel_test.mjs` | 497 of 89,434 failed | 20 of 87,749 failed; **all 87,749 pass** after section 6 |
| `node tools/tests/metro_test.mjs` | all 258,513 pass | all 258,818 pass (also after section 6) |
| `tools/.venv/bin/python -I tools/world/check_grades.py` | 66 ways > 12 % (worst 41 %) | 64 ways (worst 15 %), unchanged by section 6 |
| `BASE=http://localhost:8125 tools/slot.sh gpu node tools/tests/gamedata_test.mjs` | — | identical (default spawn, and `auto=1&x=200&z=-1150...`) |
Stage logs: 63 tunnel structures, 112 ramps (5.83 km), 4.74 km covered, max depth 11.2 m (Abdulla Qodiriy); 43 buildings
notched over cuts, 5 dropped (as before); Yunusobod line under the road tunnel at Abdulla Qodiriy (rail <= -13.5 / -15.5 m).

Renders (`design/progress/roadtunnel/`, looked at):
- `aq_crossing_before.jpg` / `aq_crossing_after.jpg`: inside the Abdulla Qodiriy street tunnel; before, a marble metro
  corridor cut through it; after, a clean lit tunnel.
- `portal_10_1_before.jpg` / `portal_10_1_after.jpg`: a car-park portal; the slab over the tunnel now ends square at the
  portal + 3.5 m instead of a round end, and the ground behind it is no longer dug out.
- `cut_bldg_18_30_before.jpg` / `cut_bldg_18_30_after.jpg`: a ramp ran into the wall of an office building; the building
  is now notched and the ramp passes between its parts to the portal.
- `fork_16_6_top.jpg`: the -16_-6 car-park ramps (the remaining failures), before the last changes.

## Next (to continue)
1. Done (section 6): the -16_-6 fork and the three other junctions. Section 6 changes only tile -16_-6 (bin + json) of
   the world; the deck cutting in `fam_roadtunnel.js` changes how 10 tiles are built, not their data.
2. **Metro entrance corridors (not road tunnels, other owner):** the corridor building records `mentry<id>r<i>`
   (`fam_metroentry.js`) make floorAt drop a body standing on the street above any underpass corridor onto the corridor
   floor (the "below the terrain inside a building: a basement" rule). Over road tunnels the new ground surface hides it;
   elsewhere it is still there. Seen in the baseline at 0_-5 (14 checks). It needs a ground-level surface over the
   corridors, or a different record.
3. **Main tree:** after merging, rebuild from `roads` (`tools/build_world.sh --from roads`), run `node tools/world_hash.mjs
   --check` and the tests above, delete `data/gamedata/` and reset the world (generated contents of the notched buildings and
   of buildings that lost a basement change; building ids do not, since the drop count is unchanged at 5). Then publish a new
   world release with `tools/world.sha256`.
4. Optional: `tools/tests/roadtunnel_test.mjs` prints only 3 examples per group; the per-point diagnostic used here was a
   local copy that printed the surface, building and walls behind every failure (easy to rebuild from the test).

## Shared edits
- `src/w/tilebuild.js`: import of `roadTunnelBelow`; three lines in `place()` before `maybeBasement` (no basement over a
  covered road tunnel); `groundAt` passed to `buildRoadTunnels`.
- `tools/cshot.mjs`: `CSHOT_PORT` env (default 8123) to render from another checkout's static server.
- New: `tools/roadtunnel_probe.mjs` (surfaces and tunnel samples at one spot).

## World stages to rebuild
From `roads` (`node tools/build_world.mjs --from roads`): s3_roads, s3b_streets, s8_buildings, bake_terrain and s9_metro changed.
