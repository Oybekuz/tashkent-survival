# Underpass networks and the Olmazor sunken plaza (2026-11-30)

## The bug
At Olmazor the owner went down a bus-station-side entrance and hit an invisible barrier with a drainage channel on the floor
where the corridor ended. Cause: `src/kit/fam_metroentry.js` routed every entrance's corridor separately to its vestibule
opening; at Olmazor three corridors (entrances 1777846030, 9368644898, 1777846008) converged on one opening, so the walls
and stair-foot drain of 1777846008 stood inside the corridor coming from the bus station (walls drawn for their own side
only, so invisible from there). The same converging-corridor problem existed at 15 stations (50 routes with a wall across
them, measured by the new check in `tools/tests/metroentry_test.mjs`).

## What was built
- **Networks** (`fam_metroentry.js`, section "networks"): entrances that share a vestibule opening now share one underpass
  network: one corridor per edge, junction plates where edges meet, each entrance's stair joining it with a short spur.
  - Mapped networks come from `design/research/metroentry/networks.json` (OSM layer=-1 footways and steps), turned into
    `NETWORKS` in `src/kit/metroentry_data.js` by `make_data.py`. Olmazor is the first: 5 entrances (1777846030,
    9368644898, 1777846003, 1777846008, 1777846021), the corridors of the real underpass, and the plaza.
  - Every other opening shared by several entrances gets an automatic network (longest route as trunk, the others join it
    with T junctions). Where no valid layout is found the entrances keep their separate corridors (`ME.NET_BAD`).
- **The sunken plaza** (`plazaGeom`): open-air round court, rim ~34 m (OSM ring w1015685410), wall up to the terrain with a
  rounded coping, radial red / beige / grey stone mosaic, stepped octagonal dais in the middle, three underpass gates. Floors,
  walls and steps are in the physics like the other entrance parts (client and server).

## Tests
`node tools/tests/metroentry_test.mjs` now walks each route on all entrance surfaces of the tile and its neighbours (as the
game has them) and checks that no wall crosses a walking route. Routes crossed by a wall: 50 before, 27 after; the 27 (11
stations, including Olmazor's northern pair 1777845996 / 1777846001) are doorways whose automatic network was rejected
(`ME.NET_BAD`); they are reported, may not grow, and must not include a mapped-network route. One known 0.5 m step
between two such corridors: Chilonzor 854338142 (reported).

Update 2026-11-30: all 10 rejected openings now get a network and the test is strict (0 routes with a wall across them,
no steps, no exemptions); see `design/wip/entrance_routes/NOTES.md`.

## Known problems / next
- Make the automatic layout succeed for the 10 rejected openings (overlapping junction plates, too-short edges, sharp
  junctions): abdulla_qodiriy, amir_temur_xiyoboni, chilonzor m10BE, novza, olmazor m11BE, ozbekiston, toshkent, ...
- More mapped networks from OSM layer=-1 footways at other stations.
- Plaza look vs the panorama: real wall is a lighter cream render; the real mosaic is finer and greyer.

Research (local only): `design/research/metro/field/olmazor_portal/`.
