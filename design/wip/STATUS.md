# Work in progress — status of the modular world (updated 2026-12-01; start with "OPEN NOW")

Everything needed to continue is in the repository. Worker plans that were not yet code are in `design/wip/<name>/PLAN.md`
(written on pause); unmerged code and old versions are kept beside them.

## 2026-12-18: owner decisions
- No building inside train cars (every car stays no-build, no doorway piece); roller shutters become lockable doors that roll up
  (done on branch `shutters`, below).

## 2026-12-18: next in the plan (owner)
- Firefox parity: the browser builds tiles with the same code as the server's Node tile generator (tools/gamegen.mjs). Chrome,
  Edge and Opera share Node's engine (V8) and the parity test covers them; Firefox (SpiderMonkey) and Safari (JavaScriptCore)
  were never tested. + - * / and sqrt are exact everywhere, but Math.sin / cos / atan2 / pow / exp may differ in the last bit,
  which only matters where a yes / no decision sits on a threshold (a container or door the server does not have). Run the
  parity test in Firefox (installed here at /usr/bin/firefox, no download). If tiles differ: own deterministic sin / cos in the
  tile code, or the server sends those decisions.
- Double-click hosting: Node is only needed on the machine that hosts a server (the city build's pads step and the server's tile
  generator processes); players need only a browser. Plan: bundle an official portable Node per platform in per-platform zips
  plus a small launcher (Tashkent.exe / tashkent) that builds the city on the first run, starts the server and opens the
  browser. Waiting for the owner's OK to download the Node builds from nodejs.org.

## 2026-12-18: hip roofs, sliding market doors, panel block door leaves, roller shutters (branches roofs-doors, shutters)
- Build mode: hip roof cells `hip` (outer corner), `valley` (inner corner of an L), `ridge` (ridge along the cell's middle, for
  roofs an odd number of cells wide) and `hipend` (end of such a ridge); same cost, support, collapse and rules as `slope`. Each
  cell is the lowest (valley: highest) of up to three planes; the surfaces are cut to their part of the cell (`Surf.Cut`, server
  and browser alike), so walking follows the hip lines (server/game/slope.go roofPlanes, public/src/build.js ROOF_PLANES).
  The preview picks the height that joins the cells beside it edge to edge. HANDOFF 13i.
- Market automatic doors (`mkt_glass_door`) are two sliding leaves (doors.js look `slide`, grid.js `leafLook.slide`,
  tilebuild.js `leafPose`); panel blocks (`aptpanel_entr` steel, `aptpanel_shopdoor` double glass, `aptpanel_bdoor` /
  `aptpanel_sdoor` PVC balcony doors) have real swinging leaves. All are ordinary city doors (open, lock from inside, pry, break,
  planks). New door records: the gamedata cache regenerates by itself (code hash). HANDOFF 13c.
- Tests: Go TestHipRoof; tools/openingstest.mjs (a hip corner, a ridge in the air refused); tools/hiprooftest.mjs (browser: a
  3 x 4 room with a full hip roof, the client's surface checked against the plan, screenshots); market_test / aptpanel_test check
  the leaves. Renders (local): design/progress/buildmode/.
- Roller shutters (`mkt_shutter`, `mkt_loading`, `aptpanel_shut`) are doors (branch shutters): look `roll`, kind 10, they roll
  up into their box (tilebuild.js leafPose y and scale); open, lock from inside, pry, break, planks as any city door. The
  industrial sliding gate (`ind_gate_slide`) has two sliding leaves. Tests: market_test / aptpanel_test check the shutter
  leaves; tools/shuttertest.mjs (browser, GAME_TEST_GIVE=1: opens, rolls up, locks inside, refused outside, pried, planked).
- Open: an L whose arms are an odd number of cells wide needs a ridge crossing piece (not made).

## 2026-12-18
- Dead players' bodies are carried and thrown like zombies' (gamebody.go pickUpPBody / dropPBody, shared Sim.SlideFall;
  pbody events carry d:[things, carrier] 10 times a second while carried or flying); they stay for ever unless
  players.bodyDays is set (was 3 game days fixed). carrytest covers both; PLAYER=1 tools/carryshot.mjs shows it
  across the carrier's shoulders (checked).
- Release groundwork (plan step 9): HTTPS (-tls-cert / -tls-key / -http-redirect), database backups every 6 h into
  data/backups (VACUUM INTO, newest 10 kept), admin interface on 127.0.0.1:<game port + 1000> with a token file
  (server/admin.go; tools/admin.mjs: players, accounts, kick, ban / unban, password, say, backup), bans refuse login and old
  sessions. Test tools/admintest.mjs (lane :8091). README "Running a server for others". One download:
  tools/package.mjs (git HEAD + prebuilt server and world generator for 5 platforms in bin/, 166 MB zip; start.mjs uses
  them where there is no .git or no Go; checked unpacked with no Go on PATH). Publishing it as a GitHub release waits for the
  owner.
- Metro building gaps closed (HANDOFF 13i): every stair flight is a room of its own where only walls go, across the steps (a
  station is barricaded at its wells, escalators too; elevated stations' flights and stair towers; transfer stair legs); parked
  train cars are no-build boxes (nothing in, on or under them, any grid); elevated stations are rooms on their own grid, covered
  (no rain under the roof, client rain map too) but in the outside air; tunnels and underground stations now count as covered and
  sheltered for body heat (before, players got wet in the rain underground). Tests: Go TestMetroStairFlight / TrainNoBuild /
  ElevatedCover, MetroReal* on generated tiles, tools/metrobuildtest.mjs sections 3-5. Open: walls along a flight are refused
  (no stepped walls); building in train doorways (a special piece would be needed).
- Graphics for weak machines: preset "Very low" (no shadows, 67 % scale, near detail, 1 light); first start picks a preset from
  the graphics chip (software rendering -> very low, Intel HD/UHD, Mali, Adreno, Vega 3-8 -> low, Iris Xe / Apple M / 680M ->
  medium, else high; settings.js presetForGpu); two 20 s stretches under 22 fps after the first half minute suggest a lower
  preset once (main.js slowHint). On the CPU renderer (gfxbench SOFT=1, a stand-in for a weak chip) very low draws 413 ms vs
  low 553 ms per frame (0.98 vs 1.43 M triangles, 419 vs 631 calls). Still open: a run on a real weak laptop.
- Bodies (owner: "make corpses not disappear or make it configurable; allow player to carry them and throw"): server/game/carry.go.
  Config zombies.corpseMinutes (0 = stay for ever, default) and zombies.maxCorpses (3000 loaded; the oldest goes beyond);
  bodies no longer count toward zombies.max. X picks up the body looked at / puts it down, click throws it (both hands: no
  weapon, no sprint, vault, climb or jump, ~0.7 speed); others see it across the carrier's shoulders; thrown bodies slide and
  fall from ledges. Tests: Go TestCarryBody, tools/carrytest.mjs (lane :8092; GAME_TEST_GIVE lays a body), tools/carryshot.mjs.
  Open: no carry animation for the carrier's own arms in first person.
- Parks mapped tree by tree (4+ mapped trees within ~30 m) get no generated park/wood trees (s5green.go `byMapper`, 7,694 left
  out citywide). Amir Temur Square (w802384567, replanted after the 2009 felling) draws its mapped trees young (s5YoungParks):
  open lawn round the statue as on the street panoramas. Renders (local): design/progress/landmarks/timur_square_*.jpg.
  Lawns (terrain grass layer, mats.js) tinted greener: city lawns are watered (the square looked dry brown).

## 2026-12-16 (end of day): open items for the next session
- Amir Temur statue (fam_statue.js) is a first version; owner wants a faithful, highly detailed copy. Against the photos
  (design/progress/landmarks/timur_compare.jpg, local): the rider's right arm points too steeply up (real: forward, nearly
  level), the plinth is too low and wide (real: tall polished red granite block, thin cornice, low base step), the horse is
  blobby (bigger head, arched neck, muscular legs and barrel), the cloak is a thin flag (real: heavy drape over the horse's back).
- ~~Models for Pakhtakor stadium and the Magic City castle~~ done 2026-12-18 (HANDOFF §10).

## 2026-12-16: built doors and windows, pitched roofs, more door leaves, locks (owner's list)
- Built doors / windows take planks (side kept), bolts (from one side; the other side pries with a crowbar), windows open /
  shut / smash / clear; open or broken ones are climbed through, zombies too (server/game/builtopen.go, HANDOFF 13i).
- Pitched roofs per cell: `slope` pieces (0.75 m rise, walkable, cover, held by wall tops, fall with them) and `gable` ends
  (server/game/slope.go). No hips.
- Door leaves for school, public (doors, fire / garage bays) and religious buildings (gates, wickets, arch doors); city doors
  lock from inside, from outside only a crowbar (timed) or force (HANDOFF 13c). New door records for those buildings: the
  gamedata cache regenerates by itself (code hash); untouched windows in buildings that now have a locked door may roll "shut".
- Test: tools/openingstest.mjs (protocol), Go TestBuiltOpenings / TestSlopedRoof.

## 2026-12-16: settings menu, less network and memory per player (branch settings-perf)
- Settings panel (start screen and pause menu): presets low / medium / high / ultra and their switches, view distance, FOV,
  mouse, invert Y, three volumes, FPS / ping counter; applied live (shadow filter and sky occlusion after a reload). HANDOFF 13b-2.
- Zombies and other players as binary deltas with distance rates, interpolated on the client: 8.0 -> 0.9 KB/s per player.
  Server tile memory 7.1 -> 5.4 MB (segments in mm, one piece table per tile), parity unchanged. HANDOFF 13h load test.
- Left: low preset measured only on this machine's GPU (try a real weak laptop); a "very low" with shadows off if needed;
  a key-binding page; the 13h zombie interpolation delay (~170 ms near the player) could adapt to the measured jitter.

## 2026-12-16: invisible floor, metro at real size (owner)
- "Walking on invisible ground" over metro entrance pits: a vault started in mid-jump kept the jump's rise and carried the body
  across the pit at street height. Vaults now start only from the ground (player.js tryVault); tools/pitjump.mjs checks a pit.
- Metro at real size (ade6924, world rebuilt from the metro stage, 5b75940): entrance stairs >= 4 m (pavilions 5 m, MIN_W in
  specOf), underpass corridors with square corners and L/T junctions (no round rooms; only Olmazor's sunken plaza is round),
  running tunnels 5.2 m clear per track, crown 5.3 m over the rail; 11 shallow stations 0.3-0.9 m deeper so the tunnel under
  the vestibule keeps its slab. Unchecked: wider entrance pits against nearby buildings/kerbs, wider halls against basements.
  If make_data.py is ever re-run, its OPENINGS must come from the new metro_openings.json.

## 2026-12-16: metro building, metro infested, camps, fire boards, trees, TV tower (owner's list of 2026-12-16)
- Building in the metro (Rust-like, game2 4d25878): walls, frames, barricades, floors, roofs, stairs in tunnels, halls,
  platforms, vestibules, passages; per-room build grids (`spaces`, server/game/metrobuild.go); HANDOFF 13i. Gaps: stair wells
  between hall and vestibule belong to no room; walls inside parked train cars not always refused; elevated stations open air
  (all three closed 2026-12-18, see above).
- Metro infested once (game3 87eeaab): every station/tunnel point gets zombies on first population (TileState.M), 30-45%
  soldiers, 40% of soldiers carry a gun; metro zombies never migrate or respawn (cleared stays cleared).
- Survivor camps (public/src/w/camps.js): tunnels, platforms, open ground; fire boards (furn_fireboard: fire axe, buckets,
  crowbar, shovel) in big buildings; axes on ~1 in 5 household shelves; buckets carry water. Surface camps keep inside the
  quarantine line and 20 m from it (2026-12-18, camps.js insideLine; the tile meta carries the boundary on both sides); chasing zombies follow players down (owner, 2026-12-16: intended, "this is how the game is played").
- Trees: ~35% fewer (same drop for drawing and trunks), earlier LODs (50 / 170 m), low plants hidden past 160-400 m.
- TV tower: the far stand-in thickens with distance, visible from several km (design/progress/tvtower_far, local).
- Known flake: three.js "isReady" page error from gworld.prewarm in headless tests (on main too, not a data difference).

## 2026-12-03: yard gates are doors, door strength, sledgehammer, barricaded homes
- Owner: darvoza must open / close, weak ones break, the sledgehammer breaks more doors and walls, random homes barricaded.
- Done in code (HANDOFF §13c): gate leaves as doors (fam_house gate pieces + house_ped + house_fencegate), HP by material,
  material x tool damage on the server (`server/game/doors.go`), sledgehammer door factor and wall time by wall type, 10 % of house
  plots barricaded from the seed, mahalla house windows made interactive. Check `data/test/gates/gates_check.mjs` (tile -16,-10:
  282 gate leaves, 16 / 202 plots barricaded).
- Wickets done (HANDOFF §13c "Wickets"): the wicket in a steel gate leaf is its own door (`key + 'w'`, `parent` = the leaf), the
  leaf drawn with a hole; the leaf carries it, planks on the leaf hold it, a broken leaf takes it; same rules in gamedata.js and
  server/game/doors.go. Check `data/test/gates/wicket_check.mjs` (tile -16,-10: 15 wickets), Go `TestWicket`. Door indices on tiles
  with wickets shift (states are by id, the server cache key follows the code hash).
- Open: `gate_double` when street sets are placed; a broken leaf disappears (no hanging leaf), like
  every broken door; planks are not drawn in world.html (game only). Not yet run: gamedata_test, door / zombie tests, renders.

## Decisions (from the user)
- Every building, in the city and built by the player, is made of construction-grid pieces like Project Zomboid: 1.5 m cells,
  3.0 m storeys (4.5 m shop / hall floors), walls on edges, floors on cells, stairs, roofs, attachments, in styles (`public/src/kit/grid.js`).
- The player can build with every ordinary piece. Landmarks (TV tower, domes, minarets, stadiums ...) may use custom elements marked
  `player: false`.
- Assets must stay exportable (glTF) for a possible move to Unity or Unreal.
- Delegated work: lighter model for easy tasks, stronger for complex ones, effort medium (high only when too hard). At most two renders
  at a time (the screenshot tool queues the rest). Kit families go to helpers working in parallel (rules in `AGENTS.md`).
- Colours must match concepts c01/c02 (HANDOFF §14).
- All local workers from the earlier session are **paused**; resume only when the owner says so.

## Kit families: state when paused
| File | State | Plan / extra files |
|---|---|---|
| `public/src/kit/fam_street.js` | **done** — 62 street objects, exported | — |
| `public/src/kit/fam_tree.js` | nearly done — 40 trees/shrubs; left: lod brightness check per species, night check, trim pine lod 1 and rose_a, kit_build | wants needle/scale, grass-blade and small-leaf cells in the leaf atlas; transparent texels show black |
| `public/src/kit/fam_apt4.js` | old section version (reference look); being re-done on the grid by the aptpanel work | — |
| `public/src/kit/fam_aptpanel.js` | old section parts; **worker "aptpanel" started 2026-11-17** (walk-ups incl. apt4 looks + stalinka) | `wip/aptpanel/PLAN.md`, old copy, helper draft |
| `public/src/kit/fam_apt9.js` | **done and merged** (worker "apt9", 96 min): 4 generators (band, lattice, orn, white) for 6–10 storeys, 19 pieces, 8 attachments, 15 styles; graded with `public/src/kit/palette.js`. Test `node tools/tests/apt9_test.mjs`. 12/16-storey towers not covered (newbuild) | old version `wip/apt9/fam_apt9_sections_old.js` |
| `public/src/kit/fam_newbuild.js` | old section parts, never rendered; grid version planned (towers 11–18, new-builds 6–40) | `wip/newbuild/PLAN.md` |
| `public/src/kit/fam_school.js` | **grid version written** (4 generators), not rendered; over budget on large plans (H 64.6k, institute O 125k) | — |
| `public/src/kit/fam_public.js` | **grid version written** (10 generators, 37 pieces, 27 styles), not run or rendered | uses an empty filler on wide pieces — remove, `grid.js` now supports `meta.cells` |
| `public/src/kit/fam_retail.js` | old parts; grid version planned (10 generators incl. bazaar, fuel) | `wip/retail/PLAN.md` |
| `public/src/kit/fam_industrial.js` | grid pieces + 23 styles written, generators not yet | old version in `wip/industrial/`; drop filler workaround (`meta.cells` supported) |
| `public/src/kit/fam_religious.js` | grid version, merged 2026-11-25 | `wip/religious/NOTES.md` |
| `public/src/kit/fam_house.js` | **done and merged** (worker "house"): `plot` generator, 19 archetypes, 65 styles; colour-graded to the concepts | `wip/mahalla/PLAN.md` |
| `public/src/kit/fam_tvtower.js` | ~620 lines: dimensions, full climb route data, lower-half builders; not registered or rendered | `wip/tvtower/PLAN.md` |

To resume a family, give a worker: `public/src/kit/README.md` (section "Construction grid"), its PLAN.md, its research notes
(`design/research/typologies|mahalla|tv_tower/NOTES.md`) and the rules above.

## Shared code (mine): known to-dos
- Stairs: flight length now follows the storey height (`stairCells(h)` in grid.js: 3 cells for 3.0 m, 5 for 4.5 m; records may carry
  a 4th value = cells). Every family that places its own stairs must use it — 3-cell flights on 4.5 m floors were 45° 'ladders'.
- Stair cores are switchbacks (`addStairs` in grid_base.js): flights alternate between two neighbouring columns with landings at both
  ends. Stacking every flight in one column made each flight end against the next one — use `addStairs` or copy its rule.
- Kit viewer: explicit camera position / look-at for eye-level shots inside big parts (TV tower asked for it).
- Lamp glow at night: confirmed with a night render (2026-11-17, design/progress/25_night.jpg).
- Terrain cut for metro / underpass stairs (`meta.pit` of street parts); see-through glass for shelters and kiosks.
- Placement of street furniture uses name patterns in `public/src/w/instmap.js`; fences, gas pipes and courtyard kit are not placed yet.
- Landmark buildings: 24 done in `fam_landmark.js` + the Amir Temur statue (`fam_statue.js`) (HANDOFF §10). Needs a world build for the
  Pakhtakor / Magic City / airport / Hilton keys; Pakhtakor and the Magic City castle modelled 2026-12-18 (24 landmarks).
- Player build mode (placing pieces in the game) is not started.
- Triangle load near apartment districts is high (5 M at street level); needs per-piece budgets enforced and merging of interiors.

## 2026-11-17: house plots merged (worker "house", 81 min)
- `public/src/kit/fam_house.js` from the worker: generator `plot`, 19 archetypes, 65 styles, 27 pieces. Test: `node tools/tests/house_test.mjs`
  (190 plots pass; lod0 avg 4.1 k tris, lod1 714, lod2 70). Review fix: `house_block` texture tile 3.6 → 1.6 (blocks were 2× life size).
- Pipeline bug fixed: stage 7 plots were never written to tiles. `s8_buildings.py` now emits `hp` records and plot level pads;
  re-baked terrain and repacked tiles (167,077 plots in the world).
- Worker's requested shared-file changes (not done yet): per-wing LOD 2 roofs in `shell()` (`bp.roofs`), skip posts at lod ≥ 1,
  digit atlas for house numbers in kitcanvas.js.
- Known: ~5 % of plots are shallower than the generator minimum (nz ≥ 7 → 10.5 m) and overhang at the back.

## 2026-11-17: mahalla colour pass (user: "Their colors are not compatible with initial concepts")
- fam_house.js: tints pass through `grade()` (pull toward warm loess, less saturation, -6 %), material calibration K 0.78 → 0.62,
  lilac/blue walls and blue/teal roofs muted, gas pipe kept bright yellow. Extra 1–3 fruit trees per yard (own RNG).
- Bug fixed in `public/src/w/instmap.js`: tree categories 2 (courtyard) and 7 (fruit) matched no part names (`tree_yard_*`), so about
  450 k trees city-wide were never drawn. Category 9 = grape trellis (`tree_vine_top`). Plot yard trees come from `plotTreeSpots`.
- `buildKit` now centres plots with the blueprint's own nx/nz (clamped plots were shifted).
- Colour rule for all workers added to the worker rules (now `docs/DESIGN.md` §2).
- Still open: pale ground between plots, standalone OSM houses without yard walls, heavy peeling-plaster decal, black W1 fence base.

## Next steps (in order)
1. ~~Mahalla walls from OSM~~ **done 2026-11-17:** `s7_plots.py` pass 2 detects mahalla areas from the map (16 m grid; small
   low-rise houses ≥ 70 % of building footprint within 60 m and ≥ 6 houses; closed) = 128.5 km², and gives every remaining
   house inside them a walled plot facing its nearest lane (+10,116 plots; 177,193 total; 184,646 of 200,546 houses now in
   compounds). Still open: ~10 k very tightly packed houses where no yard fits (mostly old city) stay unwalled — could be
   absorbed into the neighbouring plot instead; `landuse=residential` (828 areas) is not used yet.
2. ~~Ground cover~~ **done 2026-11-20:** earth layers in the terrain shader are warm loess (less desaturated, darker), bare earth and pads
   mix in dry grass, leaf litter and cracked ground (`SPLAT` in tilebuild.js). Variation is subtle from the air; fine at street level.
3. apt9 merged. Next workers in order: aptpanel (running), newbuild, retail, public/school/industrial fixes,
   religious merge, TV tower.
4. House worker's requested shared changes: per-wing LOD 2 roofs (`bp.roofs` in `shell()`), skip posts at lod ≥ 1, digit atlas.
5. Smaller look fixes: peeling-plaster decal too heavy (house_lime), black base on W1 fences.
6. Build-mode / resources plan (Project Zomboid style with Tashkent materials) — proposed, waiting for the owner's go-ahead.
7. ~~Triangle budget~~ **mostly done 2026-11-20:** detail-0 tiles are split into 2 x 2 blocks of 128 m, each with three sets built by the
   worker: full-detail exterior (`assemble(..., 0, 'ext')`, shown within 110 m of the block), interiors (`'int'`: upper floors,
   partitions, stairs; within 45 m) and the middle-distance version (lod 1, otherwise). Street level in apartment districts dropped
   from ~10 M to ~5.5 M triangles (district aerial 10.4 M -> 2.7 M), no visible change. Draw calls rose ~1.6k -> ~2.6k; next step if
   needed: merge materials per block, or impostor facades. Export tools pass `meta.split = false`.
8. apt9 worker's shared-file requests: `wallSlab` skip reveals at lod ≥ 1, foundation block pushed out by WT/2, pass `ytop` to
   `bp.draw`, open loggias walkable (collision), wing-depth limit for L/U masks.
- All families: use `public/src/kit/palette.js` (`grade`, `gradeRGB`) for tints so colours stay with the concepts.

## 2026-11-20: electricity like Project Zomboid, failing district by district (owner: "districts failing one by one ... other ideas too")
- Done: districts from OSM (+ Yandex check), schedule with rolling outages / brownout / blackout, rooms + ceiling lamps in every
  building, windows lit only where the room's light is on, per-district materials, real-light pool, generators (fuel, radius),
  notices, HUD, `lightsNear()` hook, test `tools/tests/power_test.mjs`. Details: HANDOFF section 13b.
- Next ideas: light switches the player can use (needs the game merge: toggling a room re-tags one building and rebuilds its
  tile); zombies drawn to lit windows; substations from OSM as repairable / defendable objectives; shop and public buildings
  keeping emergency lights a little longer; candle / lantern / torch items for the player.
- Worker copies must be synced after aptpanel finishes: grid.js, bld.js, geo.js, materials.js changed (compatible).

## 2026-11-20: doors, switches, windows, stairs (owner: "polish light switches, windows, doors ... satisfying and aligned")
- Done (HANDOFF 13c): swinging door leaves in 5 shared looks with matching frames; a light switch per room; windows can be smashed and
  boarded; clear glass is see-through; stairs rebuilt with three looks per building. Owner's bug reports fixed: gap at shop doors
  (glass and frames sat 30 cm inside the room, now inside the wall), "weird" floating stair treads.
- To do: leaves for school / public / industrial doors and mahalla gates (still baked); collision for doors and windows (needs the
  game merge); locked doors; opening windows (sash), not only smashing; sounds. (All but sounds done by 2026-12-16: leaves for
  school / public / religious doors, locking from inside and prying with a crowbar, HANDOFF 13c.)

## 2026-11-20: interiors (owner: "add something inside buildings ... random ... playable, no places where player stucks, realistic")
- Done (HANDOFF 13d): furniture parts, room typing, placer with walk tests, independent interior test; owner's bug reports fixed
  (floating washing line, stair openings without slab edge / guard rail, plinth ledge across a door).
- Next: containers / loot slots on furniture (wardrobe, fridge, shelves); collision from furniture boxes (`st.furniture`, needs the
  game merge); kitchen run often fails in rooms without a 2.5 m blank wall (fridge + table only); bigger rooms could use 2 groups.
- Construction grid vs world grid (owner's question): each building has its own 1.5 m grid rotated to its street. Player building
  snaps to the grid of the building it touches; in the open a world grid aligned to the nearest street. See the answer in chat log.

## 2026-11-20 (later): aptpanel merged; basements; guest rooms; yard slivers
- aptpanel (worker, 86 min): merged, test `tools/tests/aptpanel_test.mjs` (27 pass; exterior / interior budgets split).
- Basements, modern mehmonxona, 14 k yard slivers closed (HANDOFF 13e).
- Go multiplayer server: done (HANDOFF 13f, server/README.md). Next for multiplayer: zombies and loot on the server once the new
  world becomes the game.

## 2026-11-20 (evening): the game runs in the new city (game.html) — HANDOFF 13g
- Done: zombies follow across floors (stairs, basements), path inside buildings, stairs fixed by construction (stair_test).
- Next: landmarks in the new city, multiplayer for game.html (zombies + loot on the
  Go server), draw-call reduction (material merge per block), loot balance for the new furniture, house-vs-block overlaps in the map.

## 2026-11-20 (late): multiplayer game, server-authoritative — HANDOFF 13h
- Done: stable ids, change-list state, Node tile generator for the server, Go simulation (collision, floors, paths, zombies,
  doors, windows, barricades, containers + loot), protocol + client puppets, piece hiding (wall knock-down), data/ not served.
- Owner: multiplayer only, no single-player work.
- Next: server-side inventories / health / vitals / crafting; cars, fires, ground piles on the server; wall edits (build mode)
  over the network; corpse loot; load test for player count.

## 2026-11-25: modern Tashkent pass (owner: "Tashkent is modern city ... don't add too much ancient and Uzbek stereotypes")
- Items: Bread (was Non), Smoked sausage / Salted crackers / Candy bar / Puffer jacket replace kazy / qurt / navvot / chopon;
  Uzbek words dropped from names (hunting knife, heavy hoe, rolling pin, checkered bag); skullcaps and galoshes rare; start
  clothes T-shirt, jeans, trainers. Occupations: Police officer, Cook, Groundskeeper, Wrestler (ids unchanged).
- Zombies: skullcap 3 %, headscarf 9 %, dresses on some women only, the silk pattern on a quarter of dresses. Menu music in
  a plain minor scale. Sedans (the common white mid-size one) ~42 % of parked cars. Plov stays.
- Not changed: the baked world (yard platforms and clay ovens in private-house courtyards, real landmarks).
- Fixtures: `node tools/export_fixtures.mjs` after changing public/src/items.js or public/src/cartypes.js.

## OPEN NOW (updated 2026-12-02; one heavy job at a time: three parallel workers froze the PC on 2026-12-01)
- **Seasons, temperature, rain and snow, plants, car cabins, zombies in the cold** (owner 2026-12-10): plan and state in
  `design/wip/climate/PLAN.md`: all seven phases done (calendar and climate, rain / snow drops, lying snow, window frost, body
  heat and clothing warmth, car cabins, zombies slower in the cold, rain barrels, plants). Later: frost on car windows, splashes
  and ripples, dripping roofs, indoor planters, a farming skill.
- **Event scenes and uniforms by place** (owner 2026-12-10): ambulances with medics, National Guard posts, hazmat teams, fire
  crews; uniforms near hospitals, schools, banks: `design/wip/events/PLAN.md` (done 2026-12-10: uniforms by place, firefighter
  outfit, scenes in 6 % of tiles; needs `rm -rf data/gamedata` on the server to show in tiles generated before).
- **National Guard vehicles, ambulance, fire engine** (owner 2026-12-10, photos of the Guard's armoured truck and 4x4): done and
  merged (public/src/specialcars.js, notes in design/wip/cars_model/NOTES.md). Left: tiny turret vision windows, one rear bench in
  the fire engine. `parking()` in specialcars.js is the entry point for the event scenes.
- **Cafe terraces and Korzinka car parks** (2026-12-03, owner: terraces in front of Sapi, car parks in front of Korzinka, only
  where the ground is free). World build stage `tools/world/s11_aprons.py` (after pack + metro, ~17 s, one core) stores per
  candidate building (cafes / fast food / bakeries, Safia / Korzinka and other chains; 1,304) the free ground in front of it as
  tile key `ap` (terrace and car park polygons: no road / kerb / ariq / verge, other building or plot, water, bridge, tree, street
  object, footpath, and not the walking line = pavement within 1.8 m of the street; car parks: no pavement at all). The tile
  builder lays out inside them (`public/src/w/apron.js`, knows the chain's unit, glass front and doors): Sapi deck + tables +
  black/gold parasols + planter line (2+ tables); other cafes 4+ tables at 35 % chance; Savatcha (own stores, mahalla units
  90 m2+) a row of 4-16 bays 2 m+ off the front with a trolley shelter on 6+. Door corridors and raised ground floors
  (bp.terraces) stay clear. Items are tile furniture records (stable ids `bid:part@x,y,z`, dismantled ones respected), so
  gamegen / the server get the same FURN collision. Parts `public/src/kit/fam_terrace.js`. Now: Sapi 27 of 46 fronts (152
  tables), Korzinka 49 of 100 (473 bays, 34 shelters), other cafes 39. Checks `data/test/terrace/` (counts.mjs, check.py: 0
  overlaps with roads / buildings / doors / walking line / trees; tile.mjs one tile through the real builder). Not yet rendered.
  Not covered: Sapi in malls (mallTenants). Server tile cache must be cleared after the world update.
- **Schools built as schools** (2026-12-03, owner 2026-12-02: "if some building is school, it mainly must be school; shops or
  kitchens inside little and limited"). Of 2,716 SCHOOL-kind buildings, 701 were the plain generic box and 22 apartment blocks,
  because they fell outside every school generator's `use` range: PUBLIC under 150 m2 (620; guard lodges, annexes, small
  kindergartens), PUBLIC 150-300 m2 with 3+ storeys (40), 7+ storeys (34 PUBLIC/BLOCK generic + 9 apt9), 5-6 storeys under
  700 m2 (6 + 6 apt), BLOCK under 300 m2 (7 aptpanel), one HOUSE footprint. New generators in `fam_school.js`, taking only buildings
  no school generator took before (the 1,919 already built as schools keep their generator; their blueprints change only by the fixes below):
  `school_small` (under 300 m2 where kinder/school do not reach: annex / library / small kindergarten / lodge, 1-cell entrance on
  the tiniest; storeys as mapped when a stair hall fits, 23 strips 4.5 m deep and under 9 m long stay one storey) and
  `school_tall` (7+ storeys, and 5-6 storeys under 700 m2; institute looks, classic only up to 9). `school` also takes HOUSE.
  `pickGenerator` (grid.js) accepts `use.any` (several ranges). Fixes in `schoolBlueprint`: a stair hall is as long as the longest
  flight + a landing (classic institutes have a 4.5 m ground floor: 5-cell flights ran out of the 4-cell hall under a 3-cell
  opening) and gets its own walls when longer than a room; small plans with no room for a hall get one anywhere off the lobby;
  plans with no facade run as long as the entrance (stepped diagonal outlines; 4 institutes had no door at all) get a narrower
  one; no state emblem floating over the eaves of one-storey schools. `furnish.js`: a school with the shop flag (31 BLOCK schools
  on busy streets) had ~88 % of its ground floor as shops; now one unit of 4-12 cells at most (buffet or kiosk).
  Now: 2,642 schools on school generators (school 1,056, school_small 667, kinder 531, institute 277, gym 56, tall 55), 74
  INDUSTRIAL footprints keep `ind_office` / `ind_hall` (building=industrial/warehouse in education areas: college workshops; the
  admin building with workshops suits them; left as is). Every floor cell of every school reachable on foot, no stair problems
  (`data/test/schools/school_walk.mjs`); furnishing checked (`school_furnish.mjs`); triangles per outside wall piece as the
  family's (small 111, tall 127 vs school 121 / institute 135; `school_tris.mjs`; the biggest tall plan 499 k at lod 0, like the
  big institutes; only 2 tall plans pass 300 k, 499 k and 313 k, 8 storeys over 1,900-2,800 cells, about half interior: no simple cap
  without dropping storeys, left as is). Sports halls get lockers instead of desks (`school_gym` room programme). Tests:
  stair_test and interior_test pass; the stair failures on tiles -10,-6 / -11,11 are OFFICE buildings (fam_public), the same before
  this change. Renders `design/progress/schools/` (small_12x4, tall_17, tiny_4x4, institute_stair; cameras from
  `data/test/schools/shots.mjs`, shots with `view.mjs` on port 8423). Seen: the flat porch's emblem sat on the wall over a first-floor
  window; it is now drawn only where the wall above the entrance is blank. The floor above the entrance is almost always
  windows (684 of 691 checked), so flat porches now have no emblem at all (481 school, 219 school_small, 56 gym); a blank wall
  cell above the entrance would bring it back (owner's choice). Open: basements of ~170 schools have rooms cut off by `partition` (grid_base.js, shared);
  the pipeline still sets the shop flag on schools (s8_buildings.py).
Done 2026-12-02:
- One clean full test run of the 2026-12-01 state (35 of 35, parity needs `node server.js 8123` running).
- **`public/` folder** (owner): the browser gets only `public/` (pages, src, vendor, assets, overview.json, the built world);
  before, the game server served almost the whole project (design research and panoramas, docs, dist, world/build). Both
  servers serve only `public/` (`server/static_test.go`); `tools/build_world.mjs` moves a world built in the old layout.
  A full rebuild into `public/world` matches `tools/world.sha256` (the metro stage's entrance-survey path was fixed and now stops
  the build if the survey cannot be read; it used to fall back silently and move 40 metro openings). This also fixed the empty
  map screen and the missing area name (data/overview.json was never served); the smoke test checks the map data now.
- **Quarantine wall**: kit parts (T-walls with razor wire, floodlight masts) placed by `quarantineLine` (gamedata.js), with
  collision on both sides (blocks walking, sight, shots); `tools/qwalltest.mjs` in the full stage.
- **See-through trees** (seen by the owner in a yard): plane and yard trees with a separate lime coat had a 3 cm open band
  between the coat and the bark (`wood()` in fam_tree.js); the bark now starts inside the coat, in the same ring frame.
- **Dusk freeze**: the 0.3-0.8 s stalls came from the probes (a client-side hour jump fought by the server clock; the trace
  start). The real cost was the environment map: `pmrem.fromScene` made and disposed a material every refresh (every 0.1 game
  hour), so a shader was compiled each time (~25-40 ms). It now renders the sky into one cube target and filters it into one
  reused target (`env.js`). A dusk-to-dawn sweep on a 2-minute server day: worst frame 33 ms, no long tasks (before: 67 ms, 3).
  Probes: `data/test/freeze/` (freeze.mjs, envprobe.mjs, tracesum.mjs).
- Old single-player tools deleted (zstairs, playtest2, walltest, play.mjs with tools/scn, build_tiles.py; its output
  data/meta.json stays as frozen data).
- **Map screen data** from map/data: the world build's last stage `tools/world/s10_overview.py` writes public/overview.json
  (byte-identical to the frozen file today; it now follows map patches).
- **-16_-6 car-park fork looked at** (`design/progress/roadtunnel/fork_16_6_*.png`): drivable and walkable, with cosmetic
  flaws left: a gap where the two trench walls meet at the fork (a dark recess, trees show through its top), a dashed seam
  where two walls overlap, a visible seam across the road surface, a kerb end over a dark hole (`fam_roadtunnel.js`).
- **Chain branches** from the owner's lists added as map patches (the lists and the script were removed 2026-12-03)
  (`map/patches/chain_*.json`, 591 points: Uzum 478, Korzinka 44, Havas 43, KFC 10, Safia 8, Look 8; points within 60 m of a
  branch the map already has are skipped, 113 outside the city). Map branches missing from the lists (possibly closed) are in
  `data/test/chains/patch_report.json`, kept (the lists were collected by a community and may have gaps).
- **Pickup points** (`shop=outpost`, owner): a simple place with the worker's desk (`retail_pickup_desk`, loot `parcel_desk`), a
  try-on booth, and parcel shelves (`retail_parcel_shelf`, loot `parcels`: ordinary things people order online, 11 new
  everyday items in items.js). Own building: generator `retail_pickup`; in an apartment block: unit programme
  `retail_unit_pickup`; a pickup point just outside a private house turns the house into one. Generic sign BUYURTMA for now.
- **Tenants** (classify.py `is_tenant`): a shop, café, pharmacy or bank in an apartment block no longer turns the whole block
  into a shop (825 blocks were whole shops or pharmacies); the block keeps its flats and gets shop units (flag `tn`), and the
  mapped places take the unit nearest their map point (fam_retail.js `tenantsOf`, docs/DESIGN.md "Chains" for the rules).
- **Chains built** (looks, signs, units): Sapi (Safia), Savatcha (Korzinka; mahalla units, own supermarkets, mall anchor),
  KEFSI (KFC; units, mall food-court counter), Mayiz (Uzum pickup points). Renders: `design/progress/chains/tenants/`.
  2026-12-03: KEFSI's sign is a lightbox at night (the whole red face glows while the building has power, district or
  generator; `design/progress/chains/night/`). Pickup desks: 309 of 330 Uzum units have one (a squeezed desk, or one against
  the end wall, where the full desk does not fit; programme rows may list fallbacks `big|small|small@wall`; tenant units of
  2-3 cells count as shops; new-build blocks keep a tenant's trade instead of a plain shop). The 21 left are units the tenant
  planner put on the block's ground corridor (open). Check: `node data/test/chains/pickup_desks.mjs`.
  Buildings whose only mapped places are shops or food (no own use in the tags) are no longer that shop: a big low one is a
  mall, one with a telling name (university, business centre, hotel, museum, clinic) takes that use (classify.py `name_kind`).
  New chain names (owner): Barakalla pitsa (Bellissimo), Yevos (Evos), Qoratepa Lavash (Oqtepa), FeedTepa (Feed Up),
  Maks Yo'l (Max Way). Looks from street photos (Yandex images, style only): Yevos green and white, Qoratepa red and dark
  grey, Barakalla red with white letters, FeedTepa black with yellow and red, Maks Yo'l violet and yellow, Havas bright green
  and yellow, Loot here yellow letters on a red band (fam_retail.js LOOK, kitcanvas.js signs). Each is a unit look in blocks,
  an own-building look (fast food, lavash, pizza generators) and a food-court counter in malls (fam_market.js FC_CHAINS);
  Havas also has its own supermarket fascia. Map keys in classify.py CHAINS (rebuild needed).
- **Checked against street panoramas** (2026-12-02, views in `design/progress/chains/pano/`, cameras in
  data/test/chains/pano_views.py): Korzinka Sodiq Azimov, Muqimiy 1A (store + Sapi), Uzum Sug'alli Ota 11 match in place.
  Open: the real Sug'alli Ota 11 ground floor is about a storey up a long staircase (ours: a short flight); Rustaveli 37's real
  building is an ornate yellow 1930s house with a terrace (ours: a plain walk-up with the Sapi corner).
  Fixed on the way: half the buildings faced away from their street (s8 if/elif, since the tenant change); 4-5 storey mapped
  supermarkets were flats; windows/doors of a building over a tile edge could not be used from the next tile (client pick,
  server windowPass).
  Next (owner 2026-12-02: buildings need not copy the panoramas; take ideas for the generators, starting 2026-12-03):
  ground floors of newer towers raised a storey with a long staircase and railing (Sug'alli Ota 11); glass curtain-wall
  commercial buildings with signs above shops (Muqimiy 1A); café terraces with parasols in front of Safia; Korzinka car parks
  in front of the block (Sodiq Azimov).
  Next: the tenant model (a chain in its own building, on an apartment block's ground floor, or in a mall), then Savatcha,
  Sapi, KEFSI, Mayiz Market (Uzum style, pickup points), Loot here, Havas (docs/DESIGN.md "Chains").
1. The -16_-6 fork's wall and kerb seams above (cosmetic).
2. Then plan step 5 below: load test with simulated players, draw-call reduction.

## NEXT STEPS, in order (2026-11-20, agreed with the owner: everything server side, multiplayer only)
1. ~~**Character on the server**~~ **done 2026-11-24** (HANDOFF 13h, "The character is the server's"): inventory, clothing,
   weapon, health, wounds, infection, needs, skills, kills in `game_players`; every item action server-checked; zombie hits
   resolved on the server; weapon-based damage caps; ground piles and corpse / car-boot loot on the server too. The old
   database and the browser-saved characters were dropped (owner: nobody played yet).
2. ~~**Shared objects**~~ **done 2026-11-25** (HANDOFF 13h): cars on the server (driver-simulated, server-checked, relayed
   to passengers and players near, smooth playback; fuel, engine, crashes, alarms, seats), campfires and cooking heat, power /
   water / weather decided by the server from a config file. Bodies, other players' lights, other cars' headlights and
   zombies bumping into cars done the same day.
3. ~~**Build mode** over the network~~ **done 2026-11-25** (HANDOFF 13i): wall frames, wooden walls, windows, doorways with
   doors, plank barricades, floors, stairs on the building / world grid with planks, nails, hammer, saw and carpentry levels;
   snap preview, build menu (N); dismantle; zombies batter built pieces; city walls knocked down with a sledgehammer (bricks).
   Later the same day: city floors, ceilings, stairs, roofs and furniture can be taken down (clearing whole buildings), a
   craftable plank roof (counts as cover), repairs, prying planks off barricades. Test `tools/buildtest.mjs`.
   Collapse of unsupported pieces done 2026-11-26; planks / bolts / opening windows on built pieces and per-cell pitched
   roofs (slopes + gables) done 2026-12-16 (HANDOFF 13i). Still open: hip ends, the city's own roofs per cell.
4. ~~Zombie respawn / migration over days~~ **done 2026-11-25** (outskirts respawn, drift and background migration toward the
   centre, all in the server config; PvP as a config switch). Chat box and smooth reconnecting done the same day. Left: hordes drawn
   by noise (the owner: later).
5. ~~Load test with simulated players~~ **done 2026-12-04** (`tools/bots.mjs`, HANDOFF "Player load test"): 100 bots -> tick
   15-18 ms before, 6-9 ms after: SQLite `synchronous(NORMAL)` (WAL; every zombie-migration write waited for the disk, 3-6 ms a
   tick with nobody online, now 0.2 ms), zombies look up live players once per step with squared distances, tiles found by number
   (no Sprintf per floor lookup), the decoded tile file is let go after loading except what pristineDist needs (heap 2.1 -> 1.3 GB).
   The login rate limit now counts per address without the port and trusts X-Forwarded-For only from this machine.
   Tile memory **2026-12-04**: 11.8 -> 7.2 MB per loaded tile (no second copy of the file for the support check, compact
   segments without a stored cell list, pieces as one shared list + index); 100 bots: 2.7 -> 2.3 GB resident, 171 tiles.
   Worst case (every player alone, 9 tiles): ~65 MB per player; on 3 GB with `GOMEMLIMIT` ~30 players, grouped players far more.
   Left: Seg structs are still ~2.6 MB a tile (float64 kept for parity with the browser), players' positions go every tick within 120 m,
   every 2nd to 250 m, every 4th beyond (100 bots: 9.5 -> 6.9 KB/s per player; zombies are now the larger part). Settings menu (view distance, quality).
6. Content alongside: ~~missing building families~~ done 2026-11-25 (see below; no madrasas, owner), and
   landmark models in the new city (9 main ones done 2026-12-16, HANDOFF §10), house-vs-block overlaps in the map, loot balance for the new furniture.
7. ~~Clean-up~~ **done 2026-12-01:** single-player code deleted (old flat-map world + worker, textures, sky, landmark models,
   browser zombie AI, local loot / saves / needs); no server = an error with "Try again"; only per-account notes stay local.
8. ~~Building in the metro~~ **done 2026-12-16** (HANDOFF 13i, see the 2026-12-16 entry at the top) (owner, 2026-11-30: later): station halls, platforms and tunnels as underground structures like the
   entrance corridors, so walls, frames, barriers and doors can be built there (barricade a tunnel, live on a platform). Today
   server/game/build.go CheckPlace refuses them ("The ground is in the way"). Test in the game: block a tunnel, zombies stop.
0. **Map generation v2: done 2026-12-01** (`design/wip/mapgen_v2/PLAN.md`, docs/WORLD.md, map/README.md). The city is built
   locally from `map/data/` (64 MB in git, 204 cell files; identical world to the raw extract) + `map/patches/` (remove, tags,
   reshape, add) by `node tools/build_world.mjs` (3-4 min since 2026-12-12: the Go world generator, `design/wip/go-worldgen/PLAN.md`; start.sh runs it with --if-needed). Stable
   ids from map objects (`w123`, `r123.1`, `x-name`, plots `hw123`) in tile fields `bi` / `hi`. Spatial queries ordered
   (sorted STR tree queries in server/worldgen): four test patches change only the 9 files around them
   (`tools/tests/patchlocal/run.sh`, 15 min). Server tile cache keyed by `world/source.sha256`. No world release any more
   (release.json: only the raw map sources, on request). Published 2026-12-01; the old releases data-2026-11-30/30b were
   deleted and data-2026-11-27 keeps only the map-sources archive.
9. Release: one download (server + game) runnable locally or hosted; HTTPS, database backups, admin tools.

## 2026-11-25 (evening): roofs in three sizes, support and collapse, doors moved between doorways; eight building helpers
- Build mode (HANDOFF 13i): `roof` / `roof2` / `roof3` decks that are also the floor of the next level; structural support for city
  and built pieces with collapses spreading wave by wave (`server/game/support.go`); salvaged doors hung in broken doorways.
  Tests: `go test ./game -run Support`, `node tools/supporttest.mjs http://localhost:8090`.
- Helpers (rules: `AGENTS.md`; GPU / panorama slots: `tools/slot.sh`), each with NOTES.md in
  `design/wip/<name>/`, research in `design/research/<name>/`, renders in `design/progress/<name>/`, a test in `tools/tests/`:
  retail (`fam_retail.js`: fast food, lavash, pizza, bakery-café, café / restaurant, wedding hall, grocery, kiosk, pharmacy, phone
  shop, bank; invented names), market (`fam_market.js`: supermarkets, hypermarkets, malls with atriums and escalators, bazaars,
  material / car-part rows, petrol and methane stations), industrial (`fam_industrial.js`, 14 generators), religious
  (`fam_religious.js`: mahalla and Friday mosques, churches, synagogue; no madrasas), newbuild (`fam_newbuild.js`: Soviet towers,
  modern blocks, high-rises to 60 storeys), tvtower (`fam_tvtower.js`, its own site), metro (`fam_metro.js`, `metro_styles.js`,
  `tools/world/s9_metro.py`: 4 lines, 50 stations, tunnels, portals, viaducts, parked trains), metroentry (`fam_metroentry.js`:
  135 street entrances of 31 stations with underpasses to the vestibules).
- Shared fixes by the coordinator: `pickGenerator` sends special kinds (RELIGIOUS, MED, POLICE, FIRE, SCHOOL, FUEL, MALL) to the
  generators made for them first; furnish.js puts no rows of free items in strip rooms; `pub_clinic` crash; tree / post colliders
  limited to ground −1.5 .. +8 m (no invisible pillars in tunnels and basements) and dropped with the trees inside footprints;
  metro-entrance placement and pits through pavements (tilebuild.js); TV tower walkable decks and a far mesh (world.js).
- TV tower in the game (2026-11-26): ladders and lifts, lootable furniture, red lamps, site pads, stair-well openings
  (`design/wip/tvtower/NOTES.md` "In the game"; `tools/towertest.mjs`).
- Open (from the helpers' notes): metro: interchange passages, zombies underground, fog underground; aptpanel shop units unfurnished;
  industrial yards and fences need plot data; fast-food terraces and drive-throughs; a few metro openings face away from their
  stairs (12 entrances).
- 2026-12-03 chain looks after the owner's street photos (KFC.webp, safia.jpeg in the project root, not for git):
  KEFSI: big serif name, red bars at the band's end, red door frame, a square lit chef badge (our own drawing) on the band;
  Sapi: dark warm-grey band, white script "Sapi" + "bakery", clear glass in black frames with a yellow frosted band,
  warm pendant lamps, a glowing ceiling and floor strip and faintly glowing glass (glass_warm) give a cheap lit-room
  look while powered (no real light; materials glow_warm, glow_warm_dim, glass_warm are power-tagged in tilebuild LIT). Fix: wall options belong in the 7th
  slot of a wall entry (w[6]); shopfront frames were silently ignored before.
- 2026-12-03 sign glow rule (owner): only the named chains' signs glow at night (while the district has power):
  KEFSI, Sapi, savatcha, mayiz, Havas, Loot here, Barakalla pitsa, Yevos, Qoratepa Lavash, FeedTepa, Maks Yo'l
  (kitcanvas CHAIN_SIGNS). Filler signs (SOMSA, KAFE, MINI MARKET, OCHIQ...) glow only if the room behind them has its
  light on (grid.js signRemap: retail_brand -> retail_brand_on, sign -> mkt_sign_lit). Signs are power-tagged (tilebuild LIT).
- **Glass-front commercial buildings** (2026-12-03, `public/src/kit/fam_glassfront.js`, not rendered yet): business / shopping
  buildings of 2-6 storeys on main streets: glass shop fronts under a sign band (generic words of the retail and sign atlases),
  curtain wall (`gf_front`), ribbon windows (`gf_ribbon`) or a glass corner tower with a crown (`gf_corner`) above, composite
  cladding on sides and back, glass entrance with a canopy, flat roof with stair house and units. MALL / RETAIL / OFFICE (GROCERY
  only 3+ storey supermarket-type) on PUBLIC / BLOCK, 300-6,000 m2; `gfAccept` takes a share per kind: 572 buildings (OFFICE 439,
  RETAIL 104, MALL 16, GROCERY 13; the RETAIL generic boxes 30 -> 2). Switchback core with a hall ring, units with own doors,
  corridor upstairs, doors added outward until every room is reached. Checks in `data/test/glassfront/` (census, check: every floor
  cell reachable, no stair problems; tris: 1,980 m2 x 4 storeys 36-44 k at lod 0). Renders in design/progress/glassfront/; stair/interior tests pass on -2,6 / 17,31 / -26,1; shared basements (grid_base) leave a few store rooms cut off (as for schools).
- 2026-12-03 (later): merged glass-front buildings (fam_glassfront.js; chain buildings keep their own look) and Sapi terraces +
  Korzinka car parks (fam_terrace.js, w/apron.js, world stage tools/world/s11_aprons.py -> tile key `ap`; world build8).
  Sapi beside an own Korzinka now has its own bakery room (zone 'sapi', 4 cells deep, door to the hall, own street door).
  Fixes: school/any basement rooms are all reachable (grid_base addBasement repair pass; school_walk: 0 unreachable);
  tenant units skip the block's entrance rooms and 1-cell-deep strips (pickup desks 292 / 293); school emblem stands on the
  porch slab beside the sign where the wall above is not blank (owner wants the emblem); gate plate on both leaves.
  KEFSI logo: owner reviews 6 generated variants (simple, bold, flat; our own chef) before one replaces the drawn badge.
- 2026-12-03: KEFSI badge = the owner's pick (chef in a red circle), public/assets/tex/brands/kefsi_badge.png (256 px;
  1024 px master in design/progress/chains/kefsi_badge_1024.png). kitcanvas draws it into the retail sign canvases once it
  loads (the hand-drawn chef stays as the fallback); the badge on the fascia band is 1.12 m so balconies don't clip it.
- 2026-12-03 (evening): checked by render in the main project: Savatcha car park, school emblem on a flat porch
  slab (`data/test/schools/emblem_shot.mjs` finds such porches), gate plates now gold (`gold` less
  metallic), glass-front at night: its sign-band light strip is now `lamp_strip`, lit only while the shop room is (signRemap).
  Shop units need a 2 x 2 block of floor (bent one-cell passages are not units): all 291 pickup points have a desk.
- 2026-12-03: gate passage (darvozaxona, HANDOFF §13c): a gate set in the house's street wall (in practice O4) now leads through
  a covered passage to the yard: the gate columns through the bodies lose the ground floor (paved like the yard, no furniture, no
  cellar under it), keep the storey above and the roof, get a plaster soffit and plain walls with one door into each room beside them;
  stairs are kept off it (when they cannot be, the plot keeps its old room). Gate leaf / wicket ids unchanged. Check: house_test
  section 1b. The white line across the gate at ~0.9 m was the plinth's cap strip (not the gas pipe: that already rises over the gate as
  `house_gas_portal`); `drawWallSlab` now stops the cap at every door / gate opening (all house doors had it). Open: in deep O4 plots the passage runs the whole body depth (up to ~27 m).
- 2026-12-03 (night): house plots cleaned up (`tools/world/s7_plots.py`). Pass 3: houses still open join the plot they stand
  under or beside (that plot grows in whole cells; 661 grown) or a small group of touching houses gets one shared plot with its
  gate toward the nearest lane (3,524). Clean-up of every plot: sized in whole 1.5 m cells as the generator draws it, then cut
  back / moved a cell at a time until no wall crosses a street (round ends), footpath, water, drawn building or house, or an
  earlier plot (53,618 cut, 983 dropped). Gate pass (0.5 m flood fill per tile): the front must open onto ground that reaches
  a street, else another side becomes the front (2,142 turned) or the plot is dropped (260). 179,511 plots; 12,195 houses stay
  open (owner: fine). Check: `tools/.venv/bin/python -I data/test/plots/plots_check.py [--area tx0 tz0 tx1 tz1] [--plots
  world/build/plots.pkl]` (~2 min city-wide) -> walls x building 2, x street / path / water 0, overlaps 19, no gate access 11.
  Left: a few fronts face a canal (stage 7 water and the tile water differ there); the 19 overlaps are not looked at yet.
- 2026-12-03 (night): terraces and car parks on any side of a building. `s11_aprons.py` keeps free ground in a ring 18 m out
  from every side (was a band in front, ~21 s); `w/apron.js` takes a unit's glass on every outside wall (chainFronts carry axis
  and face) and lays out in that side's frame, the street side (+z) first, else the side with more glass. Every candidate's
  door corridors (6 m) now also stay clear of the neighbours' items. Sapi terraces 27 -> 33 of 47 (181 tables), car parks
  51 -> 54 of 104 (505 bays), other cafes 41; side terraces e.g. w1175578935, w368729538.

- Merged 2026-12-04 (was design/wip/pending/plots_settle.patch). Result of the full run: wall x building 1 (hw1447926738, a
  0.54 m corner touch: rounding), street / path / water / overlap / no gate access 0; 179,425 plots, 12,286 houses open. Its note:
  - 2026-12-03: plot leftovers (`s7_plots.py` "settle"): the water was not the cause (stage 7 and the tiles use the same polygons).
    Plots moved late were missing from the 32 m lookup grid and were checked only against earlier plots, and a plot dropped late
    let its houses be drawn again without the plots around them being cleaned again. Now: lookup grid kept up to date, re-cleans
    check every plot, and a settle loop re-cleans / re-checks gates near every change until nothing changes; gates no longer
    count a canal bank under ~1.5 m as a way in. TESTED (full stage 7 + plots_check): wall x building 2 -> 1, overlap 19 -> 0,
    no gate access 11 -> 7. The last wall x building (hw1447926738) is a 0.54 m corner touch against the 0.5 m limit: rounding.
    The 7 no-gate plots are gaps right at the raster limit that flip with the tiles' 0.1 m rounding; the gate pass now grows
    buildings and plots by 15 cm (`GM = 0.15`) to be a bit stricter than the check. (Tested 2026-12-04, see above; it needed
    `nice node tools/build_world.mjs --from plots` + `tools/.venv/bin/python -I data/test/plots/plots_check.py --plots world/build/plots.pkl`.
- Performance (2026-12-03), from the helper's note. Step 3 (kit/street mesh merging per 2 x 2 tiles) merged 2026-12-04 after testing,
  see the step-3 line below:
  
  ## Rendering performance (draw calls), 2026-12-03
  - Steps 1 and 2 merged in main a131528. Instances are shared per 4 x 4 tiles (`?ich=` sets the chunk size). Far door leaves (70-300 m) of plain looks share one stretched mesh per look and colour.
    Baseline apt 4624 calls / 27.9 ms and old 5863 / 31.7 ms -> apt 3501 / 22.5 ms and old 3801 / 23.8 ms. Renders are unchanged (0.03 % / 0.12 % of pixels differ). Light tests 14/14.
  - Measurement: `cd data/test/perf && BASE=http://localhost:8223 nice node calls.mjs --out /tmp/perf.txt` (QX=extra query). It measures 4 cameras (apt, apt2, old, aerial) and prints calls, triangles, frame times and calls by pass and kind. The script is gitignored; copy it from game2 if it is missing.
  - Step 3 merged 2026-12-04: public/src/w/kitmerge.js plus hooks in public/src/w/world.js merge the kit meshes of detail 1/2 tiles
    and every tile's street meshes per material over 2 x 2 tiles (`?kch=0` turns it off). A tile's own meshes are shown until its
    chunk is quiet for 600 ms. Fixed on testing: the default was never on (a missing `kch` read as 0).
    apt 3501 -> 2881 calls (19.6 ms/frame), apt2 3305 -> 2802, old 3801 -> 3219, aerial 3451 -> 2862; triangles up 0.4-1 M
    (chunks are culled as a whole). Renders: only tree-leaf shimmer differs. Driving at 12 m/s for 40 s
    (`data/test/perf/walk.mjs`): no stutter (max frame 67 ms vs 50 ms without). Light 14/14, full 36/36.
  - 2026-12-04: door leaves past 70 m no longer cast shadows (the sun's shadow map only covers 80-110 m and a leaf sits in its
    wall's shadow; the chunk-wide bounds made them draw into it anyway): apt 2881 -> 2485, apt2 2802 -> 2465, old 3219 -> 2609,
    aerial 2862 -> 2466 calls; renders unchanged. `PARTS=25 node data/test/perf/calls.mjs` lists the top instanced parts by draws.
    Instanced draws by family (apt, before): doors at 70-300 m 361 main + 277 shadow, far doors 238, trees ~710.
  - 2026-12-04: far door leaves (70-300 m) without handles; painted looks are one white part per look, coloured per instance;
    house / glass / pvc doors share one part per colour and height; wooden, sheet, plank and fence gates use a 1.2 x 2.5 m template.
    apt 2485 -> 2151, apt2 2465 -> 2200, old 2609 -> 2259, aerial 2466 -> 2132 calls; apt 18.2 ms, old 17.1 ms per frame.
    Checked with far leaves forced from 5 m (LOD0 = 5 in inst.js, not committed): same colours and textures; only the glass doors'
    pull bars are gone. `data/test/perf/find_leaf.mjs` finds the nearest leaves of given looks and prints camera queries.
  - 2026-12-04: instance chunks 12 x 12 tiles instead of 4 x 4 (`?ich=`): every part draws once per material and detail level for
    nearly the whole view. apt 2151 -> 1539, apt2 2200 -> 1700, old 2259 -> 1960, aerial 2132 -> 1520 calls; 16.6-17.1 ms per frame.
    Re-sorting while driving costs the same in total (~330 ms over 40 s at 12 m/s, slowest sort 8 ms; `walk.mjs` prints it); fewer
    slow frames than with 4. (6: apt 1775 / old 2040; 8: 1539 / 2279 - the old city depends on where chunk borders fall.)
  - 2026-12-04: kit/street merging over 3 x 3 tiles (was 2 x 2): apt 1539 -> 1421, apt2 1700 -> 1588, old 1960 -> 1777, aerial
    1520 -> 1390 calls; triangles +0.2-0.7 M (4 x 4: +2 M, no fewer calls). Slowest merge while driving 27 ms (2 x 2: 34 ms).
    Frame times now sit at the 60 fps cap in headless Chrome, so compare calls and triangles from here on.
  - 2026-12-04: shadow stand-ins (`public/src/w/shadowproxy.js`, `?stand=0` off): the plain materials of each near block set and
    each merged chunk cast through one position-only mesh per side setting, drawn only in the shadow pass. Building shadow draws
    ~310 -> ~20. apt 1421 -> 1114, apt2 1588 -> 1294, old 1777 -> 1499, aerial 1390 -> 1107 calls. Renders: only leaf shimmer
    (apt 16.5 h; old city aerial at 18 h 851 px). The first try lost sky occlusion: SkyOcc skipped meshes with castShadow off
    (now also viaStandIn). Stand-ins come a frame after their tile / merge (driving: max frame 67 ms, as without).
  - 2026-12-04: trees with a whitewashed trunk draw as the same tree without it past 300 m (inst.js `farOf`, the door-leaf
    mechanism with a starting detail level): apt 1114 -> 1093, apt2 1294 -> 1273, old 1499 -> 1457, aerial 1107 -> 1086 calls;
    old city aerial render 1252 px differ (leaf shimmer).
  - 2026-12-04: kit texture arrays (`?karr=0` off; HANDOFF "Performance"): textured kit materials share one material per side
    setting reading texture arrays, the material number per vertex. Merged chunks, near block sets and instanced parts draw their
    textured materials at once. apt 1093 -> 734, apt2 1273 -> 873, old 1457 -> 1007, aerial 1086 -> 734 calls (main:merged
    415 -> 168, kit0 127 -> 59). Renders: leaf shimmer only (old city street 9.9 k px, apt 22.7 k px, all in foliage). Found on
    the way: headless Chrome here loses and restores its GPU context at start; arrays must load their layers again then.
    Driving: max frame 100 ms, merges faster (slowest 28 ms).
  - 2026-12-04: untextured kit materials (metal_paint, steel, plastic, cladding, ...) join the arrays: a flat white layer and
    roughness / metalness per material in a second table. apt 734 -> 589, apt2 873 -> 689, old 1007 -> 784, aerial 734 -> 587
    calls; renders: foliage shimmer only (apt2 street 3.1 k px). Left outside: canvas, emissive, glass, alpha / foliage, noCast
    materials and the street ground materials (own shader).
  - 2026-12-06: CPU per frame and tile arrival (RTX 3060, Windows, headless Chrome 1280 x 720, offline). Main-thread time of a
    frame: spawn 6.3 -> 3.4 ms, mahalla 5.0 -> 3.0 ms, city centre 9.2 -> 4.0 ms. (1) build.js pickTest scanned every
    collision segment of the near tiles each frame for furniture (~575 k in the centre): a per-tile list, kept until the
    segments change. (2) Instanced meshes share one geometry per part, and three.js keeps one vertex array per geometry and
    program, so every instanced draw set up its attributes again (~7 k vertexAttribPointer calls a frame): each mesh now
    has its own geometry over the shared attributes (inst.js ownGeo). (3) three.js re-derives the program each time one
    material alternates between instanced and plain meshes, and for every two-pass double-sided transparent object: the
    instance group draws after the other opaque meshes (renderOrder 1) and clear glass draws in one pass (forceSinglePass).
    Renders: no pixel differs by more than 24 / 255 (old and new in one page, film grain only). Driving at 15 m/s for 40 s
    through a mahalla: worst frame 1.7 s -> ~0.17 s, long tasks 7.3 s -> ~1.1 s. A tile's doors each re-sorted the whole
    12 x 12-tile instance chunk (13.5 k sorts in the drive): `Instances.batch` sorts once; swingLeaf looked up parents
    and wicket leaves by searching the tile's leaf list (quadratic); bounding spheres of tile, merged and stand-in meshes
    read the position array directly (`w/bounds.js`, the same spheres). Left per tile arrival: applyGame ~50-100 ms
    (segments, deriveGame), joinBlocks / KitMerge.merge up to ~50-120 ms, first-time car models ~80 ms.
    GPU at 1920 x 1080 with zombies (server): centre 64 fps, mahalla 84 fps, GPU-bound (high 13.9 ms, medium 12.5, low 12.2).
    Trees cost 6.2 of 9.5 ms of scene + shadow time in the centre, the ~400 detail-0 trees 4.2 ms, mostly leaf pixels
    (shading, not overdraw between trees: front-to-back order changes < 1 %).
  - 2026-12-06: tile arrivals spread over frames. A worker's tile is queued (World.jobs) and put in place in steps for about
    5 ms a frame (World.work, at least one step; all at once while a game loads): terrain and streets; the new kit built
    off the scene in parts of ~150 k vertices; each joined block mesh; deriveGame and the collision segments made ahead;
    then one step swaps the kit and registers the collision, doors and windows together (nothing missing or doubled in
    between); then the door poses and the tile's cars one per step. Chunk merges (KitMerge) are built off the scene in
    ~150 k-vertex steps and swapped at the end (given up if a member changes); block stand-ins one block per step; both
    only when the arrivals left time in the frame. Same drive: worst frame ~130 -> ~60 ms, long tasks 10 (0.8 s) -> 1-3
    (0.05-0.2 s). Left: a car type's first model build (~30-40 ms, carmodels.js) and the swap step of a detail-0 tile
    (~15-20 ms). Frame cost, load time and renders unchanged (leaf sway only).
  - 2026-12-07: the infected redone (owner: "not ugly, just infected, black eyes; no blood"): pale natural skin, all-black
    eyes, closed mouths, no blood / bite wounds; women clearly smaller with long hair and dresses. Zombie variants picked by
    the server (HANDOFF "What the infected wear"): 29 outfits, their clothes on the corpse (protective suit, lab coat, army
    jacket, hi-vis, ...); 21 new clothing items; clothes rip into rags. Left: worn clothes do not change the player's look
    yet (needs equipment in the player snapshots and playerLook from it).
  - Next: trees lod1/lod2 (now ~1 draw per species x material x detail level; BatchedMesh would need the instanceMatrix shader code in mats.js reworked).
