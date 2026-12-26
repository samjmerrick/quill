// What a device keeps of its notes, in IndexedDB, so they open and can be edited with no signal. One database per
// person.
// - Every change is appended to `log` as it happens (one small write), so closing the app straight after typing
//   loses nothing.
// - Now and then a document's log is folded into `docs`: its whole Yjs state plus the changes not yet sent, written
//   in the same transaction that deletes the log entries it folded in.

export interface Saved { state: Uint8Array | null; pending: Uint8Array | null }
export interface Logged { id: number; key: string; update: Uint8Array; local: boolean }

export interface Store {
  /** Every saved document by key, and the changes logged since, oldest first. */
  load(): Promise<{ docs: Map<string, Saved>; log: Logged[] }>;
  append(key: string, update: Uint8Array, local: boolean): Promise<number>;
  /** Replaces a document's saved copy, dropping its log entries up to `upTo`. */
  put(key: string, saved: Saved, upTo: number): Promise<void>;
  remove(key: string): Promise<void>;
  getMeta<T>(name: string): Promise<T | undefined>;
  setMeta(name: string, value: unknown): Promise<void>;
  close(): void;
}

const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
const done = (t: IDBTransaction) => new Promise<void>((ok, fail) => { t.oncomplete = () => ok(); t.onerror = () => fail(t.error); t.onabort = () => fail(t.error); });

export async function openStore(name: string, idb: IDBFactory = indexedDB): Promise<Store> {
  const open = idb.open(name, 1);
  open.onupgradeneeded = () => {
    open.result.createObjectStore('docs');
    open.result.createObjectStore('meta');
    open.result.createObjectStore('log', { keyPath: 'id', autoIncrement: true }).createIndex('key', 'key');
  };
  const db = await req(open);

  /** Deletes `key`'s log entries up to `upTo` (all of them when omitted), inside `t`. */
  const dropLog = (t: IDBTransaction, key: string, upTo = Infinity) => {
    const cursor = t.objectStore('log').index('key').openCursor(key);
    cursor.onsuccess = () => {
      const c = cursor.result;
      if (!c) return;
      if ((c.value as Logged).id <= upTo) c.delete();
      c.continue();
    };
  };

  return {
    async load() {
      const t = db.transaction(['docs', 'log']);
      const s = t.objectStore('docs');
      const [keys, values, log] = await Promise.all([req(s.getAllKeys()), req(s.getAll()), req(t.objectStore('log').getAll())]);
      return { docs: new Map(keys.map((k, i) => [String(k), values[i] as Saved])), log: log as Logged[] };
    },
    async append(key, update, local) {
      return (await req(db.transaction('log', 'readwrite').objectStore('log').add({ key, update, local }))) as number;
    },
    async put(key, saved, upTo) {
      const t = db.transaction(['docs', 'log'], 'readwrite');
      t.objectStore('docs').put(saved, key);
      dropLog(t, key, upTo);
      await done(t);
    },
    async remove(key) {
      const t = db.transaction(['docs', 'log'], 'readwrite');
      t.objectStore('docs').delete(key);
      dropLog(t, key);
      await done(t);
    },
    async getMeta<T>(n: string) { return (await req(db.transaction('meta').objectStore('meta').get(n))) as T | undefined; },
    async setMeta(n, value) {
      const t = db.transaction('meta', 'readwrite');
      t.objectStore('meta').put(value, n);
      await done(t);
    },
    close: () => db.close(),
  };
}
