// Backlinks: the pages whose text links to or mentions a page, with the line around each, worked out from the notes
// on the device (so offline too), like search. Each note's links are read once and kept until its text changes, so
// a page's backlinks are a walk over what's kept, however many notes there are.
import * as Y from 'yjs';
import { byRecent, CONTENT, inTrash, type Note, type Tree } from './notes';
import { MENTION } from './mention';

/** A line of text as parts: text, a page (a link or a mention) or a date. */
export type Part = string | { page: string } | { date: string };
/** A link from a note's text to `to`, and the line it's in (empty for a database shown as a table). */
export interface Ref { to: string; line: Part[] }

const INLINE = new Set(['pageLink', MENTION, 'hardBreak']);

/** Every link and page mention in a note's text, in order. */
export function readRefs(doc: Y.Doc): Ref[] {
  const out: Ref[] = [];
  const walk = (el: Y.XmlElement | Y.XmlFragment) => {
    const kids = el.toArray() as Array<Y.XmlElement | Y.XmlText>;
    if (el instanceof Y.XmlElement && el.nodeName === 'databaseEmbed') {
      const id = el.getAttribute('id');
      if (id) out.push({ to: id, line: [] });
      return;
    }
    const isLine = el instanceof Y.XmlElement && kids.some((k) => k instanceof Y.XmlText || INLINE.has(k.nodeName));
    if (!isLine) { kids.forEach((k) => { if (k instanceof Y.XmlElement) walk(k); }); return; }
    const line: Part[] = [];
    for (const k of kids) {
      if (k instanceof Y.XmlText) {
        line.push((k.toDelta() as Array<{ insert: unknown }>).map((d) => (typeof d.insert === 'string' ? d.insert : '')).join(''));
      } else if (k.nodeName === 'hardBreak') line.push(' ');
      else if (k.nodeName === 'pageLink' || k.nodeName === MENTION) {
        const id = k.getAttribute('id');
        const date = k.getAttribute('date');
        if (id) line.push({ page: id });
        else if (date) line.push({ date });
      } else line.push(k.toString().replace(/<[^>]*>/g, ''));
    }
    for (const p of line) if (typeof p === 'object' && 'page' in p && !out.some((r) => r.to === p.page && r.line === line)) out.push({ to: p.page, line });
  };
  walk(doc.getXmlFragment(CONTENT));
  // A whiteboard's cards (whiteboard.ts) show pages, as a database shown as a table does: no line around them.
  if (doc.share.has('board')) {
    doc.getMap<Y.Map<unknown>>('board').forEach((m) => {
      const page = m instanceof Y.Map && m.get('t') === 'card' ? m.get('page') : null;
      if (typeof page === 'string' && page && !out.some((r) => r.to === page)) out.push({ to: page, line: [] });
    });
  }
  return out;
}

const kept = new WeakMap<Y.Doc, Ref[]>();
const watched = new WeakSet<Y.Doc>();
/** A note's links, read again only after its text changes. */
export function refsOf(doc: Y.Doc): Ref[] {
  if (!watched.has(doc)) { watched.add(doc); doc.on('update', () => kept.delete(doc)); }
  let r = kept.get(doc);
  if (!r) { r = readRefs(doc); kept.set(doc, r); }
  return r;
}

export interface Backlink { note: Note; lines: Part[][] }

/** The pages (not in the trash) whose text links to or mentions `id`, most recently edited first, each with the lines
 *  that do. `refs` gives a note's links (none for a note with no text on the device). */
export function backlinks(t: Tree, refs: (id: string) => Ref[], id: string): Backlink[] {
  const out: Backlink[] = [];
  for (const n of t.notes.values()) {
    if (n.id === id || n.template || inTrash(t, n.id)) continue;
    const lines = refs(n.id).filter((r) => r.to === id).map((r) => r.line);
    if (lines.length) out.push({ note: n, lines });
  }
  return out.sort((a, b) => byRecent(a.note, b.note));
}

/** The words around the first link to `id` in a line, at most `room` characters each side, with … where it's cut.
 *  A line that's only the link itself has nothing to show: []. */
export function around(line: Part[], id: string, room = 60): Part[] {
  const at = line.findIndex((p) => typeof p === 'object' && 'page' in p && p.page === id);
  if (at < 0) return [];
  const rest = line.filter((_, i) => i !== at);
  if (rest.every((p) => typeof p === 'string' && !p.trim())) return [];
  const before: Part[] = [];
  let left = room;
  for (let i = at - 1; i >= 0 && left > 0; i--) {
    const p = line[i];
    if (typeof p !== 'string') { before.unshift(p); left -= 12; continue; }
    if (p.length > left) { before.unshift(`…${p.slice(p.length - left).replace(/^\S*\s/, '')}`); left = 0; break; }
    before.unshift(p);
    left -= p.length;
  }
  const after: Part[] = [];
  let right = room;
  for (let i = at + 1; i < line.length && right > 0; i++) {
    const p = line[i];
    if (typeof p !== 'string') { after.push(p); right -= 12; continue; }
    if (p.length > right) { after.push(`${p.slice(0, right).replace(/\s\S*$/, '')}…`); right = 0; break; }
    after.push(p);
    right -= p.length;
  }
  return [...before, line[at], ...after];
}
