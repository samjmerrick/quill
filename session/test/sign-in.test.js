import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GOOD, OWNER, server } from './helper.js';

const DAY = 86400;

test('first owner: only with the code from the log, and only once', async (t) => {
  const s = await server(t);
  const b = s.browser();
  assert.match(s.code(), /^([A-Z2-9]{4}-){2}[A-Z2-9]{4}$/);
  assert.equal((await b.go('/auth/sign-in')).headers.get('location'), '/auth/setup');
  const form = { code: s.code(), email: ' Owner@Example.com ', 'new-password': GOOD };
  const wrong = await b.go('/auth/setup', { form: { ...form, code: 'AAAA-AAAA-AAAA' } });
  assert.equal(wrong.status, 403);
  assert.match(await wrong.text(), /isn’t the code[\s\S]*value|value[\s\S]*isn’t the code/);
  assert.equal((await b.go('/auth/setup', { form: { ...form, 'new-password': 'too short' } })).status, 400);
  assert.equal((await b.go('/auth/setup', { form: { ...form, 'new-password': 'é'.repeat(40) } })).status, 400, 'more bytes than bcrypt reads');
  assert.equal((await b.go('/auth/setup', { form: { ...form, email: 'nobody' } })).status, 400);
  assert.equal(await b.who(), null);

  // Two at once: one wins.
  const both = await Promise.all([s.browser(), s.browser()].map((x, i) => x.go('/auth/setup', { form: { ...form, email: `owner${i}@example.com`, code: s.code().toLowerCase().replaceAll('-', ' ') } })));
  assert.deepEqual(both.map((r) => r.headers.get('location')).sort(), ['/', '/auth/sign-in']);
  assert.equal((await b.go('/auth/setup', { form })).headers.get('location'), '/auth/sign-in');
  assert.equal(s.people('list').out.trim().split('\n').length, 1);
  assert.ok(!s.log().includes('pbinstall'), 'PocketBase prints no link of its own that makes an admin');
});

test('signing in: the cookie, where it leads, and the same answer for every wrong try', async (t) => {
  const s = await server(t, { limits: { perAccount: 100, perAddress: 100 } });
  await s.claim();
  const b = s.browser();
  const ok = await b.signIn('OWNER@example.com', GOOD, '/#/day/2030-01-01');
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get('location'), '/#/day/2030-01-01');
  assert.match(ok.headers.get('set-cookie'), /^test=[^;]+; Path=\/; Max-Age=7776000; HttpOnly; SameSite=Lax$/);
  assert.equal(ok.headers.get('cache-control'), 'no-store, no-transform');
  const me = await b.who();
  assert.deepEqual({ ...me, id: '' }, { id: '', email: OWNER, name: '', role: 'owner', demo: false, label: '' });
  assert.ok(!JSON.stringify(me).includes([...b.jar.values()][0]), 'the page never sees the token');

  for (const next of ['//evil.test', '/\\evil.test', 'https://evil.test', '/\t/evil.test', 'javascript:alert(1)', '/a\r\nX: y', '']) {
    assert.equal((await s.browser().signIn(OWNER, GOOD, next)).headers.get('location'), '/', JSON.stringify(next));
  }

  const strip = (html, email) => html.replaceAll(email, '');
  const known = await s.browser().signIn(OWNER, 'not the password');
  const unknown = await s.browser().signIn('stranger@example.com', 'not the password');
  assert.deepEqual([known.status, unknown.status], [401, 401]);
  assert.equal(strip(await known.text(), OWNER), strip(await unknown.text(), 'stranger@example.com'));
  assert.equal(known.headers.get('set-cookie'), null);
  const time = async (email) => { const at = performance.now(); for (let i = 0; i < 8; i++) await s.browser().signIn(email, 'not the password'); return performance.now() - at; };
  await time(OWNER);
  const [a, c] = [await time(OWNER), await time('stranger@example.com')];
  assert.ok(Math.max(a, c) / Math.min(a, c) < 1.6, `both do the same work (${a.toFixed()} and ${c.toFixed()} ms)`);
});

test('with https the cookie is Secure and __Host-', async (t) => {
  const s = await server(t, { env: { PUBLIC_URL: 'https://app.test' } });
  const b = await s.claim();
  assert.deepEqual([...b.jar.keys()], ['__Host-test']);
  const res = await s.browser().signIn(OWNER, GOOD);
  assert.match(res.headers.get('set-cookie'), /^__Host-test=[^;]+; Path=\/; Max-Age=7776000; HttpOnly; SameSite=Lax; Secure$/);
});

test('a sign-in lasts 90 days from the last visit, and ends', async (t) => {
  const s = await server(t);
  await s.claim();
  const at = async (seconds) => {
    const b = s.browser();
    b.jar.set('test', (await (await fetch(`${s.at}/test/token?email=${OWNER}&seconds=${seconds}`)).json()).token);
    return b;
  };
  const exp = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).exp - Date.now() / 1000;

  const fresh = await at(90 * DAY);
  assert.equal((await fresh.go('/auth/me')).headers.get('set-cookie'), null, 'nothing new within a day');
  for (const path of ['/auth/me', '/api/collections/notes/records']) {
    const old = await at(5); // five seconds left
    const before = old.jar.get('test');
    assert.equal((await old.go(path)).status, 200);
    assert.notEqual(old.jar.get('test'), before, `${path} renews it`);
    assert.equal(old.ages.get('test'), 90 * DAY);
    assert.ok(Math.abs(exp(old.jar.get('test')) - 90 * DAY) < 10);
    assert.equal((await old.go(path)).status, 200);
  }
  const over = await at(-5);
  assert.equal(await over.who(), null);
  assert.equal((await over.go('/api/collections/notes/records')).status, 401, 'not an empty list, as for a guest');
});

test('sign-in survives a restart; signing out ends it', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'session-test-'));
  const first = await server(t, { dir, keep: true });
  const b = await first.claim();
  await b.note('kept');
  const cookie = b.jar.get('test');
  await first.stop();
  const s = await server(t, { dir });
  assert.equal(s.code(), undefined, 'no setup code once there is an owner');
  const again = s.browser();
  again.jar.set('test', cookie);
  assert.equal((await again.who()).email, OWNER);
  assert.equal((await again.notes()).items[0].text, 'kept');

  assert.equal((await again.go('/auth/sign-out')).status, 404, 'a link can’t sign anyone out');
  const out = await again.go('/auth/sign-out', { method: 'POST' });
  assert.equal(out.headers.get('location'), '/auth/sign-in');
  assert.match(out.headers.get('set-cookie'), /^test=; Path=\/; Max-Age=0/);
  assert.equal(await again.who(), null);
  assert.equal((await again.go('/api/collections/notes/records')).status, 401);
});

test('limits: per account whoever asks, and per address; a proxy’s header counts only as far as it is trusted', async (t) => {
  const s = await server(t, { limits: { perAccount: 3, perAddress: 5, windowSeconds: 2 } });
  const owner = await s.claim();
  // Nobody and somebody are counted alike.
  for (const email of [OWNER, 'stranger@example.com']) {
    const answers = [];
    for (let i = 0; i < 4; i++) answers.push(await s.browser({ address: `198.51.100.${i}${email.length}` }).signIn(email, 'not the password'));
    assert.deepEqual(answers.map((r) => r.status), [401, 401, 401, 429]);
    assert.ok(Number(answers[3].headers.get('retry-after')) > 0);
  }
  assert.equal((await s.browser({ address: '198.51.100.99' }).signIn(OWNER, GOOD)).status, 429, 'even with the right password');
  assert.ok(await owner.who(), 'those already signed in carry on');
  await new Promise((r) => setTimeout(r, 3100));
  assert.equal((await s.browser({ address: '198.51.100.99' }).signIn(OWNER, GOOD)).status, 303);

  // One address, many accounts. What the visitor typed in front of the proxy's own entry changes nothing.
  const tries = async (addresses) => {
    const out = [];
    for (const [i, address] of addresses.entries()) out.push((await s.browser({ address }).signIn(`p${i}-${address.length}@example.com`, 'not the password')).status);
    return out;
  };
  assert.deepEqual(await tries([0, 1, 2, 3, 4, 5].map((i) => `10.0.0.${i}, 203.0.113.50`)), [401, 401, 401, 401, 401, 429]);
  assert.deepEqual(await tries([0, 1, 2, 3, 4, 5].map((i) => `2001:db8:7:7::${i}`)), [401, 401, 401, 401, 401, 429], 'one IPv6 network is one visitor');
  assert.deepEqual(await tries(['2001:db8:7:8::1']), [401]);
});

test('many wrong tries at the same moment can’t slip past the limit', async (t) => {
  const s = await server(t, { limits: { perAccount: 5, perAddress: 100 } });
  await s.claim();
  const all = await Promise.all(Array.from({ length: 20 }, () => s.browser().signIn(OWNER, 'not the password')));
  assert.equal(all.filter((r) => r.status === 401).length, 5);
});

test('the visitor’s address, as PocketBase’s own limits see it', async (t) => {
  const seen = async (s, headers) => (await (await fetch(`${s.at}/test/address`, { headers })).json()).address.replace(/\b0+(?=[0-9a-f])/g, '');
  const forged = { 'x-forwarded-for': '1.1.1.1, 2.2.2.2, 3.3.3.3', 'x-session-address': '9.9.9.9', 'x-real-ip': '9.9.9.9', 'cf-connecting-ip': '4.4.4.4' };
  assert.equal(await seen(await server(t, { env: { TRUSTED_PROXY: '' } }), forged), '127.0.0.1', 'no header is believed by default');
  const one = await server(t);
  assert.equal(await seen(one, forged), '3.3.3.3');
  assert.equal(await seen(one, {}), '127.0.0.1');
  assert.equal(await seen(one, { 'x-forwarded-for': 'nonsense' }), '127.0.0.1');
  assert.equal(await seen(one, { 'x-forwarded-for': '::ffff:5.6.7.8' }), '5.6.7.8');
  assert.match(await seen(one, { 'x-forwarded-for': '2001:db8:1:2:3:4:5:6' }), /^2001:db8:1:2:0:0:0:0$/);
  assert.equal(await seen(await server(t, { env: { TRUSTED_PROXY: '2' } }), forged), '2.2.2.2');
  assert.equal(await seen(await server(t, { env: { TRUSTED_PROXY_HEADER: 'cf-connecting-ip' } }), forged), '4.4.4.4');
});

test('wrong settings stop the start, and say why', async (t) => {
  for (const [env, why] of [[{ PUBLIC_URL: 'https://app.test/path' }, /PUBLIC_URL/], [{ TRUSTED_PROXY: 'yes please' }, /TRUSTED_PROXY/], [{ OIDC_ISSUER: 'https://id.test' }, /OIDC_CLIENT_ID/], [{ DEMO: '1' }, /Demo mode/]]) {
    const s = await server(t, { env });
    assert.notEqual(await s.ended, 0);
    assert.match(s.log(), why);
  }
});

test('demo mode: visitors are signed in to the sample account, whose accounts can’t be changed', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'session-test-'));
  const maker = await server(t, { dir, keep: true });
  assert.equal(maker.command('sample-data').code, 0);
  assert.match(maker.command('sample-data').out, /already has accounts/);
  await maker.stop();
  const s = await server(t, { dir, env: { DEMO: '1', INSTANCE_LABEL: 'Preview <1>' } });
  const b = s.browser();
  assert.deepEqual(await b.who().then(({ email, demo, label }) => ({ email, demo, label })), { email: 'sample@example.com', demo: true, label: 'Preview <1>' });
  assert.equal((await b.note('hello')).status, 200);
  assert.equal((await b.go('/auth/people/add', { form: { 'person-email': 'x@example.com', role: 'owner' } })).status, 403);
  await b.go('/auth/sign-out', { method: 'POST' });
  const page = await (await b.go('/auth/sign-in')).text();
  assert.match(page, /Open the demo/);
  assert.match(page, /Preview &lt;1&gt;/);
});

test('the pages’ policy allows exactly their own style and script', async (t) => {
  const s = await server(t);
  const res = await s.browser().go('/auth/setup');
  const html = await res.text(), policy = res.headers.get('content-security-policy');
  for (const tag of ['style', 'script']) {
    const inside = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(html)[1];
    assert.ok(policy.includes(`${tag}-src 'sha256-${createHash('sha256').update(inside).digest('base64')}'`), tag);
  }
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
});
