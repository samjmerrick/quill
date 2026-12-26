// The blocks a note can hold, as the editor offers them: the / menu, and what the block handle (⠿ beside a block on a
// computer, "Turn into" in the selection toolbar on a phone) does to a block. New kinds of block are one entry in
// BLOCKS (and in TURN_INTO if text can become them).
import type { Editor, JSONContent } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import type { JSX } from 'preact';
import { COLOURS, type Colour, columnsOf, mathAdded, newToggle } from '../lib/rich-blocks';
import { Copy, Page, Table, Trash, Whiteboard } from './icons';
import { Clip, Picture } from './icons';
import { pickFiles } from '../lib/media';
import type { Item } from './overlay';

/** A page, a table in the text, or a database as a page of its own: each is a new note, linked here. */
export type Made = 'page' | 'inline' | 'full' | 'whiteboard';
export interface Block { label: string; hint: string; icon: JSX.Element; keys: string; run: (e: Editor, make: (kind: Made) => void) => void }

export const Glyph = ({ children }: { children: string }) => <span class="rt-glyph">{children}</span>;

/** Puts `content` where the cursor is: in place of an empty paragraph, else after the cursor's block. The cursor goes
 *  `into` positions into what was put. */
function insertBlock(e: Editor, content: JSONContent | JSONContent[], into: number) {
  const { $from } = e.state.selection;
  const empty = $from.parent.type.name === 'paragraph' && !$from.parent.content.size && $from.depth > 0;
  const at = empty ? $from.before() : $from.after();
  e.chain().focus().insertContentAt(empty ? { from: at, to: $from.after() } : at, content).setTextSelection(at + into).run();
}

export const BLOCKS: Block[] = [
  { label: 'Text', hint: '', icon: <Glyph>¶</Glyph>, keys: 'paragraph plain', run: (e) => e.chain().focus().setParagraph().run() },
  { label: 'Heading 1', hint: '#', icon: <Glyph>H1</Glyph>, keys: 'h1 title', run: (e) => e.chain().focus().setHeading({ level: 1 }).run() },
  { label: 'Heading 2', hint: '##', icon: <Glyph>H2</Glyph>, keys: 'h2 section', run: (e) => e.chain().focus().setHeading({ level: 2 }).run() },
  { label: 'Heading 3', hint: '###', icon: <Glyph>H3</Glyph>, keys: 'h3', run: (e) => e.chain().focus().setHeading({ level: 3 }).run() },
  { label: 'Bulleted list', hint: '-', icon: <Glyph>•</Glyph>, keys: 'bullet ul unordered', run: (e) => e.chain().focus().toggleBulletList().run() },
  { label: 'Numbered list', hint: '1.', icon: <Glyph>1.</Glyph>, keys: 'numbered ol ordered', run: (e) => e.chain().focus().toggleOrderedList().run() },
  { label: 'To-do list', hint: '[]', icon: <Glyph>☐</Glyph>, keys: 'todo task checkbox check list', run: (e) => e.chain().focus().toggleTaskList().run() },
  { label: 'Toggle', hint: '>>', icon: <Glyph>▸</Glyph>, keys: 'toggle collapse fold details expand', run: (e) => e.chain().focus().wrapIn('toggle', newToggle()).run() },
  { label: 'Quote', hint: '>', icon: <Glyph>”</Glyph>, keys: 'blockquote', run: (e) => e.chain().focus().toggleBlockquote().run() },
  { label: 'Callout', hint: '', icon: <Glyph>!</Glyph>, keys: 'callout note tip info warning box', run: (e) => e.chain().focus().wrapIn('callout').run() },
  { label: 'Code block', hint: '```', icon: <Glyph>{'{}'}</Glyph>, keys: 'pre codeblock', run: (e) => e.chain().focus().toggleCodeBlock().run() },
  { label: 'Columns', hint: '', icon: <Glyph>▥</Glyph>, keys: 'columns 2 two side layout', run: (e) => insertBlock(e, columnsOf(2), 3) },
  { label: '3 columns', hint: '', icon: <Glyph>▥</Glyph>, keys: 'columns three side layout', run: (e) => insertBlock(e, columnsOf(3), 3) },
  { label: 'Equation', hint: '$$', icon: <Glyph>∑</Glyph>, keys: 'equation math latex katex formula tex block', run: (e) => { mathAdded(); insertBlock(e, [{ type: 'mathBlock' }, { type: 'paragraph' }], 2); } },
  { label: 'Inline equation', hint: '$', icon: <Glyph>∑</Glyph>, keys: 'equation math latex katex formula tex inline', run: (e) => { mathAdded(); e.chain().focus().insertContent({ type: 'mathInline' }).run(); } },
  { label: 'Table of contents', hint: '', icon: <Glyph>≡</Glyph>, keys: 'toc contents outline headings', run: (e) => insertBlock(e, [{ type: 'tableOfContents' }, { type: 'paragraph' }], 2) },
  { label: 'Page', hint: '', icon: <Page size={14} />, keys: 'new subpage link', run: (_e, make) => make('page') },
  { label: 'Database – inline', hint: '', icon: <Table size={14} />, keys: 'database table rows columns embed', run: (_e, make) => make('inline') },
  { label: 'Database – full page', hint: '', icon: <Table size={14} />, keys: 'database table rows columns', run: (_e, make) => make('full') },
  { label: 'Whiteboard', hint: '', icon: <Whiteboard size={14} />, keys: 'whiteboard canvas board draw sticky stickies diagram', run: (_e, make) => make('whiteboard') },
  { label: 'Image', hint: '', icon: <Picture size={14} />, keys: 'picture photo img upload', run: (e) => pickFiles(e, 'image') },
  { label: 'File', hint: '', icon: <Clip size={14} />, keys: 'attachment upload pdf document', run: (e) => pickFiles(e, 'file') },
  { label: 'Mention', hint: '@', icon: <Glyph>@</Glyph>, keys: 'mention at date today person', run: (e) => e.chain().focus().insertContent('@').run() },
  { label: 'Divider', hint: '---', icon: <Glyph>—</Glyph>, keys: 'hr rule line separator', run: (e) => e.chain().focus().setHorizontalRule().run() },
];

export const matching = (q: string) => {
  const s = q.toLowerCase();
  return BLOCKS.filter((b) => !s || b.label.toLowerCase().includes(s) || b.keys.split(' ').some((k) => k.startsWith(s)));
};

// ---------- the block a handle acts on ----------

/** A block: its position and node. */
export interface At { pos: number; node: PMNode }

const LISTS = new Set(['bulletList', 'orderedList', 'taskList']);

/** The block under a point: a top-level block, a block in a column (not when the point is in the gutter, where it's
 *  the columns themselves), or a list's item, the innermost one. */
export function blockAtPoint(view: EditorView, x: number, y: number, gutter: boolean): At | null {
  const pick = (parent: PMNode, start: number, byX: boolean): At | null => {
    let found: At | null = null;
    parent.forEach((node, offset) => {
      if (found) return;
      const dom = view.nodeDOM(start + offset);
      if (!(dom instanceof HTMLElement)) return;
      const r = dom.getBoundingClientRect();
      if (!r.height) return; // folded away
      if (y >= r.top - 5 && y <= r.bottom + 5 && (!byX || (x >= r.left - 12 && x <= r.right + 12))) found = { pos: start + offset, node };
    });
    return found;
  };
  const inside = (at: At): At => {
    if (at.node.type.name === 'columns' && !gutter) {
      const col = pick(at.node, at.pos + 1, true);
      const block = col && pick(col.node, col.pos + 1, false);
      return block ? inside(block) : at;
    }
    if (LISTS.has(at.node.type.name)) {
      const item = pick(at.node, at.pos + 1, false);
      return item ? inside(item) : at;
    }
    if (at.node.type.name === 'listItem' || at.node.type.name === 'taskItem') {
      let deeper: At | null = null;
      at.node.forEach((child, offset) => {
        if (!deeper && LISTS.has(child.type.name)) { const sub = pick(child, at.pos + 1 + offset + 1, false); if (sub) deeper = inside(sub); }
      });
      return deeper ?? at;
    }
    return at;
  };
  const top = pick(view.state.doc, 0, false);
  return top && inside(top);
}

/** The block the selection starts in, by the same rules (for the phone's toolbar). */
export function blockAtSelection(editor: Editor): At | null {
  const $p = editor.state.selection.$from;
  for (let d = $p.depth; d >= 1; d--) {
    const n = $p.node(d);
    if (n.type.name === 'listItem' || n.type.name === 'taskItem' || ['doc', 'column'].includes($p.node(d - 1).type.name)) return { pos: $p.before(d), node: n };
  }
  return null;
}

/** Still the same block, as the document is now (it may have changed since the menu opened). */
const fresh = (editor: Editor, at: At): At | null => {
  const n = editor.state.doc.nodeAt(at.pos);
  return n && n.type === at.node.type ? { pos: at.pos, node: n } : null;
};

/** Selects all of a block's text, so a command applies to all of it. */
const selectAll = (at: At) => ({ tr }: { tr: import('@tiptap/pm/state').Transaction }) => {
  tr.setSelection(TextSelection.between(tr.doc.resolve(at.pos + 1), tr.doc.resolve(at.pos + at.node.nodeSize - 1)));
  return true;
};

// ---------- turn into ----------

type Chain = ReturnType<Editor['chain']>;
interface Target { label: string; icon: JSX.Element; apply: (c: Chain) => Chain }
export const TURN_INTO: Target[] = [
  { label: 'Text', icon: <Glyph>¶</Glyph>, apply: (c) => c },
  { label: 'Heading 1', icon: <Glyph>H1</Glyph>, apply: (c) => c.setHeading({ level: 1 }) },
  { label: 'Heading 2', icon: <Glyph>H2</Glyph>, apply: (c) => c.setHeading({ level: 2 }) },
  { label: 'Heading 3', icon: <Glyph>H3</Glyph>, apply: (c) => c.setHeading({ level: 3 }) },
  { label: 'Bulleted list', icon: <Glyph>•</Glyph>, apply: (c) => c.toggleBulletList() },
  { label: 'Numbered list', icon: <Glyph>1.</Glyph>, apply: (c) => c.toggleOrderedList() },
  { label: 'To-do list', icon: <Glyph>☐</Glyph>, apply: (c) => c.toggleTaskList() },
  { label: 'Toggle', icon: <Glyph>▸</Glyph>, apply: (c) => c.wrapIn('toggle', newToggle()) },
  { label: 'Quote', icon: <Glyph>”</Glyph>, apply: (c) => c.setBlockquote() },
  { label: 'Callout', icon: <Glyph>!</Glyph>, apply: (c) => c.wrapIn('callout') },
  { label: 'Code block', icon: <Glyph>{'{}'}</Glyph>, apply: (c) => c.setCodeBlock() },
];
/** Blocks made of text, which can be turned into one another. */
const TEXTY = new Set(['paragraph', 'heading', 'bulletList', 'orderedList', 'taskList', 'listItem', 'taskItem', 'blockquote', 'codeBlock', 'toggle', 'callout']);
export const canTurn = (at: At) => TEXTY.has(at.node.type.name);

export const turnIntoItems = (editor: Editor, at: At): Item[] => TURN_INTO.map((t) => ({
  label: t.label, icon: t.icon,
  run: () => {
    const b = fresh(editor, at);
    if (!b) return;
    const end = b.pos + b.node.nodeSize - 1;
    t.apply(editor.chain().focus().command(selectAll(b)).clearNodes()).run();
    editor.commands.setTextSelection(Math.min(editor.state.selection.to, end, editor.state.doc.content.size));
  },
}));

// ---------- colour ----------

const NAMES: Record<Colour, string> = { grey: 'Grey', red: 'Red', orange: 'Orange', yellow: 'Yellow', green: 'Green', violet: 'Violet' };
export const Swatch = ({ c, bg }: { c: Colour | ''; bg?: boolean }) =>
  <span class={`swatch${bg ? ' bg' : ''}${c ? ` sw-${c}` : ''}`} aria-hidden="true">{bg ? '' : 'A'}</span>;

/** Colours text (or its background): the selection, or all of a block. */
export function colourItems(editor: Editor, at: At | null): Item[] {
  const run = (fn: (c: Chain) => Chain) => () => {
    const b = at && fresh(editor, at);
    if (at && !b) return;
    let c = editor.chain().focus();
    if (b) c = c.command(selectAll(b));
    fn(c).run();
    if (b) editor.commands.setTextSelection(editor.state.selection.to);
  };
  return [
    { label: 'Default', icon: <Swatch c="" />, run: run((c) => c.unsetMark('textColor').unsetMark('highlight')) },
    ...COLOURS.map((col) => ({ label: `${NAMES[col]} text`, icon: <Swatch c={col} />, run: run((c) => c.setMark('textColor', { color: col })) })),
    ...COLOURS.map((col) => ({ label: `${NAMES[col]} background`, icon: <Swatch c={col} bg />, run: run((c) => c.setMark('highlight', { color: col })) })),
  ];
}

// ---------- the handle's menu ----------

/** Turn into ▸, Colour ▸, Duplicate, Delete. `sub` opens a submenu where the menu was. `convert` is what else the
 *  block can turn into (a list a database, a database a list: convert.tsx). */
export function blockItems(editor: Editor, at: At, sub: (items: Item[]) => void, convert: Item[] = []): Item[] {
  const items: Item[] = [];
  if (canTurn(at) || convert.length) items.push({ label: 'Turn into', icon: <Glyph>⇄</Glyph>, more: true, run: () => sub([...(canTurn(at) ? turnIntoItems(editor, at) : []), ...convert]) });
  if (canTurn(at) || at.node.type.name === 'columns') items.push({ label: 'Colour', icon: <Glyph>A</Glyph>, more: true, run: () => sub(colourItems(editor, at)) });
  items.push(
    { label: 'Duplicate', icon: <Copy />, run: () => duplicate(editor, at) },
    { label: 'Delete', icon: <Trash />, danger: true, run: () => remove(editor, at) },
  );
  return items;
}

/** A copy of the block, just after it. A copied toggle gets its own id, so it opens and closes on its own. */
function duplicate(editor: Editor, at: At) {
  const b = fresh(editor, at);
  if (!b) return;
  const copy = b.node.type.name === 'toggle' ? b.node.type.create({ ...b.node.attrs, ...newToggle() }, b.node.content) : b.node;
  const after = b.pos + b.node.nodeSize;
  const tr = editor.state.tr.insert(after, copy);
  editor.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(after + 1))).scrollIntoView());
  editor.view.focus();
}

function remove(editor: Editor, at: At) {
  const b = fresh(editor, at);
  if (!b) return;
  const $p = editor.state.doc.resolve(b.pos);
  const tr = editor.state.tr;
  // The last block of a note, a column or a list is replaced by an empty one, so what holds it stays valid.
  if ($p.parent.childCount === 1) {
    const blank = $p.parent.type.contentMatch.defaultType?.createAndFill();
    if (blank) tr.replaceWith(b.pos, b.pos + b.node.nodeSize, blank);
    else tr.delete(b.pos, b.pos + b.node.nodeSize);
  } else tr.delete(b.pos, b.pos + b.node.nodeSize);
  editor.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(b.pos, tr.doc.content.size)))).scrollIntoView());
  editor.view.focus();
}

/** `+`: a new line under the block with the / menu open on it (in place of an empty line, on it). */
export function addBelow(editor: Editor, at: At) {
  const b = fresh(editor, at);
  if (!b) return;
  const { schema } = editor.state;
  const tr = editor.state.tr;
  let cursor: number;
  if (b.node.type.name === 'paragraph' && !b.node.content.size) {
    tr.insertText('/', b.pos + 1);
    cursor = b.pos + 2;
  } else if (b.node.type.name === 'listItem' || b.node.type.name === 'taskItem') {
    const after = b.pos + b.node.nodeSize;
    tr.insert(after, b.node.type.create(null, schema.nodes.paragraph.create(null, schema.text('/'))));
    cursor = after + 3;
  } else {
    const after = b.pos + b.node.nodeSize;
    tr.insert(after, schema.nodes.paragraph.create(null, schema.text('/')));
    cursor = after + 2;
  }
  editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, cursor)).scrollIntoView());
  editor.view.focus();
}

/** Starts dragging a block by its handle: ProseMirror moves it where it's dropped. */
export function dragBlock(view: EditorView, at: At, e: DragEvent) {
  const n = view.state.doc.nodeAt(at.pos);
  if (!n || !e.dataTransfer) return;
  const sel = NodeSelection.create(view.state.doc, at.pos);
  view.dispatch(view.state.tr.setSelection(sel));
  const slice = sel.content();
  (view as unknown as { dragging: unknown }).dragging = { slice, move: true, node: sel };
  e.dataTransfer.effectAllowed = 'copyMove';
  e.dataTransfer.setData('text/plain', n.textContent);
  const dom = view.nodeDOM(at.pos);
  if (dom instanceof HTMLElement) e.dataTransfer.setDragImage(dom, 0, 0);
}
