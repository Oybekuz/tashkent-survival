// Bounding spheres of large tile geometries: the same result as three.js computeBoundingSphere (box centre, then the
// farthest vertex), read straight from the position array instead of through the attribute accessors, which made it one of
// the larger costs of a tile arriving.
import * as THREE from 'three';

export function fastSphere(g) {
  const p = g.attributes.position;
  if (!p || p.isInterleavedBufferAttribute || p.normalized || p.itemSize !== 3 || !p.count || g.morphAttributes.position) { g.computeBoundingSphere(); return g.boundingSphere; }
  const a = p.array, n = p.count * 3;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i += 3) {
    const x = a[i], y = a[i + 1], z = a[i + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5, cz = (z0 + z1) * 0.5;
  let r2 = 0;
  for (let i = 0; i < n; i += 3) { const dx = cx - a[i], dy = cy - a[i + 1], dz = cz - a[i + 2], d = dx * dx + dy * dy + dz * dz; if (d > r2) r2 = d; }
  const s = g.boundingSphere || (g.boundingSphere = new THREE.Sphere());
  s.center.set(cx, cy, cz); s.radius = Math.sqrt(r2);
  return s;
}
