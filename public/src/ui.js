// HUD, windows (inventory, character, crafting, map), menus.
import * as THREE from 'three';
import { clamp, fmtTime, KIND_NAMES } from './util.js';
import { ITEMS, SKILLS, XP_LEVELS, OCCUPATIONS, RECIPES, itemWeight, freshness, itemName } from './items.js';
import { ZONES, ZONE_NAMES, INJ } from './player.js';
import { usePreset, presetOf } from './settings.js';

const $ = (id) => document.getElementById(id);
const CATS = [['melee', 'Weapons'], ['gun', 'Firearms'], ['ammo', 'Ammunition'], ['food', 'Food'], ['drink', 'Drink'], ['med', 'Medical'], ['wear', 'Clothing & bags'], ['tool', 'Tools'], ['mat', 'Materials'], ['book', 'Reading'], ['misc', 'Other']];
// The calendar is the server's (server/game/climate.go): day 0 is 1 September, a month lasts dpm game days (env.dpm).
const MONTHS = [[31, 'January'], [28, 'February'], [31, 'March'], [30, 'April'], [31, 'May'], [30, 'June'], [31, 'July'], [31, 'August'], [30, 'September'], [31, 'October'], [30, 'November'], [31, 'December']];
export function dateStr(day, dpm = 10) { const m = MONTHS[(8 + Math.floor(day / dpm)) % 12]; return `${1 + Math.floor((day % dpm) * m[0] / dpm)} ${m[1]}`; }
export const tempStr = (t) => `${t > -0.5 ? (t >= 0.5 ? '+' : '') : '−'}${Math.abs(Math.round(t))} °C`;
const TIPS = ['Close doors behind you. They cannot open them — only break them.', 'A crowbar opens locked doors without a sound.', 'Salted food keeps for ever, but it will make you thirsty.', 'Too close? Shove it back with V or the right mouse button.', 'Look down and press V to stomp a fallen one.', 'Sneak (C) past the ones that have not seen you.', 'A blade in the back of an unaware infected kills instantly.', 'Gunshots carry for hundreds of metres.', 'Sleep behind barricaded windows.', 'Plov is worth the trouble: rice, mutton, carrot, onion, water, a pot and a fire.'];

export class UI {
  constructor(game) {
    this.game = game;
    this.win = null; this.cont = null; this.dirty = false; this.tab = 'health';
    this.hudT = 0; this.slowT = 0; this.flashA = 0; this.menu = 'main'; this.logs = [];
    this.map = { s: 0.07, cx: 0, cz: 0, drag: false };
    this.sel = { spawn: 0, occ: 'unemployed' };
    this.canvas = $('c');
    this.bind();
  }

  bind() {
    const g = this.game;
    $('m-new').onclick = () => { this.click(); this.buildNew(); this.showMenu('new'); };
    $('m-continue').onclick = () => { this.click(); g.continueGame(); };
    $('m-settings').onclick = () => { this.click(); this.back = 'main'; this.showSettings(); this.showMenu('settings'); };
    $('m-help').onclick = () => { this.click(); this.back = 'main'; this.showMenu('help'); };
    $('m-back1').onclick = () => this.showMenu('main');
    $('m-back2').onclick = () => { g.saveOpts(); this.showMenu(this.back || 'main'); };
    $('m-back3').onclick = () => this.showMenu(this.back || 'main');
    $('m-start').onclick = () => { this.click(); g.newGame(this.sel.spawn, this.sel.occ); };
    $('p-resume').onclick = () => g.resume();
    $('p-help').onclick = () => { this.back = 'pause'; this.showMenu('help'); };
    $('p-settings').onclick = () => { this.back = 'pause'; this.showSettings(); this.showMenu('settings'); };
    $('p-quit').onclick = () => g.quitToMenu();
    $('p-debug').onclick = () => g.copyDebug($('p-debug'));
    $('d-menu').onclick = () => g.quitToMenu();
    $('takeall').onclick = () => this.takeAll();
    $('note').onclick = () => { $('note').classList.add('hidden'); if (!this.win) this.relock(); };
    document.querySelectorAll('#win-char .tabs button').forEach((b) => (b.onclick = () => { this.tab = b.dataset.tab; this.click(); this.renderChar(); }));
    // settings (public/src/settings.js): every control names its setting in data-opt; a change is applied and saved at once
    const o = g.opts, ctl = [...document.querySelectorAll('#menu-settings [data-opt]')];
    const show = () => {
      for (const el of ctl) {
        const v = o[el.dataset.opt];
        if (el.type === 'checkbox') el.checked = !!v; else el.value = String(v);
        if (el.type === 'range' && el.nextElementSibling) el.nextElementSibling.textContent = el.dataset.opt === 'fov' ? v + '°' : el.dataset.opt.startsWith('vol') ? Math.round(v * 100) : (+v).toFixed(1);
      }
      const cap = g.env && g.env.view, el = $('s-viewcap');
      if (el) el.textContent = cap && o.rings > Math.ceil(cap / 256) ? `This server shows the city up to about ${Math.round(cap)} m.` : '';
    };
    for (const el of ctl) {
      el.addEventListener(el.type === 'range' ? 'input' : 'change', () => {
        const k = el.dataset.opt, v = el.type === 'checkbox' ? el.checked : 'num' in el.dataset ? Number(el.value) : el.value;
        if (k === 'preset') usePreset(o, v); else { o[k] = v; o.preset = presetOf(o); }
        $('s-reload').classList.toggle('hidden', !g.applyOpts()); g.saveOpts(); show();
      });
      el.addEventListener('keydown', (e) => e.stopPropagation());
    }
    $('s-reload-btn').onclick = () => { g.saveOpts(); if (g.running && g.save) g.save(); location.reload(); };
    this.showSettings = show; show();
    document.addEventListener('mousedown', (e) => { if (!$('ctx').classList.contains('hidden') && !$('ctx').contains(e.target)) { this.hideCtx(); if (this.ctxWorld) { this.ctxWorld = false; if (!this.win) this.relock(); } } });
    // map interaction
    const mc = $('mapc');
    mc.addEventListener('mousedown', (e) => { this.map.drag = true; this.map.lx = e.clientX; this.map.lz = e.clientY; mc.style.cursor = 'grabbing'; });
    addEventListener('mouseup', () => { this.map.drag = false; mc.style.cursor = 'grab'; });
    addEventListener('mousemove', (e) => { if (this.map.drag && this.win === 'map') { this.map.cx -= (e.clientX - this.map.lx) / this.map.s; this.map.cz -= (e.clientY - this.map.lz) / this.map.s; this.map.lx = e.clientX; this.map.lz = e.clientY; this.drawMap(); } });
    mc.addEventListener('wheel', (e) => { e.preventDefault(); const k = e.deltaY < 0 ? 1.25 : 0.8; this.map.s = clamp(this.map.s * k, 0.025, 3); this.drawMap(); }, { passive: false });
  }

  click() { this.game.audio.init(); this.game.audio.play('ui'); }

  // ------------------------------------------------------------------ pointer / windows
  locked() { return !this.win && !this.menu && (this.game.opts.auto || document.pointerLockElement === this.canvas); }
  relock() { if (this.game.opts.auto || this.menu) return; try { const p = this.canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* needs a gesture */ } }

  open(name, arg) {
    const g = this.game;
    if (this.menu || g.player.dead) return;
    if (this.win) this.close(true);
    this.win = name; this.hideCtx();
    if (document.pointerLockElement) document.exitPointerLock();
    $('win-' + (name === 'health' ? 'char' : name)).classList.remove('hidden');
    if (name === 'inv') { this.cont = arg || g.groundContainer(); this.renderInv(); }
    else if (name === 'health') { this.renderChar(); }
    else if (name === 'craft') this.renderCraft();
    else if (name === 'map') { this.map.cx = g.player.pos.x; this.map.cz = g.player.pos.z; this.openMap(); }
    g.audio.play('ui');
  }

  close(silent) {
    if (!this.win) return;
    $('win-' + (this.win === 'health' ? 'char' : this.win)).classList.add('hidden');
    if (this.win === 'inv') this.game.containerClosed(this.cont);
    this.win = null; this.cont = null; this.hideCtx(); $('tip').classList.add('hidden');
    if (!silent) { this.relock(); this.game.audio.play('ui'); }
  }

  toggle(name) { if (this.win === name) this.close(); else this.open(name); }
  openContainer(c) { this.open('inv', c); }

  onKey(e) {
    const g = this.game, k = e.code;
    if (!$('note').classList.contains('hidden')) { $('note').classList.add('hidden'); if (!this.win) this.relock(); return true; }
    if (this.menu) { if (k === 'Escape' && this.menu === 'pause') g.resume(); return true; }
    if (k === 'Tab' || k === 'KeyI') { e.preventDefault(); this.toggle('inv'); return true; }
    if (k === 'KeyH') { this.toggle('health'); return true; }
    if (k === 'KeyB') { this.toggle('craft'); return true; }
    if (k === 'KeyM') { this.toggle('map'); return true; }
    if (k === 'Escape') { if (this.win) this.close(); else g.pause(); return true; }
    if (this.win && (k === 'KeyE')) { this.close(); return true; }
    return false;
  }

  // ------------------------------------------------------------------ inventory
  rowHtml(it, day, P) {
    const d = ITEMS[it.id], f = freshness(it, day);
    let extra = '';
    if (P && P.primary === it.uid) extra += '<small>in hand</small>';
    if (P && P.isWorn(it)) extra += '<small>worn</small>';
    if ((it.id === 'carkey' || it.id.startsWith('door_')) && it.label) extra += `<small>${it.label}</small>`;
    if (d.dur) extra += `<span class="cbar"><i style="width:${clamp(it.c / d.dur * 100, 0, 100)}%"></i></span>`;
    const q = d.uses === undefined && it.q > 1 ? '×' + it.q : '';
    return `<span class="ic">${d.ic}</span><span class="n">${itemName(it, day)}${extra}</span><span class="q">${q}</span><span class="w">${itemWeight(it).toFixed(1)}</span>`;
  }

  fillList(el, items, side) {
    const g = this.game, P = g.player, day = g.time.day;
    el.innerHTML = '';
    if (!items.length) { el.innerHTML = `<div class="empty">${side === 'inv' ? 'You carry nothing.' : 'Empty.'}</div>`; return; }
    for (const [t, label] of CATS) {
      const group = items.filter((i) => ITEMS[i.id].t === t);
      if (!group.length) continue;
      const h = document.createElement('div'); h.className = 'cat'; h.textContent = label; el.appendChild(h);
      for (const it of group) {
        const r = document.createElement('div');
        const f = freshness(it, day);
        r.className = 'row' + (f === 1 ? ' stale' : f === 2 ? ' rot' : '') + (side === 'inv' && (P.primary === it.uid || P.isWorn(it)) ? ' eq' : '');
        r.innerHTML = this.rowHtml(it, day, side === 'inv' ? P : null);
        r.onclick = (e) => { this.hideCtx(); this.move(it, side, e.shiftKey ? 1 : 1e9); };
        r.oncontextmenu = (e) => { e.preventDefault(); this.itemMenu(it, side, e.clientX, e.clientY); };
        r.onmouseenter = (e) => this.showTip(it, e);
        r.onmousemove = (e) => this.moveTip(e);
        r.onmouseleave = () => $('tip').classList.add('hidden');
        el.appendChild(r);
      }
    }
  }

  renderInv() {
    const g = this.game, P = g.player, c = this.cont;
    this.fillList($('list-inv'), P.inv, 'inv');
    this.fillList($('list-loot'), c ? c.items : [], 'loot');
    const w = P.weight(), cap = P.capacity();
    $('invw').textContent = `${w.toFixed(1)} / ${cap.toFixed(0)} kg`;
    $('invw').style.color = w > cap ? '#ff8468' : '';
    $('invbar').style.width = clamp(w / cap * 100, 0, 100) + '%'; $('invbar').style.background = w > cap ? '#d2533a' : '';
    const ln = $('lootname');
    if (c && c.tabs && c.tabs.length > 1) {               // a car: glovebox / seats / boot as tabs
      ln.innerHTML = '';
      c.tabs.forEach((t, i) => { const b = document.createElement('span'); b.className = 'ctab' + (i === c.tab ? ' on' : ''); b.textContent = t.label; b.onclick = () => this.switchTab(i); ln.appendChild(b); });
    } else ln.textContent = c ? c.name : 'Ground';
    $('takeall').disabled = !c || !c.items.length;
  }

  move(it, side, qty) {
    const g = this.game, P = g.player, c = this.cont;
    if (!c) return;
    if (c.loading) return;
    if (side === 'inv') {
      if (c.noPut) { g.msg('You cannot put things there.', 'warn'); return; }
      if (c.mp) g.mp.put(c, it, qty);                     // the server moves it; its answer replaces both lists
      const moved = P.remove(it, qty);
      putInto(c.items, moved);
      g.audio.play('drop');
      if (it.uid === moved.uid) g.view.setWeapon(P.weapon);
    } else {
      const d = ITEMS[it.id];
      if (P.weight() + (qty === 1 ? d.w : itemWeight(it)) > P.capacity() * 2) { g.msg('You cannot carry any more.', 'warn'); return; }
      if (c.mp) g.mp.take(c, it, qty);
      let moved = it;
      const stack = d.uses === undefined && !d.dur && d.t !== 'gun';
      if (stack && it.q > qty) { it.q -= qty; moved = Object.assign({}, it, { q: qty, uid: Math.floor(Math.random() * 1e9) + 1e6 }); }
      else c.items.splice(c.items.indexOf(it), 1);
      P.add(moved);
      g.audio.play('pickup');
      if (!P.weapon && (d.t === 'melee')) { P.primary = moved.uid; g.view.setWeapon(P.weapon); }
    }
    c.changed = true;
    $('tip').classList.add('hidden');
    this.renderInv();
  }

  // brackets around what the crosshair is on (a door, a window, a car, a body ...), following it on screen
  updateFocus(dt) {
    const g = this.game, P = g.player, tg = P.target;
    let el = this.focusEl;
    if (!el) { el = this.focusEl = document.createElement('div'); el.id = 'focus'; el.innerHTML = '<i></i><i></i><i></i><i></i>'; document.body.appendChild(el); this.focusV = new THREE.Vector3(); this.focusK = 0; }
    const on = !!tg && this.locked() && !P.vehicle && !P.action && !this.win;
    this.focusK = clamp(this.focusK + (on ? dt * 7 : -dt * 9), 0, 1);
    if (on) { this.focusT = tg; }
    const t = this.focusT;
    if (!t || this.focusK <= 0) { el.style.opacity = 0; return; }
    const v = this.focusV.set(t.x, t.y, t.z).project(g.camera);
    if (v.z > 1) { el.style.opacity = 0; return; }
    const d = Math.max(0.6, Math.hypot(t.x - g.camera.position.x, t.y - g.camera.position.y, t.z - g.camera.position.z));
    const size = clamp((t.type === 'car' ? 260 : t.type === 'switch' ? 60 : 150) / d, 26, 190) * (1.25 - this.focusK * 0.25);
    el.style.width = el.style.height = size + 'px';
    el.style.transform = `translate(${((v.x + 1) / 2 * innerWidth - size / 2).toFixed(1)}px, ${((1 - v.y) / 2 * innerHeight - size / 2).toFixed(1)}px)`;
    el.style.opacity = (this.focusK * 0.9).toFixed(2);
  }

  switchTab(i) {
    const c = this.cont; if (!c || !c.tabs || i === c.tab) return;
    this.game.containerClosed(c);
    const n = c.tabs[i].open(); this.cont = n; this.game.audio.play('ui'); this.renderInv();
  }

  takeAll() {
    const c = this.cont, P = this.game.player;
    if (!c || c.loading) return;
    if (c.mp) this.game.mp.takeAll();
    for (const it of c.items.slice()) { if (P.weight() + itemWeight(it) > P.capacity() * 2) break; c.items.splice(c.items.indexOf(it), 1); P.add(it); }
    c.changed = true;
    this.game.audio.play('pickup');
    this.renderInv();
  }

  itemMenu(it, side, x, y) {
    const g = this.game, P = g.player, d = ITEMS[it.id], A = [];
    const use = (label) => A.push([label, () => { if (side === 'loot') this.move(it, 'loot', 1e9); const own = P.inv.find((i) => i.uid === it.uid) || P.inv.find((i) => i.id === it.id); if (own) P.useItem(own); this.refresh(); }]);
    if (d.t === 'food') use('Eat'); else if (d.t === 'drink') use('Drink');
    else if (d.t === 'melee' || d.t === 'gun') use(P.primary === it.uid ? 'Put away' : 'Equip');
    else if (d.t === 'wear' && (!d.fem || P.isWorn(it))) use(P.isWorn(it) ? 'Take off' : 'Wear');
    else if (d.t === 'book') use('Read');
    else if (['painkillers', 'calmers', 'charcoal', 'antibiotics', 'battery', 'ducttape', 'campfirekit', 'raincollector', 'radio', 'bottle', 'bucket', 'bandage', 'rag', 'disinfectant', 'suture'].includes(it.id)) use(it.id === 'campfirekit' || it.id === 'raincollector' ? 'Place' : it.id === 'bottle' || it.id === 'bucket' ? 'Fill' : 'Use');
    if (d.crop && d.t !== 'food') use('Sow');
    if (side === 'inv') {
      if (d.crop && d.t === 'food') A.push(['Plant', () => g.sowPlant(it)]);
      // thin clothes in the bag and bed sheets: rags to bandage with (the crafting recipes rip and ripcloth, on this very item)
      if ((d.t === 'wear' && d.rip >= 2 && (!P.isWorn(it) || it.q > 1)) || it.id === 'sheet') {   // worn: only a spare of the stack
        const r = RECIPES.find((q) => q.id === (it.id === 'sheet' ? 'rip' : 'ripcloth'));
        if (r) A.push(['Rip into rags', () => g.craft(r, it.uid)]);
      }
      if (d.t === 'gun' && it.m > 0) A.push(['Unload', () => { g.mp.op({ t: 'unload', uid: it.uid }); P.add(Object.assign({ id: d.ammo, q: it.m, uid: Math.floor(Math.random() * 1e9) + 1e6 })); it.m = 0; this.refresh(); }]);
      A.push(['Drop', () => { const c = this.cont && !this.cont.noPut ? this.cont : g.groundContainer(); if (c.mp && !c.ground) g.mp.put(c, it, 1e9); else g.mp.drop(it); const m = P.remove(it, 1e9); putInto(c.items, m); c.changed = true; g.containerClosed(c); g.view.setWeapon(P.weapon); g.audio.play('drop'); this.refresh(); }]);
    } else { A.push(['Take', () => this.move(it, 'loot', 1e9)]); if (it.q > 1) A.push(['Take one', () => this.move(it, 'loot', 1)]); }
    this.context(d.n, A, x, y);
  }

  context(title, items, x, y) {
    const el = $('ctx');
    el.innerHTML = '';
    const h = document.createElement('div'); h.className = 'hd'; h.textContent = title; el.appendChild(h);
    for (const [label, fn] of items) {
      const d = document.createElement('div'); d.textContent = label;
      d.onclick = () => { this.hideCtx(); this.game.audio.play('ui'); fn(); if (this.ctxWorld && !this.win) this.relock(); this.ctxWorld = false; };
      el.appendChild(d);
    }
    el.classList.remove('hidden');
    const r = el.getBoundingClientRect();
    el.style.left = Math.min(x, innerWidth - r.width - 8) + 'px'; el.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  }
  hideCtx() { $('ctx').classList.add('hidden'); }

  // world context menu (G): unlocks the pointer and lists actions
  worldMenu(title, items) {
    if (!items.length) return;
    if (this.game.opts.auto) { items[0][1](); return; }
    this.ctxWorld = true;
    if (document.pointerLockElement) document.exitPointerLock();
    this.context(title, items.concat([['Cancel', () => {}]]), innerWidth / 2 - 80, innerHeight / 2 + 20);
  }

  showTip(it, e) {
    const d = ITEMS[it.id], g = this.game, L = [];
    if (d.t === 'melee') { L.push(`Damage ${d.dmg[0]}–${d.dmg[1]} · reach ${d.range} m · ${d.swing}s swing`); L.push(`Condition ${Math.round(it.c / d.dur * 100)}%`); if (d.pry) L.push('Pries doors'); if (d.chop) L.push('Chops doors'); if (d.stab) L.push('Silent kill from behind'); }
    if (d.t === 'gun') { L.push(`Damage ${d.dmg[0]}–${d.dmg[1]}${d.pellets ? ' ×' + d.pellets : ''} · ${ITEMS[d.ammo].n}`); L.push(`Heard up to ${d.noise * 4} m away`); }
    if (d.hunger) L.push(`Hunger −${d.hunger}`);
    if (d.thirst) L.push(d.thirst < 0 ? `Thirst −${-d.thirst}` : `Makes you thirsty (+${d.thirst})`);
    if (d.fresh && it.b !== undefined) { const left = d.fresh - (g.time.day - it.b); L.push(left <= 0 ? 'Rotten' : `Keeps ${left} more day${left === 1 ? '' : 's'}`); }
    if (d.warm) L.push(`Warmth +${d.warm} °C`);
    if (d.t === 'wear' && d.zones) L.push(`Protects ${d.zones.join(', ')}: scratch ${d.ps}% · bite ${d.pb}%`);
    if (d.cap) L.push(`+${d.cap} kg carrying capacity`);
    if (d.skill && d.xp) L.push(`Teaches ${SKILLS[d.skill]}` + (g.player.read[it.id] ? ' (already read)' : ''));
    if (d.opener && d.t === 'food') L.push('Needs a can opener or knife');
    $('tip').innerHTML = `<b>${d.ic} ${d.n}</b>${d.d ? `<i>${d.d}</i>` : ''}${L.map((l) => `<u>${l}</u>`).join('')}`;
    $('tip').classList.remove('hidden');
    this.moveTip(e);
  }
  moveTip(e) { const t = $('tip'), r = t.getBoundingClientRect(); t.style.left = Math.min(e.clientX + 16, innerWidth - r.width - 8) + 'px'; t.style.top = Math.min(e.clientY + 14, innerHeight - r.height - 8) + 'px'; }

  refresh() { if (this.win === 'inv') this.renderInv(); else if (this.win === 'health') this.renderChar(); else if (this.win === 'craft') this.renderCraft(); }

  // ------------------------------------------------------------------ character
  renderChar() {
    const g = this.game, P = g.player, el = $('char-body');
    document.querySelectorAll('#win-char .tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === this.tab));
    if (this.tab === 'health') {
      const hp = P.hp, cond = hp >= 92 ? 'Healthy' : hp >= 70 ? 'Minor damage' : hp >= 45 ? 'Injured' : hp >= 20 ? 'Severely injured' : 'Critical';
      let h = `<div class="cond">${cond}<small>${P.bleeding > 0 ? 'bleeding' : P.pain > 30 ? 'in pain' : ''}</small></div>`;
      h += `<div class="zone"><span class="zn">Body heat</span><div class="zi"><span>${(P.body ?? 37).toFixed(1)} °C · feels like ${Math.round(P.felt ?? 20)} °C${P.wet > 25 ? ' · clothes wet' : ''}</span></div></div>`;
      for (const z of ZONES) {
        const js = P.inj.filter((j) => j.zone === z);
        h += `<div class="zone"><span class="zn">${z === 'arms' ? 'Arms' : z === 'hands' ? 'Hands' : z === 'legs' ? 'Legs' : z === 'feet' ? 'Feet' : ZONE_NAMES[z]}</span><div class="zi">`;
        if (!js.length) h += '<span class="ok">—</span>';
        js.forEach((j) => {
          const i = P.inj.indexOf(j), I = INJ[j.type];
          const st = [];
          if (j.band) st.push(j.dirty > 0.7 ? 'dirty bandage' : 'bandaged'); else if (j.bleed > 0.05) st.push('bleeding');
          if (j.wi) st.push('infected'); if (j.clean) st.push('disinfected'); if (j.stitched) st.push('stitched');
          h += `<div class="inj"><span><span class="t${j.band ? ' b' : ''}">${j.side}${I.n}</span> <small>${st.join(', ')}</small></span><span>`;
          if (!j.band) h += `<button data-i="${i}" data-a="bandage">Bandage</button>`; else h += `<button data-i="${i}" data-a="unband">Remove</button>`;
          if (!j.clean && !j.band) h += `<button data-i="${i}" data-a="clean">Disinfect</button>`;
          if ((j.type === 'laceration' || j.type === 'deep' || j.type === 'bite') && !j.stitched && !j.band) h += `<button data-i="${i}" data-a="stitch">Stitch</button>`;
          h += '</span></div>';
        });
        h += '</div></div>';
      }
      h += `<div class="kv" style="margin-top:12px"><span>Bandages</span><span>${P.count('bandage')} sterile · ${P.count('rag')} ripped sheet</span><span>Disinfectant</span><span>${P.count('disinfectant:u') + P.count('vodka:u')} uses</span></div>`;
      el.innerHTML = h;
      el.querySelectorAll('button').forEach((b) => (b.onclick = () => { const j = P.inj[+b.dataset.i]; if (j) { P.treat(j, b.dataset.a); this.close(); } }));
    } else if (this.tab === 'skills') {
      let h = '';
      for (const k in SKILLS) {
        const s = P.skills[k], nx = XP_LEVELS[Math.min(10, s.lv + 1)], cur = XP_LEVELS[s.lv], p = s.lv >= 10 ? 0 : clamp((s.xp - cur) / (nx - cur) * 100, 0, 100);
        let pips = '';
        for (let i = 0; i < 10; i++) pips += i < s.lv ? '<i class="on"></i>' : i === s.lv ? `<i class="part" style="--p:${p}%"></i>` : '<i></i>';
        h += `<div class="skill"><span>${SKILLS[k]}</span><div class="pips">${pips}</div><span>${s.lv}</span></div>`;
      }
      el.innerHTML = h;
    } else {
      const occ = OCCUPATIONS.find((o) => o.id === P.occ), t = g.time;
      const prot = ZONES.map((z) => `${z} ${Math.round(P.protection(z, true) * 100)}%`).join(' · ');
      el.innerHTML = `<div class="kv"><span>Before the outbreak</span><span>${occ ? occ.n : ''}</span><span>Survived</span><span>${t.day} day${t.day === 1 ? '' : 's'}, ${Math.floor(t.hour)} hours</span><span>Date</span><span>${dateStr(t.day)}</span>
        <span>Infected destroyed</span><span>${P.kills}</span><span>Carrying</span><span>${P.weight().toFixed(1)} / ${P.capacity().toFixed(0)} kg</span>
        <span>Bite protection</span><span>${prot}</span><span>Electricity</span><span>${g.powerOn() ? 'still on' : 'off'}</span><span>Tap water</span><span>${g.waterOn() ? 'still running' : 'off'}</span></div>`;
    }
  }

  // ------------------------------------------------------------------ crafting
  renderCraft() {
    const g = this.game, P = g.player, el = $('list-craft');
    const heat = g.heatNearby();
    $('heatnote').textContent = heat ? `Heat source: ${heat}` : 'No stove or fire nearby';
    el.innerHTML = '';
    for (const r of RECIPES) {
      const miss = [];
      const parts = r.needs.map(([id, q, label]) => { const have = P.count(id), nm = label || ITEMS[id.replace(':u', '')].n + (id.endsWith(':u') ? ' (uses)' : ''); const ok = have >= q; if (!ok) miss.push(nm); return `<span class="${ok ? '' : 'miss'}">${q}× ${nm}</span>`; });
      for (const t of r.tools || []) { const ok = P.has(t), nm = t.split('|').map((x) => ITEMS[x].n).join(' or '); if (!ok) miss.push(nm); parts.push(`<span class="${ok ? '' : 'miss'}">tool: ${nm}</span>`); }
      if (r.heat) { if (!heat) miss.push('heat'); parts.push(`<span class="${heat ? '' : 'miss'}">needs heat</span>`); }
      const d = document.createElement('div');
      d.className = 'recipe' + (miss.length ? ' no' : '');
      d.innerHTML = `<b>${r.n}</b><small>${parts.join(' · ')} → ${r.out.map(([id, q]) => `${q}× ${ITEMS[id].n}`).join(', ')}</small>`;
      if (!miss.length) d.onclick = () => { this.close(); g.craft(r); };
      el.appendChild(d);
    }
  }

  // ------------------------------------------------------------------ map
  async openMap() {
    const g = this.game;
    if (!g.overview) { try { g.overview = await (await fetch('overview.json')).json(); } catch (e) { g.overview = { roads: [], rails: [], water: [], green: [], labels: [], metro: [], streets: [] }; } }
    this.drawMap();
  }

  drawMap() {
    const g = this.game, ov = g.overview, cv = $('mapc');
    if (!ov || this.win !== 'map') return;
    const W = cv.clientWidth, H = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
    if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
    const c = cv.getContext('2d'), m = this.map, s = m.s;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = '#211e1a'; c.fillRect(0, 0, W, H);
    const X = (x) => (x - m.cx) * s + W / 2, Z = (z) => (z - m.cz) * s + H / 2;
    const x0 = m.cx - W / 2 / s, x1 = m.cx + W / 2 / s, z0 = m.cz - H / 2 / s, z1 = m.cz + H / 2 / s;
    const poly = (p, fill) => { let vis = false; c.beginPath(); for (let i = 0; i < p.length; i += 2) { if (p[i] > x0 && p[i] < x1 && p[i + 1] > z0 && p[i + 1] < z1) vis = true; if (i) c.lineTo(X(p[i]), Z(p[i + 1])); else c.moveTo(X(p[i]), Z(p[i + 1])); } if (vis || p.length > 60) { c.closePath(); c.fillStyle = fill; c.fill(); } };
    // playable area
    const b = g.world.meta.boundary;
    c.beginPath(); for (let i = 0; i < b.length; i += 2) { if (i) c.lineTo(X(b[i]), Z(b[i + 1])); else c.moveTo(X(b[i]), Z(b[i + 1])); } c.closePath(); c.fillStyle = '#2f2b25'; c.fill();
    for (const p of ov.green) poly(p, '#33432c');
    for (const p of ov.water) poly(p, '#2c5a66');
    const line = (p) => { c.beginPath(); let vis = false; for (let i = 0; i < p.length; i += 2) { if (p[i] > x0 - 300 && p[i] < x1 + 300 && p[i + 1] > z0 - 300 && p[i + 1] < z1 + 300) vis = true; if (i) c.lineTo(X(p[i]), Z(p[i + 1])); else c.moveTo(X(p[i]), Z(p[i + 1])); } if (vis) c.stroke(); };
    c.lineCap = 'round'; c.lineJoin = 'round';
    c.strokeStyle = '#6a6258'; c.lineWidth = 1; c.setLineDash([5, 4]); for (const p of ov.rails) line(p); c.setLineDash([]);
    const RW = [3.2, 2.6, 1.8, 1.1], RC = ['#d6b25a', '#c9c0ac', '#9d9585', '#756e62'];
    for (let cls = 3; cls >= 0; cls--) { if (cls === 3 && s < 0.05) continue; c.strokeStyle = RC[cls]; c.lineWidth = Math.max(0.6, RW[cls] * Math.min(2.2, 0.5 + s * 6)); for (const r of ov.roads) if (r[0] === cls) line(r[1]); }
    c.strokeStyle = '#8c8c8c'; c.lineWidth = Math.max(2, 46 * s); for (const r of ov.roads) if (r[0] === 9) line(r[1]);
    // nearby buildings at high zoom
    if (s > 0.55) for (const t of g.world.nearTiles) if (t.nd) for (const bl of t.nd.buildings) { if (bl.maxx < x0 || bl.minx > x1 || bl.maxz < z0 || bl.minz > z1) continue; poly(bl.pts, bl.k > 1 ? '#6a5c48' : '#4d463c'); }
    // quarantine line
    c.strokeStyle = '#c2452d'; c.lineWidth = 2; c.setLineDash([10, 6]); c.beginPath(); for (let i = 0; i < b.length; i += 2) { if (i) c.lineTo(X(b[i]), Z(b[i + 1])); else c.moveTo(X(b[i]), Z(b[i + 1])); } c.closePath(); c.stroke(); c.setLineDash([]);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    const used = [];
    const text = (t, x, z, font, col, halo = '#15130f', force) => {
      c.font = font;
      const px = X(x), pz = Z(z), w = c.measureText(t).width / 2 + 4;
      if (!force) { for (const u of used) if (Math.abs(u[0] - px) < u[2] + w && Math.abs(u[1] - pz) < 13) return; }
      used.push([px, pz, w]);
      c.lineWidth = 3; c.strokeStyle = halo; c.strokeText(t, px, pz); c.fillStyle = col; c.fillText(t, px, pz);
    };
    if (s > 0.28) for (const st of ov.streets) if (st[0] > x0 && st[0] < x1 && st[1] > z0 && st[1] < z1) text(st[2], st[0], st[1], '11px system-ui', '#b8ae98');
    for (const l of ov.labels) { if (l[0] < x0 || l[0] > x1 || l[1] < z0 || l[1] > z1) continue; if (l[3] ? s < 0.5 : s > 0.2) text(l[2], l[0], l[1], l[3] ? '600 13px Georgia' : '11px system-ui', l[3] ? '#e9dfcb' : '#8f8674'); }
    if (s > 0.12) for (const st of ov.metro) { c.fillStyle = '#c8102e'; c.beginPath(); c.arc(X(st[0]), Z(st[1]), 5, 0, 6.3); c.fill(); c.fillStyle = '#fff'; c.font = '700 8px system-ui'; c.fillText('M', X(st[0]), Z(st[1]) + 0.5); }
    for (const lm of g.world.meta.landmarks) { const x = X(lm.x), z = Z(lm.z); if (x < -50 || x > W + 50 || z < -20 || z > H + 20) continue; c.fillStyle = '#37b0bd'; c.beginPath(); c.moveTo(x, z - 6); c.lineTo(x + 5, z); c.lineTo(x, z + 6); c.lineTo(x - 5, z); c.fill(); if (s > 0.045) text(lm.name, lm.x, lm.z + 13 / s, '600 12px Georgia', '#8fe0ea'); }
    text('QUARANTINE LINE', b[0], b[1] - 20 / s, '600 11px system-ui', '#e0705a');
    const hm = g.state.home;
    if (hm) { c.fillStyle = '#cfa44c'; c.fillRect(X(hm.x) - 5, Z(hm.z) - 5, 10, 10); text('Home', hm.x, hm.z + 14 / s, '600 12px Georgia', '#cfa44c'); }
    for (const car of g.vehicles.list) if (car.dirty && !car.wreck) { c.fillStyle = '#e9dfcb'; c.fillRect(X(car.x) - 3, Z(car.z) - 2, 6, 4); }
    // player
    const P = g.player; c.save(); c.translate(X(P.pos.x), Z(P.pos.z)); c.rotate(-P.yaw);
    c.fillStyle = '#fff'; c.strokeStyle = '#000'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(0, -10); c.lineTo(7, 8); c.lineTo(0, 4); c.lineTo(-7, 8); c.closePath(); c.fill(); c.stroke(); c.restore();
    // scale bar
    const km = s > 0.3 ? 100 : s > 0.08 ? 500 : 2000;
    c.fillStyle = '#e9dfcb'; c.fillRect(W - 30 - km * s, H - 26, km * s, 3); c.font = '11px system-ui'; c.textAlign = 'right'; c.fillText(km >= 1000 ? km / 1000 + ' km' : km + ' m', W - 30, H - 36);
  }

  // ------------------------------------------------------------------ HUD
  log(text, cls) {
    const el = $('log'), d = document.createElement('div');
    d.className = cls || ''; d.textContent = text; el.appendChild(d);
    this.logs.push({ d, t: cls === 'radio' ? 14 : 7 });
    while (this.logs.length > 7) { const o = this.logs.shift(); o.d.remove(); }
  }
  flash(a) { this.flashA = Math.max(this.flashA, a); }
  banner(title, sub) { $('btitle').textContent = title; $('bsub').textContent = sub || ''; $('banner').classList.add('on'); this.bannerT = 5; }
  showNote(t, x) { $('note-t').textContent = t; $('note-x').textContent = x; $('note').classList.remove('hidden'); if (document.pointerLockElement) document.exitPointerLock(); }

  update(dt) {
    const g = this.game, P = g.player;
    for (let i = this.logs.length - 1; i >= 0; i--) { const o = this.logs[i]; o.t -= dt; if (o.t < 1) o.d.style.opacity = Math.max(0, o.t); if (o.t <= 0) { o.d.remove(); this.logs.splice(i, 1); } }
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) $('banner').classList.remove('on'); }
    this.flashA = Math.max(0, this.flashA - dt * 1.4);
    const low = P.hp < 35 ? (35 - P.hp) / 35 * 0.5 * (0.7 + 0.3 * Math.sin(g.clock * 3)) : 0;
    $('dmg').style.opacity = Math.max(this.flashA, low).toFixed(3);
    // action bar every frame (smooth)
    const a = P.action;
    $('action').classList.toggle('on', !!a);
    if (a) { $('aname').textContent = a.name; $('abar').firstElementChild.style.width = clamp(a.t / a.dur * 100, 0, 100) + '%'; }
    this.updateCompass();
    this.updateFocus(dt);
    this.hudT -= dt;
    if (this.hudT > 0) return;
    this.hudT = 0.12;
    const t = g.time;
    const E = g.env || {}; $('ctime').textContent = fmtTime(t.hour); $('cday').textContent = `Day ${t.day + 1} · ${dateStr(t.day, E.dpm || 10)}`; if ($('ctemp')) $('ctemp').textContent = E.temp === undefined ? '' : tempStr(E.temp);
    $('bhp').firstElementChild.style.width = clamp(P.hp, 0, 100) + '%'; $('bend').firstElementChild.style.width = clamp(P.endur, 0, 100) + '%';
    $('cross').className = P.aiming ? 'aim' : (P.target && !P.vehicle && this.locked() ? 'hot' : '');
    $('cross').style.display = this.locked() && !P.vehicle ? '' : 'none';
    // weapon
    const w = P.weapon, d = w && ITEMS[w.id];
    $('wname').textContent = d ? d.n : (P.vehicle ? '' : 'Bare hands');
    $('wammo').textContent = d && d.t === 'gun' ? `${w.m} / ${P.count(d.ammo)}` : '';
    $('wcond').style.display = d && d.dur ? '' : 'none';
    if (d && d.dur) { $('wcond').firstElementChild.style.width = clamp(w.c / d.dur * 100, 0, 100) + '%'; $('wcond').firstElementChild.style.background = w.c / d.dur < 0.25 ? '#d2533a' : ''; }
    // car
    const car = P.vehicle;
    $('car').classList.toggle('hidden', !car); $('vitals').style.opacity = car ? 0.6 : 1;
    if (car) { $('cspeed').textContent = Math.round(Math.abs(car.speed) * 3.6); $('cfuel').firstElementChild.style.width = clamp(car.fuel / car.type.tank * 100, 0, 100) + '%'; $('cinfo').textContent = `fuel ${car.fuel.toFixed(0)} L · engine ${car.hp.toFixed(0)}% ${car.on ? '' : '· off'}`; }
    $('prompt').innerHTML = this.locked() ? (g.promptHtml || '') : '';
    this.slowT -= 0.12;
    if (this.slowT <= 0) { this.slowT = 0.6; this.updateMoodles(); this.updatePlace(); if (this.dirty) { this.dirty = false; this.refresh(); } }
  }

  updateMoodles() {
    const g = this.game, P = g.player, M = [];
    const lvl = (v, a, b, c, d2) => (v >= d2 ? 4 : v >= c ? 3 : v >= b ? 2 : v >= a ? 1 : 0);
    const add = (ic, names, l, good) => { if (l > 0) M.push(`<div class="moodle l${l}${good ? ' good' : ''}"><b>${names[l - 1]}</b><i>${ic}</i></div>`); };
    add('🩸', ['Bleeding', 'Bleeding', 'Heavy bleeding', 'Bleeding out'], lvl(P.bleeding, 0.05, 0.6, 1.5, 2.6));
    add('🍽️', ['Peckish', 'Hungry', 'Very hungry', 'Starving'], lvl(P.hunger, 25, 45, 70, 90));
    add('💧', ['Thirsty', 'Parched', 'Dehydrated', 'Dying of thirst'], lvl(P.thirst, 25, 45, 70, 90));
    add('😴', ['Drowsy', 'Tired', 'Very tired', 'Exhausted'], lvl(P.fatigue, 50, 68, 82, 94));
    add('🫁', ['Winded', 'Out of breath', 'Exhausted', 'Spent'], lvl(100 - P.endur, 50, 72, 88, 97));
    add('😱', ['Uneasy', 'Anxious', 'Panicking', 'Terrified'], lvl(P.panic, 15, 40, 65, 88));
    add('⚡', ['Sore', 'Pain', 'Severe pain', 'Agony'], lvl(P.pain, 10, 30, 55, 80));
    const inf = P.infected ? P.infT / P.infLen : 0;
    add('🤢', ['Queasy', 'Nauseous', 'Feverish', 'Burning up'], Math.max(lvl(P.sick, 20, 45, 65, 85), lvl(inf, 0.2, 0.4, 0.6, 0.82)));
    if (P.inj.some((j) => j.wi)) add('🦠', ['Infected wound'], 1);
    const over = P.weight() / P.capacity();
    add('🎒', ['Heavy load', 'Overloaded', 'Badly overloaded', 'Crushed'], lvl(over, 1.0001, 1.25, 1.5, 1.8));
    add('🍶', ['Tipsy', 'Drunk', 'Very drunk', 'Wasted'], lvl(P.drunk, 15, 35, 60, 85));
    add('☔', ['Damp', 'Wet', 'Soaked', 'Drenched'], lvl(P.wet, 25, 50, 75, 95));
    add('🥶', ['Chilly', 'Cold', 'Freezing', 'Hypothermia'], Math.max(lvl(37 - (P.body ?? 37), 0.4, 1, 1.8, 2.2), P.felt < 8 && P.body > 36.6 ? 1 : 0));
    add('🥵', ['Warm', 'Hot', 'Overheating', 'Heatstroke'], lvl(P.felt ?? 20, 30, 34, 38, 44));
    // wounds that need care, fractures, low health: shown as well, with what to do about them
    const open = P.inj.filter((j) => !j.band && j.type !== 'fracture'), dirty = P.inj.filter((j) => j.band && j.dirty > 0.7), frac = P.inj.some((j) => j.type === 'fracture');
    if (open.length) add('🩹', ['Open wound', 'Open wounds', 'Many wounds'], Math.min(3, open.length));
    if (dirty.length) add('🧻', ['Dirty bandage'], 1);
    if (frac) add('🦴', ['Fracture'], 2);
    const hp = P.hp ?? 100;
    add('❤️', ['Hurt', 'Badly hurt', 'Critical', 'Dying'], lvl(100 - hp, 25, 50, 70, 85));
    // a hint: which key opens the health screen and what to do first
    const fix = P.bleeding > 0.05 ? (P.count('bandage') || P.count('rag') ? 'bandage the bleeding wound' : 'find a bandage or rip a sheet or spare clothes into rags')
      : P.inj.some((j) => j.wi) ? (P.count('antibiotics') ? 'take antibiotics, clean the wound' : 'disinfect the wound, find antibiotics')
      : dirty.length ? 'change the dirty bandage'
      : open.some((j) => !j.clean && j.type !== 'scratch') ? 'disinfect and bandage the wound'
      : frac ? 'rest: a fracture heals with time'
      : P.pain >= 30 ? (P.count('painkillers') ? 'take painkillers' : 'rest, find painkillers')
      : hp < 75 ? 'eat, drink and rest to heal' : '';
    if (fix) M.push(`<div class="mhint"><kbd>H</kbd> Health — ${fix}</div>`);
    if (P.crouch) M.push('<div class="moodle good l1"><b>Sneaking</b><i>🤫</i></div>');
    $('moodles').innerHTML = M.join('');
  }

  updatePlace() {
    const g = this.game, P = g.player, ov = g.overview;
    let place = '';
    const b = P.indoor;
    if (ov) {
      let bd = 1e9;
      for (const l of ov.labels) { const d = Math.hypot(l[0] - P.pos.x, l[1] - P.pos.z) * (l[3] ? 0.5 : 1); if (d < bd) { bd = d; place = l[2]; } }
    }
    $('place').textContent = b ? (b.name || KIND_NAMES[b.k] || 'Building') + (place ? ' · ' + place : '') : place;
    $('street').textContent = b ? '' : g.world.streetAt(P.pos.x, P.pos.z);
    g.checkLandmark();
  }

  updateCompass() {
    const g = this.game, P = g.player, tr = $('ctrack');
    if (!this.cmarks) {
      this.cmarks = [];
      const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
      for (let i = 0; i < 8; i++) { const sp = document.createElement('span'); sp.textContent = names[i]; if (i % 2 === 0) sp.className = 'c'; tr.appendChild(sp); this.cmarks.push({ el: sp, ang: i * Math.PI / 4 }); }
      this.clm = [];
      for (let i = 0; i < 4; i++) { const sp = document.createElement('span'); sp.className = i === 3 ? 'lm home' : 'lm'; tr.appendChild(sp); this.clm.push(sp); }
    }
    const head = -P.yaw, PX = 150;   // px per radian
    const put = (el, ang) => { let d = ang - head; d = Math.atan2(Math.sin(d), Math.cos(d)); el.style.left = (210 + d * PX) + 'px'; el.style.display = Math.abs(d) < 1.5 ? '' : 'none'; };
    for (const m of this.cmarks) put(m.el, m.ang);
    this.cT = (this.cT || 0) - 1;
    if (this.cT <= 0) {
      this.cT = 30;
      const L = g.world.meta ? g.world.meta.landmarks.map((l) => ({ l, d: Math.hypot(l.x - P.pos.x, l.z - P.pos.z) })).filter((o) => o.d > o.l.r && o.d < 3500).sort((a, b2) => a.d - b2.d).slice(0, 3) : [];
      this.cl = L;
    }
    for (let i = 0; i < 3; i++) { const o = this.cl && this.cl[i], el = this.clm[i]; if (!o) { el.style.display = 'none'; continue; } el.textContent = '◆ ' + o.l.name.split(' ').slice(0, 2).join(' '); put(el, Math.atan2(o.l.x - P.pos.x, -(o.l.z - P.pos.z))); }
    const hm = g.state.home, he = this.clm[3];
    if (hm && Math.hypot(hm.x - P.pos.x, hm.z - P.pos.z) > 25) { he.textContent = '■ Home'; put(he, Math.atan2(hm.x - P.pos.x, -(hm.z - P.pos.z))); } else he.style.display = 'none';
  }

  // ------------------------------------------------------------------ menus
  showMenu(name) {
    this.menu = name;
    const m = $('menu');
    m.classList.toggle('hidden', !name);
    m.classList.toggle('ingame', name === 'pause' || name === 'dead' || (this.back === 'pause' && (name === 'help' || name === 'settings')));
    for (const p of ['main', 'new', 'settings', 'help', 'pause', 'dead', 'load']) $('menu-' + p).classList.toggle('hidden', p !== name);
    $('hud').classList.toggle('hidden', !!name && name !== 'pause' && name !== 'dead' && this.back !== 'pause');
    if (name === 'main') { $('m-continue').classList.toggle('hidden', !this.game.hasSave()); this.back = null; }
    if (name === 'load') $('load-tip').textContent = TIPS[Math.floor(Math.random() * TIPS.length)];
    if (name && document.pointerLockElement) document.exitPointerLock();
  }

  buildNew() {
    const g = this.game, sp = $('spawns'), oc = $('occs');
    sp.innerHTML = ''; oc.innerHTML = '';
    g.world.meta.spawns.forEach((s, i) => {
      const d = document.createElement('div'); d.className = 'card' + (i === this.sel.spawn ? ' on' : '');
      d.innerHTML = `<b>${s.name}</b><small>${s.desc}</small>`;
      d.onclick = () => { this.sel.spawn = i; this.click(); this.buildNew(); };
      sp.appendChild(d);
    });
    OCCUPATIONS.forEach((o) => {
      const d = document.createElement('div'); d.className = 'card' + (o.id === this.sel.occ ? ' on' : '');
      const sk = Object.keys(o.skills).map((k) => `${SKILLS[k]} +${o.skills[k]}`).join(', ');
      d.innerHTML = `<b>${o.n}</b><small>${o.d}${sk ? '<br><span style="color:#37b0bd">' + sk + '</span>' : ''}</small>`;
      d.onclick = () => { this.sel.occ = o.id; this.click(); this.buildNew(); };
      oc.appendChild(d);
    });
  }

  loading(p, text) { $('load-bar').style.width = Math.round(p * 100) + '%'; if (text) $('load-t').textContent = text; }
  // no game server (or no answer): the game is multiplayer only, so say why and offer to try again
  failed(text) { this.showMenu('load'); this.loading(0, text); $('load-tip').textContent = 'The game runs on its server: check that it is running and reachable, then try again.'; $('load-retry').classList.remove('hidden'); $('load-retry').onclick = () => location.reload(); }
  death(text) { $('dead-text').innerHTML = text; this.showMenu('dead'); }
  sleep(on, text) { $('fade').classList.toggle('on', on); $('sleepui').classList.toggle('hidden', !on); if (text) $('sleept').textContent = text; }
}

function putInto(arr, it) {
  const d = ITEMS[it.id];
  if (d.uses === undefined && !d.dur && d.t !== 'gun') { const prev = arr.find((o) => o.id === it.id && o.b === it.b); if (prev) { prev.q += it.q; return; } }
  arr.push(it);
}
export { putInto };
