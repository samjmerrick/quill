// Views of a database: saved filters, sorting and grouping. A view is one flat key on the database's Y.Map,
//   w:<view> = JSON { name, n, f: [{ c, op, v }], fa, fg: [{ a, f: [{ c, op, v }] }], s: [{ c, d }], g, k, b, p, d, x, o, h, e }
// so two devices adding or changing different views never overwrite each other (the same view changed on both keeps the
// later change, as for a column). `c` is a column id, or NAME for the row's title; `fa` is true when rows need to match
// any of the filters rather than all (a view saved before there was a choice has none, so it's still all), and `fg` are
// groups of filters, each matching all or (`a`) any of its own; `d` is true for descending; `g` is
// the column rows are grouped by. `k` is how the view is laid out (a table, a board or a gallery), `b` the choice column a
// board has its columns from, `p` the columns shown on a board's, gallery's or list's cards, and `d` the date column a
// calendar places entries by, `x` the columns a table hides, and `o` the order it
// has its columns in, once they're dragged. `h` is what a board or gallery hides, as { <column>: [<group>] } for each column
// it has been grouped by ('' for no value), and `e` is true when a board leaves out its empty columns. A view only changes what's
// shown (and, dragging a card to another board column or a calendar entry to another day, the one value of that card):
// rows are never added or removed.
import type * as Y from 'yjs';
import { newId, notesOf, type Entry } from './notes';
import { calcKind, setValue, show, type Column, type Row, type Value } from './databases';

export const NAME = 'name';
export const DEFAULT_VIEW = 'default';

export const OPS = ['contains', 'not_contains', 'is', 'is_not', 'eq', 'ne', 'gt', 'lt', 'ge', 'le', 'before', 'after', 'empty', 'filled', 'checked', 'unchecked'] as const;
export type Op = (typeof OPS)[number];
export const OP_LABEL: Record<Op, string> = {
  contains: 'contains', not_contains: 'does not contain', is: 'is', is_not: 'is not', eq: '=', ne: '≠', gt: '>', lt: '<', ge: '≥', le: '≤',
  before: 'is before', after: 'is after', empty: 'is empty', filled: 'is not empty', checked: 'is checked', unchecked: 'is not checked',
};
/** How a column is filtered, sorted and grouped. */
export type Kind = 'text' | 'number' | 'date' | 'choice' | 'multi' | 'checkbox' | 'relation' | 'formula';
export function kindOf(col: Column | undefined): Kind {
  switch (col?.type) {
    case 'number': return 'number';
    case 'date': case 'created': case 'edited': return 'date';
    case 'choice': return 'choice';
    case 'multi': return 'multi';
    case 'checkbox': return 'checkbox';
    case 'relation': return 'relation';
    case 'rollup': return calcKind(col.fn);
    case 'formula': return 'formula';
    default: return 'text'; // the name, text, URL, email and phone
  }
}
/** The operators a kind of column can be filtered by; the first is the one used when a filter is added. */
export const opsFor = (kind: Kind): Op[] => {
  switch (kind) {
    case 'number': return ['eq', 'ne', 'gt', 'lt', 'ge', 'le', 'empty', 'filled'];
    case 'date': return ['is', 'before', 'after', 'empty', 'filled'];
    case 'choice': return ['is', 'is_not', 'empty', 'filled'];
    case 'multi': case 'relation': return ['contains', 'not_contains', 'empty', 'filled'];
    case 'checkbox': return ['unchecked', 'checked'];
    case 'formula': return ['contains', 'not_contains', 'is', 'eq', 'ne', 'gt', 'lt', 'ge', 'le', 'checked', 'unchecked', 'empty', 'filled'];
    default: return ['contains', 'not_contains', 'is', 'empty', 'filled'];
  }
};
/** Whether an operator needs a value to compare with. */
export const needsValue = (op: Op) => !['empty', 'filled', 'checked', 'unchecked'].includes(op);

export interface Filter { c: string; op: Op; v: string }
/** Filters matched together: all of them, or any. */
export interface FilterGroup { any: boolean; filters: Filter[] }
export interface Sort { c: string; d: boolean }
export const LAYOUTS = ['table', 'board', 'gallery', 'calendar', 'list'] as const;
export type Layout = (typeof LAYOUTS)[number];
export const LAYOUT_LABEL: Record<Layout, string> = { table: 'Table', board: 'Board', gallery: 'Gallery', calendar: 'Calendar', list: 'List' };
/** `by`: the board's column ('' for the first choice column); `fields`: the columns shown on cards (null for the first few);
 *  `date`: the calendar's date column ('' or missing for the first one). */
/** `any`: rows match any of the filters and groups rather than all. */
/** `hidden`: the columns a table leaves out (a row's page has its own); `order`: the ids of all its columns in its own
 *  order (empty or missing until they're dragged: the database's; a column added since comes last). */
/** `off`: the board columns or gallery groups left out, by the column they're from; `noEmpty`: a board's empty columns are too. */
export interface View { id: string; name: string; filters: Filter[]; any: boolean; groups: FilterGroup[]; sorts: Sort[]; group: string; kind: Layout; by: string; fields: string[] | null; date?: string; hidden?: string[]; order?: string[]; off?: Record<string, string[]>; noEmpty?: boolean }
export interface Group { key: string; label: string; rows: Row[] }

const parse = (v: unknown): Record<string, unknown> | null => {
  if (typeof v !== 'string') return null;
  try { const o = JSON.parse(v); return o && typeof o === 'object' ? o : null; } catch { return null; }
};
const isOp = (o: unknown): o is Op => (OPS as readonly unknown[]).includes(o);
const entry = (tree: Y.Doc, id: string): Entry | undefined => notesOf(tree).get(id);

const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const toFilters = (x: unknown): Filter[] => list(x).flatMap((f) => { const y = f as Partial<Filter>; return y && typeof y.c === 'string' && isOp(y.op) ? [{ c: y.c, op: y.op, v: String(y.v ?? '') }] : []; });

const toOff = (x: unknown): Record<string, string[]> => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.entries(x).map(([c, ks]) => [c, list(ks).filter((k): k is string => typeof k === 'string')])) : {});

function toView(id: string, o: Record<string, unknown>): View {
  return {
    id, name: String(o.name ?? ''),
    filters: toFilters(o.f),
    any: o.fa === true,
    groups: list(o.fg).flatMap((g) => (g && typeof g === 'object' ? [{ any: (g as { a?: unknown }).a === true, filters: toFilters((g as { f?: unknown }).f) }] : [])),
    sorts: list(o.s).flatMap((s) => { const x = s as Partial<Sort>; return x && typeof x.c === 'string' ? [{ c: x.c, d: x.d === true }] : []; }),
    group: typeof o.g === 'string' ? o.g : '',
    kind: (LAYOUTS as readonly unknown[]).includes(o.k) ? (o.k as Layout) : 'table',
    by: typeof o.b === 'string' ? o.b : '',
    fields: Array.isArray(o.p) ? o.p.filter((x): x is string => typeof x === 'string') : null,
    date: typeof o.d === 'string' ? o.d : '',
    hidden: Array.isArray(o.x) ? o.x.filter((x): x is string => typeof x === 'string') : [],
    order: Array.isArray(o.o) ? o.o.filter((x): x is string => typeof x === 'string') : [],
    off: toOff(o.h),
    noEmpty: o.e === true,
  };
}

/** A database's saved views in the order they were made. */
export function viewsOf(tree: Y.Doc, db: string): View[] {
  const out: Array<View & { n: number }> = [];
  entry(tree, db)?.forEach((v, k) => {
    const o = k.startsWith('w:') ? parse(v) : null;
    if (o) out.push({ ...toView(k.slice(2), o), n: Number(o.n) || 0 });
  });
  return out.sort((a, b) => a.n - b.n || a.id.localeCompare(b.id)).map(({ n: _n, ...v }) => v);
}

/** The view to show: the saved one, or the plain table when it hasn't been saved (or was deleted). */
export function viewIn(views: View[], id: string): View {
  return views.find((v) => v.id === id) ?? views.find((v) => v.id === DEFAULT_VIEW) ?? views[0] ?? { id: DEFAULT_VIEW, name: 'Table', filters: [], any: false, groups: [], sorts: [], group: '', kind: 'table', by: '', fields: null };
}

// ---------- changes ----------

const orderOf = (m: Entry | undefined) => {
  let last = 0;
  m?.forEach((v, k) => { if (k.startsWith('w:')) last = Math.max(last, Number(parse(v)?.n) || 0); });
  return Math.max(Date.now(), last + 1);
};

const anyOff = (v: View) => Object.values(v.off ?? {}).some((ks) => ks.length > 0);

/** Saves a view's settings, creating it if need be. The plain table is saved under a fixed id, so it's made once however many devices change it. */
export function saveView(tree: Y.Doc, db: string, v: View) {
  const m = entry(tree, db);
  if (!m) return;
  const cur = parse(m.get(`w:${v.id}`));
  m.set(`w:${v.id}`, JSON.stringify({ n: cur ? cur.n : v.id === DEFAULT_VIEW ? 0 : orderOf(m), name: v.name, f: v.filters, ...filterKeys(v), s: v.sorts, g: v.group, k: v.kind, b: v.by, p: v.fields ?? undefined, d: v.date || undefined, x: v.hidden?.length ? v.hidden : undefined, o: v.order?.length ? v.order : undefined, h: anyOff(v) ? v.off : undefined, e: v.noEmpty || undefined }));
}

export function addView(tree: Y.Doc, db: string, name: string, from?: View): string {
  const id = newId().slice(0, 8);
  saveView(tree, db, { id, name, filters: from?.filters ?? [], any: from?.any ?? false, groups: from?.groups ?? [], sorts: from?.sorts ?? [], group: from?.group ?? '', kind: from?.kind ?? 'table', by: from?.by ?? '', fields: from?.fields ?? null, date: from?.date ?? '', hidden: from?.hidden ?? [], order: from?.order ?? [], off: from?.off ?? {}, noEmpty: from?.noEmpty ?? false });
  return id;
}

export function removeView(tree: Y.Doc, db: string, id: string) { entry(tree, db)?.delete(`w:${id}`); }

// ---------- applying ----------

const colOf = (cols: Column[], id: string) => cols.find((c) => c.id === id);
const nameOf = (r: Row) => r.note.title.trim();

/** A row's value in a filter or sort column: its title for NAME, undefined when empty. */
function valueAt(r: Row, id: string): Value | undefined {
  if (id === NAME) return nameOf(r) || undefined;
  return r.values.get(id);
}

function matches(r: Row, f: Filter, cols: Column[]): boolean {
  const col = f.c === NAME ? undefined : colOf(cols, f.c);
  if (f.c !== NAME && !col) return true; // the column was removed: the filter does nothing
  const kind = kindOf(col);
  const v = valueAt(r, f.c);
  const empty = v === undefined || (Array.isArray(v) && !v.length);
  switch (f.op) {
    case 'empty': return empty;
    case 'filled': return !empty;
    case 'checked': return v === true;
    case 'unchecked': return v !== true;
  }
  if (['eq', 'ne', 'gt', 'lt', 'ge', 'le'].includes(f.op)) {
    if (f.v.trim() === '' || Number.isNaN(Number(f.v))) return true; // nothing to compare with yet
    if (typeof v !== 'number') return f.op === 'ne';
    const x = Number(f.v);
    return f.op === 'eq' ? v === x : f.op === 'ne' ? v !== x : f.op === 'gt' ? v > x : f.op === 'lt' ? v < x : f.op === 'ge' ? v >= x : v <= x;
  }
  if (kind === 'date') {
    if (f.v === '') return true;
    const d = dayOf(v);
    if (!d) return false;
    return f.op === 'is' ? d === f.v : f.op === 'before' ? d < f.v : d > f.v;
  }
  if (kind === 'choice' || kind === 'multi') {
    if (f.v === '') return true;
    const has = [v].flat().includes(f.v);
    return f.op === 'is_not' || f.op === 'not_contains' ? !has : has;
  }
  // Text, names, linked rows' names and formulas' results, ignoring case.
  const text = (col && v !== undefined && typeof v !== 'boolean' ? show(col, v) : String(v ?? '')).toLowerCase();
  const q = f.v.toLowerCase();
  if (f.op === 'is') return text === q;
  if (f.op === 'not_contains') return !text.includes(q);
  return text.includes(q);
}

/** Whether a filter does anything yet: its column is there and it has a value to compare with, if it needs one. An
 *  unfinished filter is left out, so it doesn't hide every row (or, matching any, show every row). */
function active(f: Filter, cols: Column[]): boolean {
  if (f.c !== NAME && !colOf(cols, f.c)) return false;
  if (!needsValue(f.op)) return true;
  if (f.v.trim() === '') return false;
  return !['eq', 'ne', 'gt', 'lt', 'ge', 'le'].includes(f.op) || !Number.isNaN(Number(f.v));
}

/** Whether a row passes a view's filters: all (or any) of its filters and groups, each group all (or any) of its own. */
export function passes(r: Row, v: Pick<View, 'filters' | 'any' | 'groups'>, cols: Column[]): boolean {
  const tests: Array<() => boolean> = v.filters.filter((f) => active(f, cols)).map((f) => () => matches(r, f, cols));
  for (const g of v.groups) {
    const fs = g.filters.filter((f) => active(f, cols));
    if (fs.length) tests.push(() => (g.any ? fs.some((f) => matches(r, f, cols)) : fs.every((f) => matches(r, f, cols))));
  }
  if (!tests.length) return true;
  return v.any ? tests.some((t) => t()) : tests.every((t) => t());
}

/** How many filters a view has, in groups too. */
export const filterCount = (v: View) => v.filters.length + v.groups.reduce((n, g) => n + g.filters.length, 0);

/** The keys a view's any/all choice and filter groups are saved under; nothing when they aren't used, so a view saved
 *  before they existed reads the same. */
function filterKeys(v: View) {
  return {
    fa: v.any || undefined,
    fg: v.groups.length ? v.groups.map((g) => ({ a: g.any || undefined, f: g.filters })) : undefined,
  };
}

function compare(a: Row, b: Row, s: Sort, cols: Column[]): number {
  const col = s.c === NAME ? undefined : colOf(cols, s.c);
  const x = valueAt(a, s.c);
  const y = valueAt(b, s.c);
  const ex = x === undefined;
  const ey = y === undefined;
  if (ex || ey) return ex && ey ? 0 : ex ? 1 : -1; // what's empty is last, whichever way it's sorted
  let r: number;
  if (typeof x === 'number' && typeof y === 'number') r = x - y;
  else if (typeof x === 'boolean' && typeof y === 'boolean') r = Number(y) - Number(x);
  else if (col?.type === 'choice') r = col.options.findIndex((o) => o.id === x) - col.options.findIndex((o) => o.id === y);
  else if (col) r = show(col, x).localeCompare(show(col, y), undefined, { numeric: true, sensitivity: 'base' });
  else r = String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' });
  return s.d ? -r : r;
}

/** The groups a row is in when grouped by a column: one per option or linked row, a day for times. */
function groupKeys(col: Column, v: Value | undefined): string[] {
  if (v === undefined || (Array.isArray(v) && !v.length)) return [''];
  if (col.type === 'created' || col.type === 'edited') return [dayOf(v) ?? ''];
  return [v].flat().map(String);
}

function groupLabel(col: Column, k: string): string {
  if (k === '') return col.type === 'checkbox' ? 'Not checked' : 'No value';
  if (col.type === 'checkbox') return 'Checked';
  if (col.type === 'choice' || col.type === 'multi' || col.type === 'relation' || col.type === 'files') return show(col, [k]);
  if (col.type === 'created' || col.type === 'edited') { const [y, m, d] = k.split('-').map(Number); return show(col, new Date(y, m - 1, d).getTime()); }
  if (k === 'true' || k === 'false') return k === 'true' ? 'Yes' : 'No';
  return k;
}

/** The rows a view shows, filtered, sorted and split into groups (one unlabelled group when it doesn't group). */
export function arrange(rows: Row[], cols: Column[], view: View, keep = ''): Group[] {
  const sorts = view.sorts.filter((s) => s.c === NAME || colOf(cols, s.c));
  let list = rows.filter((r) => r.note.id === keep || passes(r, view, cols));
  if (sorts.length) list = list.map((r, i) => [r, i] as const).sort(([a, i], [b, j]) => { for (const s of sorts) { const c = compare(a, b, s, cols); if (c) return c; } return i - j; }).map(([r]) => r);
  const gc = colOf(cols, view.group);
  if (!gc) return [{ key: '', label: '', rows: list }];
  const buckets = new Map<string, Row[]>();
  for (const r of list) {
    for (const k of groupKeys(gc, r.values.get(gc.id))) buckets.set(k, [...(buckets.get(k) ?? []), r]);
  }
  const label = (k: string) => groupLabel(gc, k);
  const order = (k: string) => (gc.type === 'choice' || gc.type === 'multi' ? gc.options.findIndex((o) => o.id === k) : 0);
  const keys = [...buckets.keys()].filter((k) => k !== '');
  const numeric = keys.every((k) => k.trim() !== '' && !Number.isNaN(Number(k)));
  keys.sort((a, b) => order(a) - order(b) || (gc.type === 'created' || gc.type === 'edited' ? a.localeCompare(b) : numeric ? Number(a) - Number(b) : label(a).localeCompare(label(b), undefined, { numeric: true })));
  if (buckets.has('')) keys.push('');
  return keys.map((k) => ({ key: k, label: label(k), rows: buckets.get(k)! }));
}

/** Every column in a table view's own order, those it hides too. */
export function viewColumns(cols: Column[], view: View): Column[] {
  if (!view.order?.length) return cols;
  const at = new Map(view.order.map((id, i) => [id, i]));
  return cols.map((c, i) => ({ c, n: at.get(c.id) ?? at.size + i })).sort((a, b) => a.n - b.n).map((x) => x.c);
}

/** The columns a table view shows, in its order: all but those it hides. */
export const tableColumns = (cols: Column[], view: View) => viewColumns(cols, view).filter((c) => !view.hidden?.includes(c.id));

/** Puts a column just before or after another in one table view; other views and rows' pages keep their order. */
export function moveInView(tree: Y.Doc, db: string, view: View, cols: Column[], id: string, target: string, after: boolean) {
  const all = viewColumns(cols, view).map((c) => c.id);
  if (id === target || !all.includes(id) || !all.includes(target)) return;
  const order = all.filter((x) => x !== id);
  order.splice(order.indexOf(target) + (after ? 1 : 0), 0, id);
  saveView(tree, db, { ...view, order });
}

/** Hides a column in a view, or shows it again. */
export function hideColumn(tree: Y.Doc, db: string, view: View, col: string, hide: boolean) {
  const hidden = (view.hidden ?? []).filter((x) => x !== col);
  saveView(tree, db, { ...view, hidden: hide ? [...hidden, col] : hidden });
}

/** Whether a view changes what's shown. */
export const isPlain = (v: View) => !filterCount(v) && !v.sorts.length && !v.group && !v.hidden?.length && !anyOff(v) && !v.noEmpty;

// ---------- boards and galleries ----------

/** The choice column a board has its columns from: the one chosen if it's still there, else the first. */
export function boardColumn(cols: Column[], view: View): Column | undefined {
  const choices = cols.filter((c) => c.type === 'choice');
  return choices.find((c) => c.id === view.by) ?? choices[0];
}


/** A board's columns: one for each option of the column (also when no row has it), then the rows without a value. */
export function lanes(rows: Row[], col: Column, view: View, cols: Column[], keep = ''): Group[] {
  const rest = arrange(rows, cols, { ...view, group: '' }, keep)[0].rows;
  const of = (k: string) => rest.filter((r) => (r.values.get(col.id) ?? '') === k);
  return [...col.options.map((o) => ({ key: o.id, label: o.name || 'Untitled', rows: of(o.id) })), { key: '', label: 'No value', rows: of('') }];
}

/** What a board or a gallery is split into, and the column that does it: a board's columns, a gallery's groups, the
 *  hidden ones too. No column when a gallery isn't grouped, or a board has no choice column. */
export function splitOf(rows: Row[], cols: Column[], view: View): { by?: Column; groups: Group[] } {
  const by = view.kind === 'board' ? boardColumn(cols, view) : colOf(cols, view.group);
  if (!by) return { groups: [] };
  return { by, groups: view.kind === 'board' ? lanes(rows, by, view, cols) : arrange(rows, cols, view) };
}

/** Whether a view hides a board column or a gallery group. */
export const isOff = (view: View, col: string, key: string) => !!view.off?.[col]?.includes(key);

/** The board columns or gallery groups a view shows: all but those hidden and, if a board leaves them out, the empty ones. */
export const shownGroups = (groups: Group[], col: string, view: View) =>
  groups.filter((g) => !isOff(view, col, g.key) && !(view.kind === 'board' && view.noEmpty && !g.rows.length));

/** Hides board columns or gallery groups in a view, or shows them again. Their rows aren't changed. */
export function hideGroups(tree: Y.Doc, db: string, view: View, col: string, keys: string[], hide: boolean) {
  const rest = (view.off?.[col] ?? []).filter((k) => !keys.includes(k));
  saveView(tree, db, { ...view, off: { ...view.off, [col]: hide ? [...rest, ...keys] : rest } });
}

/** The columns shown on a card: those chosen, or the first few; never the board's own column, which the lane says. */
export function cardFields(cols: Column[], view: View, skip = ''): Column[] {
  const chosen = view.fields ? view.fields.flatMap((id) => cols.filter((c) => c.id === id)) : cols.slice(0, 3);
  return chosen.filter((c) => c.id !== skip);
}

/** Moves a card to another board column: its one value changes, nothing else. */
export function moveCard(tree: Y.Doc, row: string, col: Column, to: string) { setValue(tree, row, col, to || undefined); }

// ---------- calendars ----------
// Days are local calendar days written YYYY-MM-DD, the form a date column stores, so a day never shifts with the time zone.

const pad = (n: number) => String(n).padStart(2, '0');
/** A day's key from a year, a month (0-11, may overflow) and a day (may overflow). */
const keyOf = (y: number, m: number, d: number) => { const t = new Date(Date.UTC(y, m, d)); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`; };
const partsOf = (day: string) => day.split('-').map(Number) as [number, number, number];
/** The day a number of days after (or before) another. */
export const addDays = (day: string, n: number) => { const [y, m, d] = partsOf(day); return keyOf(y, m - 1, d + n); };
/** The same day of the month a number of months later (the month's last day when it's shorter). */
export function addMonths(day: string, n: number) {
  const [y, m, d] = partsOf(day);
  const last = Number(keyOf(y, m - 1 + n + 1, 0).slice(8));
  return keyOf(y, m - 1 + n, Math.min(d, last));
}
/** Today on this device, as a day. */
export const today = (now = new Date()) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
/** 0 for Monday to 6 for Sunday. */
const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
/** The seven days, Monday to Sunday, of the week a day is in. */
export const weekOf = (day: string) => { const mon = addDays(day, -weekday(day)); return [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(mon, i)); };
/** A month as whole weeks, Monday first: from the week its first day is in to the week its last day is in (four to six weeks). */
export function monthGrid(month: string): string[][] {
  const [y, m] = partsOf(month);
  const last = keyOf(y, m, 0);
  const weeks: string[][] = [];
  for (let d = weekOf(keyOf(y, m - 1, 1))[0]; d <= last; d = addDays(d, 7)) weeks.push(weekOf(d));
  return weeks;
}
/** Whether a day is in the month (given by any of its days). */
export const inMonth = (day: string, month: string) => day.slice(0, 7) === month.slice(0, 7);

/** The day a value falls on: a date (with or without a time after it) or a time in milliseconds; undefined for anything else. */
export function dayOf(v: Value | undefined): string | undefined {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? today(new Date(v)) : undefined;
  if (typeof v !== 'string') return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(v);
  return m && keyOf(+m[1], +m[2] - 1, +m[3]) === `${m[1]}-${m[2]}-${m[3]}` ? `${m[1]}-${m[2]}-${m[3]}` : undefined;
}

/** Column types whose values are always dates: a date column, and times kept by Quill itself if a database has them. */
const DATE_TYPES: readonly string[] = ['date', 'created', 'edited', 'created_time', 'edited_time'];
/** Column types whose values are never dates. Any other (a computed column such as a formula) is a date column when every value it has is a date written out. */
const NOT_DATES: readonly string[] = ['text', 'number', 'choice', 'multi', 'checkbox', 'url', 'email', 'phone', 'files', 'relation'];
/** Whether a column's values are dates, so a calendar can place entries by it. */
export function isDateColumn(col: Column, rows: Row[] = []): boolean {
  if (DATE_TYPES.includes(col.type)) return true;
  if (NOT_DATES.includes(col.type)) return false;
  const vs = rows.map((r) => r.values.get(col.id)).filter((v) => v !== undefined);
  return vs.length > 0 && vs.every((v) => typeof v === 'string' && dayOf(v) !== undefined); // a number is a number, not a time
}
/** Whether moving an entry to another day can change the column (computed dates can't be). */
export const canMoveDate = (col: Column) => col.type === 'date';

/** The column a calendar places entries by: the one chosen if it still has dates, else the first that has. */
export function calendarColumn(cols: Column[], view: View, rows: Row[] = []): Column | undefined {
  const dates = cols.filter((c) => isDateColumn(c, rows));
  return dates.find((c) => c.id === view.date) ?? dates[0];
}

export interface Days { byDay: Map<string, Row[]>; undated: Row[] }

/** A calendar's entries: those the view shows (filtered and sorted), by the day of their date, and those with no date. */
export function placeByDay(rows: Row[], col: Column, view: View, cols: Column[], keep = ''): Days {
  const byDay = new Map<string, Row[]>();
  const undated: Row[] = [];
  for (const r of arrange(rows, cols, { ...view, group: '' }, keep)[0].rows) {
    const d = dayOf(r.values.get(col.id));
    if (d) byDay.set(d, [...(byDay.get(d) ?? []), r]); else undated.push(r);
  }
  return { byDay, undated };
}

/** Moves an entry to another day: its date changes (keeping a time after it, if it has one), nothing else. '' takes the date away. */
export function moveToDay(tree: Y.Doc, row: Row, col: Column, day: string) {
  if (!canMoveDate(col)) return;
  const cur = row.values.get(col.id);
  const rest = typeof cur === 'string' && dayOf(cur) ? cur.slice(10) : '';
  setValue(tree, row.note.id, col, day ? day + rest : undefined);
}
