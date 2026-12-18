# Handoff notes

Everything needed to pick this project up on another machine: how to move it, how it
is put together, the conventions that are easy to get wrong, what has and has not
been verified, and where to go next. `README.md` is the player-facing overview; this
file is for whoever continues development.

## 1. Moving to another computer

**Start here on a new machine:** this section (copy + setup), then section 14 (working rules and decisions), then
`design/wip/STATUS.md` (what is in progress and what is next). Section 13 describes the new world.

The project is the git repository `github.com/Oybekuz/tashkent-survival`. Large files are not in git: they are release
files listed with their checksums in `tools/release.json` (only the raw map sources, on request; textures and models are in
`public/assets/` in git). The city is built
locally from `map/data/` + `map/patches/` (docs/WORLD.md).

```
git clone https://github.com/Oybekuz/tashkent-survival.git && cd tashkent-survival
node tools/setup.mjs             # textures, go build (--dev: npm ci; --inputs: the raw map sources)
node tools/build_world.mjs       # the city from map/data (the Go world generator, a few minutes)
cd server && ./tashkent-server -addr :8080 -root .. -db ../data/server.db -day 60
# play: http://localhost:8080/  (the database starts empty: new accounts, a fresh world)
```

Needed: **Go 1.22+** (server and world generator `server/cmd/worldgen`), **Node 20+** (game generator, tools, tests),
**Google Chrome** (headless tests use `/usr/bin/google-chrome`, or set `CHROME=`). Python is no longer needed (the map
pipeline was ported to Go in 2026-12; the old Python scripts are in git history before that). Rebuilding the world from the
inputs: `docs/WORLD.md`.

The map's raw inputs must be kept exactly (they are in the map-inputs release): `tools/osm_raw/uzbekistan.osm.pbf` (the OSM
extract the whole city is built from; a newer download gives different buildings and ids), `tools/dem/` (SRTM relief) and
`map/data/districts.json` (the 12 power districts, made by hand from OSM relations, in git). Everything else in `world/build/` and `tools/cache/` is regenerated.
Never in git or in an archive: the server database (accounts, sessions, world state), the server's tile cache (rebuilt on
demand), logs.

| Path | Size | Needed for | If missing |
|---|---|---|---|
| `public/src/`, `public/vendor/`, `*.html`, `style.css`, `server.js` | 3 MB | everything | — |
| `public/assets/` | 119 MB | textures, HDRI, models (Poly Haven, CC0) | in git |
| `data/meta.json`, `public/overview.json` | 0.5 MB | map anchors (pipeline input, frozen), overview map for the map screen (both in git) | meta: frozen output of the first pipeline; overview: `node tools/build_world.mjs --from overview` |
| `public/world/tiles/`, `public/world/meta.json`, `public/world/metro/` | 150 MB | the city | world release, or `tools/build_world.sh` |
| `world/build/` | 373 MB | intermediate pipeline stages | pipeline, section 13 |
| `kit/` | 266 MB | glTF export of the building kit (for Unity/Unreal) | `node tools/kit_build.mjs` |
| `export/` | 41 MB | exported city tiles as glTF | `node tools/export_area.mjs` |
| `design/` | 14 MB in git | concepts c01/c02, research notes, plans (research photos stay local) | — |
| `tools/osm_raw/uzbekistan.osm.pbf` | 120 MB | rebuilding from OSM: **the exact extract** | map-inputs release |
| `tools/dem/` | 36 MB | SRTM relief for stage 1 | — |
| `node_modules/` | 62 MB | puppeteer-core + three for tools and tests | `npm install` |

**Keep the pbf if you care about reproducibility.** It is the Geofabrik extract
`uzbekistan-261112` (12 November 2026), sha256 starting `fcda173ed86df5f3`. Landmarks
were matched by OSM object id (table `LANDMARKS` in the first pipeline's `build_tiles.py`, removed 2026-12-02); a newer
extract may renumber or reshape those objects, and each landmark then silently falls
back to its hard-coded lat/lon without a footprint. The build log prints `matched` or
`FALLBACK` per landmark - check it after any rebuild from fresh data.

On the new machine:

```
node server.js 8123            # serve the project (developed on Node v25; 18+ works). Old game: /index.html, new world: /world.html, kit: /kit.html
npm install                    # puppeteer-core + three (tools, tests, kit export)
node tools/kit_build.mjs       # regenerate kit/ (known errors from unfinished school/public/industrial pieces are expected)
```

Screenshots: `node tools/cshot.mjs out.jpg "world.html?x=..&z=..&h=1.7&yaw=..&pitch=..&rings=2&hud=0" 9000` (also works for
`kit.html?...`). It launches Chrome from `/usr/bin/google-chrome` (`CHROME=/path` to override) with Vulkan; on a machine
without a GPU set `SOFTGL=1` (SwiftShader, ~30 s per frame). At most `RENDER_SLOTS` (default 2) renders run at once; the
rest wait for a slot. `shot.mjs` still hard-codes Vulkan: swap in `--enable-unsafe-swiftshader` there if needed.

## 2. State of the project

**Current (2026-11-20):** the game is `index.html` in the new city (sections 13–13e) and it is **multiplayer only**: the Go server
(`server/`, section 13f) runs the authoritative simulation (section 13h: zombies, doors, windows, barricades, containers, loot,
movement checks); the browser draws and proposes. What is next, in order: `design/wip/STATUS.md` (end of file). The paragraphs
below describe the original single-player game on the old flat map (`classic.html`, retired) and are kept for its history.
Its code was deleted on 2026-12-01 (STATUS step 7): the flat-map world (`public/src/world.js`, `public/src/tileworker.js`, `public/src/textures.js`,
`public/src/sky.js`, `data/tiles/`), the landmark models (`public/src/lmbuild.js`, `public/src/lmstyle.js`), the browser zombie AI and spawning,
local loot rolling, the local character / world saves and every single-player branch; sections 3–12 still name some of it.

Working and exercised by scripted tests: map streaming, enterable buildings, loot,
inventory/health/crafting/map windows, melee and firearms, zombie senses and door
breaching, barricades, campfire cooking, driving, sleep, save/continue, death, menu
flow, all 6,108 tiles through the worker. 60 fps on an RTX 3060 with 100+ zombies.

Never run in a test (code exists, logic only reviewed by reading):
power/water cut-off messages, radio broadcasts, the helicopter event, the quarantine
guns, food spoilage over days, wound infection over time, skill books, hotwiring,
fuel siphon/refuel, engine repair, the `G` context menu with a real mouse.

Never checked by a human: audio (all synthesised), mouse feel, balance.

## 3. Layout

The browser gets the `public/` folder and nothing else: the Go game server and `server.js` both serve only it (2026-12-02,
owner: "a public/ directory for actual public files"). The database, logs, tile cache (`data/`), tools, server code, design
notes and research, docs, map data and the world build's intermediate files (`world/build/`) stay outside it and are never served
(`server/static_test.go` checks it). Paths in the docs are from the project folder: `public/src/main.js` is `/src/main.js` in
the browser.

```
public/                    everything the browser loads
  index.html, style.css    the game: HUD, windows and menus (DOM overlay); world.html, kit.html, metro.html, body.html, cars.html: viewers
  vendor/                  three.module.js (r170), earcut.js (copied from three/src/extras)
  assets/                  textures, HDRI, models (in git)
  overview.json            simplified roads/water/parks/labels for the in-game map (in git)
  world/                   the built city: tiles/, meta.json, metro/ (node tools/build_world.mjs; not in git)
server.js                  static server for public/ (tools and viewers), gzip for .json/.js
world/build/               intermediate files of the world build (not served, not in git)
kit/, export/              glTF exports for other engines (not served, not in git)
data/meta.json             boundary, tile index, spawns, landmark anchors (input of tools/world/: common.py, pack_tiles.py)
data/                      otherwise the server's: database, log, config, tile cache (not served, not in git)
public/src/
  util.js        shared constants: TILE, K (building kinds), S (structure classes), RNG, geometry helpers
  collide.js     2D capsule-segment collision in a spatial hash
  player.js      controller, inventory model, combat, timed actions (needs and injuries: the server's, 13h)
  zombies.js     puppets of the server's zombies, instanced animated rendering, corpses
  vehicles.js    cars: spawn, containers, actions, driving
  fx.js          particles, blood decals, tracers, muzzle flash
  viewmodel.js   first-person hands/weapons and car cockpit (separate scene pass)
  items.js       ITEMS, loot tables, RECIPES, OCCUPATIONS, SKILLS, LORE
  ui.js          HUD, inventory/character/craft/map windows, menus
  landmarks.js   which landmark the player is in; the quarantine line (kit parts placed per game tile on its terrain)
  audio.js       WebAudio synthesis for every sound
  main.js        Game: boot, loop, interaction, events, the browser's notes per account (home, landmarks seen)
tools/
  extract.py       pbf -> tools/cache/features.pkl (nodes, lines, areas in a generous bbox)
  shot.mjs         one screenshot of any URL:        node tools/shot.mjs out.png "world.html?x=..&z=.."
```

About 7,900 lines of JS. No build step, no bundler; ES modules with an import
map for `three` in the HTML.

## 4. Coordinates and conventions (read this first)

- **World**: metres, `x` = east, `z` = **south** (three.js style), `y` up, flat ground at 0.
  Origin is the Amir Timur statue (`Lat0`, `Lon0` in server/worldgen/common.go).
  `x = (lon - LON0) * 111320 * cos(LAT0)`, `z = -(lat - LAT0) * 110540`.
- **Tiles**: 256 m. `tx = floor(x / 256)`, `tz = floor(z / 256)`, key `"tx_tz"`. Coordinates
  inside a tile file are integer **decimetres** relative to the tile's north-west corner.
- **Headings** differ by system - this bites:
  - player: `yaw` such that forward = `(-sin yaw, -cos yaw)`; compass bearing = `-yaw`
  - zombies and cars: forward = `(sin yaw, cos yaw)`
  - worker road/car angles: `atan2(dz, dx)`; cars convert with `yaw = PI/2 - ang`
  - boxes in `Geo.box(..., ang)`: local x maps to `(cos ang, sin ang)`
- **Polygons** are normalised to positive shoelace area in (x, z); for edge direction
  `(dx, dz)` the outward normal is `(dz, -dx)`.
- **Workers do not inherit the import map.** `public/src/w/tilework.js` and everything it imports
  (`tilebuild.js`, the kit, `util.js`, `public/vendor/earcut.js`) must use relative imports and
  must not import `three`.

## 5. Map pipeline

`extract.py` (about 50 s): one pass with pyosmium `FileProcessor` (locations + areas),
bbox as in server/worldgen/extract.go. Result: 38,995 tagged nodes, 105,752 lines,
383,602 areas.

`build_tiles.py` (the first pipeline's tiler, about 15 s; deleted 2026-12-02 with the single-player game it fed). Its
outputs that are still used are kept in git as frozen data: `data/meta.json` (boundary, kind/struct tables, landmarks,
spawns; read by `tools/world/common.py` and `pack_tiles.py`). The map screen's `public/overview.json` is now written by the
world build's last stage, `tools/world/s10_overview.py`, from map/data with its patches (same rules). What it did:

1. **Boundary** = convex hull of all trunk/motorway/primary ways with `ref == 'D001'`
   (the ring is named differently along its length, so match on ref, not name),
   buffered 1,500 m. 389 km².
2. **Buildings**: outer rings only (courtyards are roofed over), simplified 0.35 m,
   dropped under 9 m². Each gets a *kind* (ground-floor use, drives loot and interior)
   and a *struct* (drives facade): from `building=*`, then POI nodes inside the
   footprint (priority list `PRIORITY`), then enclosing land-use/institution zones,
   then shape heuristics for the 340k untagged `building=yes`. Levels from
   `building:levels`, else `height / 3.3`, else a default by struct.
   A shop, café, pharmacy or bank in an apartment block is a tenant (`is_tenant`): the block
   keeps its kind, gets shop units (`tn`) and each place (`pp`: tag, name, chain, grid cell) takes
   the unit nearest it (fam_retail.js `tenantsOf`, run by `GEN_HOOKS.after` in grid.js
   `pickGenerator`; malls: fam_market.js `mallTenants`). Chains glaze their unit in their look. A pickup point (`shop=outpost`) just outside a house makes the
   house a pickup point. Chain branches from the owner's lists are map patches (`map/patches/chain_*.json`).
   Tenant units skip the block's entrance rooms (a room with an outside door that is not a shop door) and
   1-cell-deep strips. A Sapi beside its own Savatcha gets its own bakery room (zone `sapi`, front third, 4 cells deep)
   and street door (fam_market.js `genStore`). Chain buildings never go to the glass-front family (`gfAccept`).
   **Shop signs** (owner, 2026-12-03): only chain signs glow by themselves (kitcanvas `CHAIN_SIGNS`); a filler sign
   lights only while the room behind it is lit (grid.js `signRemap`, same rule for walls and attachments). The KEFSI
   badge is the owner's chosen emblem `public/assets/tex/brands/kefsi_badge.png`, drawn into the sign canvases when
   loaded (mats.js refreshes the texture through `canvas.onRedraw`).
3. **Roads** densified to 40 m segments and cut per tile; rails; waterway lines buffered
   into polygons; area features clipped per tile with `shapely.clip_by_rect`.
4. **Landmarks**: `LANDMARKS` table (key, names, OSM id, fallback lat/lon, radius).
   Exports centroid, oriented bounding box `obb = [cx, cz, hw, hd, ang]` (hw along the
   long axis), simplified `poly`, and `pole = [x, z, r]` (pole of inaccessibility, used
   as dome centre). Special cases: the Chorsu dome is the most circular large building
   inside the bazaar grounds (tagged `chorsu_dome`); Pakhtakor adopts the building that
   fills its grounds.
5. **Spawns**: nearest 70-240 m² house to six hand-picked district coordinates.

Tile JSON (all keys optional):

| key | record |
|---|---|
| `b` | `[kind, struct, levels, name or 0, [x0,z0,...], landmarkKey?]` |
| `r` | `[cls, width_dm, flags, name or 0, [pts]]` - flags: 1 bridge, 2 oneway, 4 tunnel |
| `rl` | `[kind, [pts]]` - kind 1 = tram |
| `w` | `[[outer], [hole], ...]` water polygons |
| `g` | `[type, [[outer], [hole]...]]` - 1 park, 2 wood, 3 field, 4 cemetery, 5 pitch, 6 parking, 7 plaza, 8 dirt, 9 apron, 10 playground |
| `t` | flat tree coordinates |
| `p` | `[type, x, z, name]` - 1 bus stop, 2 metro entrance, 3 signal, 4 fuel, 5 fountain, 6 lamp, 7 bench, 8 waste bin |

Road classes: 0 trunk, 1 primary, 2 secondary, 3 tertiary, 4 residential, 5 service,
6 pedestrian, 7 footway/path, 8 track, 9 runway, 10 taxiway.
Kinds (`K` in `util.js`): HOUSE 0, APT 1, GROCERY 2, FOOD 3, MED 4, POLICE 5, HARDWARE 6,
INDUSTRIAL 7, SCHOOL 8, OFFICE 9, RETAIL 10, FUEL 11, RELIGIOUS 12, HOTEL 13, FIRE 14,
CULTURE 15, SHED 16, TRANSPORT 17, CANOPY 18, CONSTRUCTION 19, MALL 20, GUNSHOP 21.
Structs (`S`): HOUSE, BLOCK, PUBLIC, INDUSTRIAL, SMALL, CANOPY, CONSTRUCTION.
The Go (server/worldgen/classify.go) and JS tables must stay in sync by hand.

Present in the pickle but unused so far: `barrier=wall` (1,970) and `barrier=fence`
(1,628) lines, `building:part`, subway tunnels, admin boundaries.

## 6. Tile worker

Message in: `{ id, tx, tz, mode: 'base' | 'near', base: <site url>, clear: [x,z,r,...] }`.
The prepared tile (decoded geometry, building grid, opening plan) is cached per worker
(220 tiles), so `near` after `base` reuses the same plan and the two LODs line up.

- **base** (about 2 ms): ground meshes (`areas`, `walks`, `roads`), `far` building shells
  (openings drawn as flat dark quads), `props` (trees, shrubs, lamps, bus stops, pumps...),
  plus `cols` (round colliders x,z,r), `water` rings, `signs`, `fuel`, `bins`, `pop`.
- **near** (about 18 ms, up to ~390k vertices in a dense mahalla tile): detailed shells
  with real openings and wall thickness, interiors, and:
  `segs` Float32 `[x0,z0,x1,z1,type,ref]`, `doors[]`, `wins[]`, `furn[]`, `buildings[]`,
  `signs[]`, `cars` `[x,z,ang,seed]`, `zout` (outdoor spawn points), `zin` `[x,z,buildingIdx]`,
  `streets`, `roadsAll`.

Building generation:

- Wall thickness `WT = 0.26`; inner ring by mitred offset; collision runs on the wall midline.
- Each edge is divided into slots of `BAY = 3.2` m, centred. `planOpenings` picks doors
  (closest slot to a road sample, then farthest-from-existing; 1 door under 170 m²,
  2 under 700 m², up to 6) and windows (probability per kind in `PROF`). A slot is
  blocked if the point 1.3 m outside it lies in another building (shared walls).
- Ground floor height `H0` by struct (houses 3.0, public 3.4/4.2, industrial 3.6/5.5),
  upper floors `FH = 3.0`. Ceiling at `H0 - 0.15`.
- Facade textures cover **2 bays x 2 floors** per tile: `u = (s - slotOffset) / 6.4`,
  `v = (y - H0) / 6`, so upper-floor windows sit above ground-floor slots.
- Roofs: flat, hipped (4-corner near-rectangles) or a mansard-like inset for other houses.
- Interiors: floor, ceiling, partitions perpendicular to the longest edge with 1.1 m
  doorways, furniture along walls (`FURN`, `furnGeo`), free-standing shelf rows in shops.
- `PROF[kind]` holds window probability, storefront flag, door kind (0 wood, 1 glass,
  2 metal, 3 open frame), lock probability, floors, furniture lists.
- `clear` zones suppress trees, shrubs, lamps and parked cars around set pieces.

(The old flat map's Node worker test and its `data/tiles` were removed with the old map viewer.)

## 7. Rendering

- One `DataArrayTexture` (40 layers, 512², generated on a canvas at start-up) and one
  Lambert material patched with `onBeforeCompile` to sample it through a `uv3`
  attribute `(u, v, layer)`. Layer ids are `L` in `util.js`; adding one means bumping
  `L.COUNT` and adding a `store(L.X)` block in `textures.js`.
- **Ground is drawn without depth**: base plane `renderOrder -40`, areas `-30`,
  sidewalks `-20`, roads `-10`, all `depthTest/depthWrite: false`. Nothing can exist
  below y = 0. Landmark plazas are discs at y 0.04-0.05 in the normal depth-tested mesh.
  The ground variant of the material multiplies in a second low-frequency sample to
  hide tiling.
- **LOD**: tiles within `RB` rings (default 5, option "view distance") get `base`;
  tiles whose rectangle is within 150 m of the player get `near` (dropped beyond 235 m).
  Fog runs from `0.22 * RB * 256` to `1.06 * RB * 256`.
- **Shadows**: one directional light, ortho ±95 m around the player, snapped to texels.
  `matWorld.shadowSide = DoubleSide`, `bias -0.00022`, `normalBias 0.045`, depth range
  120-480. These values were tuned to stop sunlight leaking into interiors along
  ceiling and corner seams; with front-face-culled shadow casting the roof and the
  sun-side walls do not cast and the leak comes back.
- Viewmodel (hands, weapon, cockpit) is a second scene rendered after `clearDepth()`.
- Zombies are seven `InstancedMesh` parts (280 slots) animated on the CPU. Head and
  torso use per-face material arrays (face and blood-stain textures).
- **Canvas textures must use `getContext('2d', { willReadFrequently: true })`.** A GPU
  context loss wipes GPU-backed canvases and three then re-uploads them empty (this
  showed up as pure-black zombie heads). Headless Chrome loses the context once at
  start-up, so the tests would catch a regression.

## 8. Collision (`collide.js`)

Everything is 2D. Segments are capsules in an 8 m hash.

- Types `SEG`: WALL 0, DOOR 1, WINDOW 2, FURN 3, ROUND 4, CAR 5.
- `block` bitmask `BLOCK`: MOVE 1, SIGHT 2, SHOT 4. Walls 7; closed door 7, open 0;
  window 1 (plus 2 with two or more planks); furniture 1; trees 5; cars 5.
- `move(p, r, dx, dz, ignore)` slides a circle and returns the most interesting segment
  hit (door/window before wall) - zombies use that to decide to start thumping.
- `ray(x0, z0, x1, z1, mask, ignore)` is a DDA through the hash; `los()` wraps it.
- `ignore` matches a segment or its `owner` (cars pass themselves). The guard is
  `ignore && (...)` on purpose: without it `undefined === undefined` made every
  ownerless segment ignored and nothing collided with walls.
- Crowd separation and the player-pushes-zombie step go through `col.move`, otherwise
  a crowd squeezes individuals through shut doors.

## 9. Game systems

**Loop** (`main.js frame`): time -> `world.update` -> `landmarks.update` -> `player.update`
-> `vehicles.update` -> `zombies.update` -> `fx.update` -> `updateInteract` -> `updateEvents`
-> sky, lights, audio, viewmodel, UI -> two render passes. `hitStop(t)` scales the
simulation step to 6% for a few frames on melee hits.

**Time**: `opts.dayLen` real seconds per game day (default 3600).
`gameHours(dt) = dt * 24 / dayLen`, x60 while sleeping. Start: day 0, 09:00, "1 September".

**Player** (`player.js`): walk 3.0, sprint 5.7, sneak 1.55 m/s. Per game hour:
hunger +3.3, thirst +5.2, fatigue +4.3 (sleep -12.5 x bed quality). Injuries
(`INJ`: scratch, laceration, bite, cut, deep) carry bleed, pain, heal hours and
zombification chance (7% / 25% / 100%); infection kills over 46-74 game hours.
Zombie hit resolution is in `zombieHit` (zone weights, crowd raises bite chance,
clothing protection roll). Carry capacity `10 + 1.2 * strength + bag`.
Timed actions via `startAction(name, seconds, fn, { walk, sound, loop })`; moving
cancels unless `walk`.

**Zombies** (`zombies.js`): states idle, wander, alert (heard something), chase,
attack, stagger, down, rise, climb, dead; `thump` is an overlay while battering a
door/window. Sight 26 m by day, 10 m at night, x0.6 when the player sneaks; hearing via
`game.noise(x, z, radius, kind)`. No pathfinding: steer straight, sidestep along the
obstacle when stuck, and when the target is in a different building `routeVia` picks the
best door/window of that building. At most a few attacks land per 0.9 s window and a
moving player dodges some. Population per tile: `(2 + min(150, pop) * 0.15) * density *
dayGrowth * landmarkBoost`, capped at 46, minus `state.tiles[key].k` kills (which decay
x0.82 per day). Nothing spawns within 34 m of the player during the first game hour, 20 m afterwards.

**What the infected wear** (`ZOMBIE_VARIANTS` in `public/src/items.js`, `server/game/zombievar.go`): the server picks each
zombie's variant from its seed (half women, then by weight among that sex's variants; police zombies the police uniform) and
sends `variant * 2 + 1 for a woman` as the 10th field of the `z` snapshot; `zombies.js` dresses the body as that outfit
(`makeLook` fem / outfit / sub). A corpse carries the variant's `drops` (each by its chance) on top of the corpse loot, so a
dead hazmat zombie has the protective suit and respirator, a builder the hi-vis vest and hard hat. Clothes in the bag
(not worn) rip into rags (recipe `ripcloth`: items with `rip >= 2`). The look: sick people, not corpses; pale natural skin,
all-black eyes, no blood or wounds (owner, 2026-12-07); women smaller, narrower in the shoulders, often in long dresses,
about half with long hair (`hairF`).

**Clothes are items, both ways** (owner, 2026-12-07: "make all items inter wearable"; "prevent men wearing women's headscarf").
Every zombie look is made of real items and every wearable item can be drawn: `applyWorn` in `public/src/bodies.js` dresses a
look from worn item ids (hat, respirator, gloves, shoe kind, bag, body armour, camouflage on the army jacket / army trousers
separately, a long skirt in the trousers' colour). Players: `playerLook(id, pwear, fem)`. Zombies: `variantLook` — the first top,
trousers and shoes in the variant's `drops` (items.js `ZOMBIE_VARIANTS`) are always drawn; a hat, gloves, bag or vest only when
the roll gives it, and the roll (`variantRoll`) is the server's `VariantDrops` from the zombie's look number, so what you see on a
zombie is what its corpse can drop (`TestVariantDropParity`, fixture from `node tools/export_fixtures.mjs`). A drop with a third
field `'f'`/`'m'` is for that sex only (headscarf never on a man, doppi never on a woman). Women's items (`fem: 1`) are refused
by the server for men and ignored by `applyWorn` on a man's look; they are ready for when players can choose to be a woman
(`body.html?who=players&fem=1&wear=...`). The protective suit is one piece (hood, gloves, boot covers); the respirator is a
separate head item. Look-dev: `body.html?vars=military,hazmat,police,...&vlook=N`. Flags in the shader are decoded from
`floor(vInfo.z + 0.5)`: interpolation can leave the big flag number a hair below a whole number and flip bits.

**Body detail** (owner, 2026-12-07: "they look cheap next to the trees and cars"; owner chose improving our own code-built bodies,
and "simpler models for far ones, better for close ones"). Close-up and medium bodies use PBR (MeshStandardMaterial) with
roughness/metalness per region (`bodyRough` in bodies.js: wet eyes, leather, rubber, cloth...); the distant level keeps Lambert.
Cloth folds (`bodyFolds`) are a bump in the shader; their wobble (`bFoldW`) is crossed sine waves, because value noise has
square cells that showed as blocks on white shirts. Elbows, knees and wrists end
in ball caps, and `flatAbove`/`flatBelow` in bodyparts.js `build()` bend the normals there, so the joint shows no seam. Sleeves
follow the arm muscles (`sleeve(..., shape)`). Faces have relaxed lids and soft shade at the mouth corners. Look-dev:
`body.html?who=players&wear=<head,torso,legs,feet,hands,back;...>&cam=x,y,z,tx,ty,tz`. Budgets in tools/tests/bodies_test.mjs
(close-up 42k triangles: only the nearest 16 use it); crowd bench `body.html?crowd=200&bench=1` ~3.5 ms.

**What players wear** (owner, 2026-12-07): others see you in your clothes. Twice a second the server works out each player's
`wearKey` (head, torso, legs, feet, hands, back item ids) and sends `{t:"pwear", id, w}` to every client near them that has
not had it yet; `playerLook(id, wear)` (bodies.js) draws the torso item as an outfit (`WEAR_TORSO`: hazmat -> the suit with
its hood, labcoat -> doctor's coat, armyjacket -> camouflage, hivis -> builder's vest ...), trousers from the legs item, the
hat from the head item, a respirator as the gas mask, the pack only with a bag on the back. Never naked (owner,
2026-12-07): nothing on the torso is a plain white t-shirt, nothing on the legs plain black shorts (`F_SHORTS`). A dead player's body keeps
what it wore (`pbody.wear`). Every character is a man for now: women's clothes (`fem: 1` in items.js: dress, skirt,
headscarf) cannot be put on (`Char.Wear` refuses; the inventory offers no Wear), they rip into rags.
`body.html?who=players&wear=<head,torso,legs,feet,hands,back>;..` shows players in given clothes.

**Close combat** (owner, 2026-12-07): a zombie must get right up to you to bite: it lunges at `bite` = 0.85 m centre to
centre (`server/game/zombies.go`) and the bite lands only if you are still within 1.05 m when the lunge ends (in a car the
reach is 1.4 m more). Your reach is the weapon's `range` + the zombie's radius (0.34), so every weapon outreaches a bite.
Keys: Space jumps (about 0.6 m; against a low wall it vaults or climbs, crouching it stands up); shove / stomp is V or
the right mouse button when no gun is in hand (a gun aims with it); bare hands shove with the left button too.

**Vehicles** (`vehicles.js`): 7 types, mostly white. Per car: fuel, engine hp, key
(0 none, 1 in ignition, 2 in glovebox), locked, alarm, wreck. Arcade model with three
collision circles along the body; running zombies over damages the engine. Saved to
`state.cars[id]` once touched (`id = tileKey:index`), so a driven car reappears where
it was left.

**Containers**: furniture loot is rolled on first search from
`hash(tileKey, furnitureIndex, worldSeed)` and then stored in
`state.tiles[key].c[index]`. Fridge/freezer contents do not age until the power fails.
Dropped items become ground piles in `state.piles`. Corpses are containers but vanish
when their tile unloads.

**Events** (`updateEvents`): power fails on a random day 3-8 and water on day 3.5-9.5; weather changes
every 4-13 real minutes; radio broadcasts at 08:00 and 20:00 if a radio is carried;
one helicopter flyover between days 3 and 6; leaving the boundary polygon gets you shot.

**Save** (now): the character and the world are the server's. The browser keeps only its notes per account that the server
does not have, `localStorage['toshkent_mp_v2:<account>'] = { home, spawnName, visited, flags }` (home marker, start district,
landmarks discovered, the helicopter's day), written every 45 s and on pause/unload, deleted on death. Options in
`toshkent_opts_v1`. (The single-player save `toshkent_save_v1` and the tile state below are history.) Tile state shape:
`{ d: { i: [open, locked, hp, bars, broken] }, w: { i: [state, bars] }, c: { i: items[] }, k: kills }`
(window state 0 shut, 1 open, 2 broken, 3 broken with the glass cleared out).

**Windows (2026-12-01)**: tap `E` at a window runs its first action (open, close, clear the glass); holding `E` (0.35 s)
climbs through, trying to open a closed window first. Each window has a `lock` rolled from the seed in `gamedata.js`
(0 easy, 1 stiff: the server opens it on about every other try, 2 shut fast: smash it); in a building with a locked outside
door 80 % of the windows are shut fast. Climbing through uncleared shards may cut hands, legs or the body (clothing
protects); clearing the glass (state 3) makes it safe. Ground-floor grilles are in the window record (`grille`): those open
and break but nobody climbs through, zombies neither. The server lets a move cross a wall only inside an open, broken or
cleared window (`sim.go` `windowPass`). The climb lands on the floor on the other side (lifted onto it when it is higher than
a step), where a body has room at that floor's height (things on other storeys no longer count), straight across or a little to
the side (`main.js climb`). Climbing over a wall (2026-12-10, owner: "sometimes player can climb wall of home even when there is
roof or next floor"): the landing needs room to stand, and the body room over the wall top: no wall going on above it, no slab
over the wall or the landing, no room on either side whose ceiling (slab or roof) rests that low; an open flat roof (a top level
under 2 m) has none. Browser `gworld.js climbRoom` and server `server/game/climb.go` (`ClimbRoom`, `overWall` in `Sim.Accept`)
are the same rule; Go `TestClimbRoom`, in game `node tools/climbcheck.mjs <base>` (a yard wall, a party wall, a sunken floor
under the next slab, a window). Test: `node tools/wintest.mjs http://localhost:8090`. The server's tile cache folder
name now includes a hash of the generating code (`tiledata.go` `genCodeHash`), so kit or `gamedata.js` changes regenerate it.

**Keys**: see README. `E` runs the first action for the looked-at target, `G` opens the
full list (`actionsFor` in `main.js`).

## 10. Landmarks

Landmarks are named places in `public/world/meta.json` (`landmarks`: key, name, position, radius), from the frozen
`data/meta.json`. In the game they give the "Discovered" banner and the map marker (`public/src/landmarks.js`,
`Game.checkLandmark`). The old bespoke landmark models (`lmbuild.js` / `lmstyle.js` on the flat map) were deleted with the
single-player code on 2026-12-01; in the new city the TV tower has its own kit family (`fam_tvtower.js`).

**Landmark buildings (2026-12-16, `public/src/kit/fam_landmark.js`).** A building record of the map that carries a landmark key
(the 6th field of `b`, `spec.landmark`) is first offered to generators with `use.landmark === key` (`pickGenerator` in `grid.js`;
such generators are never picked elsewhere). `defLandmark(key, {height, model, grid})` registers both the generator `lm_<key>`
and a part `lm_<key>` (viewer / glTF export). Each landmark has `LM_DATA[key]` (tile, record frame, world outline) so the model
is drawn in the record's blueprint frame; the model (custom geometry: screens, colonnades, domes, roofs, stands) goes in
`bp.draw` for lod 0/1/2, its collision in `bp.towerPhysics` (the same hook as the TV tower, so browser and server agree), and the
enterable ground storey is ordinary grid pieces from `hall()` (perimeter with doors toward the street, partitions with doors,
rooms typed into the `lm_lobby` / `lm_foyer` / `lm_hall` programmes or bath / office / storage). Done: Hotel Uzbekistan (arched
sun-screen facade), Palace of International Forums (colonnade, blue dome), Navoi Theater (loggia, arcades, stage tower), Senate
(portico), Palace of Peoples' Friendship (pylons, crown band), Circus (arched drum, ribbed dome), Humo Arena (cushion roof),
Milliy Stadium (fins, ring roof, stands, pitch; tunnels from the concourse to the pitch), Amir Timur Museum (column ring, blue
dome), Nest One (fin-clad tower, antenna), Hilton (tower on its podium), Tashkent City Mall (lamellas, portals), North station
(stone piers, turquoise frieze, glass hall with clocks), South station (glass vault), TsUM (fin sun-screen), Chimes (clock tower,
lantern, dome), Romanov Palace (brick, crenellations, turrets, domed hall), Ezgulik arch (16 columns with muqarnas capitals,
silver roof, storks; an open landmark: `bp.openLandmark`, floor only, no walls or rooms), Mega Planet / Next / Compass malls,
Tashkent-2 departures (airport). Key fixes in the world build (`server/worldgen/classify.go` `LandmarkBuilding`, s8 overlap drop):
Pakhtakor -> the stadium bowl r9094093, Magic City -> the castle w1156064841, airport -> the departure terminal r12489357, and a
building dropped inside a larger one hands its key to it (Hilton -> its podium w791039194). These take effect with the next world
build; until then `LM_DATA[key].id` lets the test find the record.
**Pakhtakor** (`pakGeo`): the bowl is polar about the centre of the OSM inner ring (`LM_DATA.pakhtakor.inner`, the two passages
left out); for a direction the stands run from the inner ring (t = 0) to the outer outline less 1.2 m (t = 1). Running track and
pitch at ground level, 36 rows from 1.8 m to 14 m, blue seats with yellow blocks and a yellow band, roof over the west (main) stand,
four floodlight masts, the screen at the north end, a stone facade of piers over a glazed ground storey. Playable: the concourse
under the stands (t >= 0.3) is the grid storey; the stands are one walkable ramp per sector with a back parapet, aisle steps
(floors 0.36 m apart) from the track through openings in the front wall; the south marathon gate is an open passage to the track,
the players' tunnel runs from the concourse under the west stand to the track.
**Magic City castle**: light stone walls over a grid ground storey of shops, slate-blue gable roofs with dormers, the middle block's
gables to the park (east) and the back, a square keep with an octagonal belfry and a spire to 58 m, six round towers with
candle-snuffer roofs (radius fitted to the outline; their own collision, cut out of the grid floor), the gate's arch hood.
Courage monument: a memorial area with no building, nothing to key.
**Amir Temur statue** (`public/src/kit/fam_statue.js`, set piece, not a building): bronze horse and rider as a smooth signed
distance field (ellipsoids, round cones, rounded boxes, smooth union) meshed by surface nets per lod (~146k / 14k / 1.7k
triangles), a swept cloak sheet, the red granite plinth with three steps, slab joints and the gilt inscription. `MONUMENTS`
holds its place (centre of the square, facing WNW); `monumentTile(tx, tz, ground)` is called by `buildKit` in
`public/src/w/tilebuild.js` (draws in split targets 0/1, collision: a floor per step, walls round the plinth up past the horse). The upper storeys of the landmarks are not enterable (one grid storey + a model shell).
Test: `tools/tests/landmarks_test.mjs [keys]` (generator chosen, triangles per lod within budget, every vertex inside the mask,
walk check from outside to every door and ≥99 % of the floor, furniture, determinism). Renders: `tools/lmshot.mjs`.
Changing the family changes those buildings' ids/furniture after a tile rebuild (the map data is unchanged; no world stages).

The quarantine line follows the `boundary` ring: kit parts `street_quarantine_wall` (precast concrete T-wall, 3 m, razor
wire) and `street_quarantine_mast` (floodlight mast every 54 m, inside the line) in `public/src/kit/fam_street.js`. Where they
stand is worked out per game tile by `quarantineLine` in `public/src/gamedata.js` (on that tile's terrain), so `deriveGame` gives
the same collision on the browser and the server: one solid segment per 3 m slab (up to the razor wire; blocks walking, sight
and shots) and a post per mast. `Landmarks.showWall` draws the tile's slabs and masts when it loads; they go when it unloads.
Test: `tools/qwalltest.mjs` (full stage) walks into it at two spots.

## 11. Testing

`node tools/test.mjs light|full [--only a,b] [--jobs 2]` runs the test suites (`--jobs 2`: two things at once, full stage ~18 min instead of ~10 but a light load on the PC) (see `tools/test.mjs`; logs in `data/test/runs/`). The game
needs a game server: test tools start their own with `tools/testserver.sh` and log in as a throwaway account
(`tools/gametest.mjs` is the smallest example). `world.html` / `kit.html` only need the static server (`node server.js 8123`).

URL parameters for `index.html`: `auto` (skip menu, no pointer lock needed), `spawn`,
`occ`, `x`, `z`, `time`, `yaw`, `pitch`, `weather`, `rb`, `nz` (no zombies),
`ghost` (zombies ignore you), `god` (no damage).

## 12. Known gaps and ideas

Rough edges:

- Zombies can stall behind large buildings (no real pathfinding).
- Minarets and chimneys mapped in OSM as small tall buildings render as plain boxes.
- Only ground floors exist; interiors are generated, not real floor plans.
- `lamps` positions are returned by the worker but nothing draws lit lamps at night.
- Wetness is tracked and shown but has no effect; `indoorLit()` is a stub that returns false.
- Traffic-light poles and bus shelters have no or partial collision.

Natural next steps: OSM walls/fences as vaultable barriers; lit street lamps and
windows until the power fails; a coarse navigation grid for the near tiles; sound and
balance passes with a human; traits at character creation; more containers at
landmarks (bazaar stalls, train carriages, aircraft holds); gamepad support.

Tunables people will want first: zombie density formula (`zombies.js spawnTile`),
attack fairness (`atkCool`, `dodge` in `zombies.js`; `biteP` in `player.js`), loot
(`T` tables in `items.js`), car frequency (`pPark`, `pJam`, the `13 * 4` cap in
`tileworker.js buildNear`), need rates (`player.js tickNeeds`), day length and view
distance (settings menu).

## 13. World v2 (in progress, 2026-11-17): terrain, water, streets, grid buildings

The world is being rebuilt in a new pipeline next to the old one (the old game still runs from `data/`). Viewer: `world.html`
(`?x=&z=&h=1.7&yaw=&pitch=&time=&weather=&rings=`, WASD + drag, G toggles walk/fly). Part viewer: `kit.html` (see `public/src/kit/README.md`).
Status of all work in progress: `design/wip/STATUS.md`.

Build order (`node tools/build_world.mjs [--from stage]`; each stage is `server/tashkent-worldgen <stage>`, code in `server/worldgen/`):
| Stage | Code | Output |
|---|---|---|
| 1 relief | `relief.go` (SRTM window in `map/data/relief.i16.gz`) | `world/build/relief8.npy` (8 m, game coords, y = 0 at Amir Timur) |
| 2 water | `water.go` | `world/build/water.json.gz`, `water_table8.npy` |
| 3 roads, bridges | `s3roads.go`, `s3streets.go` | `roads.json.gz` (3D profiles, lifted bridges + ramps), street polygons per tile |
| 5 cover, trees, furniture | `s5green.go` | `areas`, `s5_street_tiles` (1.1 M trees, 89 k street objects) |
| 7 house plots | `plots.go` | `plots.json.gz` (177 k walled plots with archetypes: pass 1 along lanes, pass 2 every house inside detected mahalla areas) |
| 8 buildings | `s8buildings.go` | footprints as 1.5 m cell masks per tile, building pads |
| bake | `bake.go` | `public/world/tiles/<tx>_<tz>.bin.gz` (2 m heights + ground cover, parallel) |
| pack | `pack.go` | `public/world/tiles/<tx>_<tz>.json`, `public/world/meta.json` |
Re-run from the changed stage down; bake and pack always last. Stage 8 also writes the
stage-7 house plots into the tiles (`hp` records) and their level pads; without it no mahalla house is drawn.

Detail levels: whole tiles switch between detail 0 / 1 / 2 by distance (`NEAR_IN`, `FAR_IN` in `public/src/w/world.js`); inside a
detail-0 tile, each 128 m block switches between its full-detail exterior, its interiors and its middle-distance version every frame
(`EXT_IN/OUT`, `INT_IN/OUT`; mesh names `k:<material>|<block><set>`, sets '0', 'i', '1'). `assemble(g, bp, lod, part)` takes
`part = 'all' | 'ext' | 'int'`; collision records are always complete.

Runtime: `public/src/w/` (env, post stack and sky from the chosen art direction; tile worker; instanced trees/furniture), `public/src/kit/`
(construction grid `grid.js`, base styles + generic generator `grid_base.js`, one `fam_*.js` per building type).
Export: `node tools/kit_build.mjs` (every part and grid piece in every style → `kit/*.gltf`), `node tools/export_area.mjs tx tz [tx1 tz1]`
(built city tiles → `export/`, about 40 MB per tile at full detail). Research behind the kit: `design/research/*/NOTES.md`.

Tile records added by the new pipeline (tile-local decimetres, heights in cm): `b` grid buildings
`[x, z, y, ang_mrad, nx, nz, levels, seed, flags, kind, struct, runs, landmark?]` (runs = cell mask, alternating
outside/inside run lengths); `hp` house plots `[arch, x, z, y, ang_mrad, W, D, seed, flags, verge]` (arch indexes
`meta.archetypes`; flags 1 left, 2 right, 4 rear neighbour, 8 narrow, bits 4–5 gas-pipe mode); `t` trees
`[category, x, z, seed]` flat (0 big plane … 7 fruit, 8 shrub; runtime adds 9 = grape trellis from plot yards);
`f` street furniture `[type, x, z, yaw]` flat. Part names for tree/furniture categories: `public/src/w/instmap.js`.

Kit and generators: `public/src/kit/README.md`. Viewers: `kit.html?gen=<generator>&nx=&nz=&levels=&seeds=1,2,3` and
`kit.html?fam=<family>` / `?part=<name>`. Tests: `node tools/tests/house_test.mjs` (house plots).

## 13b. Power grid and electric lighting (2026-11-20)

Project Zomboid-style electricity, district by district (owner's choice).
- **Districts:** the 12 Tashkent districts from OSM boundary relations (cross-checked against Yandex Maps, screenshots in
  `design/research/power/`, tool `tools/ymap.mjs`) + index 0 "Outskirts" (play area outside the city limits).
  `world/build/districts.pkl`; `pack_tiles.py` writes a 16 m district raster per tile (`dz`, run-length coded) and
  `meta.districts`.
- **Schedule** (`public/src/w/power.js`, pure logic, shared with the game): full power for the first day and a half, then rolling
  outages of 2–9 h per district, then a brownout (dips, drops, flicker), then blackout for good. Outskirts first (~day 3),
  Mirobod / Yakkasaroy / Shayxontohur last (~day 17–21), the rest in seeded random order. `power.level(di, t)`,
  `state()`, `events(t0, t1)` (for notices), `flicker()`, generators (`addGenerator(x, z, r, fuel)`, `run(dtDays)`,
  `at(di, x, z, t)`). A save needs only `{ seed, generators }`.
- **Rooms and lamps** (`public/src/kit/grid.js`): `levelRooms(bp, k)` splits each level into rooms (cells joined where no wall
  stands); every room of 2+ cells gets a ceiling lamp (`lamp_room` / `lamp_room_lit`, interior set) and is "left on" with
  ~11 % chance (stairwells 30 %). While a wall is built, `GLASS.lit` (`public/src/kit/bld.js`) tells `pickGlass` whether the room
  behind is lit, so lit windows always belong to lit rooms in every family. `roomLights(bp)` lists the lamps that are on.
- **District materials:** the tile worker tags lit materials per building (`glass_lit#5`, `lamp_lens#5`,
  `lamp_room_lit#5`, or `#g` under a generator) through `G.remap`; street lamps are instanced as `street_lamp_arm#5`.
  `mats.setPower(tag => supply)` scales every lit material each frame, so a district's windows and lamps dim, flicker and
  die together without rebuilding anything. Placing a generator rebuilds the tiles in its radius (`world.rebuildNear`).
- **Real lights** (`public/src/w/lights.js`): the nearest 8 (`?lights=`) powered fixtures — room lamps, and street lamps after
  dusk — get point lights, re-picked 4x a second; fixed pool size so shaders never recompile.
- **Game hooks:** `world.lightsNear(x, z, r, supply)` (light draws the infected), `world.districtAt(x, z)`,
  `power.events()` for messages. Not yet wired into the game (the game still runs on the old map).
- **Viewer:** `world.html?day=8&time=22` (`day` = days since the outbreak), keys `,` `.` day -/+, `[` `]` time -/+,
  `P` drops a generator, `&gen=1` starts with one. The HUD shows the district, its state and its blackout day.
- Test: `node tools/tests/power_test.mjs`.

## 13b-2. Look: shadows, light and post (2026-11-24)

Light and atmosphere only; material colours (`public/src/kit/palette.js`, concepts c01/c02) are unchanged.
- **Settings and quality presets** (2026-12-16): `public/src/settings.js` holds the player's settings (localStorage
  `toshkent_opts_v1`, older saves migrated) and the presets; the Settings panel (start screen and pause menu, `index.html`
  `#menu-settings`, bound by `data-opt` in `ui.js`) applies every change at once (`applySettings`) except the shadow filter
  and sky occlusion, whose shaders are built when the page loads (the panel then offers a reload). `renderer.gfx` is an object
  of switches (`gfxFrom`); `Env`, `Post` and `Mats` read it through `gfxOf` in env.js (a preset name still works).
  | preset | view | sun shadow | scale | MSAA | AO | bloom / shafts / sky occl. | detail / trees / interiors | lamps |
  |---|---|---|---|---|---|---|---|---|
  | low | 1 ring | 1024, ±70 m, three's PCF | 0.75 | off | off | off / off / off | 0.7 / 0.6 / 30 m | 2 |
  | medium | 2 rings | 2048, ±95 m, PCSS 8/6 | 1 | 2x | 8 | on / off / on | 0.85 / 0.8 / 40 m | 4 |
  | high (default, the look before) | 2 rings | 4096, ±110 m, PCSS 12/10 | 1 | 4x | 12 | on / on / on | 1 / 1 / 45 m | 8 |
  | ultra | 3 rings | 4096, ±150 m, PCSS 16/14 | 1 | 4x | 16 | on / on / on | 1.4 / 1.5 / 70 m | 12 |
  Separate switches: shadows off, haze/fog off, view distance (1-5 rings, capped by the server's view), field of view, mouse
  sensitivity, invert Y, master / effects / ambience volume (audio buses `fxBus` / `ambBus`), FPS / worst frame / ping counter
  (`{t:"ping",c}` -> `{t:"pong",c}`). Tools: `?gfx=<preset>`, `?rings=` (or the old `?rb=` = rings + 3) set them without saving.
  Cost (`PORT=<static> node tools/gfxbench.mjs`, offline, 1600x900, noon, RTX 3060, synced frame time median, draw calls,
  triangles; view capped at 2 rings as the default server):
  | place | low | medium | high | ultra |
  |---|---|---|---|---|
  | Broadway (Sayilgoh) street | 3.5 ms, 470 calls, 2.5 M tris | 6.7 ms, 613, 3.7 M | 8.3 ms, 654, 3.8 M | 9.6 ms, 775, 4.2 M |
  | Chilonzor spawn (apartment blocks) | 4.5 ms, 434, 3.9 M | 6.7 ms, 596, 5.6 M | 7.9 ms, 600, 6.1 M | 8.7 ms, 650, 6.6 M |
  High matches the code before the settings (7.9 / 8.9 ms, 654 / 600 calls at the same places). Low draws a 9-tile city and
  75 % of the pixels; on a fill-bound laptop GPU the gain is larger than on this GPU. `node tools/settingstest.mjs` checks the panel in the game.
- **Sun shadows** (`installShadows` in env.js, replaces three's `getShadow` for the sun only): blocker search over a 0.4 m disc,
  penumbra = blocker distance x 0.012 (sharp where a wall meets the ground, soft under a canopy), filter taps with bilinear
  weights (no noise, nothing crawls), receiver-plane depth bias from screen derivatives, fade over the last 5 % of the map.
  The light's `shadow.radius` carries the map width in metres (radius < 20 falls back to three's filter). Map centre still
  texel-snapped in `Env.update`; bias / normal bias unchanged (they guard the interior light leaks of section 7).
- **Environment map** (`Env.apply`): refreshed when the hour changes by 0.1 or the weather changes. The sky probe is rendered into
  one cube target (`cubeCam`) and filtered by `pmrem.fromCubemap` into one reused target. Do not go back to `pmrem.fromScene`: it
  makes and disposes a material on every call, so each refresh compiled a shader (a 25-40 ms hitch, the old "dusk freeze").
- **Sky occlusion** (`SkyOcc` in env.js, lookup injected by `Mats.occ` into every world material): a 1024² half-float height
  map of the 160 m around the viewer, drawn top-down with the solid shadow casters only (no trees, instanced objects, glass,
  flat ground), redrawn after 10 m of movement or 4 s (~140 draw calls, ~1.5 ms CPU). Under a roof, slab, bridge or car the
  sky / hemisphere / IBL light drops to 24 % (about 7 % while the viewer is in a basement), so rooms are lit by their openings, sun patches and lamps. Materials outside
  `Mats` (cars, characters, planks) are not affected.
- **Post** (`public/src/w/post.js`): AO rewritten (samples at depth-texel centres, which removed the old stripe pattern; 4x4 rotated
  pattern + 4x4 bilateral box; weaker on sunlit pixels); weak light shafts by day; dusk has a warmer, denser forward-scatter
  haze and a slightly stronger warm key. Tone curve, grade, vignette, bloom as before. Debug views: `?look=ao`, `look=aoraw`,
  `look=depth`.
- **Warm, darker interiors (2026-12-01)**: the warm lamp fill under the street is only for the metro (5 m and deeper); house
  cellars and podvals get none. Room lamps 2700 K (`lights.js`), glowing fixtures and street lamps dimmer and warmer, bloom
  weaker and only above lit-wall brightness. Eye adaptation in `Post` that only darkens: `adapt` per condition in
  `CONDITIONS` caps the mean image brightness, so a lamp-lit room at night (exposure x3.3) does not glare. Comparison set:
  `data/test/light/shots.sh <prefix>` (cellar, podval, room, metro, street; day and night).
- **Cost** (RTX 3060, street level, ~2,900 draw calls): 1280x720 unchanged within noise (14 ms per synced frame before and
  after); 2560x1440 +1.5–1.9 ms on `high`, +0.1–0.3 ms on `medium`.

## 13c. Doors, light switches, windows, stairs (2026-11-20)

- **Doors** (`public/src/kit/doors.js`): door leaves are separate instanced parts, hinged at the opening edge, in five looks shared by
  every building: `wood` (painted panel, interiors), `metal` (steel entrance), `glass` (aluminium shop door), `house` (wood with
  glazed top), `pvc` (balcony). Part names `door_<look>_<w cm>_<h cm>_<colour>`, registered on demand (`ensureDoorPart`).
  `LEAF` in `grid.js` maps door pieces to looks (door, door_glass, balcony_door, house_door, apt9_entry (double),
  apt9_shop_door); those pieces skip their own baked leaf when `c.noLeaf` is set. Every leaf gets the same architrave
  (`doorFrame`). Industrial doors have leaves (`ind_door`, `ind_gdoor`, `ind_gate_swing`, `ind_tpdoor`); since 2026-12-16 school,
  public and religious doors too, through piece `meta.leafLook`: `school_door` (double `house` leaves 2.12 m under a glazed top
  light), `school_exit` (`metal`), `pub_door2` (double `glass`), `pub_garage` (double `metal` up to 4 m, fire station / garage
  bays; the shutter and glass strip go when the leaves are drawn), `relig_gate` (double `gmetal`), `relig_wicket` (`gped`),
  `relig_arch_door` (`wood` under the arch). With `c.noLeaf` these pieces cut the hole at every LOD and skip the baked slab. They
  become ordinary door records (ids `bid:key`), so the 30 % "outside door locked" rule now reaches them and buildings with a locked
  outer door get most windows shut fast. Since 2026-12-18 also panel blocks (`aptpanel_entr` steel, `aptpanel_shopdoor` double
  glass, `aptpanel_bdoor` / `aptpanel_sdoor` PVC; at LOD 1 the flat facade is cut round the leaf with a dark recess behind) and
  the markets' automatic doors (`mkt_glass_door`): two **sliding** leaves, look `slide` (frameless glass, no handle, kind 1 glass).
  `leafLook.slide` (metres along the leaf's own x when open, negative = back past its start) goes onto the leaf record;
  `tilebuild.js leafPose` runs a sliding leaf aside instead of turning it (open angle / `LEAF_OPEN`), `gworld.pick` follows it;
  `leafLook.zB` puts the second leaf in its own track so the leaves of two doors side by side pass. The door record and its
  collision are those of any door (the closed leaf's line), so the server needs nothing new. Since 2026-12-18 **roller
  shutters** are doors too (`mkt_shutter` bazaar and building-material units, `mkt_loading` loading bays inside, `aptpanel_shut`
  panel block shop units; `aptpanel_shut` became `open: 'door'`): look `roll` (slats, bottom bar with lock and pull handles),
  door kind 10 (200 hp, steel class in `DoorBlow`; not taken off its hinges, the 30 % outside-door lock rule as for any door).
  `leafLook.roll` puts `roll` on the leaf record; `leafPose` now returns `[x, z, yaw, y, scale]`: a rolling leaf keeps its top
  and shrinks in height to its 10 cm bottom bar under the box (instance y and scale; `inst.js` scales door_roll parts in height
  only), `world.swingLeaf` writes y and scale (a hidden, broken leaf stays hidden). The leaf's top is the opening's top, under
  the box (it never shows above it). The baked half-down curtain is only drawn when the leaves are not. A raised panel block ground floor gets concrete steps in front of `aptpanel_shut` (the door
  record's ramp walks them). The industrial sliding
  gate `ind_gate_slide` (not placed by the generators now) became two sliding `gmetal` leaves on the old track. Main shows
  "Roller shutter" for kind 10. Kit viewer: `&leaves=1&open=1` shows the leaves open (shutters rolled up). Check: kit viewer
  `kit.html?gen=school&...&leaves=1` (also `pub_fire`, `pub_clinic`, `relig_mahalla`).
- **Locking city doors (2026-12-16)**: a closed, whole, unplanked door can be locked from inside (`{t:"build", op:"lock", tile,
  i, on}`, `game.LockDoor`; refused from outside, on wickets). From outside a locked door is not unlocked any more (the old
  instant "door unlock" from outside is refused): it is pried with a crowbar, a timed action (`build op:"pry"`, `PryTime` 4.5 s
  minus 0.25 s per strength level, min 2.2; noise 14, strength XP; `ForceDoor` opens it and costs 10 % HP), or broken down as
  before (kick / weapon / sledgehammer). Doors generated locked are only outer doors (inside a building a player is never shut in:
  every locked door opens from its inside).
- **Yard gates are doors (2026-12-03; owner: "homes in mahallas ... have big doors (darvoza) ... not interactive ... if they are made
  from weak materials they must get broken ... Sledgehammer may break more doors, walls. Random homes may be barricaded")**: the
  fam_house gate pieces (`house_gate_metal / _wood / _forged / _sheet / _plank`, `house_ped`, `house_fencegate`) give
  `meta.leafLook(c, face)` (a function is now allowed besides the static form) and `meta.doorSpan(opt, cells)` (the opening, used alike
  by the drawing, the leaves in `assemble` and `blueprintPhysics`); widths go in 10 cm and heights in 5 cm steps so leaves share
  instanced parts. Leaves are doors.js gate looks `gsheet gplank gwood gmetal gwicket gforged gfence gped` (colours = the generator's
  GATE_COLS, matched by `gateCi`); double gates get two leaves (`key`, `key + 'b'`). From there they are ordinary doors: open / close /
  lock / pry / barricade / bash / repair, synced and saved by the server.
- **Gate passage (darvozaxona, 2026-12-03)**: a gate in a house's street wall (`gate.house`, the gate cells inside a body; in
  practice O4) opens into a covered passage to the yard, never into a room: `fam_house.js gatePassage / passageSides` (every gate
  column through the bodies to the first yard cell; no ground floor, paved, soffit drawn in `bp.draw` at every LOD, one `house_door`
  per room beside it, partitions / stairs / cellar kept off it; skipped when the stairs would not fit). `bp.passage` lists its cells.
- **Wickets (2026-12-03)**: the right leaf of a wicket gate (`house_gate_metal` with `o.wicket`, look `gwicket`) has a hole and its
  wicket is a door of its own: look `gwdoor` (kind 7), id `key + 'w'`, `parent` = the leaf's id, hinge `off` in the leaf's frame
  (`doors.js WICKET`, `wicketFits`: leaves from 0.95 m wide and 1.85 m high). The leaf's collision segment starts past the wicket
  (`sx, sz`), the wicket's covers the rest. Rules (`gamedata.js doorBlocks / wicketFree`, `server/game/doors.go DoorBlocks /
  WicketFree / afterDoor`): the leaf carries the wicket open or shut as it is; while the leaf is open or broken the wicket never
  blocks and cannot be used; planks on the leaf hold it shut (blows go to the planks); a broken leaf breaks its wicket; generated
  locked like its leaf, no planks of its own. Drawing: `world.swingLeaf` / `tilebuild.leafPose` turn the wicket with its leaf.
  Door records carry `parent` / `wk` (indices); gamegen writes the parent index as the 15th door value. Check:
  `node data/test/gates/wicket_check.mjs [tx,tz] [seed]`, Go `go test ./game/ -run TestWicket`. `gate_double` (fam_street set piece) is not placed in the world, so it stays baked. Leaf records
  now carry `out` (in an outer wall) and `h`.
- **Door strength** (`public/src/gamedata.js` DOOR_KIND / DOOR_HP, `server/game/doors.go`, `demolish.go doorMaxHP`): kinds 0 wood 90,
  1 glass 45, 2 steel 240, gates 4 sheet 70, 5 planks 60, 6 timber / yard door 160, 7 steel 320, 8 forged 450, 9 railing 50. A blow's
  damage (capped by the weapon, gamenet.go `bash`) is scaled by material class (weak / wood / steel) and tool (`DoorBlow`: hand,
  blade, blunt, chop, sledge, zombie; zombies 0.6 and bats 0.7 on steel). The sledgehammer's door blow is 2x its damage (cap 150,
  others 75) and 0.5 on steel: a steel gate ~6 blows, forged ~9, a wood door 1; it wears the hammer more. Planks take every blow as
  it is; players can now batter window planks too (`bash` kind `win`). Gates cannot be taken off their hinges.
- **Sledgehammer on walls**: as before every non-basement city wall piece; the time is now scaled by `WallKnockK` (Go + build.js):
  low walls / fences / railings 0.4, walls up to 2.8 m (yard walls, gate piers) 0.6, storey walls 1.
- **Barricaded homes**: `BARRED_PCT` = 10 % of house plots (`barredPlot(id, seed)`: FNV hash of the plot id with the world seed)
  start with their outer doors locked, the house door planked (2-3), the gate planked half the time (2) and the ground-floor windows
  planked (2-3). Starting planks are `bars0` on door / window records, packed by tools/gamegen.mjs as the 14th door / 12th window
  value and read by mapdata.go; saved state overrides them. Mahalla house windows (`house_win`) are now real windows (they recorded
  no opening before). Check: `node data/test/gates/gates_check.mjs [tx,tz] [seed]`; Go `go test ./game/ -run TestDoorStrength`.
  After this change delete the server's `data/gamedata/s<seed>/` cache (door / window records changed).
- **Light switches**: one per room (2+ cells), on the room side next to a doorway, 1.15 m high; rocker shows on / off.
  `bp.rooms = { 'level:room': bool }` overrides the seeded "left on" choice.
- **Windows**: `wallSlab` records its holes (`HOLES`), so every window piece reports its opening. `bp.windows[key] =
  { broken, cleared, boards }`; boards (`windowBoards`) on the side the player stood. A smashed window up close (lod 0) is the same
  window with only its glass changed (2026-12-10, `geo.js G._pane`, set per piece by `assemble`): each pane box becomes
  `glass_broken` (shards around a hole fitted to the pane, the clear glass's colour and blending, bright cracks), or nothing once
  cleared; a net curtain or lit blind stays just behind; the pane's inner face (`glass_in`, drawn as `glass`) goes with it; frames,
  sills and grilles stay. Farther out windows keep their look. Check: `node tools/winlook.mjs <outdir> <base> <x,z> [n]` (the same
  window intact, smashed, cleared, from outside and inside).
- **Glass**: clear glass is now transparent and two-sided (you can see out of windows and into shops); curtained / lit stays opaque.
- **Stairs**: solid steps with risers and soffit, three looks chosen per building (`bp.stairStyle` / style `stairs` / seed):
  Soviet concrete with wooden handrail, terrazzo with steel nosings, newer stone with a wall rail. `?stairs=0|1|2` forces one.
- **Records**: `assemble()` returns `st.leaves / st.switches / st.windows`; the tile worker sends them as `parts`, door leaves go
  into the tile's instances (`addLeaves`). Player changes live in `world.state` per tile `{ rooms, windows, doors }` and are passed
  back to the worker (`meta.state`) whenever a tile is rebuilt; doors swing in place (`world.swingLeaf`), switches and windows
  rebuild the tile (`world.rebuildTile`).
- **Viewer**: E = use (open / close door, switch light, board up / take boards off), V = smash glass; prompt at the bottom.
  Fly up / down is now Z / Q. Test: `node tools/usetest.mjs <outdir> "<world.html query>"` (walks up to each kind and uses it).
- Budgets (apt9 test): exterior and interior full detail are budgeted separately (80 k / 65 k for the largest slab).

## 13d. Interiors (2026-11-20)

- **Furniture** (`public/src/kit/furniture.js`): ~30 instanced parts with real sizes, colours written as sRGB: homes (sofa, armchair,
  beds, wardrobe, chest, TV stand, dining set, kitchen run, fridge, bath, toilet, basin, bookshelf), Uzbek rooms (floor carpet,
  wall carpet, `sufa` = xontaxta + kurpacha mattresses, vitrine), shops (wall shelf, gondola, counter), offices (desk + chair,
  filing cabinet), schools (blackboard, two-seat desks), hospitals (ward bed), industry (pallet rack, pallet, workbench).
  `FURN[name] = [w, d, h, flags]`; parts are `furn_<name>`, drawn within 60 m only (`maxDist`).
- **Placer** (`public/src/kit/furnish.js`, called by `assemble()` per level, exterior pass, lod 0): rooms get a type from the building's
  use (`bp.use = { kind, struct, shop }`) and size / windows / doors (living, mehmonxona, bedroom, kitchen, bath, hall, shop,
  office, class, ward, store, workshop, storage); programmes in `PROG`. Wall items back onto wall faces (tall ones never under a
  window), free items in rows with aisles, carpets under everything. Random per building and room (seeded), so the same
  building layout elsewhere gets a different interior.
- **Playability guarantee**: door aprons and stair cells (+ landings) are kept clear; every placement passes a walk test on a
  0.25 m grid (0.6 m body, wall strips not walkable); each room finishes with the fine 0.1 m doorway check `doorsConnected()` and
  items are taken back until every doorway connects. `tools/tests/interior_test.mjs` re-checks independently (inside the room,
  clear of walls and stairs, no overlaps, all doorways connected) over 220 real buildings (~5,000 rooms, ~21,000 items).
- **Also**: stair openings have slab edges and guard rails (`st.walls` gets 'rail' records); top storeys under non-flat roofs get
  a ceiling; the plinth ledge stops at doorways; mahalla washing lines have posts. Tools: `tools/roomshot.mjs` (stand in front
  of the nearest piece of a given furniture type and screenshot), `tools/usetest.mjs`.

**Buildings meet the ground** (owner, 2026-12-10: "homes are not in ground, floating, basements visible"). `node tools/groundcheck.mjs`
measures every building and mahalla plot against the baked terrain (53,770 buildings, 179,425 plots): 11,390 plots had ground
more than 0.3 m below their level inside them, 1,676 more than 0.6 m; almost all on levelled pads, because neighbouring pads at
different heights overlap (the later one wins) and the 2 m raster cannot step at a shared wall; the rest are canals and ditches
(waterbed is never levelled), streets and canal banks. Walls used to reach only 0.6 m under the ground level and a basement's
outside face only its top 0.6 m, so houses floated and showed their basements. Now `footDepth` (tilebuild.js) gives each
building `bp.foot`, how far the terrain round (and under) its outline drops below its level; the foundation block (grid.js
assembleLevels, also under basements) and the yard walls (`house_yard`) reach down to it (capped at 6 m, never into a covered
road tunnel). Ground higher than a floor (a neighbour's pad over the footprint: 2,700 buildings over 0.3 m) is pulled under the
floor in the drawn terrain mesh (`sinkUnderFloors`; physics heights unchanged), and the wedges a 2 m raster still leaves at the
walls are cut by the terrain shader: `floorClips` gives up to 32 footprint rectangles a tile (worst first) above whose floor no
terrain is drawn (mats.js uClip*). Over canals (waterbed or bank within one raster step) the wall does not go down to the bed:
the foundation depth counts dry ground only, and the building stands on 0.36 m concrete columns with footings (`bp.piers`, every
3 m and at each corner and end of the canal stretch, under the house body and a plot's yard walls), the foundation's underside
closed; no basement there. Houses standing in a canal are left out by the generator (s8_buildings `in_canal`: 5 % of the
footprint in the water or a fifth within 3 m of it; a mahalla plot by its house): 174 buildings and 205 plots; 265 buildings
keep columns where they only overhang a bank (192 of them plots whose yard wall crosses one). `WORLD_JOBS=n` limits the bake
and street stages to n processes. Look at spots with `node tools/groundshot.mjs`
(IN=1 for indoors).

## 13e. Basements, guest rooms, yard gaps (2026-11-20)

- **Basements** (`addBasement` / `maybeBasement` in `public/src/kit/grid_base.js`): `bp.basement` is a level under the ground floor that
  family code never sees (`bp.levels`, `bp.base` unchanged). `allLevels(bp)`, `groundIndex(bp)`, `baseY(bp)` in `grid.js` give the
  full list; the assembler, rooms, room lights and furniture use it. Kinds: `podval` (blocks of 3+ storeys 85 %, public 2+ storeys
  40 %; whole footprint, 2.5 m, store rooms, pipes) and `cellar` (houses 45 %; small room, 2.3 m, shelves with preserves). The
  stair continues the building's core downward (or a new flight in a house); the ground floor gets an opening, and the world cuts
  the same rectangle out of the terrain (`holes` from the worker -> `mats.terrainHoles`, a discard in the terrain shader).
- **Mehmonxona**: a long guest table with chairs, vitrine, sofa, TV; the low xontaxta + kurpacha is rare (8 %).
- **Entrances** (`fixEntrances` in `grid.js`, all families, before rooms are built): no interior wall between the cells of one
  entrance; wide entrances (2+ cells) get a hall two rows deep; a solid wall facing an entrance gets a door.
- **Corridors** (furnish.js): rooms where no cell has room on all four sides and with 2+ doors stay clear; classrooms and wards need
  such a core (at least 4.5 m wide). `interior_test.mjs` checks both rules.
- **Yard gaps**: `s7_plots.py` grows a plot sideways / backwards to meet a neighbour less than 1.4 m away (14,015 slivers closed),
  that side becomes a shared wall. Re-run s7 -> s8 -> bake -> pack after changing plot rules.
- **Reachable basements** (2026-12-03): after the flight is placed, `addBasement` walks from the flight foot; an interior wall between a
  reached and an unreached cell becomes a door until every basement cell is reachable (schools had ~170 sealed rooms).
- **Terraces and car parks** (2026-12-03): world stage `aprons` (`tools/world/s11_aprons.py`, after metro) stores free ground in front
  of cafés and chain stores as tile key `ap`; `public/src/w/apron.js` lays out Sapi terraces, café tables and Savatcha car parks with
  parts from `fam_terrace.js`, as tile furniture records (stable ids), so the server collides with them too.
- **Glass-front buildings** (2026-12-03): `fam_glassfront.js` (`gf_front`, `gf_ribbon`, `gf_corner`) for part of the shops, offices,
  malls and large groceries (`gfAccept`); landmarks, markets, cinemas, fuel and chain buildings excluded.

## 13f. Multiplayer server (Go, 2026-11-20)

`server/` (see `server/README.md`): one Go binary serves the game and runs a single shared world. Accounts (bcrypt, SQLite via
modernc.org/sqlite, pure Go), WebSocket (gorilla/websocket). Shared: positions, clock, doors, switches, windows, generators, chat.
Client: `public/src/w/net.js`; `world.html` detects the server (`/api/status`) and shows a login; `?offline=1` forces single-player.
Keys online: Enter = chat, Shift+L = log out; time keys are disabled (the server owns the clock). Test: `node tools/mptest.mjs`.
The Node `server.js` stays for development: a static server for pages and tools that need no game server (`world.html`,
`kit.html`, the parity tests and render tools that open `index.html?offline`, where nothing can be played).

## 13g. The game in the new city (2026-11-20)

`index.html` (`<body data-world="2">`) runs the full game (player, zombies, loot, inventory, crafting, cars, sleep, saving, UI) in
the new city (the old flat-map pages `classic.html` / `game.html` and, on 2026-12-01, their code were removed).
- **`public/src/gworld.js`** — `GameWorld` gives the game systems the old world interface on top of the new city (`public/src/w/world.js`):
  `col` (collision), `nearTiles` (`nd.doors`, `nd.wins`, `nd.buildings`, `nd.zout`, `nd.zin`, `nd.cars`, `nd.streets`,
  `nd.switches`, `furn`, `base.pop/water`), `pick`, `buildingAt`, `inWater`, `streetAt`, `insideBoundary`, door / window /
  barricade calls, plus **`floorAt(x, z, y)`** (walkable height: floors, stair flights, entrance steps, terrain; step-up 0.55 m)
  and `toggleSwitch`. `EnvSky` replaces the old sky with the new environment + post stack; power follows the districts.
- **Gameplay data from the worker** (only when `city.physics` is true): `blueprintPhysics(bp)` in `grid.js` (wall segments per
  floor with height ranges, floor rectangles, stair ramps, levels), building outlines + masks, indoor and street spawn points,
  parked cars, trunk / post colliders, bins, water outlines, street names (`outdoor()` in tilebuild.js). Doors are the kit's
  swinging leaves, windows the kit's window records, containers the placed furniture (new furniture -> old loot types in
  `containerType`). Trees inside building bodies are dropped.
- **Heights**: `collide.js` segments carry `y0..y1` and queries take the body's feet height (other floors do not block); the
  player has `pos.y` with gravity and fall damage (> ~4 m); zombies, cars, piles and fires have `y`; zombies only see / attack on
  the same floor. Save files store `y`.
- **Performance**: game logic ~1 ms per frame; rendering dominates. View distance setting 5 = 2 tile rings (~500 m); cars beyond
  260 m hidden. ~1,100-1,500 draw calls at street level after instance chunks of 12 x 12 tiles (`?ich=`), far door leaves shared
  across colours and sizes, no shadows from door leaves past 70 m, kit/street mesh merging per 3 x 3 tiles
  (`public/src/w/kitmerge.js`, `?kch=0` off) and shadow stand-ins (`public/src/w/shadowproxy.js`, `?stand=0` off): the plain
  materials of a block set or merged chunk cast as one position-only mesh per side setting, drawn only inside the shadow pass
  (a hook on `renderer.shadowMap.render`, re-installed each frame since a restored GL context makes a new shadow map); the
  meshes themselves stop casting and carry `userData.viaStandIn` (sky occlusion counts them as casters). Built a frame after
  their tile or merge. Kit texture arrays (`Mats.arrayMat`, `?karr=0` off): every textured kit material whose look is its texture
  set (or a flat white layer for untextured ones, roughness / metalness from a second table) x a tint (not canvas, alpha,
  emissive, glass, foliage or noCast) draws with one shared
  MeshStandardMaterial per side setting whose map / normal / arm samplers read three 1024 x 1024 texture arrays (a layer per set,
  loaded with createImageBitmap + `copyTextureToTexture`, again after a lost GPU context: the arrays keep no pixels). Vertices
  carry the material's number (`kmat`, Uint8) that picks tint and layer from a 128-entry uniform table. So KitMerge merges
  all of them into one draw per chunk, `World.joinBlocks` joins each near block set (piece tags carried over for hidePieces)
  and an instanced part's array meshes are one geometry (`inst.js joinGeo`). ~590-790 draw calls at street level.
- **Tests**: `node tools/gametest.mjs <out.jpg> "<query>" [js]` (start + state + screenshot).
- **Zombies indoors**: each building carries its stair flights (`b.stairs`: foot / head points), door and window indices.
  `GameWorld.navPath(b, y, x0, z0, x1, z1)` finds a path over the building's 1.5 m cells on one floor (walls block an edge when
  they cover most of it, so doorways stay open; grids cached per building and floor). Zombies (since 13h the server's port in
  `server/game/nav.go` / `zombies.go`; the browser AI was deleted 2026-12-01) walk such paths to a flight and up / down it when their target is on another floor, around walls
  to someone on their floor, and through the rooms to an exterior door; they hear footsteps through the floor. Closed doors on
  the way are thumped as before. `floorAt` ignores the terrain inside a building, so basements can be walked into.
- **Stairs are walkable by construction**: `fixStairs` (grid.js, run with `fixEntrances`) removes interior walls across a flight
  (own level and the level above), opens an interior wall closing the foot (unless a side is free) or the head.
  Test: `node tools/tests/stair_test.mjs`. Zombies on stairs: `server/game/sim_test.go`.
- **Not yet**: landmark models in the new city; light switches in multiplayer; (since done: the game is multiplayer, 13h).

## 13h. Multiplayer game, server-authoritative (2026-11-20)

The game is multiplayer only (owner's decision): `index.html` connects to the Go server, which owns the world. The old flat-map pages were removed.
- **Server simulation** (`server/game/`, Go): `tiledata.go` (tile files + terrain + generator pool), `collide.go` (port of
  public/src/collide.js), `mapdata.go` (tiles, buildings, doors, windows, containers, floorAt), `nav.go` (paths in buildings),
  `zombies.go` (port of the zombie AI; each zombie picks its target among all players), `sim.go` (tiles active within one tile
  of a player, movement checks, door / window / barricade rules, persistence), `loot.go` (items.json from public/src/items.js via
  `node tools/export_items.mjs > server/game/items.json`; same random generator as the browser).
- **Tile data for the server**: `tools/gamegen.mjs` runs the browser's own tile builder + `public/src/gamedata.js` (deriveGame) in Node;
  the server keeps `-gen N` of them running and caches results in `data/gamedata/s<seed>/` (1-3 s per tile, ~350 KB gz).
- **Protocol**: `server/gamenet.go` (header lists every message). The client moves smoothly; the server accepts a position only
  if it is reachable (speed, no wall crossed, not floating) and otherwise sends `fix`. Hits, shoves, noises, door / window /
  barricade actions are proposals the server checks (distance, floor, line of sight, damage caps, rate limits) and applies.
  Containers: rolled and stored by the server, locked while one player searches.
- **Client**: `public/src/mp.js` (zombie puppets from 10 Hz snapshots, events, container requests, position reports), hooks in
  main.js / zombies.js / gworld.js.
- **The character is the server's** (2026-11-24): `server/game/char.go` (a port of the rules in public/src/player.js: inventory, worn
  clothes, weapon, health, wounds, infection, hunger / thirst / fatigue, sickness, drink, painkillers, skills and XP, kills,
  flashlight battery) is stored per account in `game_players` and ticked with the world clock. `server/gamechar.go` has the
  actions (take / put / take all / drop, use, equip, wear, unload, reload, fire, treat, craft, fill, spend, sleep, hurt, xp,
  carkey) and sends `char` (whole character after inventory / skill changes), `vit` (health and needs, 1 Hz), `note` (log
  lines) and `die`. Zombie attacks are resolved on the server (zone, wound, clothing, infection); the browser only plays the
  hit (`Player.zombieHitFx`). Weapon damage is capped by the weapon in hand (`capHit`: melee from its damage, skill and
  strength; a gun hit needs a `fire` just before, which takes a round from the server's magazine); weapon wear, kills and
  experience come from the server. Barricades need a hammer, 2 nails and a plank (taken off: a plank back); a locked door
  opens from outside only with a crowbar. Containers move item by item: furniture, bodies (`z:<zombie id>`, rolled from the
  corpse tables), ground piles (`g:..`, in the tile state, drawn for everyone near) and car boots / gloveboxes
  (`car:<car id>:trunk|glove`). Item ids are unique across restarts (`uid` in the world table).
  The browser predicts each action for a quick response (public/src/player.js, ui.js, main.js, vehicles.js call `mp.op` / `mp.take`
  / `mp.put`) and takes the server's answer as the truth (`Multi.applyChar`). Stamina, panic, calm and wetness stay local.
  Still trusted from the browser: canal water, mechanics XP (rate-limited), harm the browser reports (falls, glass; skipping
  them only helps the cheater survive). Heat for cooking, tap water, car fuel / repairs and crash injuries are the server's
  since 2026-11-25 (below).
- **Cars** (2026-11-24): `public/src/cartypes.js` (8 types incl. the open-bed mini truck; `rollCar(id)` = what a parked car starts
  with, seeded from its id; the server repeats it in `server/game/cars.go`, parity test `TestCarParity` against
  `server/game/testdata/cars.json`). `public/src/vehicles.js`: extruded bodies with wheel arches, tinted glass, seats, dashboard and a
  steering wheel (look-dev page `cars.html`); instanced wheels that roll and steer; a grip model with sliding and a handbrake
  (Space), five gears driving the engine sound (`audio.js`: rpm and load, tyre skid loop, horn, lock chirp, boot, gear
  change, scrape); suspension that pitches and rolls the body; seat view with the head pushed by acceleration, and a chase
  view (V). PZ-like storage: from the seat (Tab) the glovebox, the seats and, in vans / hatchbacks / off-roaders, the load
  space; from outside the doors (glovebox, seats) and at the back the boot or the load bed (tabs in the inventory window).
  Keys: in the ignition (take with K, put back with K), in the glovebox, or in the pocket. Locks: doors (L from inside, or
  with the key from outside) and the boot (T from inside, or the key); open beds cannot be locked. The server keeps doors,
  boot and ignition key per car (`gamecar.go`, `game.CarState` in the tile the car was parked on) and decides which
  containers can be opened (`findCont`: boot only unlocked or an open bed; glovebox / seats from inside or unlocked; a player
  is "inside" only after an `enter` the server allowed). Test: `node tools/cartest.mjs <dir>` (outside, seat, storage tabs,
  locking from inside against the server, a drive and a handbrake turn).
- **Cars on the server, drivers and passengers** (2026-11-25; owner: "cars must be smooth even on multiplayer ... make server
  believe on players position, sync it with passengers and players around ... check to prevent too aggressive cheats"):
  `server/gamecar.go` keeps a `liveCar` per touched car (position, speed, fuel, engine, glass, hotwired, alarm, seats; saved in
  the world table `cars` once moved or changed; sent in the welcome as `cars`). Seats: `enter` with `seat: driver | pass`, the
  server answers `seat` (0 = driver, 1.. passengers up to the type's `seats`). The driver's browser runs the physics and sends
  `drive` 20 times a second, stamped with its game clock; the server checks each move with budgets (distance and speed gain per
  second for the type, no speeding up without the engine, turn rate, no straight line through a wall, height snapped to the
  floor) and answers an impossible one with `cfix` (the browser puts the car back). Accepted moves go at once as `cm` to
  everyone within 450 m, and the driver and passengers are moved with the car on the server (`Sim.Carry`), so zombies, tiles and
  other players follow them. Playback (`Vehicles.netMove` / `playback`): a buffer of moves played 90-220 ms late (the delay
  follows how unevenly they arrive), the clock offset from the fastest packet of the last 2 s, a Hermite curve with tangents
  from neighbouring samples, and a jump caused by a late packet is measured at the last frame's time and faded out (no
  snapping). Passengers sit in their own seat (camera, V view, L locks, Tab storage, E out when slow). The server decides:
  starting (key in the ignition, in the pocket, or hotwired; fuel; engine; a weak engine may fail), hotwiring (mechanics,
  screwdriver), fuel use by distance, crashes (a speed drop faster than brakes: engine damage, and injuries for everyone
  inside), zombie hits on people in a car (glass first), run-over damage (capped by the car's speed), siphon / refuel / repair,
  horn and alarms (sounds and noise for everyone near). The taxi driver's car is given, unlocked and fuelled by the server.
  Test: `node tools/carmp.mjs <dir>` (driver + passenger + a watcher: seats, start, the passenger and the watcher follow as
  smoothly as the driver's own car — measured as distance from a smooth path per frame —, the server carries the passenger,
  teleport / impossible speed refused, fuel used, a later player finds the car where it was parked).
- **Campfires on the server** (`server/gamefire.go`): laid from a kit (`fire` place), lit with a lighter or matches (not in the
  rain in the open), fed with planks, burn down on the game clock, rain can put them out; events `fire` for everyone near,
  welcome `fires`. Cooking heat is the server's (`heatNear`: a lit fire, a stove with power, a tandoor with a fire by it).
- **Power, water, weather: the server's and configurable** (`server/gameworld.go`, `server/game/power.go`): config file
  `-config` (default `../data/game.json`, written with defaults, re-read within 3 s when it changes): `power.mode` schedule | on |
  off, `first` / `last` day of the final blackouts, `over` {district: on | off}; `water.mode` schedule | on | off and `offDay`;
  `weather.mode` random | fixed. Sent to clients as `env` (welcome and on change); the browser's `Power` (public/src/w/power.js) uses
  the same numbers (integer hash now; parity `TestPowerParity` against `testdata/power.json`, written by
  `node tools/export_fixtures.mjs`). Fridges spoil from the district's last day with power; stoves heat only with power.
  Test: `node tools/envtest.mjs` (edits the config and puts it back).
- **Bodies, lights, cars as obstacles** (2026-11-25; owner: "make every dead body synced. lights from other players, cars
  lights are too. zombies must be bumped to cars"): a player who dies (or gives up a live character) leaves a body with
  everything carried and worn (`server/gamebody.go`, world table `bodies`, 3 game days; container `pb:<id>`; welcome `bodies`,
  gtiles `pb`, events `pbody`); drawn for everyone with that player's clothes, lying where they fell; a dead player's live
  figure is hidden. Zombie corpses are sent to everyone up to 150 m (every 4th tick) and the server's `gone` removes them for
  everyone. Other players' flashlights (spot, where they look) and candles (point), and the headlights of cars others drive,
  use a fixed pool of lights in `Multi.updateLights` (player flag 32 = the light is a candle). Every car on a loaded tile is a
  capsule in the server's collision (`syncCarSegs` in gamecar.go: parked cars when their tile loads, moved cars follow), so
  zombies press against cars and go round them (`go test ./game/ -run ZombiesBumpCars`). Test: `node tools/synctest.mjs <dir>`.
- **Server settings for fights, zombies and distances; migration** (2026-11-25; owner: "pvp, zombies count, view distance,
  simulation distance must be server side config, people in cars must be drawn. engine sound must draw zombies. zombies must
  respawn only outside city and slowly wander to random direction" and "random chunks of map must be loaded in random time and
  its zombies must migrate. This makes zombies spawned outside city go to center"). `data/game.json` (missing settings are
  written in with their defaults when the server reads the file): `players.pvp`; `zombies.density` (first population of a
  tile), `max` (simulated at once), `respawn` + `respawnPerHour` (only on outskirts tiles = district 0, out of sight, per
  loaded outskirts tile and game hour), `drift` (wanderers in the open follow their own heading, turning a little and pulled
  toward the City Centre by `pull`), `migrate` + `metresPerHour` + `tilesPerSecond` + `worldMax` + `respawnOutsidePerHour`
  (server/gamemigrate.go: tiles holding saved zombies are taken a few at a time at random and their zombies walk on by the game
  time since that tile's last turn, crossing into the next tiles; new ones appear on unloaded outskirts; zombies reaching the
  edge of the simulated ground walk off into it; records waiting in a never-visited tile are kept as `m:<tile>` in game_pop and
  join its own first population; they never pop up within 90 m of a player; runs with nobody online too); `distance.view`
  (players and cars sent this far; the browser draws the city no farther: `GameWorld.ringsFor`), `distance.zombies`,
  `distance.simulationTiles` (tiles around each player the server simulates). Zombies of loaded tiles are saved with every
  save (a restart no longer refills cleared streets), corpses are saved with their tile. PvP (`server/gamepvp.go`, `phit`):
  the attacker's browser finds the hit (melee arc / the shot's line through a body), the server checks reach, floor, line of
  sight and caps by the weapon (a gun needs a shot just fired), wounds with clothes counting, tells the victim (`phit`), blood
  for others (`phurt`). People in cars: the seat goes in the player flags (bits 6..9 = seat + 1) and others draw them sitting
  in that seat of their own copy of the car (`Multi.drawSeated`). Running engines make noise up to ~110 m (idling ~40 m).
  Tests: `node tools/pvptest.mjs <dir> [base] [config]` (DB=<server.db> for another server: pvp off/on, someone seen
  sitting in a car, migration toward the centre and outskirts respawn with fast settings, all put back). Run tests on a
  throwaway server with a fresh database (`-db`, `-config`, `-cache` in a scratch folder) or pick calm spots (the main world is
  fine to test on — owner: "You can do any tests with current world"; tools/nettest.mjs looks for a car with no zombies near).
  Migration details: the pull toward the centre acts only on zombies outside the city (inside they just wander, so they spread
  through the streets instead of piling up); a tile takes in at most MaxPerTile x density migrants, crowded tiles turn newcomers
  aside (`tileCap`).
- **Metro population, soldiers, survivor camps** (2026-12-16; owner: "spawn zombies in metro ... military zombies with guns", "when
  player cleared out zombies in metro, they don't spawn again", "survivors leftover in tunnels and open spaces"): `Sim.spawnMetro`
  (zombies.go) fills a tile's metro once ever (`TileState.M`; old worlds get it on their next visit): per station point 1-3, per
  tunnel point (fam_metro.js: track centre every 30 m, cross passages) 0-2, x density; 30 % (stations) / 45 % (tunnels) of them are
  soldiers (`MetroVariant`). Metro zombies are `Zombie.Metro` / `ZombieRec.M`: they stay on their tile while it is unloaded
  (`Stays()`: migration, `leave`, wandering never move them; `AddRec` puts a blocked one back on a metro point, never on the street),
  and respawn only ever adds to the outskirts, so a cleared metro stays empty. Soldier bodies (`CorpseLoot`, `VariantGun`): table
  `corpse_military` plus a gun on 40 % (pm 50, ak 32, shotgun 10, rifle 8; random magazine, half with spare rounds).
  Camps (`public/src/w/camps.js`, run by the tile builder after the aprons, from the tile key only): bedding round a cold fire ring,
  a crate (`camp_crate`, solid) and a pack (`camp_bag`), sometimes a dead survivor (`corpse_survivor`), on the surface a tarp; on the
  track centre in tunnels (20 % of metro tiles with tunnel points), on platforms (50 %), on open ground (cover earth / grass / wood /
  yard, 1.2 % of tiles: about 5 per district) clear of roads, paths, water, buildings, plots, trees, walls and furniture. Furniture
  with the 'flat' flag has no collision (gamedata.js). Check: `node tools/tests/camps_test.mjs [tiles] [--sample N] [--every]`.
- **Fire boards** (2026-12-16; owner: "Some big buildings have fire axe and buckets"): `furn_fireboard` (furniture.js; the red
  board with hook, crowbar, fire axe, shovel, two conical buckets, and the sand box) on a solid wall of the ground floor of big
  buildings (furnish.js `FIRE_BOARD`: kind -> minimum ground-floor cells, 85 % of them, two from 400 cells), in the corridor / lobby
  with an outside door first, then stores and workshops; placed after the room's own furniture, clear of doorways (1.2 m) and
  stairs. Loot `fireboard` (a `kit` table: every entry its own chance): fire axe 80 %, 1-2 buckets 85 %, crowbar 55 %, shovel 50 %.
  Buckets fill at sinks, canals and rain barrels (`bucketwater` / `bucketdirty`, 40 sips) and water plants and recipes.
  `interior_test.mjs` checks the boards' walls and doorways. Home shelves (`shelf_misc@0/1`) give an axe about one shelf in five.
- **Chat and dropped connections** (2026-11-25; owner: "work on chat box and smooth reconnecting"): `public/src/chat.js` — Enter or T
  opens a line, Enter sends to everyone, Esc closes; lines fade, joins and leaves show; text only (no HTML); the server strips
  control characters, cuts at 200 characters and allows 3 lines at once then one every 1.5 s ("Slow down" note).
  Reconnecting (`public/src/w/net.js`, `Multi.onStatus` / `rejoin`): six seconds without a message from the game server is a dead
  connection (a frozen page was not listening: one long frame counts as at most one second of silence), the old socket is
  dropped and a new one opens (backoff 1.1 s .. 8 s);
  meanwhile "Connection lost — reconnecting…" shows, walking stops and a car brakes. On the new welcome the character, fires
  and containers come from the server again, zombie puppets are rebuilt, a car seat is taken again and a running engine
  restarted. The server (`leftAt`, `Sim.Rejoined`, `gstate.away`) lets the first move after a reconnect cover what walking (or
  the car, rolling) could do in the time away, without the wall / speed-gain / engine checks once. Test: `node
  tools/nettest.mjs <dir>` (chat through the keyboard, rate limit, a silent drop while walking and while driving).
- **Moving and interacting**: walking picks up speed a little slower than it stops; the eye glides over steps and stairs, dips
  on landing and leans a little when strafing (`Player.applyCamera`); what the crosshair is on gets four corner brackets that
  follow it and the crosshair opens into a ring (`UI.updateFocus`, `#focus` in style.css).
  Tests: `go test ./game/` (TestCharRules), `node tools/chartest.mjs` (protocol only: kit, refusals, equip, drink, drop to a
  pile and take back, reported fall, kept across a reconnect, new character), `node tools/mpgame.mjs <dir>` (two browsers).
- **Shared ids**: everything that changes has a stable id (doors / windows `bid:key`, containers `bid:piece@x,y,z`, wall pieces
  `bid:wLevel:i:j:axis`); browser and server derive identical data (`node tools/tests/gamedata_test.mjs`, Go
  `go test ./game/` = parity with the browser on floors, collision, rays, paths, loot, zombies on stairs).
- **Tests**: `node tools/mpgame.mjs <dir>` (two players: same zombies, doors, kills, containers; teleport refused).
  `node tools/spawntest.mjs <spawnIdx>` (new character at a menu spawn point; traces height, HP and server fixes; set NAME=<account>
  to reuse an account, e.g. spawn 3 then 0 checks that a new game replaces the old live character instead of being sent back).
  `node tools/loadtest.mjs <spawnIdx>` (new game started from the menu, backdrop running: seconds to playable, tiles dropped
  while loading (only the ~25 menu-backdrop tiles), progress bar never going back). Players are ghosts on the server (zombies
  ignore them) from connecting until their first move or spawn, so nothing attacks a loading screen.
- **Player load test** (2026-12-04): `node tools/bots.mjs <count> [base] [seconds] [spread]` logs in N bots (`lbot0..`), spawns
  them around the district spawn points and walks them on the terrain (10 reports a second, gsub of the 5 x 5 tiles around,
  a new heading on each server fix). Every 10 s it prints the server's `load` from `/api/status` (game-loop busy %, tick average
  and worst over the last 10 s) and what each bot receives. Run it against a throwaway server (`-addr :8095 -db <scratch>/bots.db
  -cache <scratch>/gamedata -config <scratch>/game.json`). `-pprof localhost:6060` serves Go profiles (`/debug/pprof/`) on a
  separate local address (off by default). 100 bots (2026-12-04): tick 6-9 ms of the 100 ms budget, ~7 KB/s down per player, ~2.3 GB resident.
  Since 2026-12-16 zombies and other players reach game clients as binary deltas (`server/zsnap.go`; JSON stays for world
  viewers): per record a uvarint id and flag bits, a full record (cm, angles, state, type) when first seen, then only what
  changed (int16 cm deltas, yaw byte, state, pitch), a gone record when out of range. Zombies every tick within 30 m, every
  2nd to 60 m, every 4th beyond and when dead (a state change goes at once); players 10 / 5 / 2.5 times a second within
  120 / 250 / 450 m. The client (`mp.js` zSample / zUpdate, `w/net.js` playersBin) interpolates between server-tick stamped
  samples about one send period + 70 ms behind. 30 bots, 150 s, same world: 8.0 -> 0.9 KB/s down per player (zombies
  29.9 -> 1.5 MB, players 4.2 -> 0.9 MB), tick 5.2 -> 4.5 ms; `node tools/zsmooth.mjs` (zombie motion jerk at a spawn) mean
  1.2 -> 0.5 mm. Memory goes with loaded tiles (3 x 3 around each player, kept until 5 x 5): ~5.4 MB of live heap per tile
  (was ~7.1 MB: segment ends in int32 millimetres, exact for the 3-decimal tile files, doors / built pieces / cars keep float64
  aside; piece ids in one sorted table per tile; raw collision queries ~15 % slower for the divisions)
  (`TILEMEM=<gamedata/s..> go test ./game/ -run TestTileMemory -v` measures it; `/api/status` load shows `tiles` and
  `heapMB`). Segments are compact (no stored cell list, small ints, one block per tile), pieces index one shared list, and
  the support check keeps pointers to the generated walls and floors instead of the tile file. Go lets the heap grow to
  about twice the live data before collecting: on a small machine set `GOMEMLIMIT` (e.g. `GOMEMLIMIT=2200MiB` on 3 GB).
  Visual checks: `node tools/tour.mjs <dir> <spawnIdx|x,z> [n]` (free camera around the n nearest buildings: corner, close
  corner, wall base, roof, inside a door, end wall; one jpg each + tour.txt with positions) and `node tools/pick.mjs <out.jpg>
  x,y,z yaw,pitch [px,py]` (one view + what is under a pixel: material, map, piece tag). Both run the page offline (rendering only).
- **Generator changes and the server cache**: the server keeps generated tile data in `data/gamedata/s<seed>/` and never
  regenerates it (the world is generated once). After changing anything that affects gameplay data (walls, doors, windows,
  floors, containers), delete that folder and restart the server, or the server and the browser disagree. Before release this
  needs a generator version in the cache path and a migration rule for live worlds.
- **Bodies (zombies and other players)**: `public/src/bodies.js`. Every body is a chain of shaped segments (pelvis, torso with neck
  and collar, head with nose/ears/eyes/teeth, upper arm, forearm, hand with fingers, thigh, shin, shoe; hats: doppi, headscarf,
  cap, police cap; long clothing; backpack) bent at waist, neck, shoulders, elbows, wrists, hips, knees and ankles. One instanced
  mesh per segment type, two detail levels (about 8.6k triangles within 30 m, at most 32 bodies; about 1.9k beyond). Colours
  are per body; blood, grime, bruises, doppi embroidery and atlas silk are drawn in the shader, no textures.
  Zombie poses: `Zombies.posture()` (shamble with limps and a dangling arm per zombie, reaching when aware, attack, thump,
  climb, lying corpses). Other players: `Multi.drawPlayers()` in `public/src/mp.js` (walk/run from their speed, crouch, torch arm,
  dead; hidden while driving or loading). The server sends a 7th value per player in `players`: flags 1 crouch, 2 torch,
  4 driving, 8 dead, 16 loading (`client.flags` in server/world.go). Clothes per player come from the account id.
  Look-dev: `body.html?view=near|line|head&i=..&pose=..` (on-screen buttons for zombies / players, pose, detail level; `who=players` uses the game's own `playerLook` / `playerPose` from bodies.js) (shots with `SOFTGL=1 node tools/cshot.mjs`; the GPU path in headless
  Chrome loses its context on this machine). In-game shots: `node tools/bodyshot.mjs <dir> [spawnIdx]` (two players face to
  face, standing and crouching, then a fresh character next to each of the nearest zombies).
- Security: the static handler never serves `data/` (database, tile cache), `server/`, `tools/`.

## 13i. Build mode
Player roofs (owner, 2026-11-25: "simple, flat wood planks assembled together. Player may place multiple roofs near each other";
later: "make roof in multiple sizes ... it can act like floor of next level too"): pieces `roof` (1 cell), `roof2` (2 x 2, saw,
carpentry 2) and `roof3` (3 x 3, saw, carpentry 3); boards side by side on joists, flush with the grid so neighbouring roofs join
into one surface. A roof is a walkable deck at the wall tops: walls, floors, stairs and more roofs are built on it like on a floor.

**Support and collapse** (`server/game/support.go`; owner: "Nothing must float by itself. When something breaks, it gives a tick
to the elements it held; each checks whether something else holds it, or falls; a fall wakes what it held"). One rule set for city
pieces and built pieces:
- wall (city piece or built wall / frame / window / door / barricade): held by the ground at its foot, a floor at its foot on
  either side, or a wall below. City walls of a building's lowest level always stand.
- floor cell (city floor cell, built floor or roof cell): anchored when a wall runs under one of its edges, the ground is just under
  it, or it is a building's lowest floor; otherwise it hangs from anchored cells of its level next to it, at most `builtSpan` = 2
  cells away (built) or, for city slabs, as far as it reached when generated + 3 (at least 4; computed from the tile file once per
  building level, `pristineDist`), so a hole in a big hall does not bring the whole slab down. A roof2 / roof3 falls as one piece.
- stairs: a floor or the ground at the foot, or a floor at the top landing. City roof (`bid:roof`): any top-level wall standing.
- Every removal (dismantle, knock down, zombies breaking a piece, a fall) calls `wakeAround` on its box: everything structural
  around is checked `supWave` = 0.35 s later (`supportStep`, at most 40 checks per step); what nothing holds falls (city: `bk`,
  built: `bx`, plus a `fall` event for dust and a `crash` sound), and wakes what it held. Furniture on a falling floor cell goes
  with it. Players under (or beside a falling wall) get `Crush` damage applied as a wound (`crush` message); zombies take damage.
- Placement uses the same rule: a deck too far from the walls is refused ("Too far from the walls holding it up"); the browser
  mirrors it roughly (`Build.held`) for the preview colour.
- Tests: `go test ./game -run Support` (built room + roof row, a 3-storey city building losing its walls),
  `node tools/supporttest.mjs http://localhost:8090 [shotdir]` (room, roof3, reach limit, collapse, crush, doors; screenshots kept in
  `design/progress/build/`).

**Doors off and on** (owner: "smashed city doors can't be repaired -> allow player disassemble some doors from other places and
replace"): "Take the door off its hinges" (screwdriver, hammer or crowbar, 8 s; not locked, no planks on it) turns an intact city
door into an item `door_wood` / `door_glass` / `door_metal` (kind of the doorway; `dw` = width, condition from its hp) and leaves
the doorway open (state broken). Carrying a door, a broken doorway offers "Hang a door here" (hammer or screwdriver, 10 s): the
door must be the same kind and within 12 cm of the width, and the wall must still stand (`Map.Doorway`). The hung door is closed,
unlocked, with the item's condition; the browser shows the leaf again (`gworld.showDoor`). Ops `unhinge` / `hang` in gamebuild.go.


Project Zomboid style building over the network; the server decides everything. Files: `server/game/build.go` (rules, geometry,
checks), `server/gamebuild.go` (protocol), `public/src/build.js` (drawing, collision mirror, preview, menu, actions).
- **Grid**: a piece snaps to the 1.5 m grid of the building under the crosshair (its own rotated grid; grid id
  `"<tile>/<building id>"`, building ids are per tile) or, in the open, to the world grid (`""`, axis-aligned, origin 0, 0).
  The client sends only (kind, grid, i, j, axis / direction, floor height y); the server computes the geometry
  (`GridFrame.Place`). Walls on edges (axis 0 along u, 1 along v), floors on cells, stairs from a foot cell up in direction
  0..3 (three cells, one 3.0 m storey).
- **Pieces** (`PieceDefs` in build.go = `PIECE_DEFS` in build.js): wall frame (2 planks, 4 nails, hammer), wooden wall /
  window / doorway with a door (on a frame; carpentry 1 / 2 / 2; window and door need a saw), plank barricade (waist high),
  floor (carpentry 1), stairs (8 planks, 12 nails, saw, carpentry 3). Carpentry XP on success. Walls, windows and doors are the
  kit's own `wall` / `win` / `door` pieces in the style `player_planks`; frame, barricade, floor, stairs are drawn in build.js
  with the kit builder (`G`), so they stay exportable.
- **Server checks** (`CheckPlace`): skill, tools, materials, reach (3.6 m, same storey), slot free on that grid (or a frame for
  wall / window / door, which replaces it), nothing blocking on the edge (walls, doors, windows, furniture), no player or zombie
  inside, supported (a wall: a floor or the ground within 0.6 m below on either side, or a wall below; a floor: the ground, a
  wall under an edge or a floor next to it; stairs: a floor at the foot and headroom). Timed: `op:"start"` begins the action,
  the finish is refused if it comes earlier than the action time (`BuildTime`, `DismantleTime`, `KnockTime`).
- **Persistence**: tile state `b` (`TileState.B`, piece id `pb<uid>` from `NextUID`), loaded with the tile (`Map.loadBuilt`),
  sent in `gtiles` and as events `bp` / `bx` / `bk` to players within 400 m. Collision segments are `SegWall` owned by a
  `*BuiltRT` (doors: the leaf blocks only when closed); floors and stairs are surfaces like the city's.
- **Zombies** batter built walls, doors, windows and barricades like doors (`ThumpsBuilt` and `HitBuilt`, hooked into the zombies' thump);
  at 0 hp the piece breaks (`bx` + crash noise).
- **Dismantle** (hammer or crowbar, G on a piece): half the planks (a wall on a frame counts the frame too), a third of the nails.
- **Taking the city apart** (`server/game/demolish.go`, owner 2026-11-25: "city floors must be destructable, player must be able to
  clear entire areas"). Every removable thing has a stable id; removing it puts `id: 0` into the tile state `p` (as for walls) and
  sends `bk`; the server re-applies it on load (`Map.applyGone`), every browser on `gtiles` / `bk` and after each rebuild of the
  tile's gameplay data (`Build.afterGame`, hooked at the end of `GameWorld.applyGame`):
  - wall piece `bid:wK:i:j:axis` (sledgehammer, 10 s): its door breaks and its window goes with it (2 bricks, +2 planks for a door,
    +1 for a window). Basement walls holding the earth back stay.
  - floor cell `bid:fK:i:j` (sledgehammer, 8 s; look down at the floor in front of you, or up at the ceiling): the server cuts
    the cell out of the merged floor surface (`cutFloor`: the rest stays as up to four rectangles), the browser does the same
    and redraws the tile without it. Ceilings are the underside of the floor above, so they go with it.
  - stair flight `bid:sK:i:j` (sledgehammer, 14 s): the ramp surface goes (`StairKey` finds it from its geometry).
  - roof `bid:roof` (sledgehammer or crowbar, 25 s, from the top floor looking up): the whole roof of that building (roofs are
    drawn per building); the top floor stops counting as covered.
  - furniture `bid:name@x,y,z` (hammer, crowbar or sledgehammer, 6 s): its collision segment now carries the id as `pid`
    (`public/src/gamedata.js`); containers must be empty (rolled now if nobody looked yet). 2 planks, 2 nails.
  - Drawing: the tile state passed to the tile worker carries `gone` (`city.tileState(k).gone`); `tilebuild.js` gives each
    building `bp.gone` and leaves dismantled furniture out; `grid.js` `floorMask` / `stairGone` / `roofGone` skip them in
    `assemble` and `blueprintPhysics` (the blueprint and so the furniture placement are never changed: nothing regenerates).
  - Load-bearing rules: the lowest floor of a building stays (no holes into the ground); a floor cell with furniture on it, or
    someone standing on it, cannot be broken up directly; what loses its support collapses (see "Support and collapse" above).
  - **Cache**: furniture pids are new in the generated tile data. After merging, delete `data/gamedata/` once (the server
    regenerates it); with the old cache furniture simply cannot be dismantled on the server.
- **Plank roof** (piece `roof`, 3 planks, 4 nails, hammer, carpentry 1): a cell of roof on the wall tops, one storey above the
  feet (aim up from inside the room); needs a wall under an edge or a roof / floor next to it. It is a walkable surface.
  `Map.Covered(x, z, y)` (a building with its roof, or any floor / built roof over the head) replaces `BuildingAt == nil` as
  "in the open" for campfires in the rain (`gamefire.go`).
- **Repairs** (`op:"repair"`, a plank + 2 nails + hammer, 4 s, carpentry XP): built pieces (+50 % of full hp), city doors (not
  broken; DOOR_HP by kind) and the planks over a city door / window. Inspect shows the condition (hp / max).
- **Barricades off**: city doors / windows keep "Remove a plank" (hammer or crowbar; the `bars` message gives the plank back);
  the built plank barricade has `n` planks: "Remove a plank (n left)" (`op:"unbar"`, 2.2 s), each one weakens it, the last one
  takes it down.
- **UI**: N opens the build menu (also a "Build (N)" button in the crafting window); click a piece, aim, click to build, R
  rotates, Esc / right click cancels; the preview is green or red with the reason under it (`#buildhint`).
- **Test**: `tools/testserver.sh [--build] [--fresh]` starts a throwaway server on :8090 with `GAME_TEST_GIVE=1` (lets the test give
  itself materials; never set it live), everything in `data/test/`; then
  `RESTART="tools/testserver.sh" node tools/buildtest.mjs http://localhost:8090 [shotdir]` (protocol checks; with a dir also a browser pass:
  every piece through the real client, screenshots, a city wall knocked down and walked through).
- **Built doors and windows (2026-12-16)** (`server/game/builtopen.go`; ops in gamebuild.go; menu actions in build.js). Every
  state lives on the piece (`Built`): `bars` (planks across, up to 4) and `bs` (which side they were nailed on, +-1 against the
  normal (-uz, ux)), `lock` (a door's bolt: the side it was shot from), `w` (a window: 0 shut, 1 open, 2 smashed, 3 cleared).
  - Planks (`op:"bar", id`, timed `bar:<id>`, `BarTime` 3.4 s minus 0.2 s per carpentry level, min 1.6; hammer, a plank and 2
    nails; carpentry XP; noise): only on a shut door or any window. Two or more planks also stop sight through a window. A
    planked door does not open. `op:"unbar"` takes one off (plank back), `op:"repair"` mends the planks first. Dismantling gives
    the planks back too. Blows (players `bash` kind `built`, zombies) go to the planks first (`hitBuiltBars`).
  - Bolt (`op:"lock", id, on`): a shut door, bolted from the side you stand on; it is unbolted only from that side or by its
    builder; from the other side it is pried with a crowbar (`op:"pry", id`, timed `pry:<id>`, `PryTime`; 10 % hp) or broken.
    `op:"door"` with `unlock` opens a bolted door from the bolt side in one go.
  - Windows (`op:"win", id, state`): open / shut (not with planks), smash (glass sound and noise), clear the glass. An open,
    smashed or cleared window with no planks is climbed through (the client's `climb`, server `Sim.windowPass` ->
    `builtWindowPass`); a shut or planked one stops the move. Zombies at a shut window break the glass about half the time, else
    thump it; at an open or broken one they climb through (`zombieOnBuilt`). Drawing: the sash swung open, the pane
    `glass_broken` or gone, planks (`barsPart`) mirrored to their side.
- **Pitched roofs (2026-12-16)** (`server/game/slope.go`, owner: "pitched roofs per cell"): piece `slope` (3 planks, 5 nails,
  hammer + saw, carpentry 2): one 1.5 m cell rising `SlopeRise` = 0.75 m in its direction (A 0..3 like stairs, R rotates); boards
  on rafters with a fascia at the low edge and half a ridge cap at the high edge, so two slopes meeting high edge to high edge
  make a ridge. It is a walkable ramp (a `Surf` with a gradient, 27 degrees) and covers like a flat roof (`Map.Covered`). A slope
  is anchored when a wall top (city or built) runs under any of its edges at the slope's height there, or its low edge rests on a
  deck; otherwise it hangs from a same-grid neighbour whose shared edge is at the same height, up to `builtSpan` cells
  (`slopeHeld`, used by support.go: it falls when its walls go). A second row starts on the high edge of the first (the preview
  puts it there). Piece `gable` (2 planks, 4 nails, hammer + saw, carpentry 2): the triangle that closes a slope's side, built on
  a wall top edge: `h` = how many rows it climbs (0..3), the high end follows A & 2; the preview picks both from the slope next to
  it. Collision: 3 steps.
- **Hip roofs (2026-12-18)** (slope.go `roofPlanes`, build.js `ROOF_PLANES`): pieces `hip` (outer corner), `valley` (inner corner
  of an L), `ridge` (a ridge along the middle of the cell, rising half a rise from both sides) and `hipend` (the end of such a
  ridge), costs and rules as `slope`. A roof cell is the lowest of a few planes (a valley the highest), each rising `SlopeRise`
  across the cell from one edge (d 0 = A, 1 = A + 90 degrees, 2, 3): slope {0}, hip min {0, 1}, valley max {0, 1}, ridge min
  {1, 3}, hipend min {0, 1, 3}. Same pitch everywhere, so cells join edge to edge. Each plane is a `Surf` cut to its part of the
  cell (`Surf.Cut` half-planes, checked by `Map.top` / the browser's `Surfaces.top`). Support: a wall top under any edge at the
  roof's height there, an eave (an edge all at the foot) on a deck, or joined edge to edge (3 points) to a held cell. A roof an even
  number of cells wide: slopes along the eaves, hips at the corners, rows climbing inwards (a 2 x 2 top is four hips); odd: the
  last row is ridge cells with a hip end at each end; an L gets a valley at the inner corner. The preview takes the height that
  joins the cells next to it. Drawing: boards per face, dark underside, fascia along eaves, caps on hips / ridges, flashing in a
  valley. Test: Go `TestHipRoof` (pyramid, ridge row, L: the walkable height against the straight roof over the plan, collapse),
  `node tools/hiprooftest.mjs <base> [shotdir]` (browser, screenshots in `design/progress/buildmode/`).
- Test: `node tools/openingstest.mjs http://localhost:8090` (bolt from the other side refused, pried, planks on / off, window open
  -> climb accepted, shut -> sent back, smashed, cleared, planked -> sent back, blows take planks off, slope and gable, tile state
  for a late subscriber); Go `go test ./game -run 'TestBuiltOpenings|TestSlopedRoof'`.
- Not done: a ridge crossing piece (L with odd arm widths); pitched roofs per cell for the city (a city roof comes off whole); the ground floor slab; rubble piles from collapses (pieces vanish with dust; container contents on a fallen floor are lost); per-building zombie
  paths ignore built walls outside the building's own footprint; hanging salvaged doors in player-built doorways.

**Building in the metro** (owner, 2026-12-16: "Implement buildings in metro. It must work like in the game Rust: players can build
walls anywhere in tunnels and metros"). `server/game/metrobuild.go` (rules), mirrored in `public/src/build.js` (`roomCheck`,
`roomHolds`); tests `go test ./game -run Metro` and `node tools/metrobuildtest.mjs http://localhost:8096 [shotdir]` (screenshots in
`design/progress/metrobuild/`).
- **Rooms**: the metro's open spaces come with the gameplay data as `spaces` (`fam_metro.js` `Phys.space` -> `gamedata.js` ->
  `gamegen.mjs` -> Go `Tile.Spaces`): one per 3 m tunnel / cut segment (`mt:t<piece>.<sample>`, origin on the centreline at the
  sample, u along the track), one per station (`mt:s<id>`: hall and vestibules on the station's frame) and one per transfer passage
  leg (`mt:x<id>.<leg>`). Each has its plan rectangle (along a0..a1, across l0..l1), floor height and ceiling profile across (the
  arch, the hall vault). A room is its own build grid, so walls follow a curving tunnel; under the crosshair the room wins over the
  world grid. Entrance corridors are buildings (`mentry`) and use the building grids as before.
- **Where a piece may go**: inside a room's plan and height, else "That would be inside the rock." A wall is tested at 9 points along
  it: the middle needs a floor (bed, walkway, platform) and nothing in the way; outwards from it, once a point is in the metro's own
  structure (lining, central wall, platform edge, columns, trains' bodies: segments of the tile's own data) or in rock, the rest of
  that end may only be structure: so a wall clips into the lining like in Rust, but cannot reach through the central wall, a
  train, another piece or into the next cell. Floor surfaces through the piece height (train floor, stairs) are in the way; the top
  may reach 0.6 m into the vault. Floors and roofs stay inside the room across, out of the structure, under the ceiling; stairs need
  head room under the arch. Pieces on the world grid underground are refused ("The ground is in the way.").
- **Support**: the earth above does not count as ground. Walls and stairs stand on the room's floor (also on the tunnel's slopes);
  a floor / roof cell is held by the room when it rests on the room's own floor, is wedged under the ceiling, or has an edge in
  the lining / against a structural wall; otherwise by walls and neighbours as on the surface. So a roof against a tunnel wall
  stands; a floor in the middle of a hall falls when its walls go.
- **Stair flights** (2026-12-18): every flight is a room of its own (`fl: 1`, fam_metro.js `flightSpace`): the station wells
  (stairs and escalator banks), the flights of elevated stations, their stair towers and the stair legs of transfer passages. Its
  floor follows the steps (`gy` = the flight's slope), its ceiling is 2.6 m over them, it stops 0.1 m short of both ends (a wall
  on the landing's grid line belongs to the hall / vestibule / platform). Where rooms overlap a flight wins (`roomWhere`, build.js
  `rooms`). On a flight only walls go, across it ("Walls on stairs go across them.", "Only walls go on stairs, across them."):
  a wall stands on the step under it, its ends in the well's side walls; the flight's own handrails and escalator balustrades
  inside it do not count as in the way. So a station is barricaded at its stairs with a row of frames / walls / a door on any
  grid line from the foot to the head (the underground wells are 6 m wide: four walls; Halqa flights 3.2 / 4.6 m: two; tower
  flights 1.5 m on the tower's own grid `mt:s<id>.t0|1`: one). Walls along the steps would float over them; floors would cut them.
- **Parked trains** (2026-12-18): every car is a no-build box in the gameplay data (`nobuild`: centre, axis, half sizes, heights;
  fam_metro.js `Phys.nobuild` -> gamedata.js -> Go `Tile.Nobuild`). `Map.trainAt` / build.js `trainAt` test any piece at points
  over its footprint (a wall along its edge, decks and stairs over their cells) and through its height: in, on or under a car
  "There is a train in the way." on every grid (tunnels, stations, the world grid at elevated stations and yards). Before, about
  one wall in six tried round a car went in it (on its floor). Building in the doorways was not chosen: a 1.3 m door gap never
  lines up with the 1.5 m grid, so it could only be a special piece.
- **Elevated stations** (2026-12-18) are rooms too, on the station's grid: the platform level under the roof (side platforms:
  platforms, tracks and the doorway thresholds under the vault; Halqa: the whole deck under the barrel vault; `e: 1, out: 1`),
  the Halqa ground-floor vestibule (`e: 1`), the stair towers (`e: 1`, their own grid). Building there follows the room rules
  (walls clip into parapets and over platform edges, decks are held by the room as underground). `Map.Covered` counts every metro
  room with a ceiling (not open cuts), so fires, rain collectors and planters treat tunnels, stations and station roofs as
  covered; `Map.Sheltered` (the air of a building) is every such room but the `out` ones: body heat (gamechar.go) gets
  `Shelter` in tunnels, underground stations, vestibules and stair towers, and `Roof` (dry, outside air) on an elevated
  platform. Before, every player in the metro got wet in the rain. The browser's rain map (w/precip.js `rects`, gworld.js
  `roofSource`) draws no drops under the station roofs.
- Tests: `go test ./game -run Metro` (TestMetroStairFlight, TestMetroTrainNoBuild, TestMetroElevatedCover besides the earlier
  ones); on generated tiles `METROTILES=<dir> go test ./game -run MetroReal -v` (server/game/metroreal_test.go: every flight
  takes a full row across on every grid line, no wall goes into any car, elevated rooms covered / sheltered; the tile list is in
  the file); `tools/metrobuildtest.mjs` sections 3-5 and their browser shots.
  The generated gameplay data gains `spaces` flags and `nobuild`; the server's cache follows the code hash, so it regenerates by
  itself. The world files need no rebuild (only gameplay records changed).

## 14. Working rules and decisions (from the project owner)

These were given during development; keep following them.

- **Modern city (2026-11-25):** Tashkent is a modern city, not an ancient one. Cars, furniture, food and clothes are much like
  anywhere else; Uzbek specifics only where they reflect everyday life today (plov, the very common white mid-size sedan,
  marshrutka minibuses). No ancient or stereotype-heavy content.
- **Art direction:** the chosen looks are **c01 "Chinor soyasi"** and **c02 "Saraton"** (`design/concepts/c01`, `c02`; c02's
  lighting/post stack is the base of `public/src/w/env.js` and `post.js`). New content must match their colours: warmth from textures
  (ochre brick, loess plaster, bleached lime), near-white low-saturation tints, hard warm sun against cool shade, lots of trees;
  turquoise only as an accent. Check renders against the concept shots.
- **Everything 3D is real 3D:** looks are shown as real three.js renders, never 2D mock-ups.
- **Construction grid (Project Zomboid style):** every building, in the city and built by the player, is assembled from grid
  pieces (1.5 m cells, 3.0 m storeys, 4.5 m shop/hall floors). The player can build with every ordinary piece. Landmarks
  (TV tower, domes, minarets) may use custom pieces flagged `player: false` that the player cannot use.
- **Stairs** follow `stairCells(h)` and switchback cores (`addStairs`); a flight must never end at a wall or slab.
- **Exportable assets:** everything must export to glTF 2.0 (the game may move to Unity or Unreal).
- **Mahallas:** houses vary a lot and almost always have yard walls and a gate; research by panoramas, satellite images and
  maps (`tools/pano.mjs`, `tools/sat.py`, `design/research/mahalla/`). Next step chosen by the owner: detect mahalla areas
  from OSM and generate yard walls for every house in them (see STATUS.md).
- **TV tower:** highly detailed, outer ladders functional, perimeter secured; the player can enter, clear it and survive there
  (`design/research/tv_tower/NOTES.md`, `design/wip/tvtower/PLAN.md`, `public/src/kit/fam_tvtower.js`).
- **Deliverables:** pages for the owner are local `.html` files in `design/`. Original work only: no copied
  logo files; chain names only as agreed in docs/DESIGN.md. No tool-attribution lines ("generated with …", co-author tags) in code comments, docs, commit
  messages or changelogs.
- **Contributions:** every change is reviewed before it is merged; see `CONTRIBUTING.md`.
- **Privacy:** API keys and other secrets never go into the project, notes or messages.
- **Multiplayer only (2026-11-20):** no single-player work. If single player is ever wanted it is the same game on a local
  server the player joins. One code path: browser client + Go server.
- **Everything server side:** the server owns the world and every player's state; the client moves its own player smoothly and
  the server checks each move (speed, walls, floating) and every action (reach, floor, line of sight, damage caps, rate limits).
- **Generated once, then persistent:** procedural generation only creates a building's first contents. After that the world is
  objects with stable ids; a player's edit (break a wall, place a door) changes only that piece, its collision, paths and light.
  Furniture and loot never regenerate. Saves are changes against the seed, keyed by id, never by list position.
- **Never copy the server database** (`data/server.db`: accounts, sessions) between machines or into archives.
- **Map data is frozen:** rebuilding `public/world/tiles` from a newer OSM extract changes buildings and ids and breaks every saved
  world state; do it only on purpose, with a fresh server database.
