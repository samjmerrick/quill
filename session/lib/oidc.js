// Optional sign-in with an OpenID Connect provider: code flow with PKCE, state and nonce, always as a full-page redirect.
// The ID token's signature isn't checked, because this runtime can't. It needn't be: the token comes straight from the
// provider over https, never through the browser, which OpenID Connect accepts instead (Core 1.0, 3.1.3.7, point 6).
const { Buffer } = require('buffer');
const { settings } = require('./settings.js');
const { Problem, isLoopback, orNull } = require('./util.js');

const HOUR = 3600_000, SKEW = 60;
const fail = (why) => { throw new Error(`OpenID Connect: ${why}`); };
const base64url = (buffer) => buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64url = (text) => Buffer.from(String(text ?? '').replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString();
const query = (o) => Object.entries(o).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
const callback = () => `${settings().site.origin}/auth/oidc/callback`;

function secure(url, what) {
  const [, protocol, host] = /^(https?):\/\/(\[[^\]]+\]|[^/:?#@]+)(?=[/:?#]|$)/i.exec(url ?? '') ?? fail(`${what} is not an address`);
  if (protocol.toLowerCase() !== 'https' && !isLoopback(host)) fail(`${what} must use https`);
  return url;
}
function getJson(url, init = {}) {
  const res = $http.send({ url, timeout: 10, ...init, headers: { Accept: 'application/json', ...init.headers } });
  const body = res.json;
  if (res.statusCode !== 200 || !body || typeof body !== 'object') fail(`${url.split('?')[0]} answered ${res.statusCode}${body?.error ? ` (${String(body.error).slice(0, 100)})` : ''}`);
  return body;
}

let known = null; // { doc, at }
function discover() {
  const { issuer } = settings().oidc;
  if (known && Date.now() - known.at < HOUR) return known.doc;
  const doc = getJson(`${secure(issuer, 'the issuer').replace(/\/$/, '')}/.well-known/openid-configuration`);
  if (doc.issuer !== issuer) fail(`the provider calls itself ${String(doc.issuer).slice(0, 200)}, not ${issuer}`);
  for (const key of ['authorization_endpoint', 'token_endpoint']) secure(doc[key], key);
  known = { doc, at: Date.now() };
  return doc;
}

/** Where to send the browser, and what to remember in a short-lived cookie until it comes back. */
function start(next) {
  const doc = discover();
  const flow = { state: $security.randomString(43), nonce: $security.randomString(43), verifier: $security.randomString(64), next };
  const params = {
    response_type: 'code', client_id: settings().oidc.clientId, redirect_uri: callback(), scope: 'openid email profile', state: flow.state, nonce: flow.nonce,
    code_challenge: base64url(Buffer.from($security.sha256(flow.verifier), 'hex')), code_challenge_method: 'S256',
  };
  const at = doc.authorization_endpoint;
  return { location: `${at}${at.includes('?') ? '&' : '?'}${query(params)}`, flow: base64url(Buffer.from(JSON.stringify(flow))) };
}

function checkClaims(body, nonce) {
  const { issuer, clientId } = settings().oidc;
  const audience = [].concat(body.aud ?? []);
  const seconds = Date.now() / 1000;
  if (body.iss !== issuer) fail('wrong issuer');
  if (!audience.includes(clientId) || (audience.length > 1 && body.azp !== clientId) || (body.azp && body.azp !== clientId)) fail('the ID token is for another app');
  if (!(body.exp > seconds - SKEW) || body.iat > seconds + SKEW) fail('the ID token has expired');
  if (!body.nonce || !$security.equal(String(body.nonce), nonce)) fail('wrong nonce');
  if (!body.sub || typeof body.sub !== 'string') fail('no subject');
}

/** The person coming back from the provider: { subject, email, next }. */
function finish(params, remembered) {
  const { issuer, clientId, clientSecret } = settings().oidc;
  const flow = orNull(() => JSON.parse(fromBase64url(remembered)));
  if (!flow?.state || !flow.nonce || !flow.verifier || !$security.equal(params.get('state'), flow.state)) throw new Problem('That sign-in took too long or was started elsewhere. Try again.');
  if (params.get('error')) throw new Problem('The sign-in was cancelled.');
  const doc = discover();
  if (params.get('iss') && params.get('iss') !== issuer) fail('the answer came from another provider');
  const form = { grant_type: 'authorization_code', code: params.get('code'), redirect_uri: callback(), code_verifier: flow.verifier };
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
  const methods = doc.token_endpoint_auth_methods_supported ?? ['client_secret_basic'];
  if (!clientSecret) form.client_id = clientId;
  else if (methods.includes('client_secret_basic')) headers.Authorization = `Basic ${Buffer.from(`${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`).toString('base64')}`;
  else Object.assign(form, { client_id: clientId, client_secret: clientSecret });
  const tokens = getJson(doc.token_endpoint, { method: 'POST', headers, body: query(form) });
  let who = orNull(() => JSON.parse(fromBase64url(tokens.id_token.split('.')[1]))) ?? fail('no ID token');
  checkClaims(who, flow.nonce);
  const subject = who.sub;
  if (!who.email && doc.userinfo_endpoint) {
    who = getJson(secure(doc.userinfo_endpoint, 'userinfo_endpoint'), { headers: { Authorization: `Bearer ${tokens.access_token}` } });
    if (who.sub !== subject) fail('the user info is about someone else');
  }
  // Some providers send the text "true". Anything else means the provider doesn't vouch for the address.
  const verified = who.email_verified === true || who.email_verified === 'true';
  return { subject, email: verified && typeof who.email === 'string' ? who.email : null, next: flow.next };
}

module.exports = { start, finish };
