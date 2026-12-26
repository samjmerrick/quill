// What a page can be besides its title and text: its icon, a place among the favourites, copies of it (Duplicate)
// and templates to start new pages from. All of it is the page tree's flat keys (page-keys.ts) and copies of notes'
// text documents, so it syncs, merges and works offline like the rest of the tree.
import * as Y from 'yjs';
import { appendLink, byCreated, byTitle, CONTENT, inTrash, newId, notesOf, readTree, title, type Entry, type Note, type Tree } from './notes';
import { FAV, ICON, ICON_FILE, ICON_KEYS, ICON_SET, INBOX } from './page-keys';
import { MENTION } from './mention';
import { cardsToText, copyBoard } from './whiteboard';

// ---------- icons ----------

/** Sets a page's icon, as Note.icon has it: an emoji, `i:<name>:<colour>` from Quill's set, or `f:<file>` for a
 *  picture. '' removes it. */
export function setIcon(tree: Y.Doc, id: string, icon: string) {
  const m = notesOf(tree).get(id);
  if (!m) return;
  const [key, value] = icon.startsWith('i:') ? [ICON_SET, icon.slice(2)] : icon.startsWith('f:') ? [ICON_FILE, icon.slice(2)] : [ICON, icon];
  tree.transact(() => {
    for (const k of ICON_KEYS) if (m.has(k) && (k !== key || !value)) m.delete(k);
    if (value && m.get(key) !== value) m.set(key, value);
  });
}

// ---------- where new notes go ----------

/** The page New note puts notes in: the one chosen last that's still there (not in the trash, not a whiteboard),
 *  else '' for the top level. Two devices choosing at once both keep their key; the later choice wins. */
export function newNotesParent(t: Tree): string {
  let best: Note | undefined;
  for (const n of t.notes.values()) {
    if (n.inbox === undefined || n.template || n.kind === 'whiteboard' || inTrash(t, n.id)) continue;
    if (!best || n.inbox > best.inbox! || (n.inbox === best.inbox && n.id > best.id)) best = n;
  }
  return best?.id ?? '';
}

/** Makes a page where new notes go, or (on false) the top level again. */
export function setNewNotesParent(tree: Y.Doc, id: string, on: boolean) {
  tree.transact(() => {
    notesOf(tree).forEach((m, k) => { if (m.has(INBOX) && (k !== id || !on)) m.delete(INBOX); });
    if (on) notesOf(tree).get(id)?.set(INBOX, Date.now());
  });
}

// ---------- favourites ----------

/** The favourites in their order. One in the trash isn't listed, but keeps its place for when it's restored. */
export function favourites(t: Tree): Note[] {
  return [...t.notes.values()].filter((n) => n.fav !== undefined && !n.template && !inTrash(t, n.id))
    .sort((a, b) => a.fav! - b.fav! || a.id.localeCompare(b.id));
}

/** Adds a page at the end of the favourites. */
export function addFavourite(tree: Y.Doc, id: string) {
  const m = notesOf(tree).get(id);
  if (!m || typeof m.get(FAV) === 'number') return;
  const t = readTree(tree);
  m.set(FAV, Math.max(0, ...[...t.notes.values()].map((n) => n.fav ?? 0)) + 1);
}

export function removeFavourite(tree: Y.Doc, id: string) { notesOf(tree).get(id)?.delete(FAV); }

/** Puts a favourite just before `before` ('' for the end). Only its own key changes, unless the numbers between two
 *  neighbours have run out, when the list is numbered afresh. */
export function moveFavourite(tree: Y.Doc, id: string, before: string) {
  const list = favourites(readTree(tree)).filter((n) => n.id !== id);
  const m = notesOf(tree).get(id);
  if (!m) return;
  const i = before ? list.findIndex((n) => n.id === before) : -1;
  const at = i < 0 ? list.length : i;
  const prev = list[at - 1]?.fav;
  const next = list[at]?.fav;
  const place = prev === undefined ? (next === undefined ? 1 : next - 1) : next === undefined ? prev + 1 : (prev + next) / 2;
  if (place === prev || place === next) {
    tree.transact(() => {
      const order = [...list.slice(0, at).map((n) => n.id), id, ...list.slice(at).map((n) => n.id)];
      order.forEach((k, n) => notesOf(tree).get(k)?.set(FAV, n + 1));
    });
    return;
  }
  m.set(FAV, place);
}

// ---------- copies ----------

/** A note's text document, made if it doesn't exist yet. */
export type TextOf = (id: string) => Y.Doc;

/** Keys a copy never takes from its original: which note it is, where, when, and whether it's a favourite. */
const OWN = new Set(['title', 'parent', 'created', 'updated', 'trashed', FAV, INBOX]);

/** The notes a copy of `id` takes along: with `inside`, every page in it; without, only what's part of the page
 *  itself: the databases in it and their rows. Not what's in the trash. In the order they were made. */
function copied(t: Tree, id: string, inside: boolean): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i++) {
    const at = t.notes.get(out[i]);
    for (const k of [...(t.kids.get(out[i]) ?? [])].sort(byCreated)) {
      if (k.trashed) continue;
      if (inside || at?.kind === 'database' || k.kind === 'database') out.push(k.id);
    }
  }
  return out;
}

function remapValue(key: string, v: unknown, map: Map<string, string>): unknown {
  if ((key === 'cover' || key === ICON_FILE) && typeof v === 'string') return map.get(v) ?? v;
  if (key === 'tpl' && typeof v === 'string') return map.get(v) ?? v;
  if (key.startsWith('c:') && typeof v === 'string') { // a relation to a database copied along points at its copy
    try {
      const o = JSON.parse(v) as Record<string, unknown>;
      if (o && typeof o.db === 'string' && map.has(o.db)) return JSON.stringify({ ...o, db: map.get(o.db) });
    } catch { /* not JSON */ }
  }
  return v instanceof Y.AbstractType ? v.clone() : v;
}
function remapKey(key: string, map: Map<string, string>): string {
  // A link to a row copied along points at the copy of the row, and a Files cell's file at the copy of the file.
  const m = /^(r:[^:]+:|f:[^:]+:)(.+)$/.exec(key);
  return m && map.has(m[2]) ? m[1] + map.get(m[2]) : key;
}

/** Copies a block of text, pointing links (and files) at the copies in `map`. A page link to a page not copied along
 *  becomes a mention, so the copy doesn't claim a page that isn't inside it; or, copied to where that page can't be seen
 *  (`words` names it), just its title. */
function cloneRemap(n: Y.XmlElement | Y.XmlText, map: Map<string, string>, words?: (id: string) => string): Y.XmlElement | Y.XmlText {
  if (n instanceof Y.XmlText) return n.clone();
  const attrs = n.getAttributes() as Record<string, unknown>;
  const target = typeof attrs.id === 'string' ? attrs.id : '';
  let name = n.nodeName;
  if ((name === 'pageLink' || name === 'databaseEmbed' || name === MENTION) && target) {
    if (map.has(target)) attrs.id = map.get(target);
    else if (words && name === 'databaseEmbed') { const p = new Y.XmlElement('paragraph'); p.insert(0, [new Y.XmlText(words(target))]); return p; }
    else if (words) return new Y.XmlText(words(target));
    else if (name === 'pageLink') { name = MENTION; attrs.date = ''; }
  }
  if (typeof attrs.file === 'string' && map.has(attrs.file)) attrs.file = map.get(attrs.file);
  const el = new Y.XmlElement(name);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) el.setAttribute(k, v as string);
  const kids = n.toArray().map((c) => cloneRemap(c as Y.XmlElement | Y.XmlText, map, words));
  if (kids.length) el.insert(0, kids);
  return el;
}

function copyTextRemap(from: Y.Doc, to: Y.Doc, map: Map<string, string>, words?: (id: string) => string) {
  const blocks = from.getXmlFragment(CONTENT).toArray().map((b) => cloneRemap(b as Y.XmlElement | Y.XmlText, map, words));
  if (blocks.length) to.getXmlFragment(CONTENT).push(blocks);
}

/** Copies `src` (and what it takes along, see `copied`) into `parent`. `into` fills that existing (new, empty) note
 *  rather than making one; `name` is the copy's title. Returns the copy's id. */
function copyNote(tree: Y.Doc, text: TextOf, src: string, o: { parent: string; inside: boolean; name: string; into?: string }): string {
  const t = readTree(tree);
  if (!t.notes.has(src)) return '';
  const ids = copied(t, src, o.inside);
  const map = new Map(ids.map((id) => [id, id === src && o.into ? o.into : newId()]));
  const now = Date.now();
  tree.transact(() => {
    ids.forEach((id, i) => {
      const from = notesOf(tree).get(id)!;
      const to = map.get(id)!;
      let m: Entry | undefined = notesOf(tree).get(to);
      if (!m) { m = new Y.Map(); notesOf(tree).set(to, m); }
      for (const [k, v] of from.entries()) if (!OWN.has(k)) m.set(remapKey(k, map), remapValue(k, v, map));
      const n = t.notes.get(id)!;
      m.set('title', id === src ? o.name : n.title);
      if (id === src) { if (!o.into) m.set('parent', o.parent); } else m.set('parent', map.get(n.parent) ?? o.parent);
      if (!o.into || id !== src) m.set('created', now + i); // copies keep their order
      m.set('updated', now);
      m.set('trashed', 0);
    });
  });
  for (const id of ids) { copyTextRemap(text(id), text(map.get(id)!), map); copyBoard(text(id), text(map.get(id)!), map); }
  return map.get(src)!;
}

/** Links a copy from the text of the page it's in, just after the original's link (a table stays a table). */
function linkCopy(tree: Y.Doc, text: TextOf, orig: string, copy: string) {
  const t = readTree(tree);
  const parent = t.notes.get(orig)?.parent ?? '';
  if (!parent || t.notes.get(parent)?.kind === 'database') return;
  const at = text(parent).getXmlFragment(CONTENT);
  const blocks = at.toArray();
  const i = blocks.findIndex((b) => b.toString().includes(`id="${orig}"`));
  const inline = i >= 0 && blocks[i] instanceof Y.XmlElement && (blocks[i] as Y.XmlElement).nodeName === 'databaseEmbed';
  let block: Y.XmlElement;
  if (inline) { block = new Y.XmlElement('databaseEmbed'); block.setAttribute('id', copy); }
  else {
    block = new Y.XmlElement('paragraph');
    const link = new Y.XmlElement('pageLink');
    link.setAttribute('id', copy);
    block.insert(0, [link]);
  }
  at.insert(i >= 0 ? i + 1 : at.length, [block]);
}

/** A copy of a page next to it, named “… (copy)”: its title, icon, text and, for a database, its columns, views and
 *  rows. `inside` takes the pages inside it too. Links between the notes copied point at the copies. */
export function duplicate(tree: Y.Doc, text: TextOf, id: string, inside: boolean): string {
  const n = readTree(tree).notes.get(id);
  if (!n) return '';
  const copy = copyNote(tree, text, id, { parent: n.parent, inside, name: `${title(n)} (copy)` });
  linkCopy(tree, text, id, copy);
  return copy;
}

/** A set of notes: a page tree and its texts (a person's private notes, or a workspace's). */
export interface NoteSet { tree: Y.Doc; text: TextOf }

/** The notes `copyTo` would copy. */
export const copiedWith = (tree: Y.Doc, id: string) => copied(readTree(tree), id, true);

/** Copies a page, with the pages inside it, into another set of notes, inside its page `parent` ('' for the top level),
 *  linked from that page's text. `files` maps the files they use to copies kept there. What isn't copied can't be seen
 *  from there: links to and cards of other pages become their titles, and relations to databases left behind are left
 *  out. Returns the copy's id. */
export function copyTo(from: NoteSet, to: NoteSet, id: string, parent: string, files: Map<string, string>): string {
  const t = readTree(from.tree);
  const top = t.notes.get(id);
  if (!top) return '';
  const ids = copied(t, id, true);
  const map = new Map([...files, ...ids.map((n) => [n, newId()] as const)]);
  const copies = new Set(ids.map((n) => map.get(n)!));
  const words = (n: string) => title(t.notes.get(n));
  const now = Date.now();
  // Relations whose other database stays behind, by their column's id.
  const cut = new Set<string>();
  for (const n of ids) {
    notesOf(from.tree).get(n)!.forEach((v, k) => {
      if (!k.startsWith('c:') || typeof v !== 'string') return;
      try { const c = JSON.parse(v) as { type?: string; db?: string }; if (c.type === 'relation' && !map.has(c.db ?? '')) cut.add(k.slice(2)); } catch { /* not a column */ }
    });
  }
  // The texts first, so a copy is never listed before it has its words.
  for (const n of ids) {
    const doc = to.text(map.get(n)!);
    copyTextRemap(from.text(n), doc, map, words);
    copyBoard(from.text(n), doc, map);
    cardsToText(doc, copies, (p) => words(ids.find((x) => map.get(x) === p) ?? p));
  }
  to.tree.transact(() => ids.forEach((n, i) => {
    const m: Entry = new Y.Map();
    const at = t.notes.get(n)!;
    notesOf(to.tree).set(map.get(n)!, m);
    for (const [k, v] of notesOf(from.tree).get(n)!.entries()) {
      if (OWN.has(k) || (n === id && k === 'template')) continue;
      const col = /^[cr]:([^:]+)/.exec(k)?.[1];
      if (col && cut.has(col)) continue;
      m.set(remapKey(k, map), remapValue(k, v, map));
    }
    for (const [k, v] of Object.entries({ title: at.title, parent: n === id ? parent : map.get(at.parent)!, created: at.created, updated: now + i, trashed: 0 })) m.set(k, v);
  }));
  const into = readTree(to.tree).notes.get(parent);
  if (into && into.kind !== 'database' && into.kind !== 'whiteboard') appendLink(to.text(parent), top.kind === 'database' ? 'inline' : 'page', map.get(id)!);
  return map.get(id)!;
}

// ---------- templates ----------

/** The page that holds the templates: a note of this kind at the top of the tree, made when first needed. */
export const TEMPLATES = 'templates';

/** The Templates page (the first made, if two devices each made one before they met). */
export function templatesPage(t: Tree): Note | undefined {
  return [...t.notes.values()].filter((n) => n.kind === TEMPLATES && !inTrash(t, n.id)).sort(byCreated)[0];
}

/** The templates: the pages in every Templates page, by name. */
export function pageTemplates(t: Tree): Note[] {
  const roots = [...t.notes.values()].filter((n) => n.kind === TEMPLATES && !inTrash(t, n.id));
  return roots.flatMap((r) => (t.kids.get(r.id) ?? []).filter((k) => !k.trashed && !k.template)).sort(byTitle);
}

/** Puts a copy of a page, with the pages inside it, into the Templates page. Returns the template's id. */
export function saveAsTemplate(tree: Y.Doc, text: TextOf, id: string): string {
  const t = readTree(tree);
  const n = t.notes.get(id);
  if (!n) return '';
  let root = templatesPage(t)?.id;
  if (!root) {
    root = newId();
    const m: Entry = new Y.Map();
    tree.transact(() => {
      notesOf(tree).set(root!, m);
      const now = Date.now();
      for (const [k, v] of Object.entries({ title: 'Templates', parent: '', created: now, updated: now, trashed: 0, kind: TEMPLATES })) m.set(k, v);
    });
  }
  const copy = copyNote(tree, text, id, { parent: root, inside: true, name: n.title });
  const link = new Y.XmlElement('paragraph');
  const el = new Y.XmlElement('pageLink');
  el.setAttribute('id', copy);
  link.insert(0, [el]);
  text(root).getXmlFragment(CONTENT).push([link]);
  return copy;
}

/** Fills a new, empty page from a template: its title, icon, text and the pages inside it. */
export function fillFromTemplate(tree: Y.Doc, text: TextOf, template: string, page: string) {
  const t = readTree(tree);
  const tpl = t.notes.get(template);
  const into = t.notes.get(page);
  if (!tpl || !into) return;
  copyNote(tree, text, template, { parent: into.parent, inside: true, name: tpl.title, into: page });
}
