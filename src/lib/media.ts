// Files in a note's text: an image block (shown at the text width or narrower, with a caption) and a file chip in a
// line (its name and size; a click opens or downloads it). Both point at a file by id (files.ts). The editor draws
// them (src/ui/media.tsx); the Markdown copy writes ![caption](quill-file:<id>) and [name](quill-file:<id>).
//
// Pasting or dropping files into the text adds them: images as image blocks, anything else as file chips.
import { Extension, mergeAttributes, Node, type Editor } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { isImage, REF, type FileMeta } from './files';

export type Attrs = Record<string, unknown>;
/** Changes a node's attributes (a caption, a width), or takes it out of the text. */
export interface NodeApi { set: (patch: Attrs) => void; remove: () => void; select: () => void }
/** Draws an image or file node into `dom`. `update` is called when its attributes change or it's (de)selected;
 *  `destroy` when it's taken out. */
export type MediaMount = (dom: HTMLElement, kind: 'image' | 'file', api: NodeApi) => { update: (attrs: Attrs, selected: boolean) => void; destroy: () => void };
export interface MediaOptions { media?: MediaMount }

/** Square brackets and new lines would end the Markdown early. */
const md = (s: unknown) => String(s ?? '').replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim();
/** The narrowest an image can be made, as a share of the text's width. */
export const MIN_WIDTH = 15;
export const widthOf = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= MIN_WIDTH && n <= 100 ? n : 100; };

type PmNode = { type: unknown; attrs: Attrs; nodeSize: number };
const view = (mount: MediaMount | undefined, kind: 'image' | 'file') => mount && (({ node, getPos, editor }: { node: PmNode; getPos: () => number | undefined; editor: Editor }) => {
  const dom = document.createElement(kind === 'image' ? 'div' : 'span');
  dom.contentEditable = 'false';
  let current = node;
  let selected = false;
  const set = (patch: Attrs) => {
    const pos = getPos();
    if (typeof pos !== 'number') return;
    editor.view.dispatch(editor.view.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, ...patch }));
  };
  const remove = () => {
    const pos = getPos();
    if (typeof pos === 'number') editor.view.dispatch(editor.view.state.tr.delete(pos, pos + current.nodeSize));
  };
  const select = () => {
    const pos = getPos();
    if (typeof pos === 'number') editor.chain().focus(undefined, { scrollIntoView: false }).setNodeSelection(pos).run();
  };
  const drawn = mount(dom, kind, { set, remove, select });
  drawn.update(node.attrs, false);
  return {
    dom,
    update: (n: PmNode) => {
      if (n.type !== current.type) return false;
      current = n;
      drawn.update(n.attrs, selected);
      return true;
    },
    selectNode: () => { selected = true; dom.classList.add('ProseMirror-selectednode'); drawn.update(current.attrs, true); },
    deselectNode: () => { selected = false; dom.classList.remove('ProseMirror-selectednode'); drawn.update(current.attrs, false); },
    // A caption, a resize handle and buttons take their own clicks and keys.
    stopEvent: (e: Event) => !!(e.target as Element | null)?.closest?.('input, textarea, button, [data-own]'),
    ignoreMutation: () => true,
    destroy: () => drawn.destroy(),
  };
});

export const ImageBlock = Node.create<MediaOptions>({
  name: 'image',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addOptions: () => ({}),
  addAttributes: () => ({
    file: { default: '' },
    caption: { default: '' },
    /** A share of the text's width, MIN_WIDTH to 100. */
    width: { default: 100 },
  }),
  addNodeView() { return (view(this.options.media, 'image') ?? null) as never; },
  parseHTML: () => [{
    tag: 'figure[data-file]',
    getAttrs: (el) => ({ file: (el as HTMLElement).getAttribute('data-file') ?? '', caption: (el as HTMLElement).querySelector('figcaption')?.textContent ?? '', width: widthOf((el as HTMLElement).getAttribute('data-width')) }),
  }],
  renderHTML({ node, HTMLAttributes }) {
    return ['figure', mergeAttributes(HTMLAttributes, { 'data-file': node.attrs.file, 'data-width': node.attrs.width, class: 'img-block' }), ['figcaption', {}, String(node.attrs.caption ?? '')]];
  },
  renderText({ node }) { return String(node.attrs.caption ?? ''); },
  renderMarkdown(node) { return `![${md(node.attrs?.caption)}](${REF}${node.attrs?.file ?? ''})`; },
});

export const FileChip = Node.create<MediaOptions>({
  name: 'fileChip',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: true,
  addOptions: () => ({}),
  addAttributes: () => ({ file: { default: '' }, name: { default: '' }, size: { default: 0 }, type: { default: '' } }),
  addNodeView() { return (view(this.options.media, 'file') ?? null) as never; },
  parseHTML: () => [{
    tag: 'a[data-file]',
    getAttrs: (el) => {
      const e = el as HTMLElement;
      return { file: e.getAttribute('data-file') ?? '', name: e.textContent ?? '', size: Number(e.getAttribute('data-size')) || 0, type: e.getAttribute('data-type') ?? '' };
    },
  }],
  renderHTML({ node, HTMLAttributes }) {
    return ['a', mergeAttributes(HTMLAttributes, { 'data-file': node.attrs.file, 'data-size': node.attrs.size, 'data-type': node.attrs.type, class: 'file-chip' }), String(node.attrs.name || 'file')];
  },
  renderText({ node }) { return String(node.attrs.name ?? ''); },
  renderMarkdown(node) { return `[${md(node.attrs?.name) || 'file'}](${REF}${node.attrs?.file ?? ''})`; },
});

export interface FileDropOptions {
  /** Keeps a file and queues it to upload (files.ts); null if it can't be added. */
  upload?: (file: File) => FileMeta | null;
}

/** A node for a file just added: an image block, or a file chip. */
export const nodeFor = (f: FileMeta) => (isImage(f.type)
  ? { type: 'image', attrs: { file: f.id, caption: '', width: 100 } }
  : { type: 'fileChip', attrs: { file: f.id, name: f.name, size: f.size, type: f.type } });

function uploader(editor: Editor) {
  return (editor.extensionManager.extensions.find((e) => e.name === 'fileDrop')?.options as FileDropOptions | undefined)?.upload;
}

/** Adds files to the text at `pos` (else where the cursor is). */
export function insertFiles(editor: Editor, files: File[], pos?: number) {
  const upload = uploader(editor);
  if (!upload || !files.length) return false;
  const nodes = files.map((f) => upload(f)).filter((f): f is FileMeta => !!f).map(nodeFor);
  if (!nodes.length) return true;
  // A chip goes in the line; an image is a block, so it goes after the line (splitting it if in the middle).
  const chain = editor.chain().focus();
  (pos === undefined ? chain.insertContent(nodes) : chain.insertContentAt(pos, nodes)).run();
  return true;
}

/** Asks for files: images only (on a phone, the photo picker) or anything. */
export function chooseFiles(kind: 'image' | 'file', multiple: boolean, done: (files: File[]) => void) {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = multiple;
  if (kind === 'image') input.accept = 'image/*';
  input.style.display = 'none';
  input.onchange = () => { done([...(input.files ?? [])]); input.remove(); };
  input.oncancel = () => input.remove();
  document.body.append(input);
  input.click();
}

/** Asks for files and adds them where the cursor is. */
export const pickFiles = (editor: Editor, kind: 'image' | 'file') => chooseFiles(kind, true, (files) => insertFiles(editor, files));

/** Files pasted or dropped into the text are added to it. */
export const FileDrop = Extension.create<FileDropOptions>({
  name: 'fileDrop',
  addOptions: () => ({}),
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [new Plugin({
      props: {
        handlePaste: (_view, e) => {
          const files = [...(e.clipboardData?.files ?? [])];
          return files.length ? insertFiles(editor, files) : false;
        },
        handleDrop: (view, e, _slice, moved) => {
          const files = [...((e as DragEvent).dataTransfer?.files ?? [])];
          if (moved || !files.length) return false;
          e.preventDefault();
          const at = view.posAtCoords({ left: (e as DragEvent).clientX, top: (e as DragEvent).clientY });
          return insertFiles(editor, files, at?.pos);
        },
      },
    })];
  },
});
