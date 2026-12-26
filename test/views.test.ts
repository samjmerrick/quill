import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { addColumn, addOption, columnsOf, duplicateColumn, propertiesOf, rowsOf, setValue, toggleOption } from '../src/lib/databases';
import { createNote, readTree } from '../src/lib/notes';
import {
  addDays, addMonths, DEFAULT_VIEW, hideColumn, hideGroups, isPlain, moveInView, shownGroups, splitOf, tableColumns, addView, arrange, boardColumn, calendarColumn, cardFields, dayOf, inMonth, isDateColumn, lanes, monthGrid, moveCard, moveToDay, NAME, placeByDay, removeView, saveView, today, viewIn, viewsOf, weekOf, type View,
} from '../src/lib/views';

const plain: View = { id: 'x', name: 'V', filters: [], any: false, groups: [], sorts: [], group: '', kind: 'table', by: '', fields: null };
function setup() {
  const tree = new Y.Doc();
  const db = createNote(tree, '', 'Tasks', 'database');
  const done = addColumn(tree, db, 'checkbox', 'Done');
  const pri = addColumn(tree, db, 'choice', 'Priority');
  const hi = addOption(tree, db, pri, 'High');
  const lo = addOption(tree, db, pri, 'Low');
  const n = addColumn(tree, db, 'number', 'Effort');
  const tags = addColumn(tree, db, 'multi', 'Tags');
  const ta = addOption(tree, db, tags, 'a');
  const tb = addOption(tree, db, tags, 'b');
  const cols = columnsOf(tree, db);
  const c = (id: string) => cols.find((x) => x.id === id)!;
  const mk = (title: string, o: { done?: boolean; pri?: string; n?: number; tags?: string[] }) => {
    const id = createNote(tree, db, title);
    if (o.done) setValue(tree, id, c(done), true);
    if (o.pri) setValue(tree, id, c(pri), o.pri);
    if (o.n !== undefined) setValue(tree, id, c(n), o.n);
    for (const t of o.tags ?? []) toggleOption(tree, id, tags, t, true);
    return id;
  };
  mk('Write', { done: true, pri: hi, n: 3, tags: [ta] });
  mk('Ship', { pri: lo, n: 10, tags: [ta, tb] });
  mk('apple', { pri: hi, n: 10 });
  mk('Plan', {});
  const rows = () => rowsOf(readTree(tree), tree, db, cols);
  // Rows made in the same millisecond have no fixed order of their own, so what isn't sorted is compared as a set.
  const titles = (v: Partial<View>) => { const t = arrange(rows(), cols, { ...plain, ...v }).flatMap((g) => g.rows.map((r) => r.note.title)); return v.sorts?.length ? t : t.sort(); };
  return { tree, db, cols, done, pri, hi, lo, n, tags, ta, tb, rows, titles };
}

describe('database views', () => {
  it('filters by any field', () => {
    const d = setup();
    expect(d.titles({ filters: [{ c: d.done, op: 'unchecked', v: '' }] })).toEqual(['Plan', 'Ship', 'apple']);
    expect(d.titles({ filters: [{ c: d.pri, op: 'is', v: d.hi }] })).toEqual(['Write', 'apple']);
    expect(d.titles({ filters: [{ c: d.n, op: 'gt', v: '5' }] })).toEqual(['Ship', 'apple']);
    expect(d.titles({ filters: [{ c: d.n, op: 'empty', v: '' }] })).toEqual(['Plan']);
    expect(d.titles({ filters: [{ c: d.tags, op: 'contains', v: d.tb }] })).toEqual(['Ship']);
    expect(d.titles({ filters: [{ c: d.tags, op: 'not_contains', v: d.ta }] })).toEqual(['Plan', 'apple']);
    expect(d.titles({ filters: [{ c: NAME, op: 'contains', v: 'PL' }] })).toEqual(['Plan', 'apple']);
    expect(d.titles({ filters: [{ c: d.pri, op: 'is', v: d.hi }, { c: d.n, op: 'lt', v: '5' }] })).toEqual(['Write']);
  });

  it('sorts by several columns, either way, with empty values last', () => {
    const d = setup();
    expect(d.titles({ sorts: [{ c: d.n, d: false }, { c: NAME, d: false }] })).toEqual(['Write', 'apple', 'Ship', 'Plan']);
    expect(d.titles({ sorts: [{ c: d.n, d: true }, { c: NAME, d: true }] })).toEqual(['Ship', 'apple', 'Write', 'Plan']);
    expect(d.titles({ sorts: [{ c: d.pri, d: false }, { c: NAME, d: true }] })).toEqual(['Write', 'apple', 'Ship', 'Plan']);
  });

  it('groups by a field, keeping each group sorted and a multiple choice row in each of its groups', () => {
    const d = setup();
    const g = arrange(d.rows(), d.cols, { ...plain, group: d.pri, sorts: [{ c: NAME, d: false }] });
    expect(g.map((x) => [x.label, x.rows.map((r) => r.note.title)])).toEqual([['High', ['apple', 'Write']], ['Low', ['Ship']], ['No value', ['Plan']]]);
    const t = arrange(d.rows(), d.cols, { ...plain, group: d.tags });
    expect(t.map((x) => [x.label, x.rows.length])).toEqual([['a', 2], ['b', 1], ['No value', 2]]);
    expect(arrange(d.rows(), d.cols, { ...plain, group: d.done }).map((x) => x.label)).toEqual(['Checked', 'Not checked']);
  });

  it('keeps a row just added shown, and ignores settings for a removed column', () => {
    const d = setup();
    const plan = d.rows().find((r) => r.note.title === 'Plan')!.note.id;
    const v = { ...plain, filters: [{ c: d.n, op: 'gt' as const, v: '5' }] };
    expect(arrange(d.rows(), d.cols, v, plan).flatMap((g) => g.rows.map((r) => r.note.title))).toContain('Plan');
    expect(arrange(d.rows(), [], { ...plain, filters: [{ c: 'gone', op: 'is', v: 'x' }], sorts: [{ c: 'gone', d: true }], group: 'gone' }).flatMap((g) => g.rows)).toHaveLength(4);
  });

  it('saves views that each keep their own settings, and merges views made on two devices', () => {
    const a = new Y.Doc();
    const db = createNote(a, '', 'DB', 'database');
    expect(viewsOf(a, db)).toEqual([]);
    expect(viewIn([], '').name).toBe('Table');
    const col = addColumn(a, db, 'checkbox', 'Done');
    saveView(a, db, { id: 'default', name: 'Table', filters: [{ c: col, op: 'unchecked', v: '' }], any: false, groups: [], sorts: [], group: '', kind: 'table', by: '', fields: null });
    const b = new Y.Doc();
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    const onA = addView(a, db, 'By name');
    saveView(a, db, { id: onA, name: 'By name', filters: [], any: false, groups: [], sorts: [{ c: NAME, d: true }], group: '', kind: 'table', by: '', fields: null });
    const onB = addView(b, db, 'Grouped', viewIn(viewsOf(b, db), 'default'));
    saveView(b, db, { ...viewIn(viewsOf(b, db), onB), group: col });
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    for (const t of [a, b]) {
      const vs = viewsOf(t, db);
      expect(vs.map((v) => v.name).sort()).toEqual(['By name', 'Grouped', 'Table']);
      expect(viewIn(vs, 'default').filters).toHaveLength(1);
      expect(viewIn(vs, onA)).toMatchObject({ filters: [], sorts: [{ c: NAME, d: true }], group: '' });
      expect(viewIn(vs, onB)).toMatchObject({ filters: [{ op: 'unchecked' }], group: col });
    }
    removeView(a, db, onA);
    expect(viewsOf(a, db).map((v) => v.name)).toEqual(['Table', 'Grouped']);
  });

  it('keeps a view\'s layout, board column and card fields, and reads older views as tables', () => {
    const { tree, db, pri, done, cols } = setup();
    const id = addView(tree, db, 'Board');
    saveView(tree, db, { ...viewIn(viewsOf(tree, db), id), kind: 'board', by: pri, fields: [done] });
    expect(viewIn(viewsOf(tree, db), id)).toMatchObject({ kind: 'board', by: pri, fields: [done] });
    expect(addView(tree, db, 'Copy', viewIn(viewsOf(tree, db), id)) && viewsOf(tree, db).at(-1)).toMatchObject({ kind: 'board', by: pri, fields: [done] });
    // A view saved before layouts existed.
    (tree.getMap('notes').get(db) as Y.Map<unknown>).set('w:old', JSON.stringify({ n: 1, name: 'Old', f: [], s: [], g: '' }));
    expect(viewIn(viewsOf(tree, db), 'old')).toMatchObject({ kind: 'table', by: '', fields: null });
    // Board columns default to the first choice column; the cards show the first three fields unless chosen.
    expect(boardColumn(cols, plain)?.id).toBe(pri);
    expect(cardFields(cols, plain).map((c) => c.id)).toEqual(cols.slice(0, 3).map((c) => c.id));
    expect(cardFields(cols, { ...plain, fields: [done, pri] }, pri).map((c) => c.id)).toEqual([done]);
  });

  it('lays a board out by the options of a choice, moves cards between them and applies the view\'s filters', () => {
    const { tree, cols, pri, lo, done, rows } = setup();
    const col = cols.find((c) => c.id === pri)!;
    const names = (v: Partial<View> = {}) => lanes(rows(), col, { ...plain, ...v }, cols).map((l) => [l.label, l.rows.map((r) => r.note.title).sort()]);
    expect(names()).toEqual([['High', ['Write', 'apple']], ['Low', ['Ship']], ['No value', ['Plan']]]);
    expect(names({ filters: [{ c: done, op: 'unchecked', v: '' }] })).toEqual([['High', ['apple']], ['Low', ['Ship']], ['No value', ['Plan']]]);
    const plan = rows().find((r) => r.note.title === 'Plan')!.note.id;
    moveCard(tree, plan, col, lo);
    expect(names()[1]).toEqual(['Low', ['Plan', 'Ship']]);
    moveCard(tree, plan, col, ''); // to "No value" empties it
    expect(names()[2]).toEqual(['No value', ['Plan']]);
  });
});

describe('filters: all, any and groups', () => {
  it('matches all or any of the filters, with groups of their own', () => {
    const { done, pri, hi, lo, n, titles } = setup();
    const isHi = { c: pri, op: 'is' as const, v: hi };
    const big = { c: n, op: 'ge' as const, v: '10' };
    expect(titles({ filters: [isHi, big] })).toEqual(['apple']);
    expect(titles({ filters: [isHi, big], any: true })).toEqual(['Ship', 'Write', 'apple']);
    // Status is Low, or (High and not done): as in “any of: Status is Reading; group all of: Status is Next, Pages under 400”.
    const group = { any: false, filters: [isHi, { c: done, op: 'unchecked' as const, v: '' }] };
    expect(titles({ filters: [{ c: pri, op: 'is', v: lo }], any: true, groups: [group] })).toEqual(['Ship', 'apple']);
    expect(titles({ filters: [{ c: pri, op: 'is', v: lo }], any: false, groups: [group] })).toEqual([]);
    expect(titles({ groups: [{ any: true, filters: [{ c: NAME, op: 'is', v: 'plan' }, { c: done, op: 'checked', v: '' }] }] })).toEqual(['Plan', 'Write']);
    // A filter not filled in yet does nothing, matching all or any.
    const blank = { c: NAME, op: 'contains' as const, v: '' };
    expect(titles({ filters: [blank, big], any: true })).toEqual(['Ship', 'apple']);
    expect(titles({ filters: [blank], any: true })).toEqual(['Plan', 'Ship', 'Write', 'apple']);
    expect(titles({ groups: [{ any: true, filters: [blank] }] })).toEqual(['Plan', 'Ship', 'Write', 'apple']);
  });

  it('reads views saved before any/all and groups as “all”, without rewriting them, and saves the new settings', () => {
    const { tree, db, done } = setup();
    const m = tree.getMap('notes').get(db) as Y.Map<unknown>;
    const old = JSON.stringify({ n: 1, name: 'Old', f: [{ c: done, op: 'checked', v: '' }], s: [], g: '', k: 'table' });
    m.set('w:old', old);
    const before = Y.encodeStateVector(tree);
    expect(viewIn(viewsOf(tree, db), 'old')).toMatchObject({ any: false, groups: [], filters: [{ c: done, op: 'checked' }] });
    expect(Y.encodeStateVector(tree)).toEqual(before); // reading wrote nothing
    // Saved again unchanged, it's what it was: no new keys for settings it doesn't use.
    saveView(tree, db, viewIn(viewsOf(tree, db), 'old'));
    expect(JSON.parse(m.get('w:old') as string)).not.toHaveProperty('fa');
    expect(JSON.parse(m.get('w:old') as string)).not.toHaveProperty('fg');
    expect(JSON.parse(m.get('w:old') as string)).toMatchObject(JSON.parse(old));
    const v = viewIn(viewsOf(tree, db), 'old');
    saveView(tree, db, { ...v, any: true, groups: [{ any: true, filters: [{ c: NAME, op: 'is', v: 'x' }] }] });
    expect(viewIn(viewsOf(tree, db), 'old')).toMatchObject({ any: true, groups: [{ any: true, filters: [{ c: NAME, op: 'is', v: 'x' }] }] });
    expect(JSON.parse(m.get('w:old') as string)).toMatchObject({ fa: true, fg: [{ a: true, f: [{ c: NAME, op: 'is', v: 'x' }] }] });
  });
});

describe('views of the new field types', () => {
  it('filter, sort and group by URL, times, relations, rollups and formulas', async () => {
    const { addRelation, setFormula, toggleLink } = await import('../src/lib/databases');
    const { setNote } = await import('../src/lib/notes');
    const { kindOf, opsFor } = await import('../src/lib/views');
    const tree = new Y.Doc();
    const db = createNote(tree, '', 'Books', 'database');
    const other = createNote(tree, '', 'Meetings', 'database');
    const url = addColumn(tree, db, 'url', 'Link');
    const created = addColumn(tree, db, 'created', 'Added');
    const pages = addColumn(tree, db, 'number', 'Pages');
    const rel = addRelation(tree, db, other, 'Club', 'Books');
    const count = addColumn(tree, db, 'rollup', 'Meetings', { rel, of: 'name', fn: 'count' });
    const long = addColumn(tree, db, 'formula', 'Long');
    const half = addColumn(tree, db, 'formula', 'Half');
    let cols = columnsOf(tree, db);
    const c = (id: string) => cols.find((x) => x.id === id)!;
    setFormula(tree, db, c(long), 'Pages > 300');
    setFormula(tree, db, c(half), 'Pages / 2');
    cols = columnsOf(tree, db);
    const jan = createNote(tree, other, 'Jan');
    const dec = createNote(tree, other, 'Dec');
    setNote(tree, dec, { created: 1 }); // linked rows show oldest first
    const mk = (title: string, day: string, p: number, link: string, meets: string[]) => {
      const id = createNote(tree, db, title);
      const [y, mo, d] = day.split('-').map(Number);
      setNote(tree, id, { created: new Date(y, mo - 1, d, 12).getTime() });
      setValue(tree, id, c(pages), p);
      if (link) setValue(tree, id, c(url), link);
      for (const m of meets) toggleLink(tree, id, c(rel), m, true);
    };
    mk('Overstory', '2026-12-02', 502, 'bookshop.org/o', [jan]);
    mk('Piranesi', '2026-11-14', 272, '', [jan, dec]);
    mk('Dispossessed', '2026-12-09', 387, '', []);
    const rows = () => rowsOf(readTree(tree), tree, db, cols);
    const t = (v: Partial<View>) => { const x = arrange(rows(), cols, { ...plain, ...v }).flatMap((g) => g.rows.map((r) => r.note.title)); return v.sorts?.length ? x : x.sort(); };
    const groups = (g: string) => arrange(rows(), cols, { ...plain, group: g, sorts: [{ c: NAME, d: false }] }).map((x) => [x.label, x.rows.map((r) => r.note.title)]);

    expect([url, created, rel, count, long].map((id) => kindOf(c(id)))).toEqual(['text', 'date', 'relation', 'number', 'formula']);
    expect(opsFor('formula')).toContain('checked');
    expect(t({ filters: [{ c: url, op: 'contains', v: 'bookshop' }] })).toEqual(['Overstory']);
    expect(t({ filters: [{ c: url, op: 'empty', v: '' }] })).toEqual(['Dispossessed', 'Piranesi']);
    expect(t({ filters: [{ c: created, op: 'after', v: '2026-12-01' }] })).toEqual(['Dispossessed', 'Overstory']);
    expect(t({ filters: [{ c: created, op: 'is', v: '2026-11-14' }] })).toEqual(['Piranesi']);
    expect(t({ filters: [{ c: rel, op: 'contains', v: 'dec' }] })).toEqual(['Piranesi']);
    expect(t({ filters: [{ c: rel, op: 'empty', v: '' }] })).toEqual(['Dispossessed']);
    expect(t({ filters: [{ c: count, op: 'ge', v: '1' }] })).toEqual(['Overstory', 'Piranesi']);
    expect(t({ filters: [{ c: long, op: 'checked', v: '' }] })).toEqual(['Dispossessed', 'Overstory']);
    expect(t({ filters: [{ c: half, op: 'lt', v: '200' }] })).toEqual(['Dispossessed', 'Piranesi']);
    expect(t({ sorts: [{ c: created, d: false }] })).toEqual(['Piranesi', 'Overstory', 'Dispossessed']);
    expect(t({ sorts: [{ c: count, d: true }] })).toEqual(['Piranesi', 'Overstory', 'Dispossessed']);
    expect(t({ sorts: [{ c: half, d: false }] })).toEqual(['Piranesi', 'Dispossessed', 'Overstory']);
    expect(t({ sorts: [{ c: rel, d: false }] })).toEqual(['Piranesi', 'Overstory', 'Dispossessed']); // “Dec, Jan” before “Jan”, empty last
    expect(t({ sorts: [{ c: long, d: false }] })[2]).toBe('Piranesi'); // true first
    expect(groups(rel)).toEqual([['Dec', ['Piranesi']], ['Jan', ['Overstory', 'Piranesi']], ['No value', ['Dispossessed']]]);
    expect(groups(long)).toEqual([['No', ['Piranesi']], ['Yes', ['Dispossessed', 'Overstory']]]);
    expect(groups(count)).toEqual([['0', ['Dispossessed']], ['1', ['Overstory']], ['2', ['Piranesi']]]);
    expect(groups(created).map(([, r]) => r)).toEqual([['Piranesi'], ['Overstory'], ['Dispossessed']]);
  });
});

describe('calendars', () => {
  /** A database of meetings with a date column (and a second one), dated or not. */
  function meetings() {
    const tree = new Y.Doc();
    const db = createNote(tree, '', 'Meetings', 'database');
    const kind = addColumn(tree, db, 'choice', 'Kind');
    const work = addOption(tree, db, kind, 'Work');
    const when = addColumn(tree, db, 'date', 'Date');
    const due = addColumn(tree, db, 'date', 'Due');
    const cols = columnsOf(tree, db);
    const c = (id: string) => cols.find((x) => x.id === id)!;
    const mk = (title: string, date?: string, k?: string) => {
      const id = createNote(tree, db, title);
      if (date) setValue(tree, id, c(when), date);
      if (k) setValue(tree, id, c(kind), k);
      return id;
    };
    mk('Book club', '2026-12-03');
    mk('Dentist', '2026-12-18', work);
    mk('Call Mum', '2026-12-18');
    mk('Fly', '2026-12-20T09:30');
    mk('Someday');
    mk('Later');
    const rows = () => rowsOf(readTree(tree), tree, db, cols);
    return { tree, db, cols, kind, work, when, due, c, rows };
  }
  const cal: View = { ...plain, kind: 'calendar' };
  const titles = (rs: { note: { title: string } }[]) => rs.map((r) => r.note.title).sort();

  it('lays a month out as whole weeks starting on Monday', () => {
    const dec = monthGrid('2026-12-18'); // 1 December 2026 is a Tuesday
    expect(dec).toHaveLength(5);
    expect(dec[0]).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    expect(dec.at(-1)!.at(-1)).toBe('2027-01-03');
    expect(dec.flat().filter((d) => inMonth(d, '2026-12-01'))).toHaveLength(31);
    // February 2021 starts on a Monday and ends on a Sunday: exactly four weeks. August 2021 needs six.
    expect(monthGrid('2021-02-10').map((w) => w[0])).toEqual(['2021-02-01', '2021-02-08', '2021-02-15', '2021-02-22']);
    expect(monthGrid('2021-08-01')).toHaveLength(6);
    expect(monthGrid('2021-08-01')[0][0]).toBe('2021-07-26');
    for (const w of monthGrid('2024-02-01')) expect(new Date(`${w[0]}T00:00:00Z`).getUTCDay()).toBe(1);
  });

  it('starts weeks on Monday and steps by days and months across their ends', () => {
    expect(weekOf('2026-12-18')).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
    expect(weekOf('2026-12-14')[0]).toBe('2026-12-14');
    expect(weekOf('2026-12-20')[0]).toBe('2026-12-14'); // a Sunday ends its week
    expect(weekOf('2027-01-01')).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
    expect(addDays('2026-12-28', 7)).toBe('2027-01-04');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
    expect(addMonths('2026-12-18', 1)).toBe('2027-01-18');
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2027-01-15', -2)).toBe('2026-11-15');
    expect(today(new Date(2026, 11, 18, 23, 59))).toBe('2026-12-18');
  });

  it('reads the day of a date, a date with a time, or a time in milliseconds', () => {
    expect(dayOf('2026-12-18')).toBe('2026-12-18');
    expect(dayOf('2026-12-20T09:30')).toBe('2026-12-20');
    expect(dayOf(new Date(2026, 11, 18, 10).getTime())).toBe('2026-12-18');
    for (const v of ['', 'soon', '2026-13-01', '2026-02-30', true, undefined, ['2026-12-18']]) expect(dayOf(v as never)).toBeUndefined();
  });

  it('places entries on the day of their date, sorted and filtered, with the rest under No date', () => {
    const d = meetings();
    const col = d.c(d.when);
    const { byDay, undated } = placeByDay(d.rows(), col, cal, d.cols);
    expect([...byDay.keys()].sort()).toEqual(['2026-12-03', '2026-12-18', '2026-12-20']);
    expect(titles(byDay.get('2026-12-18')!)).toEqual(['Call Mum', 'Dentist']);
    expect(titles(byDay.get('2026-12-20')!)).toEqual(['Fly']);
    expect(titles(undated)).toEqual(['Later', 'Someday']);
    // Sorting orders a day's entries; a filter applies to both the days and No date.
    expect(placeByDay(d.rows(), col, { ...cal, sorts: [{ c: NAME, d: true }] }, d.cols).byDay.get('2026-12-18')!.map((r) => r.note.title)).toEqual(['Dentist', 'Call Mum']);
    const only = placeByDay(d.rows(), col, { ...cal, filters: [{ c: d.kind, op: 'is', v: d.work }] }, d.cols);
    expect([...only.byDay.entries()].map(([k, rs]) => [k, titles(rs)])).toEqual([['2026-12-18', ['Dentist']]]);
    expect(only.undated).toEqual([]);
  });

  it('uses the chosen date column, else the first, and any column whose values are dates', () => {
    const d = meetings();
    expect(calendarColumn(d.cols, cal)?.id).toBe(d.when);
    expect(calendarColumn(d.cols, { ...cal, date: d.due })?.id).toBe(d.due);
    expect(calendarColumn(d.cols, { ...cal, date: d.kind })?.id).toBe(d.when); // not a date column
    expect(calendarColumn(d.cols.filter((c) => c.type !== 'date'), cal)).toBeUndefined();
    expect(isDateColumn(d.c(d.kind))).toBe(false);
    // A column type Quill computes (created time, a formula): dated by type, or when every value it has is a date.
    const rows = d.rows();
    const f = (vals: unknown[]) => rows.map((r, i) => ({ ...r, values: new Map([...r.values, ...(vals[i] === undefined ? [] : [['f', vals[i]] as [string, never]])]) }));
    const formula = { id: 'f', name: 'F', type: 'formula', options: [], width: 0 } as unknown as Parameters<typeof isDateColumn>[0];
    expect(isDateColumn({ ...formula, type: 'created' } as never)).toBe(true);
    expect(isDateColumn(formula, f(['2026-12-01', undefined, '2026-12-02T10:00']))).toBe(true);
    expect(isDateColumn(formula, f(['2026-12-01', 4]))).toBe(false);
    expect(isDateColumn(formula, f([]))).toBe(false);
    // The view keeps its date column, and a copy of the view does too.
    const id = addView(d.tree, d.db, 'Calendar');
    saveView(d.tree, d.db, { ...viewIn(viewsOf(d.tree, d.db), id), kind: 'calendar', date: d.due });
    expect(viewIn(viewsOf(d.tree, d.db), id)).toMatchObject({ kind: 'calendar', date: d.due });
    addView(d.tree, d.db, 'Copy', viewIn(viewsOf(d.tree, d.db), id));
    expect(viewsOf(d.tree, d.db).at(-1)).toMatchObject({ kind: 'calendar', date: d.due });
    saveView(d.tree, d.db, { ...viewIn(viewsOf(d.tree, d.db), id), kind: 'list' });
    expect(viewIn(viewsOf(d.tree, d.db), id).kind).toBe('list');
  });

  it('changes only the date when an entry moves to another day, keeping its time, and takes it away under No date', () => {
    const d = meetings();
    const col = d.c(d.when);
    const row = (t: string) => d.rows().find((r) => r.note.title === t)!;
    const day = (t: string) => row(t).values.get(d.when);
    moveToDay(d.tree, row('Dentist'), col, '2026-12-22');
    expect(day('Dentist')).toBe('2026-12-22');
    expect(row('Dentist').values.get(d.kind)).toBe(d.work); // its other values stay
    moveToDay(d.tree, row('Fly'), col, '2026-12-21');
    expect(day('Fly')).toBe('2026-12-21T09:30');
    moveToDay(d.tree, row('Someday'), col, '2027-01-04');
    expect(day('Someday')).toBe('2027-01-04');
    moveToDay(d.tree, row('Book club'), col, '');
    expect(day('Book club')).toBeUndefined();
    const { byDay, undated } = placeByDay(d.rows(), col, cal, d.cols);
    expect(titles(byDay.get('2026-12-22')!)).toEqual(['Dentist']);
    expect(titles(undated)).toEqual(['Book club', 'Later']);
    // A computed date can't be moved.
    moveToDay(d.tree, row('Call Mum'), { ...col, type: 'created' } as never, '2027-02-01');
    expect(day('Call Mum')).toBe('2026-12-18');
  });
});

describe('hidden board columns and gallery groups', () => {
  const setup = () => {
    const tree = new Y.Doc();
    const db = createNote(tree, '', 'Books', 'database');
    const status = addColumn(tree, db, 'choice', 'Status');
    const [todo, done] = ['To read', 'Done'].map((n) => addOption(tree, db, status, n));
    const row = createNote(tree, db, 'Salt Roads');
    const cols = () => columnsOf(tree, db);
    setValue(tree, row, cols()[0], todo);
    const id = addView(tree, db, 'Shelf');
    const view = () => viewIn(viewsOf(tree, db), id);
    const set = (v: Partial<View>) => saveView(tree, db, { ...view(), ...v });
    const shown = () => { const { by, groups } = splitOf(rowsOf(readTree(tree), tree, db, cols()), cols(), view()); return shownGroups(groups, by!.id, view()).map((g) => g.label); };
    return { tree, db, status, todo, done, row, cols, view, set, shown };
  };
  it('hides them in one view, keeps their rows, and shows them again', () => {
    const d = setup();
    d.set({ kind: 'board' });
    expect(d.shown()).toEqual(['To read', 'Done', 'No value']);
    hideGroups(d.tree, d.db, d.view(), d.status, [d.todo, ''], true);
    expect(d.shown()).toEqual(['Done']);
    expect(isPlain(d.view())).toBe(false);
    expect(rowsOf(readTree(d.tree), d.tree, d.db, d.cols())[0].values.get(d.status)).toBe(d.todo);
    const other = addView(d.tree, d.db, 'Copy', d.view());
    hideGroups(d.tree, d.db, d.view(), d.status, [d.todo], false);
    expect(d.shown()).toEqual(['To read', 'Done']);
    expect(viewIn(viewsOf(d.tree, d.db), other).off).toEqual({ [d.status]: [d.todo, ''] }); // a duplicate has its own
    addOption(d.tree, d.db, d.status, 'Reading'); // one added since is shown
    expect(d.shown()).toEqual(['To read', 'Done', 'Reading']);
  });
  it('leaves out a board’s empty columns until they have a card', () => {
    const d = setup();
    d.set({ kind: 'board', noEmpty: true });
    expect(d.shown()).toEqual(['To read']);
    setValue(d.tree, d.row, d.cols()[0], d.done);
    expect(d.shown()).toEqual(['Done']);
  });
  it('hides a gallery’s groups, remembered for each column it’s grouped by', () => {
    const d = setup();
    const other = addColumn(d.tree, d.db, 'checkbox', 'Lent');
    d.set({ kind: 'gallery', group: d.status });
    hideGroups(d.tree, d.db, d.view(), d.status, [d.todo], true);
    expect(d.shown()).toEqual([]);
    d.set({ group: other });
    expect(d.shown()).toEqual(['Not checked']);
    d.set({ group: d.status });
    expect(d.shown()).toEqual([]);
  });
  it('reads a view saved before there was hiding', () => {
    const d = setup();
    expect(d.view()).toMatchObject({ off: {}, noEmpty: false });
  });
});

describe('hidden columns', () => {
  it('hides columns in one view only, and shows them again', () => {
    const tree = new Y.Doc();
    const db = createNote(tree, '', 'Books', 'database');
    const [a, b] = ['A', 'B'].map((n) => addColumn(tree, db, 'text', n));
    hideColumn(tree, db, viewIn(viewsOf(tree, db), ''), b, true); // the plain table, saved by hiding
    const other = addView(tree, db, 'Other');
    const cols = columnsOf(tree, db);
    expect(tableColumns(cols, viewIn(viewsOf(tree, db), DEFAULT_VIEW)).map((c) => c.id)).toEqual([a]);
    expect(tableColumns(cols, viewIn(viewsOf(tree, db), other)).map((c) => c.id)).toEqual([a, b]);
    hideColumn(tree, db, viewIn(viewsOf(tree, db), DEFAULT_VIEW), b, false);
    expect(tableColumns(cols, viewIn(viewsOf(tree, db), DEFAULT_VIEW)).map((c) => c.id)).toEqual([a, b]);
  });
});

describe('the order of a table view\'s columns', () => {
  it('is its own: other views and the rows\' pages keep theirs', () => {
    const tree = new Y.Doc();
    const db = createNote(tree, '', 'Books', 'database');
    const [a, b, c] = ['A', 'B', 'C'].map((n) => addColumn(tree, db, 'text', n));
    const view = (id: string) => viewIn(viewsOf(tree, db), id);
    hideColumn(tree, db, view(DEFAULT_VIEW), b, true);
    const other = addView(tree, db, 'Other');
    const ids = (id: string) => tableColumns(columnsOf(tree, db), view(id)).map((x) => x.id);
    moveInView(tree, db, view(DEFAULT_VIEW), columnsOf(tree, db), c, a, false);
    expect(ids(DEFAULT_VIEW)).toEqual([c, a]);
    expect(ids(other)).toEqual([a, b, c]);
    expect(propertiesOf(tree, db).shown.map((x) => x.id)).toEqual([a, b, c]);
    hideColumn(tree, db, view(DEFAULT_VIEW), b, false); // keeps the order, and the place it had in it
    expect(ids(DEFAULT_VIEW)).toEqual([c, a, b]);
    const copy = addView(tree, db, 'Copy', view(DEFAULT_VIEW));
    expect(ids(copy)).toEqual([c, a, b]);
    const d = addColumn(tree, db, 'text', 'D'); // a new one comes last, a duplicate beside what it copies
    const c2 = duplicateColumn(tree, db, c);
    expect(ids(DEFAULT_VIEW)).toEqual([c, c2, a, b, d]);
    expect(ids(other)).toEqual([a, b, c, c2, d]);
  });
});
