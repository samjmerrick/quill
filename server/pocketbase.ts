// The PocketBase inside: Quill's database, sign-in and live updates. It listens only on this machine's own address, so
// the one way to it from outside is through proxy.ts. If it stops, so does Quill (main.ts), and the container restarts.
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Settings } from './settings';

/** Shows PocketBase that a request comes from this server and not from outside: new at every start, never kept. */
export const INTERNAL = 'x-quill-internal';

export interface Database {
  url: string;
  key: string;
  /** Resolves with why, once it has stopped. */
  stopped: Promise<string>;
  stop(): Promise<void>;
}

const freePort = () => new Promise<number>((ok, fail) => {
  const s = createServer();
  s.once('error', fail);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => ok(port)); });
});

export interface Places { bin: string; migrations: string; hooks: string }
const here = fileURLToPath(new URL('.', import.meta.url));
/** Beside the built server, as in the image and in a checkout. PB_BIN is for a PocketBase kept elsewhere. */
export const places = (): Places => ({ bin: process.env.PB_BIN || join(here, '../bin/pocketbase'), migrations: join(here, '../pocketbase/migrations'), hooks: join(here, '../pocketbase/hooks') });

/** Starts PocketBase on the data folder, applying migrations, and waits until it answers. */
export async function startDatabase(s: Settings, places: Places, extra: Record<string, string> = {}): Promise<Database> {
  for (const p of Object.values(places)) if (!existsSync(p)) throw new Error(`${p} is missing`); // it would start without its rules
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const key = randomBytes(32).toString('base64url');
  const child: ChildProcess = spawn(places.bin, [
    'serve', `--http=127.0.0.1:${port}`, `--dir=${s.dataDir}`, `--migrationsDir=${places.migrations}`, `--hooksDir=${places.hooks}`,
    '--hooksWatch=false', '--automigrate=false', '--dev=false', `--origins=${s.publicUrl}`,
  ], {
    stdio: ['ignore', 'pipe', 'inherit'],
    // `detached` puts it in a group of its own, so Ctrl+C reaches only this process, which then stops it in order.
    detached: true,
    env: {
      ...process.env, PUBLIC_URL: s.publicUrl, QUILL_INTERNAL_KEY: key,
      // The visitor's address is worked out once, by proxy.ts, which is all that can reach this.
      TRUSTED_PROXY: '1', TRUSTED_PROXY_HEADER: 'X-Real-IP', ...extra,
    },
  });
  // Its greeting names addresses nobody outside can open, and offers to make a superuser, which Quill doesn't need.
  let rest = '';
  child.stdout!.setEncoding('utf8').on('data', (text: string) => {
    const lines = (rest + text).split('\n');
    rest = lines.pop()!;
    for (const l of lines) if (!/Server started at|REST API:|\/_\/|superuser/.test(l) && l.trim()) console.log(l);
  });
  let over = '';
  const stopped = new Promise<string>((done) => {
    child.once('error', (e) => done(over = e.message));
    child.once('exit', (code, signal) => done(over = signal ?? `code ${code}`));
  });
  const last = () => { child.kill('SIGKILL'); };
  process.once('exit', last);
  void stopped.then(() => process.off('exit', last));
  const stop = async () => {
    if (over) return;
    child.kill('SIGTERM');
    const late = setTimeout(last, 7000); // before Docker's ten seconds are up
    await stopped;
    clearTimeout(late);
  };
  for (const end = Date.now() + 120_000; ;) {
    if (over) throw new Error(`PocketBase didn't start (${over})`);
    if (await healthy(url)) return { url, key, stopped, stop };
    if (Date.now() > end) { await stop(); throw new Error('PocketBase didn’t answer within two minutes'); }
    await new Promise((r) => setTimeout(r, 100));
  }
}

export const healthy = (url: string) => fetch(`${url}/api/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false);
