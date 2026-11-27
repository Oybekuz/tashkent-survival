# Map patches

The city is built from one **frozen** OpenStreetMap extract (2026-11-12), so fixing a mistake on openstreetmap.org never
reaches the game. Corrections go here instead: small JSON files in `map/patches/` that the map pipeline applies on top of the
extract every time it builds the world. The extract itself never changes.

## What a patch can do

| `op` | Effect | Example |
|---|---|---|
| `remove` | the object is left out of the world, as if it were not in the map | a building that was demolished, a footprint drawn twice, a road that does not exist |
| `tags` | change or delete OSM tags before the pipeline reads them | wrong building type (`building=school`), wrong storey count (`building:levels=9`), a name |

Any OSM object can be patched: buildings, roads, canals, parks, points of interest.

## Writing one

1. Find the object on <https://www.openstreetmap.org>: click it (or right-click → *Query features*). The page shows
   **Way 123456789** (or Relation / Node). The id is `w123456789` (`r…` for a relation, `n…` for a node).
2. Add an entry to a file in `map/patches/`. One file per district or topic keeps pull requests apart, for example
   `map/patches/chilonzor.json`:

```json
{
  "patches": [
    { "osm": "w123456789", "op": "remove",
      "why": "Demolished in 2024; the plot is a car park now.",
      "source": "own photo, 2026-10" },
    { "osm": "w987654321", "op": "tags", "set": { "building": "school", "building:levels": "3" },
      "why": "School No. 110: the map has it as an apartment block." }
  ]
}
```

- `osm`, `op`, `why` are required; `set` is required for `tags` (`null` deletes a tag); `source` and `by` are optional.
- One entry per object. `why` must say what is wrong in a sentence a reviewer can check.
- Do not add photos or screenshots of map services to the repository; describe the source instead.
- Match today's Tashkent and [docs/DESIGN.md](../docs/DESIGN.md): no madrasas, no invented landmarks.

3. Check it:

```
node tools/setup.mjs --inputs                               # once: the map inputs (needs Python 3.12 for the next steps)
tools/.venv/bin/python -I tools/world/patches.py --check    # validates the files and shows what each id matches
tools/build_world.sh --from water                           # optional: rebuild the world with your patch and look at it
```

The check prints each id with its current type and name, and fails on unknown ids (an id that changed on openstreetmap.org
after 2026-11-12 is not in the frozen extract).

## What happens after your pull request

You do not publish anything. When the owner merges map patches, they rebuild the world, publish it as a new release and
update the game server (patched tiles get fresh building ids, so their saved state is reset). Patches are batched into
occasional world releases.
