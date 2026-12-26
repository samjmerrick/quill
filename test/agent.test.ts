// The agent tools (src/agent/tools.ts) on documents in memory, no PocketBase: what each makes is what Quill itself
// would have made. Sending it is tested in sync.pb.test.ts.
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { atomic } from '../src/agent/accounts';
import { run, ToolError, TOOLS, type Notes } from '../src/agent/tools';
import { columnsOf, rowsOf, show } from '../src/lib/databases';
import { CONTENT, createNote, linkedIds, readTree, setNote } from '../src/lib/notes';
import { toMarkdown } from '../src/lib/readable';
import { viewsOf } from '../src/lib/views';
import { readBoard } from '../src/lib/whiteboard';

function notes(): Notes & { docs: Map<string, Y.Doc> } {
  const docs = new Map<string, Y.Doc>();
  const tree = new Y.Doc();
  return { tree, docs, doc: (id) => { let d = docs.get(id); if (!d) { d = new Y.Doc(); docs.set(id, d); } return d; } };
}
const url = (id: string) => `https://q/n/${id}`;
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const call = (n: Notes, name: string, args: Record<string, unknown> = {}) => run(n, name, args, url) as Any;
const tree = (n: Notes) => readTree(n.tree);

describe('agent tools', () => {
  it('lists every tool with a schema, and runs each name it lists', () => {
    const n = notes();
    expect(new Set(TOOLS.map((t) => t.name)).size).toBe(TOOLS.length);
    for (const t of TOOLS) expect(t.inputSchema).toMatchObject({ type: 'object' });
    expect(() => call(n, 'nope')).toThrow(ToolError);
    expect(call(n, 'format_guide').guide).toContain('Markdown');
  });

  it('makes a page inside another, linked from its text, with Markdown that keeps Quill’s blocks', () => {
    const n = notes();
    const trip = createNote(n.tree, '', 'Lisbon trip');
    const made = call(n, 'create_page', { parent: 'Lisbon trip', title: 'Packing', icon: '🧳', markdown: '## Clothes\n\n- [ ] Jumper\n- [x] Boots\n\n> 💡 Pack light\n\n<details>\n<summary>Maybe</summary>\n\nUmbrella\n\n</details>' }).made;
    expect(made).toMatchObject({ title: 'Packing', kind: 'page', url: url(made.id) });
    expect(tree(n).notes.get(made.id)).toMatchObject({ parent: trip, icon: '🧳' });
    expect(linkedIds(n.doc(trip)).has(made.id)).toBe(true);
    expect(toMarkdown(n.doc(made.id))).toBe('## Clothes\n- [ ] Jumper\n- [x] Boots\n\n> 💡 Pack light\n\n<details>\n<summary>Maybe</summary>\n\nUmbrella\n\n</details>');
  });

  it('reads a page with numbered blocks, and edits one only if it is as read', () => {
    const n = notes();
    const p = call(n, 'create_page', { title: 'Plan', markdown: 'First\n\nSecond\n\nThird' }).made.id;
    const read = call(n, 'read_page', { page: p });
    expect(read.blocks).toEqual([{ index: 0, markdown: 'First' }, { index: 1, markdown: 'Second' }, { index: 2, markdown: 'Third' }]);
    call(n, 'replace_block', { page: p, index: 1, expect: 'Second', markdown: 'Second, **changed**' });
    call(n, 'append', { page: p, markdown: 'After first', after: 0, expect: 'First' });
    call(n, 'append', { page: p, markdown: 'Last' });
    expect(toMarkdown(n.doc(p))).toBe('First\n\nAfter first\n\nSecond, **changed**\n\nThird\n\nLast');
    // Changed since it was read (by a person, or another device): refused, and nothing changes.
    expect(() => call(n, 'replace_block', { page: p, index: 2, expect: 'Second', markdown: 'x' })).toThrow(/isn’t what you read/);
    call(n, 'replace_block', { page: p, index: 0, expect: 'First', markdown: '' });
    expect(call(n, 'read_page', { page: 'Plan' }).blocks[0].markdown).toBe('After first');
  });

  it('keeps a link to every page inside a page when its block is written over', () => {
    const n = notes();
    const p = call(n, 'create_page', { title: 'Home' }).made.id;
    const kid = call(n, 'create_page', { parent: p, title: 'Kid' }).made.id;
    const read = call(n, 'read_page', { page: p });
    expect(read.blocks).toEqual([{ index: 0, markdown: '[[Kid]]' }]);
    call(n, 'replace_block', { page: p, index: 0, expect: '[[Kid]]', markdown: 'No link here' });
    expect(linkedIds(n.doc(p)).has(kid)).toBe(true);
    expect(tree(n).notes.get(kid)!.trashed).toBe(0);
  });

  it('writes [[Title]] as a link to a page inside, and a mention of one elsewhere', () => {
    const n = notes();
    const a = call(n, 'create_page', { title: 'A' }).made.id;
    const inside = call(n, 'create_page', { parent: a, title: 'Inside' }).made.id;
    const other = call(n, 'create_page', { title: 'Elsewhere' }).made.id;
    call(n, 'append', { page: a, markdown: 'See [[Inside]] and [[Elsewhere]] and [[Nothing]]' });
    const xml = n.doc(a).getXmlFragment(CONTENT).toString();
    expect(xml).toContain(`<pagelink id="${inside}">`);
    expect(xml).toContain(`<mention date="" id="${other}">`);
    expect(xml).toContain('[[Nothing]]');
  });

  it('makes a database with typed columns and rows, and changes rows by column name', () => {
    const n = notes();
    const home = createNote(n.tree, '', 'Home');
    const out = call(n, 'create_database', {
      parent: home, title: 'Books', columns: [
        { name: 'Status', type: 'choice', options: ['To read', 'Reading', 'Read'] },
        { name: 'Pages', type: 'number' }, { name: 'Started', type: 'date' }, { name: 'Tags', type: 'multi' }, { name: 'Owned', type: 'checkbox' },
        { name: 'Left', type: 'formula', formula: 'Pages * 2' },
      ], rows: [{ title: 'Dune', values: { Status: 'Reading', Pages: 412, Started: '2026-12-01', Tags: ['sci-fi', 'classic'], Owned: true }, markdown: 'A note on it' }],
    });
    const db = out.made.id;
    expect(tree(n).notes.get(db)).toMatchObject({ kind: 'database', parent: home });
    expect(n.doc(home).getXmlFragment(CONTENT).toString()).toContain(`<databaseembed id="${db}">`);
    const cols = columnsOf(n.tree, db);
    const [row] = rowsOf(tree(n), n.tree, db, cols);
    const shown = Object.fromEntries(cols.map((c) => [c.name, show(c, row.values.get(c.id))]));
    expect(shown).toMatchObject({ Status: 'Reading', Pages: '412', Started: '2026-12-01', Tags: 'sci-fi, classic', Owned: 'Yes', Left: '824' });
    expect(toMarkdown(n.doc(row.note.id))).toBe('A note on it');

    call(n, 'update_rows', { rows: [{ row: row.note.id, title: 'Dune (1965)', values: { Status: 'Read', Tags: ['classic'], Owned: null, Pages: '1,000' } }] });
    const read = call(n, 'read_database', { database: 'Books' });
    expect(read.rows[0]).toMatchObject({ title: 'Dune (1965)', values: { Status: 'Read', Tags: ['classic'], Pages: 1000, Started: '2026-12-01' } });
    expect(read.rows[0].values.Owned).toBeUndefined();
    expect(() => call(n, 'update_rows', { rows: [{ row: row.note.id, values: { Nope: 1 } }] })).toThrow(/No column “Nope”/);
    expect(() => call(n, 'update_rows', { rows: [{ row: row.note.id, values: { Pages: 'many' } }] })).toThrow(/isn’t a number/);
    expect(() => call(n, 'add_rows', { database: 'Home', rows: [] })).toThrow(/not a database/);
  });

  it('links rows through a relation, both ways, and rolls them up', () => {
    const n = notes();
    const authors = call(n, 'create_database', { title: 'Authors', rows: [{ title: 'Le Guin' }, { title: 'Herbert' }] }).made.id;
    const books = call(n, 'create_database', { title: 'Books', columns: [{ name: 'Author', type: 'relation', relation: { database: 'Authors', back_name: 'Books' } }] }).made.id;
    call(n, 'add_rows', { database: books, rows: [{ title: 'Dune', values: { Author: ['Herbert'] } }, { title: 'Earthsea', values: { Author: 'Le Guin' } }] });
    call(n, 'add_column', { database: authors, column: { name: 'Count', type: 'rollup', rollup: { relation: 'Books', field: 'name', calculate: 'count' } } });
    const read = call(n, 'read_database', { database: authors });
    const herbert = read.rows.find((r: Any) => r.title === 'Herbert');
    expect(herbert.values.Books).toEqual([{ id: expect.any(String), title: 'Dune' }]);
    expect(herbert.values.Count).toBe('1');
    expect(() => call(n, 'add_rows', { database: books, rows: [{ title: 'X', values: { Author: ['Dune'] } }] })).toThrow(/isn’t a row of “Authors”/);
  });

  it('adds a view with a layout, filters and sorts by name', () => {
    const n = notes();
    const db = call(n, 'create_database', { title: 'Tasks', columns: [{ name: 'Status', type: 'choice', options: ['Todo', 'Done'] }, { name: 'Due', type: 'date' }] }).made.id;
    call(n, 'add_view', { database: db, name: 'Board', layout: 'board', board_by: 'Status', filters: [{ column: 'Status', op: 'is_not', value: 'Done' }], sorts: [{ column: 'Due', descending: true }] });
    const [v] = viewsOf(n.tree, db);
    const cols = columnsOf(n.tree, db);
    const status = cols.find((c) => c.name === 'Status')!;
    expect(v).toMatchObject({ name: 'Board', kind: 'board', by: status.id, filters: [{ c: status.id, op: 'is_not', v: status.options[1].id }], sorts: [{ c: cols[1].id, d: true }] });
    expect(() => call(n, 'add_view', { database: db, name: 'Cal', layout: 'calendar', calendar_by: 'Status' })).toThrow(/No a date column/);
  });

  it('moves, trashes and restores pages as Quill does', () => {
    const n = notes();
    const a = call(n, 'create_page', { title: 'A' }).made.id;
    const b = call(n, 'create_page', { title: 'B' }).made.id;
    call(n, 'move_page', { page: b, parent: a });
    expect(tree(n).notes.get(b)!.parent).toBe(a);
    expect(linkedIds(n.doc(a)).has(b)).toBe(true);
    expect(() => call(n, 'move_page', { page: a, parent: b })).toThrow(/inside itself/);
    call(n, 'trash_page', { page: 'A' });
    expect(tree(n).notes.get(a)!.trashed).toBeGreaterThan(0);
    expect(() => call(n, 'read_page', { page: 'A' })).toThrow(/No page/);
    call(n, 'restore_page', { page: 'A' });
    expect(tree(n).notes.get(a)!.trashed).toBe(0);
    call(n, 'update_page', { page: a, title: 'Renamed', icon: '📌', full_width: true });
    expect(tree(n).notes.get(a)).toMatchObject({ title: 'Renamed', icon: '📌', full: true });
  });

  it('finds pages by title or link, and asks which when titles repeat', () => {
    const n = notes();
    const x = createNote(n.tree, '', 'Same');
    createNote(n.tree, '', 'Same');
    expect(() => call(n, 'read_page', { page: 'Same' })).toThrow(/2 pages are called “Same”/);
    expect(call(n, 'read_page', { page: `https://apps.example/quill/n/${x}` }).id).toBe(x);
    setNote(n.tree, x, { title: 'Unique words here' });
    call(n, 'append', { page: x, markdown: 'Looking for marmalade' });
    expect(call(n, 'search', { query: 'marmalade' }).results.map((r: Any) => r.id)).toEqual([x]);
    expect(call(n, 'list_pages', {}).pages.map((p: Any) => p.title).sort()).toEqual(['Same', 'Unique words here']);
  });

  it('puts stickies, cards and connectors on a whiteboard, and takes them off', () => {
    const n = notes();
    const b = call(n, 'create_page', { title: 'Board', whiteboard: true }).made.id;
    const page = call(n, 'create_page', { parent: b, title: 'On the board' }).made.id;
    expect(readBoard(n.doc(b)).filter((i) => i.type === 'card')).toHaveLength(1); // a page made in a board gets a card
    const out = call(n, 'add_to_whiteboard', { board: b, items: [
      { type: 'sticky', text: 'Idea', colour: 'pink' }, { type: 'shape', text: 'Step', shape: 'diamond' }, { type: 'connector', from: '#0', to: '#1', arrows: 'both' },
    ] });
    const items = readBoard(n.doc(b));
    expect(items.find((i) => i.id === out.items[0])).toMatchObject({ type: 'sticky', text: 'Idea', colour: 'pink' });
    expect(items.find((i) => i.id === out.items[2])).toMatchObject({ type: 'line', from: { item: out.items[0] }, to: { item: out.items[1] }, arrows: 'both' });
    call(n, 'update_whiteboard', { board: b, items: [{ id: out.items[0], text: 'Better idea', x: 10 }] });
    expect(readBoard(n.doc(b)).find((i) => i.id === out.items[0])).toMatchObject({ text: 'Better idea', x: 10 });
    const card = readBoard(n.doc(b)).find((i) => i.type === 'card')!;
    const gone = call(n, 'update_whiteboard', { board: b, remove: [out.items[0], card.id] });
    expect(gone.removed).toEqual(expect.arrayContaining([out.items[0], out.items[2], card.id]));
    expect(tree(n).notes.get(page)!.trashed).toBeGreaterThan(0);
    expect(call(n, 'read_page', { page: b }).items).toHaveLength(1);
  });

  it('takes back everything a call changed when it fails partway', () => {
    const n = notes();
    const db = call(n, 'create_database', { title: 'Books', columns: [{ name: 'Pages', type: 'number' }] }).made.id;
    const before = Y.encodeStateVector(n.tree);
    expect(() => atomic(n, (x) => run(x, 'add_rows', { database: db, rows: [{ title: 'Fine', values: { Pages: 1 } }, { title: 'Bad', values: { Pages: 'lots' } }] }, url))).toThrow(ToolError);
    expect(rowsOf(tree(n), n.tree, db, columnsOf(n.tree, db))).toHaveLength(0);
    expect([...tree(n).notes.values()].map((x) => x.title)).toEqual(['Books']);
    expect(Y.encodeStateVector(n.tree)).not.toEqual(before); // taken back by new changes, which sync like any other
  });
});
