import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GOOD, OWNER, server } from './helper.js';

test('each person’s cookie reaches their own records only, and no other site can use it', async (t) => {
  const s = await server(t);
  const owner = await s.claim();
  const member = await s.join(owner, 'member@example.com');
  const made = await (await owner.note('private')).json();
  assert.equal((await owner.notes()).items.length, 1);
  assert.equal((await member.notes()).items.length, 0);
  assert.equal((await member.go(`/api/collections/notes/records/${made.id}`)).status, 404);
  assert.equal((await member.go('/api/collections/notes/records', { json: { text: 'x', user: made.user } })).status, 400);
  assert.equal((await s.browser().go('/api/collections/notes/records')).status, 401);

  const path = `/api/collections/notes/records/${made.id}`;
  const write = (init) => owner.go(path, { method: 'PATCH', json: { text: 'changed' }, ...init });
  assert.equal((await write({ origin: 'https://evil.test' })).status, 403);
  assert.equal((await write({ origin: 'null' })).status, 403);
  assert.equal((await write({ origin: null })).status, 403, 'neither header');
  assert.equal((await write({ origin: null, headers: { 'sec-fetch-site': 'same-site' } })).status, 403, 'a neighbouring subdomain');
  assert.equal((await write({ origin: s.site.replace(/\d+$/, '1') })).status, 403, 'another port');
  assert.equal((await owner.go(path, { method: 'DELETE', origin: 'https://evil.test' })).status, 403);
  assert.equal((await owner.go('/api/batch', { json: { requests: [] }, origin: 'https://evil.test' })).status, 403);
  assert.equal((await owner.go(path).then((r) => r.json())).text, 'private');
  assert.equal((await write()).status, 200);
  assert.equal((await write({ origin: null, headers: { 'sec-fetch-site': 'same-origin' } })).status, 200);
  for (const p of ['/auth/sign-in', '/auth/sign-out', '/auth/people/add', '/auth/account/password']) {
    assert.equal((await owner.go(p, { form: { email: OWNER, password: GOOD, 'person-email': 'x@example.com' }, origin: 'https://evil.test' })).status, 403, p);
  }
  assert.ok(await owner.who());
});

test('an explicit Authorization header wins over the cookie', async (t) => {
  const s = await server(t);
  const owner = await s.claim();
  const member = await s.join(owner, 'member@example.com');
  await owner.note('the owner’s');
  const token = member.jar.get('test');
  const items = async (authorization) => { const res = await owner.go('/api/collections/notes/records', { headers: { authorization } }); return (await res.json()).items.length; };
  assert.equal(await items(token), 0);
  assert.equal(await items(`Bearer ${owner.jar.get('test')}`), 1);
  assert.equal(await items('nonsense'), 0, 'a bad one doesn’t fall back to the cookie');
  // It is never sent by a browser on its own, so it needs no origin.
  const res = await owner.go('/api/collections/notes/records', { json: { text: 'by token', user: (await member.who()).id }, origin: null, headers: { authorization: token } });
  assert.equal(res.status, 200);
});

test('batch requests', async (t) => {
  const s = await server(t);
  const owner = await s.claim();
  const { id } = await owner.who();
  const url = '/api/collections/notes/records';
  const res = await owner.go('/api/batch', { json: { requests: [1, 2].map((n) => ({ method: 'POST', url, body: { text: `n${n}`, user: id }, headers: { 'x-session-address': '9.9.9.9' } })) } });
  assert.equal(res.status, 200, await res.clone().text());
  assert.equal((await owner.notes()).items.length, 2);
  assert.equal((await s.browser().go('/api/batch', { json: { requests: [{ method: 'POST', url, body: { user: id } }] } })).status, 401);
});

test('protected files open with the cookie alone, and no shared cache may keep them', async (t) => {
  const s = await server(t);
  const owner = await s.claim();
  const member = await s.join(owner, 'member@example.com');
  const body = new FormData();
  body.set('user', (await owner.who()).id);
  body.set('file', new Blob(['secret words'], { type: 'text/plain' }), 'a.txt');
  const cookie = `test=${owner.jar.get('test')}`;
  const note = await (await fetch(`${s.at}/api/collections/notes/records`, { method: 'POST', body, headers: { cookie, origin: s.site } })).json();
  const path = `/api/files/notes/${note.id}/${note.file}`;
  const res = await owner.go(path);
  assert.equal(await res.text(), 'secret words');
  assert.equal(res.headers.get('cache-control'), 'private, no-cache');
  assert.match(res.headers.get('vary'), /Cookie/);
  assert.equal((await member.go(path)).status, 404);
  assert.equal((await s.browser().go(path)).status, 404);
  // The SDK's own way still works.
  const { token } = await (await owner.go('/api/files/token', { method: 'POST' })).json();
  assert.equal((await s.browser().go(`${path}?token=${token}`)).status, 200);
});

test('realtime with the cookie: your own changes arrive, and stop when the password changes', async (t) => {
  const s = await server(t);
  const owner = await s.claim();
  const member = await s.join(owner, 'member@example.com');
  /** Listen as the SDK does: open the stream, then subscribe with the id it gives. */
  async function listen(b) {
    const stop = new AbortController();
    t.after(() => stop.abort());
    const res = await b.go('/api/realtime', { signal: stop.signal });
    const events = [];
    const waiting = [];
    (async () => {
      let text = '';
      for await (const chunk of res.body) {
        text += Buffer.from(chunk);
        for (let end; (end = text.indexOf('\n\n')) >= 0; text = text.slice(end + 2)) {
          events.push(JSON.parse(/^data:(.*)$/m.exec(text.slice(0, end))[1]));
          waiting.splice(0).forEach((f) => f());
        }
      }
    })().catch(() => {});
    const next = async (n) => { while (events.length < n) await new Promise((r) => { waiting.push(r); setTimeout(r, 200); }); return events[n - 1]; };
    const { clientId } = await next(1);
    const subscribe = (init) => b.go('/api/realtime', { json: { clientId, subscriptions: ['notes/*'] }, ...init });
    return { events, next, subscribe };
  }
  const mine = await listen(owner), theirs = await listen(member), guest = await listen(s.browser());
  assert.equal((await mine.subscribe({ origin: 'https://evil.test' })).status, 403);
  assert.equal((await mine.subscribe()).status, 204);
  assert.equal((await theirs.subscribe()).status, 204);
  assert.equal((await guest.subscribe()).status, 401);
  await owner.note('hello');
  assert.equal((await mine.next(2)).record.text, 'hello');
  await owner.go('/auth/account/password', { form: { password: GOOD, 'new-password': 'another long password' } });
  await owner.note('after');
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(mine.events.length, 2, 'this stream was opened with the old password');
  assert.equal((await mine.subscribe()).status, 204, 'until the page subscribes again');
  await owner.note('again');
  assert.equal((await mine.next(3)).record.text, 'again');
  assert.deepEqual([theirs.events.length, guest.events.length], [1, 1]);
});

const DOORS = ['auth-with-password', 'auth-with-oauth2', 'auth-with-otp', 'auth-refresh', 'request-otp', 'request-password-reset', 'confirm-password-reset',
  'request-verification', 'confirm-verification', 'request-email-change', 'confirm-email-change', 'impersonate/abc'];

test('PocketBase’s own ways in are shut: for people, for admins, and its admin UI', async (t) => {
  const s = await server(t);
  const owner = await s.claim();
  assert.equal(s.command('superuser', 'upsert', 'admin@example.com', GOOD).code, 0);
  const users = (await s.dump()).users;
  assert.deepEqual([users.createRule, users.updateRule, users.deleteRule, users.passwordAuth.enabled, users.oauth2.enabled, users.otp.enabled], [null, null, null, false, false, false]);
  for (const collection of ['users', users.id, 'USERS', '_superusers', 'pbc_3142635823']) {
    for (const door of DOORS) {
      const json = { identity: OWNER, email: OWNER, password: GOOD };
      const answers = await Promise.all([owner, s.browser()].map((b) => b.go(`/api/collections/${collection}/${door}`, { json })));
      assert.deepEqual(answers.map((r) => r.status), [404, 404], `${collection} ${door}`);
    }
  }
  // Written differently, they stay shut.
  for (const path of ['/api/collections/users/auth%2Drefresh', '/api/collections/users/auth-refresh/', '/api//collections/users/auth-refresh', '//api/collections/users/auth-refresh']) {
    const res = await owner.go(path, { method: 'POST' });
    assert.ok(res.status >= 300 && !(await res.text()).includes('token'), path);
  }
  for (const path of ['/_/', '/_', '/_/index.html', '/%5F/', '//_/', '/x/../_/']) {
    const res = await owner.go(path);
    assert.ok(!(await res.text()).includes('PocketBase'), `${path} ${res.status}`);
  }
});

test('ADMIN_UI=1 opens the admin UI, for admins only', async (t) => {
  const s = await server(t, { env: { ADMIN_UI: '1' } });
  const owner = await s.claim();
  s.command('superuser', 'upsert', 'admin@example.com', GOOD);
  const b = s.browser();
  assert.equal((await b.go('/_/')).status, 200);
  const res = await b.go('/api/collections/_superusers/auth-with-password', { json: { identity: 'admin@example.com', password: GOOD } });
  assert.equal(res.status, 200);
  const { token } = await res.json();
  assert.equal((await b.go('/api/collections', { headers: { authorization: token } })).status, 200);
  assert.equal((await owner.go('/api/collections')).status, 403);
  assert.equal((await owner.go('/api/collections/users/auth-with-password', { json: { identity: OWNER, password: GOOD } })).status, 404);
  assert.equal((await s.browser().signIn('admin@example.com', GOOD)).status, 401, 'an admin is not a person here');
  owner.jar.set('test', token);
  assert.equal(await owner.who(), null, 'nor does an admin’s token work as the cookie');
});

test('with the admin UI off, an admin’s token is no use either', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'session-test-'));
  const open = await server(t, { dir, keep: true, env: { ADMIN_UI: '1' } });
  await open.claim();
  open.command('superuser', 'upsert', 'admin@example.com', GOOD);
  const { token } = await (await open.browser().go('/api/collections/_superusers/auth-with-password', { json: { identity: 'admin@example.com', password: GOOD } })).json();
  await open.stop();
  const s = await server(t, { dir });
  for (const authorization of [token, `Bearer ${token}`, `bearer  ${token}`]) {
    const res = await s.browser().go('/api/collections', { headers: { authorization } });
    assert.ok(res.status === 403 || res.status === 401, `${res.status}`);
  }
  assert.match(await (await s.browser().go('/api/collections', { headers: { authorization: token } })).text(), /ADMIN_UI/);
});
