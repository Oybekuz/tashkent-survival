# Metro — what was built (helper "metro", 2026-11-25)

## Files (mine)
| file | what |
|---|---|
| `tools/world/s9_metro.py` | stage 9: OSM subway ways → paired-track centrelines per line (smoothed, curves eased to R ≥ 120 m, stations straightened), 3 m samples, vertical profile solve (tunnel cover, station depth 10.2–11.6 m, viaduct 7.2–9.5 m, canal bridges, 40 ‰ max, vertical curves R ≥ 1500 m at station ends), structure type per sample, vestibules + openings, terrain holes over open cuts, parked trains, yard tracks, list of map buildings in the way. Outputs `world/build/metro.json`, `world/build/metro_openings.json`, `world/build/metro_exclude.json`, `world/build/metro_tiles/<k>.json`; `--install` copies the tiles to `world/metro/`. Runs in ~35 s. |
| `src/kit/fam_metro.js` | `buildMetro(mt, ctx)`: geometry + gameplay records from the tile key `mt`. Tunnels (twin cells, lining, track, contact rail, cable trays, walkway, handrail, lamps, cross passages, steps), headwalls, U-trenches (walls, coping, railing, terrain holes), ballast / embankments with fences, viaduct decks + columns + abutments + railings + lamp posts, underground stations (hall, platform, columns / vault, ceiling, lights, ornaments, track walls, staff steps, stairs or escalators, vestibule with turnstiles, ticket office, staff rooms, signs, openings), elevated stations (side platforms, glazing, vaulted roof, stair towers to the street), yard tracks, parked trains (4 parts `metro_car_*`, `metro_cab_*`). Furniture with loot: `metro_seat` (sofa), `metro_locker` (locker), `metro_kassa` (register), `metro_cabdesk` (desk), plus the shared desk / cabinet / shelf. All custom, `player: false`. |
| `src/kit/metro_styles.js` | per-station looks (from the research, 31 underground + 18 elevated), defaults, `stationStyle(name, kind)` |
| `tools/tests/metro_test.mjs` | the test (below) |
| `metro.html` | look-dev viewer: world.html with the tile workers reading `world/build/metro_tiles/` (staging) — `metro.html?offline=1&x=&z=&y=&yaw=&pitch=` |
| `design/wip/metro/INTERFACE.md`, `openings.json` | interface with metroentry (sent to `main`) |
| `design/research/metro/` | research (NOTES.md, stations/, field/, points.json) |
| `design/progress/metro/*.jpg` | renders |

## What it serves (counts from the current map)
- 4 lines as 4 centreline pieces, 68.3 km of double track: tunnels 35.0 km + 3.3 km of underground station halls, open cuts 1.0 km
  (7 tunnel mouths; 51 terrain holes in 17 tiles, at most 6 per tile), at grade 0.7 km, embankments 1.2 km, viaducts 24.2 km +
  2.1 km of elevated stations, canal bridges 0.8 km (Salar, Bozsu, Yunusobod canal).
- 50 stations: 31 underground (59 vestibules, 100 openings for 144 street entrances), 19 elevated (15 inside the map).
- 23 parked trains (17 in stations, 6 in tunnels), 92 cars, 6 seat containers + a cab desk per car.
- 90 yard track pieces (10.9 km) in depots, outside the depot halls.
- 347 tiles carry metro records; heaviest tile 64 k triangles at detail 0 (depot yards), a station tile ~20–40 k, a tunnel tile ~8–12 k.

## Rules for the next person
- Everything is data-driven from `world/build/metro.json`; ids: stations `m00..m49` (index in OSM order), openings `m37BE` …,
  trains `t000…`, furniture ids `mt:<name>@x,y,z` (world decimetres) — stable as long as OSM is not re-extracted.
- Tile seams: each tile draws only its owned 3 m segments (`own`), from a window that carries the same samples as the neighbours,
  so the two sides of a seam compute identical vertices (tested to < 2 mm).
- Physics: walls `phys.segs`, floors `phys.floors`, sloped strips / stairs `phys.ramps` — the server gets them through
  `tools/gamegen.mjs` (deriveGame) exactly like the browser.
- Detail: 0 full, 1 no sleepers / trays / handrails / rails details (~35 %), 2 nothing underground, decks and stations only.

## Test
`node tools/tests/metro_test.mjs` (staging data; `--dir world/metro` after the install, `--all` for every tile and seam): sample
spacing, gradient ≤ 40 ‰, vertical and horizontal curvature, tunnel box under the ground, viaducts above it, flat and straight
stations, vestibules and openings, segment ownership, tile windows equal the network, lining vertices coincide at every tested
seam, budgets, no NaN, ≤ 16 holes per tile, walks over the server's surfaces and walls: tunnel beds and walkways, platforms,
platform → stairs → vestibule → turnstiles → every opening (and the floor there is at the interface level), platform → tunnel
walkway, elevated platform → stair tower → street, train floors. Now: **all 255,283 checks pass** (8 s).
`node tools/tests/gamedata_test.mjs` still identical.

## Shared edits (small, additive)
- `src/w/tilebuild.js`: `buildMetro` loaded after the kit (`kitReady`; a broken metro file cannot take the world down) and called at
  the end of `buildKit` when `json.mt` exists; road-bridge abutments standing in a metro open cut stop under the deck.
- `src/w/tilework.js`: fetches `world/metro/<k>.json` (or `?metro=<dir>` on the worker url) into `json.mt`.
- `tools/gamegen.mjs`: reads `world/metro/<k>.json` (or `$METRO_DIR`) into `json.mt`.
- `src/kit/all.js`, `src/kit/load.js`: one entry each for `fam_metro.js`.

## Shared changes requested (sent to main)
1. Rebuild: `tools/.venv/bin/python -I tools/world/s9_metro.py --install`, then clear the server's tile cache
   (`data/gamedata/s<seed>/`) and restart the server. Re-run s9 after any terrain bake.
2. Stage 8 should skip the 27 map buildings in `world/build/metro_exclude.json` (elevated station platforms mapped as buildings,
   sheds over open cuts) — they stand inside the stations / trenches.
3. `src/gamedata.js` line ~98: trunk / post colliders have y range −1e9..1e9, so every tree above a tunnel or station is an invisible
   pillar underground (also in basements). Proposed: `ground(x,z) − 1.5 .. ground(x,z) + 8`.
4. Trees dropped by `dropTreesInside` keep their trunk colliders (`outdoor()` → `cols`); the metro clears trees from cuts, track and
   decks, so the colliders should be filtered with the same `foot` list.

## Known problems / not done
- Depot yard tunnels and turnouts / crossovers are not modelled (yard tracks only at grade, not into the halls; depot halls come
  from the map buildings). Interchange passages between stations are not built.
- Shahriston (side platforms in reality) is built as an island station; elevated stations all get side platforms and stair towers,
  not the real central pavilion + escalators + lift.
- Domes (Alisher Navoiy) are ceramic discs in the ceiling, not real domes; a few looks (Kosmonavtlar star chain, honeycomb lamps) are
  approximated by the shared light types.
- A few open-track samples still cross mapped streets at grade (Salar east cut 2274–2301 m, Circle line 13.99–14.08 km, Yunusobod
  5835 m, 6210/6243 m): street polygons are drawn over the track there.
- Outdoor fog of the environment applies underground (halls look hazy at 50 m).
- Lamp posts on the viaduct deck (real ones stand beside the road); noise screens and the flared column caps are not modelled.
- No zombie spawn points underground yet (zout/zin are street / building based).
- Road tunnels: see `design/research/metro/NOTES.md` (not fixable in my files).

## 2026-11-26 fixes (owner's bug reports, renders in design/progress/metro/fix/)
- Faces drawn with per-corner normals (`q4` with four normals: tunnel cell beds, walkways, flat walls, cable trays, handrails) took a
  NaN winding test and kept their vertex order, so one cell of every tunnel had its floor and side planes facing away (culled):
  looking out of / into a tunnel mouth showed the background through the floor. The mean normal now decides the winding.
- `sbox` normalises its extents (reversed boxes were inside out: turnstile lamps, train door leaves); stations at grade
  (Texnopark) get no columns under the deck.
- Station flights are solid blocks: outer side faces, a sloped top on the side walls and a closed end under the stair head (the
  underside was open and the flight looked see-through from the platform end); a wall under the stair head keeps players out.
- Test: every triangle's winding must agree with its normals (new check); all 259,137 checks pass.
- The Yunusobod cut north of the portal (report 1) holds both tracks (9.8 m between the walls); at 17:00 the west track lies in
  the wall's shadow, at 13:00 both are lit (`fix/view1_cut*.jpg`).

## 2026-11-26 round 3 (owner's reports; renders design/progress/metro/fix3/, research design/research/metro/field/yunusobod/)
- Yunusobod line by the TV tower: satellite (zoom 19) shows the line covered north of z≈−3540 (plaza, a vent kiosk, no trench) and
  open only between the mapped portals (z −3562 … −3865) in a walled trough that crosses the Bozsu ravine. Profile rules changed:
  mapped tunnels stay covered up to the mapped portal (cover relaxes only in the last 6 m); a canal / ravine bridge needs clearance
  only over the ravine itself (±25 m), so the line may run in a trough below the banks. Open stretches now: Yunusobod z −3593 …
  −3833 (was −3405 … −3940); Salar and Bozsu crossings are similarly shorter.
- Lines crossing at the same depth (Paxtakor / Alisher Navoiy, Amir Temur / Yunus Rajabiy, Oybek / Ming O'rik) intersected. The
  later line now passes ≥ 7.4 m under the earlier one (rounded ends), with its nearby station deeper (Alisher Navoiy 16 m,
  Yunus Rajabiy 17.5 m, Ming O'rik 18 m — escalators). Vestibules stay at the interface level.
- Inside tunnels: a road bridge's abutment (8 m deep) stood in the bore (the "block" of report B) and terrain skirts (dropped 4 m at
  tile edges) hung into shallow bores (the "hole" of report D). Shared edit in tilebuild.js: abutments and piers stop 0.3 m above
  the metro roof; terrain skirts stop 0.2 m above it. New test: no terrain / street / bridge vertex inside any bore.
- Cable trays and the walkway handrail stop at every cross passage (both bores). Tunnel sections are now identical at detail 0 and
  1 (a 4-segment vault at detail 1 opened lens-shaped gaps where a near tile met a middle-distance one); new seam test across details.
- Parked train cab fronts have headlights, tail lamps, a number plate and a coupler.
- Openings are chosen by the stair foot (the street-entrance survey's walk-down bearing, 14 m from the stair head) and put on the
  vestibule wall that foot stands farthest in front of: 94 openings at 58 vestibules. Remaining entrances whose foot lies beside
  the vestibule body itself: 1142950027 (m06AE), 1777744047 (m36BR), 1772595543 (m45BR).
- Tests: `metro_test.mjs` 258,917 checks pass; `--all` (every tile and seam) 668,988 pass.

## Zombies in the metro (2026-11-26, coordinator; owner: "zombies spawn in metro stations, very rare in tunnels — only at world generation; after clearing, players can live there")
- `fam_metro.js` writes spawn points into the tile's physics (`phys.zmet`: x, y, z, kind): kind 1 every 9 m along underground
  platforms, one per vestibule floor part, every 12 m on elevated platforms; kind 2 at each tunnel cross passage.
- `src/gamedata.js` / `tools/gamegen.mjs` pass them on (`zmet`), the server reads `TileFile.Zmet`; `Sim.spawnTile` (first visit of a
  tile only) puts 1 zombie at 45 % and 2 at 25 % of station points, 1 at 3 % of tunnel points (scaled by zombies.density).
- Nothing else uses them: respawns go to surface points of outskirts tiles, migrants arrive at the surface, killed zombies stay
  in the saved population. A cleared station stays clear unless zombies walk down an entrance from the street.

## 2026-11-26 transfer passages (interchanges)
- Pairs (research: stations/NOTES_stations.md "Interchanges"): Paxtakor–Alisher Navoiy, Amir Temur xiyoboni–Yunus Rajabiy,
  Oybek–Ming O'rik (all: link between the vestibules facing each other), Do'stlik–Texnopark (underground passage from Do'stlik's
  vestibule up to the street beside Texnopark's stair tower). Chinor–Qipchoq (overpass) is outside the map; Pushkin–Salar is a
  railway station.
- s9: `XPAIRS`; each station of a pair gets a transfer opening (`v.xfer`, id `mNNAX`/`mNNBX`, not an interface opening) in the side
  wall facing the other station, in the paid area between the stair head and the turnstiles; the passage (`transfers[]`, tile key
  `x`) runs 4 m straight out of each opening, then straight between them at the lower level (and at least 3.75 m under the street),
  with stair flights (0.15 / 0.30) 3 m clear of the turns. Lengths 65 / 62 / 100 / 118 m. `metro_openings.json` → `keepout`: the
  passages (centre line, width + 0.8 m, height + 0.6 m) for the street-entrance work to route around.
- fam_metro.js `drawTransfer`: granite floor and skirting, the origin station's wall finish and ceiling, mitred walls, stair treads and
  risers with handrails, ceiling lamps every 6 m (a real light every 18 m), "METRO" signs at both ends; the Texnopark exit comes up
  as an open stair with parapets in a terrain hole. Walls and floors go to the server; zombie points (zmet kind 1) every 25 m.
- Not modelled: the second, direct platform-to-platform tunnels (Amir Temur–Yunus Rajabiy, Oybek–Ming O'rik 140 m).
- Test: walks from each platform through the passage to the other line's platform (Texnopark: to the street).
- Direct platform-to-platform tunnels (2026-11-26): Amir Temur xiyoboni – Yunus Rajabiy (132 m) and Oybek – Ming O'rik (176 m;
  the real one is ~140 m). From the middle of each island platform (the bay toward the other station, clear of the end stairs) a
  3 m wide stair goes down 5.2 m through an opening in the platform floor (parapets on the sides, railing and a METRO sign at the far
  end; platform floor and surfaces cut round it) into a passage under the tracks; halfway the passage climbs the 6.8 m between the
  two lines with one flight. Records `transfers[]` with `direct: true`, station key `phole`; in `keepout` too. Tests walk from each
  platform to the other.

## 2026-11-26 station looks rebuilt from the per-station field notes (design/research/metro/stations/<slug>/NOTES.md)
- `metro_styles.js`: all 50 stations re-specified from the notes (hall type, column shape / size / pitch / colour, capitals, base bands,
  vertical inlay strips, floor palette and pattern, track-wall finish / plinth / accent, ceiling shape, light type, hall height).
- New generator features (fam_metro.js): three-vault ceilings (`ceil.shape: vault3`, Yunus Rajabiy, Abdulla Qodiriy, Tinchlik, Oybek);
  transverse arch bands on vaults (`ceil.bands`, Chorsu, O'zbekiston, Hamid Olimjon, Beruniy, Do'stlik, Buyuk Ipak Yo'li, Novza);
  column capitals `lantern` (bronze + frosted glass, Yunus Rajabiy), `cup` (Paxtakor, G'afur G'ulom, Xalqlar do'stligi, Olmazor),
  `ceramic` (Toshkent), `tulip` (Mustaqillik maydoni), `brackets` with tiered lamps (Minor, Pushkin); `col.base` carved base band,
  `col.band` vertical inlay strip (Turkiston blue, Yunusobod onyx, Oybek ceramic, Tinchlik copper, Abdulla Qodiriy grille);
  lights `rods` (Ming O'rik crystal-rod panels), `tiered` (octagonal bronze pendants), `standards` (Bodomzor cup-tree lamps with
  stools, Hamid Olimjon lamp standards), `coves` (Yunusobod LED coves + downlights); dark stone plinth band (`wall.base`);
  `hallH` per station (Yunus Rajabiy 8.8 m). Station finishes are lifted 1.45x (polished stone read too dark underground).
- Elevated stations (Halqa, Sergeli): the real shared design replaces the stair towers — island platform 102 x 10 m (tracks flare to
  12.9 m), guard rails (grey parapet + white louvres), barrel vault A (glazed lattice with alternating opaque panes, steel ribs every
  4 m, timber soffit strip) or B (dark standing-seam metal with a glazed band), mid-platform pylon with blue boards, round planter
  benches; plinth building under the deck with clad walls, pilasters, accent band, glass doors at both street ends, ground-floor
  vestibules with turnstiles, dark grid ceiling with LED squares; a 3-ribbon escalator in a glazed tube at one end (`escEnd`, from the
  notes) and a stair with a glass lift tower at the other. Texnopark keeps side platforms (as in reality).
- Not modelled from the notes: wall art (mosaics, ceramic murals, bronze reliefs) beyond coloured panels / medallions; faceted
  pyramid vault of Beruniy (approximated by bands); honeycomb lamps of Novza (glass-rod panels); Alisher Navoiy's domes are ceramic
  discs; elevated stations' tulip pier pairs under the viaduct (single round columns kept).
- Follow-ups the same day: Halqa viaduct piers are now pairs of white "tulip" piers (s9 tags each piece with its line, `ln`); the
  vault A lattice underside reads as pale frosted glazing (clear panes rendered as black holes from inside); the elevated lift tower
  sits beyond the stair's deep end so the stair approach stays clear.
- Eye-level renders next to research photos: design/progress/metro/stations/compare_{yunusobod,halqa,ozbekiston,chilonzor,redo}.jpg
  (single frames <slug>.jpg). Abdulla Qodiriy could not be rendered (GPU slot timeouts on that very dense centre tile; the tile
  builds fine in node). Yangihayot and Chinor lie beyond the generated city tiles, so they exist only in the metro data.
- Known gaps: underground halls still read warmer and hazier than the photos (world fog and lighting are not metro code); Texnopark
  side-platform view and Halqa street-level pavilion views not yet rendered.
- Google Maps addendum (2026-11-26) applied: Pushkin is now grey-white marble (#b8b8bc piers and walls, dark plinth), coffered white
  ceiling, grey granite floor, bracket lamps on the piers (the earlier pink assumption is dropped); Buyuk Ipak Yo'li has a dark
  grey-green vault with white ganch bands and a pink-beige / grey floor; Matonat light grey floor under a dark-brown soffit; O'zgarish
  chequered floor with a white perforated crown strip; Tolarik pale floor; Turon blue-grey floor under a dark corrugated vault;
  Yangiobod pale floor with a beige perforated crown strip (new `soffit` style key). Render: stations/compare_gmaps.jpg.
- Polish round after the env.js lighting fix: hall ceilings/vaults use a new smooth white `metro_ceil` material (the plaster texture
  read as dirty concrete); vault bands default to plain white facets (`ceil.bandMat: majolica` for coloured ribs: Hamid Olimjon,
  Do'stlik, Chorsu) with `ceil.bandW`; Beruniy dense faceted bands + a chandelier line every 6 m (`lightStep`); O'zbekiston wall bowl
  chandeliers on brackets (`sconces`); pylons take the column colour (Mashinasozlar red, pitch 7 m, triple white vault); cup capitals
  matte unless `col.capMetal`; floors re-paletted to polished light stone per photo; Paxtakor white cups + domes; Texnopark white
  ceiling, light floor. Halqa vault A: all panes pale glazing with slim white diagonal lattice and slimmer white ribs; elevated
  platform floors 1.5x brighter. Renders are taken mid-platform looking along the hall, clear of stair wells.
  Turon, Qipchok, Yangihayot and Chinor lie outside the generated city tiles (no render possible in world.html).
- Also: pylon size per style (`col.pl`, `col.pd`; Mashinasozlar 1.6 x 1.0 m); chandelier drop clamped so fittings stay above head
  height in halls capped low by the vestibule above (Chilonzor); side-platform elevated (Texnopark) gets a white slatted ceiling and
  a lighter floor.
- Halqa glazing no longer casts shadows: `metro_glass` gets `noCast`, and the frosted pane undersides use a new non-casting
  `metro_frost` (defMaterial in fam_metro.js; the flag already exists in materials.js, no shared edit needed). Ribs and lattice bars
  still cast. Strip lights in triple-vault halls now follow the vault surface (they were hidden above it, e.g. Mashinasozlar).

## 2026-11-27 last detail pass (renders design/progress/metro/stations/final/, sheet stations/compare_final.jpg)
- Pushkin: candelabra brackets on both long faces of every pier (dark scroll arms, gold ring tray and sleeves, seven amber glass
  candle tubes with glowing tips; new non-emissive `metro_amber` because emissive lamps ignore vertex colour). Piers, walls and floor
  re-tinted cool (`marble_01` is a warm beige scan, so grey marble needs a blue tint to read neutral); floor nearly uniform light grey.
- Bodomzor: floor pattern `stars`: light stone, two dark lines along the platform, an 8-point star inlay (dark outline, pale peach
  fill) under each lamp-standard group (`lampSpots`, shared with the standards).
- Halqa: crown soffit per station: `soffitMat: perf` (Yangiobod, O'zgarish) is a 6 m beige perforated panel (`metro_perf`, gravel
  texture as speckle) with flush square LED panels; timber strips (Yashnobod red) get white lattice trusses underneath. The mid-platform
  pylon is now slim (0.64 x 0.84 m, blue bands) and carries the double direction sign: two white boards across the platform with
  blue station names (5x7 pixel font drawn as quads, `pixText`) and arrows at the outer ends; style key `dirs: [toward -a, toward +a]`
  for every elevated island station (neighbours along the line; right-hand running decides which board names which station).
- Roof B (Tolarik and the other closed vaults): underside is a grey linear slat ceiling (`metro_slat`, shutter texture, lines along
  the platform) with rows of slim LED strips; the outside stays dark standing seam. Platform floor under B 2.0x.
- Tools: `tools/metro_station_shot.mjs` (eye-level platform render by station name), `tools/metro_compare_sheet.py`.
- Data unchanged (no s9 rerun). Tests: metro_test 258,482 checks pass; metroentry_test 221,725 pass.
- Still off: the closed-vault platform floor reads dark (lighting, not colour); halls stay warmer than the photos; the pylon reads
  grey in the shade; Yashnobod's soffit is the wood texture tinted red rather than red slats.
