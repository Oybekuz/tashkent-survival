export default async ({ ev, shot, wait, key, log }) => {
  await ev(() => { const g = __game; g.opts.god = true; g.zombies.clear(); g.time.hour = 13; });
  // close every door of the home, stand inside, spawn a pack outside that knows where we are
  const info = await ev(() => {
    const g = __game, P = g.player, b = P.indoor, t = b.tile, nd = t.nd;
    for (const i of b.doors) g.world.setDoorOpen(t, i, false);
    const d = nd.doors[b.doors[0]];
    window.__door = d; window.__b = b;
    const ox = d.cx + d.nx * 7, oz = d.cz + d.nz * 7;
    window.__zs = [];
    for (let i = 0; i < 6; i++) { const z = g.zombies.make(ox + (i % 3 - 1) * 1.2 + d.nx * Math.floor(i / 3) * 1.5, oz + (i % 3 - 1) * 1.2 + d.nz * Math.floor(i / 3) * 1.5, Math.random, {}); if (z) { z.speed = 1.6; window.__zs.push(z); } }
    g.noise(P.pos.x, P.pos.z, 40, 'gun');
    P.yaw = Math.atan2(-(d.cx - P.pos.x), -(d.cz - P.pos.z));
    return { doors: b.doors.length, wins: b.wins.length, hp: d.hp, area: b.area.toFixed(0) };
  });
  log('siege start', info);
  for (let k = 0; k < 6; k++) {
    await wait(4000);
    const s = await ev(() => { const g = __game, b = __b, nd = b.tile.nd; return { t: g.clock.toFixed(0), door: Math.round(__door.hp) + (__door.broken ? ' BROKEN' : ''), wins: b.wins.map((i) => nd.wins[i].state).join(''), zs: __zs.map((z) => z.state + (z.thump ? '+thump' : '') + (g.world.buildingAt(z.x, z.z) === b ? ' IN' : '')).join(', ') }; });
    log(s);
    if (k === 1) await shot('s1_siege');
  }
  await shot('s2_siege');
  // barricade test
  log('barricade', await ev(() => { const g = __game, P = g.player; g.zombies.clear(); for (const id of ['plank', 'plank', 'plank']) P.inv.push({ id, q: 1, uid: Math.floor(Math.random() * 1e9), c: 24 }); const b = __b, t = b.tile, wi = b.wins[0]; if (wi === undefined) return 'no window'; g.bar(t, 'win', wi); return { can: g.canBarricade(), action: P.action && P.action.name }; }));
  await wait(4200);
  log('barricaded', await ev(() => { const b = __b, w = b.tile.nd.wins[b.wins[0]]; return { bars: w && w.bars, planks: __game.world.planks.count, carp: __game.player.skills.carpentry.xp }; }));
  await ev(() => { const g = __game, P = g.player, w = __b.tile.nd.wins[__b.wins[0]]; P.pos.x = w.x - w.nx * 1.6; P.pos.z = w.z - w.nz * 1.6; P.yaw = Math.atan2(-w.nx, -w.nz) + Math.PI; P.pitch = 0; });
  await wait(500); await shot('s3_barricade');
  // crafting: rip sheet + campfire + cook
  log('craft', await ev(async () => { const g = __game, P = g.player; const add = (id, q = 1, extra = {}) => P.inv.push(Object.assign({ id, q, uid: Math.floor(Math.random() * 1e9) }, extra)); add('sheet'); add('rawmeat', 1, { b: 0 }); add('lighter', 1, { u: 30 }); add('campfirekit'); const { RECIPES } = await import('./src/items.js'); g.craft(RECIPES.find((r) => r.id === 'rip')); return P.action && P.action.name; }));
  await wait(3600);
  log('after rip', await ev(() => __game.player.count('rag')));
  await ev(() => { const g = __game, P = g.player; P.pos.x = __door.cx + __door.nx * 4; P.pos.z = __door.cz + __door.nz * 4; P.yaw = Math.atan2(-__door.nx, -__door.nz); P.fwd.set(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)); g.placeCampfire(P.inv.find((i) => i.id === 'campfirekit')); g.state.fires[0].lit = 1; });
  await wait(300);
  log('heat', await ev(async () => { const g = __game; const { RECIPES } = await import('./src/items.js'); const h = g.heatNearby(); g.craft(RECIPES.find((r) => r.id === 'shashlik')); return h; }));
  await wait(7600);
  log('cooked', await ev(() => ({ shashlik: __game.player.count('shashlik'), cooking: __game.player.skills.cooking.xp })));
  await ev(() => { __game.time.hour = 21.5; __game.player.pitch = -0.3; }); await wait(900); await shot('s4_campfire');
  // eat, bandage
  log('eat', await ev(() => { const g = __game, P = g.player; P.hunger = 60; P.useItem(P.inv.find((i) => i.id === 'shashlik')); return P.action && P.action.name; }));
  await wait(2600);
  log('hunger', await ev(() => __game.player.hunger.toFixed(0)));
};
