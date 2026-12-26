// Which agents may act for whom: the records behind OAuth for MCP clients (server/agents.ts has its addresses and
// pages, and is all that can call this, through lib/internal.js). Dynamic registration, authorization codes with
// PKCE, and refresh tokens that change at every use. Codes and tokens are kept only as hashes.
//
// No PocketBase token is kept either. An agent's access token is swapped, at each call, for a short one of its
// person's (act), so what it may do is what the collection rules let that person do at that moment.
const { Buffer } = require('buffer');
const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const CODE = 5 * MINUTE;
const ACCESS = HOUR;
/** A connection ends when the agent hasn't called for this long. Refreshing alone doesn't count. */
const UNUSED = 90 * DAY;
/** How long the refresh token just replaced can be used once more (see refresh). */
const RETRY = 30000;
/** Registrations that haven't led to a connection. */
const MAX_WAITING = 200;

const hash = (s) => $security.sha256(String(s));
/** What PKCE makes of a verifier. */
const s256 = (s) => Buffer.from(hash(s), 'hex').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const random = () => $security.randomString(43);
/** Changes with the person's password (and address), as it does for PocketBase's own tokens. */
const markOf = (user) => hash(user.tokenKey());

const first = (app, collection, field, value) => { try { return value ? app.findFirstRecordByData(collection, field, value) : null; } catch (_) { return null; } };
const byId = (app, collection, id) => { try { return id ? app.findRecordById(collection, id) : null; } catch (_) { return null; } };
const all = (app, collection, filter, params) => app.findRecordsByFilter(collection, filter, '', 0, 0, params || {});
const put = (app, record, values) => { for (const k in values) record.set(k, values[k]); app.save(record); return record; };
const make = (app, collection, values) => put(app, new Record(app.findCollectionByNameOrId(collection)), values);
const refused = (error, description, status) => ({ error, error_description: description, status: status || 400 });

/** All of `fn` or, if it throws, none of it. It returns a refusal, rather than throwing one, so that what it did on the way is kept. */
function atomic(app, fn) {
  let out;
  app.runInTransaction((tx) => { out = fn(tx); });
  return out;
}

/** The person behind a code or a connection, or null if they've gone or changed their password. */
function owner(app, row) {
  const user = byId(app, 'users', row.getString('user'));
  return user && $security.equal(markOf(user), row.getString('mark')) ? user : null;
}
const end = (app, grant) => { app.delete(grant); return null; };

function tidy(app) {
  const now = Date.now();
  const drop = (collection, filter, params) => { for (const r of all(app, collection, filter, params)) app.delete(r); };
  drop('quill_agent_grants', 'until <= {:now}', { now });
  drop('quill_agent_codes', 'until <= {:then}', { then: now - DAY }); // a used one is remembered a while, to notice it coming back
  const waiting = () => all(app, 'quill_agent_clients', 'connected = 0').length;
  drop('quill_agent_clients', 'connected = 0 && made < {:then}', { then: now - DAY });
  if (waiting() >= MAX_WAITING) drop('quill_agent_clients', 'connected = 0 && made < {:then}', { then: now - HOUR });
  // One that has connected keeps its registration after a disconnect, since it will connect again with it.
  for (const c of all(app, 'quill_agent_clients', 'connected > 0 && connected < {:then}', { then: now - 365 * DAY })) {
    if (!all(app, 'quill_agent_grants', 'client = {:c}', { c: c.id }).length) app.delete(c);
  }
  return waiting();
}

function register(app, name, uris) {
  return atomic(app, (tx) => {
    if (tidy(tx) >= MAX_WAITING) return refused('temporarily_unavailable', 'Too many registrations. Try again later.', 429);
    const now = Date.now();
    const c = make(tx, 'quill_agent_clients', { name, redirect_uris: uris, made: now, connected: 0 });
    return { client_id: c.id, client_id_issued_at: Math.floor(now / 1000), client_name: name, redirect_uris: uris };
  });
}

/** An app and the addresses it registered, or null. */
function client(app, id) {
  const c = byId(app, 'quill_agent_clients', String(id || ''));
  return c && { id: c.id, name: c.getString('name'), redirect_uris: JSON.parse(c.getString('redirect_uris')) };
}

/** The person agreed: a code for the app. The request has been checked (server/agents.ts), but its address is again here. */
function approve(app, user, r) {
  const c = client(app, r.client_id);
  if (!c || !c.redirect_uris.includes(r.redirect_uri) || !/^[A-Za-z0-9_-]{43}$/.test(String(r.challenge))) return refused('invalid_request', 'That request isn’t valid.');
  const code = random();
  atomic(app, (tx) => {
    tidy(tx);
    make(tx, 'quill_agent_codes', { hash: hash(code), client: c.id, user: user.id, mark: markOf(user), redirect_uri: r.redirect_uri, challenge: r.challenge, until: Date.now() + CODE, used: false });
  });
  return { code };
}

/** New tokens for a connection. Whatever it had before stops working. */
function issue(app, grant) {
  const access = random(), refresh = random(), now = Date.now();
  const until = Math.min(now + ACCESS, grant.getInt('until'));
  put(app, grant, { access: hash(access), access_until: until, refresh: hash(refresh) });
  return { access_token: access, token_type: 'Bearer', expires_in: Math.floor((until - now) / 1000), refresh_token: refresh };
}

function redeem(app, p) {
  const code = first(app, 'quill_agent_codes', 'hash', p.code && hash(p.code));
  if (!code) return null;
  if (code.getBool('used')) { // it has been copied: end what it started
    const grant = byId(app, 'quill_agent_grants', code.getString('grant'));
    return grant ? end(app, grant) : null;
  }
  put(app, code, { used: true }); // whatever happens next, it won't work twice
  const now = Date.now();
  if (code.getInt('until') <= now || code.getString('client') !== p.client_id || code.getString('redirect_uri') !== p.redirect_uri) return null;
  const verifier = String(p.code_verifier || '');
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || s256(verifier) !== code.getString('challenge') || !owner(app, code)) return null;
  // The same app connecting again replaces its earlier connection.
  for (const g of all(app, 'quill_agent_grants', 'client = {:c} && user = {:u}', { c: p.client_id, u: code.getString('user') })) app.delete(g);
  const grant = make(app, 'quill_agent_grants', { client: p.client_id, user: code.getString('user'), mark: code.getString('mark'), redirect_uri: p.redirect_uri, made: now, used: 0, until: now + UNUSED });
  put(app, code, { grant: grant.id });
  put(app, app.findRecordById('quill_agent_clients', p.client_id), { connected: now });
  return issue(app, grant);
}

/**
 * Each refresh token works once. An old one coming back means two parties hold the same connection, so it is ended.
 *
 * The exception is the one replaced last, for 30 seconds: the answer may have been lost on the way. It gets a new pair,
 * and the pair it was first swapped for is retired. That doesn't help a thief: whichever of the two is left with the
 * retired pair ends the connection by using it.
 */
function refresh(app, p) {
  if (!p.refresh_token) return null;
  const h = hash(p.refresh_token), now = Date.now();
  let grant = first(app, 'quill_agent_grants', 'refresh', h);
  let again = false;
  if (!grant) {
    const retired = first(app, 'quill_agent_retired', 'hash', h);
    const old = retired && byId(app, 'quill_agent_grants', retired.getString('grant'));
    if (!old || old.getString('client') !== p.client_id) return null;
    if (old.getString('previous') !== h || now - old.getInt('rotated') > RETRY) return end(app, old);
    grant = old;
    again = true;
  }
  if (grant.getString('client') !== p.client_id) return null;
  if (grant.getInt('until') <= now || !owner(app, grant)) return end(app, grant);
  make(app, 'quill_agent_retired', { hash: grant.getString('refresh'), grant: grant.id });
  if (!again) put(app, grant, { previous: h, rotated: now });
  return issue(app, grant);
}

function token(app, p) {
  if (p.grant_type !== 'authorization_code' && p.grant_type !== 'refresh_token') return refused('unsupported_grant_type', 'Use authorization_code or refresh_token.');
  if (!client(app, p.client_id)) return refused('invalid_client', 'Unknown client.', 401);
  return atomic(app, (tx) => (p.grant_type === 'refresh_token' ? refresh(tx, p) : redeem(tx, p))) || refused('invalid_grant', 'That isn’t valid any more. Connect again.');
}

/** Who an access token acts for now, with a PocketBase token of theirs that lasts an hour and can't be renewed. Null once the
 *  connection, or the person, has gone. */
function act(app, access) {
  const grant = first(app, 'quill_agent_grants', 'access', access && hash(access));
  const now = Date.now();
  if (!grant || Math.min(grant.getInt('access_until'), grant.getInt('until')) <= now) return null;
  const user = owner(app, grant);
  if (!user) return end(app, grant);
  if (now - grant.getInt('used') >= MINUTE) put(app, grant, { used: now, until: now + UNUSED });
  return { token: user.newStaticAuthToken(HOUR * 1000000) }; // in nanoseconds
}

/** A person's connections that still hold. */
const connected = (app, user) => app.findRecordsByFilter('quill_agent_grants', 'user = {:u} && until > {:now}', '-made', 0, 0, { u: user.id, now: Date.now() }).filter((g) => owner(app, g));
const count = (app, user) => connected(app, user).length;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** In UTC: the server doesn't know the person's own time. */
function lastUsed(at, now) {
  if (!at) return 'Not used yet';
  const days = Math.floor(now / DAY) - Math.floor(at / DAY), d = new Date(at);
  return `Last used ${days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`}`;
}

/** The screen that lists them, reached from the account page. */
const screen = (e) => require('../session/lib/routes.js').accountScreen(e, ({ user, form, ui: { screen, group, row, codeRow } }) => {
  const { redirect } = require('../session/lib/routes.js');
  const { settings } = require('../session/lib/settings.js');
  const app = e.app;
  if (form) {
    const grant = byId(app, 'quill_agent_grants', form('id'));
    if (grant && grant.getString('user') === user.id) app.delete(grant);
    return redirect('/auth/agents');
  }
  const rows = connected(app, user).map((g) => {
    const name = app.findRecordById('quill_agent_clients', g.getString('client')).getString('name'), uri = g.getString('redirect_uri');
    const where = uri.startsWith('http:') ? 'This device' : uri.split('/')[2];
    return row({ title: name, strong: true, sub: `${where} · ${lastUsed(g.getInt('used'), Date.now())}`, action: '/auth/agents', fields: { id: g.id }, button: 'Disconnect', label: `Disconnect ${name}`, tone: 'red' });
  });
  const { demo, site } = settings();
  return screen('Connected agents', `${group(rows.length ? rows : [row({ title: 'No agents are connected' })], demo ? { after: 'Agents can’t be connected to the demo.' } : {})}
${demo ? '' : group([codeRow(`${site.origin}/mcp`)], { caption: rows.length ? 'Connect another' : 'Connect an agent', after: 'Add a connector with this address in Claude, or another app that supports MCP.' })}`, { back: { href: '/auth/account', to: 'Account' } });
});

module.exports = { register, client, approve, token, act, count, screen };
