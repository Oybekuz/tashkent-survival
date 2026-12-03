# The kit — how to write building and object parts

> **Buildings are now made on the construction grid (`grid.js`), like Project Zomboid:** every building in the city, and anything the
> player builds, is assembled from the same snap pieces — walls with or without openings on 1.5 m cell edges, floors on cells,
> stairs, roofs, attachments — in a style. Read the section "Construction grid" first. The older section-based `defFamily` parts
> below are being retired for buildings; `def()` parts stay for trees, street furniture and one-off set pieces (domes, minarets,
> the TV tower).

## Construction grid (`grid.js`, `grid_base.js`)
| Concept | Where | What you write |
|---|---|---|
| **Piece** | `defPiece(name, meta, build)` | a wall-type piece is drawn in the *edge frame*: x 0..1.5 along the edge, y 0..`c.h`, the wall centred on z = 0, **outside at z = +0.125**. Use `wallSlab(g, lod, c, holes)` for the wall itself (it handles exterior/interior materials, plinth, reveals, both faces) and `glaze(...)` for windows, so the piece works in every style. Attachments (`type: 'att'`) hang in front of the outside face (balconies, canopies, fascias, AC units, lattice screens). `meta.open` = `'door' / 'window' / 'opening'`, `meta.door = [u0, u1]`, `meta.blocks: false` for railings and low walls. Name your pieces with your family prefix (`apt9_loggia`). |
| **Style** | `defStyle(name, {...})` | materials and tints: `ext`, `extTint`, `int`, `plinth`, `plinthTint`, `plinthH`, `trim`, `frames` (window frame colours), `reveal`, `window: { w, h, sill }`, `floor`, `glassLit`, `grilles`. Base styles are in `grid_base.js`; add your own with your prefix. |
| **Blueprint** | `newBlueprint(nx, nz, style, levels, h)` | per level: `floor` mask (Uint8Array nx*nz), `walls: [[i, j, axis, face, piece, style?, opt?]]`, `att: [[i, j, axis, face, piece, opt?]]`, `stairs: [[i, j, dir, cells?]]` (cells default: 3 for a 3.0 m storey, 5 for 4.5 m — use `stairCells(h)`), `h` (3.0, or 4.5 for shop / hall floors); plus `roof`, `roofMask`, `base` (ground-floor height), `props`, `draw(g, lod)` for free geometry (domes, minarets, canopies on posts), `trees: [[x, z, kind]]`. Helpers: `perimeter(level, nx, nz, mask, pick)` puts walls on every outside edge and asks `pick(i, j, axis, face, side)` which piece; `partition(...)`, `addStairs(...)` in `grid_base.js`; `rects(...)`. |
| **Generator** | `defGenerator(name, { use, gen })` | `gen(spec)` turns a footprint into a blueprint. `spec = { nx, nz, mask, levels, kind, struct, seed, shop, name }`: the map footprint rasterised into 1.5 m cells, **+z (row nz-1) is the street side**. `use = { struct: [...], kinds: [...], levels: [min, max], area: [m², m²], depth: [m, m], weight }` decides which buildings it may serve (`use.any: [{...}, ...]` = several ranges, any one of them; each is merged over the rest of `use`); return `null` to decline. Every footprint shape must work (rect, L, U, H, courtyard, odd outlines) — use the mask, never assume a rectangle. |
| **Room types** | `bp.roomType(k, room, type)` | optional: a generator retypes furnished rooms (k counts the basement; return a programme name). Used by `fam_glassfront.js` for halls, shop trades and store rooms. |
| **Edges** | | `[i, j, 0]` runs along +x from vertex (i, j); `[i, j, 1]` runs along +z. `face` = side where the outside is: +1 positive side, −1 negative side, 0 interior partition. |

Rules for grid work
- Storey = 3.0 m (ground floors of shops and halls 4.5 m; industrial halls 4.5–9 m). Cell = 1.5 m. Wall thickness 0.25 m.
- A piece must look right **next to any other piece** (neighbouring walls join flush; textures run on in world metres) and **in any style**.
- The player will be able to place every piece with `player: true` (the default), so pieces must make sense one by one: a wall with
  one window, a door wall, a shop-front wall, a balcony door + balcony attachment, a loggia, a lattice screen, a railing, a gable.
- **Custom elements for landmarks.** The TV tower, domes, minarets, portals, stadium bowls and similar one-off structures may be built
  from custom pieces and parts the player cannot build with: register them with `player: false` (`defPiece(name, { player: false, ... })`
  or a `def()` part with `meta.player = false`), name them with your prefix, and place them from your generator (`bp.draw`, `props`) or
  as a set piece. Everything ordinary (walls, windows, doors, floors, stairs, roofs, balconies, fences) stays a player piece.
- Interiors exist: generators put partition walls with doors (`face` 0), floors on every level and stairs between levels, so every
  building can be entered and climbed. `partition` and `addStairs` give a usable default.
- Budgets: lod 0 (within ~130 m, interiors included) about **60–150 triangles per wall piece**, a 4-storey 60 m block under 45,000
  triangles, a house under 6,000; lod 1 (130–600 m): interiors are skipped automatically, pieces draw flat walls and glass only —
  keep each piece under 20 % of its lod 0; lod 2 is drawn by the assembler alone (shell + roof).
- View blueprints: `kit.html?gen=<generator>&nx=40&nz=8&levels=4&struct=BLOCK&kind=APT&seeds=1,2&shape=rect|L|U|T|H|O&shop=1&cam=...`
  (`gen=auto` picks like the city does; `&lod=1`, `&time=22`). One piece in all your styles: write a tiny generator that lines them up.



The city is assembled from pre-built **parts** (this folder). A part is a small program that draws geometry with the
builder in `geo.js`; the same code runs in the game's tile workers, in the part viewer and in the glTF exporter, so it
must stay pure JavaScript: **no three.js, no DOM, no network, no `Math.random()`** (use `RNG(seed)` from `geo.js`).

## Files
| File | What it is |
|---|---|
| `geo.js` | `G` geometry builder (`box`, `quad`, `tri`, `cyl`, `bar`, `lathe`, `prism`, `add`, transform stack `push/pop/at`), matrices `M`, `RNG`, `hex` (sRGB hex → linear colour) |
| `materials.js` | every material name a part may use, with its texture and tile size. Do not edit it: if you need a new material call `defMaterial('name', {...})` (exported from `materials.js`) at the top of your own file, with a name prefixed by your family |
| `bld.js` | shared facade pieces in "facade space": `wall` (with recessed openings), `windowUnit`, `grille`, `acUnit`, `balcony`, `entrance`, colour palettes |
| `index.js` | `def(name, meta, build)` registers a part; `defFamily(name, descriptor)` registers how parts make a building |
| `expand.js` | turns a building record + family descriptor into placed parts |
| `all.js` | imports every family file — **add your file here** |
| `fam_apt4.js` | the reference family (4–5 storey brick/plaster block): read it first |
| `fam_street.js` | street furniture (instanced parts) |
| `../w/kitcanvas.js` | painted textures (curtains, lit windows, tiles, leaf cards) and the sign atlas: `SIGNS` words, `signIndex('MAKTAB')`, `signUV(i)` → `[u0, v0, u1, v1]` for a quad on material `sign` (cells are 4 : 1) |

## Conventions
- Metres, +y up. **Building parts**: origin at the centre of the footprint on the ground; **+x along the facade, +z is the
  front** (the street side). `meta.size = [x, y, z]` is the nominal box; placement scales a part in x and z by up to ±40 %
  to fit the mapped footprint, so avoid details that look wrong when stretched (keep round things small).
- Facade space (`bld.js`): wall in the plane z = 0 facing +z, u along +x. Put it in place with `g.push(M.translate(...))`,
  `M.rotY(Math.PI)` for the back, `±Math.PI/2` for the sides (see `front` / `back` helpers in `fam_apt4.js`).
- UVs are in metres (the builder divides by the material's tile). `opts.fit` maps 0..1 over a face (glass, signs, AC fronts).
- Colours are linear multipliers on the material: `hex(0xdbc7a6)` converts an sRGB hex. White `[1,1,1]` = untinted.
  A family's `tints` + `tintMats` re-colour whole buildings at placement, so do not bake the wall colour into the part.
- **Depth is real**: windows sit in reveals (`wall(..., openings)`), balconies project, parapets and plinths have thickness.
  Never paint a window on a flat wall at detail level 0.
- **Detail levels** (`build(g, lod)`): `lod 0` is seen from 1–150 m: full detail, target **800–2,500 triangles per storey
  module or small building, at most ~8,000 for a large one-piece building**. `lod 1` is seen beyond 150 m: same outline,
  flat walls (`wall(..., { flat: true })`), glass as flat quads, no frames/grilles/pipes, **under 15 % of lod 0**.
- Variation comes from seeds inside the part (`RNG(seed)`) and from registering several variants (`_a`, `_b`, `_c`).
- Shared files (`geo.js`, `bld.js`, `materials.js`, `index.js`, `expand.js`, `all.js`, `kitcanvas.js`) are read-only for family authors: several people work in this folder at once. Put extra helpers in your own file.
- Record doors for later gameplay: `meta.doors = [[x, z, facingYawRadians, width], ...]` in part coordinates, and model each door as its own recessed leaf.
- Text on signs: the generic words in `SIGNS`, or a chain's agreed name (docs/DESIGN.md, "Chains") in our own
  lettering. **No copied logo files.** Do not mention any AI system, model or assistant in code or comments.

## Family descriptors (`defFamily`)
`use` says which mapped buildings the family may stand in for; the placement stage reads it from `kit/kit.json`.
`use.struct`: `HOUSE | BLOCK | PUBLIC | INDUSTRIAL | SMALL | CANOPY | CONSTRUCTION`; `use.kinds`: any of `HOUSE APT GROCERY
FOOD MED POLICE HARDWARE INDUSTRIAL SCHOOL OFFICE RETAIL FUEL RELIGIOUS HOTEL FIRE CULTURE SHED TRANSPORT CANOPY
CONSTRUCTION MALL GUNSHOP` (omit for all); `use.levels: [min, max]`; `use.weight` relative frequency.

```js
// stacked, repeated sections (apartment blocks): one stairwell section per module, ground / mid / top levels, end caps
defFamily('apt4brick', { type: 'block', use: { struct: ['BLOCK'], levels: [2, 5], weight: 3 },
  section: 14.5, depth: 12, storey: 3.0, groundH: 3.9,           // module length, depth, storey height, height of the ground module
  ground: [...], shop: [...], mid: [...], top: [...],              // part names; one is picked per section and level
  end: { ground, mid, top },                                       // gable walls, drawn in facade space centred on u = 0
  tints: [[r,g,b], ...], tintMats: ['plaster'] });                 // per-building wall colours and the materials they apply to
// A block family fits footprints whose depth is 0.72–1.4x `depth` and that are at least 0.8 sections long; the number of sections
// is round(length / section) and each is stretched to fit. Register the same parts under several depths if a building type
// comes in very different depths. Optional: `single: [...]` (+ `end.single`) = one-storey version (otherwise 2 levels minimum),
// `maxLevels` = cap on the storeys drawn.

// whole buildings chosen by footprint size (schools, shops, clinics, mosques, sheds ...)
defFamily('school', { type: 'prefab', use: { struct: ['PUBLIC'], kinds: ['SCHOOL'] },
  variants: [{ part: 'school_bar3', size: [70, 14], levels: 3, fill: [0.75, 1] }, ...],   // size = [length x, depth z] of the part's bounding box; fits footprints within 0.7–1.45x.
                                                                           // levels = storeys it represents (matched ±1); fill = share of that box the plan covers (bar ≈ 1, L/U/H plans 0.4–0.75)
  tints: [...], tintMats: [...] });
```

## Workflow
```
node tools/cshot.mjs out.jpg "kit.html?part=NAME[,NAME2]&cam=DIST,YAW,PITCH,TARGET_Y&hud=1" 800     # one or several parts (add &lod=1)
node tools/cshot.mjs out.jpg "kit.html?build=FAMILY&L=58&D=12&levels=4&seed=3&shop=1&cam=60,30,10,6" 800   # an assembled block family
node tools/cshot.mjs out.jpg "kit.html?fam=FAMILYPREFIX" 800                                         # every part of one file prefix
node tools/kit_build.mjs                                                                              # must finish without errors; prints triangle counts
```
The static server is on port 8123 (`node server.js 8123` from the project root if it is not running). `&time=22` shows
night, `&weather=rain`. The screenshot tool prints `window.__stats` (triangles) and every console error. Open each image
and judge it like an art director; iterate until the part reads as Tashkent, not as a generic box.
Reference notes with real dimensions, colours and photos: `design/research/typologies/NOTES.md` (+ images beside it),
`design/research/mahalla/NOTES.md`, `design/ref/`.
