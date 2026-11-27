# Retail (helper "retail", 2026-11-25): shops and places to eat on the construction grid

Research: `design/research/retail/NOTES.md` (OSM counts, panoramas, 35 photographs in `web/`). Code: `src/kit/fam_retail.js`
(rewritten; the old section version is kept in `design/wip/retail/fam_retail_sections_old.js`). Test: `node tools/tests/retail_test.mjs`
(1474 blueprints: 11 generators x sizes x rect/L/U/T/stepped x 1-3 storeys x 2 seeds). Renders: `design/progress/retail/r01..r16`.
The bazaar, supermarket, mall and fuel parts of PLAN.md belong to the helper "market" and are not here.

## What was built
- **Plan core `shopPlan(spec, trade)`**: zones by depth from the street (+z): customers in front, a **counter line** of wall pieces
  (you can see and lean over it, not walk through; one lift flap), the serving strip behind it (menu-board wall + kitchen hatch),
  kitchen / bakery / back office, store, 1-2 WC cubicles opening to the customers, staff room. Tiny kitchens merge into an open
  serving strip; a counter needs 2+ cells. Partitions on every zone boundary, one door per zone pair, then a reachability pass
  (opens a wall, a counter flap or adds a back door) so every cell is reachable from a street door. Rooms get a furniture
  programme per cell (`bp.roomHint`), queues in front of counters stay clear (`level.clear`). Upper storeys: food places get a
  dining room + WC on the first floor (stairs in the customer zone), all others offices (`partition`). Flat roof with parapet,
  AC units, kitchen exhaust; ceilings (dark open ceiling in fast food, painted elsewhere); wedding halls get chandeliers and a
  columned porch.
- **Trades and invented looks** (signs from a new atlas `RETAIL_SIGNS`; letters glow at night): fast food (CRISPY BIRD red/white,
  GRILL BOX black/yellow, MEGA BITE purple/yellow), lavash (LAVASH BOR green, DONERCHI red/black), pizza (PIZZA ROSSO, PIZZA SOL),
  bakery-café (Nafis, Shirin: cake-vitrine counter, bread racks, coffee), café / restaurant (Cafe Luma, RESTORAN: bar counter),
  wedding hall (ZARIN SAROYI, TO'YXONA, 6 m hall, stage, 10-seat round tables), grocery (MINI MARKET, DO'KON, OZIQ-OVQAT, 24 SOAT:
  counter shop up to 70 m², self-service above), pharmacy (SOG'LOM DORIXONA, DORIXONA 24: counter + medicine walls, green cross),
  phones / electronics (MOBIL OLAM, TELEFONLAR, TEXNO UY), bank (BARQAROR BANK, SAMO BANK: teller counter with glass, ATMs, vault).
- **Pieces** (prefix retail_): glass, door (glass leaf), service (steel leaf), panel, kiosk_win, ctr (looks ff / cake / pharm /
  bank / bar / groc), ctr_gap, menuwall, pass; attachments fascia, canopy, steps, cross, atm_wall. All player pieces, lod 0/1.
- **Furniture** (34 parts + colour variants, `furn_retail_*`): fryer, griddle, combi oven, pizza oven, deck oven, doner grill, prep
  table, sink, steel fridge, chest freezer, drinks cooler, soda fountain, holding cabinet, steel shelf, dough mixer, tray trolley,
  coffee station, bread rack, cake case, medicine wall, phone table, phone wall, TV rack, till rack, produce stand, ATM, safe,
  waiting bench, locker, stage, 10-seat round table, tables for 4 / 2, round café tables, booths, banquettes, high bar.
  Loot via `FURN_LOOT` to existing tables only: stove, tandoor, freezer, fridge, counter, vending, shelf_drink, shelf_food /
  shelf_med / shelf_misc / filing (by kind), register (ATM, safe), locker.

## Generators and use rules (`use.tags` = map tags that make the city prefer the generator, x30 weight)
| Generator | struct | kinds | levels | area m² | weight | tags |
|---|---|---|---|---|---|---|
| retail_fastfood | PUBLIC SMALL HOUSE | FOOD | 1-3 | 50-1500 | 3 | fast_food |
| retail_lavash | same | FOOD | 1-2 | 30-900 | 2.5 | fast_food (doner / kebab / lavash names) |
| retail_pizza | same | FOOD | 1-3 | 40-900 | 1.2 | (pizza names) |
| retail_bakery | same | FOOD GROCERY | 1-3 | 40-1200 | 1.5 | bakery pastry confectionery |
| retail_cafe | same | FOOD | 1-3 | 60-3000 | 3 | cafe restaurant bar pub canteen |
| retail_toyxona | same | FOOD | 1-3 | 600-9000 | 4 | restaurant |
| retail_grocery | same | GROCERY | 1-3 | 12-600 | 4 | convenience kiosk general ... |
| retail_kiosk | SMALL PUBLIC | GROCERY FOOD RETAIL MED | 1-2 | 3-40 | 6 | kiosk |
| retail_pharmacy | PUBLIC SMALL HOUSE | MED | 1-2 | 18-350 | 4 | pharmacy chemist |
| retail_store | same | RETAIL | 1-3 | 15-2500 | 3 | mobile_phone electronics computer appliance |
| retail_bank | PUBLIC BLOCK | OFFICE | 1-4 | 80-2500 | 0.4 | bank bureau_de_change |
Generators decline buildings whose `spec.tag` names another trade. Without tags (today) the trade comes from kind, size and weight.

**Map buildings served now** (all `world/tiles`, picked like the city): 1,817 standalone buildings before the bank weight was
halved (bank 727 -> ~360 expected), store 350, pharmacy 181, grocery 161, fast food 83, café 75, wedding hall 67, lavash 53,
bakery 50, pizza 27, kiosks 43. Plus 2,082 apartment blocks with shop ground floors (§ below).

## Ground-floor shops in apartment blocks
The apartment families leave the trade of their shop rooms to the furnisher. `FURNISH_HOOKS.shopRoom` (set here) gives each shop
room a single-room programme: pharmacy, grocery, phone shop, café, bakery or bank (map POI in `use.pois` when available, else
weighted from the OSM counts). Works for apt9 (checked: medicine walls, coolers, counters, phone walls in its shop units).
**aptpanel**: its shop units are one-row strips with two doors, so furnish.js types them 'corridor' before 'shop' and they stay
empty — request to the aptpanel owner / main: either deepen the units or set `bp.roomHint` / `bp.roomTypes` for them.

## Shared edits (all small, additive)
- `src/kit/furnish.js`: `FURNISH_HOOKS` (shopRoom), `level.clear` keep-clear cells, `FURN[name][4]` = aisle of grid items, shop
  pieces named `*_shop*` count as shop fronts; **bug fix**: wall items picked runs at random with replacement and often never
  tried the solid walls (`tryWall` now visits every run once from a random start) — this improves furnishing everywhere.
- `src/kit/grid.js`: `meta.leafLook` gives a family door piece a swinging leaf; `pickGenerator` prefers generators whose
  `use.tags` include `spec.tag` (x30).
- `src/w/kitcanvas.js`: `RETAIL_SIGNS` atlas (`retail_brands`, letters-only `retail_brands_glow`) and `retail_menu` boards.
- `src/gamedata.js` already reads `FURN_LOOT` (added by market); no new loot categories.

## Requested from main (sent)
- spec.name, spec.tag, spec.brand, spec.cuisine, spec.pois (accepted; the code reads them, test covers both ways).
- Also pass `pois` into `bp.use` (tilebuild `place()` use object) so apartment shop units can match the real POI.

## Known problems / next
- `tools/tests/interior_test.mjs` fails on "APT/BLOCK gondola in a corridor" — also with all my furnish edits reverted (not caused
  by retail). `pub_clinic` (fam_public) throws for 204 MED buildings in the map ("k is not a function", fam_public.js:520).
  kit_build errors are only pub_clinic_win / school_door (other families).
- Door leaves are not shown in the kit viewer (only in the game), so renders show open frames.
- No outdoor terraces (tables, umbrellas, planters) yet: footprint-only generators have no space outside; could go into props
  once plot/yard space is known. Drive-through windows and self-order kiosks are not modelled.
- Fast-food interior walls are plain paint; wood-slat / tile accent walls would add character.
- Triangle budget: up to ~92 % of 2500 + 28 per m² of floor (3-storey L/U plans with many base 'win' pieces).
