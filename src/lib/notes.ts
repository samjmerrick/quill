// The page tree: one Yjs document (key "tree") shared by every device. Like Notion, a note can hold other notes
// (its `parent`), to any depth; there are no folders. Each note is a Y.Map of its own, so a rename on one device and
// a move on another both stay. A note's text is its own document, keyed by the note's id, with the editor's content
// in the fragment CONTENT.
//
// A database is a note of kind 'database' shown as a table inside the note it's in. Its rows are the notes
// whose parent is the database, so a row is a page like any other: it has its own text, trashes, restores and syncs
// the same way. The columns and each row's values live in the same Y.Maps (see databases.ts).
import * as Y from 'yjs';
import { readPageKeys } from './page-keys';

export const TREE = 'tree';
export const CONTENT = 'content';

/** `full`: shown as wide as the window rather than at reading width. `template`: an entry template of the database it's in
 *  (databases.ts), hidden from its views and from search. */
export interface Note {
  id: string; title: string; parent: string; created: number; updated: number; trashed: number; kind: string; full: boolean; template?: boolean;
  /** The page's emoji, and where it sits among the favourites (pages.ts). */
  icon?: string; fav?: number;
  /** Its place among the pages beside it in the sidebar, once dragged there (order.ts). */
  pos?: number;
  /** Set on the page new notes go in (pages.ts). */
  inbox?: number;
}
export interface Tree { notes: Map<string, Note>; kids: Map<string, Note[]> }

export type Entry = Y.Map<unknown>;
export const notesOf = (tree: Y.Doc) => tree.getMap<Entry>('notes');

export const newId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 16);

export const str = (m: Entry, k: string) => (typeof m.get(k) === 'string' ? (m.get(k) as string) : '');
const num = (m: Entry, k: string) => (typeof m.get(k) === 'number' ? (m.get(k) as number) : 0);

export const byCreated = (a: Note, b: Note) => a.created - b.created || a.id.localeCompare(b.id);
export const byRecent = (a: Note, b: Note) => b.updated - a.updated || b.created - a.created;
export const title = (n: Note | undefined) => n?.title.trim() || 'Untitled';
export const byTitle = (a: Note, b: Note) => title(a).localeCompare(title(b), undefined, { numeric: true, sensitivity: 'base' }) || byCreated(a, b);

export function readTree(tree: Y.Doc): Tree {
  const notes = new Map<string, Note>();
  notesOf(tree).forEach((m, id) => {
    const n: Note = {
      id, title: str(m, 'title'), parent: str(m, 'parent'), created: num(m, 'created'), updated: num(m, 'updated'), trashed: num(m, 'trashed'), kind: str(m, 'kind'),
      full: m.get('full') === true,
    };
    if (m.get('template') === true) n.template = true;
    readPageKeys(m, n);
    notes.set(id, n);
  });
  // A parent deleted for good on another device, or a loop made by two devices moving notes into each other at
  // once, leaves the note at the top level.
  for (const n of notes.values()) {
    if (!n.parent) continue;
    const seen = new Set([n.id]);
    for (let p = notes.get(n.parent); p; p = notes.get(p.parent)) {
      if (seen.has(p.id)) { n.parent = ''; break; }
      seen.add(p.id);
    }
    if (n.parent && !notes.has(n.parent)) n.parent = '';
  }
  const kids = new Map<string, Note[]>();
  for (const n of notes.values()) kids.set(n.parent, [...(kids.get(n.parent) ?? []), n]);
  for (const list of kids.values()) list.sort(byCreated);
  return { notes, kids };
}

/** A note's parents, the top one first, not including itself. */
export function ancestors(t: Tree, id: string): Note[] {
  const out: Note[] = [];
  for (let p = t.notes.get(t.notes.get(id)?.parent ?? ''); p; p = t.notes.get(p.parent)) out.unshift(p);
  return out;
}

/** In the trash: trashed itself, or inside a trashed note. */
export const inTrash = (t: Tree, id: string) => {
  const n = t.notes.get(id);
  return !!n && (n.trashed > 0 || ancestors(t, id).some((a) => a.trashed > 0));
};

/** Whether `id` is `inside` or one of its descendants. */
export const within = (t: Tree, id: string, inside: string) => id === inside || ancestors(t, id).some((a) => a.id === inside);

/** The notes directly inside `parent` ('' for the top level), not in the trash, in the order they were made.
 *  A database is a kind of page, so it's here too; its own children are its rows. */
export const children = (t: Tree, parent: string) => (t.kids.get(parent) ?? []).filter((n) => !n.trashed);
export const isDatabase = (n: Note | undefined) => n?.kind === 'database';
/** A whiteboard (whiteboard.ts): a canvas, not text. */
export const isWhiteboard = (n: Note | undefined) => n?.kind === 'whiteboard';

/** A note and everything inside it. */
export function descendants(t: Tree, id: string): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i++) for (const k of t.kids.get(out[i]) ?? []) out.push(k.id);
  return out;
}

// ---------- changes ----------

export function createNote(tree: Y.Doc, parent: string, name = '', kind = ''): string {
  const id = newId();
  const m: Entry = new Y.Map();
  tree.transact(() => {
    notesOf(tree).set(id, m);
    const now = Date.now();
    for (const [k, v] of Object.entries({ title: name, parent, created: now, updated: now, trashed: 0, ...(kind ? { kind } : {}) })) m.set(k, v);
  });
  return id;
}

export function setNote(tree: Y.Doc, id: string, patch: Partial<Omit<Note, 'id'>>) {
  const m = notesOf(tree).get(id);
  if (!m) return;
  // Never inside itself.
  if (patch.parent && within(readTree(tree), patch.parent, id)) return;
  tree.transact(() => { for (const [k, v] of Object.entries(patch)) if (m.get(k) !== v) m.set(k, v); });
}

/** Deletes for good: the note and everything inside it. Returns them all, whose documents go too. */
export function purgeNote(tree: Y.Doc, id: string): string[] {
  const ids = descendants(readTree(tree), id);
  tree.transact(() => { for (const n of ids) notesOf(tree).delete(n); });
  return ids;
}

/** What's in the trash, top level only: a note inside a trashed note goes with it. */
export function trash(t: Tree): Note[] {
  return [...t.notes.values()].filter((n) => n.trashed && !ancestors(t, n.id).some((a) => a.trashed)).sort((a, b) => b.trashed - a.trashed);
}

// ---------- text ----------

const LINK = /<(?:pageLink|databaseEmbed)\b[^>]*?\bid="([^"]+)"/gi;
/** The pages and databases a note's text links to. */
export const linkedIds = (doc: Y.Doc) => new Set([...doc.getXmlFragment(CONTENT).toString().matchAll(LINK)].map((m) => m[1]));

/** Taking a link out of a note's text, here, moves its page to the trash; putting it back (undo) brings the page
 *  back. Changes from other devices only update what's known, since the device that made them has done this.
 *  `onTrashed` is told which pages went, to offer Undo. Returns a function that stops watching. */
export function watchLinks(text: Y.Doc, tree: Y.Doc, parent: string, onTrashed?: (ids: string[]) => void, delayMs = 400): () => void {
  const at = text.getXmlFragment(CONTENT);
  let known = linkedIds(text);
  let mine = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const trashed = new Set<string>(); // pages this moved to the trash
  const check = () => {
    timer = undefined;
    const now = linkedIds(text);
    if (mine) {
      const t = readTree(tree);
      const gone = [...known].filter((id) => !now.has(id) && t.notes.get(id)?.parent === parent && !t.notes.get(id)!.trashed);
      for (const id of gone) { setNote(tree, id, { trashed: Date.now() }); trashed.add(id); }
      for (const id of now) if (!known.has(id) && trashed.delete(id)) setNote(tree, id, { trashed: 0 });
      if (gone.length) onTrashed?.(gone);
    }
    known = now;
    mine = false;
  };
  const on = (_: unknown, tr: Y.Transaction) => {
    if (tr.local) mine = true;
    clearTimeout(timer);
    timer = setTimeout(check, delayMs);
  };
  at.observeDeep(on);
  return () => { at.unobserveDeep(on); clearTimeout(timer); };
}

/** Every page (and database) inside a note is linked from its text: adds a link at the end for any that isn't, such
 *  as one whose link was deleted, or made on a device that hadn't the text yet. Not a database's rows, and not
 *  what's in the trash. Returns how many it added. */
export function linkMissing(t: Tree, doc: Y.Doc, parent: string): number {
  if (t.notes.get(parent)?.kind === 'database' || t.notes.get(parent)?.kind === 'whiteboard') return 0;
  const have = doc.getXmlFragment(CONTENT).toString();
  const missing = (t.kids.get(parent) ?? []).filter((k) => !k.trashed && !have.includes(k.id));
  for (const k of missing) appendLink(doc, 'page', k.id);
  return missing.length;
}

/** Adds a link to the end of a note's text: a page as a line of its own, a database as a table. */
export function appendLink(doc: Y.Doc, kind: 'page' | 'inline', id: string) {
  const at = doc.getXmlFragment(CONTENT);
  if (kind === 'inline') {
    const el = new Y.XmlElement('databaseEmbed');
    el.setAttribute('id', id);
    at.push([el]);
  } else {
    const p = new Y.XmlElement('paragraph');
    const link = new Y.XmlElement('pageLink');
    link.setAttribute('id', id);
    p.insert(0, [link]);
    at.push([p]);
  }
}

/** Copies a note's text into another (empty) note's: fresh copies of every block, so the two are edited apart. */
export function copyText(from: Y.Doc, to: Y.Doc) {
  const blocks = from.getXmlFragment(CONTENT).toArray().map((n) => (n as Y.XmlElement | Y.XmlText).clone());
  if (blocks.length) to.getXmlFragment(CONTENT).push(blocks);
}

/** The plain text of a fragment of rich text (a note's, or a sticky's on a whiteboard). Blocks end in a new line. */
export function xmlText(frag: Y.XmlFragment): string {
  const out: string[] = [];
  const walk = (n: Y.XmlElement | Y.XmlFragment | Y.XmlText) => {
    if (n instanceof Y.XmlText) {
      out.push((n.toDelta() as Array<{ insert: unknown }>).map((d) => (typeof d.insert === 'string' ? d.insert : '')).join(''));
      return;
    }
    n.toArray().forEach((c) => walk(c as Y.XmlElement | Y.XmlText));
    if (n instanceof Y.XmlElement) out.push('\n');
  };
  walk(frag);
  return out.join('');
}

/** A note's plain text, for search and previews. Blocks are separated by new lines. */
export function noteText(doc: Y.Doc): string {
  const out: string[] = [xmlText(doc.getXmlFragment(CONTENT))];
  // A whiteboard's words (whiteboard.ts): each item's text, plain or rich.
  if (doc.share.has('board')) {
    doc.getMap<Y.Map<unknown>>('board').forEach((m) => {
      if (!(m instanceof Y.Map)) return;
      const t = m.get('text');
      const rt = m.get('rt');
      if (rt instanceof Y.XmlFragment) out.push('\n', xmlText(rt));
      else if (t instanceof Y.Text) out.push('\n', t.toString());
    });
  }
  return out.join('').replace(/\n{2,}/g, '\n').trim();
}

export interface Hit { note: Note; where: 'title' | 'text'; snippet: string; at: number; len: number }

/** The first 160 characters of a text, ending on a whole word (but not before `keep`) and with "…" if there's more. */
function cut(text: string, keep = 0): string {
  if (text.length <= 160) return text;
  const space = text.slice(0, 161).search(/\s\S*$/);
  return `${text.slice(0, space > keep ? space : 160).replace(/[\s·]+$/, '')}…`;
}

/** Notes whose title or text has every word of the query, titles first, then most recent. */
export function search(t: Tree, text: (id: string) => string, query: string): Hit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits: Array<Hit & { rank: number }> = [];
  for (const note of t.notes.values()) {
    if (note.template || inTrash(t, note.id)) continue;
    const name = title(note).toLowerCase();
    const body = text(note.id);
    const lower = body.toLowerCase();
    if (!words.every((w) => name.includes(w) || lower.includes(w))) continue;
    const inTitle = words.every((w) => name.includes(w));
    const first = words.map((w) => lower.indexOf(w)).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? -1;
    let snippet = '';
    let at = -1;
    let len = 0;
    if (first >= 0) {
      const start = Math.max(0, body.lastIndexOf('\n', first) + 1, first - 60);
      const w = words.find((x) => lower.indexOf(x) === first)!;
      snippet = (start > 0 && body[start - 1] !== '\n' ? '…' : '') + cut(body.slice(start), first - start + w.length - 1).replace(/\n/g, ' · ');
      at = snippet.toLowerCase().indexOf(w);
      len = w.length;
    } else snippet = cut(body).replace(/\n/g, ' · ');
    hits.push({ note, where: inTitle ? 'title' : 'text', snippet, at, len, rank: inTitle ? 0 : 1 });
  }
  return hits.sort((a, b) => a.rank - b.rank || byRecent(a.note, b.note));
}

// ---------- covers ----------

/** A page's cover: an image (a file, see files.ts) shown full width above the title, and how far down it's shown,
 *  0 (its top) to 100 (its bottom). Kept on the note's entry in the tree as `cover` and `coverY`. */
export interface Cover { file: string; y: number }

export function coverOf(tree: Y.Doc, id: string): Cover | null {
  const m = notesOf(tree).get(id);
  const file = m?.get('cover');
  if (!m || typeof file !== 'string' || !file) return null;
  const y = m.get('coverY');
  return { file, y: typeof y === 'number' && y >= 0 && y <= 100 ? y : 50 };
}

/** Sets a page's cover (or part of it: a new position keeps the image), or takes it away with null. */
export function setCover(tree: Y.Doc, id: string, cover: Partial<Cover> | null) {
  const m = notesOf(tree).get(id);
  if (!m) return;
  tree.transact(() => {
    if (!cover) { m.delete('cover'); m.delete('coverY'); return; }
    if (cover.file) { m.set('cover', cover.file); if (cover.y === undefined) m.set('coverY', 50); }
    if (cover.y !== undefined) m.set('coverY', Math.round(Math.max(0, Math.min(100, cover.y)) * 10) / 10);
  });
}
