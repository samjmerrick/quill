// What a note's text can hold besides formatting: a link to a page, anywhere in a line, like Notion, and an
// embedded database, a table of its own between paragraphs. Both point at a note by id; the editor draws them
// (src/ui/editor.tsx) and the Markdown copy (readable.ts) writes them as [[Title]] and ![[Title]].
import { mergeAttributes, Node } from '@tiptap/core';

export interface TitleOf {
  title?: (id: string) => string;
  /** Draws the node into `dom` (the editor's, see editor.tsx); returns a function that removes it. */
  mount?: (dom: HTMLElement, id: string) => () => void;
  /** Draws an @ mention (mention.ts). */
  mountMention?: (dom: HTMLElement, attrs: { id: string; date: string }) => () => void;
}

/** A node drawn by `mount`, redrawn if it's pointed at another note. */
const view = (mount: TitleOf['mount'], tag: string, own: boolean) => mount && (({ node }: { node: { type: { name: string }; attrs: Record<string, unknown> } }) => {
  const dom = document.createElement(tag);
  dom.contentEditable = 'false';
  let id = String(node.attrs.id);
  let stop = mount(dom, id);
  return {
    dom,
    update: (n: { type: { name: string }; attrs: Record<string, unknown> }) => {
      if (n.type.name !== node.type.name) return false;
      if (n.attrs.id !== id) { stop(); id = String(n.attrs.id); stop = mount(dom, id); }
      return true;
    },
    stopEvent: () => own, // a table takes its own clicks and keys
    ignoreMutation: () => true,
    destroy: () => stop(),
  };
});

export const PageLink = Node.create<TitleOf>({
  name: 'pageLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addOptions: () => ({}),
  addAttributes: () => ({ id: { default: '' } }),
  addNodeView() { return (view(this.options.mount, 'span', false) ?? null) as never; },
  parseHTML: () => [{ tag: 'a[data-page]', getAttrs: (el) => ({ id: (el as HTMLElement).getAttribute('data-page') ?? '' }) }],
  renderHTML({ node, HTMLAttributes }) {
    return ['a', mergeAttributes(HTMLAttributes, { 'data-page': node.attrs.id, class: 'pagelink' }), this.options.title?.(node.attrs.id) ?? 'Page'];
  },
  renderText({ node }) { return this.options.title?.(node.attrs.id) ?? ''; },
  renderMarkdown(node) { return `[[${this.options.title?.(node.attrs?.id ?? '') ?? node.attrs?.id ?? ''}]]`; },
});

export const DatabaseEmbed = Node.create<TitleOf>({
  name: 'databaseEmbed',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addOptions: () => ({}),
  addAttributes: () => ({ id: { default: '' } }),
  addNodeView() { return (view(this.options.mount, 'div', true) ?? null) as never; },
  parseHTML: () => [{ tag: 'div[data-database]', getAttrs: (el) => ({ id: (el as HTMLElement).getAttribute('data-database') ?? '' }) }],
  renderHTML({ node, HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { 'data-database': node.attrs.id, class: 'db-embed' })]; },
  renderText({ node }) { return this.options.title?.(node.attrs.id) ?? ''; },
  renderMarkdown(node) { return `![[${this.options.title?.(node.attrs?.id ?? '') ?? node.attrs?.id ?? ''}]]`; },
});
