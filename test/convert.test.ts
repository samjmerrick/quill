import { getSchema } from '@tiptap/core';
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { blockToPage, cantBeDatabase, cantBeWhiteboard, databaseToList, hasOwnText, listToDatabase, toDatabase, toPage, toWhiteboard } from '../src/lib/convert';
import { addColumn, addTemplate, columnsOf, isRow, rowsOf, setValue } from '../src/lib/databases';
import { appendLink, CONTENT, createNote, noteText, readTree, setNote, TREE } from '../src/lib/notes';
import { forgetPlace, placeBeside, sideChildren } from '../src/lib/order';
import { jsonToMarkdown, noteMarkdown } from '../src/lib/readable';
import { richExtensions } from '../src/lib/rich';
import { cardsOf, placeMissing, readBoard, WHITEBOARD } from '../src/lib/whiteboard';

const schema = getSchema(richExtensions());

function space() {
  const tree = new Y.Doc();
  const docs = new Map<string, Y.Doc>([[TREE, tree]]);
  const text = (id: string) => { let d = docs.get(id); if (!d) { d = new Y.Doc(); docs.set(id, d); } return d; };
  return { tree, docs, text };
}
const write = (doc: Y.Doc, ...content: unknown[]) => prosemirrorJSONToYXmlFragment(schema, { type: 'doc', content }, doc.getXmlFragment(CONTENT));
const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const names = (tree: Y.Doc, parent: string) => sideChildren(readTree(tree), parent).map((n) => n.title);

describe('the sidebar order', () => {
  it('lists pages by title until one is dragged, then keeps the dragged order, new pages after', () => {
    const { tree } = space();
    const [, b, c] = ['Apples', 'Bread', 'Cheese'].map((t) => createNote(tree, '', t));
    expect(names(tree, '')).toEqual(['Apples', 'Bread', 'Cheese']);
    placeBeside(tree, c, b, false);
    expect(names(tree, '')).toEqual(['Apples', 'Cheese', 'Bread']);
    createNote(tree, '', 'Aardvark');
    expect(names(tree, '')).toEqual(['Apples', 'Cheese', 'Bread', 'Aardvark']);
    placeBeside(tree, c, b, true);
    expect(names(tree, '')).toEqual(['Apples', 'Bread', 'Cheese', 'Aardvark']);
  });

  it('never puts a page beside one of its own pages, and forgets its place when it moves', () => {
    const { tree } = space();
    const a = createNote(tree, '', 'A');
    const inside = createNote(tree, a, 'Inside');
    expect(placeBeside(tree, a, inside, true)).toBe(false);
    const b = createNote(tree, '', 'B');
    placeBeside(tree, b, a, false);
    expect(names(tree, '')).toEqual(['B', 'A']);
    setNote(tree, b, { parent: a });
    forgetPlace(tree, b);
    expect(readTree(tree).notes.get(b)!.pos).toBeUndefined();
  });

  it('keeps both devices’ drags of different pages', () => {
    const one = space(), two = space();
    const [a, b, c, d] = ['A', 'B', 'C', 'D'].map((t) => createNote(one.tree, '', t));
    Y.applyUpdate(two.tree, Y.encodeStateAsUpdate(one.tree));
    placeBeside(one.tree, b, a, false); // B A C D
    placeBeside(two.tree, d, c, false); // A B D C
    Y.applyUpdate(one.tree, Y.encodeStateAsUpdate(two.tree));
    Y.applyUpdate(two.tree, Y.encodeStateAsUpdate(one.tree));
    expect(names(one.tree, '')).toEqual(names(two.tree, ''));
    expect(names(one.tree, '')).toHaveLength(4);
  });
});

describe('a page and a database', () => {
  it('turns a page into a database whose rows are its pages, keeping its text, and back', () => {
    const { tree, text } = space();
    const page = createNote(tree, '', 'Reading');
    const kid = createNote(tree, page, 'Dune');
    appendLink(text(page), 'page', kid);
    write(text(page), p('Books to read'));
    expect(hasOwnText(text(page))).toBe(true);
    expect(toDatabase(tree, page)).toBe(true);
    const t = readTree(tree);
    expect(t.notes.get(page)!.kind).toBe('database');
    expect(isRow(t, t.notes.get(kid))).toBe(true);
    const done = addColumn(tree, page, 'checkbox', 'Read');
    setValue(tree, kid, columnsOf(tree, page).find((c) => c.id === done)!, true);
    addTemplate(tree, page, 'Book');

    const gone = toPage(tree, text, page);
    expect(gone).toHaveLength(1);
    expect(readTree(tree).notes.get(page)!.kind).toBe('');
    expect(noteText(text(page))).toContain('Books to read');
    // Turned back, the row keeps its value.
    toDatabase(tree, page);
    const cols = columnsOf(tree, page);
    expect(rowsOf(readTree(tree), tree, page, cols)[0].values.get(done)).toBe(true);
  });

  it('turns a table of a database in the text into a link when it becomes a page', () => {
    const { tree, text } = space();
    const parent = createNote(tree, '', 'Home');
    const db = createNote(tree, parent, 'Tasks', 'database');
    appendLink(text(parent), 'inline', db);
    toPage(tree, text, db);
    const xml = text(parent).getXmlFragment(CONTENT).toString();
    expect(xml).not.toContain('databaseEmbed');
    expect(xml.toLowerCase()).toContain(`<paragraph><pagelink id="${db}">`);
  });

  it('won’t make a row, a template or a page holding a database into a database', () => {
    const { tree } = space();
    const db = createNote(tree, '', 'DB', 'database');
    const row = createNote(tree, db, 'Row');
    const holder = createNote(tree, '', 'Holder');
    createNote(tree, holder, 'Inner', 'database');
    const plain = createNote(tree, '', 'Plain');
    const t = readTree(tree);
    expect(cantBeDatabase(t, row)).toMatch(/row/);
    expect(cantBeDatabase(t, holder)).toMatch(/databases/);
    expect(cantBeDatabase(t, plain)).toBe('');
  });
});

describe('a list and a database', () => {
  it('makes a row for each to-do, ticks in a Done column, the rest of an item in its row’s text', () => {
    const { tree, text } = space();
    const page = createNote(tree, '', 'Plans');
    const db = listToDatabase(tree, text, schema, page, [
      { title: 'Book flights', checked: true, rest: [] },
      { title: 'Renew insurance', checked: false, rest: [{ type: 'bulletList', content: [{ type: 'listItem', content: [p('Compare prices')] }] }] },
      { title: 'Pack', checked: false, rest: [] },
    ], true);
    const t = readTree(tree);
    const cols = columnsOf(tree, db);
    expect(cols.map((c) => [c.name, c.type])).toEqual([['Done', 'checkbox']]);
    const rows = rowsOf(t, tree, db, cols);
    expect(rows.map((r) => r.note.title)).toEqual(['Book flights', 'Renew insurance', 'Pack']);
    expect(rows.map((r) => r.values.get(cols[0].id) === true)).toEqual([true, false, false]);
    expect(noteText(text(rows[1].note.id))).toBe('Compare prices');

    const { list, more } = databaseToList(tree, (id) => noteText(text(id)), db, true);
    expect(more).toBe(true); // a row has text
    expect(jsonToMarkdown({ type: 'doc', content: [list] })).toBe('- [x] Book flights\n- [ ] Renew insurance\n- [ ] Pack');
    expect(jsonToMarkdown({ type: 'doc', content: [databaseToList(tree, () => '', db, false).list] })).toBe('- Book flights\n- Renew insurance\n- Pack');
    expect(databaseToList(tree, () => '', db, true).more).toBe(false);
  });
});

describe('a block and a page', () => {
  it('makes a page named after the block, holding the rest of it', () => {
    const { tree, text } = space();
    const note = createNote(tree, '', 'Trip');
    const id = blockToPage(tree, text, schema, note, 'Renew\n insurance', [{ type: 'bulletList', content: [{ type: 'listItem', content: [p('Compare prices')] }] }]);
    const n = readTree(tree).notes.get(id)!;
    expect([n.title, n.parent]).toEqual(['Renew insurance', note]);
    expect(noteText(text(id))).toBe('Compare prices');
  });
});

describe('copying out of a note', () => {
  it('copies a to-do list as Markdown, one line per item', () => {
    const doc = new Y.Doc();
    write(doc, { type: 'taskList', content: ['Move pages into databases', 'Resize the sidebar'].map((x) => ({ type: 'taskItem', attrs: { checked: false }, content: [p(x)] })) });
    const json = yXmlFragmentToProsemirrorJSON(doc.getXmlFragment(CONTENT));
    expect(jsonToMarkdown(json)).toBe('- [ ] Move pages into databases\n- [ ] Resize the sidebar');
  });
});

describe('a whiteboard', () => {
  it('is made from a page, keeping its text and pages (as cards), and turns back', () => {
    const { tree, text } = space();
    const page = createNote(tree, '', 'Plan');
    const inside = createNote(tree, page, 'Kitchen');
    write(text(page), p('Our plan'));
    expect(toWhiteboard(tree, text, page)).toEqual([]);
    expect(readTree(tree).notes.get(page)!.kind).toBe(WHITEBOARD);
    expect(placeMissing(readTree(tree), text(page), page)).toBe(1);
    expect(cardsOf(text(page))).toEqual(new Set([inside]));
    const md = noteMarkdown(page, text(page), tree);
    expect(md).toContain('[Kitchen]');
    expect(md).toContain('Our plan'); // kept, and written after what's on the board
    toPage(tree, text, page);
    expect(readTree(tree).notes.get(page)!.kind).toBe('');
    expect(noteText(text(page))).toContain('Our plan');
    expect(readBoard(text(page))).toHaveLength(1); // kept for if it's turned back
  });

  it('is made from a database: its rows are pages inside it, keeping their values; its templates go to the trash', () => {
    const { tree, text } = space();
    const parent = createNote(tree, '', 'Home');
    const db = createNote(tree, parent, 'Tasks', 'database');
    const col = addColumn(tree, db, 'text', 'Room');
    const row = createNote(tree, db, 'Paint');
    setValue(tree, row, columnsOf(tree, db).find((c) => c.id === col)!, 'Hall');
    const tpl = addTemplate(tree, db, 'Chore');
    write(text(parent), { type: 'databaseEmbed', attrs: { id: db } });
    expect(toWhiteboard(tree, text, db)).toEqual([tpl]);
    const t = readTree(tree);
    expect(t.notes.get(db)!.kind).toBe(WHITEBOARD);
    expect(isRow(t, t.notes.get(row)!)).toBe(false);
    expect(t.notes.get(tpl)!.trashed).toBeGreaterThan(0);
    expect(JSON.stringify(yXmlFragmentToProsemirrorJSON(text(parent).getXmlFragment(CONTENT)))).toContain('pageLink');
    toDatabase(tree, db);
    expect(rowsOf(readTree(tree), tree, db, columnsOf(tree, db))[0].values.get(col)).toBe('Hall');
  });

  it('isn’t made from a row or a template, and a database can’t hold one (but can be one)', () => {
    const { tree } = space();
    const db = createNote(tree, '', 'Tasks', 'database');
    const row = createNote(tree, db, 'Paint');
    expect(cantBeWhiteboard(readTree(tree), row)).toMatch(/row/);
    const tpl = addTemplate(tree, db, 'Chore');
    expect(cantBeWhiteboard(readTree(tree), tpl)).toMatch(/template/);
    const page = createNote(tree, '', 'Plan');
    createNote(tree, page, 'Board', WHITEBOARD);
    expect(cantBeDatabase(readTree(tree), page)).toMatch(/whiteboard/);
    const loose = createNote(tree, '', 'Loose', WHITEBOARD);
    expect(toDatabase(tree, loose)).toBe(true); // a whiteboard can be one, keeping what's on it
  });
});
