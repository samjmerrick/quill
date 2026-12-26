// The server's copy of each person's notes, open while agents use them: their private ones, and any workspace
// (workspaces.ts) an agent works in for them. It's a device like any other: a Sync (sync.ts) signed in with the person's own token, that catches up from snapshots, follows quill_updates live and
// sends what the tools change as rows. Kept in memory only, and closed after a while without a call.
import PocketBase, { getTokenPayload } from 'pocketbase';
import * as Y from 'yjs';
import { deleteFile, fileExists, fileId, uploadFile } from '../lib/files';
import { newId, TREE } from '../lib/notes';
import { describe } from '../lib/readable';
import type { Saved, Store } from '../lib/store';
import { Sync } from '../lib/sync';
import { readWorkspaces, type Home, type Workspace } from '../lib/workspaces';
import type { ImageStore } from './images';
import { ToolError, type Notes } from './tools';

/** A Store (store.ts) in memory: the server keeps nothing on disk, and catches up from PocketBase when it opens. */
export function memoryStore(): Store {
  const docs = new Map<string, Saved>();
  const meta = new Map<string, unknown>();
  let id = 0;
  return {
    load: async () => ({ docs: new Map(docs), log: [] }),
    append: async () => ++id, // the documents are in memory already; put() keeps their state
    put: async (key, saved) => { docs.set(key, saved); },
    remove: async (key) => { docs.delete(key); },
    getMeta: async <T>(name: string) => meta.get(name) as T | undefined,
    setMeta: async (name, value) => { meta.set(name, value); },
    close: () => {},
  };
}

/** Runs `job` all or nothing: if it throws, what it changed is taken back before anything is sent (each change is
 *  tracked per document, with its own UndoManager, as the documents are used). */
export function atomic<T>(notes: Notes, job: (notes: Notes) => T): T {
  const undo = new Map<Y.Doc, Y.UndoManager>();
  const track = (doc: Y.Doc) => { if (!undo.has(doc)) undo.set(doc, new Y.UndoManager(doc, { captureTimeout: 0 })); return doc; };
  try {
    return job({ tree: track(notes.tree), doc: (id) => track(notes.doc(id)) });
  } catch (e) {
    for (const um of undo.values()) while (um.undoStack.length) um.undo();
    throw e;
  } finally {
    for (const um of undo.values()) um.destroy();
  }
}

/** PocketBase didn't answer. */
export class Unreachable extends Error { constructor() { super('Quill can’t reach its database just now. Try again shortly.'); } }

/** Not signed in, or the token has expired. */
export class SignedOut extends Error {}

interface Open { home: Home; pb: PocketBase; sync: Sync; notes: Notes; last: number; queue: Promise<unknown> }

export interface AccountsOptions {
  pbUrl: string;
  /** How long a person's notes stay open after their last call. */
  idleMs?: number;
  /** How long a call waits for its changes to reach PocketBase. */
  sendMs?: number;
}

export class Accounts {
  private open = new Map<string, Open>(); // by person and workspace
  private timer: ReturnType<typeof setInterval>;

  constructor(private o: AccountsOptions) {
    this.timer = setInterval(() => void this.closeIdle(), 60_000);
    this.timer.unref?.();
  }

  /**
   * Runs `job` on the notes of the person `token` belongs to (or of a workspace they're in, by id or name), one call at a time per person, caught up first. Then
   * waits for what it changed to be sent. Returns the job's result and whether everything was sent. A job that
   * `writes` is all or nothing (atomic).
   */
  async use<T>(token: string, job: (notes: Notes) => T, writes = true, workspace = ''): Promise<{ result: T; sent: boolean }> {
    const a = await this.account(token, workspace);
    const run = a.queue.then(async () => {
      a.last = Date.now();
      await a.sync.kick();
      if (a.sync.status !== 'synced') throw new Unreachable();
      const result = writes ? atomic(a.notes, job) : job(a.notes);
      return { result, sent: await this.flush(a) };
    });
    a.queue = run.catch(() => {});
    return run;
  }

  /** Where images an agent gives are kept: with the notes it's working on, as if the person had added them. */
  async images(token: string, workspace = ''): Promise<ImageStore> {
    const { pb, home } = await this.account(token, workspace);
    return {
      save: async ({ name, type, data }) => {
        const id = fileId();
        await uploadFile(pb, home, { id, name: name.slice(0, 255), type, size: data.byteLength, data });
        return id;
      },
      has: (id) => fileExists(pb, home, id),
      drop: (id) => deleteFile(pb, id),
    };
  }

  async close() {
    clearInterval(this.timer);
    await Promise.all([...this.open.values()].map(async (a) => { await this.flush(a).catch(() => {}); await a.sync.stop().catch(() => {}); }));
    this.open.clear();
  }

  /** The workspaces the person `token` belongs to is in. */
  async workspaces(token: string): Promise<Workspace[]> {
    return this.joined(await this.signIn(token));
  }

  private async joined(pb: PocketBase): Promise<Workspace[]> {
    try { return (await readWorkspaces(pb)).joined; } catch (e) { throw (e as { status?: number }).status === 0 ? new Unreachable() : e; }
  }

  private async signIn(token: string): Promise<PocketBase> {
    const pb = new PocketBase(this.o.pbUrl);
    pb.autoCancellation(false);
    pb.authStore.save(token, null);
    try {
      // Asks as the person: only a token that's still good can read their own account.
      const { id } = getTokenPayload(token);
      pb.authStore.save(token, await pb.collection('users').getOne(String(id), { requestKey: null }));
      return pb;
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 400 || status === 401 || status === 403 || status === 404) throw new SignedOut('Sign in again.');
      throw status === 0 ? new Unreachable() : e;
    }
  }

  /** The workspace an agent means, if the person is in it: asked every call, so nobody taken out of one goes on reading
   *  the copy that's open here. */
  private async workspace(pb: PocketBase, ref: string): Promise<string> {
    const joined = await this.joined(pb);
    const byId = joined.find((w) => w.id === ref);
    const hits = byId ? [byId] : joined.filter((w) => w.name.toLowerCase() === ref.toLowerCase());
    if (hits.length === 1) return hits[0].id;
    if (hits.length) throw new ToolError(`${hits.length} workspaces are called “${ref}”: use one of their ids (${hits.map((w) => w.id).join(', ')}).`);
    throw new ToolError(`No workspace “${ref}”: ${joined.map((w) => `“${w.name}”`).join(', ') || 'there are none'}. Leave workspace out for the person’s private notes.`);
  }

  private async account(token: string, ref: string): Promise<Open> {
    const pb = await this.signIn(token);
    const owner = pb.authStore.record!.id;
    const workspace = ref.trim() && await this.workspace(pb, ref.trim());
    const home: Home = { owner, ...(workspace ? { workspace } : {}) };
    const key = `${owner}/${workspace}`;
    const have = this.open.get(key);
    if (have) {
      // Keeps the newest token, for its requests and the next live connection.
      have.pb.authStore.save(pb.authStore.token, pb.authStore.record);
      return have;
    }
    let tree: Y.Doc | null = null;
    const sync = new Sync(pb, memoryStore(), { ...home, client: `agent-${newId()}`, describe: (key, doc) => describe(tree!)(key, doc) });
    tree = sync.doc(TREE);
    await sync.open();
    const a: Open = { home, pb, sync, notes: { tree, doc: (id) => sync.doc(id) }, last: Date.now(), queue: Promise.resolve() };
    // Two first calls at once share one copy.
    const again = this.open.get(key);
    if (again) { void sync.stop(); return again; }
    this.open.set(key, a);
    await sync.start().catch(() => {});
    return a;
  }

  /** Sends what's waiting, until it's all sent or sendMs passes. */
  private async flush(a: Open): Promise<boolean> {
    const end = Date.now() + (this.o.sendMs ?? 10_000);
    while (a.sync.unsent && Date.now() < end) {
      await a.sync.kick();
      if (a.sync.unsent) await new Promise((r) => setTimeout(r, 200));
    }
    return !a.sync.unsent;
  }

  private async closeIdle() {
    const now = Date.now();
    for (const [key, a] of this.open) {
      if (now - a.last < (this.o.idleMs ?? 30 * 60_000) || a.sync.unsent) continue;
      this.open.delete(key);
      await a.sync.stop().catch(() => {});
    }
  }
}
