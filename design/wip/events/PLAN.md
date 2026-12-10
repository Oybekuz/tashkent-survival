# Event scenes and uniforms by place (owner, 2026-12-10) — done

Owner: "at some places, create 'events'. For example 2-3 medical cars and bunch of zombies around must be generated in medical
clothings. somewhere national guard cars and military zombies around. somewhere bunch of zombies in chemical protection suits.
people with uniform may be around schools, banks or some other places. around hospitals and other medical facilities zombies have
higher chance be in medical uniforms. somewhere firemans and their transport too". Then: "not all this plans we will do today.
add them to plans".

Depends on the special vehicles (National Guard armoured truck and 4x4, ambulance, fire engine), being added in the fork
`../game2` (car types with weight 0 in the random parked-car roll, `ins` insulation, a shared placement function for special
cars mirrored in Go).

## What exists
- Outfits: `ZOMBIE_VARIANTS` (public/src/items.js) incl. doctor, scrubs, hazmat, military, police, guard, cook, driver, courier,
  work, builder; server/game/zombievar.go `PickVariant(seed, police)`, `VariantDrops`; drawn by bodies.js `variantLook`.
- Zombies spawn on the server (server/game/zombies.go, `PickVariant`); building kinds in the map data (MED, SCHOOL, POLICE, FIRE,
  OFFICE, INDUSTRIAL, CONSTRUCTION ...; banks among OFFICE / RETAIL sub tags).

## State
- Step 1 done (server only: the clients get each zombie's Var): zombievar.go PickVariantAt with a table by building kind (MED
  doctors / scrubs 65 %, SCHOOL teachers and a guard, BANK / OFFICE / HOTEL smart clothes and guards, INDUSTRIAL / CONSTRUCTION
  workers, FOOD cooks, GROCERY aprons, FUEL overalls; half the chance outside within 12 m of the building). The outfit is saved
  with the zombie (ZombieRec.V = variant + 1).
- Step 2 done (firefighter): bodies.js outfit 'fire' (a closed heavy coat, black or tan, with a zip and lime reflective bands
  on the chest, waist, cuffs and shins; a yellow / white / red helmet); items firecoat, firepants, firehelmet; zombie variant
  'firefighter' (weight 0: FIRE stations 60 %, later the fire crew scene). No separate National Guard look yet (military fits).
  Screenshot design/progress/2026-12-10-firefighter.jpg.
- Step 3 done: public/src/events.js eventScene, called by deriveGame after specialCars (browser and tools/gamegen.mjs agree):
  6 % of tiles with outdoor spawn points (by tile key hash) hold a scene at one of them: medical (2-3 ambulances at odd angles,
  8-15 doctors / scrubs), guard (Guard truck + 4x4, 6-10 soldiers), hazmat (0-1 Guard truck, 6-10 in protective suits with a
  few soldiers), fire (1-2 fire engines, 5-8 firefighters); the kind is weighted by the tile's buildings (MED, POLICE,
  INDUSTRIAL, FIRE). Vehicles through parking(); the infected as D.zev [x, z, variant] -> tile file "zev" -> Go Tile.Zev,
  spawned once at the tile's first population (zombies.go spawnTile, after the metro). 5 scenes in the 64 tiles round the
  centre (e.g. 0_1 three ambulances at 114, 456). Tiles already generated keep their old data (delete data/gamedata).
- Step 4: Go TestPlaceVariant (heat_test.go), node tools/tests/events_test.mjs (0_1 medical scene, the same twice; in the full
  suite). Later: a burnt building by the fire crew, a separate National Guard look, scene loot (stretchers, kits) in the vehicles.

## Plan
1. Uniforms by place: a zombie spawned in / near a building gets a biased variant: MED doctor / scrubs much more often; SCHOOL
   teachers (smart, cardigan, blouse) and a school guard; banks / offices smart and guard; POLICE police; FIRE firefighters;
   INDUSTRIAL / CONSTRUCTION work / builder / overalls. Deterministic from the zombie seed and the place; browser and server agree.
2. New outfit: firefighter (heavy jacket and trousers with reflective bands, helmet, boots, gloves) as real wearable items
   (items.js, items.json via export_items, bodies.js, zombievar drops). A National Guard look if `military` does not fit (dark
   navy uniform, armour vest, helmet; faces uncovered).
3. Event scenes, rare and deterministic (tile + world seed; a few per district), on open reachable ground (streets, plazas, car
   parks): medical (2-3 ambulances at odd angles, 8-15 doctor / scrubs zombies), National Guard checkpoint (1-2 guard vehicles,
   military zombies), hazmat team (hazmat zombies, maybe a van), fire crew (fire engine, firefighter zombies, near a burnt
   building). Zombies spawn with the tile's first population; loot follows the outfit drops.
4. Tests: Go parity (fixtures via `node tools/export_fixtures.mjs`), a known tile gets its scene, light tests with --jobs 1.
