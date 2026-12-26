// Live sync for every note and the folder tree. Each is a Yjs document, so edits made at the same time on
// two devices, or on one while it had no signal, merge without losing either.
//
// - A change made here is merged into the document's queue (kept in IndexedDB with the document, see store.ts), and
//   sent a moment later as a row in quill_updates. Rows are never edited, so sending one twice does no harm.
// - Every device listens to quill_updates live (PocketBase realtime), so a change shows on the others in about a
//   second. On (re)connecting, a device reads the merged snapshots (quill_docs) that changed and the rows since it
//   last looked.
// - One Sync is one person's private notes, or one workspace's (workspaces.ts). Both have a document called "tree", so
//   every request and live row is kept to its own `home`.
// - Any device merges rows older than COMPACT_AFTER into its key's snapshot and deletes them. It reads newer
//   snapshots and old rows first, so the snapshot it writes holds everything those had; rows newer than that are
//   left alone, so whatever another device is still sending is kept either way.
import type PocketBase from 'pocketbase';
import type { RecordModel } from 'pocketbase';
import * as Y from 'yjs';
import type { Saved, Store } from './store';
import { homeFields, homeFilter, inHome, type Home } from './workspaces';

/**
 * What the notes' documents may hold, sent with every request. The collection rules (pocketbase/migrations/) only
 * let the current format read or write. An older build would delete content its editor doesn't know (a new kind of
 * block or mark) the moment it opened a note holding it, so it's kept out until it reloads as the new build; what it
 * typed meanwhile waits in its queue and is sent then. Adding a node or mark type means a new format: bump this and
 * add a migration that requires it.
 */
export const FORMAT = '5';

/**
 * The connection, not each send: 'connecting' until first caught up, then 'synced' while the server answers, or
 * 'offline'. Whether changes are waiting is `unsent` / `unsentSince`, so typing doesn't flicker the status.
 */
export type Status = 'connecting' | 'synced' | 'offline';

/** Applied from the server or loaded from this device: not a change to send. */
const REMOTE = Symbol('remote');

export interface Readable { title: string; markdown: string }

export interface SyncOptions extends Home {
  /** This tab's id, so it can skip its own rows when they come back live. */
  client: string;
  /** A readable copy written with each snapshot, for agents and backups. */
  describe?: (key: string, doc: Y.Doc) => Readable;
  compactAfterMs?: number;
  sendDelayMs?: number;
  saveDelayMs?: number;
  /** Whether the device thinks it's online (navigator.onLine in a browser). */
  online?: () => boolean;
  /** The format this build writes: FORMAT, except in tests acting as an older build. */
  format?: string;
}

const toB64 = (u: Uint8Array) => {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const merge = (a: Uint8Array | null, b: Uint8Array) => (a ? Y.mergeUpdates([a, b]) : b);
const quote = (s: string) => `"${s.replace(/["\\]/g, '')}"`;
/** A request that failed because there's no connection, rather than one the server refused. */
const unreachable = (e: unknown) => (e as { status?: number })?.status === 0 || (e as { isAbort?: boolean })?.isAbort === true;

export class Sync {
  readonly docs = new Map<string, Y.Doc>();
  status: Status = 'connecting';
  private pending = new Map<string, Uint8Array>();
  private sending = new Map<string, Uint8Array>();
  private records = new Map<string, string>(); // key -> quill_docs id
  private snaps: Record<string, string> = {}; // key -> the `updated` of the snapshot last read or written
  private cursor = ''; // rows created before this have been read
  private purges: string[] = []; // keys deleted for good here, still to delete on the server
  private dirty = new Set<string>();
  private logged = new Map<string, number>(); // key -> the last log entry written for it
  private loading = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private sendTimer: ReturnType<typeof setTimeout> | null = null;
  private compactTimer: ReturnType<typeof setInterval> | null = null;
  private retryMs = 0;
  private busy: Promise<void> = Promise.resolve();
  private listeners = new Set<() => void>();
  private docListeners = new Set<(key: string, local: boolean) => void>();
  private unsub: Array<() => void | Promise<void>> = [];
  private stopped = false;
  private readonly o: Required<Omit<SyncOptions, 'describe' | 'workspace'>> & Pick<SyncOptions, 'describe' | 'workspace'>;
  /** Options for every request: never auto-cancelled, and saying which format this build writes. */
  private readonly req: { requestKey: null; headers: Record<string, string> };

  constructor(private pb: PocketBase, private store: Store, options: SyncOptions) {
    this.o = { compactAfterMs: 10 * 60_000, sendDelayMs: 150, saveDelayMs: 1000, online: () => true, format: FORMAT, ...options };
    this.req = { requestKey: null, headers: this.o.format ? { 'X-Quill-Format': this.o.format } : {} };
  }

  /** Loads what this device has, so notes open before (or without) the server answering. */
  async open() {
    const { docs, log } = await this.store.load();
    this.loading = true;
    for (const [key, s] of docs) {
      const doc = this.make(key);
      if (s.state) Y.applyUpdate(doc, s.state, REMOTE);
      if (s.pending) this.pending.set(key, s.pending);
    }
    for (const e of log) {
      Y.applyUpdate(this.doc(e.key), e.update, REMOTE);
      if (e.local) this.pending.set(e.key, merge(this.pending.get(e.key) ?? null, e.update));
      this.logged.set(e.key, Math.max(this.logged.get(e.key) ?? 0, e.id));
    }
    this.loading = false;
    if (this.unsent) this.waitingSince = Date.now();
    this.snaps = (await this.store.getMeta<Record<string, string>>('snaps')) ?? {};
    this.cursor = (await this.store.getMeta<string>('cursor')) ?? '';
    this.purges = (await this.store.getMeta<string[]>('purges')) ?? [];
  }

  /** Starts listening live and catches up with the server. Resolves once caught up, or immediately when offline. */
  async start() {
    this.compactTimer = setInterval(() => void this.run(() => this.compact()), Math.max(60_000, this.o.compactAfterMs / 2));
    await this.kick();
  }

  async stop() {
    this.stopped = true;
    if (this.compactTimer) clearInterval(this.compactTimer);
    if (this.sendTimer) clearTimeout(this.sendTimer);
    await this.saveNow();
    for (const u of this.unsub) { try { await u(); } catch { /* offline */ } }
    this.store.close();
  }

  /** A document, made empty if it doesn't exist yet. It's kept and sent once something is written to it. */
  doc(key: string): Y.Doc {
    return this.docs.get(key) ?? this.make(key);
  }

  /** Something changed (status, or any document). */
  onChange(fn: () => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  /** A document changed: here (local) or from another device. */
  onDoc(fn: (key: string, local: boolean) => void) { this.docListeners.add(fn); return () => this.docListeners.delete(fn); }

  /** Whether changes made here are still waiting to reach the server. */
  get unsent() { return this.pending.size + this.sending.size + this.purges.length > 0; }
  /** When the oldest change still waiting to reach the server was made (0 if none). */
  get unsentSince() { return this.unsent ? this.waitingSince || Date.now() : 0; }
  private waitingSince = 0;

  /** Deletes a document for good, here and (now or once back online) on the server. */
  async purge(key: string) {
    const doc = this.docs.get(key);
    this.docs.delete(key);
    doc?.destroy();
    this.pending.delete(key);
    this.dirty.delete(key);
    this.logged.delete(key);
    delete this.snaps[key];
    await this.store.remove(key);
    if (!this.purges.includes(key)) this.purges.push(key);
    await this.store.setMeta('purges', this.purges);
    this.emit();
    this.scheduleSend(0);
  }

  /** Folds the log into each changed document's saved copy now (the page is being hidden). */
  async saveNow() {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    const keys = [...this.dirty];
    this.dirty.clear();
    await Promise.all(keys.map((key) => {
      const doc = this.docs.get(key);
      if (!doc) return;
      const pending = this.pending.get(key) ?? null;
      const sending = this.sending.get(key) ?? null;
      const saved: Saved = { state: Y.encodeStateAsUpdate(doc), pending: sending ? merge(sending, pending ?? new Uint8Array([0, 0])) : pending };
      return this.store.put(key, saved, this.logged.get(key) ?? 0);
    }));
  }

  /** Catches up and sends, now. Safe to call often: runs one at a time. */
  kick() { return this.run(async () => { await this.listen(); await this.pull(); await this.send(); }); }

  // ---------- internals ----------

  /** Listens live, if not already. Opened offline, the app starts listening once it's back online. */
  private async listen() {
    if (this.unsub.length) return;
    const col = this.pb.collection('quill_updates');
    try {
      this.unsub.push(await col.subscribe('*', (e) => {
        // Rows of every home this person can read come live; the others are for their own Sync.
        if (e.action === 'create' && inHome(this.o, e.record) && e.record.client !== this.o.client) this.applyRow(e.record);
      }, { headers: this.req.headers }));
      // Fires on every (re)connection, including after the phone was asleep or lost signal.
      this.unsub.push(await this.pb.realtime.subscribe('PB_CONNECT', () => { if (!this.stopped) void this.kick(); }));
    } catch (e) {
      const listened = this.unsub.splice(0);
      for (const u of listened) { try { await u(); } catch { /* not connected */ } }
      // Only when nothing could listen: another home's Sync shares this client, and may be listening already.
      if (!listened.length) await col.unsubscribe('*').catch(() => {});
      throw Object.assign(new Error('no connection'), { status: 0, cause: e });
    }
  }

  private make(key: string) {
    const doc = new Y.Doc();
    this.docs.set(key, doc);
    doc.on('update', (update: Uint8Array, origin: unknown) => {
      const local = origin !== REMOTE;
      if (!this.loading) {
        // Kept on the device at once; an entry not yet folded in is read again on opening, which merges to nothing.
        void this.store.append(key, update, local).then((id) => this.logged.set(key, Math.max(this.logged.get(key) ?? 0, id)), () => {});
      }
      if (local) {
        this.pending.set(key, merge(this.pending.get(key) ?? null, update));
        if (!this.waitingSince) this.waitingSince = Date.now();
        this.scheduleSend();
      }
      this.dirty.add(key);
      this.scheduleSave();
      for (const fn of this.docListeners) fn(key, local);
      this.emit();
    });
    return doc;
  }

  private emit() { for (const fn of this.listeners) fn(); }
  private setStatus(s: Status) { if (s !== this.status) { this.status = s; this.emit(); } }

  private run(job: () => Promise<void>) {
    const next = this.busy.then(async () => {
      if (this.stopped) return;
      if (!this.o.online()) { this.setStatus('offline'); return; }
      try {
        await job();
        this.retryMs = 0;
        this.waitingSince = this.unsent ? Date.now() : 0; // what's left was typed during this send
        this.setStatus('synced');
      } catch (e) {
        if (!unreachable(e)) console.warn('quill sync', e);
        this.setStatus('offline');
        this.retryMs = Math.min(30_000, (this.retryMs || 1000) * 2);
        this.scheduleSend(this.retryMs);
      }
    });
    this.busy = next.catch(() => {});
    return next;
  }

  private scheduleSave() {
    if (this.saveTimer || this.stopped) return; // stopped: its storage is closed, and stop() saved what there was
    this.saveTimer = setTimeout(() => { this.saveTimer = null; void this.saveNow(); }, this.o.saveDelayMs);
  }

  private scheduleSend(ms = this.o.sendDelayMs) {
    if (this.sendTimer || this.stopped) return;
    this.sendTimer = setTimeout(() => { this.sendTimer = null; void this.run(() => this.send()); }, ms);
  }

  /** A filter for this home's records, and `also` when given. */
  private where(also = '') { return homeFilter(this.o) + (also && ` && ${also}`); }

  private applyRow(r: RecordModel) {
    if (this.purges.includes(r.key)) return;
    Y.applyUpdate(this.doc(r.key), fromB64(r.data), REMOTE);
  }

  /** Reads snapshots that changed and rows since the cursor. */
  private async pull() {
    const list = await this.pb.collection('quill_docs').getFullList({ filter: this.where(), fields: 'id,key,updated', ...this.req });
    const changed: string[] = [];
    for (const d of list) {
      this.records.set(d.key, d.id);
      if (this.snaps[d.key] !== d.updated && !this.purges.includes(d.key)) changed.push(d.id);
    }
    for (let i = 0; i < changed.length; i += 40) {
      const ids = changed.slice(i, i + 40);
      const full = await this.pb.collection('quill_docs').getFullList({
        filter: ids.map((id) => `id=${quote(id)}`).join('||'), fields: 'id,key,state,updated', ...this.req,
      });
      for (const d of full) {
        if (d.state) Y.applyUpdate(this.doc(d.key), fromB64(d.state), REMOTE);
        this.snaps[d.key] = d.updated;
      }
    }
    // A little before the cursor: a row's time is set as it's written, so one written alongside the last read could
    // have an earlier time. Rows read twice merge to nothing.
    const rows = await this.pb.collection('quill_updates').getFullList({
      filter: this.where(this.cursor && `created >= ${quote(this.cursor)}`), sort: 'created', fields: 'id,key,data,client,created', ...this.req,
    });
    let last = '';
    for (const r of rows) { this.applyRow(r); if (r.created > last) last = r.created; }
    if (last) this.cursor = new Date(Date.parse(last.replace(' ', 'T')) - 15_000).toISOString().replace('T', ' ');
    await this.store.setMeta('snaps', this.snaps);
    await this.store.setMeta('cursor', this.cursor);
  }

  /** Sends queued changes and deletions. */
  private async send() {
    for (const key of [...this.purges]) {
      const col = this.pb.collection('quill_updates');
      const rows = await col.getFullList({ filter: this.where(`key=${quote(key)}`), fields: 'id', ...this.req });
      for (const r of rows) await col.delete(r.id, this.req);
      const docs = await this.pb.collection('quill_docs').getFullList({ filter: this.where(`key=${quote(key)}`), fields: 'id', ...this.req });
      for (const d of docs) await this.pb.collection('quill_docs').delete(d.id, this.req);
      this.records.delete(key);
      this.purges = this.purges.filter((k) => k !== key);
      await this.store.setMeta('purges', this.purges);
    }
    for (const key of [...this.pending.keys()]) {
      const update = this.pending.get(key)!;
      this.pending.delete(key);
      this.sending.set(key, update);
      try {
        await this.pb.collection('quill_updates').create(
          { ...homeFields(this.o), key, data: toB64(update), client: this.o.client },
          this.req,
        );
        this.sending.delete(key);
      } catch (e) {
        this.sending.delete(key);
        this.pending.set(key, merge(update, this.pending.get(key) ?? new Uint8Array([0, 0])));
        throw e;
      } finally {
        this.dirty.add(key);
        this.scheduleSave();
      }
    }
  }

  /** Merges rows older than compactAfterMs into their snapshots, then deletes them. */
  async compact() {
    await this.pull(); // newer snapshots first
    const before = new Date(Date.now() - this.o.compactAfterMs).toISOString().replace('T', ' ');
    const rows = await this.pb.collection('quill_updates').getFullList({
      filter: this.where(`created < ${quote(before)}`), fields: 'id,key,data', ...this.req,
    });
    const byKey = new Map<string, string[]>();
    for (const r of rows) {
      this.applyRow(r);
      byKey.set(r.key, [...(byKey.get(r.key) ?? []), r.id]);
    }
    for (const [key, ids] of byKey) {
      if (this.purges.includes(key)) continue;
      await this.writeSnapshot(key);
      for (const id of ids) await this.pb.collection('quill_updates').delete(id, this.req).catch((e) => { if ((e as { status?: number }).status !== 404) throw e; });
    }
    await this.store.setMeta('snaps', this.snaps);
  }

  private async writeSnapshot(key: string) {
    const doc = this.doc(key);
    const readable = this.o.describe?.(key, doc) ?? { title: '', markdown: '' };
    const body = { state: toB64(Y.encodeStateAsUpdate(doc)), title: readable.title.slice(0, 500), markdown: readable.markdown };
    const col = this.pb.collection('quill_docs');
    let id = this.records.get(key);
    let saved: RecordModel;
    if (id) saved = await col.update(id, body, this.req);
    else {
      try {
        saved = await col.create({ ...body, ...homeFields(this.o), key }, this.req);
      } catch (e) {
        if (unreachable(e)) throw e;
        // Another device made it first.
        id = (await col.getFirstListItem(this.where(`key=${quote(key)}`), { fields: 'id', ...this.req })).id;
        saved = await col.update(id, body, this.req);
      }
    }
    this.records.set(key, saved.id);
    this.snaps[key] = saved.updated;
  }
}
