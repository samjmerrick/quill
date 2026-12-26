import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { addColumn, addOption, addRelation, addTemplate, columnsOf, defaultTemplate, rowsOf, setDefaultTemplate, setValue, toggleLink } from '../src/lib/databases';
import { around, backlinks, readRefs, refsOf } from '../src/lib/backlinks';
import { friendlyDate, parseDate } from '../src/lib/mention';
import { appendLink, children, CONTENT, createNote, linkedIds, noteText, notesOf, readTree, setNote, TREE, watchLinks } from '../src/lib/notes';
import { addFavourite, copyTo, duplicate, favourites, fillFromTemplate, moveFavourite, newNotesParent, pageTemplates, setNewNotesParent, removeFavourite, saveAsTemplate, setIcon, templatesPage } from '../src/lib/pages';
import { toMarkdown } from '../src/lib/readable';
import { usedInText, usedInTree } from '../src/lib/files';
import { addCard, addItem, readBoard } from '../src/lib/whiteboard';
import { addView, viewsOf } from '../src/lib/views';

/** A tree and its notes' texts, as a device has them. */
function space() {
  const tree = new Y.Doc();
  const docs = new Map<string, Y.Doc>([[TREE, tree]]);
  const text = (id: string) => { let d = docs.get(id); if (!d) { d = new Y.Doc(); docs.set(id, d); } return d; };
  return { tree, docs, text };
}

/** A paragraph of text and inline nodes: strings, { page } links, { mention } and { date } mentions. */
function line(doc: Y.Doc, ...parts: Array<string | { page: string } | { mention: string } | { date: string }>) {
  const p = new Y.XmlElement('paragraph');
  const kids = parts.map((x) => {
    if (typeof x === 'string') return new Y.XmlText(x);
    const el = new Y.XmlElement('page' in x ? 'pageLink' : 'mention');
    if ('page' in x) el.setAttribute('id', x.page);
    else if ('mention' in x) { el.setAttribute('id', x.mention); el.setAttribute('date', ''); }
    else { el.setAttribute('id', ''); el.setAttribute('date', x.date); }
    return el;
  });
  p.insert(0, kids);
  doc.getXmlFragment(CONTENT).push([p]);
}
const ids = (doc: Y.Doc) => [...doc.getXmlFragment(CONTENT).toString().matchAll(/id="([^"]+)"/g)].map((m) => m[1]);

describe('favourites', () => {
  it('keeps the order they were added in, and the order they were dragged to', () => {
    const { tree } = space();
    const [a, b, c] = ['A', 'B', 'C'].map((t) => createNote(tree, '', t));
    for (const id of [a, b, c]) addFavourite(tree, id);
    expect(favourites(readTree(tree)).map((n) => n.title)).toEqual(['A', 'B', 'C']);
    moveFavourite(tree, c, a);
    expect(favourites(readTree(tree)).map((n) => n.title)).toEqual(['C', 'A', 'B']);
    moveFavourite(tree, c, '');
    expect(favourites(readTree(tree)).map((n) => n.title)).toEqual(['A', 'B', 'C']);
    moveFavourite(tree, a, c);
    expect(favourites(readTree(tree)).map((n) => n.title)).toEqual(['B', 'A', 'C']);
    // Dragging between the same two again and again runs out of numbers between them, and renumbers.
    for (let i = 0; i < 80; i++) { moveFavourite(tree, i % 2 ? b : c, a); moveFavourite(tree, a, i % 2 ? c : b); }
    expect(favourites(readTree(tree))).toHaveLength(3);
    removeFavourite(tree, b);
    expect(favourites(readTree(tree)).map((n) => n.title).sort()).toEqual(['A', 'C']);
  });

  it('leaves out what is in the trash, and brings it back in its place when restored', () => {
    const { tree } = space();
    const a = createNote(tree, '', 'A');
    const b = createNote(tree, a, 'B');
    const c = createNote(tree, '', 'C');
    for (const id of [b, c]) addFavourite(tree, id);
    setNote(tree, a, { trashed: Date.now() });
    expect(favourites(readTree(tree)).map((n) => n.title)).toEqual(['C']);
    setNote(tree, a, { trashed: 0 });
    expect(favourites(readTree(tree)).map((n) => n.title)).toEqual(['B', 'C']);
  });
});

describe('page icons', () => {
  it('is kept with the note, and removed', () => {
    const { tree } = space();
    const a = createNote(tree, '', 'A');
    setIcon(tree, a, '🏔️');
    expect(readTree(tree).notes.get(a)?.icon).toBe('🏔️');
    setIcon(tree, a, '');
    expect(readTree(tree).notes.get(a)?.icon).toBeUndefined();
  });

  it('can be one of Quill\'s icons or a picture, each kept apart from the emoji, replacing whichever was there', () => {
    const { tree } = space();
    const a = createNote(tree, '', 'A');
    setIcon(tree, a, '🏔️');
    setIcon(tree, a, 'i:leaf:green');
    expect(readTree(tree).notes.get(a)?.icon).toBe('i:leaf:green');
    expect(notesOf(tree).get(a)?.get('icon')).toBeUndefined(); // an older build shows no icon, not the key's text
    setIcon(tree, a, 'f:abc123def456ghi');
    expect(readTree(tree).notes.get(a)?.icon).toBe('f:abc123def456ghi');
    expect(usedInTree(tree)).toContain('abc123def456ghi');
    setIcon(tree, a, '');
    expect([...notesOf(tree).get(a)!.keys()].filter((k) => k.startsWith('icon'))).toEqual([]);
  });
});

describe('where new notes go', () => {
  it('is the page chosen last, else the top level; a copy isn\'t chosen too', () => {
    const { tree, text } = space();
    const [a, b] = ['A', 'B'].map((n) => createNote(tree, '', n));
    expect(newNotesParent(readTree(tree))).toBe('');
    setNewNotesParent(tree, a, true);
    setNewNotesParent(tree, b, true);
    expect(newNotesParent(readTree(tree))).toBe(b);
    duplicate(tree, text, b, false);
    expect(newNotesParent(readTree(tree))).toBe(b);
    expect([...readTree(tree).notes.values()].filter((n) => n.inbox !== undefined).length).toBe(1);
    setNote(tree, b, { trashed: Date.now() });
    expect(newNotesParent(readTree(tree))).toBe('');
    setNote(tree, b, { trashed: 0 });
    setNewNotesParent(tree, b, false);
    expect(newNotesParent(readTree(tree))).toBe('');
  });
});

describe('mentions', () => {
  it('writes a page as [[Title]] and a date as the day, and are never page links', () => {
    const { tree, text } = space();
    const a = createNote(tree, '', 'Lisbon trip');
    const b = createNote(tree, '', 'Packing');
    line(text(a), 'Flights land ', { date: '2026-12-20' }, '. Hotel details are in ', { mention: b }, '.');
    expect(toMarkdown(text(a), tree)).toBe('Flights land 2026-12-20. Hotel details are in [[Packing]].');
    expect(linkedIds(text(a)).size).toBe(0);
  });

  it('trashes nothing when taken out of the text', async () => {
    const { tree, text } = space();
    const a = createNote(tree, '', 'A');
    const b = createNote(tree, a, 'B'); // a page inside A, mentioned as well as linked
    line(text(a), { page: b });
    line(text(a), 'see ', { mention: b });
    const stop = watchLinks(text(a), tree, a, undefined, 0);
    text(a).getXmlFragment(CONTENT).delete(1, 1); // the mention goes
    await new Promise((r) => setTimeout(r, 10));
    stop();
    expect(readTree(tree).notes.get(b)?.trashed).toBe(0);
  });

  it('reads typed dates', () => {
    const now = new Date(2026, 11, 18); // a Friday
    expect(parseDate('today', now)).toBe('2026-12-18');
    expect(parseDate('tom', now)).toBe('2026-12-19');
    expect(parseDate('20 dec', now)).toBe('2026-12-20');
    expect(parseDate('dec 20 2027', now)).toBe('2027-12-20');
    expect(parseDate('3 jan', now)).toBe('2027-01-03'); // the next one to come
    expect(parseDate('2026-02-30', now)).toBeNull();
    expect(parseDate('fri', now)).toBe('2026-12-25');
    expect(parseDate('monday', now)).toBe('2026-12-21');
    expect(parseDate('25/12', now)).toBe('2026-12-25');
    expect(parseDate('lisbon', now)).toBeNull();
    expect(friendlyDate('2026-12-18', now)).toBe('Today');
    expect(friendlyDate('2026-12-19', now)).toBe('Tomorrow');
    expect(friendlyDate('2026-12-25', now)).toBe('Fri 25 Dec');
    expect(friendlyDate('2027-01-04', now)).toBe('Mon 4 Jan 2027');
  });
});

describe('backlinks', () => {
  it('lists every page that links to or mentions a page, with the line around it', () => {
    const { tree, text } = space();
    const trip = createNote(tree, '', 'Lisbon trip');
    const dec = createNote(tree, '', 'December');
    const home = createNote(tree, '', 'Home');
    const gone = createNote(tree, '', 'Old');
    line(text(dec), 'Book flights for ', { mention: trip }, ' on Friday.');
    line(text(home), { page: trip });
    line(text(gone), { mention: trip });
    line(text(trip), 'Myself: ', { mention: trip });
    setNote(tree, gone, { trashed: Date.now() });
    setNote(tree, home, { updated: Date.now() + 1000 });
    const t = readTree(tree);
    const refs = (id: string) => refsOf(text(id));
    const found = backlinks(t, refs, trip);
    expect(found.map((b) => b.note.title)).toEqual(['Home', 'December']);
    expect(around(found[1].lines[0], trip)).toEqual(['Book flights for ', { page: trip }, ' on Friday.']);
    expect(around(found[0].lines[0], trip)).toEqual([]); // a link on a line of its own
    // Kept until the text changes.
    line(text(home), 'and ', { mention: dec });
    expect(backlinks(readTree(tree), refs, dec).map((b) => b.note.title)).toEqual(['Home']);
  });

  it('cuts a long line down to the words around the link', () => {
    const { tree, text } = space();
    const a = createNote(tree, '', 'A');
    line(text(a), 'x '.repeat(100), { mention: 'z' }, ' y'.repeat(100));
    const [r] = readRefs(text(a));
    const cut = around(r.line, 'z', 20);
    expect(typeof cut[0] === 'string' && cut[0].startsWith('…')).toBe(true);
    expect(typeof cut[2] === 'string' && cut[2].endsWith('…')).toBe(true);
  });
});

describe('duplicate', () => {
  it('copies a page with the pages inside it, pointing links inside at the copies', () => {
    const { tree, text } = space();
    const home = createNote(tree, '', 'Home');
    const trip = createNote(tree, home, 'Trip');
    const pack = createNote(tree, trip, 'Packing');
    const out = createNote(tree, '', 'Elsewhere');
    setIcon(tree, trip, '🏔️');
    addFavourite(tree, trip);
    appendLink(text(home), 'page', trip);
    line(text(trip), 'See ', { page: pack }, ' and ', { mention: out }, ' and ', { mention: pack });
    line(text(pack), 'Back to ', { mention: trip });
    const copy = duplicate(tree, text, trip, true);
    const t = readTree(tree);
    const c = t.notes.get(copy)!;
    expect(c).toMatchObject({ title: 'Trip (copy)', parent: home, icon: '🏔️' });
    expect(c.fav).toBeUndefined();
    const [packCopy] = children(t, copy);
    expect(packCopy.title).toBe('Packing');
    expect(ids(text(copy))).toEqual([packCopy.id, out, packCopy.id]);
    expect(ids(text(packCopy.id))).toEqual([copy]);
    expect(noteText(text(copy))).toBe(noteText(text(trip)));
    // Linked from Home just after the original.
    expect(ids(text(home))).toEqual([trip, copy]);
    // The original is as it was.
    expect(ids(text(trip))).toEqual([pack, out, pack]);
    expect(children(t, trip).map((n) => n.id)).toEqual([pack]);
  });

  it('without the pages inside, mentions them instead of linking', () => {
    const { tree, text } = space();
    const trip = createNote(tree, '', 'Trip');
    const pack = createNote(tree, trip, 'Packing');
    line(text(trip), { page: pack });
    const copy = duplicate(tree, text, trip, false);
    expect(children(readTree(tree), copy)).toEqual([]);
    expect(text(copy).getXmlFragment(CONTENT).toString()).toContain(`<mention`);
    expect(linkedIds(text(copy)).size).toBe(0);
  });

  it('copies a database: its columns, views, rows, entry templates and links between its rows', () => {
    const { tree, text } = space();
    const page = createNote(tree, '', 'Page');
    const db = createNote(tree, page, 'Books', 'database');
    appendLink(text(page), 'inline', db);
    const status = addColumn(tree, db, 'choice', 'Status');
    const done = addOption(tree, db, status, 'Done');
    const rel = addRelation(tree, db, db, 'Next', 'Previous');
    addView(tree, db, 'Board');
    const r1 = createNote(tree, db, 'Dune');
    const r2 = createNote(tree, db, 'Emma');
    const cols = columnsOf(tree, db);
    setValue(tree, r1, cols.find((c) => c.id === status)!, done);
    toggleLink(tree, r1, cols.find((c) => c.id === rel)!, r2, true);
    const tpl = addTemplate(tree, db, 'Book');
    setDefaultTemplate(tree, db, tpl);
    line(text(r1), 'A desert planet.');

    const copy = duplicate(tree, text, db, false);
    const t = readTree(tree);
    expect(t.notes.get(copy)).toMatchObject({ title: 'Books (copy)', kind: 'database', parent: page });
    expect(columnsOf(tree, copy).map((c) => c.name)).toEqual(columnsOf(tree, db).map((c) => c.name));
    expect(viewsOf(tree, copy).map((v) => v.name)).toEqual(viewsOf(tree, db).map((v) => v.name));
    const ccols = columnsOf(tree, copy);
    const rows = rowsOf(t, tree, copy, ccols);
    // In the original's order (two rows made in the same millisecond are ordered by id).
    expect(rows.map((r) => r.note.title)).toEqual(rowsOf(t, tree, db, cols).map((r) => r.note.title));
    const dune = rows.find((r) => r.note.title === 'Dune')!;
    const emma = rows.find((r) => r.note.title === 'Emma')!;
    expect(dune.note.id).not.toBe(r1);
    expect(dune.values.get(status)).toBe(done);
    expect(dune.values.get(rel)).toEqual([emma.note.id]); // the copy of Emma, not Emma
    expect(noteText(text(dune.note.id))).toBe('A desert planet.');
    const ctpl = defaultTemplate(t, tree, copy);
    expect(ctpl).not.toBe(tpl);
    expect(t.notes.get(ctpl)).toMatchObject({ parent: copy, template: true });
    // Shown as a table just after the original's.
    expect(text(page).getXmlFragment(CONTENT).toArray().map((b) => (b as Y.XmlElement).getAttribute('id'))).toEqual([db, copy]);
    // The original's rows are untouched.
    expect(rowsOf(t, tree, db, cols).map((r) => r.note.id).sort()).toEqual([r1, r2].sort());
  });

  it('copies the databases in a page even without the pages inside', () => {
    const { tree, text } = space();
    const page = createNote(tree, '', 'Page');
    const db = createNote(tree, page, 'Tasks', 'database');
    createNote(tree, db, 'Row');
    appendLink(text(page), 'inline', db);
    const copy = duplicate(tree, text, page, false);
    const [dbCopy] = children(readTree(tree), copy);
    expect(dbCopy).toMatchObject({ title: 'Tasks', kind: 'database' });
    expect(children(readTree(tree), dbCopy.id).map((n) => n.title)).toEqual(['Row']);
    expect(ids(text(copy))).toEqual([dbCopy.id]);
  });
});

describe('templates', () => {
  it('saves a copy into a Templates page, made once, and fills a new page from it', () => {
    const { tree, text } = space();
    const trip = createNote(tree, '', 'Trip');
    setIcon(tree, trip, '🧳');
    const pack = createNote(tree, trip, 'Packing');
    line(text(trip), 'Plan ', { page: pack });
    expect(pageTemplates(readTree(tree))).toEqual([]);
    const tpl = saveAsTemplate(tree, text, trip);
    const week = saveAsTemplate(tree, text, createNote(tree, '', 'Weekly review'));
    let t = readTree(tree);
    const root = templatesPage(t)!;
    expect(root).toMatchObject({ title: 'Templates', parent: '' });
    expect([...t.notes.values()].filter((n) => n.kind === 'templates')).toHaveLength(1);
    expect(pageTemplates(t).map((n) => n.id)).toEqual([tpl, week]);
    expect(t.notes.get(tpl)).toMatchObject({ title: 'Trip', icon: '🧳', parent: root.id });
    expect(ids(text(root.id))).toEqual([tpl, week]);

    const page = createNote(tree, '', '');
    fillFromTemplate(tree, text, tpl, page);
    t = readTree(tree);
    expect(t.notes.get(page)).toMatchObject({ title: 'Trip', icon: '🧳', parent: '' });
    const [inside] = children(t, page);
    expect(inside.title).toBe('Packing');
    expect(inside.id).not.toBe(pack);
    expect(ids(text(page))).toEqual([inside.id]);
    expect(children(t, tpl)).toHaveLength(1); // the template keeps its own
  });

  it('lists the templates in each Templates page two devices made before they met', () => {
    const one = space();
    const a = saveAsTemplate(one.tree, one.text, createNote(one.tree, '', 'A'));
    const two = space();
    Y.applyUpdate(two.tree, Y.encodeStateAsUpdate(one.tree));
    const fresh = space();
    const b = saveAsTemplate(fresh.tree, fresh.text, createNote(fresh.tree, '', 'B'));
    Y.applyUpdate(one.tree, Y.encodeStateAsUpdate(fresh.tree));
    expect(pageTemplates(readTree(one.tree)).map((n) => n.id).sort()).toEqual([a, b].sort());
  });
});

describe('moving a page to another set of notes (a workspace)', () => {
  it('takes the pages inside it, its rows and files, and leaves no link to what stays behind', () => {
    const a = space();
    const b = space();
    const [oldFile, newFile] = ['a'.repeat(15), 'b'.repeat(15)];
    const trip = createNote(a.tree, '', 'Trip');
    const packing = createNote(a.tree, trip, 'Packing');
    const elsewhere = createNote(a.tree, '', 'Diary');
    const binned = createNote(a.tree, trip, 'Old plan');
    setNote(a.tree, binned, { trashed: 1 });
    line(a.text(trip), 'See ', { page: packing }, ' and ', { mention: elsewhere }, ' on ', { date: '2027-01-04' });
    const img = new Y.XmlElement('image');
    img.setAttribute('file', oldFile);
    a.text(trip).getXmlFragment(CONTENT).push([img]);
    line(a.text(packing), 'Socks');
    notesOf(a.tree).get(trip)!.set('cover', oldFile);
    addFavourite(a.tree, trip);

    // A database with a relation inside what's moved, and one to a database that stays.
    const people = createNote(a.tree, trip, 'People', 'database');
    const bags = createNote(a.tree, trip, 'Bags', 'database');
    const banks = createNote(a.tree, '', 'Banks', 'database');
    const has = addRelation(a.tree, people, bags, 'Has', 'Whose');
    addRelation(a.tree, people, banks, 'Bank', 'Customers');
    const [ann, bag] = [createNote(a.tree, people, 'Ann'), createNote(a.tree, bags, 'Rucksack')];
    toggleLink(a.tree, ann, columnsOf(a.tree, people).find((c) => c.id === has)!, bag, true);

    const board = createNote(a.tree, trip, 'Board', 'whiteboard');
    const card = addCard(a.text(board), elsewhere, 0, 0);
    const kept = addCard(a.text(board), packing, 300, 0);
    addItem(a.text(board), 'line', { from: { item: card, x: 0, y: 0 }, to: { item: kept, x: 0, y: 0 } });

    const into = createNote(b.tree, '', 'Holidays');
    const copy = copyTo(a, b, trip, into, new Map([[oldFile, newFile]]));
    const t = readTree(b.tree);
    const named = (name: string) => [...t.notes.values()].find((n) => n.title === name)!;
    expect([...t.notes.values()].map((n) => n.title).sort()).toEqual(['Ann', 'Bags', 'Board', 'Holidays', 'Packing', 'People', 'Rucksack', 'Trip']);
    expect(named('Trip')).toMatchObject({ id: copy, parent: into, trashed: 0 });
    expect(named('Trip').fav).toBeUndefined();
    expect(linkedIds(b.text(into))).toEqual(new Set([copy]));
    expect(named('Packing').parent).toBe(copy);
    expect(toMarkdown(b.text(copy), b.tree)).toContain('See [[Packing]] and Diary on ');
    expect(noteText(b.text(named('Packing').id))).toBe('Socks');
    // Nothing points back at the original's files or notes.
    expect([...usedInTree(b.tree, undefined, usedInText(b.text(copy)))]).toEqual([newFile]);
    for (const id of readTree(a.tree).notes.keys()) for (const d of b.docs.values()) expect(JSON.stringify([d.getMap('notes').toJSON(), d.getMap('board').toJSON(), d.getXmlFragment(CONTENT).toString()])).not.toContain(id);

    const cols = columnsOf(b.tree, named('People').id);
    expect(cols.map((c) => c.name)).toEqual(['Has']);
    expect(rowsOf(t, b.tree, named('People').id, cols)[0].values.get(cols[0].id)).toEqual([named('Rucksack').id]);
    const items = readBoard(b.text(named('Board').id));
    expect(items.map((i) => [i.type, i.page || i.text]).sort()).toEqual([['card', named('Packing').id], ['line', ''], ['text', 'Diary']]);
    const l = items.find((i) => i.type === 'line')!;
    expect(items.some((i) => i.id === l.from.item) && items.some((i) => i.id === l.to.item)).toBe(true);
    // The original is as it was.
    expect(readTree(a.tree).notes.get(trip)).toMatchObject({ title: 'Trip', trashed: 0 });
  });
});
