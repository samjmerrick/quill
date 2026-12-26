import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  addColumn, addOption, changeType, columnsOf, describeRow, duplicateColumn, hideProperty, moveColumn, moveProperty, propertiesOf, moveOption, setColumnIcon, placeRow, removeColumn, removeOption, renameColumn, rowsOf, setValue, toggleOption, valueOf,
} from '../src/lib/databases';
import { children, createNote, inTrash, purgeNote, readTree, setNote, trash } from '../src/lib/notes';

const sync = (a: Y.Doc, b: Y.Doc) => {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
};
const clone = (d: Y.Doc) => { const c = new Y.Doc(); Y.applyUpdate(c, Y.encodeStateAsUpdate(d)); return c; };

describe('databases', () => {
  it('holds rows as pages, with a value of every column type', () => {
    const tree = new Y.Doc();
    const note = createNote(tree, '', 'Notes');
    const db = createNote(tree, note, 'Books', 'database');
    const row = createNote(tree, db, 'Dune');
    const [text, num, date, choice, multi, check] = (['text', 'number', 'date', 'choice', 'multi', 'checkbox'] as const).map((t) => addColumn(tree, db, t));
    const sf = addOption(tree, db, choice, 'Reading');
    const a = addOption(tree, db, multi, 'Classic');
    const b = addOption(tree, db, multi, 'Sci-fi');
    let cols = columnsOf(tree, db);
    expect(cols.map((c) => c.type)).toEqual(['text', 'number', 'date', 'choice', 'multi', 'checkbox']);
    const by = (id: string) => cols.find((c) => c.id === id)!;
    setValue(tree, row, by(text), 'hi');
    setValue(tree, row, by(num), 42);
    setValue(tree, row, by(date), '2026-12-03');
    setValue(tree, row, by(choice), sf);
    toggleOption(tree, row, multi, a, true);
    toggleOption(tree, row, multi, b, true);
    toggleOption(tree, row, multi, a, false);
    setValue(tree, row, by(check), true);
    const t = readTree(tree);
    const [r] = rowsOf(t, tree, db, cols);
    expect(r.note.title).toBe('Dune');
    expect([...r.values.values()]).toEqual(['hi', 42, '2026-12-03', sf, [b], true]);
    expect(describeRow(tree, r.note)).toBe('Text: hi; Number: 42; Date: 2026-12-03; Choice: Reading; Multiple choice: Sci-fi; Checkbox: Yes');
    // A database is listed among its parent's pages.
    expect(children(t, note).map((n) => n.id)).toEqual([db]);

    renameColumn(tree, db, by(num), 'Pages');
    removeOption(tree, db, choice, sf);
    removeColumn(tree, db, by(check));
    cols = columnsOf(tree, db);
    expect(cols.map((c) => c.name)).toEqual(['Text', 'Pages', 'Date', 'Choice', 'Multiple choice']);
    expect(cols.find((c) => c.id === num)?.type).toBe('number');
    expect(valueOf(tree.getMap<Y.Map<unknown>>('notes').get(row), by(choice))).toBeUndefined();
    setValue(tree, row, by(text), '');
    expect(rowsOf(readTree(tree), tree, db, cols)[0].values.has(text)).toBe(false);
  });

  it('keeps edits to different cells, options and columns made on two devices at once', () => {
    const one = new Y.Doc();
    const db = createNote(one, '', 'DB', 'database');
    const row = createNote(one, db, 'Row');
    const tags = addColumn(one, db, 'multi', 'Tags');
    const x = addOption(one, db, tags, 'x');
    const y = addOption(one, db, tags, 'y');
    const note = addColumn(one, db, 'text', 'Note');
    const two = clone(one);
    const cols = columnsOf(one, db);
    toggleOption(one, row, tags, x, true);
    setValue(one, row, cols[1], 'from one');
    addColumn(one, db, 'date', 'Due');
    toggleOption(two, row, tags, y, true);
    renameColumn(two, db, cols[1], 'Renamed');
    addOption(two, db, tags, 'z');
    sync(one, two);
    const merged = columnsOf(one, db);
    expect(merged.map((c) => c.name)).toEqual(['Tags', 'Renamed', 'Due']);
    expect(merged[0].options.map((o) => o.name)).toEqual(['x', 'y', 'z']);
    const [r] = rowsOf(readTree(one), one, db, merged);
    expect(r.values.get(tags)).toEqual([x, y]);
    expect(r.values.get(note)).toBe('from one');
  });

  it('trashes a database with its rows, restores a row, and deletes both for good', () => {
    const tree = new Y.Doc();
    const db = createNote(tree, '', 'DB', 'database');
    const r1 = createNote(tree, db, 'One');
    const r2 = createNote(tree, db, 'Two');
    setNote(tree, r1, { trashed: 5 });
    let t = readTree(tree);
    expect(rowsOf(t, tree, db, []).map((r) => r.note.id)).toEqual([r2]);
    expect(trash(t).map((n) => n.id)).toEqual([r1]);
    setNote(tree, r1, { trashed: 0 });
    setNote(tree, db, { trashed: 9 });
    t = readTree(tree);
    expect(inTrash(t, r2)).toBe(true);
    expect(trash(t).map((n) => n.id)).toEqual([db]);
    setNote(tree, db, { trashed: 0 });
    expect(rowsOf(readTree(tree), tree, db, []).length).toBe(2);
    expect(purgeNote(tree, db).sort()).toEqual([db, r1, r2].sort());
    expect(readTree(tree).notes.size).toBe(0);
  });
});

describe('links in text', () => {
  it('keeps a page link and an embedded database in a note, and writes them as [[Title]]', async () => {
    const { appendLink, CONTENT } = await import('../src/lib/notes');
    const { toMarkdown } = await import('../src/lib/readable');
    const tree = new Y.Doc();
    const note = createNote(tree, '', 'Home');
    const page = createNote(tree, note, 'Plans');
    const db = createNote(tree, note, 'Books', 'database');
    const text = new Y.Doc();
    appendLink(text, 'page', page);
    appendLink(text, 'inline', db);
    expect(text.getXmlFragment(CONTENT).length).toBe(2);
    expect(toMarkdown(text, tree)).toBe('[[Plans]]\n\n![[Books]]');
  });

  it('links every page inside a note from its text, once, but not a database\'s rows', async () => {
    const { linkMissing, appendLink, CONTENT } = await import('../src/lib/notes');
    const tree = new Y.Doc();
    const home = createNote(tree, '', 'Home');
    const a = createNote(tree, home, 'A');
    const b = createNote(tree, home, 'B');
    const gone = createNote(tree, home, 'Gone');
    setNote(tree, gone, { trashed: 1 });
    const text = new Y.Doc();
    appendLink(text, 'page', a);
    expect(linkMissing(readTree(tree), text, home)).toBe(1);
    expect(linkMissing(readTree(tree), text, home)).toBe(0);
    expect(text.getXmlFragment(CONTENT).toString()).toContain(b);
    const db = createNote(tree, home, 'DB', 'database');
    createNote(tree, db, 'Row');
    expect(linkMissing(readTree(tree), new Y.Doc(), db)).toBe(0);
    expect(linkMissing(readTree(tree), text, home)).toBe(1); // the database itself
  });

  it('moves a page to the trash when its link is taken out of the text here, and back on undo', async () => {
    const { watchLinks, appendLink, CONTENT } = await import('../src/lib/notes');
    const tree = new Y.Doc();
    const home = createNote(tree, '', 'Home');
    const a = createNote(tree, home, 'A');
    const b = createNote(tree, home, 'B');
    const text = new Y.Doc();
    appendLink(text, 'page', a);
    appendLink(text, 'inline', b);
    const told: string[][] = [];
    const stop = watchLinks(text, tree, home, (ids) => told.push(ids), 10);
    const wait = () => new Promise((r) => setTimeout(r, 40));
    const title = (id: string) => readTree(tree).notes.get(id)!;
    text.getXmlFragment(CONTENT).delete(0, 1); // the link to A, deleted here
    await wait();
    expect(title(a).trashed).toBeGreaterThan(0);
    expect(title(b).trashed).toBe(0);
    expect(told).toEqual([[a]]);
    appendLink(text, 'page', a); // undone
    await wait();
    expect(title(a).trashed).toBe(0);
    // taken out on another device: this one does nothing
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(text));
    other.getXmlFragment(CONTENT).delete(0, 1);
    Y.applyUpdate(text, Y.encodeStateAsUpdate(other));
    await wait();
    expect(title(a).trashed + title(b).trashed).toBe(0);
    stop();
  });
});

describe('changing a column', () => {
  const setup = () => {
    const tree = new Y.Doc();
    const db = createNote(tree, '', 'Books', 'database');
    const rows = ['Dune', 'Emma', 'Ulysses'].map((n) => createNote(tree, db, n));
    rows.forEach((id, i) => setNote(tree, id, { created: 1000 + i }));
    const col = (id: string) => columnsOf(tree, db).find((c) => c.id === id)!;
    const vals = (id: string) => rowsOf(readTree(tree), tree, db, columnsOf(tree, db)).map((r) => { const c = col(id); const v = r.values.get(id); return c.type === 'choice' || c.type === 'multi' ? [v].flat().filter(Boolean).map((o) => c.options.find((x) => x.id === o)?.name) : v; });
    return { tree, db, rows, col, vals };
  };

  it('turns a choice into multiple choice and back, keeping its options', () => {
    const { tree, db, rows, col, vals } = setup();
    const c = addColumn(tree, db, 'choice', 'Status');
    const done = addOption(tree, db, c, 'Done');
    addOption(tree, db, c, 'Reading');
    setValue(tree, rows[0], col(c), done);
    changeType(tree, db, c, 'multi');
    expect(col(c).options.map((o) => o.name)).toEqual(['Done', 'Reading']);
    expect(vals(c)).toEqual([['Done'], [], []]);
    toggleOption(tree, rows[1], c, col(c).options[1].id, true);
    toggleOption(tree, rows[2], c, col(c).options[1].id, true);
    toggleOption(tree, rows[2], c, done, true);
    changeType(tree, db, c, 'choice');
    expect(vals(c)).toEqual([['Done'], ['Reading'], ['Done']]); // the first of the options picked
  });

  it('turns options into text, and text into options (split at commas for multiple choice)', () => {
    const { tree, db, rows, col, vals } = setup();
    const c = addColumn(tree, db, 'text', 'Tags');
    setValue(tree, rows[0], col(c), 'Sci-fi, Classic');
    setValue(tree, rows[1], col(c), 'classic');
    changeType(tree, db, c, 'multi');
    expect(col(c).options.map((o) => o.name)).toEqual(['Sci-fi', 'Classic']);
    expect(vals(c)).toEqual([['Sci-fi', 'Classic'], ['Classic'], []]);
    changeType(tree, db, c, 'text');
    expect(col(c).options).toEqual([]);
    expect(vals(c)).toEqual(['Sci-fi, Classic', 'Classic', undefined]);
  });

  it('reads numbers, dates and ticks from text, leaving what isn\'t one empty', () => {
    const { tree, db, rows, col, vals } = setup();
    const c = addColumn(tree, db, 'text');
    ['1,200', 'Yes', '12 Dec 2026'].forEach((v, i) => setValue(tree, rows[i], col(c), v));
    changeType(tree, db, c, 'number');
    expect(vals(c)).toEqual([1200, undefined, undefined]);
    changeType(tree, db, c, 'checkbox');
    expect(vals(c)).toEqual([undefined, undefined, undefined]);
    const d = addColumn(tree, db, 'text');
    ['412', 'Yes', '12 Dec 2026'].forEach((v, i) => setValue(tree, rows[i], col(d), v));
    changeType(tree, db, d, 'date');
    expect(vals(d)).toEqual([undefined, undefined, '2026-12-12']);
    const e = addColumn(tree, db, 'text');
    setValue(tree, rows[1], col(e), 'yes');
    changeType(tree, db, e, 'checkbox');
    expect(vals(e)).toEqual([undefined, true, undefined]);
  });

  it('keeps a formula\'s results as text', () => {
    const { tree, db, col, vals } = setup();
    const f = addColumn(tree, db, 'formula', 'Shout', { f: 'upper(Name)' });
    changeType(tree, db, f, 'text');
    expect(col(f).formula).toBeUndefined();
    expect(vals(f)).toEqual(['DUNE', 'EMMA', 'ULYSSES']);
  });

  it('copies a column with its options and values, just after it', () => {
    const { tree, db, rows, col, vals } = setup();
    const a = addColumn(tree, db, 'multi', 'Tags');
    const z = addColumn(tree, db, 'text', 'Last');
    const o = addOption(tree, db, a, 'Classic');
    toggleOption(tree, rows[1], a, o, true);
    const b = duplicateColumn(tree, db, a);
    expect(columnsOf(tree, db).map((c) => c.name)).toEqual(['Tags', 'Tags copy', 'Last']);
    expect(vals(b)).toEqual([[], ['Classic'], []]);
    expect(col(b).options[0].id).not.toBe(o);
    expect(col(b).options[0].colour).toBe(col(a).options[0].colour);
    expect(z).toBeTruthy();
  });

  it('moves a column before another, or to the end', () => {
    const { tree, db } = setup();
    const [a, b, c] = ['A', 'B', 'C'].map((n) => addColumn(tree, db, 'text', n));
    moveColumn(tree, db, c, a);
    expect(columnsOf(tree, db).map((x) => x.name)).toEqual(['C', 'A', 'B']);
    moveColumn(tree, db, c, '');
    moveColumn(tree, db, a, c);
    expect(columnsOf(tree, db).map((x) => x.name)).toEqual(['B', 'A', 'C']);
    expect(b).toBeTruthy();
  });

  it('moves an option, which orders a board\'s columns, and keeps a column\'s own icon', () => {
    const { tree, db, col } = setup();
    const c = addColumn(tree, db, 'choice', 'Status');
    const [a, b, d] = ['To do', 'Doing', 'Done'].map((n) => addOption(tree, db, c, n));
    moveOption(tree, db, c, d, a);
    expect(col(c).options.map((o) => o.name)).toEqual(['Done', 'To do', 'Doing']);
    moveOption(tree, db, c, d, '');
    moveOption(tree, db, c, b, a);
    expect(col(c).options.map((o) => o.name)).toEqual(['Doing', 'To do', 'Done']);
    setColumnIcon(tree, db, c, 'i:flag:red');
    expect(col(c).icon).toBe('i:flag:red');
    setColumnIcon(tree, db, c, '');
    expect(col(c).icon).toBeUndefined();
  });

  it('orders rows by hand; a row added later comes last; two devices moving different rows both keep theirs', () => {
    const { tree, db, rows } = setup();
    const names = (d: Y.Doc) => rowsOf(readTree(d), d, db, []).map((r) => r.note.title);
    placeRow(tree, db, rows[2], rows[0], false);
    expect(names(tree)).toEqual(['Ulysses', 'Dune', 'Emma']);
    createNote(tree, db, 'Beloved');
    expect(names(tree)).toEqual(['Ulysses', 'Dune', 'Emma', 'Beloved']);
    const other = clone(tree);
    placeRow(tree, db, rows[0], rows[2], false); // Dune first
    expect(names(tree)).toEqual(['Dune', 'Ulysses', 'Emma', 'Beloved']);
    sync(tree, other);
    expect(names(other)).toEqual(names(tree));
  });
});

describe('properties on a row\'s page', () => {
  const setup = () => {
    const tree = new Y.Doc();
    const db = createNote(tree, '', 'Books', 'database');
    const ids = ['A', 'B', 'C', 'D'].map((n) => addColumn(tree, db, 'text', n));
    const names = () => { const p = propertiesOf(tree, db); return [p.shown, p.hidden].map((l) => l.map((c) => c.name).join('')); };
    return { tree, db, ids, names };
  };
  it('are put in an order of their own, leaving the columns', () => {
    const { tree, db, ids: [a, b, c, d], names } = setup();
    expect(names()).toEqual(['ABCD', '']);
    moveProperty(tree, db, d, a, false);
    moveProperty(tree, db, a, c, true);
    expect(names()).toEqual(['DBCA', '']);
    for (let i = 0; i < 120; i++) { moveProperty(tree, db, i % 2 ? b : c, d, true); } // until the numbers between run out
    expect(names()).toEqual(['DBCA', '']);
    expect(columnsOf(tree, db).map((x) => x.name).join('')).toBe('ABCD');
    addColumn(tree, db, 'text', 'E');
    expect(names()).toEqual(['DBCAE', '']);
  });
  it('are hidden and shown, also by dropping one beside a hidden or a shown one', () => {
    const { tree, db, ids: [a, b, c, d], names } = setup();
    hideProperty(tree, db, b, true);
    expect(names()).toEqual(['ACD', 'B']);
    moveProperty(tree, db, d, b, false);
    expect(names()).toEqual(['AC', 'DB']);
    moveProperty(tree, db, b, a, false);
    expect(names()).toEqual(['BAC', 'D']);
    hideProperty(tree, db, d, false);
    expect(names()[1]).toBe('');
    hideProperty(tree, db, c, true);
    duplicateColumn(tree, db, c);
    expect(propertiesOf(tree, db).hidden.map((x) => x.name)).toEqual(['C', 'C copy']);
    removeColumn(tree, db, columnsOf(tree, db).find((x) => x.id === c)!);
    expect([...tree.getMap<Y.Map<unknown>>('notes').get(db)!.keys()].filter((k) => k.endsWith(c))).toEqual([]);
  });
});
