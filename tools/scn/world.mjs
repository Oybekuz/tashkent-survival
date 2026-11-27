export default async ({ ev, shot, wait, key, log }) => {
  await ev(() => { __game.opts.god = true; __game.opts.ghost = true; });
  // 1. doors: find nearest door of the home building, walk through it
  const d = await ev(() => { const g = __game, P = g.player, b = P.indoor; if (!b) return null; const t = b.tile, dd = t.nd.doors[b.doors[0]]; P.pos.x = dd.cx - dd.nx * 1.3; P.pos.z = dd.cz - dd.nz * 1.3; P.yaw = Math.atan2(-dd.nx, -dd.nz); P.pitch = -0.1; return { locked: dd.locked, open: dd.open, kind: dd.kind }; });
  log('door', d);
  await wait(400); await shot('w1_door');
  log('prompt', await ev(() => __game.promptHtml));
  await key('KeyE'); await wait(700); await shot('w2_dooropen');
  await key('KeyW', 1400);
  log('outside?', await ev(() => ({ indoor: !!__game.player.indoor, pos: [__game.player.pos.x.toFixed(1), __game.player.pos.z.toFixed(1)] })));
  await ev(() => { __game.player.yaw += Math.PI; }); await wait(300); await shot('w3_outside_house');
  // 2. window: smash + climb
  const w = await ev(() => { const g = __game, P = g.player; let best = null, bd = 1e9; for (const t of g.world.nearTiles) t.nd.wins.forEach((w, i) => { const d = Math.hypot(w.x - P.pos.x, w.z - P.pos.z); if (d < bd && w.state === 0) { bd = d; best = { t, i, w }; } }); const ww = best.w; P.pos.x = ww.x + ww.nx * 1.2; P.pos.z = ww.z + ww.nz * 1.2; P.yaw = Math.atan2(ww.nx, ww.nz); P.pitch = 0; return { d: bd }; });
  await wait(300); log('win prompt', await ev(() => __game.promptHtml));
  await key('KeyE'); await wait(500); await shot('w4_smashed');
  log('win prompt2', await ev(() => __game.promptHtml));
  await key('KeyE'); await wait(1300);
  log('climbed in?', await ev(() => ({ indoor: !!__game.player.indoor, inj: __game.player.inj.length })));
  await shot('w5_inside');
  // 3. night with flashlight
  await ev(() => { const g = __game, P = g.player; g.time.hour = 23.5; P.inv.push({ id: 'flashlight', q: 1, uid: 777001 }); P.light = 'flash'; });
  await wait(1500); await shot('w6_night_in');
  await ev(() => { const g = __game, P = g.player; const t = g.world.nearTileAt(P.pos.x, P.pos.z), zo = t.nd.zout; P.pos.x = zo[0]; P.pos.z = zo[1]; for (let i = 0; i < 3; i++) g.zombies.make(P.pos.x - Math.sin(P.yaw) * (6 + i * 2) + i, P.pos.z - Math.cos(P.yaw) * (6 + i * 2), Math.random, {}); });
  await wait(1500); await shot('w7_night_out');
  await ev(() => { __game.player.light = false; }); await wait(600); await shot('w8_night_dark');
  // 4. car
  await ev(() => { __game.time.hour = 16; __game.zombies.clear(); });
  const c = await ev(() => { const g = __game, P = g.player; let best = null, bd = 1e9; for (const c of g.vehicles.list) { const d = Math.hypot(c.x - P.pos.x, c.z - P.pos.z); if (!c.wreck && d < bd) { bd = d; best = c; } } if (!best) return null; best.locked = 0; best.key = 1; best.fuel = 30; best.hp = 100; P.pos.x = best.x + Math.cos(best.yaw) * 3.2; P.pos.z = best.z - Math.sin(best.yaw) * 3.2; P.yaw = Math.atan2(-(best.x - P.pos.x), -(best.z - P.pos.z)); P.pitch = -0.15; window.__car = best; return { type: best.type.id, d: bd, n: g.vehicles.list.length }; });
  log('car', c);
  await wait(900); await shot('w9_car');
  log('car prompt', await ev(() => __game.promptHtml));
  await key('KeyE'); await wait(500);
  await key('KeyW', 4500);
  await shot('w10_driving');
  log('driving', await ev(() => ({ inCar: !!__game.player.vehicle, on: __car.on, speed: __car.speed.toFixed(1), fuel: __car.fuel.toFixed(2), hp: __car.hp.toFixed(0) })));
  await key('Space', 2500); await key('KeyE'); await wait(400);
  log('exited', await ev(() => ({ inCar: !!__game.player.vehicle })));
  // 5. save / load round trip
  log('save', await ev(() => { const g = __game; g.save(); const s = localStorage.getItem('toshkent_save_v1'); return { bytes: s.length, tiles: Object.keys(g.state.tiles).length }; }));
  // 6. sleep
  await ev(() => { const g = __game; g.player.fatigue = 80; g.trySleep(1); });
  await wait(4000);
  log('sleep', await ev(() => ({ sleeping: __game.sleeping, hour: __game.time.hour.toFixed(2), fatigue: __game.player.fatigue.toFixed(0) })));
  await ev(() => __game.wake('test')); await wait(1200);
  await shot('w11_end');
  log('perf', await ev(() => { const g = __game; let n = 0, t0 = performance.now(); return new Promise((r) => { const f = () => { n++; if (performance.now() - t0 > 2000) r({ fps: (n / 2).toFixed(0), tiles: g.world.tiles.size, zombies: g.zombies.list.length }); else requestAnimationFrame(f); }; f(); }); }));
};
