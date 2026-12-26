// Blocks and marks beyond StarterKit's, each with a Markdown form (readable.ts): to-do lists, toggles, callouts,
// columns, equations, a table of contents, text colour and highlight. What's only a way of looking at a note (an open
// toggle, a folded heading, find in page) never touches the document; see folds.ts and find.ts.
//
// Anything here is stored in the notes' Yjs documents, which older builds can't read: adding a node or mark type
// means a new FORMAT (src/lib/sync.ts).
import { type Editor, Extension, InputRule, Mark, mergeAttributes, Node } from '@tiptap/core';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { canJoin } from '@tiptap/pm/transform';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import katex from 'katex';
import { headingKey, isFolded, setFolded, toggleKey } from './folds';

/** What the editor's UI lends the blocks: pickers drawn by Preact, and which note this is. */
export interface BlockUi {
  note?: string;
  /** Lets the person choose a callout's icon, next to `at`. */
  pickIcon?: (at: HTMLElement, current: string, set: (icon: string) => void) => void;
  /** Lets the person edit an equation's source, next to `at`. */
  editMath?: (at: HTMLElement, latex: string, block: boolean, set: (latex: string) => void) => void;
}

const randomId = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
const el = (tag: string, cls: string) => { const e = document.createElement(tag); e.className = cls; return e; };
const keepFocus = (e: Event) => e.preventDefault();
type Json = { type?: string; attrs?: Record<string, unknown>; content?: Json[]; text?: string };

// ---------- shared keys for wrappers (toggle, callout) ----------

/** In the first block of a `name`, at its very start. */
function atWrapperStart(state: EditorState, name: string) {
  const { $from, empty } = state.selection;
  if (!empty || $from.depth < 2 || $from.parentOffset !== 0) return null;
  const w = $from.node(-1);
  return w.type.name === name && $from.index(-1) === 0 ? { node: w, pos: $from.before(-1) } : null;
}

/** Backspace at the start of a toggle or callout takes its blocks out of it. */
function unwrap(editor: Editor, name: string) {
  const at = atWrapperStart(editor.state, name);
  if (!at) return false;
  const tr = editor.state.tr.replaceWith(at.pos, at.pos + at.node.nodeSize, at.node.content);
  tr.setSelection(TextSelection.near(tr.doc.resolve(at.pos + 1)));
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

/** Enter in an empty last paragraph of a toggle or callout leaves it, as in a list. */
function exitWrapper(editor: Editor, name: string) {
  const { $from, empty } = editor.state.selection;
  if (!empty || $from.depth < 2 || $from.parent.content.size || $from.parent.type.name !== 'paragraph') return false;
  const w = $from.node(-1);
  if (w.type.name !== name || $from.index(-1) === 0 || $from.index(-1) !== w.childCount - 1) return false;
  const after = $from.after(-1);
  const tr = editor.state.tr.delete($from.before(), $from.after());
  const at = tr.mapping.map(after);
  tr.insert(at, editor.schema.nodes.paragraph.create());
  tr.setSelection(TextSelection.create(tr.doc, at + 1));
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

// ---------- to-do list ----------

export const ToDoList = TaskList;
export const ToDoItem = TaskItem.configure({ nested: true, a11y: { checkboxLabel: (_n, checked) => (checked ? 'Done' : 'To do') } });

// ---------- toggle ----------

export const Toggle = Node.create<{ ui: BlockUi }>({
  name: 'toggle',
  group: 'block',
  content: 'paragraph block*', // the first paragraph is its summary, shown when it's closed
  defining: true,
  addOptions: () => ({ ui: {} }),
  addAttributes: () => ({ id: { default: '' } }),
  parseHTML: () => [{ tag: 'div[data-toggle]', getAttrs: (e) => ({ id: (e as HTMLElement).getAttribute('data-toggle') || randomId() }) }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-toggle': node.attrs.id, class: 'toggle' }), 0],
  renderMarkdown(node: Json, h) {
    const [summary, ...rest] = node.content ?? [];
    const head = `<details>\n<summary>${summary ? h.renderChildren(summary.content ?? []) : ''}</summary>`;
    return rest.length ? `${head}\n\n${h.renderChildren(rest, '\n\n')}\n\n</details>` : `${head}\n</details>`;
  },
  addNodeView() {
    return ({ node }) => {
      const dom = el('div', 'toggle');
      const caret = el('button', 'toggle-caret') as HTMLButtonElement;
      caret.type = 'button';
      caret.contentEditable = 'false';
      caret.setAttribute('aria-label', 'Open or close');
      const body = el('div', 'toggle-body');
      dom.append(caret, body);
      let id = String(node.attrs.id);
      const draw = () => {
        const open = isFolded(toggleKey(id));
        dom.classList.toggle('open', open);
        caret.setAttribute('aria-expanded', String(open));
      };
      caret.addEventListener('mousedown', keepFocus);
      caret.addEventListener('click', () => { setFolded(toggleKey(id), !isFolded(toggleKey(id))); draw(); });
      draw();
      return {
        dom, contentDOM: body,
        update: (n: PMNode) => { if (n.type !== node.type) return false; id = String(n.attrs.id); draw(); return true; },
        stopEvent: (e: Event) => caret.contains(e.target as globalThis.Node),
        ignoreMutation: (m: { type: string; target: globalThis.Node }) => m.type !== 'selection' && !body.contains(m.target),
      };
    };
  },
  addInputRules() {
    return [new InputRule({
      find: /^>>\s$/,
      handler: ({ state, range, chain }) => {
        const $start = state.doc.resolve(range.from);
        if ($start.parent.type.name !== 'paragraph') return null;
        const id = randomId();
        setFolded(toggleKey(id), true); // a new toggle opens, to write inside it
        chain().deleteRange(range).wrapIn(this.name, { id }).run();
      },
    })];
  },
  addKeyboardShortcuts() {
    return {
      Backspace: () => unwrap(this.editor, this.name),
      Enter: () => {
        const { state } = this.editor;
        const { $from, empty } = state.selection;
        if (exitWrapper(this.editor, this.name)) return true;
        // At the end of a closed toggle's summary: a new line after the toggle, not hidden inside it.
        if (!empty || $from.depth < 2 || $from.parentOffset !== $from.parent.content.size) return false;
        const t = $from.node(-1);
        if (t.type.name !== this.name || $from.index(-1) !== 0 || isFolded(toggleKey(String(t.attrs.id)))) return false;
        const after = $from.after(-1);
        const tr = state.tr.insert(after, state.schema.nodes.paragraph.create());
        tr.setSelection(TextSelection.create(tr.doc, after + 1));
        this.editor.view.dispatch(tr.scrollIntoView());
        return true;
      },
    };
  },
});

/** A new toggle's attributes: open here, so its inside can be written. */
export function newToggle() {
  const id = randomId();
  setFolded(toggleKey(id), true);
  return { id };
}

// ---------- callout ----------

export const Callout = Node.create<{ ui: BlockUi }>({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,
  addOptions: () => ({ ui: {} }),
  addAttributes: () => ({ icon: { default: '💡' } }),
  parseHTML: () => [{ tag: 'div[data-callout]', getAttrs: (e) => ({ icon: (e as HTMLElement).getAttribute('data-callout') || '💡' }) }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-callout': node.attrs.icon, class: 'callout' }), 0],
  renderMarkdown(node: Json, h) {
    const lines = h.renderChildren(node.content ?? [], '\n\n').split('\n');
    return lines.map((l, i) => (i === 0 ? `> ${String(node.attrs?.icon ?? '💡')} ${l}` : l.trim() ? `> ${l}` : '>')).join('\n');
  },
  addNodeView() {
    const ui = this.options.ui;
    return ({ node, getPos, editor }) => {
      const dom = el('div', 'callout');
      const icon = el('button', 'callout-icon') as HTMLButtonElement;
      icon.type = 'button';
      icon.contentEditable = 'false';
      icon.setAttribute('aria-label', 'Change icon');
      const body = el('div', 'callout-body');
      dom.append(icon, body);
      let cur = String(node.attrs.icon);
      icon.textContent = cur;
      icon.addEventListener('mousedown', keepFocus);
      icon.addEventListener('click', () => {
        if (!editor.isEditable) return;
        ui.pickIcon?.(icon, cur, (v) => {
          const pos = getPos();
          if (typeof pos === 'number') editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, 'icon', v || '💡'));
        });
      });
      return {
        dom, contentDOM: body,
        update: (n: PMNode) => { if (n.type !== node.type) return false; cur = String(n.attrs.icon); icon.textContent = cur; return true; },
        stopEvent: (e: Event) => icon.contains(e.target as globalThis.Node),
        ignoreMutation: (m: { type: string; target: globalThis.Node }) => m.type !== 'selection' && !body.contains(m.target),
      };
    };
  },
  addKeyboardShortcuts() {
    return { Backspace: () => unwrap(this.editor, this.name), Enter: () => exitWrapper(this.editor, this.name) };
  },
});

// ---------- columns ----------

export const Columns = Node.create({
  name: 'columns',
  group: 'block',
  content: 'column+', // made with two or three; any number stays valid when two devices change it at once
  defining: true,
  parseHTML: () => [{ tag: 'div[data-columns]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-columns': '', class: 'columns' }), 0],
  // Markdown has no columns: they're written one after another.
  renderMarkdown: (node: Json, h) => (node.content ?? []).map((c) => h.renderChildren(c.content ?? [], '\n\n')).filter(Boolean).join('\n\n'),
});

export const Column = Node.create({
  name: 'column',
  content: 'block+',
  isolating: true,
  parseHTML: () => [{ tag: 'div[data-column]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-column': '', class: 'column' }), 0],
  renderMarkdown: (node: Json, h) => h.renderChildren(node.content ?? [], '\n\n'),
});

export const columnsOf = (n: number) => ({
  type: 'columns',
  content: Array.from({ length: n }, () => ({ type: 'column', content: [{ type: 'paragraph' }] })),
});

// ---------- equations ----------

const drawMath = (dom: HTMLElement, latex: string, block: boolean) => {
  dom.classList.toggle('empty', !latex.trim());
  if (!latex.trim()) { dom.textContent = block ? 'Add an equation' : 'Equation'; return; }
  try { katex.render(latex, dom, { throwOnError: false, displayMode: block }); } catch { dom.textContent = latex; }
};

let editNext = false;
/** The next empty equation drawn was just added here, so it opens for its source to be typed. */
export const mathAdded = () => { editNext = true; };

const mathView = (ui: BlockUi, block: boolean) => ({ node, getPos, editor }: { node: PMNode; getPos: () => number | undefined; editor: Editor }) => {
  const dom = el(block ? 'div' : 'span', block ? 'math-block' : 'math-inline');
  dom.contentEditable = 'false';
  let latex = String(node.attrs.latex ?? '');
  drawMath(dom, latex, block);
  const edit = () => {
    if (!editor.isEditable) return;
    ui.editMath?.(dom, latex, block, (v) => {
      const pos = getPos();
      if (typeof pos === 'number') editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, 'latex', v));
    });
  };
  dom.addEventListener('click', edit);
  if (editNext && !latex) { editNext = false; requestAnimationFrame(edit); }
  return {
    dom,
    update: (n: PMNode) => {
      if (n.type !== node.type) return false;
      if (n.attrs.latex !== latex) { latex = String(n.attrs.latex ?? ''); drawMath(dom, latex, block); }
      return true;
    },
    ignoreMutation: () => true,
  };
};

export const MathBlock = Node.create<{ ui: BlockUi }>({
  name: 'mathBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addOptions: () => ({ ui: {} }),
  addAttributes: () => ({ latex: { default: '' } }),
  parseHTML: () => [{ tag: 'div[data-math]', getAttrs: (e) => ({ latex: (e as HTMLElement).getAttribute('data-math') ?? '' }) }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-math': node.attrs.latex, class: 'math-block' }), node.attrs.latex],
  renderText: ({ node }) => String(node.attrs.latex ?? ''),
  renderMarkdown: (node: Json) => `$$\n${String(node.attrs?.latex ?? '').trim()}\n$$`,
  addNodeView() { return mathView(this.options.ui, true) as never; },
  addInputRules() {
    return [new InputRule({
      find: /^\$\$\s$/,
      handler: ({ state, range }) => {
        const $start = state.doc.resolve(range.from);
        if ($start.parent.type.name !== 'paragraph' || $start.parent.textContent.trim() !== '$$') return null;
        const from = $start.before();
        state.tr.replaceWith(from, $start.after(), this.type.create());
        state.tr.setSelection(TextSelection.near(state.tr.doc.resolve(from)));
        mathAdded();
      },
    })];
  },
});

export const MathInline = Node.create<{ ui: BlockUi }>({
  name: 'mathInline',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addOptions: () => ({ ui: {} }),
  addAttributes: () => ({ latex: { default: '' } }),
  parseHTML: () => [{ tag: 'span[data-math]', getAttrs: (e) => ({ latex: (e as HTMLElement).getAttribute('data-math') ?? '' }) }],
  renderHTML: ({ node, HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, { 'data-math': node.attrs.latex, class: 'math-inline' }), node.attrs.latex],
  renderText: ({ node }) => String(node.attrs.latex ?? ''),
  renderMarkdown: (node: Json) => `$${String(node.attrs?.latex ?? '').trim()}$`,
  addNodeView() { return mathView(this.options.ui, false) as never; },
  addInputRules() {
    // $x^2$ typed in a line. A price ("$5 or $10") has a space before its second $, so it stays text.
    return [new InputRule({
      find: /(?:^|[\s(])\$([^$\s](?:[^$]*[^$\s])?)\$$/,
      handler: ({ state, range, match }) => {
        const from = range.from + match[0].indexOf('$'); // after the space or bracket before it
        state.tr.replaceWith(from, range.to, this.type.create({ latex: match[1] }));
      },
    })];
  },
});

// ---------- table of contents ----------

export interface Heading { level: number; text: string; pos: number }
export function headingsOf(doc: PMNode): Heading[] {
  const out: Heading[] = [];
  doc.descendants((n, pos) => {
    if (n.type.name === 'heading') { if (n.textContent.trim()) out.push({ level: Number(n.attrs.level), text: n.textContent, pos }); return false; }
    return n.type.name !== 'tableOfContents';
  });
  return out;
}

/** The headings of a note's JSON, for the Markdown copy of its table of contents. */
export function headingsOfJson(doc: Json): Array<{ level: number; text: string }> {
  const out: Array<{ level: number; text: string }> = [];
  const text = (n: Json): string => (n.text ?? '') + (n.content ?? []).map(text).join('');
  const walk = (n: Json) => {
    if (n.type === 'heading') { const t = text(n); if (t.trim()) out.push({ level: Number(n.attrs?.level ?? 1), text: t }); return; }
    (n.content ?? []).forEach(walk);
  };
  walk(doc);
  return out;
}

export const TableOfContents = Node.create({
  name: 'tableOfContents',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  parseHTML: () => [{ tag: 'div[data-toc]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-toc': '', class: 'toc' })],
  // readable.ts fills in `headings` before writing, since a node's Markdown can't see the rest of the note.
  renderMarkdown: (node: Json) => {
    const hs = (node.attrs?.headings as Array<{ level: number; text: string }> | undefined) ?? [];
    const top = Math.min(...hs.map((x) => x.level));
    return hs.map((x) => `${'  '.repeat(x.level - top)}- ${x.text}`).join('\n');
  },
  addNodeView() {
    return ({ editor }) => {
      const dom = el('div', 'toc');
      dom.contentEditable = 'false';
      let last = '';
      const draw = () => {
        const hs = headingsOf(editor.state.doc);
        const sig = JSON.stringify(hs.map((x) => [x.level, x.text]));
        if (sig === last) return;
        last = sig;
        dom.replaceChildren();
        if (!hs.length) { dom.append(Object.assign(el('div', 'toc-empty'), { textContent: 'Headings in this note will be listed here.' })); return; }
        const top = Math.min(...hs.map((x) => x.level));
        hs.forEach((x, i) => {
          const b = el('button', 'toc-it') as HTMLButtonElement;
          b.type = 'button';
          b.textContent = x.text;
          b.style.paddingLeft = `${(x.level - top) * 14}px`;
          b.addEventListener('mousedown', keepFocus);
          b.addEventListener('click', () => {
            const h = headingsOf(editor.state.doc)[i];
            const target = h && editor.view.nodeDOM(h.pos);
            if (target instanceof HTMLElement) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
          dom.append(b);
        });
      };
      draw();
      editor.on('update', draw);
      return { dom, ignoreMutation: () => true, destroy: () => { editor.off('update', draw); } };
    };
  },
});

// ---------- text colour and highlight ----------

/** The palette, as names (stored) mapped to the app's colour tokens (styles.css). */
export const COLOURS = ['grey', 'red', 'orange', 'yellow', 'green', 'violet'] as const;
export type Colour = (typeof COLOURS)[number];
const colourOf = (e: HTMLElement, attr: string) => {
  const c = e.getAttribute(attr) ?? '';
  return (COLOURS as readonly string[]).includes(c) ? c : 'grey';
};

export const TextColour = Mark.create({
  name: 'textColor',
  addAttributes: () => ({ color: { default: 'grey' } }),
  parseHTML: () => [{ tag: 'span[data-color]', getAttrs: (e) => ({ color: colourOf(e as HTMLElement, 'data-color') }) }],
  renderHTML: ({ mark }) => ['span', { 'data-color': mark.attrs.color, class: `tc-${mark.attrs.color}` }, 0],
  // No renderMarkdown: Markdown has no colour, so the text is written plain.
});

export const Highlight = Mark.create({
  name: 'highlight',
  addAttributes: () => ({ color: { default: 'yellow' } }),
  parseHTML: () => [{ tag: 'mark', getAttrs: (e) => ({ color: colourOf(e as HTMLElement, 'data-bg') }) }],
  renderHTML: ({ mark }) => ['mark', { 'data-bg': mark.attrs.color, class: `bg-${mark.attrs.color}` }, 0],
  renderMarkdown: (node: Json, h) => `<mark>${h.renderChildren(node)}</mark>`,
});

// ---------- lists that meet ----------

const LISTS = new Set(['bulletList', 'orderedList', 'taskList']);

/** Joins lists of the same kind that sit next to each other, as deleting the line between two to-do lists leaves
 *  them: one list, without the gap between blocks. Returns whether it joined any. */
export function joinLists(tr: Transaction): boolean {
  const at: number[] = [];
  tr.doc.descendants((node, pos, parent, i) => {
    if (i > 0 && parent && LISTS.has(node.type.name) && parent.child(i - 1).type === node.type) at.push(pos);
    return !node.isTextblock;
  });
  // From the end, so earlier positions stay right.
  for (const pos of at.reverse()) if (canJoin(tr.doc, pos)) tr.join(pos);
  return at.length > 0;
}

/** Lists that come to meet after an edit on this device are joined (another device's edits were joined there). */
export const JoinLists = Extension.create({
  name: 'joinLists',
  addProseMirrorPlugins: () => [new Plugin({
    key: new PluginKey('joinLists'),
    appendTransaction: (trs, _old, state) => {
      if (!trs.some((t) => t.docChanged && !t.getMeta(ySyncPluginKey))) return null;
      const tr = state.tr;
      return joinLists(tr) ? tr : null;
    },
  })],
});

// ---------- headings that fold ----------

const foldKey = new PluginKey('headingFolds');

/** A caret beside each heading folds away what's under it, up to the next heading of its level or higher. Only
 *  top-level headings fold; it's remembered on this device (folds.ts) and never changes the note. */
export const HeadingFolds = Extension.create<{ ui: BlockUi }>({
  name: 'headingFolds',
  addOptions: () => ({ ui: {} }),
  addProseMirrorPlugins() {
    const note = () => this.options.ui.note ?? '';
    return [new Plugin({
      key: foldKey,
      props: {
        decorations: (state) => {
          const decos: Decoration[] = [];
          const seen = new Map<string, number>();
          let hiding = 0; // the level of the folded heading being hidden under, or 0
          state.doc.forEach((node, pos) => {
            if (node.type.name === 'heading') {
              const level = Number(node.attrs.level);
              const text = node.textContent;
              const nth = seen.get(`${level}:${text}`) ?? 0;
              seen.set(`${level}:${text}`, nth + 1);
              if (hiding && level <= hiding) hiding = 0;
              if (!hiding) {
                if (!text.trim()) return;
                const key = headingKey(note(), level, text, nth);
                const folded = isFolded(key);
                decos.push(Decoration.widget(pos + 1, (view) => caret(view, key, folded), { side: -1, key: `${key}|${folded}`, ignoreSelection: true }));
                if (folded) { decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'folded' })); hiding = level; }
                return;
              }
            }
            if (hiding) decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'folded-away' }));
          });
          return DecorationSet.create(state.doc, decos);
        },
      },
    })];
  },
});

function caret(view: EditorView, key: string, folded: boolean) {
  const b = el('button', `fold-caret${folded ? ' folded' : ''}`) as HTMLButtonElement;
  b.type = 'button';
  b.contentEditable = 'false';
  b.setAttribute('aria-label', folded ? 'Show what’s under this heading' : 'Fold what’s under this heading');
  b.setAttribute('aria-expanded', String(!folded));
  b.addEventListener('mousedown', keepFocus);
  b.addEventListener('click', (e) => {
    e.preventDefault();
    setFolded(key, !folded);
    view.dispatch(view.state.tr.setMeta(foldKey, true));
  });
  return b;
}

export const blockExtensions = (ui: BlockUi) => [
  ToDoList, ToDoItem,
  Toggle.configure({ ui }), Callout.configure({ ui }),
  Columns, Column,
  MathBlock.configure({ ui }), MathInline.configure({ ui }),
  TableOfContents,
  TextColour, Highlight,
  HeadingFolds.configure({ ui }),
  JoinLists,
];
