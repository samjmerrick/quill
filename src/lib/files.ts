// Files in notes: images and attachments in the text, a database's Files column and page covers. The only code that
// talks to quill_files (pocketbase/migrations/3_quill_files.js).
//
// - A file gets its id on the device it's added on, so a note can point at it at once (as `quill-file:<id>`), offline
//   too. Its bytes are kept on the device (IndexedDB, one database per person beside the notes') and queued; they're
//   uploaded once there's a connection. Uploading twice does no harm: the id is the record's, so a second try finds it.
// - A file another device added is downloaded the first time it's shown and kept, so it shows offline after that.
// - Notes point at files (an image or file node's `file`, a cover, a picture used as a page icon, a Files cell); nothing points back. Deleting notes
//   for good names the files they used as candidates; once the device has caught up with the others, every candidate
//   no note uses any more (in the trash included) is deleted, here and on the server. A file still used by a copy of
//   the page (a duplicate, or a row made from a template) stays.
import type PocketBase from 'pocketbase';
import * as Y from 'yjs';
import { CONTENT, notesOf, TREE } from './notes';
import { homeFields, inHome, type Home } from './workspaces';

/** The largest file that can be added: 20 MB (the collection's limit too). */
export const MAX_SIZE = 20 * 1024 * 1024;
/** How a note's Markdown points at a file. */
export const REF = 'quill-file:';

export interface FileMeta { id: string; name: string; type: string; size: number }
/** A file kept on the device. `queue` is set while it's waiting to upload. */
export interface Kept extends FileMeta { data: ArrayBuffer; queue?: 1 }

export class TooBig extends Error {}

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
/** A record id as PocketBase makes them: 15 lowercase letters and digits. */
export const fileId = () => Array.from(crypto.getRandomValues(new Uint8Array(15)), (b) => ALPHABET[b % 36]).join('');
export const isFileId = (s: unknown): s is string => typeof s === 'string' && /^[a-z0-9]{15}$/.test(s);

/** A size as people read it: 820 B, 14 KB, 3.2 MB. */
export function sizeText(n: number) {
  if (n < 1000) return `${n} B`;
  if (n < 1000_000) return `${Math.round(n / 1000)} KB`;
  return `${(n / 1000_000).toFixed(n < 10_000_000 ? 1 : 0)} MB`;
}
export const isImage = (type: string) => /^image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml)$/i.test(type);

// ---------- what notes use ----------

/** The files a note's text uses: images and file chips. */
export function usedInText(doc: Y.Doc, into = new Set<string>()): Set<string> {
  const walk = (n: Y.XmlFragment | Y.XmlElement) => {
    for (const c of n.toArray()) {
      if (!(c instanceof Y.XmlElement)) continue;
      const f = c.getAttribute('file');
      if (isFileId(f)) into.add(f);
      walk(c);
    }
  };
  walk(doc.getXmlFragment(CONTENT));
  return into;
}

/** The files notes in the page tree use (covers, pictures as icons and Files cells), of every note or only of `ids`. */
export function usedInTree(tree: Y.Doc, ids?: Iterable<string>, into = new Set<string>()): Set<string> {
  const notes = notesOf(tree);
  const add = (m: Y.Map<unknown> | undefined) => m?.forEach((v, k) => {
    if ((k === 'cover' || k === 'iconFile') && isFileId(v)) into.add(v);
    else if (k.startsWith('f:')) { const id = k.slice(k.lastIndexOf(':') + 1); if (isFileId(id)) into.add(id); }
  });
  if (ids) for (const id of ids) add(notes.get(id));
  else notes.forEach((m) => add(m));
  return into;
}

/** The files some notes use, their text and their entries in the tree: read before deleting them for good. */
export function usedBy(tree: Y.Doc, docs: Map<string, Y.Doc>, ids: string[]): Set<string> {
  const used = usedInTree(tree, ids);
  for (const id of ids) { const d = docs.get(id); if (d) usedInText(d, used); }
  return used;
}

/** Every file any note on the device uses. */
export function usedFiles(docs: Map<string, Y.Doc>): Set<string> {
  const used = new Set<string>();
  for (const [key, doc] of docs) {
    if (key === TREE) usedInTree(doc, undefined, used);
    else usedInText(doc, used);
  }
  return used;
}

// ---------- on the device ----------

export interface FileStore {
  get(id: string): Promise<Kept | undefined>;
  put(k: Kept): Promise<void>;
  remove(id: string): Promise<void>;
  /** The files waiting to upload. */
  queued(): Promise<string[]>;
  getMeta<T>(name: string): Promise<T | undefined>;
  setMeta(name: string, value: unknown): Promise<void>;
  close(): void;
}

const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
const done = (t: IDBTransaction) => new Promise<void>((ok, fail) => { t.oncomplete = () => ok(); t.onerror = () => fail(t.error); t.onabort = () => fail(t.error); });

export async function openFileStore(name: string, idb: IDBFactory = indexedDB): Promise<FileStore> {
  const open = idb.open(name, 1);
  open.onupgradeneeded = () => {
    // Bytes are kept as an ArrayBuffer, which every browser stores (some have had trouble with Blobs).
    open.result.createObjectStore('files', { keyPath: 'id' }).createIndex('queue', 'queue');
    open.result.createObjectStore('meta');
  };
  const db = await req(open);
  const write = async (fn: (s: IDBObjectStore) => void, store = 'files') => {
    const t = db.transaction(store, 'readwrite');
    fn(t.objectStore(store));
    await done(t);
  };
  return {
    get: async (id) => (await req(db.transaction('files').objectStore('files').get(id))) as Kept | undefined,
    put: (k) => write((s) => s.put(k)),
    remove: (id) => write((s) => s.delete(id)),
    queued: async () => (await req(db.transaction('files').objectStore('files').index('queue').getAllKeys())).map(String),
    getMeta: async <T>(n: string) => (await req(db.transaction('meta').objectStore('meta').get(n))) as T | undefined,
    setMeta: (n, value) => write((s) => s.put(value, n), 'meta'),
    close: () => db.close(),
  };
}

// ---------- on the server ----------

/** Makes a file's record in quill_files, with the id it was given. */
export async function uploadFile(pb: PocketBase, home: Home, k: FileMeta & { data: ArrayBuffer }) {
  const form = new FormData();
  form.append('id', k.id);
  for (const [name, value] of Object.entries(homeFields(home))) form.append(name, value);
  form.append('name', k.name);
  form.append('type', k.type);
  form.append('size', String(k.size));
  form.append('file', new Blob([k.data], { type: k.type }), k.name);
  await pb.collection('quill_files').create(form, { requestKey: null });
}

/** Whether a home has a file with this id. */
export const fileExists = (pb: PocketBase, home: Home, id: string) => pb.collection('quill_files').getOne(id, { fields: 'id,workspace', requestKey: null })
  .then((r) => inHome(home, r), (e) => { if (notFound(e)) return false; throw e; });

export const deleteFile = async (pb: PocketBase, id: string) => { await pb.collection('quill_files').delete(id, { requestKey: null }); };

// ---------- the files ----------

/** A file as it is on this device: waiting to upload, couldn't be uploaded, or not found anywhere. */
export type FileState = 'ready' | 'waiting' | 'failed' | 'missing';

export interface FilesOptions extends Home {
  online?: () => boolean;
}

const unreachable = (e: unknown) => (e as { status?: number })?.status === 0 || (e as { isAbort?: boolean })?.isAbort === true;
const notFound = (e: unknown) => (e as { status?: number })?.status === 404;

export class Files {
  private urls = new Map<string, string>(); // id -> an object URL of its bytes
  private types = new Map<string, string>(); // id -> the type its object URL was made with
  private loads = new Map<string, Promise<string | null>>();
  private saving = new Map<string, Promise<void>>();
  private queue = new Set<string>();
  private failed = new Set<string>();
  private missing = new Set<string>();
  private gone: string[] = []; // files notes deleted for good used, to delete if nothing else does
  private busy: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private retryMs = 0;
  private stopped = false;
  private listeners = new Set<() => void>();
  private readonly online: () => boolean;

  constructor(private pb: PocketBase, private store: FileStore, private o: FilesOptions) {
    this.online = o.online ?? (() => true);
  }

  async open() {
    for (const id of await this.store.queued()) this.queue.add(id);
    this.gone = (await this.store.getMeta<string[]>('gone')) ?? [];
  }

  async stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    await Promise.all(this.saving.values());
    await this.busy;
    await this.unsub?.().catch(() => {});
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.store.close();
  }

  onChange(fn: () => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private emit() { for (const fn of this.listeners) fn(); }

  /** Files added here still waiting to upload. */
  get unsent() { return this.queue.size; }
  /** Files notes deleted for good used, not yet checked. */
  get candidates() { return this.gone.length; }

  state(id: string): FileState {
    if (this.failed.has(id)) return 'failed';
    if (this.queue.has(id)) return 'waiting';
    if (this.missing.has(id)) return 'missing';
    return 'ready';
  }

  /** Keeps a file on the device and queues it to upload. Returns at once with its id, so a note can point at it. */
  add(file: Blob, name = (file as File).name || 'file'): FileMeta {
    if (file.size > MAX_SIZE) throw new TooBig(`“${name}” is ${sizeText(file.size)}; files can be up to ${sizeText(MAX_SIZE)}.`);
    const meta: FileMeta = { id: fileId(), name: name.slice(0, 255), type: (file.type || 'application/octet-stream').slice(0, 255), size: file.size };
    if (typeof URL.createObjectURL === 'function') { this.urls.set(meta.id, URL.createObjectURL(file)); this.types.set(meta.id, file.type); }
    this.queue.add(meta.id);
    const saved = file.arrayBuffer().then((data) => this.store.put({ ...meta, data, queue: 1 }));
    this.saving.set(meta.id, saved.finally(() => this.saving.delete(meta.id)));
    this.emit();
    void saved.then(() => this.kick(), () => { this.failed.add(meta.id); this.emit(); });
    return meta;
  }

  /** The type a file's URL serves it as, once it has one. */
  typeOf(id: string): string | undefined { return this.types.get(id); }

  /** A URL that shows the file, if it's on the device already. */
  url(id: string): string | undefined { return this.urls.get(id); }

  /** A URL that shows the file: from the device, else downloaded (and kept). Null if it can't be had now. */
  load(id: string): Promise<string | null> {
    const have = this.urls.get(id);
    if (have) return Promise.resolve(have);
    let p = this.loads.get(id);
    if (!p) {
      p = this.read(id).then((k) => {
        if (!k) return null;
        const u = URL.createObjectURL(new Blob([k.data], { type: k.type }));
        this.urls.set(id, u);
        this.types.set(id, k.type);
        return u;
      }).catch(() => null).finally(() => this.loads.delete(id));
      this.loads.set(id, p);
    }
    return p;
  }

  /** A file's bytes: from the device, else downloaded and kept. Undefined if it can't be had now. */
  async read(id: string): Promise<Kept | undefined> {
    await this.saving.get(id);
    const kept = await this.store.get(id);
    if (kept || !isFileId(id) || !this.online()) return kept;
    const col = this.pb.collection('quill_files');
    let rec;
    try { rec = await col.getOne(id, { requestKey: null }); } catch (e) {
      if (notFound(e)) { this.missing.add(id); this.emit(); }
      return undefined;
    }
    const token = await this.pb.files.getToken({ requestKey: null });
    const res = await fetch(this.pb.files.getURL(rec, rec.file, { token }));
    if (!res.ok) return undefined;
    const k: Kept = { id, name: rec.name || rec.file, type: rec.type || res.headers.get('content-type') || '', size: rec.size || 0, data: await res.arrayBuffer() };
    await this.store.put(k);
    this.missing.delete(id);
    return k;
  }

  /** Uploads what's waiting, now. Safe to call often: runs one at a time. Retries later when offline. */
  kick() { return this.run(async () => { await this.listen().catch(() => {}); await this.send(); }); }

  /** A file not found may still be uploading from another device: it's tried again once it's there. */
  private async listen() {
    if (this.unsub) return;
    this.unsub = await this.pb.collection('quill_files').subscribe('*', (e) => {
      if (e.action === 'create' && this.missing.delete(e.record.id)) this.emit();
    });
  }
  private unsub: (() => Promise<void>) | null = null;

  /** Notes that used these files were deleted for good: delete each once nothing else uses it (see `collect`). */
  async forget(ids: Iterable<string>) {
    for (const id of ids) if (isFileId(id) && !this.gone.includes(id)) this.gone.push(id);
    await this.store.setMeta('gone', this.gone);
    this.emit();
  }

  /** Deletes the candidates no note uses, here and on the server. `used` must be every file used by every note there
   *  is, so call it once caught up with the other devices. */
  collect(used: Set<string>) {
    return this.run(async () => {
      for (const id of [...this.gone]) {
        if (!used.has(id)) {
          // Not uploaded yet, maybe: it never needs to be.
          this.queue.delete(id);
          await this.pb.collection('quill_files').delete(id, { requestKey: null }).catch((e) => { if (!notFound(e)) throw e; });
          await this.store.remove(id);
          const u = this.urls.get(id);
          if (u) { URL.revokeObjectURL(u); this.urls.delete(id); }
        }
        this.gone = this.gone.filter((g) => g !== id);
        await this.store.setMeta('gone', this.gone);
      }
    });
  }

  private run(job: () => Promise<void>) {
    const next = this.busy.then(async () => {
      if (this.stopped || !this.online()) return;
      try {
        await job();
        this.retryMs = 0;
      } catch (e) {
        if (!unreachable(e)) console.warn('quill files', e);
        this.retryMs = Math.min(30_000, (this.retryMs || 1000) * 2);
        if (!this.timer && !this.stopped) this.timer = setTimeout(() => { this.timer = null; void this.kick(); }, this.retryMs);
      }
      this.emit();
    });
    this.busy = next.catch(() => {});
    return next;
  }

  private async send() {
    for (const id of [...this.queue]) {
      if (this.failed.has(id)) continue;
      await this.saving.get(id);
      const k = await this.store.get(id);
      if (!k) { this.queue.delete(id); continue; }
      const col = this.pb.collection('quill_files');
      try {
        await uploadFile(this.pb, this.o, k);
      } catch (e) {
        if (unreachable(e)) throw e;
        // Uploaded by an earlier try whose answer was lost?
        const there = await col.getOne(id, { fields: 'id', requestKey: null }).catch((x) => { if (unreachable(x)) throw x; return null; });
        if (!there) {
          // Refused: it stays on this device (and queued, to try again next time the app opens).
          console.warn('quill files: upload refused', e);
          this.failed.add(id);
          continue;
        }
      }
      this.queue.delete(id);
      const { queue: _q, ...sent } = k;
      await this.store.put(sent);
    }
  }
}
