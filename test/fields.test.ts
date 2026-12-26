// New field types: URL, email, phone, created and edited times, relations, rollups, formulas, and entry templates.
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  addColumn, addOption, addRelation, addTemplate, columnsOf, defaultTemplate, describeRow, newEntry, removeColumn, rowsOf, setDefaultTemplate, setFormula,
  linkOf, setRollup, setValue, show, templatesOf, toggleLink, toggleOption, type Column,
} from '../src/lib/databases';
import { appendLink, CONTENT, createNote, noteText, readTree, search, setNote } from '../src/lib/notes';


const sync = (a: Y.Doc, b: Y.Doc) => {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
};
const clone = (d: Y.Doc) => { const c = new Y.Doc(); Y.applyUpdate(c, Y.encodeStateAsUpdate(d)); return c; };
const col = (tree: Y.Doc, db: string, id: string) => columnsOf(tree, db).find((c) => c.id === id)!;
const rows = (tree: Y.Doc, db: string) => rowsOf(readTree(tree), tree, db, columnsOf(tree, db));
const row = (tree: Y.Doc, db: string, id: string) => rows(tree, db).find((r) => r.note.id === id)!;
const names = (tree: Y.Doc, ids: unknown) => ((ids as string[] | undefined) ?? []).map((id) => readTree(tree).notes.get(id)!.title);

/** Books and meetings, linked: a book is discussed at meetings. */
function library() {
  const tree = new Y.Doc();
  const books = createNote(tree, '', 'Books', 'database');
  const meetings = createNote(tree, '', 'Meetings', 'database');
  const pages = addColumn(tree, books, 'number', 'Pages');
  const read = addColumn(tree, books, 'number', 'Read');
  const finished = addColumn(tree, books, 'date', 'Finished');
  const club = addRelation(tree, books, meetings, 'Book club', 'Books');
  const overstory = createNote(tree, books, 'The Overstory');
  const piranesi = createNote(tree, books, 'Piranesi');
  const jan = createNote(tree, meetings, 'Jan meeting');
  const nov = createNote(tree, meetings, 'Nov meeting');
  setValue(tree, overstory, col(tree, books, pages), 502);
  setValue(tree, overstory, col(tree, books, read), 288);
  setValue(tree, piranesi, col(tree, books, pages), 272);
  setValue(tree, piranesi, col(tree, books, finished), '2026-11-14');
  setValue(tree, overstory, col(tree, books, finished), '2026-12-02');
  const back = columnsOf(tree, meetings).find((c) => c.type === 'relation')!.id;
  return { tree, books, meetings, pages, read, finished, club, back, overstory, piranesi, jan, nov };
}

describe('URL, email and phone', () => {
  it('keeps them as text and opens each the right way, never a script', () => {
    const tree = new Y.Doc();
    const db = createNote(tree, '', 'DB', 'database');
    const r = createNote(tree, db, 'Row');
    const [url, email, phone] = (['url', 'email', 'phone'] as const).map((t) => addColumn(tree, db, t));
    setValue(tree, r, col(tree, db, url), 'bookshop.org/the-overstory');
    setValue(tree, r, col(tree, db, email), 'alex@example.com');
    setValue(tree, r, col(tree, db, phone), '+44 20 7946 0000');
    expect([...row(tree, db, r).values.values()]).toEqual(['bookshop.org/the-overstory', 'alex@example.com', '+44 20 7946 0000']);
    expect(describeRow(tree, readTree(tree).notes.get(r)!)).toBe('URL: bookshop.org/the-overstory; Email: alex@example.com; Phone: +44 20 7946 0000');
    expect(linkOf('url', 'bookshop.org/x')).toBe('https://bookshop.org/x');
    expect(linkOf('url', 'http://a.b')).toBe('http://a.b');
    expect(linkOf('url', 'javascript:alert(1)')).toBeNull();
    expect(linkOf('url', 'two words')).toBeNull();
    expect(linkOf('email', 'alex@example.com')).toBe('mailto:alex@example.com');
    expect(linkOf('email', 'not an email')).toBeNull();
    expect(linkOf('phone', '+44 (20) 7946-0000')).toBe('tel:+442079460000');
  });
});

describe('created and edited times', () => {
  it('come from the row note, can\'t be set, and the edited time moves with changes', () => {
    const tree = new Y.Doc();
    const db = createNote(tree, '', 'DB', 'database');
    const r = createNote(tree, db, 'Row');
    const created = addColumn(tree, db, 'created');
    const edited = addColumn(tree, db, 'edited');
    const text = addColumn(tree, db, 'text');
    setNote(tree, r, { created: 1000, updated: 2000 });
    expect(row(tree, db, r).values.get(created)).toBe(1000);
    expect(row(tree, db, r).values.get(edited)).toBe(2000);
    setValue(tree, r, col(tree, db, created), 'nope');
    expect(row(tree, db, r).values.get(created)).toBe(1000);
    setValue(tree, r, col(tree, db, text), 'hi');
    expect(row(tree, db, r).values.get(edited) as number).toBeGreaterThan(2000);
    expect(describeRow(tree, readTree(tree).notes.get(r)!)).toMatch(/^Created time: 19\d\d-\d\d-\d\d \d\d:\d\d|^Created time: 1970-01-01/);
  });
});

describe('relations', () => {
  it('are two-way: linking from either side shows on both, stored once', () => {
    const l = library();
    const { tree, books, meetings, club, back } = l;
    expect(col(tree, meetings, back)).toMatchObject({ name: 'Books', type: 'relation', target: books, pair: club, back: true });
    toggleLink(tree, l.overstory, col(tree, books, club), l.jan, true);
    toggleLink(tree, l.nov, col(tree, meetings, back), l.piranesi, true); // from the meetings' side
    expect(names(tree, row(tree, books, l.overstory).values.get(club))).toEqual(['Jan meeting']);
    expect(names(tree, row(tree, books, l.piranesi).values.get(club))).toEqual(['Nov meeting']);
    expect(names(tree, row(tree, meetings, l.jan).values.get(back))).toEqual(['The Overstory']);
    expect(names(tree, row(tree, meetings, l.nov).values.get(back))).toEqual(['Piranesi']);
    // Both links live on the books' rows.
    const notes = tree.getMap<Y.Map<unknown>>('notes');
    expect(notes.get(l.piranesi)!.get(`r:${club}:${l.nov}`)).toBe(true);
    expect([...notes.get(l.nov)!.keys()].some((k) => k.startsWith('r:'))).toBe(false);
    expect(show(col(tree, meetings, back), row(tree, meetings, l.nov).values.get(back))).toBe('Piranesi');
    // Unlinking from the other side takes it off both.
    toggleLink(tree, l.jan, col(tree, meetings, back), l.overstory, false);
    expect(row(tree, books, l.overstory).values.has(club)).toBe(false);
    expect(row(tree, meetings, l.jan).values.has(back)).toBe(false);
  });

  it('can\'t drift apart when two devices link and unlink at once', () => {
    const l = library();
    const one = l.tree;
    toggleLink(one, l.overstory, col(one, l.books, l.club), l.jan, true);
    const two = clone(one);
    // One links from the books' side, the other from the meetings' side; and one unlinks what the other keeps.
    toggleLink(one, l.piranesi, col(one, l.books, l.club), l.nov, true);
    toggleLink(two, l.jan, col(two, l.meetings, l.back), l.piranesi, true);
    toggleLink(two, l.jan, col(two, l.meetings, l.back), l.overstory, false);
    sync(one, two);
    for (const d of [one, two]) {
      const fwd = rows(d, l.books).flatMap((r) => ((r.values.get(l.club) as string[]) ?? []).map((m) => `${r.note.id}>${m}`)).sort();
      const rev = rows(d, l.meetings).flatMap((r) => ((r.values.get(l.back) as string[]) ?? []).map((b) => `${b}>${r.note.id}`)).sort();
      expect(fwd).toEqual(rev);
      expect(fwd).toEqual([`${l.piranesi}>${l.jan}`, `${l.piranesi}>${l.nov}`].sort());
    }
  });

  it('leaves out rows in the trash, templates and rows moved away; works within one database', () => {
    const l = library();
    const { tree, books, club } = l;
    toggleLink(tree, l.overstory, col(tree, books, club), l.jan, true);
    toggleLink(tree, l.overstory, col(tree, books, club), l.nov, true);
    setNote(tree, l.nov, { trashed: 5 });
    expect(names(tree, row(tree, books, l.overstory).values.get(club))).toEqual(['Jan meeting']);
    setNote(tree, l.jan, { parent: '' });
    expect(row(tree, books, l.overstory).values.has(club)).toBe(false);

    const db = createNote(tree, '', 'People', 'database');
    const knows = addRelation(tree, db, db, 'Knows', 'Known by');
    const a = createNote(tree, db, 'Ann');
    const b = createNote(tree, db, 'Bo');
    toggleLink(tree, a, col(tree, db, knows), b, true);
    const knownBy = columnsOf(tree, db).find((c) => c.back)!;
    expect(names(tree, row(tree, db, b).values.get(knownBy.id))).toEqual(['Ann']);
    expect(row(tree, db, a).values.has(knownBy.id)).toBe(false);
  });

  it('removing the column that holds the links removes its matching column; removing the matching one leaves a one-way relation', () => {
    const l = library();
    const { tree, books, meetings } = l;
    removeColumn(tree, meetings, col(tree, meetings, l.back));
    expect(columnsOf(tree, meetings).some((c) => c.type === 'relation')).toBe(false);
    expect(col(tree, books, l.club)).toBeTruthy();
    const again = addRelation(tree, books, meetings, 'Again', 'Back');
    expect(columnsOf(tree, meetings).filter((c) => c.type === 'relation').length).toBe(1);
    removeColumn(tree, books, col(tree, books, again));
    expect(columnsOf(tree, meetings).filter((c) => c.type === 'relation').length).toBe(0);
  });

  it('hides a matching column whose other side another device removed meanwhile', () => {
    const l = library();
    const two = clone(l.tree);
    removeColumn(l.tree, l.books, col(l.tree, l.books, l.club));
    const back = col(two, l.meetings, l.back);
    // The other device renames the matching column, which would bring its key back.
    const notes = two.getMap<Y.Map<unknown>>('notes');
    notes.get(l.meetings)!.set(`c:${back.id}`, JSON.stringify({ name: 'Renamed', type: 'relation', db: l.books, pair: l.club, back: true, n: 1 }));
    sync(l.tree, two);
    expect(columnsOf(l.tree, l.meetings).some((c) => c.type === 'relation')).toBe(false);
  });
});

describe('rollups', () => {
  it('count, sum, average, min, max, earliest, latest and show values of related rows', () => {
    const l = library();
    const { tree, meetings, back } = l;
    const meetingsCol = col(tree, meetings, back);
    toggleLink(tree, l.jan, meetingsCol, l.overstory, true);
    toggleLink(tree, l.jan, meetingsCol, l.piranesi, true);
    const roll = addColumn(tree, meetings, 'rollup', 'Roll', { rel: back, of: 'name', fn: 'count' });
    const at = (fn: string, of: string) => {
      setRollup(tree, meetings, col(tree, meetings, roll), { fn: fn as never, of });
      return [row(tree, meetings, l.jan).values.get(roll), row(tree, meetings, l.nov).values.get(roll)];
    };
    expect(at('count', 'name')).toEqual([2, 0]);
    expect(at('count_values', l.read)).toEqual([1, 0]);
    expect(at('sum', l.pages)).toEqual([774, undefined]);
    expect(at('average', l.pages)).toEqual([387, undefined]);
    expect(at('min', l.pages)).toEqual([272, undefined]);
    expect(at('max', l.pages)).toEqual([502, undefined]);
    expect(at('earliest', l.finished)).toEqual(['2026-11-14', undefined]);
    expect(at('latest', l.finished)).toEqual(['2026-12-02', undefined]);
    // In the order the rows were made (the same millisecond here, so either).
    expect([String(at('show', 'name')[0]).split(', ').sort(), at('show', 'name')[1]]).toEqual([['Piranesi', 'The Overstory'], undefined]);
    expect(String(at('show', l.pages)[0]).split(', ').sort()).toEqual(['272', '502']);
    // Through a relation that's gone: nothing.
    setRollup(tree, meetings, col(tree, meetings, roll), { rel: 'gone', fn: 'count' });
    expect(row(tree, meetings, l.jan).values.has(roll)).toBe(false);
  });

  it('reads related rows\' own formulas and rollups, and stops going round in a circle', () => {
    const l = library();
    const { tree, books, meetings, back, club } = l;
    const left = addColumn(tree, books, 'formula', 'Left');
    setFormula(tree, books, col(tree, books, left), 'Pages - Read');
    toggleLink(tree, l.jan, col(tree, meetings, back), l.overstory, true);
    const roll = addColumn(tree, meetings, 'rollup', 'Pages left', { rel: back, of: left, fn: 'sum' });
    expect(row(tree, meetings, l.jan).values.get(roll)).toBe(214);
    // Books roll up the meetings' rollup of books: a circle, which ends without a value instead of hanging.
    const circle = addColumn(tree, books, 'rollup', 'Circle', { rel: club, of: roll, fn: 'sum' });
    setRollup(tree, meetings, col(tree, meetings, roll), { of: circle });
    expect(() => rows(tree, books)).not.toThrow();
  });
});

describe('formula columns', () => {
  it('compute from the row\'s fields, follow other formulas and show errors quietly', () => {
    const l = library();
    const { tree, books } = l;
    const status = addColumn(tree, books, 'choice', 'Status');
    const done = addOption(tree, books, status, 'Done');
    addOption(tree, books, status, 'Reading');
    setValue(tree, l.piranesi, col(tree, books, status), done);
    const left = addColumn(tree, books, 'formula', 'Pages left');
    setFormula(tree, books, col(tree, books, left), 'if(Status == "Done", 0, Pages - Read)');
    const half = addColumn(tree, books, 'formula', 'Half');
    setFormula(tree, books, col(tree, books, half), 'prop("Pages left") / 2 > 100');
    const bad = addColumn(tree, books, 'formula', 'Bad');
    setFormula(tree, books, col(tree, books, bad), 'Pagez * 2');
    const self = addColumn(tree, books, 'formula', 'Self');
    setFormula(tree, books, col(tree, books, self), 'Self + 1');
    const o = row(tree, books, l.overstory);
    const p = row(tree, books, l.piranesi);
    expect(o.values.get(left)).toBe(214);
    expect(p.values.get(left)).toBe(0);
    expect(o.values.get(half)).toBe(true);
    expect(p.values.get(half)).toBe(false);
    expect(o.errors?.get(bad)).toBe('There\'s no field called “Pagez”');
    expect(o.values.has(bad)).toBe(false);
    expect(o.errors?.get(self)).toMatch(/refers to itself/);
    expect(describeRow(tree, o.note)).toContain('Pages left: 214; Half: Yes');
    // Created and dates are dates to a formula; a relation is a list of names.
    const age = addColumn(tree, books, 'formula', 'Days');
    setFormula(tree, books, col(tree, books, age), 'dateBetween(Finished, "2026-11-01", "days")');
    expect(row(tree, books, l.overstory).values.get(age)).toBe(31);
    const club = addColumn(tree, books, 'formula', 'Clubs');
    setFormula(tree, books, col(tree, books, club), 'length(prop("Book club"))');
    toggleLink(tree, l.overstory, col(tree, books, l.club), l.jan, true);
    expect(row(tree, books, l.overstory).values.get(club)).toBe(1);
  });
});

describe('entry templates', () => {
  it('are hidden from rows and search, and new entries copy their values, links and text', () => {
    const l = library();
    const { tree, books } = l;
    const texts = new Map<string, Y.Doc>();
    const text = (id: string) => { let d = texts.get(id); if (!d) { d = new Y.Doc(); texts.set(id, d); } return d; };
    const tags = addColumn(tree, books, 'multi', 'Tags');
    const fiction = addOption(tree, books, tags, 'Fiction');
    const tpl = addTemplate(tree, books, 'Book I\'m starting');
    setValue(tree, tpl, col(tree, books, l.pages), 300);
    toggleOption(tree, tpl, tags, fiction, true);
    toggleLink(tree, tpl, col(tree, books, l.club), l.jan, true);
    const p = new Y.XmlElement('paragraph');
    p.insert(0, [new Y.XmlText('Why I picked it:')]);
    text(tpl).getXmlFragment(CONTENT).push([p]);
    appendLink(text(tpl), 'page', 'somepage');

    let t = readTree(tree);
    expect(templatesOf(t, books).map((n) => n.title)).toEqual(['Book I\'m starting']);
    expect(rows(tree, books).map((r) => r.note.title).sort()).toEqual(['Piranesi', 'The Overstory']);
    expect(search(t, () => '', 'starting')).toEqual([]);
    // Its links don't show on the other side.
    expect(row(tree, l.meetings, l.jan).values.has(l.back)).toBe(false);

    expect(defaultTemplate(t, tree, books)).toBe('');
    setDefaultTemplate(tree, books, tpl);
    t = readTree(tree);
    expect(defaultTemplate(t, tree, books)).toBe(tpl);
    const made = newEntry(tree, books, tpl, text);
    const r = row(tree, books, made);
    expect(r.note.title).toBe('');
    expect(r.values.get(l.pages)).toBe(300);
    expect(r.values.get(tags)).toEqual([fiction]);
    expect(names(tree, r.values.get(l.club))).toEqual(['Jan meeting']);
    expect(noteText(text(made))).toBe(noteText(text(tpl)));
    // The copy is its own text: editing it leaves the template alone.
    (text(made).getXmlFragment(CONTENT).get(0) as Y.XmlElement).insert(1, [new Y.XmlText(' trees')]);
    expect(noteText(text(made))).toContain('trees');
    expect(noteText(text(tpl))).not.toContain('trees');
    // The template's row page lists its values; the readable copy marks it.
    expect(describeRow(tree, readTree(tree).notes.get(tpl)!)).toContain('Pages: 300');
    // An empty entry, and a deleted default.
    expect(row(tree, books, newEntry(tree, books, '', text)).values.size).toBe(0);
    setNote(tree, tpl, { trashed: 9 });
    expect(defaultTemplate(readTree(tree), tree, books)).toBe('');
  });
});

describe('every type in a table', () => {
  it('shows each type\'s value as text', () => {
    const c = (type: Column['type'], extra: Partial<Column> = {}): Column => ({ id: 'x', name: 'X', type, options: [], width: 0, ...extra });
    expect(show(c('url'), 'a.b')).toBe('a.b');
    expect(show(c('formula'), true)).toBe('Yes');
    expect(show(c('formula'), 1 / 3)).toBe('0.33');
    expect(show(c('rollup'), 3)).toBe('3');
    expect(show(c('relation', { label: (id) => id.toUpperCase() }), ['a', 'b'])).toBe('A, B');
    expect(show(c('created'), new Date(2020, 0, 5).getTime())).toMatch(/5|Jan/);
  });
});
