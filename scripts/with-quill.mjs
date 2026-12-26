// Runs a command against a Quill of its own, with an empty data folder that's thrown away after:
//   node scripts/with-quill.mjs <command...>
// It's the server just built (npm run build), or a container of QUILL_IMAGE. The command gets QUILL_URL, and PB_ADMIN
// and PB_PASSWORD for PocketBase's admin API. Each has its own port and data, so several can run at once.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const image = process.env.QUILL_IMAGE;
const port = await new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const url = `http://localhost:${port}`;
const admin = ['admin@example.com', 'invented-for-tests'];
const settings = { PUBLIC_URL: url, ADMIN_UI: '1' };
const flags = Object.entries(settings).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
let stop, log = '';

if (image) {
  const name = `quill-dev-test-${process.pid}`;
  const docker = (...args) => execFileSync('docker', args, { stdio: ['ignore', 'pipe', 'inherit'] });
  stop = () => { spawnSync('docker', ['rm', '-f', name]); spawnSync('docker', ['volume', 'rm', '-f', name]); };
  docker('run', '--rm', '-v', `${name}:/data`, ...flags, image, 'quill', 'admin', ...admin);
  docker('run', '-d', '--name', name, '-p', `127.0.0.1:${port}:8000`, '-v', `${name}:/data`, ...flags, image);
} else {
  const data = mkdtempSync(join(tmpdir(), 'quill-test-'));
  const env = { ...process.env, ...settings, PORT: String(port), DATA_DIR: data, PB_BIN: execFileSync(join(root, 'scripts/pocketbase.sh'), { encoding: 'utf8' }).trim() };
  execFileSync(join(root, 'bin/quill'), ['admin', ...admin], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  const server = spawn('node', [join(root, 'dist-server/main.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const out of [server.stdout, server.stderr]) out.on('data', (d) => { log += d; if (process.env.DEBUG) process.stderr.write(d); });
  const ended = new Promise((ok) => server.once('exit', ok));
  stop = async () => { server.kill('SIGTERM'); await ended; rmSync(data, { recursive: true, force: true }); };
}
let code = 1;
try {
  for (const end = Date.now() + 60_000; !(await fetch(`${url}/healthz`).catch(() => null))?.ok;) {
    if (Date.now() > end) throw new Error(`Quill didn’t start.\n${log}`);
    await new Promise((r) => setTimeout(r, 100));
  }
  const [command, ...args] = process.argv.slice(2);
  const child = spawn(command, args, { stdio: 'inherit', cwd: root, env: { ...process.env, PATH: `${join(root, 'node_modules/.bin')}:${process.env.PATH}`, QUILL_URL: url, PB_ADMIN: admin[0], PB_PASSWORD: admin[1] } });
  code = await new Promise((ok) => child.once('exit', (c) => ok(c ?? 1)));
} catch (e) { console.error(e.message); } finally { await stop(); }
process.exit(code);
