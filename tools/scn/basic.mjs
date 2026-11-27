export default async ({ ev, shot, wait, key, log }) => {
  await wait(800);
  await shot('p1_home');
  // what is around?
  log(await ev(() => { const g = __game, P = g.player; return { pos: [P.pos.x, P.pos.z], indoor: P.indoor && P.indoor.name, zombies: g.zombies.list.length, cars: g.vehicles.list.length, near: g.world.nearTiles.length, inv: P.inv.map((i) => i.id + 'x' + i.q).join(',') }; }));
  // find the nearest container and search it
  const r = await ev(() => { const g = __game, P = g.player; let best = null, bd = 1e9; for (const t of g.world.nearTiles) t.furn.forEach((f, i) => { const d = Math.hypot(f.x - P.pos.x, f.z - P.pos.z); if (d < bd && f.t !== 'bed' && f.t !== 'table' && f.t !== 'sofa' && f.t !== 'sink') { bd = d; best = { t, i, f }; } }); const c = g.getContainer(best.t, best.i); g.ui.openContainer(c); return { type: best.f.t, d: bd, items: c.items.map((i) => i.id + 'x' + i.q) }; });
  log('container', r);
  await wait(300); await shot('p2_loot');
  await ev(() => { __game.ui.takeAll(); });
  await wait(200);
  await ev(() => { __game.ui.close(); __game.ui.open('health'); }); await wait(200); await shot('p3_health');
  await ev(() => { __game.ui.tab = 'skills'; __game.ui.renderChar(); }); await wait(150); await shot('p3b_skills');
  await ev(() => { __game.ui.close(); __game.ui.open('craft'); }); await wait(200); await shot('p4_craft');
  await ev(() => { __game.ui.close(); __game.ui.open('map'); }); await wait(900); await shot('p5_map');
  await ev(() => { __game.ui.map.s = 0.9; __game.ui.drawMap(); }); await wait(300); await shot('p5b_mapzoom');
  await ev(() => { __game.ui.close(); });
  // walk forward for 2 seconds
  await key('KeyW', 2000);
  log(await ev(() => { const P = __game.player; return { pos: [P.pos.x.toFixed(1), P.pos.z.toFixed(1)], speed: P.speed, hp: P.hp }; }));
  await shot('p6_walk');
};
