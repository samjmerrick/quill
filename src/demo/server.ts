// The demo's server, in the page: it answers what the app asks at /api and /auth, as Quill's own server and PocketBase
// would for one person, and keeps the records in this browser. So the app itself is the same, and nothing a visitor
// writes leaves their browser. Tabs share the records and hear each other's changes, as devices do.
//
// It knows only what the app asks for (src/lib/sync.ts, files.ts, workspaces.ts, account.ts) and refuses the rest.
import { fileId } from '../lib/files';

type Row = Record<string, unknown> & { id: string };
/** What a visitor starts with. */
export type Rows = Partial<Record<Collection, Row[]>>;

const COLLECTIONS = ['quill_docs', 'quill_updates', 'quill_files', 'quill_workspaces', 'quill_members'] as const;
type Collection = (typeof COLLECTIONS)[number];
const isCollection = (c: string): c is Collection => (COLLECTIONS as readonly string[]).includes(c);
/** Those whose records belong to a workspace, and go with it. */
const IN_WORKSPACE = ['quill_docs', 'quill_updates', 'quill_files', 'quill_members'] as const;

const NOT_HERE = 'Accounts can’t be changed in the demo.';

const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
const done = (t: IDBTransaction) => new Promise<void>((ok, fail) => { t.oncomplete = () => ok(); t.onerror = () => fail(t.error); t.onabort = () => fail(t.error); });

/** A time as PocketBase writes it. */
const now = () => new Date().toISOString().replace('T', ' ');
const answer = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const refuse = (status: number, message: string) => answer({ status, message, data: {} }, status);

/** The filters the app sends: comparisons joined by && and ||, with no brackets. Any other throws. */
export function matcher(filter: string): (r: Row) => boolean {
  if (!filter.trim()) return () => true;
  const any = filter.split('||').map((all) => all.split('&&').map((one) => {
    const m = /^\s*(\w+)\s*(=|>=|<)\s*(?:"([^"]*)"|'([^']*)')\s*$/.exec(one);
    if (!m) throw new Error(`The demo doesn’t know the filter ${one}`);
    const [, field, op] = m, value = m[3] ?? m[4];
    return (r: Row) => { const v = String(r[field] ?? ''); return op === '=' ? v === value : op === '<' ? v < value : v >= value; };
  }));
  return (r) => any.some((all) => all.every((is) => is(r)));
}

interface Change { action: 'create' | 'update' | 'delete'; collection: Collection; record: Row }

export class DemoServer {
  private topics: string[] = [];
  private live = new Set<EventTarget>();
  private tabs: BroadcastChannel;

  private constructor(private db: IDBDatabase, private person: string, restarted: () => void) {
    this.tabs = new BroadcastChannel(`quill-demo-${person}`);
    this.tabs.onmessage = (e: MessageEvent<Change | 'restart'>) => { if (e.data === 'restart') restarted(); else this.tell(e.data); };
  }

  /** Opens `person`'s records, made of what `seed` gives the first time. `restarted` is called when another tab starts again. */
  static async open(person: string, seed: () => Promise<Rows>, restarted = () => {}, idb: IDBFactory = indexedDB): Promise<DemoServer> {
    const open = idb.open(`quill-demo-${person}`, 1);
    open.onupgradeneeded = () => {
      for (const c of COLLECTIONS) open.result.createObjectStore(c, { keyPath: 'id' });
      open.result.createObjectStore('meta');
    };
    const db = await req(open);
    const seeded = (t: IDBTransaction) => req(t.objectStore('meta').get('seeded'));
    if (!await seeded(db.transaction('meta'))) {
      const rows = await seed();
      const t = db.transaction([...COLLECTIONS, 'meta'], 'readwrite');
      const finished = done(t);
      if (!await seeded(t)) { // another tab may have been first
        for (const c of COLLECTIONS) for (const r of rows[c] ?? []) t.objectStore(c).put({ created: now(), updated: now(), ...r });
        t.objectStore('meta').put(true, 'seeded');
      }
      await finished;
    }
    return new DemoServer(db, person, restarted);
  }

  /** Has the other tabs start again too. */
  restart() { this.tabs.postMessage('restart'); }
  close() { this.tabs.close(); this.db.close(); }

  /** Whether an address is this server's to answer. */
  static answers(path: string) { return path.startsWith('/api/') || path.startsWith('/auth/'); }

  async fetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
    const url = new URL(input instanceof Request ? input.url : input, 'http://demo.invalid');
    const method = (init.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    try {
      return await this.route(url, method, init.body);
    } catch (e) {
      console.warn('quill demo', method, url.pathname, e);
      return refuse(400, 'That didn’t work in the demo.');
    }
  }

  private async route(url: URL, method: string, body: RequestInit['body']): Promise<Response> {
    const path = url.pathname;
    if (path === '/auth/me') return answer({ id: this.person, email: 'you@example.com', name: 'You', role: 'member', demo: true, label: '' });
    if (path === '/auth/agents' && method === 'GET') return answer({ agents: [], address: '' });
    if (path.startsWith('/auth/')) return refuse(403, NOT_HERE);
    if (path === '/api/realtime') { this.topics = (JSON.parse(String(body)) as { subscriptions?: string[] }).subscriptions ?? []; return answer(null, 204); }
    if (path === '/api/files/token') return answer({ token: 'demo' });
    const file = /^\/api\/files\/\w+\/(\w+)\//.exec(path);
    if (file) {
      const f = await this.get('quill_files', file[1]);
      return f ? new Response(f.data as ArrayBuffer, { headers: { 'Content-Type': String(f.type) } }) : refuse(404, 'Not found.');
    }
    const [, name, id] = /^\/api\/collections\/(\w+)\/records(?:\/(\w+))?$/.exec(path) ?? [];
    if (name === 'users' && id === this.person && method === 'GET') return answer({ id, verified: true });
    if (!name || !isCollection(name)) return refuse(404, 'Not found.');
    if (method === 'GET') return id ? this.one(name, id) : this.list(name, url.searchParams);
    if (method === 'POST' && !id) return this.create(name, await fields(body));
    if (method === 'PATCH' && id) return this.update(name, id, await fields(body));
    if (method === 'DELETE' && id) return this.remove(name, id);
    return refuse(405, 'Not allowed.');
  }

  // ---------- records ----------

  private get(c: Collection, id: string) { return req(this.db.transaction(c).objectStore(c).get(id)) as Promise<Row | undefined>; }

  private async one(c: Collection, id: string) {
    const r = await this.get(c, id);
    return r ? answer(shown(c, r)) : refuse(404, 'Not found.');
  }

  private async list(c: Collection, q: URLSearchParams) {
    const rows = (await req(this.db.transaction(c).objectStore(c).getAll()) as Row[]).filter(matcher(q.get('filter') ?? ''));
    const by = q.get('sort');
    if (by) rows.sort((a, b) => (String(a[by]) < String(b[by]) ? -1 : String(a[by]) > String(b[by]) ? 1 : 0));
    const page = Number(q.get('page') ?? 1), perPage = Number(q.get('perPage') ?? 30);
    return answer({ page, perPage, totalItems: rows.length, totalPages: Math.ceil(rows.length / perPage), items: rows.slice((page - 1) * perPage, page * perPage).map((r) => shown(c, r)) });
  }

  private async create(c: Collection, given: Record<string, unknown>) {
    if (c === 'quill_members') return refuse(403, 'Nobody can be invited in the demo.');
    const t = this.db.transaction(c, 'readwrite');
    const finished = done(t);
    const s = t.objectStore(c);
    const r: Row = { ...given, id: String(given.id || fileId()), created: now(), updated: now() };
    // As the collections' indexes have it: one of each id, and one snapshot of each note.
    const taken = await req(s.get(r.id)) || (c === 'quill_docs' && (await req(s.getAll()) as Row[]).some((d) => d.workspace === r.workspace && d.key === r.key));
    if (!taken) s.put(r);
    await finished;
    if (taken) return refuse(400, 'There is one already.');
    this.changed({ action: 'create', collection: c, record: shown(c, r) });
    return answer(shown(c, r));
  }

  private async update(c: Collection, id: string, given: Record<string, unknown>) {
    const t = this.db.transaction(c, 'readwrite');
    const finished = done(t);
    const was = await req(t.objectStore(c).get(id)) as Row | undefined;
    const r = was && { ...was, ...given, id, updated: now() };
    if (r) t.objectStore(c).put(r);
    await finished;
    if (!r) return refuse(404, 'Not found.');
    this.changed({ action: 'update', collection: c, record: shown(c, r) });
    return answer(shown(c, r));
  }

  private async remove(c: Collection, id: string) {
    const t = this.db.transaction(COLLECTIONS, 'readwrite');
    const finished = done(t);
    const r = await req(t.objectStore(c).get(id)) as Row | undefined;
    t.objectStore(c).delete(id);
    if (r && c === 'quill_workspaces') {
      for (const inside of IN_WORKSPACE) for (const x of await req(t.objectStore(inside).getAll()) as Row[]) if (x.workspace === id) t.objectStore(inside).delete(x.id);
    }
    await finished;
    if (!r) return refuse(404, 'Not found.');
    this.changed({ action: 'delete', collection: c, record: shown(c, r) });
    return answer(null, 204);
  }

  // ---------- live ----------

  private changed(c: Change) { this.tabs.postMessage(c); this.tell(c); }

  private tell({ action, collection, record }: Change) {
    for (const topic of this.topics) {
      if (topic.split('?')[0] !== `${collection}/*`) continue;
      for (const s of this.live) s.dispatchEvent(new MessageEvent(topic, { data: JSON.stringify({ action, record }) }));
    }
  }

  /** What the app listens to in place of an EventSource. */
  stream() {
    const { live } = this;
    const s = Object.assign(new EventTarget(), { close: () => { live.delete(s); } }) as EventTarget & { close(): void };
    live.add(s);
    setTimeout(() => { if (live.has(s)) s.dispatchEvent(new MessageEvent('PB_CONNECT', { data: '{"clientId":"demo"}', lastEventId: 'demo' })); }, 0);
    return s;
  }
}

/** A record as it's answered: a file's bytes are asked for on their own. */
function shown(c: Collection, r: Row): Row {
  const { data, ...rest } = r;
  return { collectionId: c, collectionName: c, ...rest, ...(c === 'quill_files' ? { file: String(r.name || 'file') } : data === undefined ? {} : { data }) };
}

async function fields(body: RequestInit['body']): Promise<Record<string, unknown>> {
  if (!(body instanceof FormData)) return JSON.parse(String(body ?? '{}')) as Record<string, unknown>;
  const { file, size, ...rest } = Object.fromEntries(body.entries());
  return { ...rest, size: Number(size), data: file instanceof Blob ? await file.arrayBuffer() : new ArrayBuffer(0) };
}
