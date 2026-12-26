// Whiteboards: a note of kind 'whiteboard' is a canvas with no edges instead of text. What's on it is in the note's
// own Yjs document, in the map BOARD: one Y.Map per item (a sticky, a shape, a line of text, a card showing a page or
// a database, or a connector between two of them), keyed by the item's id. Every property is a key of its own, so one
// device moving an item while another recolours it keeps both; the same key changed on both keeps the later change.
// Text is a Y.Text, so two devices typing in one shape merge like any note. A sticky's text is rich (bold, lists, links:
// the editor's own), a Y.XmlFragment under RICH; a sticky made before that keeps its plain Y.Text.
//
// Pages made on a board are pages inside it (like a page linked from a note's text); a card can also show a page that
// lives elsewhere, which only refers to it. Taking a card of a page inside the board off it moves the page to the
// trash (watchCards), as taking its link out of a note's text does; a page inside the board without a card gets one
// when the board is opened (placeMissing).
import * as Y from 'yjs';
import { readTree, setNote, type Tree, xmlText } from './notes';

export const WHITEBOARD = 'whiteboard';
export const BOARD = 'board';
/** A sticky's rich text (a Y.XmlFragment, as a note's text is). */
export const RICH = 'rt';

export type ItemType = 'sticky' | 'shape' | 'text' | 'card' | 'line';
export const SHAPES = ['rect', 'ellipse', 'diamond'] as const;
export type Shape = (typeof SHAPES)[number];
export const LINE_STYLES = ['curve', 'straight', 'elbow'] as const;
export type LineStyle = (typeof LINE_STYLES)[number];
export const ARROWS = ['end', 'both', 'none'] as const;
export type Arrows = (typeof ARROWS)[number];
export const BOARD_COLOURS = ['yellow', 'orange', 'pink', 'violet', 'blue', 'green', 'grey'] as const;
export type BoardColour = (typeof BOARD_COLOURS)[number];

/** One end of a line: on an item (its edge, facing the other end) or at a point on the board. */
export interface End { item: string; x: number; y: number }

export interface Item {
  id: string; type: ItemType;
  x: number; y: number; w: number; h: number;
  /** Stacking: higher is in front. */
  z: number;
  colour: BoardColour; shape: Shape; text: string;
  /** The text is rich (a sticky's): `text` is its plain words. */
  rich: boolean;
  /** A card's page, and whether it shows the whole page (else its icon, title and properties). */
  page: string; full: boolean;
  /** A line's ends and look. */
  from: End; to: End; style: LineStyle; dash: boolean; arrows: Arrows;
}

export type Patch = Partial<Omit<Item, 'id' | 'type' | 'text' | 'from' | 'to'>> & { from?: Partial<End>; to?: Partial<End> };

type ItemMap = Y.Map<unknown>;
export const boardOf = (doc: Y.Doc) => doc.getMap<ItemMap>(BOARD);

const num = (m: ItemMap, k: string, d = 0) => (typeof m.get(k) === 'number' && Number.isFinite(m.get(k)) ? (m.get(k) as number) : d);
const str = (m: ItemMap, k: string) => (typeof m.get(k) === 'string' ? (m.get(k) as string) : '');
const oneOf = <T extends string>(list: readonly T[], v: unknown, d: T): T => ((list as readonly unknown[]).includes(v) ? (v as T) : d);
const TYPES: readonly ItemType[] = ['sticky', 'shape', 'text', 'card', 'line'];

export const DEFAULT_SIZE: Record<Exclude<ItemType, 'line'>, { w: number; h: number }> = {
  sticky: { w: 180, h: 160 }, shape: { w: 160, h: 100 }, text: { w: 240, h: 44 }, card: { w: 280, h: 150 },
};
export const FULL_SIZE = { w: 420, h: 420 };
export const MIN_SIZE = 24;

const newItemId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12);

function readItem(id: string, m: ItemMap): Item | null {
  const type = m.get('t');
  if (!TYPES.includes(type as ItemType)) return null; // made by a later build, or half-deleted
  const text = m.get('text');
  const rich = m.get(RICH);
  return {
    id, type: type as ItemType,
    x: num(m, 'x'), y: num(m, 'y'), w: Math.max(MIN_SIZE, num(m, 'w', 160)), h: Math.max(MIN_SIZE, num(m, 'h', 100)), z: num(m, 'z'),
    colour: oneOf(BOARD_COLOURS, m.get('c'), type === 'line' || type === 'text' ? 'grey' : 'yellow'),
    shape: oneOf(SHAPES, m.get('s'), 'rect'),
    text: rich instanceof Y.XmlFragment ? xmlText(rich).replace(/\n+$/, '') : text instanceof Y.Text ? text.toString() : '',
    rich: rich instanceof Y.XmlFragment,
    page: str(m, 'page'), full: m.get('full') === true,
    from: { item: str(m, 'fi'), x: num(m, 'fx'), y: num(m, 'fy') },
    to: { item: str(m, 'ti'), x: num(m, 'tx'), y: num(m, 'ty') },
    style: oneOf(LINE_STYLES, m.get('ls'), 'curve'), dash: m.get('dash') === true, arrows: oneOf(ARROWS, m.get('ar'), 'end'),
  };
}

/** What's on a board, back to front. */
export function readBoard(doc: Y.Doc): Item[] {
  const out: Item[] = [];
  boardOf(doc).forEach((m, id) => { const it = m instanceof Y.Map ? readItem(id, m) : null; if (it) out.push(it); });
  return out.sort((a, b) => a.z - b.z || a.id.localeCompare(b.id));
}

function write(m: ItemMap, patch: Patch) {
  const set = (k: string, v: unknown) => { if (v !== undefined && m.get(k) !== v) m.set(k, v); };
  const round = (v: number | undefined) => (v === undefined ? undefined : Math.round(v * 10) / 10);
  set('x', round(patch.x)); set('y', round(patch.y));
  set('w', patch.w === undefined ? undefined : Math.max(MIN_SIZE, round(patch.w)!));
  set('h', patch.h === undefined ? undefined : Math.max(MIN_SIZE, round(patch.h)!));
  set('z', patch.z); set('c', patch.colour); set('s', patch.shape); set('page', patch.page); set('full', patch.full);
  set('ls', patch.style); set('dash', patch.dash); set('ar', patch.arrows);
  if (patch.from) { set('fi', patch.from.item); set('fx', round(patch.from.x)); set('fy', round(patch.from.y)); }
  if (patch.to) { set('ti', patch.to.item); set('tx', round(patch.to.x)); set('ty', round(patch.to.y)); }
}

const topZ = (doc: Y.Doc) => { let z = 0; boardOf(doc).forEach((m) => { if (m instanceof Y.Map) z = Math.max(z, num(m, 'z')); }); return z; };

/** Puts a new item on the board, in front of the rest. Returns its id. */
export function addItem(doc: Y.Doc, type: ItemType, patch: Patch = {}, text = ''): string {
  const id = newItemId();
  doc.transact(() => {
    const m: ItemMap = new Y.Map();
    boardOf(doc).set(id, m);
    m.set('t', type);
    const size = type === 'line' ? { w: MIN_SIZE, h: MIN_SIZE } : DEFAULT_SIZE[type];
    write(m, { ...size, z: topZ(doc) + 1, ...patch });
    if (type === 'sticky') m.set(RICH, paragraphs(text));
    else if (type !== 'card') m.set('text', new Y.Text(text));
  });
  return id;
}

/** Rich text of plain lines, a paragraph each. */
function paragraphs(text: string): Y.XmlFragment {
  const f = new Y.XmlFragment();
  if (text) f.insert(0, text.split('\n').map((line) => { const p = new Y.XmlElement('paragraph'); if (line) p.insert(0, [new Y.XmlText(line)]); return p; }));
  return f;
}

/** A sticky's rich text, or null if it has plain text (made before stickies had rich text). */
export function richOf(doc: Y.Doc, id: string): Y.XmlFragment | null {
  const m = boardOf(doc).get(id);
  const f = m instanceof Y.Map ? m.get(RICH) : null;
  return f instanceof Y.XmlFragment ? f : null;
}

/** A card showing a page or database, with its top left at (x, y). */
export const addCard = (doc: Y.Doc, page: string, x: number, y: number, full = false) =>
  addItem(doc, 'card', { page, full, x, y, ...(full ? FULL_SIZE : DEFAULT_SIZE.card) });

export function setItem(doc: Y.Doc, id: string, patch: Patch) {
  const m = boardOf(doc).get(id);
  if (m instanceof Y.Map) doc.transact(() => write(m, patch));
}

/** An item's text, to edit (made if it has none yet). */
export function textOf(doc: Y.Doc, id: string): Y.Text | null {
  const m = boardOf(doc).get(id);
  if (!(m instanceof Y.Map)) return null;
  let t = m.get('text');
  if (!(t instanceof Y.Text)) { t = new Y.Text(); m.set('text', t); }
  return t as Y.Text;
}

/** Changes a Y.Text to read `next`, as one delete and one insert where it differs, so typing on another device at
 *  the same time elsewhere in it is kept. */
export function setText(t: Y.Text, next: string) {
  const prev = t.toString();
  if (prev === next) return;
  let a = 0;
  while (a < prev.length && a < next.length && prev[a] === next[a]) a++;
  let b = 0;
  while (b < prev.length - a && b < next.length - a && prev[prev.length - 1 - b] === next[next.length - 1 - b]) b++;
  t.doc!.transact(() => {
    if (prev.length - a - b > 0) t.delete(a, prev.length - a - b);
    if (next.length - a - b > 0) t.insert(a, next.slice(a, next.length - b));
  });
}

/** Takes items off the board, with the lines that join them to anything. Returns every id taken off. */
export function removeItems(doc: Y.Doc, ids: Iterable<string>): string[] {
  const gone = new Set(ids);
  for (const it of readBoard(doc)) if (it.type === 'line' && (gone.has(it.from.item) || gone.has(it.to.item))) gone.add(it.id);
  doc.transact(() => { for (const id of gone) boardOf(doc).delete(id); });
  return [...gone];
}

/** Moves items by (dx, dy), and the free ends of lines among them. */
export function moveItems(doc: Y.Doc, ids: Iterable<string>, dx: number, dy: number) {
  if (!dx && !dy) return;
  const set = new Set(ids);
  const items = readBoard(doc);
  doc.transact(() => {
    for (const it of items) {
      if (!set.has(it.id)) continue;
      if (it.type === 'line') {
        setItem(doc, it.id, {
          ...(it.from.item ? {} : { from: { x: it.from.x + dx, y: it.from.y + dy } }),
          ...(it.to.item ? {} : { to: { x: it.to.x + dx, y: it.to.y + dy } }),
        });
      } else setItem(doc, it.id, { x: it.x + dx, y: it.y + dy });
    }
  });
}

/** Copies items (offset by dx, dy) in front of the rest; a line between two items copied joins their copies. A card
 *  of a page shows the same page: the page isn't copied. Returns the copies' ids. */
export function duplicateItems(doc: Y.Doc, ids: Iterable<string>, dx = 24, dy = 24): string[] {
  const want = new Set(ids);
  const items = readBoard(doc).filter((it) => want.has(it.id));
  return copyItems(doc, doc, items, new Map(), dx, dy);
}

function copyItems(from: Y.Doc, to: Y.Doc, items: Item[], pages: Map<string, string>, dx: number, dy: number): string[] {
  const map = new Map(items.map((it) => [it.id, newItemId()]));
  let z = from === to ? topZ(to) : 0;
  to.transact(() => {
    for (const it of items) {
      const src = boardOf(from).get(it.id)!;
      const m: ItemMap = new Y.Map();
      boardOf(to).set(map.get(it.id)!, m);
      for (const [k, v] of src.entries()) m.set(k, v instanceof Y.AbstractType ? v.clone() : v);
      if (from === to) m.set('z', ++z);
      if (it.type === 'line') {
        const end = (e: End, p: 'f' | 't') => {
          if (e.item && map.has(e.item)) m.set(`${p}i`, map.get(e.item)!);
          else if (e.item && from === to) { m.set(`${p}i`, ''); } // joined to an item not copied: a free end where it was
          if (!m.get(`${p}i`)) { const at = endPoint(readBoard(from), it, p === 'f' ? 'from' : 'to'); m.set(`${p}x`, at.x + dx); m.set(`${p}y`, at.y + dy); }
        };
        end(it.from, 'f'); end(it.to, 't');
      } else { m.set('x', it.x + dx); m.set('y', it.y + dy); }
      if (it.type === 'card' && pages.has(it.page)) m.set('page', pages.get(it.page)!);
    }
  });
  return items.map((it) => map.get(it.id)!);
}

/** Copies a whole board into another note's (empty) document, cards pointing at the copies of pages in `pages`. */
export function copyBoard(from: Y.Doc, to: Y.Doc, pages: Map<string, string>) {
  const items = readBoard(from);
  if (items.length) copyItems(from, to, items, pages, 0, 0);
}

/** Turns each card for a page `keep` doesn't hold into its words (for a board copied to where the page isn't), so what's
 *  joined to it stays joined. */
export function cardsToText(doc: Y.Doc, keep: ReadonlySet<string>, words: (page: string) => string) {
  doc.transact(() => {
    for (const it of readBoard(doc)) {
      if (it.type !== 'card' || keep.has(it.page)) continue;
      const m = boardOf(doc).get(it.id)!;
      m.set('t', 'text');
      m.set('text', new Y.Text(words(it.page)));
      m.delete('page');
      m.delete('full');
    }
  });
}

export function toFront(doc: Y.Doc, ids: Iterable<string>) {
  let z = topZ(doc);
  const set = new Set(ids);
  doc.transact(() => { for (const it of readBoard(doc)) if (set.has(it.id)) setItem(doc, it.id, { z: ++z }); });
}
export function toBack(doc: Y.Doc, ids: Iterable<string>) {
  const items = readBoard(doc);
  let z = Math.min(0, ...items.map((it) => it.z));
  const set = new Set(ids);
  doc.transact(() => { for (const it of [...items].reverse()) if (set.has(it.id)) setItem(doc, it.id, { z: --z }); });
}

// ---------- pages on a board ----------

/** The pages a board shows as cards. */
export const cardsOf = (doc: Y.Doc) => new Set(readBoard(doc).filter((it) => it.type === 'card' && it.page).map((it) => it.page));

/** Every page inside a board has a card on it: adds one, below what's there, for each that hasn't (made in the
 *  sidebar, moved in, or a card taken off on a device that hadn't the page yet). Not what's in the trash. Returns how
 *  many it added. */
export function placeMissing(t: Tree, doc: Y.Doc, board: string): number {
  const have = cardsOf(doc);
  const missing = (t.kids.get(board) ?? []).filter((k) => !k.trashed && !have.has(k.id));
  if (!missing.length) return 0;
  const items = readBoard(doc);
  const box = bounds(items);
  const y = items.length ? box.y + box.h + 40 : 0;
  doc.transact(() => missing.forEach((k, i) => addCard(doc, k.id, (box.w ? box.x : 0) + i * (DEFAULT_SIZE.card.w + 24), y)));
  return missing.length;
}

/** Taking a card of a page inside the board off it, here, moves the page to the trash; putting it back (undo) brings
 *  the page back. Like watchLinks for a note's text. Returns a function that stops watching. */
export function watchCards(doc: Y.Doc, tree: Y.Doc, board: string, onTrashed?: (ids: string[]) => void, delayMs = 400): () => void {
  const map = boardOf(doc);
  let known = cardsOf(doc);
  let mine = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const trashed = new Set<string>();
  const check = () => {
    timer = undefined;
    const now = cardsOf(doc);
    if (mine) {
      const t = readTree(tree);
      const gone = [...known].filter((id) => !now.has(id) && t.notes.get(id)?.parent === board && !t.notes.get(id)!.trashed);
      for (const id of gone) { setNote(tree, id, { trashed: Date.now() }); trashed.add(id); }
      for (const id of now) if (!known.has(id) && trashed.delete(id)) setNote(tree, id, { trashed: 0 });
      if (gone.length) onTrashed?.(gone);
    }
    known = now;
    mine = false;
  };
  const on = (_: unknown, tr: Y.Transaction) => {
    if (tr.local) mine = true;
    clearTimeout(timer);
    timer = setTimeout(check, delayMs);
  };
  map.observeDeep(on);
  return () => { map.unobserveDeep(on); clearTimeout(timer); };
}

// ---------- reading a board as text ----------

/** A board's words, for search: each item's text on a line of its own. */
export function boardText(doc: Y.Doc): string {
  return readBoard(doc).map((it) => it.text.trim()).filter(Boolean).join('\n');
}

/** A board as Markdown: its stickies, shapes and text, its lines (between what they join), and links to its cards.
 *  `rich` writes a sticky's rich text as Markdown (readable.ts); without it a sticky is its plain words. */
export function boardMarkdown(doc: Y.Doc, name: (id: string) => string, rich?: (f: Y.XmlFragment) => string): string {
  const items = readBoard(doc).filter((it) => it.type !== 'line').sort((a, b) => a.y - b.y || a.x - b.x);
  const byId = new Map(readBoard(doc).map((it) => [it.id, it]));
  const label = (it: Item | undefined) => (!it ? '…' : it.type === 'card' ? name(it.page) : it.text.trim().replace(/\s+/g, ' ') || `(${it.type === 'shape' ? it.shape : it.type})`);
  const out: string[] = [];
  for (const it of items) {
    const text = it.text.trim().replace(/\n+/g, ' ');
    const f = it.rich && rich ? richOf(doc, it.id) : null;
    const md = f ? rich!(f).trim() : '';
    if (it.type === 'card') out.push(`- [${name(it.page)}](quill-page:${it.page})`);
    else if (md) out.push(`- ${md.replace(/\n(?=.)/g, '\n  ')}`);
    else if (it.type === 'text') { if (text) out.push(`- **${text}**`); }
    else if (text) out.push(`- ${text}`);
  }
  for (const it of byId.values()) {
    if (it.type !== 'line' || !it.from.item || !it.to.item) continue;
    const text = it.text.trim().replace(/\s+/g, ' ');
    const arrow = it.arrows === 'both' ? '↔' : it.arrows === 'none' ? '—' : '→';
    out.push(`- ${label(byId.get(it.from.item))} ${arrow} ${label(byId.get(it.to.item))}${text ? ` (${text})` : ''}`);
  }
  return out.join('\n');
}

// ---------- geometry ----------

export interface Box { x: number; y: number; w: number; h: number }
export interface Pt { x: number; y: number }

/** The smallest box around items (lines by their ends). */
export function bounds(items: Item[], all: Item[] = items): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x: number, y: number) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const it of items) {
    if (it.type === 'line') { const a = endPoint(all, it, 'from'); const b = endPoint(all, it, 'to'); add(a.x, a.y); add(b.x, b.y); }
    else { add(it.x, it.y); add(it.x + it.w, it.y + it.h); }
  }
  return x0 === Infinity ? { x: 0, y: 0, w: 0, h: 0 } : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

const centre = (b: Box): Pt => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** Where a line from an item's centre towards `to` leaves its outline. */
export function edgeToward(it: Item, to: Pt): Pt {
  const c = centre(it);
  const dx = to.x - c.x, dy = to.y - c.y;
  if (!dx && !dy) return c;
  const rx = it.w / 2, ry = it.h / 2;
  let k: number;
  if (it.type === 'shape' && it.shape === 'ellipse') k = 1 / Math.sqrt((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry));
  else if (it.type === 'shape' && it.shape === 'diamond') k = 1 / (Math.abs(dx) / rx + Math.abs(dy) / ry);
  else k = Math.min(dx ? rx / Math.abs(dx) : Infinity, dy ? ry / Math.abs(dy) : Infinity);
  return { x: c.x + dx * k, y: c.y + dy * k };
}

type Side = 'l' | 'r' | 't' | 'b';
/** The side of an item facing a point, and the middle of that side. */
function sideToward(it: Item, to: Pt): { side: Side; at: Pt } {
  const c = centre(it);
  const dx = (to.x - c.x) / it.w, dy = (to.y - c.y) / it.h;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? { side: 'r', at: { x: it.x + it.w, y: c.y } } : { side: 'l', at: { x: it.x, y: c.y } };
  return dy >= 0 ? { side: 'b', at: { x: c.x, y: it.y + it.h } } : { side: 't', at: { x: c.x, y: it.y } };
}

/** The point a line's end is at, and the side of its item it leaves from (none for a free end). */
function endOf(items: Item[] | Map<string, Item>, line: Item, which: 'from' | 'to', other?: Pt): { at: Pt; side?: Side } {
  const e = line[which];
  const it = e.item ? (items instanceof Map ? items.get(e.item) : items.find((i) => i.id === e.item)) : undefined;
  if (!it || it.type === 'line') return { at: { x: e.x, y: e.y } };
  const o = other ?? (() => {
    const oe = line[which === 'from' ? 'to' : 'from'];
    const oi = oe.item ? (items instanceof Map ? items.get(oe.item) : items.find((i) => i.id === oe.item)) : undefined;
    return oi && oi.type !== 'line' ? centre(oi) : { x: oe.x, y: oe.y };
  })();
  if (line.style === 'straight') return { at: edgeToward(it, o) };
  const s = sideToward(it, o);
  return { at: s.at, side: s.side };
}

export const endPoint = (items: Item[] | Map<string, Item>, line: Item, which: 'from' | 'to') => endOf(items, line, which).at;

const OUT: Record<Side, Pt> = { l: { x: -1, y: 0 }, r: { x: 1, y: 0 }, t: { x: 0, y: -1 }, b: { x: 0, y: 1 } };

/** A line's path (SVG `d`), and the middle of it, for its label. */
export function linePath(items: Item[] | Map<string, Item>, line: Item): { d: string; mid: Pt; a: Pt; b: Pt } {
  const A = endOf(items, line, 'from');
  const B = endOf(items, line, 'to');
  const a = A.at, b = B.at;
  const f = (n: number) => Math.round(n * 10) / 10;
  if (line.style === 'straight') return { d: `M ${f(a.x)} ${f(a.y)} L ${f(b.x)} ${f(b.y)}`, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, a, b };
  const horiz = (s: Side | undefined, other: Pt, from: Pt) => (s ? s === 'l' || s === 'r' : Math.abs(other.x - from.x) >= Math.abs(other.y - from.y));
  if (line.style === 'elbow') {
    const ha = horiz(A.side, b, a);
    const hb = horiz(B.side, a, b);
    let pts: Pt[];
    if (ha && hb) { const mx = (a.x + b.x) / 2; pts = [a, { x: mx, y: a.y }, { x: mx, y: b.y }, b]; }
    else if (!ha && !hb) { const my = (a.y + b.y) / 2; pts = [a, { x: a.x, y: my }, { x: b.x, y: my }, b]; }
    else if (ha) pts = [a, { x: b.x, y: a.y }, b];
    else pts = [a, { x: a.x, y: b.y }, b];
    const mid = pts.length === 4 ? { x: (pts[1].x + pts[2].x) / 2, y: (pts[1].y + pts[2].y) / 2 } : pts[1];
    return { d: `M ${pts.map((p) => `${f(p.x)} ${f(p.y)}`).join(' L ')}`, mid, a, b };
  }
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  const k = Math.max(30, Math.min(160, dist / 2));
  const da = A.side ? OUT[A.side] : horiz(undefined, b, a) ? { x: Math.sign(b.x - a.x), y: 0 } : { x: 0, y: Math.sign(b.y - a.y) };
  const db = B.side ? OUT[B.side] : horiz(undefined, a, b) ? { x: Math.sign(a.x - b.x), y: 0 } : { x: 0, y: Math.sign(a.y - b.y) };
  const c1 = { x: a.x + da.x * k, y: a.y + da.y * k };
  const c2 = { x: b.x + db.x * k, y: b.y + db.y * k };
  const mid = { x: (a.x + 3 * c1.x + 3 * c2.x + b.x) / 8, y: (a.y + 3 * c1.y + 3 * c2.y + b.y) / 8 };
  return { d: `M ${f(a.x)} ${f(a.y)} C ${f(c1.x)} ${f(c1.y)}, ${f(c2.x)} ${f(c2.y)}, ${f(b.x)} ${f(b.y)}`, mid, a, b };
}

/** Whether two boxes overlap. */
export const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// ---------- snapping ----------

/** A line drawn while something snaps: at `at` on `axis` ('x' a vertical line), from `from` to `to` along the other. */
export interface Guide { axis: 'x' | 'y'; at: number; from: number; to: number }
/** Which of a box's lines on an axis may snap: its start (left or top), middle and end (right or bottom). */
export type Lines = ReadonlyArray<0 | 1 | 2>;

const linesOf = (b: Box, axis: 'x' | 'y') => (axis === 'x' ? [b.x, b.x + b.w / 2, b.x + b.w] : [b.y, b.y + b.h / 2, b.y + b.h]);

/** How far to shift `box` (or the edges of it being dragged) so one of its lines meets the nearest line (an edge or the
 *  middle) of one of `others`, on each axis, when that's within `tol`; and the guides showing what it lines up with. */
export function snap(box: Box, others: Box[], tol: number, lines: { x: Lines; y: Lines } = { x: [0, 1, 2], y: [0, 1, 2] }): { dx: number; dy: number; guides: Guide[] } {
  const shift = { x: 0, y: 0 };
  for (const axis of ['x', 'y'] as const) {
    let best = tol + 1e-9;
    const mine = linesOf(box, axis);
    for (const o of others) {
      for (const at of linesOf(o, axis)) {
        for (const i of lines[axis]) {
          const d = at - mine[i];
          if (Math.abs(d) < Math.abs(best)) best = d;
        }
      }
    }
    if (Math.abs(best) <= tol) shift[axis] = best;
  }
  // The box where it lands (only the snapping edges move), and every line it now shares with another.
  const moved = (axis: 'x' | 'y') => {
    const d = shift[axis];
    const [a, , c] = linesOf(box, axis);
    const ls = lines[axis];
    const start = ls.includes(0) || ls.includes(1) ? a + d : a;
    const end = ls.includes(2) || ls.includes(1) ? c + d : c;
    return [start, (start + end) / 2, end];
  };
  const mx = moved('x'), my = moved('y');
  const after: Box = { x: mx[0], y: my[0], w: mx[2] - mx[0], h: my[2] - my[0] };
  const guides: Guide[] = [];
  for (const axis of ['x', 'y'] as const) {
    const mine = axis === 'x' ? mx : my;
    const other = axis === 'x' ? 'y' : 'x';
    const span = (b: Box) => (other === 'x' ? [b.x, b.x + b.w] : [b.y, b.y + b.h]);
    for (const i of lines[axis]) {
      const at = mine[i];
      const hits = others.filter((o) => linesOf(o, axis).some((l) => Math.abs(l - at) < 0.5));
      if (!hits.length) continue;
      const ends = [...span(after), ...hits.flatMap(span)];
      guides.push({ axis, at, from: Math.min(...ends), to: Math.max(...ends) });
    }
  }
  return { dx: shift.x, dy: shift.y, guides };
}
