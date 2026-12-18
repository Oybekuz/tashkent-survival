// Player settings: graphics preset and the switches it sets, view distance, field of view, mouse, sound and the on-screen
// counters. Kept per browser (localStorage); Settings menu in index.html / ui.js. applySettings() puts a change in place at
// once where the engine allows it; a few switches build shaders when the page loads (the shadow filter, sky occlusion) and say so.
import { INST_LOD } from './w/inst.js';
export const OPT_KEY = 'toshkent_opts_v1';

// Shadow quality: sun shadow map size, its half-width in metres, the contact-hardening filter (null = three's PCF soft)
export const SHADOW_Q = {
  low: { shadowRes: 1024, shadowRange: 70, pcss: null },
  medium: { shadowRes: 2048, shadowRange: 95, pcss: { block: 8, filter: 6 } },
  high: { shadowRes: 4096, shadowRange: 110, pcss: { block: 12, filter: 10 } },
  ultra: { shadowRes: 4096, shadowRange: 150, pcss: { block: 16, filter: 14 } },
};

// Presets. 'high' is the game as it was before the menu had presets (and stays the default on a real graphics card); 'verylow'
// for weak laptops and software rendering: no shadows, two thirds of the pixels, near detail only.
//   rings: tiles drawn around the player (1: 3 x 3 = ~380 m .. 5: 11 x 11 = ~1.4 km), capped by the server's view distance
//   shadows / shadowQ: sun shadows and their quality;  scale: render scale (share of the screen's pixels in each direction)
//   msaa: anti-aliasing samples of the world image;  ao: ambient occlusion samples (0 off);  bloom, shafts, fog: post effects
//   skyOcc: sky light dimmed under roofs;  detail: distance scale for building and street-object detail levels
//   trees: distance scale for tree detail and how far low plants are drawn;  interiors: metres within which upper floors,
//   partitions and stairs of buildings are drawn;  lights: real lights for the nearest lamps
export const PRESETS = {
  verylow: { rings: 1, shadows: false, shadowQ: 'low', scale: 0.67, msaa: 0, ao: 0, bloom: false, shafts: false, fog: true, skyOcc: false, detail: 0.5, trees: 0.4, interiors: 20, lights: 1 },
  low: { rings: 1, shadows: true, shadowQ: 'low', scale: 0.75, msaa: 0, ao: 0, bloom: false, shafts: false, fog: true, skyOcc: false, detail: 0.7, trees: 0.6, interiors: 30, lights: 2 },
  medium: { rings: 2, shadows: true, shadowQ: 'medium', scale: 1, msaa: 2, ao: 8, bloom: true, shafts: false, fog: true, skyOcc: true, detail: 0.85, trees: 0.8, interiors: 40, lights: 4 },
  high: { rings: 2, shadows: true, shadowQ: 'high', scale: 1, msaa: 4, ao: 12, bloom: true, shafts: true, fog: true, skyOcc: true, detail: 1, trees: 1, interiors: 45, lights: 8 },
  ultra: { rings: 3, shadows: true, shadowQ: 'ultra', scale: 1, msaa: 4, ao: 16, bloom: true, shafts: true, fog: true, skyOcc: true, detail: 1.4, trees: 1.5, interiors: 70, lights: 12 },
};
export const GFX_KEYS = Object.keys(PRESETS.high);

// First start (nothing saved): a preset for the graphics chip. Software renderers (no GPU) start on 'verylow', older integrated
// laptop and phone chips on 'low', newer integrated ones (Iris Xe, Apple M, Radeon 680M) on 'medium', the rest on 'high'. The player can change it in the menu at any time; it is saved then.
const SOFT_GPU = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i;
const WEAK_GPU = /Intel.*\b(HD|UHD) Graphics|Mali|Adreno|PowerVR|Radeon\(TM\) (R[2-5]|Vega [3-8]\b)|GeForce (MX[12]|9[0-9]0M|[67][0-9]0M)/i;
const MID_GPU = /Iris|Apple (M\d|GPU)|Radeon\(TM\) (Graphics|Vega 1[01])|GeForce (MX[345]|GTX 10[56]0)/i;
export function gpuName() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl'); if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const n = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
    return String(n || '');
  } catch (e) { return ''; }
}
export function presetForGpu(name) { return SOFT_GPU.test(name) ? 'verylow' : WEAK_GPU.test(name) ? 'low' : MID_GPU.test(name) ? 'medium' : 'high'; }

export const DEFAULTS = { preset: 'high', ...PRESETS.high, fov: 75, sensUI: 1, invertY: false, volume: 0.8, volFx: 1, volAmb: 1, showFps: false, dayLen: 3600 };

// the saved settings, older saves brought up to date (gfx -> preset, viewTiles -> rings; the old shadowSize is dropped: the
// map size only changed when it was moved, the preset set it otherwise)
export function loadOpts() {
  let s = {}; try { s = JSON.parse(localStorage.getItem(OPT_KEY) || '{}') || {}; } catch (e) { s = {}; }
  const o = { ...DEFAULTS };
  if (!s.preset && PRESETS[s.gfx]) Object.assign(o, PRESETS[s.gfx], { preset: s.gfx });
  if (s.rings === undefined && s.viewTiles) s.rings = Math.max(1, Math.min(5, s.viewTiles - 3));
  for (const k of Object.keys(DEFAULTS)) if (s[k] !== undefined && typeof s[k] === typeof DEFAULTS[k]) o[k] = s[k];
  if (!s.preset && !s.gfx && typeof document !== 'undefined') { const pr = presetForGpu(gpuName()); if (pr !== 'high') { Object.assign(o, PRESETS[pr]); o.preset = pr; o.autoPreset = true; } }
  if (!PRESETS[o.preset] && o.preset !== 'custom') o.preset = 'high';
  o.sens = 0.0022 * o.sensUI;
  return o;
}
export function saveOpts(o) {
  const s = {}; for (const k of Object.keys(DEFAULTS)) if (k !== 'dayLen') s[k] = o[k];
  try { localStorage.setItem(OPT_KEY, JSON.stringify(s)); } catch (e) { /* private window: for this page only */ }
}
// a preset's switches over the settings (preset 'custom' keeps them)
export function usePreset(o, name) { if (PRESETS[name]) Object.assign(o, PRESETS[name]); o.preset = name; }
// the preset whose switches all match, else 'custom'
export function presetOf(o) { for (const n in PRESETS) if (GFX_KEYS.every((k) => PRESETS[n][k] === o[k])) return n; return 'custom'; }

// what the renderer's materials, Env and Post read (renderer.gfx, GFX in w/env.js): one object, changed in place
export function gfxFrom(o, into = {}) {
  const q = SHADOW_Q[o.shadowQ] || SHADOW_Q.high;
  return Object.assign(into, { shadowRes: q.shadowRes, shadowRange: q.shadowRange, pcss: q.pcss, shadows: o.shadows, ao: o.ao, shafts: o.shafts, bloom: o.bloom, fog: o.fog, skyOcc: o.skyOcc, msaa: o.msaa, scale: o.scale });
}

// Put the settings in place (at start, and after every change in the menu). Returns true when a switch changed that needs a
// reload to show (the shadow filter or sky occlusion differ from what the page was loaded with).
export function applySettings(g) {
  const o = g.opts, r = g.renderer, G = typeof r.gfx === 'object' ? r.gfx : (r.gfx = {}), before = { ...G };
  gfxFrom(o, G);
  o.sens = 0.0022 * o.sensUI;
  if (g.camera.fov !== o.fov) { g.camera.fov = o.fov; g.camera.updateProjectionMatrix(); }
  if (g.audio) g.audio.setVolumes(o.volume, o.volFx, o.volAmb);
  INST_LOD.kit = o.detail; INST_LOD.trees = o.trees;
  const W = g.world, C = W && W.city;
  if (C) {
    if (C.lodK !== o.detail || C.intIn !== o.interiors || C.treeK !== o.trees) { C.lodK = o.detail; C.intIn = o.interiors; C.treeK = o.trees; C.inst.relod(); for (const t of C.tiles.values()) if (t.blocks) for (const b of t.blocks) if (b) b.ext = b.int = undefined; }
    C.rings = W.ringsFor(g.env && g.env.view);
  }
  if (W && W.pool) W.pool.resize(o.lights);
  if (W && W.post && (before.scale !== G.scale || before.msaa !== G.msaa || before.ao !== G.ao)) W.makePost();
  const env = g.sky && g.sky.env;
  if (env) { env.setShadows(); env.apply(); }
  const hud = document.getElementById('perf'); if (hud) hud.classList.toggle('hidden', !o.showFps);
  return needsReload(g);
}
export function needsReload(g) {
  const G = g.renderer.gfx, env = g.sky && g.sky.env, mats = g.world && g.world.mats;
  const pc = (p) => (p ? p.block + '/' + p.filter : '');
  return !!((env && env.pcss !== undefined && pc(env.pcss) !== pc(G.pcss)) || (mats && !!mats.skyOcc !== !!G.skyOcc));
}
