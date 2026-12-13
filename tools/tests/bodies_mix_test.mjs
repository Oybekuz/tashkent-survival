// Looks of a zombie population dressed as public/src/zombies.js paint() does it: about half women, dresses and headscarves only
// on women's bodies, dresses on a minority.   node tools/tests/bodies_mix_test.mjs
import { makeLook, playerLook, hemHeight, KNEE_Y, SHORTS, OUTFITS, F_LONG, F_DRESS, F_BALD, F_SHORTS } from '../../public/src/bodies.js';
import { ZOMBIE_VARIANTS } from '../../public/src/items.js';
import { LAY } from '../../public/src/bodyparts.js';
const SLEEVES = (1 << (LAY.short - 1)) | (1 << (LAY.long - 1)) | (1 << (LAY.jacket - 1));
let immodest = 0; const why = new Set();
import { mulberry32 } from '../../public/src/util.js';
const rnd = mulberry32(7); let n = 4000, fem = 0, dress = 0, femDress = 0, maleDress = 0, maleScarf = 0; const out = {};
for (let i = 0; i < n; i++) {
  const seed = Math.floor(rnd() * 1e9), hr = rnd(), hat = hr < 0.03 ? 1 : hr < 0.12 ? 2 : hr < 0.3 ? 3 : 0, h = (k) => (Math.imul(seed + Math.imul(k, 0x9e3779b9), 2654435761) >>> 24) / 255;
  let flags = 0; if (hat === 2 || seed % 3) flags |= F_LONG; if ((hat === 2 && h(23) < 0.5) || (!hat && h(27) < 0.1)) flags |= F_DRESS; if (!hat && h(19) < 0.12) flags |= F_BALD;
  const L = makeLook({ skin: 0, shirt: 0x7a2f2a, pants: 0, hair: 0, hat, seed, gore: 0.6, flags });
  // modest everyday wear: skirts and dresses to the knee or below, shorts only on the men's sports kit, sleeves on every top
  const hem = hemHeight(L), mask = L.a[9] & 0xffff;
  if (hem !== null && hem > KNEE_Y + 0.005) { immodest++; why.add('hem ' + L.outfit); }
  if (SHORTS.includes(L.outfit) && L.fem) { immodest++; why.add('shorts on a woman'); }
  if (!(mask & SLEEVES)) { immodest++; why.add('no sleeves ' + L.outfit); }
  if (L.fem) fem++; if (L.dress) { dress++; L.fem ? femDress++ : maleDress++; } if (hat === 2 && !L.fem) maleScarf++; out[L.outfit] = (out[L.outfit] || 0) + 1;
}
console.log(`women ${(fem / n * 100).toFixed(1)}%, dresses or skirts ${(dress / n * 100).toFixed(1)}% of all (${(femDress / fem * 100).toFixed(1)}% of women; long dresses ${((out.dress || 0) / n * 100).toFixed(1)}%, knee-length skirts ${((out.smartF || 0) / n * 100).toFixed(1)}%), dress on a male body ${maleDress}, headscarf on a male body ${maleScarf}`);
console.log(Object.entries(out).map(([k, v]) => `${k} ${(v / n * 100).toFixed(1)}%`).join(', '));
const share = (k) => (out[k] || 0) / n, top = Math.max(...Object.values(out)) / n;
console.log(`outfits ${Object.keys(out).length}; largest share ${(top * 100).toFixed(1)}%; protective suits ${(share('hazmat') * 100).toFixed(1)}%, hospital ${(share('doctor') * 100).toFixed(1)}%, soldiers ${(share('military') * 100).toFixed(1)}%`);
// never naked: every variant the server dresses a zombie in (both sexes, many seeds) is a known outfit with sleeves, and
// every player look (whatever is taken off) has a top with sleeves and trousers or plain shorts
const check = (L, who) => {
  const hem = hemHeight(L), mask = L.a[9] & 0xffff;
  if (!OUTFITS.includes(L.outfit)) { immodest++; why.add('no outfit ' + who); }
  if (!(mask & SLEEVES)) { immodest++; why.add('no sleeves ' + who); }
  if (hem !== null && hem > KNEE_Y + 0.005) { immodest++; why.add('hem ' + who); }
  if (L.fem && (SHORTS.includes(L.outfit) || (L.a[8] & F_SHORTS))) { immodest++; why.add('shorts on a woman ' + who); }
};
for (const V of ZOMBIE_VARIANTS) for (const f of V.sex === 'f' ? [1] : V.sex === 'm' ? [0] : [0, 1]) for (let s = 0; s < 40; s++) {
  if (!OUTFITS.includes(V.outfit)) { immodest++; why.add('unknown outfit ' + V.id); break; }
  check(makeLook({ skin: 0, shirt: 0x7a2f2a, pants: 0, hair: 0, seed: s * 7919 + 1, gore: 0.6, flags: V.dress ? F_DRESS | F_LONG : F_LONG, fem: f, outfit: OUTFITS.indexOf(V.outfit), sub: V.sub }), 'variant ' + V.id);
}
for (const w of [',,,,,', ',hoodie,,,,', ',,jeans,,,', 'respirator,hazmat,,boots,,', 'cap,,,sneakers,,schoolbag', undefined]) check(playerLook(3, w), `player "${w}"`);
console.log(`modest wear: ${immodest} looks break it ${[...why].join(', ')}`);
const ok = immodest === 0 && share('hazmat') > 0.008 && share('hazmat') < 0.025 && share('doctor') > 0.02 && share('doctor') < 0.06 && share('military') > 0.015 && share('military') < 0.05 && top < 0.15 &&
  fem / n > 0.4 && fem / n < 0.62 && (out.dress || 0) / n < 0.16 && dress / n < 0.22 && maleDress === 0 && maleScarf === 0 && Object.keys(out).length >= 30;
console.log(ok ? 'bodies_mix_test: OK' : 'bodies_mix_test: FAIL'); process.exit(ok ? 0 : 1);
