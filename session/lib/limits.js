// Counts attempts in a fixed window, in the memory all handlers share. Bounded: at most MAX_KEYS counters.
const { settings } = require('./settings.js');
const { Problem } = require('./util.js');

const PREFIX = 'session:limit:';
const MAX_KEYS = 10000;
const now = () => Math.floor(Date.now() / 1000);

function makeRoom(store) {
  // Drop what has expired. If that isn't enough, drop the least used, so that a flood of new keys can't wipe the
  // counter of an account under attack.
  let least = null, dropped = false;
  for (const key of store.keys()) {
    if (!key.startsWith(PREFIX)) continue;
    const c = JSON.parse(store.get(key) ?? '{}');
    if (!(c.until > now())) { store.remove(key); dropped = true; } else if (!least || c.count < least.count) least = { key, count: c.count };
  }
  if (!dropped && least) store.remove(least.key);
}

/** Count an attempt, before the slow work. Returns 0 if allowed, otherwise the seconds to wait. */
function take(key, max) {
  const store = $app.store();
  key = PREFIX + key;
  if (store.length() >= MAX_KEYS && !store.has(key)) makeRoom(store);
  let wait = 0;
  store.setFunc(key, (old) => { // one at a time, whoever calls
    let c = old ? JSON.parse(old) : null;
    if (!c || c.until <= now()) c = { count: 0, until: now() + settings().limits.windowSeconds };
    if (c.count >= max) wait = Math.max(1, c.until - now()); else c.count++;
    return JSON.stringify(c);
  });
  return wait;
}
/** Give an attempt back: it succeeded. */
function refund(key) {
  $app.store().setFunc(PREFIX + key, (old) => {
    const c = old ? JSON.parse(old) : { count: 0, until: 0 };
    return JSON.stringify({ ...c, count: Math.max(0, c.count - 1) });
  });
}
const clear = (key) => $app.store().remove(PREFIX + key);
const accountKey = (email) => `account:${$security.sha256(email)}`;

let hinted = false;
/** Count an attempt against the visitor's address and, if given, the account. Returns a function that takes it back. */
function attempt(e, email) {
  const { limits, proxies } = settings();
  if (!proxies && !hinted && e.request.header.get('X-Forwarded-For')) {
    hinted = true;
    console.log('Requests are arriving through a proxy but TRUSTED_PROXY is not set, so all visitors share one limit on sign-in attempts.');
  }
  const place = `address:${e.realIP()}`; // set by request.js
  const wait = take(place, limits.perAddress) || (email ? take(accountKey(email), limits.perAccount) : 0);
  if (wait) throw new Problem('Too many attempts. Wait a while and try again.', { status: 429, headers: { 'Retry-After': String(wait) } });
  return () => { refund(place); if (email) clear(accountKey(email)); };
}

module.exports = { attempt, forget: (email) => clear(accountKey(email)) };
