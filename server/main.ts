// Quill's server, all there is in its container: the app at /, agents' tools at /mcp (agents.ts), and PocketBase, which it
// starts inside (pocketbase.ts) and passes /api on to (proxy.ts). Everything kept is in the data folder.
// Settings: settings.ts, and docs/hosting.md, "Settings".
import { EventSource } from 'eventsource';
import { createReadStream, statSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Accounts } from '../src/agent/accounts';
import { createAgents } from './agents';
import { json } from './http';
import { healthy, places, startDatabase } from './pocketbase';
import { proxy } from './proxy';
import { readSettings } from './settings';

// PocketBase's live updates need it, and Node has none of its own.
(globalThis as { EventSource?: unknown }).EventSource ??= EventSource;

const DIST = fileURLToPath(new URL('../dist', import.meta.url));

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json',
};

function quit(why: unknown): never {
  console.error(`Quill can’t start: ${why instanceof Error ? why.message : why}`);
  process.exit(1);
}
let settings: ReturnType<typeof readSettings>;
try { settings = readSettings(); } catch (e) { quit(e); }
if (!statSync(settings.dataDir, { throwIfNoEntry: false })?.isDirectory()) quit(`there is no folder ${settings.dataDir} (DATA_DIR)`);

const db = await startDatabase(settings, places()).catch(quit);
const accounts = new Accounts({ pbUrl: db.url });
const agents = createAgents({ settings, db, accounts });

/** The built app: every file revalidated (so a new version shows at once), and any other path is the app. */
async function file(res: ServerResponse, path: string) {
  let rel: string;
  try { rel = decodeURIComponent(path.slice(1)); } catch { return json(res, 400, { error: 'bad_request' }); }
  let full = normalize(join(DIST, rel));
  if (rel.includes('\0') || (!full.startsWith(DIST + sep) && full !== DIST + sep && full !== DIST)) return json(res, 404, { error: 'not_found' });
  if (!await stat(full).then((s) => s.isFile(), () => false)) {
    // Not the app: a device would keep it as the script or style it asked for.
    if (rel.startsWith('assets/')) return json(res, 404, { error: 'not_found' });
    full = join(DIST, 'index.html');
  }
  res.writeHead(200, { 'Content-Type': TYPES[extname(full)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN' });
  createReadStream(full).on('error', () => res.destroy()).pipe(res);
}

const server = createServer({ requestTimeout: 3600_000 }, async (req, res) => { // an hour, for a large file over a slow connection
  try {
    const url = URL.parse(req.url ?? '/', 'http://localhost');
    if (!url || !req.url!.startsWith('/') || req.url!.startsWith('//')) return json(res, 400, { error: 'bad_request' });
    const path = url.pathname, onward = path + url.search;
    if (path === '/healthz') { const ok = await healthy(db.url); return void res.writeHead(ok ? 200 : 503).end(ok ? 'ok' : 'no database'); }
    // /internal/ is for this server alone, and never passed on.
    if (path.startsWith('/api/') || path.startsWith('/auth/')) return proxy(req, res, db.url, onward, settings);
    if (path === '/_' || path.startsWith('/_/')) return settings.adminUi ? proxy(req, res, db.url, onward, settings) : json(res, 404, { error: 'not_found' });
    if (await agents(req, res, url)) return;
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD' });
    // Asked for by name, without reading the page: by icon services, for one, which is where Claude gets a connector's icon.
    await file(res, path === '/favicon.ico' ? '/icon-192.png' : path);
  } catch (e) {
    console.error(e);
    if (res.headersSent) res.destroy(); else json(res, 500, { error: 'server_error' });
  }
});
server.on('error', quit);
server.listen(settings.port, () => console.log(`Quill is at ${settings.publicUrl}`));

// The two live and die together, so whatever restarts the container restarts both.
let stopping = false;
async function stop(code: number) {
  if (stopping) return;
  stopping = true;
  server.close();
  // What agents have changed is sent first, if it can be. Live connections would otherwise hold the rest up.
  await Promise.race([accounts.close().catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
  server.closeAllConnections();
  await db.stop();
  process.exit(code);
}
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => void stop(0));
void db.stopped.then((why) => { if (!stopping) { console.error(`PocketBase stopped (${why}). Quill stops too.`); void stop(1); } });
