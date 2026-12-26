// The demo's server in the browser (src/demo/), with tabs of one browser as its devices: the app's own Sync and Files on it.
import { IDBFactory } from 'fake-indexeddb';
import PocketBase, { BaseAuthStore } from 'pocketbase';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { seed } from '../src/demo/seed';
import { DemoServer, matcher, type Rows } from '../src/demo/server';
import { fileId, Files, openFileStore } from '../src/lib/files';
import { coverOf, createNote, notesOf, readTree, setNote, TREE } from '../src/lib/notes';
import { openStore } from '../src/lib/store';
import { Sync } from '../src/lib/sync';
import { createWorkspace, deleteWorkspace, invite, readWorkspaces } from '../src/lib/workspaces';

const servers = new Map<string, DemoServer>();
(globalThis as { EventSource?: unknown }).EventSource = function (url: string) { return servers.get(new URL(url).origin)!.stream(); };
const outside = globalThis.fetch;
globalThis.fetch = (input, init) => { // files are asked for without the client
  const s = servers.get(new URL(String(input)).origin);
  return s ? s.fetch(input as string, init) : outside(input, init);
};

let n = 0;
const running: Array<() => unknown> = [];
afterEach(async () => { for (const stop of running.splice(0)) await stop(); });

const nothing = async (): Promise<Rows> => ({});
/** A tab of `browser`, with its own copy of the notes unless it's given one, so that what they share is the server. */
async function tab(browser: IDBFactory, { person = 'visitor', first = nothing, own = new IDBFactory() } = {}) {
  const at = `http://tab${n++}.test`;
  const server = await DemoServer.open(person, first, () => {}, browser);
  servers.set(at, server);
  const pb = new PocketBase(at, new BaseAuthStore());
  pb.autoCancellation(false);
  pb.authStore.save('', { id: person, email: 'you@example.com', collectionId: '', collectionName: 'users' });
  const online = { now: true };
  const sync = new Sync(pb, await openStore('notes', own), { owner: person, client: `c${n}`, sendDelayMs: 5, saveDelayMs: 5, compactAfterMs: 0, online: () => online.now });
  await sync.open();
  await sync.start();
  running.push(async () => { await sync.stop(); server.close(); });
  return { pb, sync, server, online, tree: sync.doc(TREE), own };
}
const until = async (what: () => boolean) => { for (const end = Date.now() + 3000; !what();) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 5)); } };
const titles = (tree: Y.Doc) => [...readTree(tree).notes.values()].map((x) => x.title).sort();

describe('the demo in the browser', () => {
  it('starts with the sample notes, once, their covers with them and the welcome opened first', async () => {
    const browser = new IDBFactory();
    let made = 0;
    const first = () => { made++; return seed('visitor'); };
    const a = await tab(browser, { first });
    expect(titles(a.tree)).toEqual(expect.arrayContaining(['Allotment', 'Books', 'Kitchen ideas', 'Welcome']));
    const all = [...readTree(a.tree).notes.values()];
    expect(all.reduce((x, y) => (y.updated > x.updated ? y : x)).title).toBe('Welcome');
    const files = new Files(a.pb, await openFileStore('files', a.own), { owner: 'visitor' });
    const cover = coverOf(a.tree, all.find((x) => x.title === 'Allotment')!.id)!;
    expect(new TextDecoder().decode((await files.read(cover.file))!.data)).toMatch(/^<svg/);
    await files.stop();
    const b = await tab(browser, { first });
    expect(titles(b.tree)).toEqual(titles(a.tree));
    expect(made).toBe(1);
  });

  it('shows one tab’s changes in another, and keeps both of two made apart', async () => {
    const browser = new IDBFactory();
    const [a, b] = [await tab(browser), await tab(browser)];
    createNote(a.tree, '', 'Live');
    await until(() => titles(b.tree).includes('Live'));
    b.online.now = false;
    const id = [...readTree(a.tree).notes.keys()][0];
    setNote(a.tree, id, { icon: '🌱' });
    setNote(b.tree, id, { title: 'Renamed offline' });
    createNote(b.tree, '', 'Written offline');
    await new Promise((r) => setTimeout(r, 30));
    b.online.now = true;
    await b.sync.kick();
    for (const t of [a, b]) {
      await until(() => titles(t.tree).join() === 'Renamed offline,Written offline');
      expect(readTree(t.tree).notes.get(id)!.icon).toBe('🌱');
    }
  });

  it('merges changes into snapshots that a new tab reads, and lets a note go for good', async () => {
    const browser = new IDBFactory();
    const a = await tab(browser);
    const id = createNote(a.tree, '', 'Kept');
    a.sync.doc(id).getText('x').insert(0, 'words');
    await until(() => !a.sync.unsent);
    await new Promise((r) => setTimeout(r, 5));
    await a.sync.compact();
    expect(await a.pb.collection('quill_updates').getFullList()).toEqual([]);
    const b = await tab(browser);
    expect(b.sync.doc(id).getText('x').toString()).toBe('words');
    await b.sync.purge(id);
    await until(() => !b.sync.unsent);
    expect((await a.pb.collection('quill_docs').getFullList()).map((d) => d.key)).toEqual([TREE]);
  });

  it('keeps a file one tab adds for the others', async () => {
    const browser = new IDBFactory();
    const [a, b] = [await tab(browser), await tab(browser)];
    const open = async (t: typeof a) => new Files(t.pb, await openFileStore('files', t.own), { owner: 'visitor' });
    const [mine, theirs] = [await open(a), await open(b)];
    const { id } = mine.add(new Blob(['a picture'], { type: 'image/png' }), 'shed.png');
    await until(() => mine.state(id) === 'ready');
    const got = await theirs.read(id);
    expect(got).toMatchObject({ name: 'shed.png', type: 'image/png', size: 9 });
    expect(new TextDecoder().decode(got!.data)).toBe('a picture');
    expect(await theirs.read(fileId())).toBeUndefined();
    await mine.stop(); await theirs.stop();
  });

  it('has workspaces with only the visitor in them', async () => {
    const { pb } = await tab(new IDBFactory());
    const w = await createWorkspace(pb, 'Garden club');
    await pb.collection('quill_updates').create({ owner: '', workspace: w.id, key: TREE, data: 'AAA=' });
    expect((await readWorkspaces(pb)).joined).toMatchObject([{ name: 'Garden club', mine: true }]);
    await expect(invite(pb, w.id, 'someone@example.com')).rejects.toMatchObject({ status: 403 });
    await deleteWorkspace(pb, w.id);
    expect((await readWorkspaces(pb)).joined).toEqual([]);
    expect(await pb.collection('quill_updates').getFullList()).toEqual([]);
  });

  it('keeps nothing from one start in the next, and tells the other tabs', async () => {
    const browser = new IDBFactory();
    const a = await tab(browser);
    createNote(a.tree, '', 'From before');
    await until(() => !a.sync.unsent);
    let told = 0;
    const other = await DemoServer.open('visitor', nothing, () => { told++; }, browser);
    a.server.restart();
    await until(() => told === 1);
    other.close();
    const b = await tab(browser, { person: 'afterwards' });
    expect(notesOf(b.tree).size).toBe(0);
  });

  it('refuses what it doesn’t know rather than answering with nothing', async () => {
    const { server } = await tab(new IDBFactory());
    const status = async (path: string, init?: RequestInit) => (await server.fetch(`http://x.test${path}`, init)).status;
    expect(await status('/auth/account/password', { method: 'POST' })).toBe(403);
    expect(await status('/api/collections/other/records')).toBe(404);
    expect(await status(`/api/collections/quill_docs/records?filter=${encodeURIComponent('key ~ "a"')}`)).toBe(400);
    expect(() => matcher('(key = "a")')).toThrow();
    expect(matcher('workspace = "" && created >= "2026" || id="b"')({ id: 'a', created: '2027' })).toBe(true);
    expect(matcher(`user = 'x' || user = ""`)({ id: 'a', user: 'y' })).toBe(false);
  });
});
