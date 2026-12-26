// Agents over MCP, as a client written by someone else meets them: the MCP SDK's own OAuth client connects, a person
// agrees on the consent page, and every tool is called. Then what an attacker would try.
import { auth, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { EventSource } from 'eventsource';
import { createHash, randomBytes } from 'node:crypto';
import type PocketBase from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { TOOLS } from '../src/agent/tools';
import { FORMAT } from '../src/lib/sync';
import { accept, createWorkspace, invite, readWorkspaces, removeMember, readMembers } from '../src/lib/workspaces';
import { account, asAdmin, cookieFor, cookieIn, jar, PASSWORD, person, post, QUILL, signedIn } from './quill';

(globalThis as { EventSource?: unknown }).EventSource = EventSource;
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const CALLBACK = 'http://localhost:4321/callback';
const MCP = `${QUILL}/mcp`;
const H = { headers: { 'X-Quill-Format': FORMAT } };

const inputs = (html: string) => Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map((m) => [m[1], m[2].replace(/&amp;/g, '&').replace(/&quot;/g, '"')]));
/** Where a page sends the browser on to. */
const onward = (res: Response) => new URL(/url=(.*)$/.exec(res.headers.get('refresh') ?? '')![1]);

/** Opens the consent page and presses a button on it. */
async function consent(url: string | URL, cookie: string, decision = 'allow', change: Record<string, string> = {}) {
  const page = await fetch(url, { headers: { Cookie: cookie }, redirect: 'manual' });
  const html = await page.text();
  if (page.status !== 200) throw new Error(`${page.status} ${/<p>(.*?)<\/p>/.exec(html)?.[1]}`);
  return { html, headers: page.headers, answer: await post('/oauth/authorize', { ...inputs(html), decision, ...change }, { Cookie: cookie }) };
}

class Provider implements OAuthClientProvider {
  info?: Any; kept?: Any; verifier = ''; asked?: URL;
  redirectUrl = CALLBACK;
  clientMetadata = { client_name: 'Test agent', redirect_uris: [CALLBACK], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] };
  state() { return 'state-1'; }
  clientInformation() { return this.info as never; }
  saveClientInformation(i: Any) { this.info = i; }
  tokens() { return this.kept as never; }
  saveTokens(t: Any) { this.kept = t; }
  redirectToAuthorization(u: URL) { this.asked = u; }
  saveCodeVerifier(v: string) { this.verifier = v; }
  codeVerifier() { return this.verifier; }
}
/** Connects an agent for someone, all of it done by the SDK but the person's part. */
async function connect(pb: PocketBase) {
  const provider = new Provider();
  expect(await auth(provider, { serverUrl: MCP })).toBe('REDIRECT');
  const { answer } = await consent(provider.asked!, jar(pb).cookie);
  const back = onward(answer);
  expect(back.searchParams.get('state')).toBe('state-1');
  expect(await auth(provider, { serverUrl: MCP, authorizationCode: back.searchParams.get('code')! })).toBe('AUTHORIZED');
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(MCP), { authProvider: provider }));
  const tool = async (name: string, args: Any = {}): Promise<Any> => {
    const r = await client.callTool({ name: `quill_${name}`, arguments: args }) as Any;
    if (r.isError) throw new Error(r.content[0].text);
    return JSON.parse(r.content[0].text);
  };
  return { provider, client, tool };
}

// The same by hand, to get each part wrong.
const s256 = (v: string) => createHash('sha256').update(v).digest('base64url');
const token = (form: Record<string, string>) => fetch(`${QUILL}/oauth/token`, { method: 'POST', body: new URLSearchParams(form) });
let registered: Promise<string> | null = null;
/** One registration for all of these: they're limited to ten an hour from an address. */
const clientId = () => (registered ??= register([CALLBACK]).then(async (r) => (await r.json() as Any).client_id));
const register = (redirect_uris: unknown, client_name: unknown = 'By hand') =>
  fetch(`${QUILL}/oauth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name, redirect_uris }) });
const request = async (change: Record<string, string> = {}, verifier = randomBytes(32).toString('base64url')) => ({
  verifier,
  url: `${QUILL}/oauth/authorize?${new URLSearchParams({ response_type: 'code', client_id: await clientId(), redirect_uri: CALLBACK, code_challenge: s256(verifier), code_challenge_method: 'S256', state: 's', resource: MCP, ...change })}`,
});
async function code(cookie: string) {
  const { url, verifier } = await request();
  const { answer } = await consent(url, cookie);
  return { grant_type: 'authorization_code', code: onward(answer).searchParams.get('code')!, code_verifier: verifier, redirect_uri: CALLBACK, client_id: await clientId(), resource: MCP };
}
const works = async (access: string) => (await fetch(MCP, { method: 'POST', headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' })).status === 200;
const swap = async (form: Record<string, string>) => { const r = await token(form); return { status: r.status, ...await r.json() as Any } as Any; };

describe('an agent', () => {
  it('connects as the MCP SDK does it, and can call every tool, by the names there have always been', async () => {
    const me = await signedIn(await person());
    const { client, tool } = await connect(me);
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(TOOLS.map((t) => `quill_${t.name}`));
    expect(client.getInstructions()).toContain('quill_format_guide');
    const called = new Set<string>();
    const use = (name: string, args?: Any) => { called.add(name); return tool(name, args); };

    expect(JSON.stringify(await use('format_guide'))).toContain('Markdown');
    expect(await use('list_workspaces')).toEqual({ workspaces: [] });
    const page = (await use('create_page', { title: 'Plan', markdown: 'First\n\nSecond' })).made;
    expect(page.url ?? page.link).toBe(`${QUILL}/n/${page.id}`);
    await use('append', { page: page.id, markdown: 'Third' });
    await use('replace_block', { page: page.id, index: (await use('read_page', { page: page.id })).blocks?.find((b: Any) => b.markdown === 'Second')?.index ?? 1, expect: 'Second', markdown: 'Changed' });
    expect((await use('read_page', { page: page.id })).markdown).toBe('First\n\nChanged\n\nThird');
    await use('update_page', { page: page.id, title: 'The plan' });
    expect(JSON.stringify(await use('search', { query: 'changed' }))).toContain(page.id);
    const other = (await use('create_page', { title: 'Other' })).made.id;
    await use('move_page', { page: other, parent: page.id });
    expect(JSON.stringify(await use('list_pages'))).toContain(other);
    await use('trash_page', { page: other });
    await use('restore_page', { page: other });
    const db = (await use('create_database', { title: 'Books', columns: [{ name: 'Pages', type: 'number' }], rows: [{ title: 'One', values: { Pages: 1 } }] })).made.id;
    await use('add_column', { database: db, column: { name: 'Read', type: 'checkbox' } });
    await use('add_rows', { database: db, rows: [{ title: 'Two' }] });
    const { rows } = await use('read_database', { database: db });
    expect(rows).toHaveLength(2);
    await use('update_rows', { rows: [{ row: rows[0].id, values: { Read: true } }] });
    await use('add_view', { database: db, name: 'Done', layout: 'gallery' });
    const board = (await use('create_page', { title: 'Board', whiteboard: true })).made.id;
    const [sticky] = (await use('add_to_whiteboard', { board, items: [{ type: 'sticky', text: 'Hi' }] })).items;
    await use('update_whiteboard', { board, items: [{ id: sticky, text: 'Hello' }] });
    expect(JSON.stringify((await use('read_page', { page: board })).items)).toContain('Hello');
    expect(TOOLS.map((t) => t.name).filter((t) => !called.has(t))).toEqual([]);
    // What it made is the person's own.
    expect((await me.collection('quill_updates').getFullList(H)).every((r) => r.owner === me.authStore.record!.id)).toBe(true);
    await client.close();
  });

  it('reaches only its own person’s notes, and a workspace only while they’re in it', async () => {
    const [annEmail, bobEmail] = [await person('ann'), await person('bob')];
    const [ann, bob] = [await signedIn(annEmail), await signedIn(bobEmail)];
    const forAnn = await connect(ann), forBob = await connect(bob);
    const secret = (await forAnn.tool('create_page', { title: 'Ann’s secret', markdown: 'hidden' })).made.id;
    await expect(forBob.tool('read_page', { page: secret })).rejects.toThrow(/No page/);
    expect(JSON.stringify(await forBob.tool('search', { query: 'secret' }))).not.toContain(secret);

    const ws = await createWorkspace(ann, 'Shared');
    const shared = (await forAnn.tool('create_page', { title: 'Ours', workspace: ws.id })).made.id;
    await expect(forBob.tool('read_page', { page: shared, workspace: ws.id })).rejects.toThrow(/No workspace/);
    await invite(ann, ws.id, bobEmail);
    await accept(bob, (await readWorkspaces(bob)).invitations[0].id);
    expect((await forBob.tool('read_page', { page: shared, workspace: ws.id })).title).toBe('Ours');
    await removeMember(ann, (await readMembers(ann, ws.id))[0].id);
    await expect(forBob.tool('read_page', { page: shared, workspace: ws.id })).rejects.toThrow(/No workspace/);
  });

  it('is asked for on a page that says who and where, can’t be framed, and needs a sign-in', async () => {
    const cookie = await cookieFor(await person());
    const { url } = await request();
    const out = await fetch(url, { redirect: 'manual' });
    expect(out.status).toBe(303);
    const to = new URL(out.headers.get('location')!, QUILL);
    expect(to.pathname).toBe('/auth/sign-in');
    expect(new URL(to.searchParams.get('next')!, QUILL).searchParams.get('client_id')).toBe(await clientId());

    const { html, headers, answer } = await consent(url, cookie, 'cancel');
    expect(html).toContain('Let “By hand” use Quill?');
    expect(html).toContain('a program on this device (localhost:4321)');
    expect(headers.get('cache-control')).toBe('no-store, no-transform');
    expect(headers.get('x-frame-options')).toBe('DENY');
    expect(headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(onward(answer).searchParams.get('error')).toBe('access_denied');
    const odd = await (await register([CALLBACK], '<b>Claude\u202e\n</b>')).json() as Any;
    expect((await (await fetch((await request({ client_id: odd.client_id })).url, { headers: { Cookie: cookie } })).text())).toContain('&lt;b&gt;Claude &lt;/b&gt;');
  });

  it('is listed for its person, who can disconnect it', async () => {
    const [me, other] = [await signedIn(await person()), await signedIn(await person())];
    const form = await swap(await code(jar(me).cookie));
    expect(await works(form.access_token)).toBe(true);
    const list = async (who: PocketBase) => (await account('/agents', jar(who).cookie)).json() as Promise<Any>;
    expect((await account('/agents', jar(me).cookie)).headers.get('cache-control')).toBe('no-store, no-transform');
    expect(await list(other)).toEqual({ agents: [], address: `${QUILL}/mcp` });
    const [agent] = (await list(me)).agents;
    expect(agent).toMatchObject({ where: 'This device' });
    expect(Date.now() - agent.used).toBeLessThan(60_000);
    expect(JSON.stringify(agent)).not.toContain(form.access_token);
    const { id } = agent;
    expect((await account('/agents', '')).status).toBe(401);
    expect((await account('/agents', jar(me).cookie, { id }, { Origin: 'https://evil.example' })).status).toBe(403);
    // A page left open by someone else, before this person signed in.
    expect((await account('/agents', jar(me).cookie, { id }, { 'X-Session-Person': other.authStore.record!.id })).status).toBe(401);
    await account('/agents', jar(other).cookie, { id });
    expect(await works(form.access_token)).toBe(true);
    expect((await (await account('/agents', jar(me).cookie, { id })).json() as Any).agents).toEqual([]);
    expect(await works(form.access_token)).toBe(false);
    expect((await swap({ grant_type: 'refresh_token', refresh_token: form.refresh_token, client_id: await clientId() })).error).toBe('invalid_grant');
  });
});

describe('someone who isn’t meant to', () => {
  it('can’t send a code anywhere but where an allowed app registered', async () => {
    const cookie = await cookieFor(await person());
    for (const uri of ['https://evil.example/cb', 'https://claude.ai.evil.example/api/mcp/auth_callback', 'https://claude.ai/api/mcp/auth_callback/../x', 'http://localhost.evil.example/', 'http://localhost@evil.example/', 'http://192.168.0.9/cb', 'javascript:alert(1)', `${CALLBACK}#x`]) {
      expect((await register([uri])).status, uri).toBe(400);
    }
    for (const change of <Record<string, string>[]>[{ redirect_uri: 'http://localhost:4321/other' }, { redirect_uri: `${CALLBACK}?x=1` }, { client_id: 'aaaaaaaaaaaaaaa' }, { code_challenge_method: 'plain' }, { response_type: 'token' }, { resource: 'https://other.example/mcp' }]) {
      const res = await fetch((await request(change)).url, { headers: { Cookie: cookie }, redirect: 'manual' });
      expect(res.status, JSON.stringify(change)).toBe(400);
      expect(res.headers.get('refresh') ?? res.headers.get('location')).toBeNull();
    }
    const { url } = await request();
    expect((await fetch(`${url}&redirect_uri=${encodeURIComponent(CALLBACK)}`, { headers: { Cookie: cookie } })).status).toBe(400); // twice
  });

  it('can’t make a person agree from another site, or as whoever signed in since', async () => {
    const [alice, bob] = [await cookieFor(await person()), await cookieFor(await person())];
    const { url } = await request();
    const fields = inputs(await (await fetch(url, { headers: { Cookie: alice } })).text());
    for (const Origin of ['https://evil.example', 'null', '']) {
      const res = await fetch(`${QUILL}/oauth/authorize`, { method: 'POST', headers: { Cookie: alice, ...(Origin ? { Origin } : {}) }, body: new URLSearchParams({ ...fields, decision: 'allow' }) });
      expect(res.status).toBe(403);
      expect(res.headers.get('refresh')).toBeNull();
    }
    const asBob = await post('/oauth/authorize', { ...fields, decision: 'allow' }, { Cookie: bob });
    expect(asBob.headers.get('refresh')).toBeNull(); // asked again, by name
    expect((await fetch(MCP, { method: 'POST', headers: { Origin: 'https://evil.example' }, body: '{}' })).status).toBe(403);
  });

  it('can’t use a stolen code, and one used twice ends what it started', async () => {
    const cookie = await cookieFor(await person());
    const good = await code(cookie);
    const wrong = await code(cookie);
    expect((await swap({ ...wrong, code_verifier: randomBytes(32).toString('base64url') })).error).toBe('invalid_grant');
    expect((await swap(wrong)).error).toBe('invalid_grant'); // a wrong try used it up
    expect((await swap({ ...await code(cookie), redirect_uri: 'http://localhost:4321/other' })).error).toBe('invalid_grant');
    const { code_verifier: _, ...without } = await code(cookie);
    expect((await swap(without)).error).toBe('invalid_grant');
    expect((await swap({ ...await code(cookie), resource: 'https://other.example/mcp' })).error).toBe('invalid_target');

    const got = await swap(good);
    expect(got).toMatchObject({ status: 200, token_type: 'Bearer', expires_in: 3600 });
    expect(await works(got.access_token)).toBe(true);
    expect((await swap(good)).error).toBe('invalid_grant');
    expect(await works(got.access_token)).toBe(false);
  });

  it('is cut off by using a refresh token that was used before', async () => {
    const cookie = await cookieFor(await person());
    const client_id = await clientId();
    const again = (refresh_token: string) => swap({ grant_type: 'refresh_token', refresh_token, client_id });
    const one = await swap(await code(cookie));
    const two = await again(one.refresh_token);
    expect(await works(one.access_token)).toBe(false);
    expect(await works(two.access_token)).toBe(true);
    const three = await again(two.refresh_token);
    // The first is two behind now: someone has a copy.
    expect((await again(one.refresh_token)).error).toBe('invalid_grant');
    expect(await works(three.access_token)).toBe(false);
    expect((await again(three.refresh_token)).error).toBe('invalid_grant');

    // An answer lost on the way can be asked for again at once, but then only one of the two pairs goes on.
    const a = await swap(await code(cookie));
    const b = await again(a.refresh_token), c = await again(a.refresh_token);
    expect([await works(b.access_token), await works(c.access_token)]).toEqual([false, true]);
    expect((await again(b.refresh_token)).error).toBe('invalid_grant');
    expect(await works(c.access_token)).toBe(false);
  });

  it('loses their agent with a new password, and with their account', async () => {
    const me = await signedIn(await person());
    const cookie = jar(me).cookie;
    const before = await swap(await code(cookie));
    expect(await works(before.access_token)).toBe(true);
    const waiting = await code(cookie);
    const changed = await account('/account/password', cookie, { password: PASSWORD, 'new-password': 'another invented one' });
    expect(changed.status).toBe(200);
    expect(await works(before.access_token)).toBe(false);
    expect((await swap({ grant_type: 'refresh_token', refresh_token: before.refresh_token, client_id: await clientId() })).error).toBe('invalid_grant');
    expect((await swap(waiting)).error).toBe('invalid_grant');

    const after = await swap(await code(cookieIn(changed)));
    expect(await works(after.access_token)).toBe(true);
    await (await asAdmin()).collection('users').delete(me.authStore.record!.id);
    expect(await works(after.access_token)).toBe(false);
    expect((await swap({ grant_type: 'refresh_token', refresh_token: after.refresh_token, client_id: await clientId() })).error).toBe('invalid_grant');
  });

  it('finds no codes, tokens or PocketBase sign-ins in the database', async () => {
    const got = await swap(await code(await cookieFor(await person())));
    const admin = await asAdmin();
    const all = JSON.stringify(await Promise.all(['quill_agent_clients', 'quill_agent_grants', 'quill_agent_codes', 'quill_agent_retired'].map((c) => admin.collection(c).getFullList())));
    expect(all).toContain(createHash('sha256').update(got.access_token).digest('hex'));
    for (const secret of [got.access_token, got.refresh_token, 'eyJ']) expect(all).not.toContain(secret);
    const me = await signedIn(await person());
    for (const c of ['quill_agent_clients', 'quill_agent_grants', 'quill_agent_codes', 'quill_invite_links']) await expect(me.collection(c).getFullList()).rejects.toThrow();
  });
});
