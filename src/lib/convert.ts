// Turning one kind of thing into another: a page into a database (the pages inside it become its rows) and back, a
// page or database into a whiteboard (what's inside it become cards on it) and back, a
// block of a note's text into a page, and a list in a note's text into a database (each item a row) and back. Nothing written is dropped: a page's own text is
// kept while it's a database and shows again when it's a page; a row's column values are kept while it's a page; a list
// item's text beyond its first line goes into its row's text.
import type { JSONContent } from '@tiptap/core';
import type { Schema } from '@tiptap/pm/model';
import { prosemirrorJSONToYXmlFragment } from '@tiptap/y-tiptap';
import * as Y from 'yjs';
import { addColumn, columnsOf, isRow, rowsOf } from './databases';
import { CONTENT, createNote, noteText, notesOf, readTree, setNote, type Tree } from './notes';
import { TEMPLATES } from './pages';
import { WHITEBOARD } from './whiteboard';

type TextOf = (id: string) => Y.Doc;

// ---------- a page and a database ----------

/** Why a page can't become a database, or '' if it can. */
export function cantBeDatabase(t: Tree, id: string): string {
  const n = t.notes.get(id);
  if (!n || n.kind === 'database') return 'It’s already a database.';
  if (n.kind === TEMPLATES || n.template) return 'A template can’t be a database.';
  if (isRow(t, n)) return 'A row of a database can’t be a database.';
  if ((t.kids.get(id) ?? []).some((k) => k.kind === 'database' && !k.trashed)) return 'Move the databases inside it out first: a database can’t hold databases.';
  if ((t.kids.get(id) ?? []).some((k) => k.kind === WHITEBOARD && !k.trashed)) return 'Move the whiteboards inside it out first: a database can’t hold whiteboards.';
  return '';
}

/** Whether a note has text of its own, beyond links to the pages in it. */
export const hasOwnText = (doc: Y.Doc) => noteText(doc).trim().length > 0;

/** A page becomes a database: the pages inside it are its rows. Its text is kept, and shows again if it's turned back. */
export function toDatabase(tree: Y.Doc, id: string): boolean {
  if (cantBeDatabase(readTree(tree), id)) return false; // a whiteboard can be one too: what's on it is kept
  setNote(tree, id, { kind: 'database' });
  return true;
}

// ---------- a whiteboard ----------

/** Why a page or database can't become a whiteboard, or '' if it can. */
export function cantBeWhiteboard(t: Tree, id: string): string {
  const n = t.notes.get(id);
  if (!n || n.kind === WHITEBOARD) return 'It’s already a whiteboard.';
  if (n.kind === TEMPLATES || n.template) return 'A template can’t be a whiteboard.';
  if (isRow(t, n)) return 'A row of a database can’t be a whiteboard.';
  return '';
}

/** A page or database becomes a whiteboard: the pages inside it (a database's rows) get cards on it when it's opened.
 *  A page's text is kept, and shows again if it's turned back; so are a row's values. A database's entry templates go to
 *  the trash and a table of it in another note's text becomes a link to it, as when it's turned into a page. Returns the
 *  templates moved to the trash. */
export function toWhiteboard(tree: Y.Doc, text: TextOf, id: string): string[] | null {
  if (cantBeWhiteboard(readTree(tree), id)) return null;
  const gone = toPage(tree, text, id);
  setNote(tree, id, { kind: WHITEBOARD });
  return gone;
}

/** A database or whiteboard becomes a page: its rows are the pages inside it (their values are kept, for if it's turned back), its
 *  entry templates go to the trash, and a table of it in another note's text becomes a link to it. Returns the
 *  templates moved to the trash. */
export function toPage(tree: Y.Doc, text: TextOf, id: string): string[] {
  const t = readTree(tree);
  const n = t.notes.get(id);
  if (n?.kind === WHITEBOARD) { notesOf(tree).get(id)?.delete('kind'); return []; } // what's on it is kept, for if it's turned back
  if (n?.kind !== 'database') return [];
  const templates = (t.kids.get(id) ?? []).filter((k) => k.template && !k.trashed).map((k) => k.id);
  tree.transact(() => {
    notesOf(tree).get(id)?.delete('kind');
    for (const k of templates) setNote(tree, k, { trashed: Date.now() });
  });
  if (n.parent) embedsToLinks(text(n.parent), id);
  return templates;
}

/** Each table of `id` in a note's text becomes a line with a link to it. */
export function embedsToLinks(doc: Y.Doc, id: string) {
  const walk = (el: Y.XmlFragment | Y.XmlElement) => {
    el.toArray().forEach((c, i) => {
      if (!(c instanceof Y.XmlElement)) return;
      if (c.nodeName === 'databaseEmbed' && c.getAttribute('id') === id) {
        const p = new Y.XmlElement('paragraph');
        const link = new Y.XmlElement('pageLink');
        link.setAttribute('id', id);
        p.insert(0, [link]);
        el.delete(i, 1);
        el.insert(i, [p]);
      } else walk(c);
    });
  };
  doc.transact(() => walk(doc.getXmlFragment(CONTENT)));
}

// ---------- a block and a page ----------

/** A page inside `parent` named `name`, holding `rest` (blocks, as the editor's JSON) as its text. The caller puts a
 *  link to it where the block was. Returns the page. */
export function blockToPage(tree: Y.Doc, text: TextOf, schema: Schema, parent: string, name: string, rest: JSONContent[]): string {
  const id = createNote(tree, parent, name.replace(/\s*\n\s*/g, ' ').trim());
  if (rest.length) prosemirrorJSONToYXmlFragment(schema, { type: 'doc', content: rest }, text(id).getXmlFragment(CONTENT));
  return id;
}

// ---------- a list and a database ----------

/** A list item as a row: its name (the item's first line), whether it's ticked, and the rest of the item. */
export interface ListRow { title: string; checked?: boolean; rest: JSONContent[] }

/** A database in `parent` with a row for each item, in order. A to-do list's ticks go in a Done column. Returns the
 *  database. `schema` is the editor's, for writing what's left of each item into its row's text. */
export function listToDatabase(tree: Y.Doc, text: TextOf, schema: Schema, parent: string, items: ListRow[], todo: boolean): string {
  const now = Date.now();
  let db = '';
  const rows: string[] = [];
  tree.transact(() => {
    db = createNote(tree, parent, '', 'database');
    const done = todo ? addColumn(tree, db, 'checkbox', 'Done') : '';
    items.forEach((it, i) => {
      const id = createNote(tree, db, it.title.replace(/\s*\n\s*/g, ' ').trim());
      const m = notesOf(tree).get(id)!;
      m.set('created', now + i); // rows are in the order they were made
      m.set('updated', now + i);
      if (done && it.checked) m.set(`v:${done}`, true);
      rows.push(id);
    });
  });
  items.forEach((it, i) => {
    if (it.rest.length) prosemirrorJSONToYXmlFragment(schema, { type: 'doc', content: it.rest }, text(rows[i]).getXmlFragment(CONTENT));
  });
  return db;
}

/** A database's rows as a list: each row's name, ticked by its first checkbox column on a to-do list. `more` says
 *  whether the rows hold anything the list leaves out (text, or other values), which stays with the database. */
export function databaseToList(tree: Y.Doc, text: (id: string) => string, db: string, todo: boolean): { list: JSONContent; more: boolean } {
  const t = readTree(tree);
  const cols = columnsOf(tree, db);
  const tick = todo ? cols.find((c) => c.type === 'checkbox') : undefined;
  const rows = rowsOf(t, tree, db, cols);
  const more = rows.some((r) => text(r.note.id).trim() || [...r.values.keys()].some((c) => c !== tick?.id && !['created', 'edited', 'formula', 'rollup'].includes(cols.find((x) => x.id === c)?.type ?? '')));
  const para = (s: string): JSONContent => ({ type: 'paragraph', ...(s.trim() ? { content: [{ type: 'text', text: s.trim() }] } : {}) });
  const list: JSONContent = todo
    ? { type: 'taskList', content: rows.map((r) => ({ type: 'taskItem', attrs: { checked: tick ? r.values.get(tick.id) === true : false }, content: [para(r.note.title)] })) }
    : { type: 'bulletList', content: rows.map((r) => ({ type: 'listItem', content: [para(r.note.title)] })) };
  if (!rows.length) list.content = [todo ? { type: 'taskItem', attrs: { checked: false }, content: [para('')] } : { type: 'listItem', content: [para('')] }];
  return { list, more };
}
