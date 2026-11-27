// drives the real menu (no auto mode): New survivor -> pick district + occupation -> Begin
export default async ({ page, shot, wait, log, ev }) => {
  await wait(1500); await shot('m1_menu');
  await page.click('#m-new'); await wait(400); await shot('m2_new');
  await page.evaluate(() => { document.querySelectorAll('#spawns .card')[2].click(); document.querySelectorAll('#occs .card')[4].click(); });
  await wait(200);
  await page.click('#m-start');
  await page.waitForFunction('window.__game.running', { timeout: 60000 });
  await wait(1500); await shot('m3_started');
  log(await ev(() => { const g = __game, P = g.player; return { menu: g.ui.menu, pos: [P.pos.x.toFixed(0), P.pos.z.toFixed(0)], occ: P.occ, inv: P.inv.map((i) => i.id).join(','), indoor: P.indoor ? (P.indoor.name || 'house') : null, blunt: P.skills.cooking.lv, zombies: g.zombies.list.length, hasSave: g.hasSave() }; }));
  // wall collision sanity: hold W for 3 s, we must still be inside or have left through a door only
  await ev(() => { const g = __game; g.opts.auto = true; });
  const p0 = await ev(() => [__game.player.pos.x, __game.player.pos.z]);
  await ev(() => { __game.input.keys.KeyW = true; }); await wait(3000); await ev(() => { __game.input.keys.KeyW = false; });
  const p1 = await ev(() => [__game.player.pos.x, __game.player.pos.z, !!__game.player.indoor]);
  log('walked', Math.hypot(p1[0] - p0[0], p1[1] - p0[1]).toFixed(2), 'm, still indoors:', p1[2]);
  // pause / resume / quit / continue
  await ev(() => __game.pause()); await wait(300); await shot('m4_pause');
  await page.click('#p-quit'); await wait(600);
  log('after quit', await ev(() => ({ menu: __game.ui.menu, running: __game.running, cont: !document.getElementById('m-continue').classList.contains('hidden') })));
  await page.click('#m-continue');
  await page.waitForFunction('window.__game.running', { timeout: 60000 });
  await wait(800);
  log('continued', await ev(() => { const P = __game.player; return { pos: [P.pos.x.toFixed(0), P.pos.z.toFixed(0)], occ: P.occ, inv: P.inv.length, day: __game.time.day }; }));
  await ev(() => { __game.player.die('a test'); }); await wait(3400); await shot('m5_dead');
  log('dead', await ev(() => ({ menu: __game.ui.menu, save: __game.hasSave() })));
};
