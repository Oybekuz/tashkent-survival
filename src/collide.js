// Collision: capsule segments in a 2D spatial hash, each with a vertical range [y0, y1] (default: everything).
// Queries take the feet height y of the body (optional): a segment only counts where it overlaps the body (y + 0.25 .. y + 1.6),
// so the walls of other floors are ignored. Calls without y behave as on a flat world.
export const SEG = { WALL: 0, DOOR: 1, WINDOW: 2, FURN: 3, ROUND: 4, CAR: 5 };
export const BLOCK = { MOVE: 1, SIGHT: 2, SHOT: 4 };

const CS = 8;
const key = (cx, cz) => (cx + 32768) * 65536 + (cz + 32768);

export class Collision {
  constructor() {
    this.cells = new Map();
    this.stamp = 0;
    this._out = [];
  }

  make(x0, z0, x1, z1, type, ref) {
    const s = { x0, z0, x1, z1, type, ref, r: 0.13, block: 7, tile: null, cells: null, q: 0, y0: -1e9, y1: 1e9 };
    if (type === SEG.WALL) { s.r = ref ? 0.07 : 0.13; }
    else if (type === SEG.DOOR) { s.r = 0.07; }
    else if (type === SEG.WINDOW) { s.block = 1; }
    else if (type === SEG.FURN) { s.r = ref; s.block = 1; }
    else if (type === SEG.ROUND) { s.r = ref; s.block = ref > 0.22 ? 5 : 1; }
    else if (type === SEG.CAR) { s.r = ref; s.block = 5; }
    return s;
  }

  add(s) {
    const pad = s.r + 0.05;
    const cx0 = Math.floor((Math.min(s.x0, s.x1) - pad) / CS), cx1 = Math.floor((Math.max(s.x0, s.x1) + pad) / CS);
    const cz0 = Math.floor((Math.min(s.z0, s.z1) - pad) / CS), cz1 = Math.floor((Math.max(s.z0, s.z1) + pad) / CS);
    s.cells = [];
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
      const k = key(cx, cz);
      let a = this.cells.get(k);
      if (!a) { a = []; this.cells.set(k, a); }
      a.push(s); s.cells.push(k);
    }
    return s;
  }

  remove(s) {
    if (!s.cells) return;
    for (const k of s.cells) {
      const a = this.cells.get(k);
      if (!a) continue;
      const i = a.indexOf(s);
      if (i >= 0) { a[i] = a[a.length - 1]; a.pop(); }
      if (!a.length) this.cells.delete(k);
    }
    s.cells = null;
  }

  query(minx, minz, maxx, maxz) {
    const out = this._out; out.length = 0;
    const st = ++this.stamp;
    const cx0 = Math.floor(minx / CS), cx1 = Math.floor(maxx / CS), cz0 = Math.floor(minz / CS), cz1 = Math.floor(maxz / CS);
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
      const a = this.cells.get(key(cx, cz));
      if (!a) continue;
      for (let i = 0; i < a.length; i++) { const s = a[i]; if (s.q !== st) { s.q = st; out.push(s); } }
    }
    return out;
  }

  // Slide a circle. Mutates p {x,z}; returns the most "interesting" blocking segment (door/window before wall).
  move(p, r, dx, dz, ignore) {
    const dist = Math.hypot(dx, dz), ylo = p.y === undefined ? -1e9 : p.y + 0.25, yhi = p.y === undefined ? 1e9 : p.y + 1.6;
    const steps = Math.max(1, Math.ceil(dist / (r * 0.7)));
    let hit = null;
    for (let st = 0; st < steps; st++) {
      let nx = p.x + dx / steps, nz = p.z + dz / steps;
      for (let it = 0; it < 3; it++) {
        const segs = this.query(nx - r - 0.5, nz - r - 0.5, nx + r + 0.5, nz + r + 0.5);
        let any = false;
        for (let i = 0; i < segs.length; i++) {
          const s = segs[i];
          if (!(s.block & 1) || (ignore && (s === ignore || s.owner === ignore)) || s.y1 <= ylo || s.y0 >= yhi) continue;
          const ex = s.x1 - s.x0, ez = s.z1 - s.z0, l2 = ex * ex + ez * ez;
          let t = l2 > 0 ? ((nx - s.x0) * ex + (nz - s.z0) * ez) / l2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const cx = s.x0 + ex * t, cz = s.z0 + ez * t;
          let ox = nx - cx, oz = nz - cz;
          const d = Math.hypot(ox, oz), rr = r + s.r;
          if (d >= rr) continue;
          if (d > 1e-5) { ox /= d; oz /= d; }
          else { const l = Math.sqrt(l2) || 1; ox = -ez / l; oz = ex / l; }
          nx += ox * (rr - d); nz += oz * (rr - d);
          any = true;
          if (!hit || (hit.type === SEG.WALL && s.type !== SEG.WALL) || (hit.type > SEG.WINDOW && s.type <= SEG.WINDOW)) hit = s;
        }
        if (!any) break;
      }
      p.x = nx; p.z = nz;
    }
    return hit;
  }

  // Is a circle free of blocking geometry?
  free(x, z, r, y) {
    const segs = this.query(x - r - 0.5, z - r - 0.5, x + r + 0.5, z + r + 0.5), ylo = y === undefined ? -1e9 : y + 0.25, yhi = y === undefined ? 1e9 : y + 1.6;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (!(s.block & 1) || s.y1 <= ylo || s.y0 >= yhi) continue;
      const ex = s.x1 - s.x0, ez = s.z1 - s.z0, l2 = ex * ex + ez * ez;
      let t = l2 > 0 ? ((x - s.x0) * ex + (z - s.z0) * ez) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      if (Math.hypot(x - s.x0 - ex * t, z - s.z0 - ez * t) < r + s.r) return false;
    }
    return true;
  }

  // First segment with (block & mask) hit by the ray. Returns {t (0..1), seg, x, z} or null.
  ray(x0, z0, x1, z1, mask, ignore, y) {
    const yy = y === undefined ? null : y;
    const dx = x1 - x0, dz = z1 - z0;
    let cx = Math.floor(x0 / CS), cz = Math.floor(z0 / CS);
    const ex = Math.floor(x1 / CS), ez = Math.floor(z1 / CS);
    const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const tdx = dx !== 0 ? Math.abs(CS / dx) : Infinity, tdz = dz !== 0 ? Math.abs(CS / dz) : Infinity;
    let tmx = dx !== 0 ? ((dx > 0 ? (cx + 1) * CS : cx * CS) - x0) / dx : Infinity;
    let tmz = dz !== 0 ? ((dz > 0 ? (cz + 1) * CS : cz * CS) - z0) / dz : Infinity;
    const st = ++this.stamp;
    let best = 2, bs = null;
    for (let guard = 0; guard < 400; guard++) {
      const a = this.cells.get(key(cx, cz));
      if (a) for (let i = 0; i < a.length; i++) {
        const s = a[i];
        if (s.q === st) continue;
        s.q = st;
        if (!(s.block & mask) || (ignore && (s === ignore || s.owner === ignore)) || (yy !== null && (yy < s.y0 || yy > s.y1))) continue;
        let t = -1;
        if (s.type === SEG.ROUND || (s.x0 === s.x1 && s.z0 === s.z1)) {
          const fx = x0 - s.x0, fz = z0 - s.z0, A = dx * dx + dz * dz, B = 2 * (fx * dx + fz * dz), C = fx * fx + fz * fz - s.r * s.r;
          const disc = B * B - 4 * A * C;
          if (disc >= 0 && A > 0) { t = (-B - Math.sqrt(disc)) / (2 * A); }
        } else {
          const rx = s.x1 - s.x0, rz = s.z1 - s.z0, den = dx * rz - dz * rx;
          if (Math.abs(den) > 1e-9) {
            const u = ((s.x0 - x0) * dz - (s.z0 - z0) * dx) / den;
            const tt = ((s.x0 - x0) * rz - (s.z0 - z0) * rx) / den;
            const pad = s.r > 0.3 ? s.r / (Math.hypot(rx, rz) || 1) : 0.02;
            if (u >= -pad && u <= 1 + pad) t = tt;
          }
          if (t < 0 && s.r > 0.3) {
            // fat capsules (cars, furniture): also test the end caps
            for (const [px, pz] of [[s.x0, s.z0], [s.x1, s.z1]]) {
              const fx = x0 - px, fz = z0 - pz, A = dx * dx + dz * dz, B = 2 * (fx * dx + fz * dz), C = fx * fx + fz * fz - s.r * s.r;
              const disc = B * B - 4 * A * C;
              if (disc >= 0 && A > 0) { const tc = (-B - Math.sqrt(disc)) / (2 * A); if (tc >= 0 && (t < 0 || tc < t)) t = tc; }
            }
          }
        }
        if (t >= 0 && t <= 1 && t < best) { best = t; bs = s; }
      }
      const tcell = Math.min(tmx, tmz);
      if (bs && best <= tcell) break;
      if (cx === ex && cz === ez) break;
      if (tcell > 1) break;
      if (tmx < tmz) { cx += sx; tmx += tdx; } else { cz += sz; tmz += tdz; }
    }
    return bs ? { t: best, seg: bs, x: x0 + dx * best, z: z0 + dz * best } : null;
  }

  los(x0, z0, x1, z1, y) { return !this.ray(x0, z0, x1, z1, BLOCK.SIGHT, null, y); }
}
