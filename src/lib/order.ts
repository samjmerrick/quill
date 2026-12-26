// The order of the pages in the sidebar. Pages are listed by title until they're dragged into place; then each page
// beside them gets a number (its `pos` key, page-keys.ts) and the list is sorted by it. A page added later has no
// number yet and goes after the numbered ones. Each page's number is its own key, so two devices dragging different
// pages both keep theirs; dragging the same page on both keeps one place.
import type * as Y from 'yjs';
import { byTitle, children, notesOf, readTree, within, type Note, type Tree } from './notes';
import { POS } from './page-keys';
import { TEMPLATES } from './pages';

/** The sidebar's order: the Templates page first, then numbered pages by number, then the rest by title. */
export function bySide(a: Note, b: Note): number {
  const tpl = Number(b.kind === TEMPLATES) - Number(a.kind === TEMPLATES);
  if (tpl) return tpl;
  if (a.pos !== undefined && b.pos !== undefined) return a.pos - b.pos || a.id.localeCompare(b.id);
  if (a.pos !== undefined || b.pos !== undefined) return a.pos !== undefined ? -1 : 1;
  return byTitle(a, b);
}

/** The pages inside `parent` as the sidebar lists them. */
export const sideChildren = (t: Tree, parent: string) => [...children(t, parent)].sort(bySide);

/** Puts `id` just before or after `target`, among the pages beside it (moving it there first if it's elsewhere is
 *  up to the caller). Numbers every page there afresh, in their new order. False if that would put it inside itself. */
export function placeBeside(tree: Y.Doc, id: string, target: string, after: boolean): boolean {
  const t = readTree(tree);
  const tn = t.notes.get(target);
  if (!tn || id === target || within(t, tn.parent, id)) return false;
  const list = sideChildren(t, tn.parent).filter((n) => n.id !== id);
  const at = list.findIndex((n) => n.id === target) + (after ? 1 : 0);
  const order = [...list.slice(0, at).map((n) => n.id), id, ...list.slice(at).map((n) => n.id)];
  tree.transact(() => order.forEach((k, i) => { const m = notesOf(tree).get(k); if (m && m.get(POS) !== i + 1) m.set(POS, i + 1); }));
  return true;
}

/** Forgets a page's place, as when it's moved into another page: it goes after the numbered pages there. */
export function forgetPlace(tree: Y.Doc, id: string) {
  const m = notesOf(tree).get(id);
  if (m?.has(POS)) m.delete(POS);
}
