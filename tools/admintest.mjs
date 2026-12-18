// The admin interface (server/admin.go, tools/admin.mjs) against a test server:
//   node tools/admintest.mjs <base=http://localhost:8090> <server data dir=data/test>
// A new account logs in; the admin sees it online, says a line (it arrives in chat), kicks it (the kick arrives), bans it
// (login refused, the old session no longer opens the game), unbans it, sets a new password (the old one fails, the new one
// works), lists it among the accounts and makes a backup (a database file appears). A wrong token is refused.
import fs from 'node:fs';
import path from 'node:path';
const base = process.argv[2] || 'http://localhost:8090', dir = process.argv[3] || 'data/test';
const port = +new URL(base).port, admin = `http://127.0.0.1:${port + 1000}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (what, ok, info) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${info !== undefined ? '  ' + JSON.stringify(info) : ''}`); if (!ok) fails++; };
const until = async (f, ms = 5000) => { for (let t = 0; t < ms; t += 100) { if (f()) return true; await wait(100); } return false; };
const token = fs.readFileSync(path.join(dir, 'admin-token'), 'utf8').trim();
const call = async (p, body, tok = token) => { const r = await fetch(admin + p, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + tok }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, d: await r.json().catch(() => ({})) }; };
const api = async (ep, name, password) => { const r = await fetch(`${base}/api/${ep}`, { method: 'POST', body: JSON.stringify({ name, password }) }); return { status: r.status, d: await r.json().catch(() => ({})) }; };
function connect(tok) {
  return new Promise((res) => {
    const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws?token=${encodeURIComponent(tok)}`);
    const S = { ws, msgs: [], open: false };
    ws.onmessage = (e) => { if (typeof e.data === 'string') { const m = JSON.parse(e.data); S.msgs.push(m); if (m.t === 'welcome') { S.open = true; res(S); } } };
    ws.onerror = () => res(S); ws.onclose = () => { S.closed = true; res(S); };
  });
}

const name = 'adm_' + Date.now().toString(36).slice(-6);
check('a wrong admin token is refused', (await call('/players', null, 'nope')).status === 401);
const reg = await api('register', name, 'secret123');
let S = await connect(reg.d.token);
check('the player is in', S.open);
await wait(500);
check('the admin sees them online', (await call('/players')).d.some((p) => p.name === name));
await call('/say', { text: 'restart in 5 minutes' });
check('a server line arrives in chat', await until(() => S.msgs.some((m) => m.t === 'chat' && /restart in 5 minutes/.test(m.text))));
check('kick', (await call('/kick', { name, reason: 'test kick' })).d.kicked === true);
check('the kick arrives with its reason', await until(() => S.msgs.some((m) => m.t === 'kick' && m.reason === 'test kick')));
check('ban', (await call('/ban', { name, reason: 'testing' })).d.banned === name);
const lb = await api('login', name, 'secret123');
check('a banned account cannot log in', lb.status === 403 && /banned: testing/.test(lb.d.error), lb);
const S2 = await connect(reg.d.token);
check('nor open the game with an old session', !S2.open);
check('the ban shows in the accounts', (await call('/accounts?q=' + name)).d.some((u) => u.name === name && u.banned === 'testing'));
await call('/unban', { name });
check('unbanned: login works again', (await api('login', name, 'secret123')).status === 200);
check('new password', (await call('/password', { name, password: 'another1' })).d.password === name);
check('the old password fails', (await api('login', name, 'secret123')).status === 401);
check('the new password works', (await api('login', name, 'another1')).status === 200);
check('a password too short is refused', (await call('/password', { name, password: 'abc' })).status === 400);
const b = await call('/backup', {});
check('backup made', b.status === 200 && b.d.file && fs.existsSync(b.d.file) && fs.statSync(b.d.file).size > 4096, b.d);
if (b.d.file) fs.rmSync(b.d.file, { force: true });
try { S.ws.close(); } catch (e) { /* closed */ }
console.log(fails ? `${fails} FAILED` : 'admin: all passed');
process.exit(fails ? 1 : 0);
