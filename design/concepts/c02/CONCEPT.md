# Saraton

## 1. Name
**Saraton** — Uzbek for the dog days, the forty hottest days of summer.
A sun-bleached plane-tree city: shade is shelter by day, and at night the only light you trust is in your hand.

## 2. The idea
Grounded realism with a photographer's grade. Tashkent is a city of tree tunnels, so the picture rests on one contrast: **hard warm light against deep cool shade**. Day is colour-reversal street photography: over-exposed whites, cobalt sky, ochre brick. Night inverts it: cool day-for-night moonlight, with sodium vapour and curtained windows as rare warm islands. Turquoise tile is the only jewel colour and always marks the skyline.

## 3. Day
Sun 64° high, intensity 6.2 against a sky of ≈0.4: sun:shade about 8:1, held by a filmic curve. 4096² PCF shadows read as leaf dapple. Haze is loess beige (0.003/m). Exposure 0.95. The eye travels: whitewashed trunk, dappled brick, figure in the road, dome and minaret in the canopy gap.

## 4. Night
Sources: a full moon over the dome (0.21, blue-white, soft VSM shadows), 2 of 7 street lamps at the far end (sodium, with cones of lit dust), a handful of windows, one entrance lantern, the player's torch. Exposure 3.3 puts moonlit asphalt near 20 % and shade near 4 %. The road reads by moon sheen and painted kerbs; distant infected are silhouettes against the lamp pool; near ones are caught by the torch — a cold-white 11° beam, a weak spill, its own shadows. Their eyes return the beam.

## 5. Other conditions
**Dusk / dawn** — sun 8° up, raking down the street; dome and minaret flatten into orange dust; screen-space shafts; lamps and windows wake.
**Rain** — overcast, no key light; asphalt darkens by half, roughness ×0.38, noise-masked puddles mirror the probe; sparse short streaks.
**Fog** — 0.015/m with fast height fall-off: trunks stack like paper cut-outs, upper storeys and dome float clear.
*Autumn*: crowns tinted ochre by one uniform, litter ×4. *Winter*: leaf instances off, violet overcast, snow in the puddle mask.

## 6. Palette
Day — `#2E5FB8` cobalt sky, `#D9B45E` sunlit brick, `#EDE6D2` bleached lime and glare, `#3F5E2B` chinor green, `#4A5560` cool shade, `#1FAFA6` tile turquoise.
Night — `#0A1220` shadow, `#2C4468` moonlit air, `#AFC3DA` moon on asphalt, `#F2952E` sodium and windows, `#E8F0F7` torch, `#1E8F8A` dome.

## 7. City kit
Scanned PBR sets, tinted per vertex. Facades are modelled: 30 cm window reveals, 1.3 m loggias each glazed, boarded or left open by a seeded "tenant", AC boxes, gas main, drainpipes, canopies. The 9-storey screen is an instanced perforated panjara module (one draw call). Trees: tube skeletons, flaking bark with ragged lime to 1.4 m, about 1 000 alpha-to-coverage leaf sprays per crown with baked exposure and translucency. Vehicles: lofted bodies with real wheel-arch cut-outs; paint, glass and dust from one canvas. Decay is neglect, not ruin: drifted leaves, gutter weeds, missing panes, improvised barriers.

## 8. Figures
Ordinary clothes on wrong postures — dropped head, one dead arm — so silhouette works at 50 m. Pallid skin, dark stains at mouth and chest. At night they are black shapes until the torch finds them. Player's hands: bare forearms and a scuffed aluminium torch low-right, lit by its own spill.

## 9. Post stack
1. HDR half-float scene, MSAA ×4, alpha-to-coverage foliage.
2. Depth-only AO: half res, 12 taps, radius 0.9 m, strength 1.15, bilateral blur.
3. Atmosphere: analytic height fog tinted toward the light — day 0.003 / night 0.0034 / dusk 0.003 / rain 0.0048 / fog 0.015; 28-tap shafts (dusk 0.55, night 0.02).
4. Bloom strength/radius/threshold: day 0.3/0.65/0.95, night 0.5/0.7/0.9, dusk 0.4/0.75/1.0, rain 0.3/0.7/0.85, fog 0.3/0.8/0.9.
5. Grade: exposure 0.95/3.3/1.25/1.4/1.0, filmic curve, cool-shadow/warm-highlight split, vignette 0.26 (night 0.42), grain 0.02–0.035. No depth of field.

## 10. From this street to the whole city
Seeded generators over one material library: OSM footprint and type drive a facade grammar; leaves, lattice and litter are instanced per tile. Lighting is sun/moon plus one prefiltered local probe per tile — why shade is green-grey, not sky-blue.
Measured at 1600×900 on the RTX 3060 (shared with other jobs), uncapped median: **day 78 fps / 381 calls / 1.73 M tris; night 67 / 505 / 2.42 M; dusk 72 / 389 / 1.77 M; rain 80 / 382 / 1.73 M; fog 75 / 388 / 1.77 M** (triangles include shadow passes).
To fake: impostor crowns and flat far facades, cached cascaded shadows, blended probes. Here the sight-line through the canopy to the dome is staged.

## 11. Risks
Foliage is the budget: crowns over 389 km² need impostor LODs early. High-key day goes flat without trees — plazas need awnings and haze. Night readability leans on the moon; new-moon nights need a design answer.
