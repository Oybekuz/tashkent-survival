# Map data and map patches

The city is built from `map/data/`: the parts of one **frozen** OpenStreetMap extract (2026-11-12) that the generator uses,
plus the relief. Fixing a mistake on openstreetmap.org never reaches the game, and `map/data/` is never edited by hand.
Corrections and additions go here instead: small JSON files in `map/patches/` that are applied on top of the data every time
the city is built ([docs/WORLD.md](../docs/WORLD.md)). Anyone can send them in a pull request; nothing has to be published.

## What a patch can do

| `op` | Effect | Example |
|---|---|---|
| `remove` | the object is left out of the world, as if it were not in the map | a demolished building, a footprint drawn twice, a road that does not exist |
| `tags` | change or delete OSM tags | wrong building type (`building=school`), wrong storey count (`building:levels=9`), a name |
| `reshape` | a new outline for an existing object | a building drawn too small, a road on the wrong line |
| `add` | a new object | a building, a road or path, a park, a shop, missing from the map |

Any object of the map can be patched: buildings, roads, canals, parks, points of interest. Each one keeps its id in the game,
so a patch changes only the objects it names.

## Writing one

1. **Find the object** (not needed for `add`) on <https://www.openstreetmap.org>: click it (or right-click → *Query features*).
   The page shows **Way 123456789** (or Relation / Node). The id is `w123456789` (`r…` for a relation, `n…` for a node).
2. **Draw the geometry** (`reshape`, `add`) on <https://geojson.io> or in any GIS tool and copy the `geometry` part of the
   result: a `Polygon` for a building, park or area, a `LineString` for a road or path, a `Point` for a shop or other point of
   interest. Coordinates are `[longitude, latitude]` (longitude first, about 69.2 for Tashkent).
3. **Add entries** to a file in `map/patches/`. One file per district or topic keeps pull requests apart, for example
   `map/patches/chilonzor.json`:

```json
{
  "patches": [
    { "osm": "w123456789", "op": "remove",
      "why": "Demolished in 2024; the plot is a car park now.", "source": "own photo, 2026-10" },
    { "osm": "w987654321", "op": "tags", "set": { "building": "school", "building:levels": "3" },
      "why": "School No. 110: the map has it as an apartment block." },
    { "osm": "w555555555", "op": "reshape",
      "why": "The block is twice as long; the map shows only its first section.",
      "geometry": { "type": "Polygon", "coordinates": [[[69.2401, 41.3112], [69.2409, 41.3112], [69.2409, 41.3115], [69.2401, 41.3115], [69.2401, 41.3112]]] } },
    { "id": "x-chilonzor-kiosk-7", "op": "add", "tags": { "building": "kiosk", "shop": "convenience" },
      "why": "A kiosk at the bus stop, there since 2019, missing from the map.",
      "geometry": { "type": "Polygon", "coordinates": [[[69.2032, 41.2851], [69.20328, 41.2851], [69.20328, 41.28515], [69.2032, 41.28515], [69.2032, 41.2851]]] } }
  ]
}
```

- `op` and `why` are always required. `why` says what is wrong or missing, in a sentence a reviewer can check.
- `remove`, `tags`, `reshape` name the object with `osm`; `tags` needs `set` (`null` deletes a tag); `reshape` needs `geometry`.
- `add` needs `id`, `tags` and `geometry`. The id is `x-` and a short name of your choice (lowercase letters, digits, dashes),
  unique in all patch files; it becomes the object's id in the game for good, so do not rename it later.
- Tags are OpenStreetMap tags: <https://wiki.openstreetmap.org/wiki/Map_features>. The generator reads `building`,
  `building:levels`, `height`, `highway`, `landuse`, `leisure`, `natural`, `amenity`, `shop`, `name` and a few more (the list is
  `KEYS` in `tools/world/mapdata.py`); other tags are kept in the patch but have no effect.
- One entry per object. `source` and `by` are optional.
- Do not add photos or screenshots of map services to the repository; describe the source instead.
- Match today's Tashkent and [docs/DESIGN.md](../docs/DESIGN.md): no madrasas, no invented landmarks. Chain shops are tagged with
  their real `brand` / `name`; the game shows the name agreed for the chain (docs/DESIGN.md, "Chains").
- Chain branches in bulk: `tools/chain_patches.py` turns `locations/<chain>_coordinates.json` lists into
  `map/patches/chain_<chain>.json` (only branches the map does not have yet).

4. **Check it** (needs Python 3.11–3.13, the same as building the city):

```
tools/.venv/bin/python -I tools/world/patches.py --check     # Windows: tools\.venv\Scripts\python -I tools\world\patches.py --check
node tools/build_world.mjs                                    # build the city with your patch, then look at it in the game
node tools/world_hash.mjs --check                             # which tiles your patch changed (only those around it)
```

The check validates the files and prints what each patch touches; it fails on ids that are not in the map data (an id
created on openstreetmap.org after 2026-11-12, or an object outside the city).

## What happens after your pull request

The owner reviews it. After the merge every server builds the city again from the new data on its next start; only the
patched buildings change, everything else in saved worlds stays as it was.

## `map/data/`

Written once from the raw extract by `tools/world/mapdata.py` (`node tools/build_world.mjs --extract`; only on purpose, a newer
extract is a new world). One file per 2 km cell (`osm/<x>_<z>.jsonl`), one map object per line: `k` (a area, l line, n node),
`id` (OSM id), `t` (tags), `g` (geometry, longitude / latitude × 10⁷, delta coded). `relief.i16.gz` + `relief.json`: the SRTM
heights of the city. `districts.json`: the 12 power districts.
