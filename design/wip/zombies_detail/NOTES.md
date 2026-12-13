# More realistic bodies (the infected and other players)

## What changed
- **`src/bodyparts.js`** (new): all body geometry, built at three detail levels from the same profiles (Catmull-Rom
  resampled for the close-up level).
  - Head: a warped latitude/longitude sphere, denser around the face. Eye sockets, brow ridge, nose with bridge, tip and
    nostril wings, cheekbones, nasolabial folds, lips, philtrum, a squarer jaw and chin. Ears are curled shells with a
    bowl. The eyeballs sit in the sockets and the head surface tucks behind them; the lids are painted on the ball (an
    almond opening), so the eye edge is sharp at any mesh density. Teeth rows are visible when the jaw hangs open.
  - Hair: a shell over the scalp with the same tessellation as the head. Its thin edge lies under the scalp, so no jagged
    cut shows. Short hair for men, longer hair with a low bun for women. The hairline is painted on the scalp.
  - Torso with neck (cords, larynx), pelvis (seat, flatter front), sleeves with folded hems, trouser legs with a hem and
    bunching over the shoe, shoes with a welt sole, toe spring and laces, and hands with a palm, a thumb ball, knuckles,
    and four three-jointed fingers plus a thumb, all with nails.
  - Clothing layers as real shells (close-up only): an open jacket with lapels and collar, collars, a hood, a vest, an
    untucked hem, a belt with buckle, and short, long and jacket sleeves. Each layer has a layer id; the vertex shader
    collapses the layers a body does not wear, so one instanced mesh serves every outfit.
  - A few extra pieces drawn like hats or skirts: two more kinds of headgear, a face piece, and a coat tail below the
    waist (open in front, swinging with the legs).
  - Morphs on the same vertices: a female build (bust, waist, hips, narrower shoulders, softer face) and the infected
    face (jaw hanging open, sunken eyes, hollow cheeks).
- **`src/bodies.js`**:
  - Three detail sets: `close` (default 11 m, at most `maxClose` = 16 bodies), `near` (as before), and the crowd.
  - Packed attributes (the WebGL limit is 16 including the instance matrix): per vertex `rb` = region, blood bias,
    layer, bend weight; per instance 3 × vec4 with the colours as exact 0xrrggbb values (converted from sRGB in the
    shader).
  - Outfits (`OUTFITS`, 33 in all): everyday clothes of many kinds, plus some work and uniform types. Most are colour
    and shader variations of the same meshes.
  - `makeLook` picks the outfit, the second colour and the build from the seed when they are not given. A dress, a skirt
    or a headscarf always comes with a woman's look (build, hair, no beard). About half the population are women.
  - Clothing is modest everyday wear, enforced in the picker. Skirts and dresses reach the knee or below. Women's
    necklines stay shallow. Every top has sleeves, and shorts come only with a men's sports kit.
  - Patterns drawn in the shader: stripes, prints, checks, knits, quilting, pixel patterns, plackets and buttons, zips,
    seams and stitching, pockets, reflective bands, patches and plain numbers. There are no brands, logos or insignia.
  - Skin: mottling, bruises, veins in places, sunken dark eyes, sore lid rims, dark hands; for the living, cheek
    colour and stubble or a beard on men. Wounds: one bite per infected body (neck, forearm, shoulder, cheek or thigh)
    with blood run down from it. Also torn cloth showing skin, blood soak and streaks, dust on the shoes, hems and
    knees.
  - Wrinkles as relief: a height field whose gradient is taken in the segment's own frame (no screen derivatives, so no
    seams at triangle edges). It covers elbows, knees, ankles, waist, seams and hair, and fades out by 16 m.
  - Posture of the infected, from the look and applied in `Bodies.add`, so `src/zombies.js` needs no change: an upper
    back bent forward by 0.16–0.42 rad (the shader bends the torso mesh, and the neck and shoulders follow on the CPU),
    head lifted against it, one shoulder lower and forward, arms turned in, soft knees, a slight side bend and twist.
    Lying bodies get only a quarter of the bend. Players keep an upright look (0.04 rad).
  - Shadows: a custom depth material applies the same deformation (layers not worn cast no shadow). Close-up bodies cast
    their shadow from the medium mesh: a shadow-only instance in the medium set, collapsed in the main pass.
- **`body.html`**: buttons for the close-up, medium and distant models. New parameters:
  - `view=back`, and `d=` / `ty=` for the head view's distance and height.
  - `lod=hi|mid|lo`.
  - `crowd=<n>` (the infected as `src/zombies.js` dresses them), with `bench=1` to time 120 GPU-synced frames into
    `window.__stats.ms`, and `close=` to move the close-up switch.
  - Shadow bias as the game sets it.
- Tests:
  - `tools/tests/bodies_test.mjs` checks geometry (no NaN, indices, regions, layers, attribute count), triangle budgets
    per level, and a posed crowd.
  - `tools/tests/bodies_mix_test.mjs` checks the population mix. It also checks the modest-wear rule (hem heights,
    sleeves, shorts) and that no single outfit dominates.

## Shared edit
- `src/zombies.js` `paint()` (agreed with the coordinator): `h(k)` is now one hashed byte per k. Before, it read bits
  23–29 of a seed below 2^30, so `h(27) < 0.1` was always true and about 70 % of zombies wore dresses (often on a
  man's look). This is cosmetic only: the same seed gives the same look on every client, and loot, hits and the server
  are untouched. `posture()` still reads low bits only, which is fine.

## Triangles per body (typical: trousers, short hair, no hat; worst case: every hat, skirt and pack)
| level | before | after |
|---|---|---|
| close-up (≤ 11 m, ≤ 16 bodies) | none | 33,808 (worst 46,685) |
| medium (≤ 30 m in the game, ≤ 32 bodies) | 6,288 (worst 8,664), used to 30 m | 3,632 (worst 5,724) |
| distant | 1,310 (worst 1,930) | 1,173 (worst 2,140) |

The close-up count includes the collapsed layers of other outfits. A visible body is about 25–28 k triangles.

## Frame time
Measured on this machine with `body.html?crowd=N&bench=1`: 120 frames, each synced with a 1-pixel read. The scene is
bodies only, with sun shadows (2048 map). The camera stands at the edge of the crowd: 13–14 close-up, 32 medium, the
rest distant.

| bodies | before | after |
|---|---|---|
| 150 | 1.16 ms | 2.51 ms |
| 300 | 1.61 ms | 3.38 ms |

Of the increase, about 1 ms is the close-up bodies (with no close-up level: 1.55 ms at 150). The rest is the heavier
shader. That is still a small share of a 16.7 ms frame. Lower `close` / `maxClose` in the `Bodies` options if needed.

## Renders (`design/progress/zombies_detail/`)
`before_*` were made with the old code. The `after_*` set covers:
- near, line-ups at each level, attack and dead poses;
- head close-ups, players, back, hands, shoes;
- the outfit line-ups (`after_outfits_*`, `after_uniforms_*`, from `body.html?show=<outfit>,..`);
- crowds of 60 and 150.

The population mix (`bodies_mix_test`): 54 % women, 33 outfits, the largest single outfit 11 %. About 19 % wear a
dress, skirt or tunic, all on women's looks; no dress or headscarf is on a male body.

## Known issues
- Segments are rigid: elbows, knees and hips show overlaps at strong bends, and the pelvis still reads a little
  separate from the thighs from some angles.
- The headscarf's face opening is cut along its mesh and looks slightly stepped close up.
- The skirt mesh is one shape, scaled for shorter garments (slightly A-line).
- Player looks are unchanged in gender (always the male build); `makeLook({ fem })` is ready for a character choice.
- `tools/bodyshot.mjs` needs the server on :8080 and was not run. The game was checked on the test server (:8090):
  index.html loads, the body shaders compile with the world's sky-occlusion patch, and there are no page errors from
  these files. Local puppet zombies are moved by the server snapshots, so there is no in-game close-up screenshot.
