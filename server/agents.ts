// Connecting agents (MCP clients) and answering them: OAuth's addresses, the page that asks the person, and the
// way in to /mcp. The records, the rules about codes and tokens, and the list of connected agents are in PocketBase
// (pocketbase/hooks/lib/agents.js); this holds nothing, and can't act for anyone without their sign-in or their agent's token.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isIPv6 } from 'node:net';
import type { Accounts } from '../src/agent/accounts';
import { SignedOut, Unreachable } from '../src/agent/accounts';
import { call } from '../src/agent/call';
import { body, json, TooLarge } from './http';
import { answer } from './mcp';
import { esc, hidden, sendPage, type Page } from './pages';
import { INTERNAL, type Database } from './pocketbase';
import { clientAddress, redirectAllowed, type Settings } from './settings';

const PARAMS = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource'];
const DEMO = 'Agents can’t be connected to the demo.';
const HOUR = 3600_000;
const PER_ADDRESS = 10; // registrations an hour

/** A refusal, in OAuth's words. */
class Refused extends Error {
  constructor(readonly code: string, message: string, readonly status = 400) { super(message); }
}
interface Person { id: string; email: string }
type Fields = Record<string, string>;

/** Where an answer goes, in words. */
export const place = (uri: string) => { const u = new URL(uri); return u.protocol === 'http:' ? `a program on this device (${u.host})` : u.host; };

/** A client's name is whatever it says it is. Only what can't be read, or could reorder the text around it, is taken out. */
export function cleanName(name: unknown) {
  const text = typeof name === 'string' ? name.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim() : '';
  return [...text].slice(0, 60).join('') || 'An app without a name';
}

/** Parameters as an object. One given twice is refused, so nobody else can read it differently from us. */
function fields(search: URLSearchParams): Fields {
  const out: Fields = Object.create(null);
  for (const [k, v] of search) {
    if (k in out) throw new Refused('invalid_request', `“${k.slice(0, 40)}” was given twice.`);
    out[k] = v;
  }
  return out;
}

// ---------- the pages ----------

export const consentPage = (r: { name: string; redirectUri: string }, p: Fields, who: Person): Page => ({
  title: `Let “${r.name}” use Quill?`,
  body: `<p class="note">You are signed in as ${esc(who.email)}. It will act as you, and be able to:</p>
<ul>
<li>Read your private notes, and those in your workspaces</li>
<li>Add and change notes, and move them to the trash</li>
<li>Fetch images from the web to put in notes</li>
</ul>
<p>If you allow it, access goes to <strong>${esc(place(r.redirectUri))}</strong>. The app chose its own name, so only go on if you have just started connecting it yourself.</p>
<form method="post" action="/oauth/authorize">
${PARAMS.filter((k) => p[k] !== undefined).map((k) => hidden(k, p[k])).join('\n')}
${hidden('account', who.id)}
<button class="main" type="submit" name="decision" value="allow">Allow</button>
<button class="main second" type="submit" name="decision" value="cancel">Cancel</button>
</form>
<p class="hint">You can disconnect it at any time, in Quill’s Settings, under Connected agents.</p>`,
});

// ---------- the addresses ----------

export function createAgents({ settings: s, db, accounts, now = Date.now }: { settings: Settings; db: Database; accounts: Accounts; now?: () => number }) {
  const origin = s.publicUrl, resource = `${origin}/mcp`;
  const show = (res: ServerResponse, page: Page) => sendPage(res, s.label, page);

  /** Asks the hooks. `as` sends the person's own sign-in along, and passes a renewed one back. */
  async function ask<T>(what: string, data: unknown = {}, as?: { req: IncomingMessage; res: ServerResponse }): Promise<T> {
    const answered = await fetch(`${db.url}/internal/${what}`, {
      method: 'POST',
      headers: { [INTERNAL]: db.key, 'Content-Type': 'application/json', ...(as ? { Cookie: as.req.headers.cookie ?? '' } : {}) },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => { throw new Unreachable(); });
    if (answered.status === 401) throw new SignedOut('Sign in again.');
    if (!answered.ok) throw new Error(`${what}: PocketBase said ${answered.status}`);
    const renewed = answered.headers.getSetCookie();
    if (as && renewed.length && !as.res.headersSent) as.res.setHeader('Set-Cookie', renewed);
    const out = await answered.json() as T & { error?: string; error_description?: string; status?: number };
    if (out?.error) throw new Refused(out.error, out.error_description ?? '', out.status);
    return out;
  }
  const signedIn = (req: IncomingMessage, res: ServerResponse) => ask<Person | null>('me', {}, { req, res });
  /** To the app's own sign-in, and back here after it. */
  const signIn = (res: ServerResponse, next: string) => void res.writeHead(303, { Location: `/auth/sign-in?next=${encodeURIComponent(next)}`, 'Cache-Control': 'no-store' }).end();
  /** Whether a form came from a page of ours. Browsers always say, on a POST. */
  const ours = (req: IncomingMessage) => { if (req.headers.origin !== origin) throw new Refused('access_denied', 'This form was sent from another address.', 403); };
  const form = async (req: IncomingMessage) => {
    if (!/^application\/x-www-form-urlencoded\b/i.test(req.headers['content-type'] ?? '')) throw new Refused('invalid_request', 'Send a form.', 415);
    return fields(new URLSearchParams(await body(req, 20_000)));
  };

  // Registering is open to anyone, so it's limited by address. One IPv6 customer has a whole /64.
  const tries = new Map<string, { n: number; until: number }>();
  function limit(address: string) {
    const key = isIPv6(address) ? new URL(`http://[${address.split('%')[0]}]`).hostname.slice(1, -1).split(':').slice(0, 4).join(':') : address;
    for (const [k, t] of tries) if (t.until <= now()) tries.delete(k);
    const t = tries.get(key) ?? { n: 0, until: now() + HOUR };
    if (t.n >= PER_ADDRESS || (!tries.has(key) && tries.size >= 10_000)) throw new Refused('temporarily_unavailable', 'Too many registrations. Try again later.', 429);
    t.n++;
    tries.set(key, t);
  }

  async function register(req: IncomingMessage) {
    if (s.demo) throw new Refused('access_denied', DEMO, 403);
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) throw new Refused('invalid_client_metadata', 'Send JSON.', 415);
    let b: Record<string, unknown>;
    try { b = JSON.parse(await body(req, 20_000)) ?? {}; } catch (e) { if (e instanceof TooLarge) throw e; throw new Refused('invalid_client_metadata', 'Send JSON.'); }
    const uris = b.redirect_uris;
    if (!Array.isArray(uris) || !uris.length || uris.length > 10 || !uris.every((u) => redirectAllowed(s.redirects, u))) {
      throw new Refused('invalid_redirect_uri', 'This server doesn’t allow connecting an app at that address.');
    }
    limit(clientAddress(req, s));
    const made = await ask<object>('register', { name: cleanName(b.client_name), redirect_uris: uris });
    return { ...made, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] };
  }

  /** There is one resource here. A client that names one must name this. */
  const checkResource = (p: Fields) => { if (p.resource && p.resource !== resource) throw new Refused('invalid_target', `The resource here is ${resource}.`); };

  async function checked(p: Fields) {
    const client = /^[a-z0-9]{1,30}$/.test(p.client_id ?? '') ? await ask<{ id: string; name: string; redirect_uris: string[] } | null>('client', { id: p.client_id }) : null;
    if (!client) throw new Refused('invalid_client', 'Quill doesn’t know this app. Remove the connection in the app and add it again.');
    if (!client.redirect_uris.includes(p.redirect_uri) || !redirectAllowed(s.redirects, p.redirect_uri)) throw new Refused('invalid_request', 'The app asked for the answer to go to an address it didn’t register.');
    if (p.response_type !== 'code' || p.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(p.code_challenge ?? '')) {
      throw new Refused('invalid_request', 'The app asked in a way Quill doesn’t support: it must use an authorization code with PKCE (S256).');
    }
    checkResource(p);
    return { clientId: client.id, name: client.name, redirectUri: p.redirect_uri, challenge: p.code_challenge, state: p.state as string | undefined };
  }

  /** Back to the app. Not a redirect: browsers apply the consent page's form-action to every address a form's answer
   *  leads on to, and the app may send people anywhere next. */
  function sendBack(res: ServerResponse, r: { redirectUri: string; state?: string }, answer: Record<string, string>, title: string) {
    const to = new URL(r.redirectUri);
    for (const [k, v] of Object.entries({ ...answer, state: r.state, iss: origin })) if (v !== undefined) to.searchParams.set(k, v);
    show(res, { title, body: `<p>Going back to ${esc(place(r.redirectUri))}. <a href="${esc(to.href)}">Continue</a> if nothing happens.</p>`, headers: { Refresh: `0; url=${to.href}` } });
  }

  async function authorize(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (s.demo) return show(res, { title: 'Connect an agent', body: `<p>${DEMO}</p>`, status: 403 });
    const posted = req.method === 'POST';
    if (posted) ours(req);
    if (url.search.length > 4000) throw new Refused('invalid_request', 'The app’s request is too long.');
    const p = posted ? await form(req) : fields(url.searchParams);
    const r = await checked(p);
    const who = await signedIn(req, res);
    if (!who) return signIn(res, `/oauth/authorize?${new URLSearchParams(PARAMS.filter((k) => p[k] !== undefined).map((k) => [k, p[k]]))}`);
    if (posted && p.decision === 'cancel') return sendBack(res, r, { error: 'access_denied' }, 'Not connected');
    // Someone else may have signed in since the page was shown: it must be the person named on it who agrees.
    if (posted && p.decision === 'allow' && p.account === who.id) {
      const { code } = await ask<{ code: string }>('approve', { client_id: r.clientId, redirect_uri: r.redirectUri, challenge: r.challenge }, { req, res });
      return sendBack(res, r, { code }, 'Connected');
    }
    show(res, consentPage(r, p, who));
  }

  // Agents aren't web pages. A page may only call from here, or from an app that could be connected.
  const mayCall = (from: string | undefined) => {
    if (!from || from === origin) return true;
    const u = URL.parse(from);
    return s.redirects.some((r) => ('host' in r ? u?.protocol === 'http:' && u.hostname === r.host : r.origin === from));
  };
  async function mcp(req: IncomingMessage, res: ServerResponse) {
    if (!mayCall(req.headers.origin)) return json(res, 403, { error: 'forbidden', error_description: 'Wrong origin.' });
    const token = /^Bearer ([\w-]{1,100})$/i.exec(req.headers.authorization ?? '')?.[1];
    const person = token && !s.demo ? await ask<{ token: string } | null>('act', { access_token: token }) : null;
    if (!person) return again(req, res);
    if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' }, { Allow: 'POST' });
    let message: Record<string, unknown> | null = null;
    try { message = JSON.parse(await body(req, 2_000_000)); } catch (e) { if (e instanceof TooLarge) throw e; }
    if (!message || typeof message !== 'object' || Array.isArray(message)) return json(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Send one JSON-RPC message.' } });
    try {
      const reply = await answer(message, (name, args) => call(accounts, person.token, name, args, (id) => `${origin}/n/${id}`), origin);
      if (reply) json(res, 200, reply); else res.writeHead(202).end();
    } catch (e) {
      if (e instanceof SignedOut) return again(req, res); // removed, or a new password, since the check a moment ago
      throw e;
    }
  }
  const again = (req: IncomingMessage, res: ServerResponse) => json(res, 401, { error: 'invalid_token', error_description: 'Connect to Quill again.' }, {
    'WWW-Authenticate': `Bearer ${req.headers.authorization ? 'error="invalid_token", ' : ''}resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
  });

  const metadata: Record<string, object> = {
    '/.well-known/oauth-protected-resource': { resource, authorization_servers: [origin], bearer_methods_supported: ['header'], resource_name: 'Quill' },
    '/.well-known/oauth-authorization-server': {
      issuer: origin, authorization_endpoint: `${origin}/oauth/authorize`, token_endpoint: `${origin}/oauth/token`, registration_endpoint: `${origin}/oauth/register`,
      response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'], authorization_response_iss_parameter_supported: true,
    },
  };

  /** Answers a request about agents. False if it's for something else. */
  return async function handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const path = url.pathname, route = `${req.method} ${path}`;
    const about = metadata[path.replace(/\/mcp$/, '')];
    const page = ['GET /oauth/authorize', 'POST /oauth/authorize'].includes(route);
    try {
      if (path === '/mcp') await mcp(req, res);
      else if (about && req.method === 'GET') json(res, 200, about);
      else if (path === '/oauth/authorize' && page) await authorize(req, res, url);
      else if (route === 'POST /oauth/register') json(res, 201, await register(req));
      else if (route === 'POST /oauth/token') {
        const p = await form(req);
        checkResource(p);
        json(res, 200, await ask('token', p));
      } else if (path.startsWith('/oauth/') || path.startsWith('/.well-known/')) json(res, 404, { error: 'not_found' });
      else return false;
    } catch (e) {
      const [status, code, message] = e instanceof Refused ? [e.status, e.code, e.message]
        : e instanceof TooLarge ? [413, 'invalid_request', 'That is too big.']
        : e instanceof SignedOut ? [401, 'access_denied', 'Your sign-in has ended. Sign in again.']
        : e instanceof Unreachable ? [503, 'temporarily_unavailable', e.message] : [500, 'server_error', 'Something went wrong.'];
      if (status === 500) console.error('quill agents:', e);
      if (res.headersSent) res.destroy();
      else if (page) show(res, { title: 'That didn’t work', body: `<p>${esc(message)}</p>\n<p><a href="/">Continue to Quill</a></p>`, status: status as number });
      else json(res, status as number, { error: code, error_description: message }, status === 429 ? { 'Retry-After': '3600' } : {});
    }
    return true;
  };
}
