# Design rules

These are the owner's decisions. A pull request that breaks one of them is not merged, however good it is otherwise. When a
rule seems wrong for your change, open an issue and ask first.

## 1. Setting: modern Tashkent

- Tashkent today, a few weeks into an outbreak. A modern city: cars, furniture, food, clothes and shops are much like
  anywhere else. Uzbek specifics only where they are everyday life today: plov, the very common white mid-size sedan,
  marshrutka minibuses, tea houses, mahalla gates, gas pipes along the walls.
- **No** ancient or "oriental" look, no stereotypes, **no madrasas**, no costumes or folklore props.
- **Modest everyday clothing** for every person in the game, infected or not: no revealing clothes, no mini skirts (skirts
  and dresses at knee length or longer), no swimwear or beachwear; women also wear no shorts, sleeveless or crop tops, low
  necklines or very tight outfits. Men wear shorts only with a sports kit.
- **No real brand names, logos or mascots.** Real chains may be researched for the kind of place they are (layout, materials,
  colour scheme, sign shape); in the game they appear under invented names. Signs use the generic words in `SIGNS`
  (`src/kit/`).
- Real public places (streets, squares, metro stations, the TV tower, stadiums) keep their real names; they come from the map.

## 2. Look: concepts c01 and c02

The art direction is fixed by two concepts: **c01 "Chinor soyasi"** and **c02 "Saraton"** (`design/concepts/c01`, `c02`,
open their `index.html` or the `shot_*.jpg` renders). c02's light and post-processing stack is the base of `src/w/env.js` and
`src/w/post.js`.

- Warmth comes from textures: ochre brick, loess plaster, bleached lime, sun-bleached concrete.
- Tints stay near white and low in saturation. Turquoise and strong colours only as accents (doors, tiles, shop fascias).
- Hard warm sun against cool shade; many trees (plane trees, poplars, mulberries); dust, not grime.
- Compare every visual change with the concept shots at the same time of day, and attach your screenshots to the PR.
- **Everything 3D is real 3D**: looks are proven with three.js renders of the real scene, never with 2D mock-ups or painted
  textures standing in for depth. Windows sit in reveals, balconies project, parapets have thickness.

## 3. The world

- **1:1 with the map.** The city is generated from one frozen OpenStreetMap extract (2026-11-12). Wrong map data is fixed
  with a map patch ([map/README.md](../map/README.md)), systematic problems in the pipeline (`tools/world/`,
  [WORLD.md](WORLD.md)); never by hand-editing generated world files.
- **Generated once, then persistent.** Generation only makes a building's first state. After that the world is objects with
  stable ids; a player's change (a broken wall, a hung door, taken loot) changes only that object. Furniture and loot never
  regenerate. Saves are differences against the seed, keyed by id, never by list position. Generators must be deterministic
  (`RNG(seed)`, never `Math.random`, no dependence on load order or time).
- **Changing the world changes ids.** Anything that renumbers buildings, furniture or containers of an existing tile breaks
  saved worlds. Say so in the PR; such changes are merged only on purpose, together with a world reset.
- **Every building can be entered**: floors, partitions with doors, stairs that land on floors, furniture where the use is
  clear (counters, shelves, beds, desks).

## 4. Construction grid

Every building, in the city and built by players, is assembled from grid pieces in the style of building sandbox games:

- 1.5 m cells, 3.0 m storeys, 4.5 m for shop and hall floors.
- Players can build with every ordinary piece. One-off landmark parts (the TV tower, domes, metro vaults) may be custom pieces
  marked `player: false`.
- Stairs follow `stairCells(h)` and the switchback cores of `addStairs`; a flight never ends at a wall or a slab.
- Nothing floats: every built piece needs support beneath it, and unsupported pieces fall (`server/game/support.go`).
- Everything exports to glTF 2.0 (`node tools/kit_build.mjs` must not add errors): the game may move to another engine.
- Triangle budgets and the kit API: `src/kit/README.md`.

## 5. Gameplay

- **Multiplayer only.** One code path: the browser client plus the Go server. No single-player branches; a single player is
  the same game on a local server.
- **The server decides.** The server owns the world and every character: inventory, health, loot, zombies, doors, building,
  cars. The client moves its own player smoothly and proposes actions; the server checks each one (speed, walls, reach, line
  of sight, floor, damage caps, rate limits) and answers. Never trust a value from the client.
- **Survival is slow and readable.** Danger comes from noise, carelessness and numbers, not from surprise damage. Every
  system the player must manage shows its state in the HUD or in words (`G` menu, messages).
- **Zombies** are placed when an area is first generated (more in dense districts and metro stations, very few in tunnels).
  Respawn and migration are server settings. A cleared, closed-off place stays safe: players can live in it.
- Balance values live in one place per system (item tables, server config); do not scatter constants.

## 6. Interface and sound

- The HUD is plain DOM over the canvas (`index.html`, `style.css`, `src/ui.js`). Text is short, in plain English, no jokes
  in system messages.
- All sound is synthesised at runtime (`src/audio.js`); do not add recorded audio without asking.

## 7. Performance

- 60 fps target on a mid-range desktop GPU (RTX 3060 class) at the default view distance, with 100+ zombies.
- Respect the kit budgets (`src/kit/README.md`). Measure before and after with the screenshot tool (`window.__stats`) and put
  the numbers in the PR.
- The server must keep its tick under budget with many players; avoid work proportional to the whole map.

## 8. Writing

- Code comments explain why, briefly. Docs and notes in plain English.
- No tool or assistant attribution anywhere: no "generated with …", no co-author tags, no mentions of AI systems in code,
  comments, docs or commit messages.
