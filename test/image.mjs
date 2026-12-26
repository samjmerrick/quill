// Starts a built image from docker-compose.yml with nothing in it, and uses it as its first owner would:
//   node test/image.mjs <image>
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const image = process.argv[2];
if (!image) { console.error('Usage: node test/image.mjs <image>'); process.exit(1); }
const PORT = process.env.TEST_PORT ?? '18090';
const BASE = `http://localhost:${PORT}`;
const PASSWORD = 'an invented password';
const dir = mkdtempSync(join(tmpdir(), 'quill-image-'));
const override = join(dir, 'image.yml');
writeFileSync(override, `services:\n  quill:\n    image: ${image}\n    pull_policy: never\n`);

let project = '';
const projects = [];
let env = {};
const use = (name, settings = {}) => { project = `quill-dev-smoke-${process.pid}-${name}`; env = settings; if (!projects.includes(project)) projects.push(project); };
const args = (...a) => ['compose', '-p', project, '-f', 'docker-compose.yml', '-f', override, ...a];
const options = () => ({ encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], cwd: join(import.meta.dirname, '..'), env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT, ...env } });
const compose = (...a) => execFileSync('docker', args(...a), options()).trim();
const attempt = (...a) => { const r = spawnSync('docker', args(...a), options()); return { status: r.status, out: r.stdout + r.stderr }; };
const container = () => compose('ps', '-aq', 'quill');
const inspect = (format) => execFileSync('docker', ['inspect', '-f', format, container()], { encoding: 'utf8' }).trim();
async function until(what, fn, seconds = 60) {
  for (const end = Date.now() + seconds * 1000; ;) {
    if (await Promise.resolve().then(fn).catch(() => false)) return;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}
const ready = () => until('it answers', async () => (await fetch(`${BASE}/healthz`)).ok);
const step = (text) => console.log(`ok  ${text}`);

const cookieIn = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('quill_session=')) ?? '';
const form = (path, fields, cookie = '') => fetch(BASE + path, { method: 'POST', redirect: 'manual', headers: { Origin: BASE, Cookie: cookie }, body: new URLSearchParams(fields) });
const H = { 'X-Quill-Format': /FORMAT = '(\d+)'/.exec(execFileSync('grep', ['-h', 'FORMAT = ', 'src/lib/sync.ts'], { encoding: 'utf8', cwd: join(import.meta.dirname, '..') }))[1] };
const api = (path, cookie, init = {}) => fetch(`${BASE}/api/${path}`, { ...init, headers: { Origin: BASE, Cookie: cookie, ...H, ...init.headers } });
const send = (path, cookie, body) => api(path, cookie, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const rows = async (collection, cookie) => (await (await api(`collections/${collection}/records`, cookie)).json()).items;

try {
  use('real', { ADMIN_UI: '1' });
  compose('up', '-d');
  await ready();
  assert.notEqual(compose('exec', '-T', 'quill', 'id', '-u'), '0');
  assert.match(await (await fetch(`${BASE}/`)).text(), /<title>Quill<\/title>/);
  assert.equal((await fetch(`${BASE}/assets/missing.js`)).status, 404);
  assert.equal((await fetch(`${BASE}/mcp`, { method: 'POST' })).status, 401);
  step('starts with an empty data folder, as a normal user');

  const code = /\s([A-Z0-9]{4}(?:-[A-Z0-9]{4})+)\s*$/m.exec(compose('logs', '--no-log-prefix', 'quill'))?.[1];
  assert.ok(code, 'a setup code in the log');
  const claim = (c) => form('/auth/setup', { code: c, email: 'owner@example.com', 'new-password': PASSWORD });
  assert.equal((await claim('AAAA-AAAA-AAAA')).status, 403);
  assert.equal((await claim(code)).status, 303);
  const cookie = cookieIn(await form('/auth/sign-in', { email: 'owner@example.com', password: PASSWORD }));
  const me = await (await fetch(`${BASE}/auth/me`, { headers: { Cookie: cookie } })).json();
  assert.equal(me.role, 'owner');
  step('is claimed with the code from the log, and signs its owner in');

  const note = { owner: me.id, workspace: '', doc: 'tree', device: 'd', data: 'AAAA', update: 'AAAA', key: 'tree' };
  assert.equal((await send('collections/quill_updates/records', cookie, note)).status, 200);
  const upload = new FormData();
  upload.set('owner', me.id); upload.set('name', 'photo.txt'); upload.set('file', new Blob(['an invented photo']), 'photo.txt');
  const file = await (await api('collections/quill_files/records', cookie, { method: 'POST', body: upload })).json();
  const photo = async (c) => (await api(`files/quill_files/${file.id}/${file.file}`, c)).text();
  assert.equal(await photo(cookie), 'an invented photo');

  compose('exec', '-T', 'quill', 'quill', 'admin', 'admin@example.com', PASSWORD);
  const { token } = await (await send('collections/_superusers/auth-with-password', '', { identity: 'admin@example.com', password: PASSWORD })).json();
  const asAdmin = { headers: { authorization: token } };
  const { backups } = await (await fetch(`${BASE}/api/settings`, asAdmin)).json();
  assert.deepEqual([backups.cron, backups.cronMaxKeep], ['0 3 * * *', 3]);
  assert.equal((await fetch(`${BASE}/api/backups`, { ...asAdmin, method: 'POST' })).status, 204);
  const backup = compose('exec', '-T', 'quill', 'ls', '/data/backups').split('\n').find((f) => f.endsWith('.zip'));
  assert.equal((await send('collections/quill_updates/records', cookie, note)).status, 200); // after the copy
  assert.equal((await api(`collections/quill_files/records/${file.id}`, cookie, { method: 'DELETE' })).status, 204);
  step('keeps a note and a file, and makes a copy of everything');

  assert.match(attempt('run', '--rm', 'quill', 'quill', 'restore', backup).out, /is running/);
  let from = Date.now();
  compose('stop');
  assert.equal(inspect('{{.State.ExitCode}}'), '0');
  assert.ok(Date.now() - from < 8000, 'stops in time');
  use('real');
  compose('up', '-d');
  await ready();
  assert.equal((await rows('quill_updates', cookie)).length, 2);
  assert.equal((await fetch(`${BASE}/_/`)).status, 404);
  assert.equal((await send('collections/_superusers/auth-with-password', '', { identity: 'admin@example.com', password: PASSWORD })).ok, false);
  assert.equal((await fetch(`${BASE}/api/settings`, asAdmin)).ok, false);
  step('stops cleanly; a new container on the same data keeps the notes and the sign-in, with the admin UI off');

  compose('exec', '-T', 'quill', 'node', '-e', `const fs=require('fs');for(const p of fs.readdirSync('/proc'))try{if(/pocketbase/.test(fs.readlinkSync('/proc/'+p+'/exe')))process.kill(+p,'SIGKILL')}catch{}`);
  await until('Docker starts it again', () => inspect('{{.RestartCount}}') === '1');
  await ready();
  assert.equal((await rows('quill_updates', cookie)).length, 2);
  step('stops when PocketBase dies, so that Docker starts both again');

  compose('stop');
  assert.match(compose('run', '--rm', 'quill', 'quill', 'restore', backup), /Restored/);
  compose('up', '-d');
  await ready();
  assert.equal((await rows('quill_updates', cookie)).length, 1);
  assert.equal(await photo(cookie), 'an invented photo');
  assert.match(compose('exec', '-T', 'quill', 'ls', '/data/backups'), /before-restore-/);
  step('goes back to the copy, deleted file and all, as docs/hosting.md says');

  compose('stop');
  env = { DEMO: '1' };
  const refused = attempt('run', '--rm', 'quill');
  assert.notEqual(refused.status, 0);
  assert.match(refused.out, /Demo mode/i);
  step('refuses demo mode on that database');

  use('demo', { DEMO: '1' });
  compose('run', '--rm', 'quill', 'quill', 'sample-data');
  compose('up', '-d');
  await ready();
  const visitor = cookieIn(await fetch(`${BASE}/auth/me`));
  assert.ok((await rows('quill_updates', visitor)).length + (await rows('quill_docs', visitor)).length > 3);
  const agent = await fetch(`${BASE}/oauth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ redirect_uris: ['http://localhost:1/cb'] }) });
  assert.equal(agent.ok, false);
  step('opens a sample database in demo mode without signing in, and lets no agent connect');
} catch (e) {
  console.error(attempt('logs', '--tail', '60').out);
  throw e;
} finally {
  for (project of projects) attempt('down', '-v', '--timeout', '3');
  rmSync(dir, { recursive: true });
}
