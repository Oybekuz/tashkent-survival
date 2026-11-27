# Look-dev brief — one AAA-grade 3D visual concept for a Tashkent survival game

## The game
A first-person 3D zombie-survival game set in real Tashkent (the whole city inside the ring road, built from OpenStreetMap,
streamed in 256 m tiles). Slow, systemic survival: scavenge, barricade, cook, drive, hide. It has a full day/night cycle and
weather (clear, overcast, rain, fog). It runs in the browser on three.js r170 / WebGL2 with no build step.
The gameplay exists; the picture does not — today it looks like untextured boxes.
We are choosing an art direction that can honestly be called AAA-grade for a real-time 3D game.

## Your job
Deliver **one visual concept for the whole game** — one art direction that holds across the day cycle and every weather —
proven by a **real-time 3D scene**, not by a drawing and not by words alone.

Several people receive this exact brief. Everyone builds **the same street, from the same camera, under the same five
conditions**, so the results can be laid side by side. What differs is your art direction: how you light it, what the
materials and atmosphere look like, how night is made readable, what the post stack does, how stylised or how photoreal it is.
Be opinionated. Do not copy the reference photos' mood by default — decide what this game should look like.

Everything you make goes in your own folder `design/concepts/<your-slug>/`:

1. `index.html` (plus any `.js` files beside it) — one standalone three.js scene with the condition chosen by a URL parameter `?t=`.
   Start from `design/kit/starter.html` (copy it; it is verified to work).
2. Five screenshots, 1600×900, **all from the identical camera**:
   - `shot_day.jpg` — `?t=day` — clear sky, about 13:00, summer. **Primary.**
   - `shot_night.jpg` — `?t=night` — clear night, about 01:00. **Primary.**
   - `shot_dusk.jpg` — `?t=dusk` — sun on the horizon.
   - `shot_rain.jpg` — `?t=rain` — overcast daytime rain, wet surfaces.
   - `shot_fog.jpg` — `?t=fog` — early-morning fog.
   Day and night are what will be judged first and must be excellent. The other three must exist, work, and clearly belong
   to the same game. Changing condition changes sky, light, atmosphere, wetness, lamps and windows — never the geometry or the camera.
3. `CONCEPT.md` — the art direction, at most 800 words (sections below).

### The street (identical for everyone)
A residential street in Tashkent, seen in first person from the middle of the pavement edge, eye height 1.7 m, looking along the
street; horizontal field of view 75–90°. Scale is real: storeys 2.8–3 m, road 7–9 m wide.

- **Road** running away from the camera for at least 120 m: worn pale asphalt, faded dashes, painted kerbs, an open irrigation
  ditch (ariq) along one kerb, paver pavement on both sides.
- **Left side**: a 4–5 storey Soviet yellow-brick apartment block parallel to the road, with entrances, glazed-in loggias that
  differ from flat to flat, air-conditioner boxes, a roof parapet.
- **Right side**: a 9-storey concrete panel block whose facade carries an ornamental concrete sun-screen pattern (see ref `19`),
  set back behind a dirt yard.
- **Trees**: mature plane trees on both sides whose crowns nearly meet over the road, lower trunks whitewashed.
- **Skyline at the end of the street**: a ribbed turquoise dome with a minaret.
- **Street furniture**: at least two tall street lamps, a few of the provided props.
- **One parked small white sedan** near the right kerb, 10–18 m from the camera (no real badges or brand names).
- **Three infected human figures**: one at 12–15 m, two further away.
- Buildings must have real depth — recessed windows, loggias, parapets, plinths — never windows painted on a flat box.
  Trees must have real crowns (alpha-tested leaf cards or dense geometry), not blobs. The car and the figures must not read as boxes.

### Night rules (identical for everyone)
The city's power is failing: at most a third of the street lamps and a few windows still work. The moon is up.
The player carries a flashlight; whether it is on in your night shot is your decision. Night must be dark and still playable —
a player has to be able to read the road, the car and the nearest figure.

### Quality bar
- Physically based materials using the scanned sets in `/assets/tex` (albedo + normal + AO/roughness/metal), image-based lighting,
  shadowed sun and moon, and a post stack you can justify (ambient occlusion, bloom, tone mapping, fog/atmosphere, grading,
  depth of field, …). Custom shaders are welcome.
- Composition matters as much as technique: foreground, middle ground, skyline; a clear focal point; controlled values.
- It must hold **60 fps at 1600×900 on an RTX 3060** in every condition and stay plausible for a streaming open world.
- Judge your own screenshots like an art director. **Iterate at least four times on day and four times on night**: render,
  look at the image, list what is ugly or fake, fix it, render again. Do not stop at the first image that merely works.

## Tools and assets (all local, all CC0)
- Serve: a static server for the project root is already running on **port 8123**. Your page is
  `http://127.0.0.1:8123/design/concepts/<your-slug>/index.html?t=day`.
- Screenshot: from the project root run, for each condition,
  `node tools/cshot.mjs design/concepts/<your-slug>/shot_day.jpg "design/concepts/<your-slug>/index.html?t=day" 2000`
  It waits for `window.__ready === true`, prints `window.__stats` and every console error / failed request, then saves the image.
  A `CONTEXT_LOST_WEBGL … Context Restored` pair and a favicon 404 in its output are harmless; ignore them.
  Then open the image and look at it.
- three.js r170: `import * as THREE from 'three'`; add-ons under `three/addons/` — `postprocessing/` (EffectComposer, RenderPass,
  GTAOPass, SSAOPass, UnrealBloomPass, BokehPass, SMAAPass, ShaderPass, OutputPass, LUTPass, …), `shaders/`, `csm/` (cascaded shadows),
  `objects/` (Sky, Water, Lensflare, …), `loaders/` (RGBELoader, GLTFLoader, EXRLoader), `controls/`, `utils/`, `math/`, `environments/`.
  The import map is in the starter.
- Textures `/assets/tex/<id>_d.jpg`, `_n.jpg` (OpenGL normal), `_arm.jpg` (R ambient occlusion, G roughness, B metalness), 1024²:
  asphalt_02, worn_asphalt, cracked_concrete, concrete_pavers, brick_pavement_02, herringbone_pavement_03, leafy_grass, sparse_grass,
  dry_ground_01, gravel_floor, forest_leaves_02, brown_mud_leaves_01, yellow_bricks, yellow_brick, red_brick_03, concrete_panels,
  precast_concrete_wall, painted_plaster_wall, worn_plaster_wall, beige_wall_001, damaged_plaster, clay_plaster, concrete_wall_008,
  ribbed_concrete_wall, white_plaster_02, peeling_painted_wall, corrugated_iron_02, rusty_metal_02, painted_metal_shutter,
  box_profile_metal_sheet, roof_09, wood_floor_worn, weathered_planks, floor_tiles_06, marble_01, blue_floor_tiles_01, dirty_carpet,
  bark_platanus, bark_willow, denim_fabric.
- Sky maps `/assets/hdri/<id>.hdr` (1k equirect): kloofendal_48d_partly_cloudy_puresky (clear noon), overcast_soil_puresky,
  evening_road_01_puresky, qwantani_dusk_2_puresky, autumn_field_puresky, kloppenheim_02_puresky, satara_night.
  A procedural sky of your own is just as welcome.
- Props `/assets/models/<id>/<id>.gltf`: street_lamp_01, street_lamp_02 (wall lantern), metal_trash_can, trashbag, covered_car
  (a car under a tarpaulin), concrete_road_barrier_02, painted_wooden_bench, shrub_03, cardboard_box_01, modular_chainlink_fence.
- Everything else — buildings, trees, car, figures, leaf and decal textures — you generate in code (geometry + canvas or shader textures).
- Reference: `design/ref/NOTES.md` and the panoramas beside it (real street views of Tashkent, summer midday).
  Read the notes and look at several of the images before you design.

## Hard rules
- **Write only inside `design/concepts/<your-slug>/`.** Do not create, edit, move or delete anything else in the repository —
  not `src/`, not `index.html`, not `tools/`, not `assets/`, not other concepts. The rest of the tree is read-only on purpose;
  do not change permissions.
- No network at runtime and no downloads: use the local assets only.
- Do not mention any AI system, model or assistant anywhere in the files you write.
- Original work only: no names, logos, characters or art from existing games or films; no real brand marks.
- Other people are rendering on the same GPU at the same time. If a screenshot times out, wait a little and retry.

## CONCEPT.md sections
1. **Name** — Uzbek name, English gloss, one-sentence pitch.
2. **The idea** — what this game looks like and why; references in film / photography terms.
3. **Day** — sun, sky, shadow, haze, exposure; what the eye lands on.
4. **Night** — which light sources exist, how dark, how the player reads the world, flashlight behaviour.
5. **Dusk / dawn, rain, fog** — one short paragraph each; and one line each on how autumn and winter would look.
6. **Palette** — six hex colours with roles, for day and for night.
7. **City kit** — materials, facade and street details, vegetation, vehicles, what decay looks like.
8. **Figures** — how the infected and the player's hands look and read by day and by night.
9. **Post stack** — passes in order, with the numbers you used per condition.
10. **From this street to the whole city** — what generalises to 389 km² of streamed tiles, the frame cost you measured in
    each condition (fps, draw calls, triangles), and what must be faked.
11. **Risks** — what could make this direction fail.

## When you finish
Reply with: the concept name, a three-sentence description, measured fps / draw calls / triangles for day and night,
what you would improve with more time, and the paths of the files you wrote. Nothing else.
