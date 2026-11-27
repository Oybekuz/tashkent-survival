// Route check: walks the main links in order; each must start on a deck (within 0.3 m in y, inside poly/ring) or at the end of the previous link.
const mod = await import(process.argv[2]); const R = mod.TOWER || { decks: mod.ROUTE.decks, links: mod.ROUTE.links };
const inPoly = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > p[1]) !== (zj > p[1]) && p[0] < (xj - xi) * (p[1] - zi) / (zj - zi) + xi) c = !c; } return c; };
const segD = (p, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz); };
const nearPoly = (p, poly) => inPoly(p, poly) || poly.some((a, i) => segD(p, a, poly[(i + 1) % poly.length]) <= 0.3);
const onDeck = (p) => R.decks.find((d) => Math.abs(d.y - p[1]) <= 0.3 && (d.ring ? (() => { const r = Math.hypot(p[0], p[2]); return r >= d.ring[0] - 0.3 && r <= d.ring[1] + 0.3; })() : nearPoly([p[0], p[2]], d.poly)));
const main = R.links.filter((l) => l.main); let prev = null, bad = 0;
for (const l of main) {
  const d = onDeck(l.from), gap = prev ? Math.hypot(l.from[0] - prev.to[0], l.from[1] - prev.to[1], l.from[2] - prev.to[2]) : Infinity;
  const ok = d || gap <= 0.3, probs = [];
  if (!ok) probs.push('start floats');
  if (l.type === 'stair' && (l.rise > 0.2001 || l.going < 0.25 || l.width < 0.9)) probs.push('stair dims');
  if (l.type === 'ladder' && l.to[1] - l.from[1] > 9.001) probs.push('ladder > 9 m');
  if ((l.type === 'door' || l.type === 'hatch') && (l.width < 0.9 || (l.type === 'door' && l.height < 2.0))) probs.push('opening small');
  if (probs.length) { bad++; console.log('FAIL', l.id, l.type, l.from, probs.join(', ')); }
  prev = l;
}
const last = main[main.length - 1];
console.log(`${main.length} main links, ${bad} problems; ground ${main[0].from[1]} m -> top ${last.to[1]} m (${onDeck(last.to) ? 'ends on deck ' + onDeck(last.to).id : 'end not on a deck'})`);
