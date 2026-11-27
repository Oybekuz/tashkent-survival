// Concept grade shared by all building families (art direction c01 "Chinor soyasi" / c02 "Saraton",
// design/concepts/c02/CONCEPT.md section 6). Tints are pulled toward warm loess and ochre and lose saturation,
// so colour comes mostly from the textures; strong colours stay for small accents only.
//   grade(0xRRGGBB, k)  -> 0xRRGGBB   k = how far to pull toward the warm grey of the same luminance (0 = unchanged)
export function grade(h, k = 0.45, gain = 0.94) {
  const r = ((h >> 16) & 255) / 255, g = ((h >> 8) & 255) / 255, b = (h & 255) / 255;
  const L = 0.3 * r + 0.55 * g + 0.15 * b, w = [L * 1.07, L * 1.0, L * 0.84];
  const o = [r, g, b].map((v, i) => Math.min(1, (v + (w[i] - v) * k) * gain));
  return (Math.round(o[0] * 255) << 16) | (Math.round(o[1] * 255) << 8) | Math.round(o[2] * 255);
}
// Strengths: walls and large surfaces, small accents (signs, gates, laundry).
export const WALL = 0.45, ACCENT = 0.25;
// Same grade for colour arrays [r, g, b] (linear, as returned by hex()).
export function gradeRGB(c, k = 0.45, gain = 0.94) {
  const L = 0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2], w = [L * 1.07, L * 1.0, L * 0.84];
  return c.map((v, i) => (v + (w[i] - v) * k) * gain);
}
