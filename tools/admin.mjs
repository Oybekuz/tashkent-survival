// Server admin from the command line, on the machine that runs the server (server/admin.go):
//   node tools/admin.mjs players                    who is online
//   node tools/admin.mjs accounts [part of a name]  accounts (newest first), with bans
//   node tools/admin.mjs kick <name> [reason]       drop a player's connection
//   node tools/admin.mjs ban <name> [reason]        the account can no longer log in;  unban <name>
//   node tools/admin.mjs password <name> <new>      set a new password (a player who forgot theirs)
//   node tools/admin.mjs say <text ...>             a server line in everyone's chat
//   node tools/admin.mjs backup                     back the database up now (data/backups/)
// ADMIN=127.0.0.1:9080 (default: the game port in PORT, else 8080, + 1000); TOKEN_FILE=data/admin-token (next to the database).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const addr = process.env.ADMIN || `127.0.0.1:${+(process.env.PORT || 8080) + 1000}`;
const tokFile = process.env.TOKEN_FILE || path.join(ROOT, 'data', 'admin-token');
const [cmd, ...a] = process.argv.slice(2);
const usage = () => { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n')); process.exit(2); };
if (!cmd) usage();
let token; try { token = fs.readFileSync(tokFile, 'utf8').trim(); } catch (e) { console.log(`No admin token in ${tokFile}: start the server once (it makes one), or set TOKEN_FILE.`); process.exit(2); }
async function call(p, body) {
  let r; try { r = await fetch(`http://${addr}${p}`, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); }
  catch (e) { console.log(`The server's admin interface does not answer at ${addr} (is the server running? ADMIN=host:port).`); process.exit(1); }
  const d = await r.json().catch(() => ({})); if (!r.ok) { console.log('Refused: ' + (d.error || r.status)); process.exit(1); } return d;
}
const need = (n) => { if (a.length < n) usage(); };
switch (cmd) {
  case 'players': { const l = await call('/players'); console.log(l.length ? l.map((p) => p.name).join('\n') : '(nobody online)'); break; }
  case 'accounts': { const l = await call('/accounts?q=' + encodeURIComponent(a[0] || '')); for (const u of l) console.log(`${u.name.padEnd(22)} ${u.created}${u.banned ? '   BANNED: ' + u.banned : ''}`); if (!l.length) console.log('(none)'); break; }
  case 'kick': need(1); console.log((await call('/kick', { name: a[0], reason: a.slice(1).join(' ') })).kicked ? 'kicked' : 'not online'); break;
  case 'ban': need(1); console.log('banned ' + (await call('/ban', { name: a[0], reason: a.slice(1).join(' ') })).banned); break;
  case 'unban': need(1); console.log('unbanned ' + (await call('/unban', { name: a[0] })).unbanned); break;
  case 'password': need(2); console.log('new password set for ' + (await call('/password', { name: a[0], password: a[1] })).password); break;
  case 'say': need(1); await call('/say', { text: a.join(' ') }); console.log('said'); break;
  case 'backup': console.log('backup: ' + (await call('/backup', {})).file); break;
  default: usage();
}
