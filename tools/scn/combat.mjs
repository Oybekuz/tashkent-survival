export default async ({ ev, shot, wait, key, log }) => {
  // stand on the street outside, facing a small group
  await ev(() => {
    const g = __game, P = g.player, Z = g.zombies;
    g.opts.zDensity = 1; g.opts.god = true;
    // pick an outdoor spawn point far from walls
    const t = g.world.nearTileAt(P.pos.x, P.pos.z); const zo = t.nd.zout;
    let bx = P.pos.x, bz = P.pos.z, best = 1e9;
    for (let i = 0; i < zo.length; i += 2) { const d = Math.hypot(zo[i] - P.pos.x, zo[i + 1] - P.pos.z); if (d > 15 && d < best && g.world.col.free(zo[i], zo[i + 1], 3)) { best = d; bx = zo[i]; bz = zo[i + 1]; } }
    P.pos.x = bx; P.pos.z = bz; P.yaw = 0; P.pitch = 0;
    Z.clear();
    const rnd = Math.random;
    window.__zs = [];
    for (let i = 0; i < 5; i++) { const z = Z.make(bx + (i - 2) * 1.3, bz - 6 - (i % 2) * 2, rnd, {}); z.speed = 1.2; z.type = 'walk'; window.__zs.push(z); }
    g.time.hour = 11;
  });
  await wait(1200); await shot('c1_group');
  await wait(2500); await shot('c2_close');
  log('before', await ev(() => ({ hp: __game.player.hp, aware: __game.zombies.awareCount, zs: __zs.map((z) => z.state + ':' + Math.hypot(z.x - __game.player.pos.x, z.z - __game.player.pos.z).toFixed(1)) })));
  // swing a few times
  for (let i = 0; i < 9; i++) {
    await ev(() => { const g = __game; g.input.mb[0] = true; g.player.cool = 0; });
    await wait(120); if (i === 2) await shot('c3_swing');
    await ev(() => { __game.input.mb[0] = false; });
    await wait(650);
  }
  await shot('c4_after');
  log('after melee', await ev(() => ({ hp: __game.player.hp.toFixed(0), kills: __game.player.kills, inj: __game.player.inj.map((j) => j.type + '@' + j.zone), zs: __zs.map((z) => z.state + ':' + Math.round(z.hp)), xp: __game.player.skills.blunt.xp })));
  // give a pistol and shoot the rest
  await ev(() => { const g = __game, P = g.player; const it = { id: 'pm', q: 1, uid: 999001, c: 100, m: 8 }; P.inv.push(it); P.primary = it.uid; g.view.setWeapon(it); P.inv.push({ id: 'a9', q: 30, uid: 999002 }); const Z = g.zombies; Z.clear(); window.__zs = []; for (let i = 0; i < 4; i++) { const z = Z.make(P.pos.x + (i - 1.5) * 1.5, P.pos.z - 9, Math.random, {}); z.speed = 1; window.__zs.push(z); } P.hp = 100; P.inj = []; });
  await wait(700);
  for (let i = 0; i < 8; i++) {
    await ev(() => { const g = __game, P = g.player; let best = null, bd = 1e9; for (const z of g.zombies.list) { if (z.dead) continue; const d = Math.hypot(z.x - P.pos.x, z.z - P.pos.z); if (d < bd) { bd = d; best = z; } } if (best) { P.yaw = Math.atan2(-(best.x - P.pos.x), -(best.z - P.pos.z)); P.pitch = Math.atan2(best.h * 0.9 - P.eye, bd); } g.input.mpressed.add(0); P.cool = 0; });
    await wait(90); if (i === 0) await shot('c5_shoot');
    await wait(360);
  }
  await shot('c6_shot');
  log('after gun', await ev(() => ({ kills: __game.player.kills, mag: __game.player.weapon.m, zs: __zs.map((z) => z.state + ':' + Math.round(z.hp)), corpses: __game.zombies.corpses() })));
  // let one bite us
  await ev(() => { const g = __game, P = g.player; g.zombies.clear(); const z = g.zombies.make(P.pos.x, P.pos.z - 1.6, Math.random, {}); z.speed = 1.5; P.primary = null; g.view.setWeapon(null); g.opts.god = false; });
  await wait(5000);
  log('after attack', await ev(() => ({ hp: __game.player.hp.toFixed(0), inj: __game.player.inj.map((j) => j.type + '@' + j.zone + (j.bleed > 0 ? ' bleeding' : '')), panic: __game.player.panic.toFixed(0), infected: __game.player.infected })));
  await shot('c7_hurt');
  await ev(() => { __game.ui.open('health'); }); await wait(200); await shot('c8_health'); await ev(() => __game.ui.close());
};
