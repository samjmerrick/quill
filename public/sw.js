// Quill's service worker keeps the app's own files on the device so it opens with no signal. Notes themselves live
// in IndexedDB (src/lib/store.ts), not here, and nothing from PocketBase (/api) is cached.
// - Pages: from the network when it answers within a few seconds, else the copy kept last time.
// - Built files (assets/, named by their content): kept once fetched.
// - Anything else in the app (icons, manifest): from the network, else the kept copy, so a new icon shows at once.
const CACHE = 'quill-3'; // a new name drops what earlier versions kept
const scope = self.registration.scope;
/** What was asked for, and not where a redirect led (a proxy's own sign-in page, say). */
const fresh = (res) => res.ok && !res.redirected && res.type === 'basic';
const keep = async (cache, url) => { try { const res = await fetch(url); if (fresh(res)) await cache.put(url, res); } catch { /* kept when it's used */ } };

// The first visit loads the page before this worker exists, so it keeps the page and the files it names straight away.
self.addEventListener('install', (event) => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(scope, { cache: 'no-cache' });
    if (fresh(res)) {
      const html = await res.clone().text();
      await cache.put(scope, res);
      const files = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => new URL(m[1], scope).href).filter((u) => u.startsWith(scope));
      await Promise.all(files.map((u) => keep(cache, u)));
      // and the fonts its stylesheets name
      for (const css of files.filter((u) => u.endsWith('.css'))) {
        const text = await (await cache.match(css, { ignoreVary: true }))?.text() ?? '';
        const fonts = [...text.matchAll(/url\(([^)]+\.woff2)\)/g)].map((m) => new URL(m[1].replace(/["']/g, ''), css).href);
        await Promise.all(fonts.map((u) => keep(cache, u)));
      }
    }
  } catch { /* offline: kept as pages are visited */ }
  await self.skipWaiting();
})()));
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

const timeout = (ms) => new Promise((_, fail) => setTimeout(() => fail(new Error('timeout')), ms));

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith(scope)) return;
  // Not the app: PocketBase (whose live stream never ends), and the server's own pages for signing in and for agents.
  if (/^\/(api|_|auth|oauth|mcp|healthz|internal|\.well-known)(\/|$)/.test(new URL(req.url).pathname)) return;
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const res = await Promise.race([fetch(req), timeout(4000)]);
        if (fresh(res)) await cache.put(scope, res.clone());
        return res;
      } catch {
        return (await cache.match(scope, { ignoreVary: true })) ?? Response.error();
      }
    })());
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const kept = await cache.match(req.url, { ignoreVary: true }); // a module script asks with an Origin the kept copy may vary on
    if (kept && req.url.includes('/assets/')) return kept; // named by content: never changes
    try {
      const res = await fetch(req);
      if (fresh(res)) await cache.put(req, res.clone());
      return res;
    } catch (e) {
      if (kept) return kept;
      throw e;
    }
  })());
});
