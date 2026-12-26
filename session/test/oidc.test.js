import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { OWNER, server } from './helper.js';

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** A stand-in provider. `state` says what it answers and records what it was asked. */
async function provider(t, state) {
  const http = createServer(async (req, res) => {
    const send = (body, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.url === '/.well-known/openid-configuration') return send({ issuer: state.issuer, authorization_endpoint: `${state.issuer}/authorize`, token_endpoint: `${state.issuer}/token`, userinfo_endpoint: `${state.issuer}/me` });
    if (req.url === '/me') return send(state.me);
    let body = ''; for await (const chunk of req) body += chunk;
    const form = new URLSearchParams(body);
    state.seen = { form, headers: req.headers };
    if (createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') !== state.challenge) return send({ error: 'invalid_grant' }, 400);
    const now = Date.now() / 1000;
    const claims = { iss: state.issuer, aud: 'client', exp: now + 300, iat: now, nonce: state.nonce, sub: 'subject-1', email: OWNER, email_verified: true, ...state.claims };
    return send({ access_token: 'access', id_token: `${b64({ alg: 'RS256' })}.${b64(claims)}.signature` });
  });
  await new Promise((r) => http.listen(0, '127.0.0.1', r));
  t.after(() => http.close());
  state.issuer = `http://127.0.0.1:${http.address().port}`;
}

test('OpenID Connect: a full-page redirect that signs in existing accounts only', async (t) => {
  const state = {};
  await provider(t, state);
  const s = await server(t, { limits: { perAddress: 1000 }, env: { OIDC_ISSUER: state.issuer, OIDC_CLIENT_ID: 'client', OIDC_CLIENT_SECRET: 'se:cret', OIDC_NAME: 'Example ID' } });
  const owner = await s.claim();
  await s.join(owner, 'second@example.com');
  const attempt = async (claims = {}, { b = s.browser(), callback = {}, next = '', me, nonce } = {}) => {
    Object.assign(state, { claims, me });
    const start = await b.go(`/auth/oidc/start${next}`);
    const url = new URL(start.headers.get('location'));
    Object.assign(state, { nonce: nonce ?? url.searchParams.get('nonce'), challenge: url.searchParams.get('code_challenge') });
    const params = new URLSearchParams({ code: 'the-code', state: url.searchParams.get('state'), ...callback });
    return { b, url, start, res: await b.go(`/auth/oidc/callback?${params}`) };
  };

  assert.match(await (await s.browser().go('/auth/sign-in')).text(), /Continue with Example ID/);
  const { b, url, start, res } = await attempt({}, { next: '?next=%2Fsaved' });
  assert.deepEqual(['response_type', 'code_challenge_method', 'redirect_uri', 'scope'].map((k) => url.searchParams.get(k)), ['code', 'S256', `${s.site}/auth/oidc/callback`, 'openid email profile']);
  assert.match(start.headers.get('set-cookie'), /^test_oidc=.*Max-Age=600; HttpOnly; SameSite=Lax$/);
  assert.equal(res.headers.get('location'), '/saved', s.log());
  assert.equal((await b.who()).email, OWNER);
  assert.deepEqual([...b.jar.keys()], ['test'], 'the short-lived cookie is gone');
  assert.equal(state.seen.headers.authorization, `Basic ${Buffer.from('client:se%3Acret').toString('base64')}`);
  assert.equal((await attempt({ email: undefined }, { me: { sub: 'subject-1', email: OWNER.toUpperCase(), email_verified: 'true' } })).res.status, 303, 'an email only in the user info');

  const now = Date.now() / 1000;
  const cases = {
    'a stranger': [{ email: 'stranger@example.com' }, {}, 403], 'an unverified email': [{ email_verified: false }, {}, 403], 'another person with that email': [{ sub: 'subject-2' }, {}, 403],
    'a person already tied to another account': [{ email: 'second@example.com' }, {}, 403],
    'another issuer': [{ iss: 'https://evil.test' }, {}, 502], 'another app': [{ aud: 'other' }, {}, 502], 'a shared audience': [{ aud: ['client', 'other'] }, {}, 502], 'an old token': [{ exp: now - 120 }, {}, 502],
    'another nonce': [{}, { nonce: 'x' }, 502], 'no subject': [{ sub: '' }, {}, 502], 'user info about someone else': [{ email: undefined }, { me: { sub: 'x', email: OWNER, email_verified: true } }, 502],
    'another state': [{}, { callback: { state: 'x' } }, 400], cancelled: [{}, { callback: { error: 'access_denied' } }, 400], 'another provider’s answer': [{}, { callback: { iss: 'https://evil.test' } }, 502],
  };
  for (const [name, [claims, options, status]] of Object.entries(cases)) {
    const { b: who, res: answer } = await attempt(claims, options);
    assert.equal(answer.status, status, name);
    assert.equal(await who.who(), null, name);
  }
  assert.equal(s.people('list').out.trim().split('\n').length, 2, 'no account was made');
  assert.equal((await s.browser().go('/auth/oidc/callback?code=x&state=y')).status, 400, 'started elsewhere');
});

test('without its settings there is no such thing', async (t) => {
  const s = await server(t);
  await s.claim();
  assert.equal((await s.browser().go('/auth/oidc/start')).status, 404);
  assert.ok(!(await (await s.browser().go('/auth/sign-in')).text()).includes('Continue with'));
});
