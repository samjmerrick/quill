// A note as Markdown, from its Yjs document: written with each snapshot (for agents and backups) and downloaded
// from a note's menu.
import type { JSONContent } from '@tiptap/core';
import { MarkdownManager } from '@tiptap/markdown';
import { yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap';
import type * as Y from 'yjs';
import { tidyMarkdown } from './markdown';
import { describeRow, isRow } from './databases';
import { CONTENT, readTree, title, TREE } from './notes';
import { RECENTS } from './recents';
import { richExtensions } from './rich';
import { headingsOfJson } from './rich-blocks';
import { BOARD, boardMarkdown, WHITEBOARD } from './whiteboard';

/** A note's Markdown, whatever it is: a whiteboard (its items) or text. Either keeps what it held as the other (a page
 *  turned into a whiteboard keeps its text, and back), so that's written too, after. */
export function noteMarkdown(key: string, doc: Y.Doc, tree: Y.Doc): string {
  const names = (id: string) => title(readTree(tree).notes.get(id));
  const board = doc.share.has(BOARD) ? boardMarkdown(doc, names, (f) => jsonToMarkdown(yXmlFragmentToProsemirrorJSON(f), names)) : '';
  const text = toMarkdown(doc, tree).trim();
  const both = readTree(tree).notes.get(key)?.kind === WHITEBOARD ? [board, text] : [text, board];
  return both.filter(Boolean).join('\n\n');
}

/** A note's Markdown. `tree` names the pages and databases it links to; without it they're written by id. */
export function toMarkdown(doc: Y.Doc, tree?: Y.Doc): string {
  const names = tree ? (id: string) => title(readTree(tree).notes.get(id)) : undefined;
  return jsonToMarkdown(yXmlFragmentToProsemirrorJSON(doc.getXmlFragment(CONTENT)), names);
}

const managers = new WeakMap<object, MarkdownManager>();
const plain = {};

/** A document's Markdown, from the editor's JSON (a whole note, or what's copied out of one). */
export function jsonToMarkdown(json: JSONContent, names?: (id: string) => string): string {
  const key = names ?? plain;
  let manager = managers.get(key);
  if (!manager) { manager = new MarkdownManager({ extensions: richExtensions({ title: names }) }); managers.set(key, manager); }
  // A table of contents lists the note's headings, which its own Markdown can't see.
  const headings = headingsOfJson(json as Parameters<typeof headingsOfJson>[0]);
  const fill = (n: JSONContent) => {
    if (n.type === 'tableOfContents') n.attrs = { ...n.attrs, headings };
    n.content?.forEach(fill);
  };
  fill(json);
  return tidyMarkdown(manager.serialize(json));
}

/** Title and Markdown for a key: the tree lists every note under its parent, a note is its text under its title. */
export function describe(tree: Y.Doc) {
  return (key: string, doc: Y.Doc) => {
    if (key === TREE) {
      const t = readTree(doc);
      const lines: string[] = [];
      const walk = (parent: string, depth: number) => {
        for (const n of t.kids.get(parent) ?? []) {
          const values = isRow(t, n) ? describeRow(doc, n) : '';
          lines.push(`${'  '.repeat(depth)}- ${title(n)} (${n.id})${n.kind === 'database' ? ' [database]' : n.kind === WHITEBOARD ? ' [whiteboard]' : ''}${n.template ? ' [template]' : ''}${n.trashed ? ' [trash]' : ''}${values ? ` {${values}}` : ''}`);
          walk(n.id, depth + 1);
        }
      };
      walk('', 0);
      return { title: 'Pages', markdown: lines.join('\n') };
    }
    if (key === RECENTS) return { title: 'Recents', markdown: '' };
    return { title: title(readTree(tree).notes.get(key)), markdown: noteMarkdown(key, doc, tree) };
  };
}
