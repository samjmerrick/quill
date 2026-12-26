// In a note's text: a block (a line, heading, bullet, to-do, quote…) becomes a page, linked where it was; a list becomes a database (each item a row; a to-do list's ticks a Done column), and a database
// shown in the text becomes a bulleted or to-do list of its rows' names. From the block handle's menu (Turn into)
// and, on a phone, the selection toolbar's Turn into.
import type { Editor, JSONContent } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { blockToPage, databaseToList, listToDatabase, type ListRow } from '../lib/convert';
import { title } from '../lib/notes';
import type { Session } from '../lib/session';
import { type At, Glyph } from './block-menu';
import { Page, Table } from './icons';
import { confirmThen, toast, type Item } from './overlay';

const LISTS = new Set(['bulletList', 'orderedList', 'taskList']);
const ITEMS = new Set(['listItem', 'taskItem']);

/** The outermost list a block is in (or is), and where it starts. */
function listAround(editor: Editor, at: At): { pos: number; node: PMNode } | null {
  const doc = editor.state.doc;
  if (at.pos > doc.content.size) return null;
  const $p = doc.resolve(at.pos);
  let found: { pos: number; node: PMNode } | null = LISTS.has(at.node.type.name) ? { pos: at.pos, node: at.node } : null;
  for (let d = $p.depth; d >= 1; d--) {
    const n = $p.node(d);
    if (LISTS.has(n.type.name)) found = { pos: $p.before(d), node: n };
    else if (!ITEMS.has(n.type.name)) break;
  }
  return found;
}

/** Plain text of a line, with pages and mentions as their names. */
const lineText = (s: Session, p: PMNode) => p.textBetween(0, p.content.size, ' ', (leaf) => {
  const id = String(leaf.attrs.id ?? '');
  if (id) return title(s.read.notes.get(id));
  return String(leaf.attrs.date ?? leaf.attrs.latex ?? '');
});

/** Whether a line is only plain text, so its row's name says all of it. */
const plain = (p: PMNode) => {
  let only = true;
  p.forEach((c) => { if (!c.isText || c.marks.length) only = false; });
  return only;
};

function rowsOf(s: Session, list: PMNode): ListRow[] {
  const rows: ListRow[] = [];
  list.forEach((item) => {
    const first = item.firstChild;
    const line = first?.type.name === 'paragraph' ? first : null;
    const rest: JSONContent[] = [];
    item.forEach((c, _o, i) => { if (i > 0 || !line || !plain(line)) rest.push(c.toJSON()); });
    rows.push({ title: line ? lineText(s, line) : '', checked: item.attrs.checked === true, rest });
  });
  return rows;
}

const TO_PAGE = new Set(['paragraph', 'heading', 'listItem', 'taskItem', 'blockquote', 'callout', 'toggle', 'codeBlock']);

/** A block as a page: its name (the block's first line) and what else it holds, which becomes the page's text. A line
 *  with formatting, links or mentions is kept whole in the text too, so nothing is lost from it. */
function asPage(s: Session, node: PMNode): { name: string; rest: JSONContent[] } {
  if (node.type.name === 'codeBlock') return { name: node.textContent.split('\n')[0].slice(0, 80), rest: [node.toJSON()] };
  if (node.isTextblock) return { name: lineText(s, node), rest: plain(node) ? [] : [{ ...node.toJSON(), type: 'paragraph', attrs: undefined }] };
  const first = node.firstChild;
  const line = first?.isTextblock ? first : null;
  const rest: JSONContent[] = [];
  node.forEach((c, _o, i) => { if (i > 0 || !line || !plain(line)) rest.push(c.toJSON()); });
  return { name: line ? lineText(s, line) : '', rest };
}

/** Turns a block into a page inside `note`: a list item keeps its bullet (or tick) with a link to the page in it,
 *  anything else is replaced by a line with the link. */
function toPage(s: Session, editor: Editor, at: At, note: string) {
  const n = editor.state.doc.nodeAt(at.pos);
  if (!n || n.type !== at.node.type) return;
  const { name, rest } = asPage(s, n);
  const id = blockToPage(s.treeDoc, (k) => s.sync.doc(k), editor.schema, note, name, rest);
  const link = { type: 'paragraph', content: [{ type: 'pageLink', attrs: { id } }] };
  const item = n.type.name === 'listItem' || n.type.name === 'taskItem';
  const block = item ? { type: n.type.name, attrs: n.attrs, content: [link] } : link;
  editor.chain().focus().insertContentAt({ from: at.pos, to: at.pos + n.nodeSize }, block).run();
  toast(`Made the page “${title(s.read.notes.get(id))}”`);
}

/** What the handle's Turn into offers besides other blocks: a page for a block, a database for a list, a list for a
 *  database in the text. `note` is the note being edited. */
export function convertItems(s: Session, editor: Editor, at: At, note: string | undefined): Item[] {
  if (!note) return [];
  const page: Item[] = TO_PAGE.has(at.node.type.name) ? [{ label: 'Page', icon: <Page size={14} />, run: () => toPage(s, editor, at, note) }] : [];
  if (at.node.type.name === 'databaseEmbed') {
    const db = String(at.node.attrs.id);
    if (s.read.notes.get(db)?.kind !== 'database') return [];
    const turn = (todo: boolean) => () => {
      const { list, more } = databaseToList(s.treeDoc, (id) => s.text(id), db, todo);
      const go = () => {
        const n = editor.state.doc.nodeAt(at.pos);
        if (n?.type.name !== 'databaseEmbed' || n.attrs.id !== db) return;
        editor.chain().focus().insertContentAt({ from: at.pos, to: at.pos + n.nodeSize }, list).run();
      };
      if (more) confirmThen('Turn into a list?', 'The list has each row’s name. Their text and other values stay with the database, which goes to the trash (you can restore it from there).', 'Turn into list', go);
      else go();
    };
    return [
      { label: 'Bulleted list', icon: <Glyph>•</Glyph>, run: turn(false) },
      { label: 'To-do list', icon: <Glyph>☐</Glyph>, run: turn(true) },
    ];
  }
  if (!listAround(editor, at)) return page;
  return [...page, {
    label: 'Database', icon: <Table size={14} />,
    run: () => {
      const l = listAround(editor, at);
      if (!l) return;
      const db = listToDatabase(s.treeDoc, (id) => s.sync.doc(id), editor.schema, note, rowsOf(s, l.node), l.node.type.name === 'taskList');
      editor.chain().focus().insertContentAt({ from: l.pos, to: l.pos + l.node.nodeSize }, { type: 'databaseEmbed', attrs: { id: db } }).run();
      toast(`Made a database with ${l.node.childCount === 1 ? '1 row' : `${l.node.childCount} rows`}`);
    },
  }];
}
