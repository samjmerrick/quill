// Who gets in, and who sees what, over HTTP as a stranger or another person would try it. The rules for records are
// tested with the sync (sync.pb.test.ts), and agents in agents.pb.test.ts.
import { EventSource } from 'eventsource';
import type PocketBase from 'pocketbase';
import { beforeAll, describe, expect, it } from 'vitest';
import { FORMAT } from '../src/lib/sync';
import { createWorkspace, invitationLink, invite, readMembers, readWorkspaces, removeMember } from '../src/lib/workspaces';
import { account, asAdmin, cookieFor, cookieIn, jar, PASSWORD, person, post, QUILL, signedIn } from './quill';

const H = { headers: { 'X-Quill-Format': FORMAT } };
const get = (path: string, cookie = '') => fetch(QUILL + path, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
let n = 0;
const address = () => `new${process.pid}-${Date.now()}-${n++}@example.com`;
async function invited(owner: PocketBase, email: string) {
  const ws = await createWorkspace(owner, 'Choir');
  await invite(owner, ws.id, email);
  const [row] = await readMembers(owner, ws.id);
  return { ws, row, token: new URL(await invitationLink(owner, row.id)).searchParams.get('token')! };
}
const join = (token: string, cookie = '', password = PASSWORD, headers: Record<string, string> = {}) => post('/auth/join', { token, 'new-password': password }, { ...(cookie ? { Cookie: cookie } : {}), ...headers });
const signIn = (email: string, password = PASSWORD) => post('/auth/sign-in', { email, password });

describe('an invitation', () => {
  it('brings in someone new, once, to that workspace and nothing else', async () => {
    const owner = await signedIn(await person());
    const email = address();
    const { ws, token } = await invited(owner, email);
    await invited(owner, email); // to another workspace: not theirs to see yet
    const page = await get(`/auth/join?token=${token}`);
    expect(page.headers.get('cache-control')).toBe('no-store, no-transform');
    const html = await page.text();
    expect(html).toContain('Choir');
    expect(html).toContain(email);
    expect((await join(token, '', PASSWORD, { Origin: 'https://evil.example' })).status).toBe(403);
    expect((await join(token, '', 'short')).status).toBe(400);

    const done = await join(token);
    expect([done.status, done.headers.get('location')]).toEqual([303, '/']);
    expect(cookieIn(done)).not.toBe('');
    const them = await signedIn(email);
    const { joined, invitations } = await readWorkspaces(them);
    expect([joined.map((w) => w.id), invitations]).toEqual([[ws.id], []]);
    // The address isn't confirmed: the inviter had the link too. Whoever manages people is told so, not that there's no password.
    const boss = await person('boss'), pb = await asAdmin();
    await pb.collection('session_people').create({ user: (await pb.collection('users').getFirstListItem(`email = "${boss}"`)).id, role: 'owner' });
    const seen = await account(`/people/${them.authStore.record!.id}`, await cookieFor(boss));
    expect(await seen.json()).toMatchObject({ email, role: 'member', lacks: 'Address not confirmed', mayRemove: true });
    await expect(createWorkspace(them, 'Mine')).rejects.toThrow();
    expect((await get(`/auth/join?token=${token}`)).status).toBe(410);
    expect((await join(token, '', 'another password entirely')).status).toBe(410);
    expect((await signIn(email, 'another password entirely')).status).not.toBe(303);
  });

  it('never changes an account that exists, and only its person can use the link', async () => {
    const owner = await signedIn(await person());
    const email = await person(), other = await cookieFor(await person());
    const { ws, token } = await invited(owner, email);
    for (const cookie of ['', other, jar(owner).cookie]) {
      const res = await join(token, cookie, 'a thief’s own password');
      expect(res.status).toBe(200); // told to sign in
      expect(cookieIn(res)).toBe('');
    }
    expect((await signIn(email, 'a thief’s own password')).status).not.toBe(303);
    const them = await signedIn(email);
    expect((await join(token, jar(them).cookie)).status).toBe(303);
    expect((await readWorkspaces(them)).joined.map((w) => w.id)).toEqual([ws.id]);
  });

  it('ends when it’s taken back or its link replaced, and only the workspace’s owner can make one', async () => {
    const owner = await signedIn(await person()), other = await signedIn(await person());
    const { row, token } = await invited(owner, address());
    await expect(invitationLink(other, row.id)).rejects.toMatchObject({ status: 404 });
    expect((await fetch(`${QUILL}/api/quill/invitations/${row.id}/link`, { method: 'POST', headers: { Origin: QUILL } })).status).toBe(401);
    const second = new URL(await invitationLink(owner, row.id)).searchParams.get('token')!;
    expect((await join(token)).status).toBe(410);
    expect((await get(`/auth/join?token=${second}`)).status).toBe(200);
    await removeMember(owner, row.id);
    expect((await join(second)).status).toBe(410);
  });

  it('isn’t told to strangers, who can’t sign up', async () => {
    const owner = await signedIn(await person());
    const email = address();
    await invited(owner, email);
    const said = async (e: string) => { const r = await signIn(e); return [r.status, (await r.text()).replaceAll(e, 'X')]; };
    expect(await said(email)).toEqual(await said(address()));
    expect((await get('/auth/join?token=guess')).status).toBe(410);
    const body = JSON.stringify({ email, password: PASSWORD, passwordConfirm: PASSWORD });
    const up = (path: string, b = body) => fetch(QUILL + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: QUILL }, body: b });
    expect((await up('/api/collections/users/records')).ok).toBe(false);
    expect((await up('/api/collections/users/request-password-reset', JSON.stringify({ email }))).ok).toBe(false);
    expect((await up('/api/collections/users/auth-with-password', JSON.stringify({ identity: email, password: PASSWORD }))).ok).toBe(false);
    // To whoever invites, an address with an account looks like any other.
    const ws = await createWorkspace(owner, 'W');
    for (const e of [address(), await person()]) await invite(owner, ws.id, e);
    const rows = await owner.collection('quill_members').getFullList({ filter: `workspace = "${ws.id}"` });
    expect(new Set(rows.map((r) => `${Object.keys(r)}|${r.user}`)).size).toBe(1);
  });
});

describe('someone else’s notes', () => {
  it('stay theirs: records, files and live changes', async () => {
    const ann = await signedIn(await person()), bob = await signedIn(await person());
    const owner = ann.authStore.record!.id;
    const file = await ann.collection('quill_files').create({ id: `${Date.now()}aaaaaaaaaaaaaaa`.slice(0, 15).toLowerCase(), owner, file: new File(['private'], 'a.txt', { type: 'text/plain' }), name: 'a.txt' });
    const path = `/api/files/quill_files/${file.id}/${file.file}`;
    const mine = await get(path, jar(ann).cookie);
    expect(await mine.text()).toBe('private');
    expect(mine.headers.get('cache-control')).toContain('private');
    for (const cookie of [jar(bob).cookie, '']) expect((await get(path, cookie)).ok).toBe(false);

    const heard = async (who: PocketBase, cookie: string) => {
      const events: string[] = [];
      const es = new EventSource(`${QUILL}/api/realtime`, { fetch: (u, i) => fetch(u, { ...i, headers: { ...i?.headers, Cookie: cookie } }) });
      const clientId = await new Promise<string>((ok) => es.addEventListener('PB_CONNECT', (e) => ok(JSON.parse(e.data).clientId)));
      const topics = ['quill_updates/*', 'quill_docs/*'].map((t) => `${t}?options=${encodeURIComponent(JSON.stringify({ headers: { 'X-Quill-Format': FORMAT } }))}`);
      for (const t of topics) es.addEventListener(t, (e) => events.push(e.data));
      const res = await fetch(`${QUILL}/api/realtime`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: QUILL, Cookie: cookie }, body: JSON.stringify({ clientId, subscriptions: topics }) });
      return { events, status: res.status, stop: () => es.close() };
    };
    const [toAnn, toBob, toNobody] = [await heard(ann, jar(ann).cookie), await heard(bob, jar(bob).cookie), await heard(bob, '')];
    const row = await ann.collection('quill_updates').create({ owner, workspace: '', doc: 'tree', device: 'd', data: 'AAAA', update: 'AAAA', key: 'tree' }, H);
    for (let i = 0; i < 100 && !toAnn.events.length; i++) await new Promise((r) => setTimeout(r, 30));
    await new Promise((r) => setTimeout(r, 200));
    expect(toAnn.events.length).toBeGreaterThan(0);
    expect(toBob.events).toEqual([]);
    expect(toNobody.events).toEqual([]);
    expect(toNobody.status).toBe(401);
    for (const s of [toAnn, toBob, toNobody]) s.stop();

    await expect(bob.collection('quill_updates').getOne(row.id, H)).rejects.toMatchObject({ status: 404 });
    await expect(bob.collection('quill_updates').delete(row.id, H)).rejects.toMatchObject({ status: 404 });
    await expect(bob.collection('users').getOne(owner)).rejects.toMatchObject({ status: 404 });
  });

  it('take a large file and give it back, streamed', async () => {
    const ann = await signedIn(await person());
    const bytes = new Uint8Array(19 * 1024 * 1024).map((_, i) => i % 251);
    const rec = await ann.collection('quill_files').create({ owner: ann.authStore.record!.id, file: new File([bytes], 'big.bin'), name: 'big.bin' });
    const path = `/api/files/quill_files/${rec.id}/${rec.file}`;
    expect(Buffer.compare(Buffer.from(await (await get(path, jar(ann).cookie)).arrayBuffer()), Buffer.from(bytes))).toBe(0);
    const part = await fetch(QUILL + path, { headers: { Cookie: jar(ann).cookie, Range: 'bytes=10-19' } });
    expect([part.status, (await part.arrayBuffer()).byteLength]).toEqual([206, 10]);
  });
});

describe('accounts, from the Settings window', () => {
  // Quill answers 100 requests to /auth/ in 10 seconds, and the tests before these use most of them on a fast computer.
  beforeAll(() => new Promise((r) => setTimeout(r, 10_500)));

  it('are looked after by an owner of this Quill, and nobody else', async () => {
    const [email, other, boss] = [await person(), await person(), await person('boss')], pb = await asAdmin();
    const idOf = async (e: string) => (await pb.collection('users').getFirstListItem(`email = "${e}"`)).id;
    const id = await idOf(email), bossId = await idOf(boss);
    await pb.collection('session_people').create({ user: bossId, role: 'owner' });
    const [mine, theirs, owners] = [await cookieFor(email), await cookieFor(other), await cookieFor(boss)];
    for (const path of ['/people', `/people/${id}`, `/people/${id}/link`, `/people/${id}/role`, `/people/${id}/remove`]) {
      const form = /link|role|remove/.test(path) ? { role: 'owner', sure: 'yes' } : undefined;
      for (const cookie of [mine, theirs]) {
        const res = await account(path, cookie, form);
        expect(res.status, path).toBe(403);
        expect(await res.text()).not.toMatch(/token=|@example/);
      }
      expect((await account(path, '', form)).status, path).toBe(401);
      // A page an owner is signed in behind, but which someone else had open.
      expect((await account(path, owners, form, { 'X-Session-Person': id })).status, path).toBe(401);
      if (form) expect((await account(path, owners, form, { Origin: 'https://evil.example' })).status, path).toBe(403);
    }
    const seen = async () => (await account(`/people/${id}`, owners)).json();
    expect(await seen()).toMatchObject({ email, role: 'member', mayChange: true, mayRemove: true });
    expect((await account(`/people/${id}/role`, owners, { role: 'owner' })).status).toBe(200);
    expect(await seen()).toMatchObject({ role: 'owner' });
    expect((await account(`/people/${id}/role`, owners, { role: 'member' })).status).toBe(200);
    expect((await account(`/people/${bossId}/remove`, owners, {})).status).toBe(400);
    const link = await (await account(`/people/${id}/link`, owners, {})).json() as { url: string };
    const token = new URL(link.url).searchParams.get('token')!;
    expect((await post('/auth/set-password', { token, 'new-password': 'chosen with the link' })).status).toBe(303);
    expect((await account(`/people/${id}/remove`, owners, {})).status).toBe(200);
    expect((await signIn(email, 'chosen with the link')).status).not.toBe(303);
  });

  it('have no pages of their own', async () => {
    const cookie = await cookieFor(await person());
    for (const path of ['/auth/account', '/auth/account/password', '/auth/people', '/auth/agents']) {
      const res = await get(path, cookie);
      expect([res.status, res.headers.get('location')], path).toEqual([303, '/']);
    }
  });

  it('take a new password only with the current one, which ends the other sign-ins', async () => {
    const email = await person();
    const [here, there] = [await cookieFor(email), await cookieFor(email)];
    const wrong = await account('/account/password', here, { password: 'a guess at it', 'new-password': 'another invented one' });
    expect([wrong.status, (await wrong.json() as { field: string }).field]).toEqual([403, 'password']);
    const short = await account('/account/password', here, { password: PASSWORD, 'new-password': 'short' });
    expect([short.status, (await short.json() as { field: string }).field]).toEqual([400, 'new-password']);
    const done = await account('/account/password', here, { password: PASSWORD, 'new-password': 'another invented one' });
    expect([done.status, await done.json()]).toEqual([200, {}]);
    expect((await account('/account', there)).status).toBe(401);
    expect((await account('/account', cookieIn(done))).status).toBe(200);
  });
});

describe('the server', () => {
  it('keeps its inside to itself', async () => {
    for (const path of ['/internal/act', '/internal/me', '/api/../internal/act', '/api/%2e%2e/internal/act']) {
      const res = await fetch(QUILL + path, { method: 'POST', headers: { 'X-Quill-Internal': 'x', 'Content-Type': 'application/json' }, body: '{}' });
      expect([404, 405], path).toContain(res.status);
    }
    const missing = await get('/assets/nothing.js');
    expect(missing.status).toBe(404);
    expect((await get('/%2e%2e/package.json')).headers.get('content-type')).toContain('text/html');
  });

  it('gives its icon to whoever asks', async () => {
    for (const path of ['/favicon.ico', '/icon-192.png']) {
      const res = await get(path);
      expect([res.status, res.headers.get('content-type')]).toEqual([200, 'image/png']);
      expect(Buffer.from(await res.arrayBuffer()).subarray(1, 4).toString()).toBe('PNG');
    }
  });

  it('refuses changes sent by another site with the person’s cookie', async () => {
    const email = await person();
    const cookie = await cookieFor(email);
    const id = (await (await asAdmin()).collection('users').getFirstListItem(`email = "${email}"`)).id;
    const send = (headers: Record<string, string>) => fetch(`${QUILL}/api/collections/quill_workspaces/records`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ name: 'x', owner: id, owner_email: email }) });
    expect((await send({ Origin: 'https://evil.example' })).status).toBe(403);
    expect((await send({})).status).toBe(403);
    expect((await send({ Origin: QUILL })).status).toBe(200);
  });
});
