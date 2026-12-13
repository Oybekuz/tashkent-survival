# Chinor soyasi

## 1. Name
**Chinor soyasi** — "in the plane tree's shade". A sun-hammered, dust-bright Tashkent where shade is territory, turquoise is the only jewel, and night is moon-silver with sodium embers.

## 2. The idea
Photographic, not painterly: scanned PBR surfaces under honest light, graded like colour-reversal film. Day is 1970s Kodachrome street photography — hard sun, open blue shadows, one accent colour. Night is moonlit long-exposure photography: cool silver planes, small warm practicals. The street runs at bearing 60° and sun and moon follow the real summer sky of 41°N, so the city has a compass the player can learn.

## 3. Day
Sun 59° high over the right shoulder, intensity 10.5. Cobalt zenith, pale loess horizon. Shadows are soft leaf dapples; shade is filled by blue sky light, attenuated by a top-down canopy-visibility map, plus a warm bounce term. Haze 0.004/m, exposure 0.60. Sunlit asphalt lands at 69 % display luminance, shade at 14–21 %. The eye travels: dappled foreground → white car in the sun pool → dark tunnel → turquoise dome.

## 4. Night
Sources: a low waning moon (intensity 0.66, shadowed), two of seven sodium lamps, a few tungsten windows, the flashlight. Frame mean 19 %: moonlit asphalt 33 %, unlit shade 5 %, so road, car and silhouettes read unaided and the panel block's lattice turns to silver lace. The flashlight is a 25° cone with reflector cookie, cast shadows and a marched beam in the dust (pool 46 %); a faint 7 m fill stands in for dark-adapted eyes. Saturation drops to 0.82 so only warm lights keep colour.

## 5. Dusk / dawn, rain, fog
**Dusk:** sun on the horizon behind the left shoulder rakes the panel block orange while the street sinks into lavender; windows come on.
**Rain:** no key light; albedo darkens, roughness drops, puddles carry a half-resolution planar reflection; colours deepen.
**Fog:** midsummer sunrise falls almost straight down the street — back-lit milk (0.026/m) with marched shafts between trunks.
**Autumn:** crowns turn ochre and rust, litter carpets the kerbs, longer amber shafts.
**Winter:** bare limbs as black calligraphy on a white-grey sky, coal haze, wet asphalt, snow on kerbs.

## 6. Palette
Day: sky `#2F5FB8`, leaf `#4E8B3A`, yellow brick `#C9A857`, asphalt `#A9A49A`, shade `#3A4254`, turquoise `#2FB6AC`.
Night: moonlit `#5B74A6`, deep night `#0B1220`, sodium `#F2993D`, tungsten window `#FFC27A`, flashlight `#F4E9D2`, turquoise `#1E7F8C`.

## 7. City kit
Façades are bay modules with real depth: recessed windows, 1.3 m loggias glazed differently per flat, stairwells, plinths, cornices, AC boxes with stains, yellow gas pipe. Panel blocks carry genuinely pierced concrete screens (instanced extrusions) between ochre relief parapets. Streets: patched pale asphalt, worn paint, individually laid kerb stones, ariq with silty water, pavers, lime-washed trunks, bare loess, dry weeds. Plane trees: procedural limbs, 52 k alpha-tested leaf sprays with bent normals and transmission. Vehicles are lofted, dusty, mostly white. Decay is neglect, not ruin: dust, litter, weeds, roadblocks, tarpaulins, dead lamps.

## 8. Figures
The infected are still dressed as Tashkent: tracksuit, ikat dress and headscarf, chapan and doppi. Ash-olive skin, old blood at mouth and chest, slumped posture. By day they read by silhouette and garment colour against pale ground; by night as dark shapes on moonlit asphalt, bleaching white with pale eye-shine in the beam. The player's hands: dusty skin, neutral sleeve, taped torch — never brighter than what they point at.

## 9. Post stack
1. HDR scene, MSAA 4×, alpha-to-coverage foliage after a leaf depth pre-pass.
2. GTAO, half resolution, radius 0.7 m, 8 + 8 samples.
3. Volumetric shadow march, 20 steps, half resolution, blurred (day, dusk, fog).
4. Height-fog composite and exposure — day 0.60, night 3.0, dusk 1.05, rain 0.66, fog 0.72; flashlight beam, 12 steps.
5. Bloom strength/threshold — 0.14/0.92, 0.45/0.85, 0.30/0.90, 0.16/0.90, 0.25/0.90.
6. Grade: shadow-opening gamma 0.90, filmic curve, cool/warm split tone, saturation 1.18 (night 0.82), vignette 0.30 (0.50), grain 0.022 (0.04).
7. FXAA.

## 10. From this street to the whole city
Generalises: bay modules driven by footprint and storey count; six instanced tree archetypes; canopy map baked per tile; overlays keyed to road class; one key-light shadow map refreshed on alternate frames. Measured at 1600×900 on the RTX 3060 while shared with other renders (fps, draw calls, triangles): day 60, 230, 1.2M; night 60, 300, 1.8M; dusk 60, 220, 1.1M; rain 59, 375, 2.0M; fog 60, 216, 1.1M. With vsync off: 63–73 fps. Faked: bounce light, sky occlusion, interiors (atlas), distant tiles (boxes in haze), reflections (planar, only when wet), far crowns (impostors).

## 11. Risks
Foliage overdraw when crowns fill the view; generated façades turning repetitive; procedural car and figures need authored replacements; treeless plazas lose the shade identity; moonless or overcast nights need another readability key; one shadow map will not cover a boulevard.
