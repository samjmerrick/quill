// What happens to every request before PocketBase sees it: whose address it comes from, whose sign-in the cookie holds,
// and which of PocketBase's own doors stay shut.
const { DAY, settings } = require('./settings.js');
const { cookieValue, isLoopback, orNull, parseOrigin } = require('./util.js');

const ADDRESS_HEADER = 'X-Session-Address'; // the only header PocketBase is told to believe; always overwritten here
const RENEW_AFTER = DAY; // at most one new cookie a day

// PocketBase's own ways to sign in or change an account. This folder replaces them all.
const OWN_AUTH = /^\/api\/collections\/([^/]+)\/(auth-methods|auth-with-password|auth-with-oauth2|auth-with-otp|auth-refresh|request-otp|request-password-reset|confirm-password-reset|request-verification|confirm-verification|request-email-change|confirm-email-change|impersonate(\/.*)?)\/?$/i;

const json = (e, status, message) => e.json(status, { status, message, data: {} });
const superusers = () => orNull(() => $app.findCachedCollectionByNameOrId('_superusers'));

/** The counter key for an address, which is itself an address. One IPv6 customer has a whole /64, so those count together. */
function addressKey(address) {
  const a = String(address).toLowerCase().replace(/%.*$/, '');
  if (!a.includes(':')) return a;
  if (/:ffff:\d+(\.\d+){3}$/.test(a)) return a.slice(a.lastIndexOf(':') + 1);
  const [head, tail] = a.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const full = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  const n = full.map((g) => parseInt(g, 16));
  if (n[5] === 0xffff && n.slice(0, 5).every((g) => g === 0)) return [n[6] >> 8, n[6] & 255, n[7] >> 8, n[7] & 255].join('.'); // IPv4 in IPv6
  return `${n.slice(0, 4).map((g) => g.toString(16)).join(':')}::`;
}

/**
 * The visitor's address. A header is believed only when the settings say how many proxies stand in front: each adds the
 * address it saw to the end, so the nth from the end is the last one to trust. Anything before it could have been typed
 * by the visitor.
 */
function visitorAddress(e) {
  const { proxies, proxyHeader } = settings();
  const socket = e.remoteIP();
  if (!proxies) return socket;
  const seen = e.request.header.values(proxyHeader).join(',').split(',').map((s) => s.trim()).filter(Boolean);
  const address = seen[seen.length - proxies] ?? '';
  return /^[0-9a-f.:]{2,45}$/i.test(address) ? address : socket;
}

/** Whether a write came from this site's own pages. A page of our own always sends one of these headers with it. */
function sameOrigin(e) {
  const { site } = settings();
  const origin = e.request.header.get('Origin');
  if (!origin) return e.request.header.get('Sec-Fetch-Site') === 'same-origin';
  const from = parseOrigin(origin);
  if (!from) return false;
  // localhost and 127.0.0.1 are the same machine.
  return from.origin === site.origin || (isLoopback(site.host) && isLoopback(from.host) && from.port === site.port && from.protocol === site.protocol);
}

function setCookie(e, name, value, seconds) {
  e.response.header().add('Set-Cookie', `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; SameSite=Lax${settings().secure ? '; Secure' : ''}`);
}
/** Sign this browser in: PocketBase's own token for the person, in a cookie no script can read. */
const signIn = (e, person) => setCookie(e, settings().cookie, person.newAuthToken(), settings().sessionDays * DAY);
const signOut = (e) => setCookie(e, settings().cookie, '', 0);

/** The person whose sign-in the cookie holds, or null. A changed password makes PocketBase refuse older tokens. */
function identify(e, { renew = false } = {}) {
  const token = cookieValue(e, settings().cookie);
  if (!token || token.length > 2000) return null;
  const person = orNull(() => $app.findAuthRecordByToken(token, 'auth'));
  if (!person || person.collection().name !== 'users') return null;
  if (renew) {
    const { exp } = $security.parseUnverifiedJWT(token);
    if (exp - Date.now() / 1000 < settings().sessionDays * DAY - RENEW_AFTER) signIn(e, person);
  }
  return person;
}

/** What may be asked of the API without being signed in. */
function open(method, path) {
  return path === '/api/health'
    || (method === 'GET' && path.startsWith('/api/files/')) // protected files check for themselves
    || (method === 'GET' && path === '/api/realtime'); // says nothing until a signed-in request subscribes
}

function handle(e) {
  const s = settings();
  const { header, method, url } = e.request;
  const path = url.path;
  header.set(ADDRESS_HEADER, addressKey(visitorAddress(e)));

  if (!s.adminUi && /^\/_(\/|$)/.test(path)) return e.string(404, 'Not found');
  if (!path.startsWith('/api/')) return e.next();

  const door = OWN_AUTH.exec(path);
  const adminDoor = door && s.adminUi && [superusers()?.name, superusers()?.id].includes(door[1]);
  if ((door && !adminDoor) || path === '/api/oauth2-redirect') return json(e, 404, 'Not found.');
  if (adminDoor) return e.next();

  // An explicit header is never sent by the browser on its own, so it wins and needs no check of where it came from.
  const given = header.get('Authorization').replace(/^Bearer /i, '');
  if (given) {
    if (!s.adminUi && orNull(() => $security.parseUnverifiedJWT(given))?.collectionId === superusers()?.id) return json(e, 403, 'The admin API is off. Set ADMIN_UI=1 to use it.');
    return e.next();
  }

  const person = identify(e, { renew: true });
  if (!person) {
    // Without this, PocketBase would answer someone whose sign-in has ended as a guest, with empty lists.
    return s.requireSignIn && !open(method, path) ? json(e, 401, 'Sign in first.') : e.next();
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !sameOrigin(e)) {
    return json(e, 403, `This request came from another address. Open ${s.appName} at ${s.site.origin}, or set PUBLIC_URL to the address you use.`);
  }
  e.auth = person;
  if (path.startsWith('/api/files/') && method !== 'POST' && !url.query().has('token')) return serveFile(e, person);
  return e.next();
}

/** Protected files want a token in the address. Add a short-lived one here, so that the page doesn't have to. */
function serveFile(e, person) {
  const { url } = e.request;
  const asked = url.rawQuery;
  // It depends on who asks, so nothing between here and the browser may keep a copy.
  e.response.header().set('Cache-Control', 'private, no-cache');
  e.response.header().add('Vary', 'Cookie');
  url.rawQuery = `${asked ? `${asked}&` : ''}token=${person.newFileToken()}`;
  try { return e.next(); } finally { url.rawQuery = asked; } // PocketBase logs the address
}

module.exports = { ADDRESS_HEADER, handle, identify, sameOrigin, setCookie, signIn, signOut };
