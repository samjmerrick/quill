// Databases. A database is a note of kind 'database' (notes.ts); its rows are the notes inside it, so a row
// is a page with its own text, and trashing, restoring and syncing work as they do for any note.
//
// Everything lives in the page tree's Y.Maps as flat keys, so two devices changing different things never overwrite
// each other (a nested Y.Map created on two devices at once would lose one side):
//   on the database:  c:<col>        = JSON { name, type, n, w, ic, … } a column (n orders them, w is its width, ic its icon; the
//                                                                     rest are a relation's, rollup's or formula's settings)
//                     namew          = the row name column's width
//                     o:<col>:<opt>  = JSON { name, n, c }              a choice's option (c: its colour, OPTION_COLOURS)
//                     pn:<col>       = a number                         its place on a row's page, once dragged there (else n)
//                     ph:<col>       = true                             left out of a row's page until its list is expanded
//                     tpl            = the entry template new rows start from (none: an empty row)
//   on a row:         v:<col>        = the value (text, number, 'YYYY-MM-DD', an option id, or true)
//                     m:<col>:<opt>  = true                             an option picked in a multiple choice column
//                     r:<col>:<row>  = true                             a link to another row, in a relation column
//                     f:<col>:<file> = JSON { name, type, size, n }    a file in a Files column (files.ts)
//                     template       = true                             an entry template, not a row (hidden from views)
//                     pos            = a number                         its place, once rows are dragged into order
//                                                                       (those without one follow, oldest first)
// Removing a column or option deletes its key; values left behind are ignored. A row's name is its note title.
//
// Relations are two-way but stored once. The column made first (`c:<col>` = { type: 'relation', db, pair }) holds the
// links, as r:<col>:<row> keys on its own rows; the matching column in the other database ({ …, back: true }) holds
// nothing: its values are read from those keys. So the two sides can't disagree, whatever devices do at once or
// offline. Linking from either side writes the same key; two devices linking different rows write different keys.
//
// Computed values are never stored: created and edited times are the row note's `created` and `updated` (typing in a
// row's text moves `updated` on at most every 20 seconds, see session.ts), and rollups and formulas are worked out
// whenever rows are read.
import * as Y from 'yjs';
import { asText, dateText, evaluate, FormulaError, type FValue } from './formula';
import { REF, type FileMeta } from './files';
import { byCreated, copyText, newId, notesOf, readTree, str, type Entry, type Note, type Tree } from './notes';
import { POS } from './page-keys';

export const COLUMN_TYPES = ['text', 'number', 'date', 'choice', 'multi', 'checkbox', 'url', 'email', 'phone', 'files', 'created', 'edited', 'relation', 'rollup', 'formula'] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];
export const TYPE_LABEL: Record<ColumnType, string> = {
  text: 'Text', number: 'Number', date: 'Date', choice: 'Choice', multi: 'Multiple choice', checkbox: 'Checkbox',
  url: 'URL', email: 'Email', phone: 'Phone', files: 'Files', created: 'Created time', edited: 'Edited time',
  relation: 'Relation', rollup: 'Rollup', formula: 'Formula',
};
/** Worked out, not typed in. */
export const isComputed = (t: ColumnType) => t === 'created' || t === 'edited' || t === 'rollup' || t === 'formula';

export const CALCS = ['count', 'count_values', 'sum', 'average', 'min', 'max', 'earliest', 'latest', 'show'] as const;
export type Calc = (typeof CALCS)[number];
export const CALC_LABEL: Record<Calc, string> = {
  count: 'Count', count_values: 'Count not empty', sum: 'Sum', average: 'Average', min: 'Min', max: 'Max', earliest: 'Earliest', latest: 'Latest', show: 'Show values',
};
/** The field of related rows a rollup reads when it's their names. */
export const ROW_NAME = 'name';

/** The colours an option can have: the editor's text colours (rich-blocks.ts) and the accent blue. */
export const OPTION_COLOURS = ['grey', 'red', 'orange', 'yellow', 'green', 'blue', 'violet'] as const;
export type OptionColour = (typeof OPTION_COLOURS)[number];
const isColour = (c: unknown): c is OptionColour => (OPTION_COLOURS as readonly unknown[]).includes(c);
/** An option made before options had colours has one picked from its id, so it keeps it. */
const colourFromId = (id: string) => OPTION_COLOURS[[...id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % OPTION_COLOURS.length];

export interface Option { id: string; name: string; colour: OptionColour }
export interface Column {
  id: string; name: string; type: ColumnType; options: Option[]; width: number; // 0 until resized, then the screen's default is used
  /** A relation: the database it links to, the matching column there, and whether this is the side read from the other. */
  target?: string; pair?: string; back?: boolean;
  /** A relation: a linked row's name. */
  label?: (row: string) => string;
  /** A rollup: the relation it reads through, the field of the related rows (ROW_NAME for their names) and what it shows. */
  rel?: string; of?: string; fn?: Calc;
  /** A formula. */
  formula?: string;
  /** Its own icon, chosen in place of its type's (setColumnIcon). */
  icon?: string;
}
export const MIN_WIDTH = 80;
/** Created and edited times are milliseconds; a relation's value is the linked rows' ids; a Files cell's is its
 *  files as `<file id>/<name>`, in the order they were added (see filesIn for the rest of what's known of them). */
export type Value = string | number | boolean | string[];
/** `errors`: why a formula has no value, by column. */
export interface Row { note: Note; values: Map<string, Value>; errors?: Map<string, string> }

const entry = (tree: Y.Doc, id: string): Entry | undefined => notesOf(tree).get(id);
const parse = (v: unknown): Record<string, unknown> | null => {
  if (typeof v !== 'string') return null;
  try { const o = JSON.parse(v); return o && typeof o === 'object' ? o : null; } catch { return null; }
};
const isType = (t: unknown): t is ColumnType => (COLUMN_TYPES as readonly unknown[]).includes(t);
const isCalc = (t: unknown): t is Calc => (CALCS as readonly unknown[]).includes(t);
const s = (v: unknown) => (typeof v === 'string' ? v : undefined);

/** A database's columns in the order they were added. A relation's matching side is left out once its other side is removed. */
export function columnsOf(tree: Y.Doc, db: string): Column[] {
  const m = entry(tree, db);
  if (!m) return [];
  const cols: Array<Column & { n: number }> = [];
  const opts = new Map<string, Array<Option & { n: number }>>();
  m.forEach((v, k) => {
    const o = parse(v);
    if (!o) return;
    if (k.startsWith('c:') && isType(o.type)) {
      const c: Column & { n: number } = { id: k.slice(2), name: String(o.name ?? ''), type: o.type, options: [], width: Number(o.w) >= MIN_WIDTH ? Number(o.w) : 0, n: Number(o.n) || 0 };
      if (o.type === 'relation') {
        c.target = s(o.db) ?? '';
        c.pair = s(o.pair) ?? '';
        if (o.back === true) c.back = true;
        c.label = (row) => { const e = entry(tree, row); return (e && str(e, 'title').trim()) || 'Untitled'; };
        // The side read from the other has nothing without it.
        if (c.back && parse(entry(tree, c.target)?.get(`c:${c.pair}`))?.type !== 'relation') return;
      }
      if (o.type === 'rollup') { c.rel = s(o.rel) ?? ''; c.of = s(o.of) ?? ROW_NAME; c.fn = isCalc(o.fn) ? o.fn : 'count'; }
      if (o.type === 'formula') c.formula = s(o.f) ?? '';
      if (typeof o.ic === 'string' && o.ic) c.icon = o.ic;
      cols.push(c);
    } else if (k.startsWith('o:')) {
      const [, col, opt] = k.split(':');
      if (col && opt) opts.set(col, [...(opts.get(col) ?? []), { id: opt, name: String(o.name ?? ''), colour: isColour(o.c) ? o.c : colourFromId(opt), n: Number(o.n) || 0 }]);
    }
  });
  for (const c of cols) c.options = (opts.get(c.id) ?? []).sort((a, b) => a.n - b.n || a.id.localeCompare(b.id)).map(({ n: _n, ...o }) => o);
  return cols.sort((a, b) => a.n - b.n || a.id.localeCompare(b.id)).map(({ n: _n, ...c }) => c);
}

/** A row's stored value in a column, or undefined when empty (or worked out: see rowsOf). */
export function valueOf(m: Entry | undefined, col: Column): Value | undefined {
  if (!m) return undefined;
  if (col.type === 'multi') {
    const picked = col.options.filter((o) => m.get(`m:${col.id}:${o.id}`) === true).map((o) => o.id);
    return picked.length ? picked : undefined;
  }
  if (col.type === 'relation' || isComputed(col.type)) return undefined;
  if (col.type === 'files') { const fs = filesIn(m, col.id); return fs.length ? fs.map((f) => `${f.id}/${f.name}`) : undefined; }
  const v = m.get(`v:${col.id}`);
  if (col.type === 'number') return typeof v === 'number' ? v : undefined;
  if (col.type === 'checkbox') return v === true ? true : undefined;
  if (col.type === 'choice') return typeof v === 'string' && col.options.some((o) => o.id === v) ? v : undefined;
  return typeof v === 'string' && v ? v : undefined;
}

// ---------- reading rows, with what's worked out ----------

/** What reading a database's rows needs, and what's worked out along the way (a rollup reads another database's rows). */
interface Ctx { t: Tree; tree: Y.Doc; depth: number; rows: Map<string, Row[]>; backs: Map<string, Map<string, string[]>>; now: Date }
const ctxOf = (t: Tree, tree: Y.Doc): Ctx => ({ t, tree, depth: 0, rows: new Map(), backs: new Map(), now: new Date() });
/** How far rollups follow rollups (and formulas that read them) into other databases. */
const DEPTH = 3;

/** Whether `id` is a row of `db` that can be linked to: there, not a template, not in the trash. */
const linkable = (t: Tree, db: string, id: string) => { const n = t.notes.get(id); return !!n && n.parent === db && !n.trashed && !n.template; };

/** The rows linked from `row` in a relation column, oldest first. */
function linksOf(c: Ctx, row: string, col: Column): string[] {
  let ids: string[];
  if (col.back) {
    // Read from the other side: the rows there whose relation links here.
    const key = `${col.target}:${col.pair}`;
    let index = c.backs.get(key);
    if (!index) {
      index = new Map();
      const prefix = `r:${col.pair}:`;
      for (const n of c.t.kids.get(col.target!) ?? []) {
        if (n.trashed || n.template) continue;
        entry(c.tree, n.id)?.forEach((v, k) => { if (v === true && k.startsWith(prefix)) { const to = k.slice(prefix.length); index!.set(to, [...(index!.get(to) ?? []), n.id]); } });
      }
      c.backs.set(key, index);
    }
    ids = index.get(row) ?? [];
  } else {
    ids = [];
    const prefix = `r:${col.id}:`;
    entry(c.tree, row)?.forEach((v, k) => { if (v === true && k.startsWith(prefix)) ids.push(k.slice(prefix.length)); });
  }
  return ids.filter((id) => linkable(c.t, col.target!, id)).sort((a, b) => (c.t.notes.get(a)!.created - c.t.notes.get(b)!.created) || a.localeCompare(b));
}

/** A day as 'YYYY-MM-DD', from a date value or a time in milliseconds. */
export function dayOf(v: Value | undefined): string | undefined {
  if (typeof v === 'number') return dateText(new Date(v)).slice(0, 10);
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  return undefined;
}

/** Whether a rollup's result is a number, a date or text. */
export const calcKind = (fn: Calc | undefined): 'number' | 'date' | 'text' => (fn === 'earliest' || fn === 'latest' ? 'date' : fn === 'show' ? 'text' : 'number');

function rollup(c: Ctx, col: Column, row: Row, cols: Column[]): Value | undefined {
  const rel = cols.find((x) => x.id === col.rel && x.type === 'relation');
  if (!rel) return undefined;
  const ids = (row.values.get(rel.id) as string[] | undefined) ?? [];
  if (col.fn === 'count') return ids.length;
  if (!ids.length) return col.fn === 'count_values' ? 0 : undefined;
  if (c.depth >= DEPTH) return undefined;
  const target = rel.target!;
  const tcols = columnsOf(c.tree, target);
  const field = col.of === ROW_NAME ? undefined : tcols.find((x) => x.id === col.of);
  if (col.of !== ROW_NAME && !field) return undefined;
  const key = `${target}@${c.depth + 1}`;
  let trows = c.rows.get(key);
  if (!trows) { trows = rowsOf(c.t, c.tree, target, tcols, { ...c, depth: c.depth + 1 }); c.rows.set(key, trows); }
  const byId = new Map(trows.map((r) => [r.note.id, r]));
  const vals = ids.flatMap((id) => {
    const r = byId.get(id);
    if (!r) return [];
    const v = field ? r.values.get(field.id) : r.note.title.trim() || undefined;
    return v === undefined || (Array.isArray(v) && !v.length) ? [] : [v];
  });
  const nums = vals.filter((v): v is number => typeof v === 'number');
  switch (col.fn) {
    case 'count_values': return vals.length;
    case 'sum': return nums.length ? nums.reduce((a, b) => a + b, 0) : undefined;
    case 'average': return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : undefined;
    case 'min': return nums.length ? Math.min(...nums) : undefined;
    case 'max': return nums.length ? Math.max(...nums) : undefined;
    case 'earliest': case 'latest': {
      const days = vals.map((v) => dayOf(v)).filter((d): d is string => !!d).sort();
      return days.length ? (col.fn === 'earliest' ? days[0] : days[days.length - 1]) : undefined;
    }
    case 'show': {
      const text = vals.map((v) => (field ? show(field, v) : String(v))).filter(Boolean).join(', ');
      return text || undefined;
    }
  }
  return undefined;
}

/** A value as a formula sees it. */
function toF(col: Column, v: Value | undefined): FValue {
  if (col.type === 'checkbox') return v === true;
  if (v === undefined) return null;
  switch (col.type) {
    case 'date': return /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? (([y, m, d]) => new Date(y, m - 1, d))(String(v).split('-').map(Number)) : String(v);
    case 'created': case 'edited': return new Date(v as number);
    case 'choice': return show(col, v);
    case 'multi': return [v].flat().map((o) => col.options.find((x) => x.id === o)?.name ?? '').filter(Boolean);
    case 'relation': return (v as string[]).map((id) => col.label?.(id) ?? id);
    case 'rollup': return calcKind(col.fn) === 'date' ? toF({ ...col, type: 'date' }, v) : v as FValue;
  }
  return v as FValue;
}

/** A formula's result as a value: dates as text, nothing as undefined. */
function fromF(v: FValue): Value | undefined {
  if (v === null || v === '') return undefined;
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
  const text = asText(v);
  return text || undefined;
}

/** Works out a row's formulas, each once, following one formula into another (but not round in a circle). */
function formulas(c: Ctx, row: Row, cols: Column[]) {
  const fcols = cols.filter((x) => x.type === 'formula');
  if (!fcols.length) return;
  const done = new Set<string>();
  const doing = new Set<string>();
  const byName = (name: string) => {
    const n = name.trim().toLowerCase();
    return cols.find((x) => x.name.trim() === name.trim()) ?? cols.find((x) => (x.name.trim() || TYPE_LABEL[x.type]).toLowerCase() === n);
  };
  const work = (col: Column) => {
    if (done.has(col.id)) return;
    if (doing.has(col.id)) throw new FormulaError('The formula refers to itself');
    doing.add(col.id);
    try {
      const v = evaluate(col.formula ?? '', {
        now: () => c.now,
        field: (name) => {
          const f = byName(name);
          if (!f) {
            if (name.trim().toLowerCase() === 'name') return row.note.title.trim() || null;
            throw new FormulaError(`There's no field called “${name}”`);
          }
          if (f.type === 'formula') {
            work(f);
            if (row.errors?.has(f.id)) throw new FormulaError(`“${f.name}” has an error`);
          }
          return toF(f, row.values.get(f.id));
        },
      });
      const out = fromF(v);
      if (out !== undefined) row.values.set(col.id, out);
    } catch (e) {
      if (!(e instanceof FormulaError)) throw e;
      (row.errors ??= new Map()).set(col.id, e.message);
    } finally {
      doing.delete(col.id);
      done.add(col.id);
    }
  };
  for (const col of fcols) {
    if (!col.formula?.trim()) { done.add(col.id); continue; }
    try { work(col); } catch (e) { if (!(e instanceof FormulaError)) throw e; }
  }
}

/** A database's own order of its rows: those dragged into place by their number, then the rest as they were made. */
export const byPlace = (a: Note, b: Note) =>
  a.pos !== undefined && b.pos !== undefined ? a.pos - b.pos || byCreated(a, b) : a.pos !== undefined ? -1 : b.pos !== undefined ? 1 : byCreated(a, b);

/** The rows of a database, not in the trash and not templates, in its own order (byPlace), with their values. */
export function rowsOf(t: Tree, tree: Y.Doc, db: string, cols: Column[], ctx?: Ctx): Row[] {
  const c = ctx ?? ctxOf(t, tree);
  const rows = (t.kids.get(db) ?? []).filter((n) => !n.trashed && !n.template).sort(byPlace).map((note) => {
    const m = entry(tree, note.id);
    const values = new Map<string, Value>();
    for (const col of cols) {
      let v: Value | undefined;
      if (col.type === 'created') v = note.created || undefined;
      else if (col.type === 'edited') v = note.updated || note.created || undefined;
      else if (col.type === 'relation') { const ids = linksOf(c, note.id, col); v = ids.length ? ids : undefined; }
      else v = valueOf(m, col);
      if (v !== undefined) values.set(col.id, v);
    }
    return { note, values } as Row;
  });
  const rolls = cols.filter((x) => x.type === 'rollup');
  for (const r of rows) {
    for (const col of rolls) { const v = rollup(c, col, r, cols); if (v !== undefined) r.values.set(col.id, v); }
    formulas(c, r, cols);
  }
  return rows;
}

const shortDate = (ms: number) => {
  const at = new Date(ms);
  return at.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(at.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
};

/** Shown for a value: the text, number, date, option names or linked rows' names. */
export function show(col: Column, v: Value | undefined): string {
  if (v === undefined) return '';
  if (col.type === 'checkbox') return v ? 'Yes' : '';
  if (col.type === 'choice' || col.type === 'multi') return [v].flat().map((id) => col.options.find((o) => o.id === id)?.name ?? '').filter(Boolean).join(', ');
  if (col.type === 'relation') return [v].flat().map((id) => col.label?.(String(id)) ?? '').filter(Boolean).join(', ');
  if (col.type === 'files') return [v].flat().map((f) => String(f).slice(String(f).indexOf('/') + 1)).join(', ');
  if (col.type === 'created' || col.type === 'edited') return typeof v === 'number' ? shortDate(v) : '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') return String(Number.isInteger(v) ? v : Number(v.toFixed(2)));
  return String(v);
}

/** Where a URL, email or phone value opens: a web page in a new tab, a new email, a call. Nothing for what isn't one. */
export function linkOf(type: ColumnType, v: string): string | null {
  const x = v.trim();
  if (!x) return null;
  if (type === 'email') return /^[^\s@]+@[^\s@]+$/.test(x) ? `mailto:${x}` : null;
  if (type === 'phone') { const n = x.replace(/[^\d+]/g, ''); return n ? `tel:${n}` : null; }
  if (/^https?:\/\//i.test(x)) return x;
  return /^[a-z][\w+.-]*:/i.test(x) || /\s/.test(x) ? null : `https://${x}`; // another scheme (javascript:) never opens
}

// ---------- changes ----------

const stamp = () => Date.now();
/** Orders what's added: the time, but always after what this database already has, so things added in the same millisecond keep their order. */
function nextOrder(m: Entry | undefined) {
  let last = 0;
  m?.forEach((v, k) => { if (k.startsWith('c:') || k.startsWith('o:')) last = Math.max(last, Number(parse(v)?.n) || 0); else if (k.startsWith('pn:')) last = Math.max(last, Number(v) || 0); });
  return Math.max(stamp(), last + 1);
}
const id8 = () => newId().slice(0, 8);

/** Settings a column starts with: a rollup counts, a formula is empty until written. */
export function addColumn(tree: Y.Doc, db: string, type: ColumnType, name = TYPE_LABEL[type], settings: Record<string, unknown> = {}): string {
  const id = id8();
  entry(tree, db)?.set(`c:${id}`, JSON.stringify({ ...settings, name, type, n: nextOrder(entry(tree, db)) }));
  return id;
}

/** A two-way relation from `db` to `target` (which may be `db` itself): a column here, and its matching column there
 *  named `backName`. Both are made in one change. Returns the column here. */
export function addRelation(tree: Y.Doc, db: string, target: string, name: string, backName: string): string {
  const id = id8();
  const back = id8();
  tree.transact(() => {
    entry(tree, db)?.set(`c:${id}`, JSON.stringify({ name, type: 'relation', db: target, pair: back, n: nextOrder(entry(tree, db)) }));
    entry(tree, target)?.set(`c:${back}`, JSON.stringify({ name: backName, type: 'relation', db, pair: id, back: true, n: nextOrder(entry(tree, target)) }));
  });
  return id;
}

/** Changes some of a column's own settings, keeping the rest (what another device set meanwhile stays). */
function patchColumn(tree: Y.Doc, db: string, id: string, patch: Record<string, unknown>) {
  const m = entry(tree, db);
  const cur = parse(m?.get(`c:${id}`));
  if (m && cur) m.set(`c:${id}`, JSON.stringify({ ...cur, ...patch }));
}

/** Puts one of `ids` (in their order) just before `before` ('' for the end), where `nOf` reads the number that orders
 *  each and `set` writes it. Only its own number changes, unless the numbers between its neighbours have run
 *  out, when they're all numbered afresh. */
function reorder(tree: Y.Doc, m: Entry, nOf: (id: string) => number, set: (id: string, n: number) => void, ids: string[], id: string, before: string) {
  if (!ids.includes(id) || id === before) return;
  const list = ids.filter((x) => x !== id);
  const i = before ? list.indexOf(before) : -1;
  const at = i < 0 ? list.length : i;
  const prev = at > 0 ? nOf(list[at - 1]) : undefined;
  const next = at < list.length ? nOf(list[at]) : undefined;
  const place = prev === undefined ? (next === undefined ? 1 : next - 1) : next === undefined ? Math.max(prev + 1, nextOrder(m)) : (prev + next) / 2;
  if (place === prev || place === next || (prev !== undefined && place <= prev) || (next !== undefined && place >= next)) {
    tree.transact(() => [...list.slice(0, at), id, ...list.slice(at)].forEach((x, k) => set(x, k + 1)));
    return;
  }
  set(id, place);
}

/** `reorder` for what's kept as JSON at `key(id)` on the database, ordered by its `n`. */
function reorderJson(tree: Y.Doc, db: string, key: (id: string) => string, ids: string[], id: string, before: string) {
  const m = entry(tree, db);
  if (!m) return;
  reorder(tree, m, (x) => Number(parse(m.get(key(x)))?.n) || 0, (x, n) => { const cur = parse(m.get(key(x))); if (cur) m.set(key(x), JSON.stringify({ ...cur, n })); }, ids, id, before);
}

/** Puts a column just before `before` ('' for the end) in the database's own order: the one a table view starts from
 *  (views.ts, moveInView) and a row's page too (moveProperty), until things are dragged there. */
export function moveColumn(tree: Y.Doc, db: string, id: string, before: string) {
  reorderJson(tree, db, (c) => `c:${c}`, columnsOf(tree, db).map((c) => c.id), id, before);
}

// A row's page lists the columns as its properties, in an order of their own and some of them hidden, the same on every
// page of the database. Each place and each hidden mark is its own key, so devices changing different ones keep both.

const placeOnPage = (m: Entry, id: string) => { const p = m.get(`pn:${id}`); return typeof p === 'number' ? p : Number(parse(m.get(`c:${id}`))?.n) || 0; };

/** A database's columns as its rows' pages list them: those always shown, and those shown once the list is expanded. */
export function propertiesOf(tree: Y.Doc, db: string, cols = columnsOf(tree, db)): { shown: Column[]; hidden: Column[] } {
  const m = entry(tree, db);
  if (!m) return { shown: [], hidden: [] };
  const list = cols.map((c, i) => ({ c, i, n: placeOnPage(m, c.id) })).sort((a, b) => a.n - b.n || a.i - b.i).map((x) => x.c);
  const hid = (c: Column) => m.get(`ph:${c.id}`) === true;
  return { shown: list.filter((c) => !hid(c)), hidden: list.filter(hid) };
}

/** Hides a property on the pages of a database's rows until their list is expanded, or always shows it again. */
export function hideProperty(tree: Y.Doc, db: string, id: string, hide: boolean) {
  const m = entry(tree, db);
  if (!m || (m.get(`ph:${id}`) === true) === hide) return;
  if (hide) m.set(`ph:${id}`, true); else m.delete(`ph:${id}`);
}

/** Puts a property just before or after another on the pages of a database's rows, hidden if that one is. */
export function moveProperty(tree: Y.Doc, db: string, id: string, target: string, after: boolean) {
  const m = entry(tree, db);
  const { shown, hidden } = propertiesOf(tree, db);
  const list = hidden.some((c) => c.id === target) ? hidden : shown;
  if (!m || id === target || !list.some((c) => c.id === target)) return;
  const ids = [...shown, ...hidden].map((c) => c.id).sort((a, b) => placeOnPage(m, a) - placeOnPage(m, b));
  const rest = ids.filter((x) => x !== id);
  tree.transact(() => {
    hideProperty(tree, db, id, list === hidden);
    reorder(tree, m, (x) => placeOnPage(m, x), (x, n) => m.set(`pn:${x}`, n), ids, id, after ? rest[rest.indexOf(target) + 1] ?? '' : target);
  });
}

/** Puts an option just before `before` ('' for the end): the order a board's columns and a picker list them in. */
export function moveOption(tree: Y.Doc, db: string, col: string, opt: string, before: string) {
  const c = columnsOf(tree, db).find((x) => x.id === col);
  if (c) reorderJson(tree, db, (o) => `o:${col}:${o}`, c.options.map((o) => o.id), opt, before);
}

/** A column's own icon, as a page's icon is written (an emoji, or `i:<name>:<colour>` from Quill's set), '' for its type's. */
export function setColumnIcon(tree: Y.Doc, db: string, col: string, icon: string) { patchColumn(tree, db, col, { ic: icon || undefined }); }

/** A copy of a column, with its options and every row's value, just after it. Not a relation's (its links are two-way).
 *  Returns the copy. */
export function duplicateColumn(tree: Y.Doc, db: string, colId: string): string {
  const m = entry(tree, db);
  const col = columnsOf(tree, db).find((c) => c.id === colId);
  const cur = parse(m?.get(`c:${colId}`));
  if (!m || !col || !cur || col.type === 'relation') return '';
  const id = id8();
  const after = columnsOf(tree, db);
  tree.transact(() => {
    m.set(`c:${id}`, JSON.stringify({ ...cur, name: `${col.name || TYPE_LABEL[col.type]} copy`, n: nextOrder(m) }));
    const opts = new Map<string, string>();
    for (const o of col.options) {
      const oid = id8();
      opts.set(o.id, oid);
      m.set(`o:${id}:${oid}`, JSON.stringify({ ...parse(m.get(`o:${colId}:${o.id}`)), n: nextOrder(m) }));
    }
    for (const n of readTree(tree).kids.get(db) ?? []) {
      const row = entry(tree, n.id);
      row?.forEach((v, k) => {
        const [kind, c, rest] = [k.slice(0, 2), k.slice(2).split(':')[0], k.slice(3 + colId.length)];
        if (c !== colId) return;
        if (kind === 'v:') row.set(`v:${id}`, col.type === 'choice' ? opts.get(String(v)) ?? v : v);
        else if (kind === 'm:' && opts.has(rest)) row.set(`m:${id}:${opts.get(rest)}`, v);
        else if (kind === 'f:') row.set(`f:${id}:${rest}`, v);
      });
    }
    const i = after.findIndex((c) => c.id === colId);
    moveColumn(tree, db, id, after[i + 1]?.id ?? '');
    // Beside it too where the order is another one: on a row's page, and in views with their own.
    if ([...m.keys()].some((k) => k.startsWith('pn:'))) moveProperty(tree, db, id, colId, true);
    hideProperty(tree, db, id, m.get(`ph:${colId}`) === true);
    for (const [k, v] of [...m.entries()]) {
      const w = k.startsWith('w:') ? parse(v) : null;
      const order = Array.isArray(w?.o) ? w.o as unknown[] : [];
      if (order.includes(colId)) m.set(k, JSON.stringify({ ...w, o: order.flatMap((x) => (x === colId ? [x, id] : [x])) }));
    }
  });
  return id;
}

/** Puts a row just before or after another in the database's own order. Every row is numbered afresh, in the new order
 *  (each its own key, so two devices dragging different rows both keep theirs). */
export function placeRow(tree: Y.Doc, db: string, id: string, target: string, after: boolean) {
  if (id === target) return;
  const t = readTree(tree);
  const all = (t.kids.get(db) ?? []).filter((n) => !n.template).sort(byPlace);
  if (!all.some((n) => n.id === id) || !all.some((n) => n.id === target)) return;
  const list = all.filter((n) => n.id !== id);
  const at = list.findIndex((n) => n.id === target) + (after ? 1 : 0);
  const order = [...list.slice(0, at).map((n) => n.id), id, ...list.slice(at).map((n) => n.id)];
  tree.transact(() => order.forEach((k, i) => { const e = entry(tree, k); if (e && e.get(POS) !== i + 1) e.set(POS, i + 1); }));
}

/** The types a column can be changed to, and from: what's typed in, and (from) what's worked out, whose values are kept
 *  as they show. Relations and Files can't be changed. */
export const CHANGEABLE: ColumnType[] = ['text', 'number', 'date', 'choice', 'multi', 'checkbox', 'url', 'email', 'phone'];
export const canChangeType = (from: ColumnType) => from !== 'relation' && from !== 'files';

/** A day written another way ("12 Dec 2026", "Dec 12, 2026", "2026/12/12"), as 'YYYY-MM-DD'; never a bare number. */
function readDate(text: string): string | undefined {
  if (!/[a-z/.-]/i.test(text) || !/\d/.test(text)) return undefined;
  const at = Date.parse(text);
  return Number.isNaN(at) ? undefined : dateText(new Date(at)).slice(0, 10);
}

const YES = /^(yes|y|true|x|✓|✔|1|done|checked|on)$/i;

/** Changes a column's type, converting each row's value (templates' and trashed rows' too) where it can be: an
 *  option's name becomes text, text becomes an option (one per different value; split at commas for multiple choice),
 *  numbers and dates are read from text, and a checkbox is ticked for "Yes" and the like. A value that can't be
 *  converted is left empty. Options are kept between Choice and Multiple choice; multiple choice to choice keeps the
 *  first of the options picked, in the options' order. */
export function changeType(tree: Y.Doc, db: string, colId: string, to: ColumnType) {
  const m = entry(tree, db);
  const col = columnsOf(tree, db).find((c) => c.id === colId);
  if (!m || !col || col.type === to || !canChangeType(col.type) || !CHANGEABLE.includes(to)) return;
  const t = readTree(tree);
  const kids = (t.kids.get(db) ?? []).map((n) => ({ ...n, trashed: 0, template: false }));
  const values = new Map(rowsOf({ ...t, kids: new Map([...t.kids, [db, kids]]) }, tree, db, columnsOf(tree, db)).map((r) => [r.note.id, r.values.get(colId)]));
  const optional = (x: ColumnType) => x === 'choice' || x === 'multi';
  const keepOptions = optional(col.type) && optional(to);
  const options = new Map(keepOptions ? col.options.map((o) => [o.name.trim().toLowerCase(), o.id]) : []);
  const optionFor = (name: string) => {
    const key = name.trim().toLowerCase();
    let id = options.get(key);
    if (!id) { id = addOption(tree, db, colId, name.trim()); options.set(key, id); }
    return id;
  };
  tree.transact(() => {
    if (!keepOptions) for (const o of col.options) m.delete(`o:${colId}:${o.id}`);
    const cur = parse(m.get(`c:${colId}`)) ?? {};
    const { rel: _r, of: _o, fn: _f, f: _x, ...rest } = cur;
    m.set(`c:${colId}`, JSON.stringify({ ...rest, type: to }));
    for (const n of kids) {
      const row = entry(tree, n.id);
      if (!row) continue;
      const v = values.get(n.id);
      const text = v === undefined ? '' : col.type === 'checkbox' ? (v ? 'Yes' : '') : (col.type === 'created' || col.type === 'edited') && typeof v === 'number' ? dateText(new Date(v)) : show(col, v);
      const names = optional(col.type) ? [v].flat().map((o) => col.options.find((x) => x.id === o)?.name ?? '').filter(Boolean) : to === 'multi' ? text.split(',') : [text];
      row.forEach((_, k) => { if (k.startsWith(`m:${colId}:`)) row.delete(k); });
      row.delete(`v:${colId}`);
      let out: string | number | boolean | undefined;
      switch (to) {
        case 'number': { const digits = text.replace(/[^\d.eE+-]/g, ''); const x = typeof v === 'number' ? v : /\d/.test(digits) ? Number(digits) : NaN; out = Number.isFinite(x) ? x : undefined; break; }
        case 'date': out = typeof v === 'number' && (col.type === 'created' || col.type === 'edited') ? dateText(new Date(v)).slice(0, 10) : dayOf(text) ?? readDate(text); break;
        case 'checkbox': out = v === true || YES.test(text.trim()) || undefined; break;
        case 'choice': { const name = names.map((x) => x.trim()).find(Boolean); out = name ? (keepOptions ? [v].flat().map(String)[0] : optionFor(name)) : undefined; break; }
        case 'multi':
          for (const name of names) if (name.trim()) row.set(`m:${colId}:${keepOptions ? (col.options.find((o) => o.name === name)?.id ?? optionFor(name)) : optionFor(name)}`, true);
          break;
        default: out = text.trim() || undefined;
      }
      if (out !== undefined) row.set(`v:${colId}`, out);
    }
  });
}

export function renameColumn(tree: Y.Doc, db: string, col: Column, name: string) { patchColumn(tree, db, col.id, { name }); }

/** A rollup's relation, field and calculation. */
export function setRollup(tree: Y.Doc, db: string, col: Column, patch: { rel?: string; of?: string; fn?: Calc }) { patchColumn(tree, db, col.id, patch); }
export function setFormula(tree: Y.Doc, db: string, col: Column, formula: string) { patchColumn(tree, db, col.id, { f: formula }); }

/** A column's width in pixels. */
export function setColumnWidth(tree: Y.Doc, db: string, col: Column, width: number) { patchColumn(tree, db, col.id, { w: Math.max(MIN_WIDTH, Math.round(width)) }); }

/** The row name column's width. */
export function nameWidth(tree: Y.Doc, db: string): number {
  const w = entry(tree, db)?.get('namew');
  return typeof w === 'number' && w >= MIN_WIDTH ? w : 0;
}
export function setNameWidth(tree: Y.Doc, db: string, width: number) { entry(tree, db)?.set('namew', Math.max(MIN_WIDTH, Math.round(width))); }

/** Removes a column. Removing the relation column that holds the links removes its matching column too; removing the
 *  matching one leaves the other as a one-way relation. */
export function removeColumn(tree: Y.Doc, db: string, col: Column) {
  const m = entry(tree, db);
  if (!m) return;
  tree.transact(() => {
    for (const k of ['c', 'pn', 'ph']) m.delete(`${k}:${col.id}`);
    for (const o of col.options) m.delete(`o:${col.id}:${o.id}`);
    if (col.type === 'relation' && !col.back && col.target && col.pair) entry(tree, col.target)?.delete(`c:${col.pair}`);
  });
}

/** A new option, in the next colour in turn. */
export function addOption(tree: Y.Doc, db: string, col: string, name: string): string {
  const id = id8();
  const m = entry(tree, db);
  let count = 0;
  m?.forEach((_, k) => { if (k.startsWith(`o:${col}:`)) count++; });
  m?.set(`o:${col}:${id}`, JSON.stringify({ name, n: nextOrder(m), c: OPTION_COLOURS[count % OPTION_COLOURS.length] }));
  return id;
}

/** Renames an option or changes its colour, keeping the rest. */
export function setOption(tree: Y.Doc, db: string, col: string, opt: string, patch: { name?: string; c?: OptionColour }) {
  const m = entry(tree, db);
  const cur = parse(m?.get(`o:${col}:${opt}`));
  if (m && cur) m.set(`o:${col}:${opt}`, JSON.stringify({ ...cur, ...patch }));
}

export function removeOption(tree: Y.Doc, db: string, col: string, opt: string) {
  entry(tree, db)?.delete(`o:${col}:${opt}`);
}

/** Sets a row's value ('' / undefined / false empties it). For multiple choice use `toggleOption`, for relations `toggleLink`. */
export function setValue(tree: Y.Doc, row: string, col: Column, value: string | number | boolean | undefined) {
  const m = entry(tree, row);
  if (!m || isComputed(col.type) || col.type === 'relation' || col.type === 'files') return;
  const key = `v:${col.id}`;
  const empty = value === undefined || value === '' || value === false || (typeof value === 'number' && Number.isNaN(value));
  tree.transact(() => {
    if (empty) { if (m.has(key)) m.delete(key); } else if (m.get(key) !== value) m.set(key, value);
    m.set('updated', stamp());
  });
}

/** Picks or unpicks one option of a multiple choice column. Each is its own key, so devices picking different ones both keep theirs. */
export function toggleOption(tree: Y.Doc, row: string, col: string, opt: string, on: boolean) {
  const m = entry(tree, row);
  if (!m) return;
  tree.transact(() => {
    if (on) m.set(`m:${col}:${opt}`, true); else m.delete(`m:${col}:${opt}`);
    m.set('updated', stamp());
  });
}

/** Links (or unlinks) `row` to `other` in a relation column, from either side: the key is always on the row of the
 *  side that holds the links. Both rows count as edited. */
export function toggleLink(tree: Y.Doc, row: string, col: Column, other: string, on: boolean) {
  if (col.type !== 'relation') return;
  const [holder, to, colId] = col.back ? [other, row, col.pair!] : [row, other, col.id];
  const m = entry(tree, holder);
  if (!m) return;
  const key = `r:${colId}:${to}`;
  tree.transact(() => {
    if (on) m.set(key, true); else m.delete(key);
    m.set('updated', stamp());
    if (holder !== row) entry(tree, row)?.set('updated', stamp());
  });
}

// ---------- files ----------

export interface CellFile extends FileMeta { n: number }

/** The files in a row's Files cell, in the order they were added. */
export function filesIn(m: Entry | undefined, col: string): CellFile[] {
  const out: CellFile[] = [];
  const prefix = `f:${col}:`;
  m?.forEach((v, k) => {
    if (!k.startsWith(prefix)) return;
    const o = parse(v);
    if (o) out.push({ id: k.slice(prefix.length), name: String(o.name ?? 'file'), type: String(o.type ?? ''), size: Number(o.size) || 0, n: Number(o.n) || 0 });
  });
  return out.sort((a, b) => a.n - b.n || a.id.localeCompare(b.id));
}

/** Adds files to a row's Files cell. Each is its own key, so two devices adding files both keep theirs. */
export function addFiles(tree: Y.Doc, row: string, col: string, files: FileMeta[]) {
  const m = entry(tree, row);
  if (!m || !files.length) return;
  tree.transact(() => {
    files.forEach((f, i) => m.set(`f:${col}:${f.id}`, JSON.stringify({ name: f.name, type: f.type, size: f.size, n: stamp() + i })));
    m.set('updated', stamp());
  });
}

/** Takes a file out of a row's Files cell. The file itself is deleted once no note uses it (files.ts). */
export function removeFile(tree: Y.Doc, row: string, col: string, file: string) {
  const m = entry(tree, row);
  if (!m) return;
  tree.transact(() => { m.delete(`f:${col}:${file}`); m.set('updated', stamp()); });
}

/** Whether a note is a row (or a template): it's inside a database. */
export const isRow = (t: Tree, n: Note | undefined) => !!n && t.notes.get(n.parent)?.kind === 'database';

// ---------- entry templates ----------

/** A database's entry templates, not in the trash, in the order they were made. */
export const templatesOf = (t: Tree, db: string) => (t.kids.get(db) ?? []).filter((n) => n.template && !n.trashed);

/** The template new rows start from, if one is chosen and still there. */
export function defaultTemplate(t: Tree, tree: Y.Doc, db: string): string {
  const id = entry(tree, db)?.get('tpl');
  return typeof id === 'string' && templatesOf(t, db).some((n) => n.id === id) ? id : '';
}
export function setDefaultTemplate(tree: Y.Doc, db: string, id: string) {
  const m = entry(tree, db);
  if (!m) return;
  if (id) m.set('tpl', id); else m.delete('tpl');
}

/** A new, empty template in a database. */
export function addTemplate(tree: Y.Doc, db: string, name = ''): string {
  let id = '';
  tree.transact(() => {
    id = createRowNote(tree, db, name);
    entry(tree, id)?.set('template', true);
  });
  return id;
}

function createRowNote(tree: Y.Doc, db: string, name: string): string {
  const id = newId();
  const m: Entry = new Y.Map();
  tree.transact(() => {
    notesOf(tree).set(id, m);
    const now = stamp();
    for (const [k, v] of Object.entries({ title: name, parent: db, created: now, updated: now, trashed: 0 })) m.set(k, v);
  });
  return id;
}

/** A new row, from a template (its values, links and text are copied) or empty. `text` gives a note's Yjs document. */
export function newEntry(tree: Y.Doc, db: string, template: string, text: (id: string) => Y.Doc): string {
  const from = template ? entry(tree, template) : undefined;
  let id = '';
  tree.transact(() => {
    id = createRowNote(tree, db, '');
    const m = entry(tree, id)!;
    from?.forEach((v, k) => { if (/^[vmrf]:/.test(k)) m.set(k, v); }); // a template's files are shared, not copied (files.ts)
  });
  if (from) copyText(text(template), text(id));
  return id;
}

// ---------- the readable copy ----------

/** Rows read for the readable copy, kept until the tree changes (it describes every row of every database at once). */
const readMemo = new WeakMap<Y.Doc, { t: Tree; ctx: Ctx; rows: Map<string, Map<string, Row>>; cols: Map<string, Column[]> }>();
const hooked = new WeakSet<Y.Doc>();

/** A row's filled-in values as text, for the readable copy of the page tree. Times are 'YYYY-MM-DD HH:MM'. */
export function describeRow(tree: Y.Doc, row: Note): string {
  if (!hooked.has(tree)) { hooked.add(tree); tree.on('update', () => readMemo.delete(tree)); }
  let memo = readMemo.get(tree);
  if (!memo) { const t = readTree(tree); memo = { t, ctx: ctxOf(t, tree), rows: new Map(), cols: new Map() }; readMemo.set(tree, memo); }
  let cols = memo.cols.get(row.parent);
  if (!cols) { cols = columnsOf(tree, row.parent); memo.cols.set(row.parent, cols); }
  let rows = memo.rows.get(row.parent);
  if (!rows) {
    rows = new Map(rowsOf(memo.t, tree, row.parent, cols, memo.ctx).map((r) => [r.note.id, r]));
    memo.rows.set(row.parent, rows);
  }
  let r = rows.get(row.id);
  // A template isn't among the rows: its own values.
  if (!r) r = rowsOf({ ...memo.t, kids: new Map([[row.parent, [{ ...row, template: false }]]]) }, tree, row.parent, cols, memo.ctx)[0];
  if (!r) return '';
  return cols.map((c) => {
    const v = r!.values.get(c.id);
    const text = (c.type === 'created' || c.type === 'edited') && typeof v === 'number' ? dateText(new Date(v))
      : c.type === 'files' && v !== undefined ? filesIn(entry(tree, r!.note.id), c.id).map((f) => `[${f.name.replace(/[[\]]/g, '')}](${REF}${f.id})`).join(', ')
      : show(c, v);
    return [c.name || TYPE_LABEL[c.type], text] as const;
  }).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('; ');
}
