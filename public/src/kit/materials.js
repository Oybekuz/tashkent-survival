// Kit material table. One entry per material name used by kit parts (geo.js looks up `tile` to scale UVs).
//   tex    scanned set in /assets/tex/<tex>_d.jpg (albedo), _n.jpg (normal, OpenGL), _arm.jpg (R occlusion, G roughness, B metalness)
//   tile   metres covered by one texture repeat [u, v]
//   color  linear RGB multiplier on the albedo; parts tint further with vertex colours
//   rough / metal   used when there is no scanned set (flat-colour materials)
//   canvas name of a procedural texture painted at start-up (public/src/w/kitmats.js) and exported to kit/tex/<name>.png
//   flags  double (two-sided), alpha (alpha-tested cut-out), noCast (no shadow), emissive ('windows' | 'lamps': lit at night while the power lasts)
const T = (tex, tile, color = [1, 1, 1], extra = {}) => ({ tex, tile: Array.isArray(tile) ? tile : [tile, tile], color, ...extra });
const F = (color, rough, metal = 0, extra = {}) => ({ tile: [1, 1], color, rough, metal, ...extra });

export const MATERIALS = {
  // ---- masonry and plaster
  brick_yellow: T('yellow_bricks', 1.0, [1.10, 1.02, 0.86]),
  brick_yellow_b: T('yellow_brick', 2.2, [1.15, 1.02, 0.78]),
  brick_red: T('red_brick_03', 1.8),
  plaster: T('painted_plaster_wall', 3.0),
  plaster_worn: T('worn_plaster_wall', 3.2, [0.95, 0.9, 0.82]),
  plaster_white: T('white_plaster_02', 3.1, [1.18, 1.12, 0.98]),
  plaster_beige: T('beige_wall_001', 2.8),
  plaster_damaged: T('damaged_plaster', 2.6),
  plaster_peel: T('peeling_painted_wall', 2.0),
  clay: T('clay_plaster', 2.4, [1.05, 0.98, 0.86]),                       // mud-straw (pakhsa / somon) render
  // ---- concrete
  concrete: T('concrete_wall_008', 2.6, [1.0, 0.98, 0.94]),
  concrete_panel: T('concrete_panels', 5.5, [1.12, 1.04, 0.90]),
  concrete_precast: T('precast_concrete_wall', 3.0),
  concrete_ribbed: T('ribbed_concrete_wall', 2.0),
  concrete_cracked: T('cracked_concrete', 1.6, [0.9, 0.87, 0.82]),
  // ---- metal
  metal_shutter: T('painted_metal_shutter', 1.6),
  metal_corrugated: T('corrugated_iron_02', 1.4),
  metal_sheet: T('box_profile_metal_sheet', 1.2),                         // profiled sheet: fences, roofs, gates (tint with vertex colour)
  metal_rust: T('rusty_metal_02', 1.5),
  roof_metal: T('roof_09', 2.0),
  metal_paint: F([1, 1, 1], 0.5, 0.35),                                   // painted steel: gates, railings, poles (tint with vertex colour)
  metal_dark: F([0.02, 0.022, 0.026], 0.55, 0.7),
  steel: F([0.25, 0.27, 0.28], 0.45, 0.9),
  gold: F([0.8, 0.52, 0.1], 0.4, 0.55),       // partly diffuse so brass still reads as gold in shade
  pipe_yellow: F([0.68, 0.38, 0.012], 0.5, 0.1),
  // ---- wood and interior floors
  planks: T('weathered_planks', 1.6),
  wood: T('wood_floor_worn', 1.5),
  tiles_floor: T('floor_tiles_06', 1.2),
  marble: T('marble_01', 2.0),
  tiles_blue: T('blue_floor_tiles_01', 1.0),
  carpet: T('dirty_carpet', 2.0),
  // ---- paint, plastic, cloth
  frame: F([1, 1, 1], 0.62, 0),                                           // window frames, trim, mouldings (tint with vertex colour)
  rubber: F([0.012, 0.012, 0.012], 0.92, 0),
  cloth: F([1, 1, 1], 0.9, 0, { double: true }),
  plastic: F([1, 1, 1], 0.4, 0),
  // ---- glass (opaque and reflective: interiors are not seen through it)
  glass: F([0.07, 0.10, 0.12], 0.06, 0.92),
  glass_warm: F([0.07, 0.10, 0.12], 0.06, 0.92, { emissive: 'fixtures', emissiveColor: 0x5a3412 }),   // shop glass of a lit café: see-through, a faint warm glow while powered
  glass_curtain: F([0.69, 0.72, 0.70], 0.16, 0.35, { canvas: 'curtain', tile: [1.4, 1.6] }),
  // smashed pane: shards around a hole, fitted to the pane. The same glass as the clear pane (see-through, reflective, w/mats.js);
  // the canvas darkens the shards to the clear glass's colour and leaves the cracks and broken edges bright
  glass_broken: F([0.5, 0.55, 0.56], 0.04, 0.9, { canvas: 'shards', alpha: true, double: true, noCast: true }),
  glass_lit: F([0.16, 0.18, 0.19], 0.15, 0.5, { canvas: 'curtain', tile: [1.4, 1.6], emissive: 'windows', emissiveCanvas: 'lit' }),
  lamp_lens: F([0.7, 0.7, 0.66], 0.3, 0, { emissive: 'lamps' }),
  lamp_strip: F([0.7, 0.7, 0.66], 0.3, 0, { emissive: 'lamps' }),        // a shop's sign-band light: lit only while the shop's room is (grid.js signRemap)
  lamp_strip_off: F([0.5, 0.5, 0.47], 0.35, 0),
  lamp_red: F([0.55, 0.1, 0.08], 0.3, 0, { emissive: 'lamps', emissiveColor: 0xff2414 }),         // aviation warning lamps (red at night)
  lamp_room: F([0.82, 0.8, 0.74], 0.35, 0, { noCast: true }),                       // ceiling lamp, switched off
  lamp_room_lit: F([0.9, 0.86, 0.76], 0.35, 0, { noCast: true, emissive: 'fixtures' }), // ceiling lamp that is on (glows while powered)
  glow_warm: F([0.5, 0.4, 0.3], 0.6, 0, { noCast: true, emissive: 'fixtures', emissiveColor: 0xc8803a }),   // soft lit-room glow seen through shop glass (a cheap stand-in for real light)
  glow_warm_dim: F([0.4, 0.32, 0.24], 0.6, 0, { noCast: true, emissive: 'fixtures', emissiveColor: 0x6a4018 }),
  // ---- painted details
  sign: F([1, 1, 1], 0.7, 0, { canvas: 'signs', tile: [1, 1] }),          // atlas of generic shop signs: UV 0..1 picks a cell (see kitmats.js)
  majolica: F([1, 1, 1], 0.28, 0, { canvas: 'majolica', tile: [4, 4] }),  // blue / turquoise glazed tile pattern
  dome_tile: F([0.007, 0.46, 0.4], 0.3, 0, { canvas: 'dome', tile: [0.5, 1.0] }),
  ac_unit: F([1, 1, 1], 0.55, 0.1, { canvas: 'ac', tile: [1, 1] }),       // air-conditioner front: UV 0..1 over the face
  // ---- vegetation
  bark: T('bark_platanus', [0.9, 1.3], [1.9, 1.9, 1.75]),
  bark_dark: T('bark_willow', [0.8, 1.2]),
  leaves: F([1, 1, 1], 0.7, 0, { canvas: 'leaves', tile: [1, 1], double: true, alpha: true, foliage: true }),   // leaf-card atlas: UV 0..1 picks a 2x2 cell
  // ---- ground pieces that ship inside parts (plinths, steps, yard slabs)
  pavers: T('concrete_pavers', 1.3, [1.5, 1.44, 1.32]),
  asphalt: T('asphalt_02', 4.2),
  earth: T('gravel_floor', 2.6, [0.62, 0.59, 0.53]),
};

// Families may register extra materials from their own file (same fields as above): defMaterial('name', { tex, tile, color, ... }).
export function defMaterial(name, d) {
  if (MATERIALS[name]) return;
  MATERIALS[name] = { color: [1, 1, 1], ...d, tile: Array.isArray(d.tile) ? d.tile : [d.tile || 1, d.tile || 1] };
}
