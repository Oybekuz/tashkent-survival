export default async ({ ev, shot, wait, log }) => {
  const fps = () => ev(() => new Promise((r) => { const g = __game; let n = 0, worst = 0, last = performance.now(); const t0 = last; const f = () => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; n++; g.player.yaw += 0.02; if (now - t0 > 3000) r({ fps: Math.round(n / 3), worstMs: Math.round(worst), zombies: g.zombies.list.length, cars: g.vehicles.list.length, tiles: g.world.tiles.size, near: g.world.nearTiles.length }); else requestAnimationFrame(f); }; f(); }));
  await ev(() => { __game.opts.god = true; });
  await wait(2500);
  log('spawn area', await fps());
  await shot('f1');
  for (const [name, x, z] of [['chorsu', -3690, -1650], ['amir timur', 30, 60], ['tv tower', 380, -3700], ['station', 560, 2120]]) {
    await ev((x, z) => { const g = __game, P = g.player; P.pos.x = x; P.pos.z = z; }, x, z);
    await wait(600);
    await ev(() => new Promise((r) => { const g = __game; const t0 = performance.now(); const f = () => { if (g.testReady() || performance.now() - t0 > 20000) r(); else setTimeout(f, 100); }; f(); }));
    await ev(() => { const g = __game, P = g.player; if (!g.world.col.free(P.pos.x, P.pos.z, 0.4)) { for (let r = 1; r < 30; r++) for (let a = 0; a < 6.28; a += 0.4) { const x = P.pos.x + Math.cos(a) * r, z = P.pos.z + Math.sin(a) * r; if (g.world.col.free(x, z, 0.4) && !g.world.buildingAt(x, z)) { P.pos.x = x; P.pos.z = z; return; } } } });
    await wait(1500);
    log(name, await fps(), await ev(() => __game.landmarks.built.size + ' landmarks built'));
  }
  await ev(() => { const P = __game.player; P.yaw = 2.6; P.pitch = 0.12; }); await wait(400); await shot('f2_station');
  await ev(() => { const g = __game, P = g.player; P.pos.x = -3760; P.pos.z = -1640; P.yaw = -2.0; P.pitch = 0.2; g.time.hour = 17.3; }); await wait(2500); await shot('f3_chorsu');
  await ev(() => { const g = __game, P = g.player; P.pos.x = 46; P.pos.z = 10; P.yaw = 1.35; P.pitch = 0.22; g.time.hour = 10; }); await wait(2500); await shot('f4_amir');
};
