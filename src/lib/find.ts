// Find in page (Ctrl/Cmd+F): every match in the note's text is highlighted, one of them the current one. Only
// decorations: the document is never changed.
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export interface Match { from: number; to: number }
interface Find { query: string; current: number; matches: Match[]; deco: DecorationSet }

export const findKey = new PluginKey<Find>('find');

/** Where `query` is in the document's text, case and accents aside, in order. Matches don't span blocks. */
export function findMatches(doc: PMNode, query: string): Match[] {
  const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const q = fold(query);
  if (!q.trim()) return [];
  const out: Match[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // The block's text, and where each character is in the document. Something that isn't text (a page link, an
    // equation) counts as one character that never matches.
    let text = '';
    const at: number[] = [];
    node.forEach((child, offset) => {
      const start = pos + 1 + offset;
      if (child.isText) {
        // folding keeps one character per character for everything but combining marks, which go
        for (let i = 0; i < child.text!.length; i++) { const f = fold(child.text![i]); text += f; for (let k = 0; k < f.length; k++) at.push(start + i); }
      } else { text += '￼'; at.push(start); }
    });
    for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + q.length)) out.push({ from: at[i], to: at[i + q.length - 1] + 1 });
    return false;
  });
  return out;
}

const draw = (doc: PMNode, matches: Match[], current: number) =>
  DecorationSet.create(doc, matches.map((m, i) => Decoration.inline(m.from, m.to, { class: i === current ? 'find-hit cur' : 'find-hit' })));

export const findPlugin = () => new Plugin<Find>({
  key: findKey,
  state: {
    init: () => ({ query: '', current: 0, matches: [], deco: DecorationSet.empty }),
    apply(tr: Transaction, prev: Find) {
      const meta = tr.getMeta(findKey) as Partial<Pick<Find, 'query' | 'current'>> | undefined;
      if (!meta && !tr.docChanged) return prev;
      if (!meta && !prev.query) return prev;
      const query = meta?.query ?? prev.query;
      const matches = findMatches(tr.doc, query);
      const current = matches.length ? Math.min(Math.max(meta?.current ?? prev.current, 0), matches.length - 1) : 0;
      return { query, current, matches, deco: draw(tr.doc, matches, current) };
    },
  },
  props: { decorations: (state: EditorState) => findKey.getState(state)?.deco },
});
