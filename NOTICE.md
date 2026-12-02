# Third-party data and software

The game's own code and content are covered by [LICENSE](LICENSE). These parts are not, and keep their own terms.

## Map data: OpenStreetMap (ODbL 1.0)

The city is built from OpenStreetMap data, © OpenStreetMap contributors, available under the
[Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). See <https://www.openstreetmap.org/copyright>.

Files that contain or are derived from the map data are themselves under the ODbL:
- `tashkent-map-inputs-*.tar.gz` in the releases (the Geofabrik extract `uzbekistan-261112` of 2026-11-12);
- `tashkent-world-*.tar.gz` in the releases (`public/world/tiles`, `public/world/meta.json`, `public/world/metro`);
- `data/meta.json`, `data/overview.json`, `public/src/kit/metroentry_data.js`.

The game shows "Map data © OpenStreetMap contributors" on its start screen (`index.html`). Screenshots and videos of the game are produced works under the
ODbL and need the same attribution.

## Relief: SRTM

`tools/dem/N41E069.hgt` (in the map-inputs release) is a NASA / USGS Shuttle Radar Topography Mission 1 arc-second tile,
public domain.

## Textures, sky maps and props: Poly Haven (CC0)

Everything in `public/assets/` (the assets release) comes from [Poly Haven](https://polyhaven.com) under CC0 1.0 (public domain).
`tools/fetch_assets.mjs` lists each one.

## Software

| Component | Licence | Where |
|---|---|---|
| three.js r170 and its addons | MIT, © 2010-2024 three.js authors | `public/vendor/` (copied as published) |
| earcut | ISC, © Mapbox | `public/vendor/earcut.js` |
| gorilla/websocket | BSD-2-Clause | Go module (server) |
| golang.org/x/crypto, golang.org/x/sys | BSD-3-Clause | Go module (server) |
| modernc.org/sqlite and its dependencies | BSD-3-Clause | Go module (server) |
| puppeteer-core | Apache-2.0 | npm, tools and tests only |
| numpy, scipy, shapely, pillow, osmium, requests | BSD / MIT / HPND / BSD-2 / Apache-2.0 | Python, map pipeline only |
