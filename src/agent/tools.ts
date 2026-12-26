// What agents can do with a person's notes, through an MCP server (see server/main.ts and
// docs/agents.md). Each tool works on the same Yjs documents a device does, through the same library code as the views
// (notes.ts, databases.ts, views.ts, whiteboard.ts, the editor's schema), so whatever an agent makes is something
// Quill can already show, sync and download. Nothing here talks to PocketBase: the server opens the person's notes
// with a Sync (sync.ts) and sends what changed, as a device would.
import { getSchema, type JSONContent } from '@tiptap/core';
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap';
import * as Y from 'yjs';
import {
  addColumn, addOption, addRelation, columnsOf, COLUMN_TYPES, CALCS, defaultTemplate, isComputed, isRow, newEntry, rowsOf, setFormula, setRollup, setValue, show, toggleLink,
  toggleOption, ROW_NAME, type Calc, type Column, type ColumnType, type Value,
} from '../lib/databases';
import { dateText } from '../lib/formula';
import {
  appendLink, children, CONTENT, createNote, inTrash, linkMissing, readTree, search as searchNotes, setNote, title, within, type Note, type Tree, noteText, ancestors, coverOf, setCover,
} from '../lib/notes';
import { forgetPlace } from '../lib/order';
import { isFileId, REF } from '../lib/files';
import { readSetIcon } from '../lib/icon-set';
import { setIcon, TEMPLATES } from '../lib/pages';
import { jsonToMarkdown, noteMarkdown } from '../lib/readable';
import { richExtensions } from '../lib/rich';
import { addView, LAYOUTS, OPS, saveView, viewsOf, type Filter, type Layout, type Op, type Sort, type View } from '../lib/views';
import { addItem, ARROWS, BOARD_COLOURS, boardMarkdown, bounds, DEFAULT_SIZE, FULL_SIZE, LINE_STYLES, placeMissing, readBoard, removeItems, richOf, setItem, setText, SHAPES, textOf, WHITEBOARD, type Item, type ItemType, type Patch } from '../lib/whiteboard';
import { markdownToBlocks, type FindPage } from './markdown';

/** A person's notes, open: the page tree and each note's document (made empty if it's new). */
export interface Notes { tree: Y.Doc; doc(id: string): Y.Doc }

/** A mistake in what the agent asked, told back to it as it is. */
export class ToolError extends Error {}

const schema = getSchema(richExtensions());
const MAX_MARKDOWN = 200_000;
const MAX_ROWS = 100;
const MAX_ITEMS = 100;

// ---------- the tools, as the MCP server lists them ----------

type Schema = Record<string, unknown>;
const obj = (properties: Record<string, Schema> = {}, required: string[] = []): Schema => ({ type: 'object', properties, required, additionalProperties: false });
const str = (description?: string): Schema => ({ type: 'string', ...(description ? { description } : {}) });
const int = (description?: string): Schema => ({ type: 'integer', ...(description ? { description } : {}) });
const bool = (description?: string): Schema => ({ type: 'boolean', ...(description ? { description } : {}) });
const arr = (items: Schema, description?: string): Schema => ({ type: 'array', items, ...(description ? { description } : {}) });
const page = str('A page: its id, its link, or its exact title.');
const ICON = 'An emoji, or an image: its https address, a data: URL, SVG source (<svg …>) or quill-file:<id>. Square works best.';
const COVER = 'An image across the top of the page: its https address, a data: URL, SVG source or quill-file:<id>.';
const values = { type: 'object', description: 'Cell values by column name. Text, number, date (YYYY-MM-DD), true/false for a checkbox, an option name for a choice, a list of names for multiple choice, a list of row titles or ids for a relation. null empties a cell.' };
const column = obj({
  name: str(), type: { enum: COLUMN_TYPES.filter((t) => t !== 'files') },
  options: arr(str(), 'Choice and multiple choice: the options, in order.'),
  formula: str('Formula: e.g. if(Status == "Done", 0, Pages - Read). See format_guide.'),
  relation: obj({ database: str('The database it links to (this one for links between its own rows).'), back_name: str('The name of the matching column there.') }, ['database']),
  rollup: obj({ relation: str('A relation column of this database.'), field: str('A column of the related rows, or "name".'), calculate: { enum: CALCS } }, ['relation']),
}, ['name', 'type']);
const filter = obj({ column: str('A column name, or "name" for the row name.'), op: { enum: OPS }, value: str() }, ['column', 'op']);
const item = obj({
  type: { enum: ['sticky', 'shape', 'text', 'card', 'connector'] },
  text: str('A sticky’s, shape’s or text item’s words.'),
  x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' },
  colour: { enum: BOARD_COLOURS }, shape: { enum: SHAPES },
  page: str('A card: the page or database it shows.'), full: bool('A card: show the whole page rather than a preview.'),
  from: str('A connector: an item id, or #n for the nth item of this call (from 0).'), to: str('A connector: as from.'),
  style: { enum: LINE_STYLES }, arrows: { enum: ARROWS }, dash: bool(),
}, ['type']);

export interface ToolSpec { name: string; description: string; inputSchema: Schema; readOnly?: boolean; destructive?: boolean }

/** What an agent should know about Quill before using it; the MCP server shows it as Quill's part of its instructions. */
export const INSTRUCTIONS = [
  'Quill is a notes app, and the default home for text worth keeping: notes, plans, write-ups, reference, lists and tables (databases).',
  'Read quill_format_guide before writing. Search (quill_search) before creating, and update or append to an existing page rather than making a near-duplicate.',
  'Put a new page under a fitting parent instead of loose at the top level.',
  'Tools work on the person’s private notes. Pass workspace to work in one they share with others (quill_list_workspaces names them): what’s written there, everyone in it sees.',
].join('\n');

const NOTE_TOOLS: ToolSpec[] = [
  { name: 'format_guide', readOnly: true, inputSchema: obj(), description: 'How Quill keeps notes: pages, databases and whiteboards, the Markdown its blocks are written in, column types and formulas. Read it before writing.' },
  { name: 'search', readOnly: true, inputSchema: obj({ query: str(), limit: int() }, ['query']), description: 'Find pages by title and text (every word must match; titles first).' },
  { name: 'list_pages', readOnly: true, inputSchema: obj({ parent: str('A page, or leave out for the top level.'), depth: int('How many levels down, 1 to 5 (default 2).') }), description: 'The pages inside a page, or at the top level, as a tree. A database’s rows aren’t listed: use read_database.' },
  { name: 'read_page', readOnly: true, inputSchema: obj({ page }, ['page']), description: 'A page as Markdown, with its blocks numbered for append and replace_block, the pages inside it, and its values if it’s a database row. A whiteboard lists its items.' },
  { name: 'read_database', readOnly: true, inputSchema: obj({ database: page, limit: int('Rows to return, default 200.') }, ['database']), description: 'A database’s columns, views and rows with their values.' },
  { name: 'create_page', inputSchema: obj({ parent: str('The page it goes in (left out: the top level). Not a database: use add_rows.'), title: str(), icon: str(ICON), cover: str(COVER), markdown: str('Its text.'), whiteboard: bool('Make a whiteboard instead of a page.') }, ['title']), description: 'Make a page (or a whiteboard) inside another, linked from its text as Quill does.' },
  { name: 'create_database', inputSchema: obj({ parent: str('The page it goes in (left out: the top level).'), title: str(), icon: str(ICON), inline: bool('Shown as a table in the parent’s text (default) rather than as a link to a page of its own.'), columns: arr(column, 'Columns besides the row name.'), rows: arr(obj({ title: str(), values, markdown: str('The row’s own text.') }, ['title'])) }, ['title']), description: 'Make a database with columns, and rows if given.' },
  { name: 'append', inputSchema: obj({ page, markdown: str(), after: int('Insert after this block (from read_page) rather than at the end.'), expect: str('With after: that block’s Markdown as read_page gave it, so a block someone has just changed isn’t written next to by mistake.') }, ['page', 'markdown']), description: 'Add Markdown to a page’s text, at the end or after a block.' },
  { name: 'replace_block', destructive: true, inputSchema: obj({ page, index: int('The block’s number from read_page.'), expect: str('The block’s Markdown as read_page gave it. Refused if it has changed since.'), markdown: str('What goes in its place; empty removes the block.') }, ['page', 'index', 'expect', 'markdown']), description: 'Replace one block of a page’s text (or remove it). Read the page first.' },
  { name: 'update_page', inputSchema: obj({ page, title: str(), icon: str(`${ICON} Empty removes it.`), cover: str(`${COVER} Empty removes it.`), full_width: bool() }, ['page']), description: 'Rename a page, change its icon or cover, or make it full width.' },
  { name: 'move_page', inputSchema: obj({ page, parent: str('Where it goes: a page, a database (it becomes a row), or empty for the top level.') }, ['page', 'parent']), description: 'Move a page inside another, as Move into… does.' },
  { name: 'trash_page', destructive: true, inputSchema: obj({ page }, ['page']), description: 'Move a page, with the pages inside it, to the trash. It can be restored.' },
  { name: 'restore_page', inputSchema: obj({ page }, ['page']), description: 'Bring a page back from the trash.' },
  { name: 'add_rows', inputSchema: obj({ database: page, rows: arr(obj({ title: str(), values, markdown: str('The row’s own text.') }, ['title'])) }, ['database', 'rows']), description: `Add rows to a database (up to ${MAX_ROWS} a call), from its default entry template if it has one. Options that don’t exist yet are added.` },
  { name: 'update_rows', inputSchema: obj({ rows: arr(obj({ row: str('A row: its id or link.'), title: str(), values }, ['row'])) }, ['rows']), description: 'Change rows’ names and values. Only the cells named change.' },
  { name: 'add_column', inputSchema: obj({ database: page, column }, ['database', 'column']), description: 'Add a column to a database.' },
  { name: 'add_view', inputSchema: obj({ database: page, name: str(), layout: { enum: LAYOUTS }, filters: arr(filter), match: { enum: ['all', 'any'] }, sorts: arr(obj({ column: str(), descending: bool() }, ['column'])), group_by: str('A column.'), board_by: str('Board: the choice column it’s laid out by.'), calendar_by: str('Calendar: the date column.'), card_fields: arr(str(), 'Board, gallery and list: the columns cards show.'), hidden: arr(str(), 'Table: columns left out.') }, ['database', 'name']), description: 'Add a saved view to a database: a table, board, gallery, calendar or list, with filters, sorts and grouping.' },
  { name: 'add_to_whiteboard', inputSchema: obj({ board: page, items: arr(item) }, ['board', 'items']), description: `Put stickies, shapes, text, page cards and connectors on a whiteboard (up to ${MAX_ITEMS} a call). Items without x and y are placed to the right of what’s there.` },
  { name: 'update_whiteboard', destructive: true, inputSchema: obj({ board: page, items: arr(obj({ id: str(), text: str(), x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' }, colour: { enum: BOARD_COLOURS }, shape: { enum: SHAPES } }, ['id'])), remove: arr(str(), 'Item ids to take off.') }, ['board']), description: 'Move, resize, recolour or reword items on a whiteboard, or take them off. Taking off the card of a page that lives in the board moves the page to the trash, as in Quill.' },
];

/** Every tool that opens notes can be told whose: `workspace` is read by call.ts, before the tool runs. */
const WORKSPACE = str('A workspace the person is in, by id or name (see list_workspaces). Leave out for their private notes.');
export const TOOLS: ToolSpec[] = [
  { name: 'list_workspaces', readOnly: true, inputSchema: obj(), description: 'The workspaces the person shares with others. Every other tool takes one as workspace; without it they work on the person’s private notes.' },
  ...NOTE_TOOLS.map((t) => (t.name === 'format_guide' ? t : { ...t, inputSchema: { ...t.inputSchema, properties: { ...(t.inputSchema.properties as Record<string, Schema>), workspace: WORKSPACE } } })),
];

// ---------- finding things ----------

const pageId = (s: string) => /(?:^|\/n\/)([a-z0-9]{16})(?:[/?#].*)?$/.exec(s.trim())?.[1];

/** A page by id, link or exact title (not in the trash, unless `trashed`). */
function find(t: Tree, ref: unknown, what = 'page', trashed = false): Note {
  const s = String(ref ?? '').trim();
  if (!s) throw new ToolError(`Say which ${what}.`);
  const id = pageId(s);
  if (id && t.notes.has(id)) return t.notes.get(id)!;
  const name = s.toLowerCase();
  const hits = [...t.notes.values()].filter((n) => title(n).toLowerCase() === name && inTrash(t, n.id) === trashed);
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) throw new ToolError(`${hits.length} pages are called “${s}”: use one of their ids (${hits.map((n) => `${n.id} in ${where(t, n)}`).join(', ')}).`);
  throw new ToolError(`No ${what} “${s}”${trashed ? ' in the trash' : ''}. search finds pages by title and text.`);
}
const where = (t: Tree, n: Note) => ancestors(t, n.id).map(title).join(' / ') || 'the top level';

function findDatabase(t: Tree, ref: unknown): Note {
  const n = find(t, ref, 'database');
  if (n.kind !== 'database') throw new ToolError(`“${title(n)}” is a ${kindOf(n)}, not a database.`);
  return n;
}

/** A page's Markdown links ([[Title]]): a link when it's inside `host`, else a mention. */
const pageFinder = (t: Tree, host: string): FindPage => (name) => {
  const id = pageId(name);
  let n = id ? t.notes.get(id) : undefined;
  if (!n) {
    // By title: one inside the page being written, else the only one of that name (several: left as text).
    const hits = [...t.notes.values()].filter((x) => !inTrash(t, x.id) && title(x).toLowerCase() === name.toLowerCase());
    n = hits.find((x) => x.parent === host) ?? (hits.length === 1 ? hits[0] : undefined);
  }
  return n ? { id: n.id, inside: n.parent === host, database: n.kind === 'database' } : null;
};

const kindOf = (n: Note) => (n.kind === 'database' ? 'database' : n.kind === WHITEBOARD ? 'whiteboard' : n.kind === TEMPLATES ? 'templates page' : 'page');

// ---------- icons and covers ----------

/** An image by the time a tool runs: one of the person's files (images.ts has fetched and kept any other). */
const fileOf = (v: string) => { const id = v.startsWith(REF) ? v.slice(REF.length) : ''; return isFileId(id) ? id : null; };

function putIcon(n: Notes, id: string, v: unknown) {
  const s = String(v).trim();
  const file = fileOf(s);
  // Longer than any emoji, or an address: shown as it is, it would be a line of text where the icon goes.
  if (!file && !(s.startsWith('i:') && readSetIcon(s.slice(2))) && (s.length > 32 || /[:/<]/.test(s))) throw new ToolError(`“${s.slice(0, 80)}” isn’t an icon. ${ICON}`);
  setIcon(n.tree, id, file ? `f:${file}` : s);
}

function putCover(n: Notes, p: { id: string; kind: string }, v: unknown) {
  const s = String(v).trim();
  if (!s) { setCover(n.tree, p.id, null); return; }
  if (p.kind === 'database' || p.kind === WHITEBOARD) throw new ToolError(`A ${p.kind} has no cover: only pages do.`);
  const file = fileOf(s);
  if (!file) throw new ToolError(`“${s.slice(0, 80)}” isn’t an image. ${COVER}`);
  setCover(n.tree, p.id, { file });
}

/** A page's icon as the tools take it back: an emoji or a picture. One from Quill's own set isn't told. */
const iconOut = (x: Note): Out => (!x.icon || x.icon.startsWith('i:') ? {} : { icon: x.icon.startsWith('f:') ? REF + x.icon.slice(2) : x.icon });

// ---------- text ----------

const names = (tree: Y.Doc) => (id: string) => title(readTree(tree).notes.get(id));
const blocksOf = (doc: Y.Doc): JSONContent[] => (yXmlFragmentToProsemirrorJSON(doc.getXmlFragment(CONTENT)) as JSONContent).content ?? [];
const blockMarkdown = (b: JSONContent, tree: Y.Doc) => jsonToMarkdown({ type: 'doc', content: [b] }, names(tree));

function parse(md: unknown, t: Tree, host: string): JSONContent[] {
  const text = String(md ?? '');
  if (text.length > MAX_MARKDOWN) throw new ToolError(`That’s ${text.length} characters: send at most ${MAX_MARKDOWN} a call.`);
  const content = markdownToBlocks(text, pageFinder(t, host));
  try { schema.nodeFromJSON({ type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] }).check(); }
  catch (e) { throw new ToolError(`Quill can’t hold that Markdown (${(e as Error).message}). Simplify it.`); }
  return content;
}

/** The editor's blocks as Yjs elements, to put into a note's text. */
function elements(content: JSONContent[]): Y.XmlElement[] {
  if (!content.length) return [];
  const scratch = new Y.Doc();
  const f = scratch.getXmlFragment(CONTENT);
  prosemirrorJSONToYXmlFragment(schema, { type: 'doc', content }, f);
  return f.toArray().map((n) => (n as Y.XmlElement).clone());
}

/** After writing in a page's text: it counts as edited, and every page inside it still has its link (one written over
 *  gets a new one at the end, so no page is lost from view). */
function touched(n: Notes, id: string) {
  setNote(n.tree, id, { updated: Date.now() });
  linkMissing(readTree(n.tree), n.doc(id), id);
}

function textPage(t: Tree, ref: unknown): Note {
  const p = find(t, ref);
  if (p.kind === 'database') throw new ToolError(`“${title(p)}” is a database: change it with add_rows, update_rows, add_column and add_view.`);
  if (p.kind === WHITEBOARD) throw new ToolError(`“${title(p)}” is a whiteboard: use add_to_whiteboard and update_whiteboard.`);
  return p;
}

// ---------- values ----------

const day = (v: unknown): string | undefined => {
  const s = String(v ?? '').trim();
  const iso = /^(\d{4}-\d{2}-\d{2})(?:[ T].*)?$/.exec(s);
  if (iso) return iso[1];
  const at = Date.parse(s);
  return Number.isNaN(at) || !/[a-z/.-]/i.test(s) ? undefined : dateText(new Date(at)).slice(0, 10);
};
const YES = /^(yes|y|true|x|✓|✔|1|done|checked|on)$/i;

/** A row's value as the agent reads it: names rather than ids. */
function outValue(col: Column, v: Value | undefined, t: Tree): unknown {
  if (v === undefined) return null;
  if (col.type === 'checkbox') return v === true;
  if (col.type === 'number' || (col.type === 'formula' && typeof v === 'number')) return v;
  if (col.type === 'multi') return [v].flat().map((id) => col.options.find((o) => o.id === id)?.name ?? '').filter(Boolean);
  if (col.type === 'relation') return [v].flat().map((id) => ({ id: String(id), title: title(t.notes.get(String(id))) }));
  if (col.type === 'created' || col.type === 'edited') return typeof v === 'number' ? dateText(new Date(v)) : null;
  return show(col, v);
}

function setCells(n: Notes, db: string, row: string, cells: unknown) {
  if (cells == null) return;
  if (typeof cells !== 'object' || Array.isArray(cells)) throw new ToolError('values must be an object of column names and values.');
  for (const [name, v] of Object.entries(cells)) {
    const col = columnsOf(n.tree, db).find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (!col) throw new ToolError(`No column “${name}” in “${title(readTree(n.tree).notes.get(db))}”: it has ${columnsOf(n.tree, db).map((c) => `“${c.name}”`).join(', ') || 'no columns'}. add_column adds one.`);
    setCell(n, db, row, col, v);
  }
}

function setCell(n: Notes, db: string, row: string, col: Column, v: unknown) {
  const { tree } = n;
  const empty = v === null || v === undefined || v === '';
  const fail = (why: string) => { throw new ToolError(`“${col.name}”: ${why}`); };
  if (isComputed(col.type) || col.type === 'files') fail(`a ${col.type} column is ${col.type === 'files' ? 'filled in Quill' : 'worked out'}, not set.`);
  switch (col.type) {
    case 'number': {
      const x = typeof v === 'number' ? v : Number(String(v).replace(/[, ]/g, ''));
      if (!empty && !Number.isFinite(x)) fail(`“${v}” isn’t a number.`);
      setValue(tree, row, col, empty ? undefined : x);
      return;
    }
    case 'date': {
      const d = empty ? undefined : day(v);
      if (!empty && !d) fail(`“${v}” isn’t a date (YYYY-MM-DD).`);
      setValue(tree, row, col, d);
      return;
    }
    case 'checkbox': setValue(tree, row, col, v === true || YES.test(String(v ?? ''))); return;
    case 'choice': setValue(tree, row, col, empty ? undefined : option(n, db, col, String(v))); return;
    case 'multi': {
      const want = new Set((empty ? [] : Array.isArray(v) ? v : String(v).split(',')).map((x) => String(x).trim()).filter(Boolean).map((x) => option(n, db, col, x)));
      const cur = columnsOf(tree, db).find((c) => c.id === col.id)!;
      for (const o of cur.options) toggleOption(tree, row, col.id, o.id, want.has(o.id));
      return;
    }
    case 'relation': {
      const t = readTree(tree);
      const want = new Set((empty ? [] : Array.isArray(v) ? v : [v]).map((x) => {
        const r = find(t, x, 'row');
        if (r.parent !== col.target) fail(`“${title(r)}” isn’t a row of “${title(t.notes.get(col.target!))}”.`);
        return r.id;
      }));
      const now = currentLinks(t, tree, db, row, col);
      for (const id of now) if (!want.has(id)) toggleLink(tree, row, col, id, false);
      for (const id of want) if (!now.includes(id)) toggleLink(tree, row, col, id, true);
      return;
    }
    default: setValue(tree, row, col, empty ? undefined : String(v));
  }
}

const currentLinks = (t: Tree, tree: Y.Doc, db: string, row: string, col: Column): string[] => {
  const r = rowsOf(t, tree, db, [col]).find((x) => x.note.id === row);
  return (r?.values.get(col.id) as string[] | undefined) ?? [];
};

/** An option by name, added if it isn't there yet. */
function option(n: Notes, db: string, col: Column, name: string): string {
  const cur = columnsOf(n.tree, db).find((c) => c.id === col.id);
  const have = cur?.options.find((o) => o.name.toLowerCase() === name.trim().toLowerCase());
  return have ? have.id : addOption(n.tree, db, col.id, name.trim());
}

function makeColumn(n: Notes, db: string, spec: unknown): string {
  const c = (spec ?? {}) as { name?: string; type?: string; options?: unknown[]; formula?: string; relation?: { database?: string; back_name?: string }; rollup?: { relation?: string; field?: string; calculate?: string } };
  const name = String(c.name ?? '').trim();
  if (!name) throw new ToolError('A column needs a name.');
  if (columnsOf(n.tree, db).some((x) => x.name.toLowerCase() === name.toLowerCase())) throw new ToolError(`There’s already a column “${name}”.`);
  const type = c.type as ColumnType;
  if (!(COLUMN_TYPES as readonly string[]).includes(type) || type === 'files') throw new ToolError(`“${c.type}” isn’t a column type: ${COLUMN_TYPES.filter((x) => x !== 'files').join(', ')}.`);
  if (type === 'relation') {
    const target = findDatabase(readTree(n.tree), c.relation?.database ?? '');
    return addRelation(n.tree, db, target.id, name, String(c.relation?.back_name ?? '').trim() || title(readTree(n.tree).notes.get(db)));
  }
  const id = addColumn(n.tree, db, type, name);
  const col = () => columnsOf(n.tree, db).find((x) => x.id === id)!;
  if ((type === 'choice' || type === 'multi') && Array.isArray(c.options)) for (const o of c.options) option(n, db, col(), String(o));
  if (type === 'formula') setFormula(n.tree, db, col(), String(c.formula ?? ''));
  if (type === 'rollup') {
    const cols = columnsOf(n.tree, db);
    const rel = cols.find((x) => x.type === 'relation' && x.name.toLowerCase() === String(c.rollup?.relation ?? '').toLowerCase());
    if (!rel) throw new ToolError(`A rollup reads through a relation column of this database: ${cols.filter((x) => x.type === 'relation').map((x) => `“${x.name}”`).join(', ') || 'it has none yet'}.`);
    const field = String(c.rollup?.field ?? ROW_NAME);
    const of = field.toLowerCase() === ROW_NAME ? ROW_NAME : columnsOf(n.tree, rel.target!).find((x) => x.name.toLowerCase() === field.toLowerCase())?.id;
    if (!of) throw new ToolError(`No column “${field}” in the related database.`);
    const fn = (CALCS as readonly string[]).includes(String(c.rollup?.calculate)) ? (c.rollup!.calculate as Calc) : 'count';
    setRollup(n.tree, db, col(), { rel: rel.id, of, fn });
  }
  return id;
}

function addRows(n: Notes, db: Note, rows: unknown): Array<{ id: string; title: string; url: string }> {
  if (!Array.isArray(rows)) throw new ToolError('rows must be a list.');
  if (rows.length > MAX_ROWS) throw new ToolError(`At most ${MAX_ROWS} rows a call.`);
  const t0 = readTree(n.tree);
  const tpl = defaultTemplate(t0, n.tree, db.id);
  return rows.map((r) => {
    const spec = (r ?? {}) as { title?: string; values?: unknown; markdown?: string };
    const id = newEntry(n.tree, db.id, tpl, (x) => n.doc(x));
    setNote(n.tree, id, { title: String(spec.title ?? '').trim() });
    setCells(n, db.id, id, spec.values);
    if (spec.markdown) n.doc(id).getXmlFragment(CONTENT).push(elements(parse(spec.markdown, readTree(n.tree), id)));
    return { id, title: String(spec.title ?? ''), url: '' };
  });
}

// ---------- tools ----------

type Args = Record<string, unknown>;
type Out = Record<string, unknown>;

/** Runs a tool. `url` makes a page's link. Throws ToolError for a mistake in what was asked. */
export function run(n: Notes, name: string, a: Args, url: (id: string) => string): Out {
  const t = () => readTree(n.tree);
  const linked = (x: Note) => ({ id: x.id, title: title(x), kind: kindOf(x), url: url(x.id) });
  switch (name) {
    case 'format_guide': return { guide: GUIDE };

    case 'search': {
      const tree = t();
      const hits = searchNotes(tree, (id) => noteText(n.doc(id)), String(a.query ?? ''));
      return { results: hits.slice(0, Math.max(1, Math.min(Number(a.limit) || 20, 100))).map((h) => ({ ...linked(h.note), in: where(tree, h.note), matched: h.where, snippet: h.snippet })) };
    }

    case 'list_pages': {
      const tree = t();
      const top = a.parent ? find(tree, a.parent) : null;
      const depth = Math.max(1, Math.min(Number(a.depth) || 2, 5));
      const walk = (parent: string, d: number): Out[] => children(tree, parent).filter((x) => !x.template).map((x) => {
        const out: Out = { ...linked(x), ...iconOut(x) };
        if (x.kind === 'database') out.rows = children(tree, x.id).filter((r) => !r.template).length;
        else if (d < depth) { const pages = walk(x.id, d + 1); if (pages.length) out.pages = pages; }
        else if (children(tree, x.id).length) out.more = true;
        return out;
      });
      return { ...(top ? { page: linked(top) } : {}), pages: walk(top?.id ?? '', 1) };
    }

    case 'read_page': {
      const tree = t();
      const p = find(tree, a.page, 'page', false);
      const doc = n.doc(p.id);
      const cover = coverOf(n.tree, p.id);
      const out: Out = { ...linked(p), in: where(tree, p), ...iconOut(p), ...(cover ? { cover: REF + cover.file } : {}), edited: dateText(new Date(p.updated || p.created)) };
      if (isRow(tree, p)) out.values = rowValues(n, tree, p);
      if (p.kind === 'database') out.note = 'A database: read_database lists its columns and rows.';
      if (p.kind === WHITEBOARD) {
        out.items = readBoard(doc).map(boardItem(tree));
        out.markdown = boardMarkdown(doc, names(n.tree));
      } else {
        out.markdown = noteMarkdown(p.id, doc, n.tree);
        out.blocks = blocksOf(doc).map((b, index) => ({ index, markdown: blockMarkdown(b, n.tree) }));
      }
      const inside = children(tree, p.id).filter((x) => !x.template && p.kind !== 'database');
      if (inside.length) out.pages_inside = inside.map(linked);
      return out;
    }

    case 'read_database': {
      const tree = t();
      const db = findDatabase(tree, a.database);
      const cols = columnsOf(n.tree, db.id);
      const rows = rowsOf(tree, n.tree, db.id, cols);
      const limit = Math.max(1, Math.min(Number(a.limit) || 200, 1000));
      return {
        ...linked(db), in: where(tree, db),
        columns: cols.map((c) => ({
          name: c.name, type: c.type,
          ...(c.options.length ? { options: c.options.map((o) => o.name) } : {}),
          ...(c.type === 'relation' ? { database: title(tree.notes.get(c.target!)) } : {}),
          ...(c.type === 'formula' ? { formula: c.formula } : {}),
          ...(c.type === 'rollup' ? { rollup: { relation: cols.find((x) => x.id === c.rel)?.name, field: c.of === ROW_NAME ? ROW_NAME : columnsOf(n.tree, cols.find((x) => x.id === c.rel)?.target ?? '').find((x) => x.id === c.of)?.name, calculate: c.fn } } : {}),
        })),
        views: viewsOf(n.tree, db.id).map((v) => ({ name: v.name, layout: v.kind })),
        total: rows.length,
        rows: rows.slice(0, limit).map((r) => ({ id: r.note.id, title: title(r.note), url: url(r.note.id), values: Object.fromEntries(cols.map((c) => [c.name, outValue(c, r.values.get(c.id), tree)]).filter(([, v]) => v !== null && !(Array.isArray(v) && !v.length))) })),
      };
    }

    case 'create_page': {
      const tree = t();
      const parent = a.parent ? find(tree, a.parent) : null;
      if (parent?.kind === 'database') throw new ToolError(`“${title(parent)}” is a database: add_rows adds rows to it.`);
      const name = String(a.title ?? '').trim();
      const id = createNote(n.tree, parent?.id ?? '', name, a.whiteboard ? WHITEBOARD : '');
      if (a.icon) putIcon(n, id, a.icon);
      if (a.cover) putCover(n, { id, kind: a.whiteboard ? WHITEBOARD : '' }, a.cover);
      if (a.markdown) n.doc(id).getXmlFragment(CONTENT).push(elements(parse(a.markdown, readTree(n.tree), id)));
      linkIn(n, parent, id, 'page');
      return { made: linked(readTree(n.tree).notes.get(id)!) };
    }

    case 'create_database': {
      const tree = t();
      const parent = a.parent ? find(tree, a.parent) : null;
      if (parent?.kind === 'database') throw new ToolError('A database can’t go inside a database.');
      const id = createNote(n.tree, parent?.id ?? '', String(a.title ?? '').trim(), 'database');
      if (a.icon) putIcon(n, id, a.icon);
      for (const c of Array.isArray(a.columns) ? a.columns : []) makeColumn(n, id, c);
      const db = readTree(n.tree).notes.get(id)!;
      const rows = a.rows ? addRows(n, db, a.rows) : [];
      linkIn(n, parent, id, a.inline === false ? 'page' : 'inline');
      return { made: linked(db), columns: columnsOf(n.tree, id).map((c) => c.name), rows: rows.map((r) => ({ ...r, url: url(r.id) })) };
    }

    case 'append': {
      const tree = t();
      const p = textPage(tree, a.page);
      const frag = n.doc(p.id).getXmlFragment(CONTENT);
      const content = parse(a.markdown, tree, p.id);
      if (!content.length) throw new ToolError('Nothing to add.');
      let at = frag.length;
      if (a.after !== undefined && a.after !== null) {
        at = checkBlock(n, p, Number(a.after), a.expect) + 1;
      }
      frag.insert(at, elements(content));
      touched(n, p.id);
      return { page: linked(p), added: content.length, at };
    }

    case 'replace_block': {
      const tree = t();
      const p = textPage(tree, a.page);
      const i = checkBlock(n, p, Number(a.index), a.expect, true);
      const content = parse(a.markdown, tree, p.id);
      const frag = n.doc(p.id).getXmlFragment(CONTENT);
      n.doc(p.id).transact(() => { frag.delete(i, 1); if (content.length) frag.insert(i, elements(content)); });
      touched(n, p.id);
      return { page: linked(p), replaced: i, with: content.length };
    }

    case 'update_page': {
      const p = find(t(), a.page);
      if (a.title !== undefined) setNote(n.tree, p.id, { title: String(a.title).trim() });
      if (a.icon !== undefined) putIcon(n, p.id, a.icon);
      if (a.cover !== undefined) putCover(n, p, a.cover);
      if (a.full_width !== undefined) setNote(n.tree, p.id, { full: a.full_width === true });
      return { page: linked(readTree(n.tree).notes.get(p.id)!) };
    }

    case 'move_page': {
      const tree = t();
      const p = find(tree, a.page);
      const into = a.parent ? find(tree, a.parent) : null;
      if (into && within(tree, into.id, p.id)) throw new ToolError('A page can’t go inside itself.');
      if (into?.kind === 'database' && (p.kind === 'database' || p.kind === WHITEBOARD || p.kind === TEMPLATES || p.template)) throw new ToolError('Only pages can go in a database (as rows).');
      if (p.parent === (into?.id ?? '')) return { page: linked(p), note: 'It’s already there.' };
      setNote(n.tree, p.id, { parent: into?.id ?? '' });
      forgetPlace(n.tree, p.id);
      if (into && p.kind !== 'database' && !n.doc(into.id).getXmlFragment(CONTENT).toString().includes(p.id)) linkIn(n, into, p.id, 'page');
      return { page: linked(p), now_in: into ? linked(into) : 'the top level' };
    }

    case 'trash_page': {
      const p = find(t(), a.page);
      setNote(n.tree, p.id, { trashed: Date.now() });
      return { trashed: linked(p), note: 'restore_page brings it back.' };
    }

    case 'restore_page': {
      const tree = t();
      const p = find(tree, a.page, 'page', true);
      setNote(n.tree, p.id, { trashed: 0, ...(p.parent && inTrash(tree, p.parent) ? { parent: '' } : {}) });
      return { restored: linked(p) };
    }

    case 'add_rows': {
      const db = findDatabase(t(), a.database);
      return { database: linked(db), rows: addRows(n, db, a.rows).map((r) => ({ ...r, url: url(r.id) })) };
    }

    case 'update_rows': {
      if (!Array.isArray(a.rows)) throw new ToolError('rows must be a list.');
      if (a.rows.length > MAX_ROWS) throw new ToolError(`At most ${MAX_ROWS} rows a call.`);
      const done = a.rows.map((r) => {
        const spec = (r ?? {}) as { row?: string; title?: string; values?: unknown };
        const tree = readTree(n.tree);
        const row = find(tree, spec.row, 'row');
        if (!isRow(tree, row)) throw new ToolError(`“${title(row)}” isn’t a database row.`);
        if (spec.title !== undefined) setNote(n.tree, row.id, { title: String(spec.title).trim() });
        setCells(n, row.parent, row.id, spec.values);
        return { id: row.id, title: title(readTree(n.tree).notes.get(row.id)), url: url(row.id) };
      });
      return { rows: done };
    }

    case 'add_column': {
      const db = findDatabase(t(), a.database);
      const id = makeColumn(n, db.id, a.column);
      return { database: linked(db), column: columnsOf(n.tree, db.id).find((c) => c.id === id)?.name };
    }

    case 'add_view': {
      const db = findDatabase(t(), a.database);
      const cols = columnsOf(n.tree, db.id);
      const col = (name: unknown, what: string, ok: (c: Column) => boolean = () => true) => {
        const s = String(name ?? '').trim();
        if (s.toLowerCase() === 'name') return 'name';
        const c = cols.find((x) => x.name.toLowerCase() === s.toLowerCase());
        if (!c || !ok(c)) throw new ToolError(`No ${what} column “${s}”.`);
        return c.id;
      };
      const layout = ((LAYOUTS as readonly string[]).includes(String(a.layout)) ? a.layout : 'table') as Layout;
      const filters: Filter[] = (Array.isArray(a.filters) ? a.filters : []).map((f) => {
        const x = f as { column?: string; op?: string; value?: unknown };
        if (!(OPS as readonly string[]).includes(String(x.op))) throw new ToolError(`“${x.op}” isn’t a filter: ${OPS.join(', ')}.`);
        const c = col(x.column, 'a');
        const column = cols.find((y) => y.id === c);
        // Choices are filtered by option id.
        const v = column && (column.type === 'choice' || column.type === 'multi') ? column.options.find((o) => o.name.toLowerCase() === String(x.value ?? '').toLowerCase())?.id ?? String(x.value ?? '') : String(x.value ?? '');
        return { c, op: x.op as Op, v };
      });
      const sorts: Sort[] = (Array.isArray(a.sorts) ? a.sorts : []).map((s) => ({ c: col((s as { column?: string }).column, 'a'), d: (s as { descending?: boolean }).descending === true }));
      const id = addView(n.tree, db.id, String(a.name ?? '').trim() || 'View');
      const v: View = viewsOf(n.tree, db.id).find((x) => x.id === id)!;
      saveView(n.tree, db.id, {
        ...v, kind: layout, filters, any: a.match === 'any', sorts,
        group: a.group_by ? col(a.group_by, 'a') : '',
        by: a.board_by ? col(a.board_by, 'a choice', (c) => c.type === 'choice') : '',
        date: a.calendar_by ? col(a.calendar_by, 'a date', (c) => c.type === 'date' || c.type === 'created' || c.type === 'edited') : '',
        fields: Array.isArray(a.card_fields) ? a.card_fields.map((f) => col(f, 'a')) : null,
        hidden: Array.isArray(a.hidden) ? a.hidden.map((f) => col(f, 'a')) : [],
      });
      return { database: linked(db), view: v.name, layout };
    }

    case 'add_to_whiteboard': {
      const tree = t();
      const b = find(tree, a.board, 'whiteboard');
      if (b.kind !== WHITEBOARD) throw new ToolError(`“${title(b)}” isn’t a whiteboard.`);
      const items = Array.isArray(a.items) ? a.items : [];
      if (items.length > MAX_ITEMS) throw new ToolError(`At most ${MAX_ITEMS} items a call.`);
      const doc = n.doc(b.id);
      const made: string[] = [];
      const there = readBoard(doc);
      const start = there.length ? bounds(there) : { x: 0, y: 0, w: 0, h: 0 };
      let slot = 0;
      const place = (w: number) => { const col = slot % 4, row = Math.floor(slot++ / 4); return { x: start.x + start.w + 80 + col * (w + 40), y: start.y + row * 220 }; };
      const end = (ref: unknown) => {
        const s = String(ref ?? '');
        const i = /^#(\d+)$/.exec(s);
        const id = i ? made[Number(i[1])] : s;
        if (!id || !readBoard(doc).some((x) => x.id === id)) throw new ToolError(`A connector’s end “${s}” isn’t an item on the board${i ? ' made earlier in this call' : ''}.`);
        return { item: id, x: 0, y: 0 };
      };
      for (const raw of items) {
        const it = (raw ?? {}) as Record<string, unknown>;
        const type = (it.type === 'connector' ? 'line' : it.type) as ItemType;
        if (!['sticky', 'shape', 'text', 'card', 'line'].includes(type)) throw new ToolError(`“${it.type}” isn’t an item: sticky, shape, text, card or connector.`);
        const patch: Patch = {};
        if (type !== 'line') {
          const size = type === 'card' && it.full === true ? FULL_SIZE : DEFAULT_SIZE[type];
          const at = typeof it.x === 'number' && typeof it.y === 'number' ? { x: it.x, y: it.y } : place(size.w);
          Object.assign(patch, at, { w: typeof it.w === 'number' ? it.w : size.w, h: typeof it.h === 'number' ? it.h : size.h });
        }
        if (it.colour) patch.colour = it.colour as Patch['colour'];
        if (it.shape) patch.shape = it.shape as Patch['shape'];
        if (type === 'card') {
          const p = find(readTree(n.tree), it.page);
          patch.page = p.id;
          patch.full = it.full === true;
        }
        if (type === 'line') {
          patch.from = end(it.from);
          patch.to = end(it.to);
          if (it.style) patch.style = it.style as Patch['style'];
          if (it.arrows) patch.arrows = it.arrows as Patch['arrows'];
          if (it.dash !== undefined) patch.dash = it.dash === true;
        }
        made.push(addItem(doc, type, patch, type === 'line' || type === 'card' ? '' : String(it.text ?? '')));
      }
      setNote(n.tree, b.id, { updated: Date.now() });
      return { board: linked(b), items: made };
    }

    case 'update_whiteboard': {
      const tree = t();
      const b = find(tree, a.board, 'whiteboard');
      if (b.kind !== WHITEBOARD) throw new ToolError(`“${title(b)}” isn’t a whiteboard.`);
      const doc = n.doc(b.id);
      const ids = new Set(readBoard(doc).map((x) => x.id));
      for (const raw of Array.isArray(a.items) ? a.items : []) {
        const it = (raw ?? {}) as Record<string, unknown>;
        const id = String(it.id ?? '');
        if (!ids.has(id)) throw new ToolError(`No item “${id}” on the board.`);
        const patch: Patch = {};
        for (const k of ['x', 'y', 'w', 'h'] as const) if (typeof it[k] === 'number') patch[k] = it[k] as number;
        if (it.colour) patch.colour = it.colour as Patch['colour'];
        if (it.shape) patch.shape = it.shape as Patch['shape'];
        setItem(doc, id, patch);
        if (typeof it.text === 'string') {
          const rich = richOf(doc, id);
          if (rich) doc.transact(() => { rich.delete(0, rich.length); rich.insert(0, elements(parse(it.text, readTree(n.tree), b.id))); });
          else { const text = textOf(doc, id); if (text) setText(text, it.text as string); }
        }
      }
      const before = readBoard(doc);
      const removed = removeItems(doc, (Array.isArray(a.remove) ? a.remove : []).map(String).filter((id) => ids.has(id)));
      // As in Quill (watchCards): a page that lives in the board goes to the trash with its card.
      const trashed = before.filter((x) => x.type === 'card' && removed.includes(x.id) && tree.notes.get(x.page)?.parent === b.id && !tree.notes.get(x.page)?.trashed)
        .map((x) => { setNote(n.tree, x.page, { trashed: Date.now() }); return linked(tree.notes.get(x.page)!); });
      setNote(n.tree, b.id, { updated: Date.now() });
      return { board: linked(b), removed, ...(trashed.length ? { trashed, note: 'restore_page brings them back.' } : {}) };
    }
  }
  throw new ToolError(`No tool “${name}”.`);
}

/** The block at `i`, checked against what the agent read (when given; required for a replacement). */
function checkBlock(n: Notes, p: Note, i: number, expect: unknown, required = false): number {
  const blocks = blocksOf(n.doc(p.id));
  if (!Number.isInteger(i) || i < 0 || i >= blocks.length) throw new ToolError(`“${title(p)}” has blocks 0 to ${blocks.length - 1}: read_page numbers them.`);
  if (expect === undefined || expect === null) {
    if (required) throw new ToolError('Send expect: the block’s Markdown as read_page gave it.');
    return i;
  }
  const now = blockMarkdown(blocks[i], n.tree);
  if (now.trim() !== String(expect).trim()) throw new ToolError(`Block ${i} isn’t what you read: it changed, or the number is off. It is now:\n${now}\nRead the page again.`);
  return i;
}

/** Links a new page or database from its parent, as making one in Quill does: in the text, or as a card on a board. */
function linkIn(n: Notes, parent: Note | null, id: string, kind: 'page' | 'inline') {
  if (!parent || parent.kind === 'database') return;
  if (parent.kind === WHITEBOARD) { placeMissing(readTree(n.tree), n.doc(parent.id), parent.id); return; }
  appendLink(n.doc(parent.id), kind, id);
  setNote(n.tree, parent.id, { updated: Date.now() });
}

function rowValues(n: Notes, tree: Tree, row: Note): Out {
  const cols = columnsOf(n.tree, row.parent);
  // A template or a row in the trash isn't among the rows: read it as if it were.
  const r = rowsOf({ ...tree, kids: new Map([[row.parent, [{ ...row, template: false, trashed: 0 }]]]) }, n.tree, row.parent, cols)[0];
  return Object.fromEntries(cols.map((c) => [c.name, outValue(c, r?.values.get(c.id), tree)]).filter(([, v]) => v !== null && !(Array.isArray(v) && !v.length)));
}

const boardItem = (tree: Tree) => (it: Item) => ({
  id: it.id, type: it.type === 'line' ? 'connector' : it.type,
  ...(it.type === 'line' ? { from: it.from.item || `(${it.from.x}, ${it.from.y})`, to: it.to.item || `(${it.to.x}, ${it.to.y})`, style: it.style, arrows: it.arrows } : { x: it.x, y: it.y, w: it.w, h: it.h }),
  ...(it.text ? { text: it.text } : {}),
  ...(it.type === 'sticky' || it.type === 'shape' ? { colour: it.colour } : {}),
  ...(it.type === 'shape' ? { shape: it.shape } : {}),
  ...(it.type === 'card' ? { page: it.page, title: title(tree.notes.get(it.page)) } : {}),
});

const GUIDE = `Quill keeps a person's private notes, and workspaces they share with others: list_workspaces names those, and every tool takes one as workspace. Pages in one can't link to pages in another. Everything is a page in a tree: a page can hold other pages, to any depth.
Kinds of page: a page (text), a database (its rows are pages, with values in columns), and a whiteboard (a canvas of items).
A page inside another is linked from its text; create_page adds that link. Trashing a page trashes the pages inside it; restore_page brings it back.

Text is Markdown, and these keep Quill's own blocks:
- Headings #, ##, ###; **bold**, *italic*, ~~strike~~, \`code\`, [links](https://…), <mark>highlight</mark>
- Lists: - bullets, 1. numbers, - [ ] to-dos (- [x] done), nested by indenting two spaces
- > a quote; > 💡 a callout (a quote that starts with an emoji is a callout with that icon)
- <details>\\n<summary>Title</summary>\\n\\nWhat it hides\\n\\n</details> is a toggle
- $$\\nLaTeX\\n$$ is an equation on its own line, $x^2$ one in a line
- \`\`\`lang code blocks, | tables |, --- dividers
- [[Page title]] (or [[page id]]) is a page: a link when it's inside the page being written, else a mention
- ![caption](https://…) on a line of its own is an image: Quill fetches it and keeps its own copy. A data: URL works too. Inside a line it becomes a link.
- ![caption](quill-file:<id>) and [name](quill-file:<id>) are images and files already in Quill: keep them as read_page gives them.

A page's icon is an emoji or any image, and a page can have a cover image. Give an image as its https address, a data: URL, SVG source (<svg …>, so you can draw an icon yourself) or the quill-file:<id> of one already in Quill. PNG, JPEG, GIF, WebP, AVIF, BMP, ICO and SVG, up to 20 MB.

Editing text: read_page numbers a page's blocks. append adds after the last block, or after one block. replace_block swaps a block, and needs its Markdown as you read it (expect), so a block someone has changed since isn't overwritten.

Databases: columns are text, number, date (YYYY-MM-DD), choice, multi (multiple choice), checkbox, url, email, phone, relation (links to rows of a database), rollup (reads through a relation: count, count_values, sum, average, min, max, earliest, latest, show), formula, created and edited (filled in by themselves). Values are set by column name; an option that doesn't exist yet is added.
Formulas use field names (prop("Name with spaces")), numbers, "text", + - * / %, comparisons, and or not, if() round() floor() ceil() abs() min() max() concat() length() lower() upper() contains() empty() now() dateBetween(a, b, "days").
Views: table, board (by a choice column), gallery, calendar (by a date column) or list, each with filters (contains, not_contains, is, is_not, eq, ne, gt, lt, ge, le, before, after, empty, filled, checked, unchecked), sorts and grouping.

Whiteboards: stickies, shapes (rect, ellipse, diamond), text, cards (a page or database on the board) and connectors between items. Colours: ${BOARD_COLOURS.join(', ')}. Positions are in board units; a sticky is 180 by 160.

Give the person the link (url) to each page you made or changed.`;
