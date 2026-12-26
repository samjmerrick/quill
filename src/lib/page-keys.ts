// A page's own keys in its tree entry, read with the rest of the note (notes.ts readTree): its icon (an emoji) and,
// once it's a favourite, its place in the favourites (a number; the list is sorted by it), and whether new notes go in it. Each is a flat key of its
// own, so an icon set on one device and a favourite added on another both stay.
import type { Entry, Note } from './notes';

export const ICON = 'icon';
/** A page's icon from Quill's own set, as `<name>:<colour>` (icon-set.ts), or a picture of its own (a file, files.ts).
 *  Separate from ICON so older builds show nothing rather than the key's text. Read into Note.icon as `i:…` and `f:…`. */
export const ICON_SET = 'iconSet';
export const ICON_FILE = 'iconFile';
export const ICON_KEYS = [ICON, ICON_SET, ICON_FILE];
export const FAV = 'fav';
/** Where a page sits among the pages beside it in the sidebar, once it's been dragged there (order.ts). */
export const POS = 'pos';
/** When the page was made where new notes go (pages.ts), in milliseconds. */
export const INBOX = 'inbox';

export function readPageKeys(m: Entry, n: Note) {
  const icon = m.get(ICON);
  const set = m.get(ICON_SET);
  const file = m.get(ICON_FILE);
  if (typeof file === 'string' && file) n.icon = `f:${file}`;
  else if (typeof set === 'string' && set) n.icon = `i:${set}`;
  else if (typeof icon === 'string' && icon) n.icon = icon;
  const fav = m.get(FAV);
  if (typeof fav === 'number') n.fav = fav;
  const pos = m.get(POS);
  if (typeof pos === 'number') n.pos = pos;
  const inbox = m.get(INBOX);
  if (typeof inbox === 'number') n.inbox = inbox;
}
