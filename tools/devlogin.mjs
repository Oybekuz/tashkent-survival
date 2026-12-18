// Dev account on a local game server: node tools/devlogin.mjs [port]  prints a session ({token, name}) for localStorage
// 'tashkent.session'. The login lives in data/dev-account.json (not in git); the account is made on first use.
import fs from 'node:fs';
import crypto from 'node:crypto';
const FILE = new URL('../data/dev-account.json', import.meta.url).pathname;
export async function devSession(port = 8080) {
  let acc = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : null;
  if (!acc) { acc = { name: 'dev_' + crypto.randomBytes(3).toString('hex'), password: crypto.randomBytes(12).toString('base64url') }; fs.writeFileSync(FILE, JSON.stringify(acc) + '\n', { mode: 0o600 }); }
  const post = (what) => fetch(`http://localhost:${port}/api/${what}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(acc) });
  let r = await post('login');
  if (!r.ok) r = await post('register');
  if (!r.ok) throw new Error('dev login failed: ' + (await r.text()));
  return r.json();
}
if (import.meta.url === `file://${process.argv[1]}`) { const s = await devSession(+(process.argv[2] || 8080)); console.log('logged in as', s.name); }
