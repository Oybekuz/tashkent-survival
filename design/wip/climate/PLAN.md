# Seasons, temperature, rain, snow, plants (owner, 2026-12-10)

Owner's request: "make rain collection system, rain drops and if you can, next goes snow mechanics. But this must be rare and
game must have time, days, time of year. it must be cold outside in winter (real data for Uzbekistan). If player plant something,
it must not grow if we don't heat it with something. cars must have temperature isolation levels ... most of zombies slow down in
cold." Earlier the same day: rain drawn the light way (GPU streaks round the camera, a roof map so it does not rain indoors but
does outside the window; player-built roofs and floors update the roof map).

Everything is the server's (multiplayer only): the calendar, the weather, the outside temperature, body heat, car cabins, plants,
rain collectors. The browser draws and shows.

## Climate data: Tashkent, 1991-2020 normals (climatestotravel.com, from the station records)

| | Jan | Feb | Mar | Apr | May | Jun | Jul | Aug | Sep | Oct | Nov | Dec |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| mean min °C | -1.2 | 0.2 | 5.5 | 10.1 | 14.3 | 18.5 | 20.1 | 18.4 | 13.4 | 8.3 | 3.7 | -0.1 |
| mean max °C | 7.3 | 9.7 | 16.2 | 22.3 | 28.1 | 33.6 | 36.0 | 34.8 | 29.6 | 22.2 | 14.2 | 8.7 |
| precipitation mm | 55 | 72 | 66 | 63 | 41 | 17 | 3 | 2 | 5 | 24 | 51 | 58 |
| days with precipitation | 8 | 8 | 9 | 8 | 5 | 3 | 1 | 0 | 0 | 3 | 6 | 8 |
| sunshine h/day | 3.5 | 4.5 | 5.5 | 7.5 | 10 | 12 | 12.5 | 11.5 | 9.5 | 7 | 4.5 | 3.5 |

Records: 44.6 °C (July 1997), -29.5 °C (December 1930); below -20 °C last in January 1969 (-23.1); cold waves of -15 °C or
lower happen, not every year. Winters alternate rain and snow; snow lies only a few days at a time.

## Decisions
- Calendar: day 0 = 1 September (as the browser always said). `calendar.daysPerMonth` in data/game.json, default 10 (a year of
  120 game days, so players reach winter); 30 gives real months.
- Outside temperature: the month's mean min / max interpolated between month middles, a daily curve (coldest at 06:00, warmest at
  15:00), a smooth day-to-day anomaly (seeded by the world seed and the day, sd about 3 °C) and rare winter cold waves (a few days
  down to -10..-18 °C, about one winter in three). Rain and cloud flatten the daily curve.
- Weather: a day is wet with the month's chance (days with precipitation / 30), wet days have rain spells; below +1 °C it falls
  as snow (so snow is rare: some winter days only). Fog on cold calm mornings. `weather.mode: fixed` still forces one kind
  (clear | cloudy | rain | fog | snow).
- Snow lies on the ground while it is cold: depth grows while it snows, melts above 0 °C (faster in sun and rain).

## State (2026-12-10)
- Phase 1 written: server/game/climate.go (+ climate_test.go: monthly means within ~1 °C of the normals, ~9.5 snow days a year
  in Dec-Feb, extremes -15.6 .. +43.2 °C over ten simulated years), gameworld.go (calendar, seasonal weather, temperature, lying
  snow saved as world key "snow", env message temp / snow / dpm), HUD date by the server's calendar and temperature (ui.js
  dateStr / tempStr, #ctemp), a "snow" look in w/env.js CONDITIONS.
- Phase 2 drops done: w/precip.js (one instanced mesh, DoubleSide: the streak quads face either way), roof map from the near
  buildings' footprints (grown by one texel for walls and seams) and player decks; redrawn at once when a near tile or a build
  changes (EnvSky.roofKey), when the camera moves 6 m, every 5 s. Looked at in the game: rain over the canal, snow flakes, dry in a
  school classroom, rain seen through a doorway (design/progress/climate/; tools/rainshot.mjs, tools/rainprobe.mjs).
  Snow cover done: env.js SNOW_GLSL / SNOW_APPLY in every material with the sky occlusion map (mats.occ): white on faces that look up
  and have nothing above them (roofs, open ground, tree tops; not floors under a roof), patchy below ~3 cm, all over from ~6 cm;
  U.uSnowCover from the server's snow depth (gworld.js; ?snow=cm offline). Graphics "low" has no occlusion map, so no snow cover.
  Known: the terrain's flat triangles show as faint bands on white slopes (lighting, not the snow).
  Window frost (owner 2026-12-10: "windows freeze ... after 10-20 minutes when snow started"): server env.frost = minutes of
  snowfall in real time (game.FrostStep: grows while it snows, holds below -3 °C, thaws above 0; saved as world key "frost");
  env.js FROST_GLSL / FROST_APPLY on every whole-pane glass material (not shards): each window by its grid cell and storey ices
  over at its own point between 10 and 20 minutes, over 4 minutes, as crystals along the pane; ?frost=min offline.
  Not done: car windows, splashes / ripples, wet roofs dripping.
- Phase 3 done (2026-12-10): server/game/heat.go (+ heat_test.go): clothing warmth (items.js `warm`, one item per slot: T-shirt 2,
  coat 16, beanie 3, boots 4 ...), shelter (building: air*0.6+6, car: air*0.7+4 until phase 4), fire / stove / tandoor within
  reach +18, sprint +5, walking +1.5, asleep -2, wet clothes keep 40 % of their warmth. Below a felt 14 °C the body cools by
  0.05 °C per degree per game hour; under 36 °C hunger and fatigue grow, under 35 °C damage ("the cold"). Wetness is the
  server's now (rain 25 / snow 8 per game hour outside; dries by air, shelter, fire). vit sends body, wet, felt; moodles
  Chilly .. Hypothermia and Warm .. Heatstroke; the health screen shows body heat; item info shows warmth.
- Phase 4 done: cartypes.js `ins` for every car (minitruck 0.25, microvan 0.35, minibus 0.4, hatch / lorry 0.45, pickup 0.5,
  sedan 0.6, off-roader 0.7, ambulance / fire engine 0.6, Guard 0.8-0.85), lowered by broken windows; heat.go CabinStep (the cabin
  follows the outside air, the heater pulls it to 21 °C while the engine runs, sun +8 on a parked car on a clear day);
  gamecar.go cabin() per live car, brought up to date when a player inside asks. At -10 °C after hours with the heater: a good
  car ~15 °C, a draughty one ~7 °C.
- Phase 5 done: zombies.go Sim.coldK: below +5 °C (the building's air when one is inside) a zombie keeps 1 - 0.45 * (5 - air) / 20
  of its speed and attack rate (55 % at -15 °C); one in five by its seed does not care. Sim.Air from the world each step.
- Phase 6 done, as a placed object rather than a build piece: the rain barrel (`raincollector`, crafted from 4 planks, 6 nails
  and a sheet with a hammer) is set down like a campfire kit; server/gamerain.go keeps the barrels (saved as world "rainc"),
  fills them in rain (3 L per game hour) and snow (1 L) when nothing is over them (Map.Covered), up to 60 L; players fill
  bottles with clean water (Char.FillClean, 1.5 L a bottle), drink from it or take it apart. main.js draws the barrel with a
  funnel and the water level.
- Phase 7 done: seed packets (carrot, onion, tomato, watermelon; 5 beds each) in tool shelves, shelves, crates and bazaar crates;
  a potato plants too. Sowing needs a heavy hoe or a shovel, soil (server reads the terrain cover: earth, grass, wood, field,
  bank, yard) and open sky. game/plants.go Plant.Grow: grows above +8 °C (full rate from +20, half above +32), needs wet soil
  (rain fills it, a bottle of water by hand; dries faster in the heat), dies in a hard frost (below -1 °C, a few hours) or dry
  soil (about a day and a half); a lit fire within 4 m adds 15 °C. 4-7 game days to ripe; yield by health. server/gameplant.go
  keeps the beds (world "plants"), steps them every 2 s. main.js draws mound, leaves by stage, fruit when ripe, brown when dying.
  Not done: indoor planters / heated rooms (no soil indoors), a farming skill.

## Phases (each its own commit, tests with --jobs 1)
1. Calendar + climate on the server (`server/game/climate.go`, test), env message with date, temperature, snow cover; HUD date
   and temperature.
2. Rain and snow drawn: one GPU-animated mesh of streaks / flakes round the camera, the roof map (city outlines + player decks),
   off underground; snow cover on terrain, streets and roofs (uniform uSnow), splash ripples in puddles.
3. Body heat on the server: clothing warmth (`warm` per wear item), indoors / car / fire / wet / wind, body temperature, cold and
   heat moodles, hypothermia damage. Wetness moves to the server (rain, swimming).
4. Cars: cabin temperature per car, insulation per model (`ins` 0..1), heater while the engine runs.
5. Zombies slow in the cold: speed factor below +5 °C (most of them; about one in five does not care).
6. Rain collector (build piece: barrel + funnel), fills with rain and snow melt; bottles fill there with clean water.
7. Plants: seed packets in loot, plant on open ground (hoe/ketmon), stages over days; need water (rain or watering) and warmth
   (above +8 °C to grow; frost kills them); in winter only next to a heat source (lit fire, stove with power, heater) or in a
   heated room.
