// A whiteboard: a canvas with no edges, with stickies, shapes, text, connectors, and cards showing pages and
// databases (src/lib/whiteboard.ts holds what's on it). Drag the background (or hold Space, or use the hand) to pan,
// scroll to pan, pinch or Ctrl/⌘+scroll to zoom. The view (where it's panned and how far it's zoomed) is kept on each
// device, never in the board.
import { getSchema } from '@tiptap/core';
import { DOMSerializer, Node as PMNode, type Schema } from '@tiptap/pm/model';
import { yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap';
import type { JSX } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import * as Y from 'yjs';
import { columnsOf, propertiesOf, isRow, rowsOf, show } from '../lib/databases';
import { children, createNote, inTrash, setNote, title, type Note } from '../lib/notes';
import { richExtensions } from '../lib/rich';
import { navigate, notePath } from '../lib/router';
import type { Session } from '../lib/session';
import {
  addCard, addItem, BOARD_COLOURS, boardOf, bounds, DEFAULT_SIZE, duplicateItems, FULL_SIZE, linePath, MIN_SIZE, moveItems, overlaps, placeMissing, readBoard,
  removeItems, richOf, setItem, setText, SHAPES, snap, type Guide, textOf, toBack, toFront, watchCards, WHITEBOARD,
  type Box, type BoardColour, type End, type Item, type ItemType, type Pt, type Shape,
} from '../lib/whiteboard';
import { DatabaseTable, rowOf, RowProps } from './database';
import { NoteEditor } from './editor';
import { Dots, External, Page, Plus, Table, Whiteboard as WhiteboardIcon } from './icons';
import { openDialog, openMenu, openPopover, toast, type Item as MenuItem } from './overlay';
import { livesElsewhere, PageIcon, pickIcon } from './page-icon';
import { openNewPage } from './page-actions';
import { useLinkedPages, when } from './views';

type Tool = 'select' | 'hand' | 'sticky' | 'shape' | 'line' | 'text' | 'page' | 'database';
interface View { x: number; y: number; z: number }

const MIN_Z = 0.1;
const MAX_Z = 4;
const clampZ = (z: number) => Math.min(MAX_Z, Math.max(MIN_Z, z));
/** How near (on screen) an edge or middle has to come to another's to snap to it. */
const SNAP_PX = 6;
/** Whether moving and resizing snap, on this device (on unless turned off). */
const SNAP_KEY = 'quill:board-snap';
const snapSaved = () => { try { return localStorage.getItem(SNAP_KEY) !== 'off'; } catch { return true; } };
const TOOL_KEYS: Record<string, Tool> = { v: 'select', h: 'hand', s: 'sticky', r: 'shape', c: 'line', t: 'text', p: 'page', d: 'database' };
const COLOUR_NAME: Record<BoardColour, string> = { yellow: 'Yellow', orange: 'Orange', pink: 'Pink', violet: 'Violet', blue: 'Blue', green: 'Green', grey: 'Grey' };
const SHAPE_NAME: Record<Shape, string> = { rect: 'Rectangle', ellipse: 'Ellipse', diamond: 'Diamond' };
const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
const coarse = () => matchMedia('(pointer: coarse)').matches;

// ---------- the view, kept on this device ----------

const viewKey = (id: string) => `quill:board-view:${id}`;
function savedView(id: string): View | null {
  try {
    const v = JSON.parse(localStorage.getItem(viewKey(id)) ?? 'null') as View | null;
    return v && [v.x, v.y, v.z].every(Number.isFinite) ? { ...v, z: clampZ(v.z) } : null;
  } catch { return null; }
}
const saveView = (id: string, v: View) => { try { localStorage.setItem(viewKey(id), JSON.stringify(v)); } catch { /* private mode */ } };

/** The view that shows all of a box in a window of w × h, no closer than 100%. */
function fitView(box: Box, w: number, h: number): View {
  if (!box.w && !box.h) return { x: w / 2, y: h / 3, z: 1 };
  const pad = 64;
  const z = clampZ(Math.min(1, (w - pad * 2) / Math.max(1, box.w), (h - pad * 2) / Math.max(1, box.h)));
  return { x: w / 2 - (box.x + box.w / 2) * z, y: h / 2 - (box.y + box.h / 2) * z, z };
}

/** What's on a board, read again (once a frame) whenever it changes, here or on another device. */
function useBoard(doc: Y.Doc): Item[] {
  const [items, setItems] = useState(() => readBoard(doc));
  useEffect(() => {
    let raf = 0;
    const map = boardOf(doc);
    const on = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; setItems(readBoard(doc)); }); };
    map.observeDeep(on);
    setItems(readBoard(doc));
    return () => { map.unobserveDeep(on); cancelAnimationFrame(raf); };
  }, [doc]);
  return items;
}

// ---------- gestures ----------

type Corner = 'nw' | 'ne' | 'sw' | 'se';
type Gesture =
  | { k: 'pan'; sx: number; sy: number; v: View }
  | { k: 'move'; sx: number; sy: number; ids: string[]; moved: boolean; dx: number; dy: number }
  | { k: 'resize'; id: string; corner: Corner; box: Box; sx: number; sy: number }
  | { k: 'marquee'; from: Pt; base: Set<string> }
  | { k: 'connect'; from: End }
  | { k: 'end'; id: string; which: 'from' | 'to' }
  | { k: 'shape'; from: Pt }
  | { k: 'pinch'; d: number; mid: Pt; v: View };

/** What's drawn while a gesture is under way, before it's written to the board. */
interface Live { guides?: Guide[]; dx?: number; dy?: number; ids?: Set<string>; box?: Box & { id?: string }; marquee?: Box; line?: { from: End; to: Pt; over: string; id?: string; which?: 'from' | 'to' } }

export function Whiteboard({ s, n }: { s: Session; n: Note }) {
  const doc = s.sync.doc(n.id);
  const items = useBoard(doc);
  const root = useRef<HTMLDivElement>(null);
  const [view, setViewState] = useState<View>(() => savedView(n.id) ?? { x: 0, y: 0, z: 1 });
  const viewRef = useRef(view);
  const [tool, setToolState] = useState<Tool>('select');
  const toolRef = useRef(tool);
  const [sel, setSelState] = useState<Set<string>>(new Set());
  const selRef = useRef(sel);
  const [editing, setEditingState] = useState<string | null>(null);
  const editingRef = useRef(editing);
  const early = useRef('');
  const [live, setLive] = useState<Live>({});
  const [stickyColour, setStickyColour] = useState<BoardColour>('yellow');
  const [shape, setShape] = useState<Shape>('rect');
  const [space, setSpace] = useState(false);
  const [snapOn, setSnapOn] = useState(snapSaved);
  const snapRef = useRef(snapOn);
  snapRef.current = snapOn;
  const toggleSnap = () => { const on = !snapRef.current; setSnapOn(on); try { localStorage.setItem(SNAP_KEY, on ? 'on' : 'off'); } catch { /* private mode */ } };
  const spaceRef = useRef(false);
  const gesture = useRef<Gesture | null>(null);
  const pointers = useRef(new Map<number, Pt>());
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const undo = useMemo(() => new Y.UndoManager(boardOf(doc), { captureTimeout: 400 }), [doc]);
  useEffect(() => () => undo.destroy(), [undo]);
  /** Cards taken off just now, so Undo in the toast can put them back where they were. */
  const lastRemoved = useRef(new Map<string, Item>());

  const setView = (v: View) => { viewRef.current = v; setViewState(v); };
  const setTool = (t: Tool) => { toolRef.current = t; setToolState(t); };
  const setSel = (ids: Set<string>) => { selRef.current = ids; setSelState(ids); };
  const setEditing = (id: string | null) => { editingRef.current = id; early.current = ''; setEditingState(id); };

  // The view is remembered on this device (a moment after it stops changing).
  useEffect(() => { const t = setTimeout(() => saveView(n.id, view), 300); return () => clearTimeout(t); }, [view]);
  // A board opened for the first time on this device shows everything on it.
  useLayoutEffect(() => {
    if (savedView(n.id)) return;
    const r = root.current!.getBoundingClientRect();
    setView(fitView(bounds(items), r.width, r.height));
  }, []);

  // Every page inside the board has a card on it, once caught up with the other devices.
  const caught = s.sync.status !== 'connecting';
  useEffect(() => { if (caught) placeMissing(s.read, doc, n.id); }, [caught, s.read.kids.get(n.id)?.filter((k) => !k.trashed).length]);
  // Taking a card of a page inside the board off it moves the page to the trash.
  useEffect(() => watchCards(doc, s.treeDoc, n.id, (gone) => {
    const kept = new Map(lastRemoved.current);
    const names = gone.map((g) => title(s.read.notes.get(g)));
    toast(gone.length === 1 ? `Moved “${names[0]}” to the trash` : `Moved ${gone.length} pages to the trash`, {
      label: 'Undo',
      run: () => {
        for (const g of gone) {
          setNote(s.treeDoc, g, { trashed: 0 });
          const was = kept.get(g);
          addCard(doc, g, was?.x ?? 0, was?.y ?? 0, was?.full);
          if (was) setItem(doc, readBoard(doc).find((it) => it.page === g)!.id, { w: was.w, h: was.h });
        }
      },
    });
  }), [doc]);

  // ---------- coordinates ----------

  const rect = () => root.current!.getBoundingClientRect();
  // The board's size on screen, for the minimap (measured once it's on the page, and again when it changes).
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = root.current!;
    const measure = () => setArea((a) => (a && a.w === el.clientWidth && a.h === el.clientHeight ? a : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const toWorld = (cx: number, cy: number): Pt => {
    const r = rect();
    const v = viewRef.current;
    return { x: (cx - r.left - v.x) / v.z, y: (cy - r.top - v.y) / v.z };
  };
  const centreWorld = (): Pt => { const r = rect(); return toWorld(r.left + r.width / 2, r.top + r.height / 2); };
  const zoomAt = (cx: number, cy: number, z: number) => {
    const r = rect();
    const v = viewRef.current;
    const nz = clampZ(z);
    const mx = cx - r.left, my = cy - r.top;
    setView({ x: mx - (mx - v.x) * (nz / v.z), y: my - (my - v.y) * (nz / v.z), z: nz });
  };
  const zoomBy = (k: number) => { const r = rect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, viewRef.current.z * k); };
  const fit = () => { const r = rect(); setView(fitView(bounds(itemsRef.current), r.width, r.height)); };

  /** The item (not a line) at a point on the board, front first. */
  const itemAt = (p: Pt, skip?: string) => [...itemsRef.current].reverse().find((it) => it.type !== 'line' && it.id !== skip && p.x >= it.x && p.x <= it.x + it.w && p.y >= it.y && p.y <= it.y + it.h);

  // ---------- making things ----------

  const made = (id: string, edit: boolean) => {
    setSel(new Set([id]));
    setTool('select');
    if (edit) setEditing(id);
  };
  const makeAt = (type: ItemType, p: Pt) => {
    if (type === 'sticky') made(addItem(doc, 'sticky', { x: p.x - DEFAULT_SIZE.sticky.w / 2, y: p.y - DEFAULT_SIZE.sticky.h / 2, colour: stickyColour }), true);
    else if (type === 'text') made(addItem(doc, 'text', { x: p.x - 8, y: p.y - DEFAULT_SIZE.text.h / 2 }), true);
    else if (type === 'shape') made(addItem(doc, 'shape', { x: p.x - DEFAULT_SIZE.shape.w / 2, y: p.y - DEFAULT_SIZE.shape.h / 2, shape, colour: stickyColour === 'yellow' ? 'blue' : stickyColour }), true);
  };
  const makePage = (kind: 'page' | 'database', p: Pt) => {
    const id = createNote(s.treeDoc, n.id, '', kind === 'page' ? '' : 'database');
    const size = kind === 'page' ? FULL_SIZE : { w: 640, h: 360 };
    const card = addCard(doc, id, p.x - size.w / 2, p.y - 24, true);
    setItem(doc, card, size);
    made(card, false);
    requestAnimationFrame(() => (root.current?.querySelector(`[data-item="${card}"] .wb-card-title`) as HTMLInputElement | null)?.focus({ preventScroll: true }));
  };
  const addExisting = () => openDialog((close) => <PagePicker s={s} board={n.id} close={close} pick={(id) => {
    close();
    const c = centreWorld();
    made(addCard(doc, id, c.x - DEFAULT_SIZE.card.w / 2, c.y - DEFAULT_SIZE.card.h / 2), false);
  }} />);

  const remove = (ids: Iterable<string>) => {
    const all = [...ids];
    if (!all.length) return;
    lastRemoved.current = new Map(itemsRef.current.filter((it) => all.includes(it.id) && it.type === 'card').map((it) => [it.page, it]));
    removeItems(doc, all);
    setSel(new Set());
    setEditing(null);
  };
  const duplicate = (ids: Iterable<string>) => setSel(new Set(duplicateItems(doc, ids)));

  // ---------- pointers ----------

  const onDown = (e: PointerEvent) => {
    const target = e.target as Element;
    if (target.closest('.wb-ui') || e.button === 2) return;
    const itemEl = target.closest('[data-item]');
    const hit = itemEl?.getAttribute('data-item') ?? '';
    // A whole page or database in a card is used as it is; the card is selected.
    if (target.closest('.wb-live')) { if (!selRef.current.has(hit)) setSel(new Set([hit])); return; }
    if (target.closest('.wb-edit')) return;
    if (editingRef.current) { setEditing(null); }
    // The board is pressed, not a page in a card: that stops typing in it (the press itself doesn't move focus).
    if (typing(document.activeElement)) (document.activeElement as HTMLElement).blur();
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    root.current!.setPointerCapture(e.pointerId);
    if (pointers.current.size === 2) { // pinch: zoom and pan with two fingers
      setLive({});
      const [a, b] = [...pointers.current.values()];
      gesture.current = { k: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, v: viewRef.current };
      return;
    }
    if (pointers.current.size > 2) return;
    e.preventDefault();
    const p = toWorld(e.clientX, e.clientY);
    const t = toolRef.current;
    if (t === 'hand' || spaceRef.current || e.button === 1) { gesture.current = { k: 'pan', sx: e.clientX, sy: e.clientY, v: viewRef.current }; return; }

    const handle = target.closest('[data-handle]')?.getAttribute('data-handle');
    if (handle) {
      const id = target.closest('[data-handle]')!.getAttribute('data-for')!;
      const it = itemsRef.current.find((i) => i.id === id);
      if (!it) return;
      if (handle === 'from' || handle === 'to') { gesture.current = { k: 'end', id, which: handle }; return; }
      if (handle.startsWith('c')) { gesture.current = { k: 'connect', from: { item: id, x: 0, y: 0 } }; return; }
      gesture.current = { k: 'resize', id, corner: handle as Corner, box: { x: it.x, y: it.y, w: it.w, h: it.h }, sx: p.x, sy: p.y };
      return;
    }
    if (t === 'sticky' || t === 'text') { makeAt(t, p); return; }
    if (t === 'shape') { gesture.current = { k: 'shape', from: p }; return; }
    if (t === 'page' || t === 'database') { makePage(t, p); return; }
    if (t === 'line') {
      const on = itemAt(p);
      gesture.current = { k: 'connect', from: on ? { item: on.id, x: 0, y: 0 } : { item: '', x: p.x, y: p.y } };
      return;
    }
    // Selecting and moving.
    if (hit) {
      const sel = new Set(selRef.current);
      if (e.shiftKey) { if (sel.has(hit)) sel.delete(hit); else sel.add(hit); setSel(sel); if (!sel.has(hit)) return; }
      else if (!sel.has(hit)) setSel(new Set([hit]));
      gesture.current = { k: 'move', sx: p.x, sy: p.y, ids: [...(e.shiftKey ? sel : selRef.current.has(hit) ? selRef.current : new Set([hit]))], moved: false, dx: 0, dy: 0 };
      return;
    }
    if (e.pointerType === 'touch') { setSel(new Set()); gesture.current = { k: 'pan', sx: e.clientX, sy: e.clientY, v: viewRef.current }; return; }
    gesture.current = { k: 'marquee', from: p, base: e.shiftKey ? new Set(selRef.current) : new Set() };
    if (!e.shiftKey) setSel(new Set());
  };

  /** What a move or resize lines up with: everything else on the board, but lines, near enough to be on screen. */
  const snapTargets = (skip: Set<string>): Box[] => {
    const v = viewRef.current;
    const r = rect();
    const seen = { x: -v.x / v.z, y: -v.y / v.z, w: r.width / v.z, h: r.height / v.z };
    const near = { x: seen.x - seen.w, y: seen.y - seen.h, w: seen.w * 3, h: seen.h * 3 };
    return itemsRef.current.filter((it) => !skip.has(it.id) && it.type !== 'line' && overlaps(near, it));
  };

  const onMove = (e: PointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;
    if (g.k === 'pinch') {
      const [a, b] = [...pointers.current.values()];
      if (!a || !b) return;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const r = rect();
      const z = clampZ(g.v.z * (d / Math.max(1, g.d)));
      const wx = (g.mid.x - r.left - g.v.x) / g.v.z, wy = (g.mid.y - r.top - g.v.y) / g.v.z;
      setView({ x: mid.x - r.left - wx * z, y: mid.y - r.top - wy * z, z });
      return;
    }
    if (g.k === 'pan') { setView({ ...g.v, x: g.v.x + e.clientX - g.sx, y: g.v.y + e.clientY - g.sy }); return; }
    const p = toWorld(e.clientX, e.clientY);
    if (g.k === 'move') {
      let dx = p.x - g.sx, dy = p.y - g.sy;
      if (!g.moved && Math.hypot(dx, dy) * viewRef.current.z < 3) return;
      g.moved = true;
      // What's moved lines up with the edges and middles of what's around it, when snapping is on (Alt does the other).
      const ids = new Set(g.ids);
      const moving = itemsRef.current.filter((it) => ids.has(it.id) && it.type !== 'line');
      let guides: Guide[] = [];
      if (moving.length && snapRef.current !== e.altKey) {
        const b = bounds(moving);
        const s = snap({ ...b, x: b.x + dx, y: b.y + dy }, snapTargets(ids), SNAP_PX / viewRef.current.z);
        dx += s.dx; dy += s.dy; guides = s.guides;
      }
      g.dx = dx; g.dy = dy;
      setLive({ dx, dy, ids, guides });
    } else if (g.k === 'resize') {
      const b = { ...g.box };
      const dx = p.x - g.sx, dy = p.y - g.sy;
      if (g.corner.includes('w')) { const w = Math.max(MIN_SIZE, b.w - dx); b.x += b.w - w; b.w = w; } else b.w = Math.max(MIN_SIZE, b.w + dx);
      if (g.corner.includes('n')) { const h = Math.max(MIN_SIZE, b.h - dy); b.y += b.h - h; b.h = h; } else b.h = Math.max(MIN_SIZE, b.h + dy);
      // The edges being dragged line up with those of what's around it, when snapping is on (Alt does the other).
      let guides: Guide[] = [];
      if (snapRef.current !== e.altKey) {
        const w = g.corner.includes('w'), n = g.corner.includes('n');
        const s = snap(b, snapTargets(new Set([g.id])), SNAP_PX / viewRef.current.z, { x: [w ? 0 : 2], y: [n ? 0 : 2] });
        if (w) { b.x += s.dx; b.w -= s.dx; } else b.w += s.dx;
        if (n) { b.y += s.dy; b.h -= s.dy; } else b.h += s.dy;
        if (b.w >= MIN_SIZE && b.h >= MIN_SIZE) guides = s.guides;
        else { b.w = Math.max(MIN_SIZE, b.w); b.h = Math.max(MIN_SIZE, b.h); }
      }
      setLive({ box: { ...b, id: g.id }, guides });
    } else if (g.k === 'marquee') {
      const box = { x: Math.min(g.from.x, p.x), y: Math.min(g.from.y, p.y), w: Math.abs(p.x - g.from.x), h: Math.abs(p.y - g.from.y) };
      setLive({ marquee: box });
      const inside = new Set(g.base);
      for (const it of itemsRef.current) if (overlaps(box, it.type === 'line' ? bounds([it], itemsRef.current) : it)) inside.add(it.id);
      setSel(inside);
    } else if (g.k === 'shape') {
      setLive({ box: { x: Math.min(g.from.x, p.x), y: Math.min(g.from.y, p.y), w: Math.abs(p.x - g.from.x), h: Math.abs(p.y - g.from.y) } });
    } else if (g.k === 'connect') {
      setLive({ line: { from: g.from, to: p, over: itemAt(p, g.from.item)?.id ?? '' } });
    } else if (g.k === 'end') {
      const line = itemsRef.current.find((i) => i.id === g.id);
      if (!line) return;
      const other = line[g.which === 'from' ? 'to' : 'from'];
      setLive({ line: { from: other, to: p, over: itemAt(p, other.item)?.id ?? '', id: g.id, which: g.which } });
    }
  };

  const onUp = (e: PointerEvent) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g) return;
    if (g.k === 'pinch') { if (pointers.current.size < 2) gesture.current = null; return; }
    if (pointers.current.size) return;
    gesture.current = null;
    const p = toWorld(e.clientX, e.clientY);
    const l = live;
    setLive({});
    if (g.k === 'move' && g.moved) moveItems(doc, g.ids, g.dx, g.dy);
    else if (g.k === 'resize' && l.box) {
      setItem(doc, g.id, { x: l.box.x, y: l.box.y, w: l.box.w, h: l.box.h });
    } else if (g.k === 'shape') {
      const box = l.box && l.box.w * viewRef.current.z > 8 && l.box.h * viewRef.current.z > 8 ? l.box : null;
      if (box) made(addItem(doc, 'shape', { ...box, shape, colour: stickyColour === 'yellow' ? 'blue' : stickyColour }), true);
      else makeAt('shape', p);
    } else if (g.k === 'connect') {
      setTool('select');
      const over = itemAt(p, g.from.item);
      const own = itemsRef.current.find((i) => i.id === g.from.item);
      if (own && !over && p.x >= own.x && p.x <= own.x + own.w && p.y >= own.y && p.y <= own.y + own.h) return; // let go on where it started
      if (!own && !over && Math.hypot(p.x - g.from.x, p.y - g.from.y) * viewRef.current.z < 12) return; // a click, not a line
      made(addItem(doc, 'line', { from: g.from, to: over ? { item: over.id, x: 0, y: 0 } : { item: '', x: p.x, y: p.y }, colour: 'grey' }), false);
    } else if (g.k === 'end') {
      const line = itemsRef.current.find((i) => i.id === g.id);
      if (line) {
        const other = line[g.which === 'from' ? 'to' : 'from'];
        const over = itemAt(p, other.item);
        setItem(doc, g.id, { [g.which]: over ? { item: over.id, x: 0, y: 0 } : { item: '', x: p.x, y: p.y } });
      }
    }
  };

  // Pointer moves and lifts are followed on the window, so a drag that leaves the board still ends.
  const handlers = useRef({ onMove, onUp });
  handlers.current = { onMove, onUp };
  useEffect(() => {
    const move = (e: PointerEvent) => handlers.current.onMove(e);
    const up = (e: PointerEvent) => handlers.current.onUp(e);
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    return () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
  }, []);

  // Scrolling pans; Ctrl/⌘ (or a trackpad pinch) zooms. A page in a card scrolls itself.
  useEffect(() => {
    const el = root.current!;
    const wheel = (e: WheelEvent) => {
      const inCard = (e.target as Element).closest('.wb-live');
      if (inCard && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, viewRef.current.z * Math.exp(-e.deltaY * unit * 0.0025 * (e.ctrlKey && !e.metaKey && Math.abs(e.deltaY) < 50 ? 4 : 1)));
      else { const v = viewRef.current; setView({ ...v, x: v.x - (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit, y: v.y - (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * unit }); }
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const onDouble = (e: MouseEvent) => {
    // The board holds the pointer while it's pressed, so the click lands on it: what's under the pointer is what was clicked.
    const target = document.elementFromPoint(e.clientX, e.clientY) ?? (e.target as Element);
    if (target.closest('.wb-ui, .wb-live, .wb-edit, [data-handle]')) return;
    const id = target.closest('[data-item]')?.getAttribute('data-item');
    const it = id ? itemsRef.current.find((i) => i.id === id) : undefined;
    if (!it) { if (toolRef.current === 'select') makeAt('sticky', toWorld(e.clientX, e.clientY)); return; }
    if (it.type === 'card') { navigate(notePath(it.page)); return; }
    setSel(new Set([it.id]));
    setEditing(it.id);
  };

  // ---------- keys ----------

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e: KeyboardEvent) => {
    if (typing(e.target) || document.querySelector('.modal-layer, .menu-layer')) return;
    // Keys typed between placing a sticky and its text box showing go into it.
    if (editingRef.current) { if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) { e.preventDefault(); early.current += e.key; } return; }
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    const sel = selRef.current;
    if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) undo.redo(); else undo.undo(); setSel(new Set()); return; }
    if (mod && k === 'y') { e.preventDefault(); undo.redo(); return; }
    if (mod && k === 'd') { e.preventDefault(); if (sel.size) duplicate(sel); return; }
    if (mod && k === 'a') { e.preventDefault(); setSel(new Set(itemsRef.current.map((i) => i.id))); return; }
    if (mod || e.altKey) return;
    if (e.key === ' ') { e.preventDefault(); if (!spaceRef.current) { spaceRef.current = true; setSpace(true); } return; }
    if (e.key === 'Escape') { if (toolRef.current !== 'select') setTool('select'); else setSel(new Set()); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel.size) { e.preventDefault(); remove(sel); return; }
    if (e.key === 'Enter' && sel.size === 1) {
      const it = itemsRef.current.find((i) => sel.has(i.id));
      if (it && it.type !== 'card') { e.preventDefault(); setEditing(it.id); }
      return;
    }
    if (e.key.startsWith('Arrow') && sel.size) {
      e.preventDefault();
      const step = (e.shiftKey ? 10 : 1) / viewRef.current.z;
      moveItems(doc, sel, e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0);
      return;
    }
    if (e.key === '+' || e.key === '=') { zoomBy(1.25); return; }
    if (e.key === '-' || e.key === '_') { zoomBy(0.8); return; }
    if (e.key === '!' || (e.shiftKey && e.code === 'Digit1')) { fit(); return; }
    if (e.repeat) return;
    const t = TOOL_KEYS[k];
    if (t) { e.preventDefault(); setTool(t); }
  };
  useEffect(() => {
    const down = (e: KeyboardEvent) => keys.current(e);
    const up = (e: KeyboardEvent) => { if (e.key === ' ') { spaceRef.current = false; setSpace(false); } };
    addEventListener('keydown', down);
    addEventListener('keyup', up);
    return () => { removeEventListener('keydown', down); removeEventListener('keyup', up); };
  }, []);

  // ---------- drawing ----------

  // What's drawn: the board as it is, with a drag under way applied.
  const shown = useMemo(() => items.map((it) => {
    if (live.ids?.has(it.id) && live.dx !== undefined) {
      if (it.type !== 'line') return { ...it, x: it.x + live.dx, y: it.y + live.dy! };
      return {
        ...it,
        from: it.from.item ? it.from : { ...it.from, x: it.from.x + live.dx, y: it.from.y + live.dy! },
        to: it.to.item ? it.to : { ...it.to, x: it.to.x + live.dx, y: it.to.y + live.dy! },
      };
    }
    if (live.box?.id === it.id) return { ...it, ...live.box, id: it.id };
    return it;
  }), [items, live]);
  const byId = useMemo(() => new Map(shown.map((it) => [it.id, it])), [shown]);
  const lines = shown.filter((it) => it.type === 'line' && it.id !== live.line?.id);
  const things = shown.filter((it) => it.type !== 'line');
  const selected = shown.filter((it) => sel.has(it.id));

  const v = view;
  const screen = (b: Box): Box => ({ x: b.x * v.z + v.x, y: b.y * v.z + v.y, w: b.w * v.z, h: b.h * v.z });
  const grid = 22 * v.z * (v.z < 0.35 ? 4 : v.z < 0.7 ? 2 : 1);

  // The line being drawn, or an end being moved.
  let drawing: JSX.Element | null = null;
  if (live.line) {
    const tmp: Item = {
      ...(live.line.id ? byId.get(live.line.id)! : { id: '', type: 'line', x: 0, y: 0, w: 0, h: 0, z: 0, colour: 'grey', shape: 'rect', text: '', page: '', full: false, style: 'curve', dash: false, arrows: 'end' }),
      id: '~', type: 'line',
      from: live.line.which === 'from' ? { item: live.line.over, x: live.line.to.x, y: live.line.to.y } : live.line.from,
      to: live.line.which === 'from' ? live.line.from : { item: live.line.over, x: live.line.to.x, y: live.line.to.y },
    } as Item;
    const path = linePath(byId, tmp);
    drawing = <path d={path.d} class="wb-line" style={{ stroke: `var(--wb-${tmp.colour})` }} stroke-dasharray={tmp.dash ? '6 5' : undefined}
      marker-end={tmp.arrows !== 'none' ? `url(#wb-ar-${tmp.colour})` : undefined} marker-start={tmp.arrows === 'both' ? `url(#wb-ar-${tmp.colour})` : undefined} />;
  }

  const oneSel = selected.length === 1 ? selected[0] : null;
  const selBox = selected.length ? screen(bounds(selected, shown)) : null;
  const moving = !!gesture.current && gesture.current.k !== 'marquee';
  const fresh = location.search.includes('new');

  return (
    <div ref={root} class={`wb tool-${tool}${space ? ' panning' : ''}`} tabIndex={-1}
      style={{ backgroundSize: `${grid}px ${grid}px`, backgroundPosition: `${v.x}px ${v.y}px` }}
      onPointerDown={onDown} onDblClick={onDouble} onContextMenu={(e) => { if (!(e.target as Element).closest('.wb-live, .wb-edit')) e.preventDefault(); }}>
      <div class="wb-world" style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.z})` }}>
        <svg class="wb-lines" width="1" height="1" aria-hidden="true">
          <defs>
            {BOARD_COLOURS.map((c) => (
              <marker id={`wb-ar-${c}`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
                <path d="M0,0.5 L10,5 L0,9.5 z" style={{ fill: `var(--wb-${c})` }} />
              </marker>
            ))}
          </defs>
          {lines.map((it) => {
            const path = linePath(byId, it);
            return (
              <g key={it.id} data-item={it.id} class={sel.has(it.id) ? 'on' : ''}>
                <path d={path.d} class="wb-hit" style={{ strokeWidth: `${Math.max(14, 14 / v.z)}px` }} />
                <path d={path.d} class="wb-line" style={{ stroke: `var(--wb-${it.colour})` }} stroke-dasharray={it.dash ? '6 5' : undefined}
                  marker-end={it.arrows !== 'none' ? `url(#wb-ar-${it.colour})` : undefined} marker-start={it.arrows === 'both' ? `url(#wb-ar-${it.colour})` : undefined} />
              </g>
            );
          })}
          {drawing}
        </svg>
        {things.map((it) => <Thing key={it.id} s={s} board={n.id} doc={doc} it={it} on={sel.has(it.id)} editing={editing === it.id} done={() => setEditing(null)} early={early}
          over={live.line?.over === it.id} />)}
        {lines.map((it) => {
          const mid = linePath(byId, it).mid;
          if (editing === it.id) return <LineLabel key={it.id} doc={doc} it={it} at={mid} done={() => setEditing(null)} />;
          return it.text.trim() ? <div key={`l${it.id}`} class="wb-label" data-item={it.id} style={{ left: `${mid.x}px`, top: `${mid.y}px` }}>{it.text}</div> : null;
        })}
        {tool === 'shape' && live.box && !live.box.id && <div class={`wb-ghost wb-shape s-${shape}`} style={{ left: `${live.box.x}px`, top: `${live.box.y}px`, width: `${live.box.w}px`, height: `${live.box.h}px` }} />}
        {live.guides?.map((gd) => <div class="wb-guide" style={gd.axis === 'x'
          ? { left: `${gd.at - 0.5 / v.z}px`, top: `${gd.from}px`, width: `${1 / v.z}px`, height: `${gd.to - gd.from}px` }
          : { top: `${gd.at - 0.5 / v.z}px`, left: `${gd.from}px`, height: `${1 / v.z}px`, width: `${gd.to - gd.from}px` }} />)}
        {live.marquee && <div class="wb-marquee" style={{ left: `${live.marquee.x}px`, top: `${live.marquee.y}px`, width: `${live.marquee.w}px`, height: `${live.marquee.h}px`, borderWidth: `${1 / v.z}px` }} />}
      </div>

      {/* The selection, drawn at the screen's scale so its handles stay the same size at any zoom. */}
      {selBox && !editing && (
        <div class="wb-sel">
          {oneSel && oneSel.type !== 'line' ? (
            <>
              <div class="wb-sel-box" style={{ left: `${selBox.x - 4}px`, top: `${selBox.y - 4}px`, width: `${selBox.w + 8}px`, height: `${selBox.h + 8}px` }} />
              {!moving && (['nw', 'ne', 'sw', 'se'] as Corner[]).map((c) => (
                <i class={`wb-h ${c}`} data-handle={c} data-for={oneSel.id} style={{ left: `${selBox.x + (c.includes('w') ? -4 : selBox.w + 4)}px`, top: `${selBox.y + (c.includes('n') ? -4 : selBox.h + 4)}px` }} />
              ))}
              {!moving && [['cl', 0, 0.5], ['cr', 1, 0.5], ['ct', 0.5, 0], ['cb', 0.5, 1]].map(([c, fx, fy]) => (
                <i class="wb-dot" data-handle={c as string} data-for={oneSel.id} title="Drag to connect"
                  style={{ left: `${selBox.x + selBox.w * (fx as number) + ((fx as number) === 0 ? -18 : (fx as number) === 1 ? 18 : 0)}px`, top: `${selBox.y + selBox.h * (fy as number) + ((fy as number) === 0 ? -18 : (fy as number) === 1 ? 18 : 0)}px` }} />
              ))}
            </>
          ) : oneSel ? (
            (() => {
              const p = linePath(byId, oneSel);
              const a = { x: p.a.x * v.z + v.x, y: p.a.y * v.z + v.y };
              const b = { x: p.b.x * v.z + v.x, y: p.b.y * v.z + v.y };
              return !moving && <>
                <i class="wb-h end" data-handle="from" data-for={oneSel.id} style={{ left: `${a.x}px`, top: `${a.y}px` }} />
                <i class="wb-h end" data-handle="to" data-for={oneSel.id} style={{ left: `${b.x}px`, top: `${b.y}px` }} />
              </>;
            })()
          ) : <div class="wb-sel-box" style={{ left: `${selBox.x - 4}px`, top: `${selBox.y - 4}px`, width: `${selBox.w + 8}px`, height: `${selBox.h + 8}px` }} />}
        </div>
      )}
      {selBox && !moving && !live.marquee && (
        <SelectionBar s={s} doc={doc} items={selected} box={selBox} edit={(id) => setEditing(id)} remove={() => remove(selRef.current)}
          duplicate={() => duplicate(selRef.current)} front={() => toFront(doc, selRef.current)} back={() => toBack(doc, selRef.current)} />
      )}

      <BoardTitle s={s} n={n} focus={fresh} />
      {!items.length && tool === 'select' && (
        <div class="wb-empty muted">Pick a tool below, or double-click to add a sticky.</div>
      )}
      <Toolbar tool={tool} setTool={setTool} addExisting={addExisting} />
      {(tool === 'sticky' || tool === 'shape') && (
        <div class="wb-ui wb-pal" role="group" aria-label={tool === 'shape' ? 'Shape' : 'Colour'}>
          {tool === 'shape' && <>
            {SHAPES.map((sh) => <button type="button" class={`wb-pal-sh${shape === sh ? ' on' : ''}`} aria-label={SHAPE_NAME[sh]} title={SHAPE_NAME[sh]} onClick={() => setShape(sh)}><ShapeGlyph shape={sh} /></button>)}
            <span class="wb-sep" />
          </>}
          {BOARD_COLOURS.map((c) => <button type="button" class={`wb-sw${stickyColour === c ? ' on' : ''}`} style={{ background: `var(--wb-${c}-bg)`, borderColor: `var(--wb-${c})` }}
            aria-label={COLOUR_NAME[c]} title={COLOUR_NAME[c]} onClick={() => setStickyColour(c)} />)}
        </div>
      )}
      <div class="wb-ui wb-zoom">
        <button type="button" class={`wb-snap${snapOn ? ' on' : ''}`} aria-pressed={snapOn} title={snapOn ? 'Snapping to other items is on (hold Alt to place freely)' : 'Snap to other items (hold Alt to snap once)'}
          onClick={toggleSnap}>Snap</button>
        <i class="wb-zoom-sep" />
        <button type="button" aria-label="Zoom out" title="Zoom out (−)" onClick={() => zoomBy(0.8)}>−</button>
        <button type="button" class="wb-pct" title="Zoom to 100%" onClick={() => zoomBy(1 / viewRef.current.z)}>{Math.round(v.z * 100)}%</button>
        <button type="button" aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoomBy(1.25)}>+</button>
        <button type="button" title="Show everything (Shift+1)" onClick={fit}>Fit</button>
      </div>
      {!coarse() && area && items.length > 0 && <MiniMap items={shown} view={v} area={area} go={(p) => setView({ ...viewRef.current, x: area.w / 2 - p.x * viewRef.current.z, y: area.h / 2 - p.y * viewRef.current.z })} />}
    </div>
  );
}

// ---------- items ----------

function ShapeGlyph({ shape }: { shape: Shape }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
      {shape === 'rect' ? <rect x="2" y="3.5" width="12" height="9" rx="2" /> : shape === 'ellipse' ? <ellipse cx="8" cy="8" rx="6" ry="4.6" /> : <path d="M8 2l6 6-6 6-6-6z" stroke-linejoin="round" />}
    </svg>
  );
}

/** A sticky, shape, text or card on the board. */
function Thing({ s, board, doc, it, on, editing, done, over, early }: { s: Session; board: string; doc: Y.Doc; it: Item; on: boolean; editing: boolean; done: () => void; over: boolean; early: { current: string } }) {
  const style = { left: `${it.x}px`, top: `${it.y}px`, width: `${it.w}px`, height: `${it.h}px`, zIndex: it.z };
  const cls = `wb-it${on ? ' on' : ''}${over ? ' over' : ''}`;
  if (it.type === 'card') return <Card s={s} board={board} it={it} cls={cls} style={style} />;
  const text = it.rich ? (editing ? <RichEdit board={board} doc={doc} it={it} done={done} early={early} /> : <RichView doc={doc} it={it} />)
    : editing ? <TextEdit doc={doc} it={it} done={done} early={early} /> : <div class="wb-txt">{it.text}</div>;
  if (it.type === 'sticky') return <div class={`${cls} wb-sticky`} data-item={it.id} style={{ ...style, background: `var(--wb-${it.colour}-bg)` }}>{text}</div>;
  if (it.type === 'text') return <div class={`${cls} wb-text`} data-item={it.id} style={{ ...style, color: it.colour === 'grey' ? 'var(--fg)' : `var(--wb-${it.colour})` }}>{text}</div>;
  return (
    <div class={`${cls} wb-shape s-${it.shape}`} data-item={it.id}
      style={{ ...style, ...(it.shape === 'diamond' ? {} : { background: `var(--wb-${it.colour}-bg)`, borderColor: `var(--wb-${it.colour})` }) }}>
      {it.shape === 'diamond' && (
        <svg class="wb-dia" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d="M50 1 L99 50 L50 99 L1 50 Z" style={{ fill: `var(--wb-${it.colour}-bg)`, stroke: `var(--wb-${it.colour})` }} vector-effect="non-scaling-stroke" />
        </svg>
      )}
      {text}
    </div>
  );
}

/** Typing in a sticky, shape or text: the item's Y.Text, changed where it differs, so typing elsewhere is kept. The
 *  box is the source while typing here; a change from another device is put in around the caret. */
function TextEdit({ doc, it, done, early }: { doc: Y.Doc; it: Item; done: () => void; early: { current: string } }) {
  const el = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const t = el.current!;
    const tx = textOf(doc, it.id);
    t.value = tx?.toString() ?? '';
    if (early.current && tx) { t.value += early.current; setText(tx, t.value); }
    early.current = '';
    t.focus({ preventScroll: true });
    t.setSelectionRange(t.value.length, t.value.length);
    grow();
    if (!tx) return;
    const remote = (_: Y.YTextEvent, tr: Y.Transaction) => {
      if (tr.local) return;
      const next = tx.toString();
      if (t.value === next) return;
      const at = t.selectionStart;
      const tail = t.value.length - at;
      t.value = next;
      const k = Math.max(0, next.length - tail);
      t.setSelectionRange(k, k);
      grow();
    };
    tx.observe(remote);
    return () => tx.unobserve(remote);
  }, []);
  // A text item grows to fit what's typed.
  const grow = () => {
    const t = el.current;
    if (t && it.type === 'text' && t.scrollHeight > it.h + 1) setItem(doc, it.id, { h: t.scrollHeight });
  };
  return (
    <textarea ref={el} class="wb-edit wb-txt" aria-label="Text" placeholder={it.type === 'text' ? 'Type something' : ''}
      onInput={(e) => { const tx = textOf(doc, it.id); if (tx) setText(tx, e.currentTarget.value); grow(); }}
      onBlur={() => { if (it.type === 'text' && !el.current?.value.trim()) removeItems(doc, [it.id]); done(); }}
      onKeyDown={(e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); e.stopPropagation(); el.current?.blur(); } }} />
  );
}

/** The rich text of a sticky, as it reads (drawn again only when it changes). */
let stickySchema: Schema | null = null;
function RichView({ doc, it }: { doc: Y.Doc; it: Item }) {
  const el = useRef<HTMLDivElement>(null);
  const frag = richOf(doc, it.id);
  const [rev, setRev] = useState(0);
  useEffect(() => {
    if (!frag) return;
    const on = () => setRev((r) => r + 1);
    frag.observeDeep(on);
    return () => frag.unobserveDeep(on);
  }, [frag]);
  useLayoutEffect(() => {
    const host = el.current!;
    host.replaceChildren();
    if (!frag) return;
    stickySchema ??= getSchema(richExtensions({}));
    try {
      const node = PMNode.fromJSON(stickySchema, yXmlFragmentToProsemirrorJSON(frag));
      host.append(DOMSerializer.fromSchema(stickySchema).serializeFragment(node.content));
    } catch { host.textContent = it.text; }
  }, [frag, rev]);
  return <div ref={el} class="wb-txt md wb-rich" />;
}

/** Typing in a sticky: its rich text in the editor notes use (formatting, Markdown as you type, the toolbar on a
 *  selection), so two devices typing in it merge as in a note. Leaving it (Escape, or a press elsewhere) ends it. */
function RichEdit({ board, doc, it, done, early }: { board: string; doc: Y.Doc; it: Item; done: () => void; early: { current: string } }) {
  const frag = richOf(doc, it.id);
  if (!frag) return null;
  return (
    <div class="wb-edit wb-txt wb-rich-edit"
      onFocusOut={(e) => {
        const to = e.relatedTarget as Element | null;
        if (to && (e.currentTarget.contains(to) || to.closest('.rt-bar, .popover, .menu-layer'))) return;
        done();
      }}>
      <NoteEditor doc={doc} fragment={frag} host={board} placeholder="" inCard onMake={() => ''}
        ready={(ed) => {
          // Focused now (the editor's own focus waits a frame, and keys typed meanwhile would be lost).
          ed.commands.setTextSelection(ed.state.doc.content.size);
          (ed.view.dom as HTMLElement).focus({ preventScroll: true });
          if (early.current) ed.commands.insertContent(early.current);
          early.current = '';
        }} />
    </div>
  );
}

function LineLabel({ doc, it, at, done }: { doc: Y.Doc; it: Item; at: Pt; done: () => void }) {
  const el = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { const t = el.current!; t.value = it.text; t.focus({ preventScroll: true }); t.select(); }, []);
  return (
    <input ref={el} class="wb-edit wb-label editing" style={{ left: `${at.x}px`, top: `${at.y}px` }} placeholder="Label" aria-label="Label"
      onInput={(e) => { const tx = textOf(doc, it.id); if (tx) setText(tx, e.currentTarget.value); }}
      onBlur={done} onKeyDown={(e) => { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); el.current?.blur(); } }} />
  );
}

// ---------- cards ----------

/** A page or database on the board: in preview, its icon, title and properties; as a full page, the page itself. */
function Card({ s, board, it, cls, style }: { s: Session; board: string; it: Item; cls: string; style: Record<string, string | number> }) {
  const n = s.read.notes.get(it.page);
  const gone = !n || inTrash(s.read, it.page);
  const where = gone ? null : livesElsewhere(s.read, n, board); // a link to a page that lives elsewhere
  const kind = n?.kind === 'database' ? 'Database' : n?.kind === WHITEBOARD ? 'Whiteboard' : isRow(s.read, n) ? 'Row' : 'Page';
  const full = it.full && !gone && n.kind !== WHITEBOARD;
  const open = (e: MouseEvent) => { e.stopPropagation(); if (n) navigate(notePath(n.id)); };
  return (
    <div class={`${cls} wb-card${full ? ' full' : ''}`} data-item={it.id} style={style}>
      <div class="wb-card-head">
        <span class="wb-card-ic" title={where ? `A link to a page in ${where}` : undefined}><PageIcon n={n} size={14} linked={!!where} /></span>
        <span class="ell wb-card-name">{gone ? (n ? `${title(n)} (in the trash)` : s.sync.status === 'connecting' ? '' : 'Deleted page') : full ? kind : title(n)}
          {full && where && <span class="wb-card-where"> in {where}</span>}</span>
        {!gone && <button type="button" class="wb-ui icon-btn wb-open" title="Open" aria-label={`Open ${title(n)}`} onClick={open}><External size={13} /></button>}
      </div>
      {gone ? <div class="wb-card-body muted">{n ? 'Restore it from the trash to see it here.' : ''}</div>
        : full ? <FullCard s={s} n={n} />
        : <>{where && <p class="wb-card-sub muted wb-card-in">In {where}</p>}<Props s={s} n={n} /></>}
    </div>
  );
}

/** A page's properties: a row's values, else when it was made and edited and what's in it. */
function Props({ s, n }: { s: Session; n: Note }) {
  const t = s.read;
  const list: Array<[string, string]> = [];
  if (n.kind === 'database') {
    const cols = columnsOf(s.treeDoc, n.id);
    const rows = rowsOf(t, s.treeDoc, n.id, cols);
    return (
      <div class="wb-card-body">
        <p class="wb-card-sub muted">{rows.length === 1 ? '1 row' : `${rows.length} rows`}{cols.length ? ` · ${cols.length === 1 ? '1 column' : `${cols.length} columns`}` : ''}</p>
        {rows.length > 0 && (
          <table class="wb-card-rows">
            <thead><tr><th>Name</th>{cols.slice(0, 3).map((c) => <th class="ell">{c.name}</th>)}</tr></thead>
            <tbody>{rows.slice(0, 6).map((r) => <tr><td class="ell"><PageIcon n={r.note} size={12} /> {title(r.note)}</td>{cols.slice(0, 3).map((c) => <td class="ell">{show(c, r.values.get(c.id))}</td>)}</tr>)}</tbody>
          </table>
        )}
      </div>
    );
  }
  if (isRow(t, n)) {
    const db = t.notes.get(n.parent)!;
    const cols = columnsOf(s.treeDoc, db.id);
    const r = rowOf(s, db.id, cols, n.id);
    for (const c of propertiesOf(s.treeDoc, db.id, cols).shown) { const v = show(c, r?.values.get(c.id)); if (v) list.push([c.name, v]); }
    list.push(['In', title(db)]);
  } else {
    if (n.kind === WHITEBOARD) list.push(['Whiteboard', '']);
    const inside = children(t, n.id).length;
    if (inside) list.push(['Pages inside', String(inside)]);
    list.push(['Created', new Date(n.created).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })]);
    list.push(['Edited', when(n.updated)]);
  }
  return (
    <dl class="wb-card-body wb-props">
      {list.map(([k, v]) => <div class="wb-prop"><dt class="ell">{k}</dt><dd class="ell">{v}</dd></div>)}
    </dl>
  );
}

/** The whole page (its title, values and text) or database, used in place. */
function FullCard({ s, n }: { s: Session; n: Note }) {
  useLinkedPages(s, n);
  const isDb = n.kind === 'database';
  return (
    <div class="wb-card-body wb-live">
      <input class="wb-card-title" value={n.title} placeholder={isDb ? 'Untitled database' : 'Untitled'} aria-label="Title"
        onInput={(e) => setNote(s.treeDoc, n.id, { title: e.currentTarget.value, updated: Date.now() })}
        onKeyDown={(e) => { if (e.key === 'Enter' && !isDb) { e.preventDefault(); (e.currentTarget.parentElement?.querySelector('.note-pm') as HTMLElement | null)?.focus(); } }} />
      {isDb ? <DatabaseTable s={s} db={n} bare /> : <>
        {isRow(s.read, n) && <RowProps s={s} row={n} />}
        <NoteEditor key={n.id} doc={s.sync.doc(n.id)} note={n.id} inCard placeholder="Write something, or type / for blocks…"
          onMake={(kind) => {
            const made = createNote(s.treeDoc, n.id, '', kind === 'page' ? '' : kind === 'whiteboard' ? WHITEBOARD : 'database');
            if (kind === 'page') openNewPage(s, made);
            return made;
          }} />
      </>}
    </div>
  );
}

// ---------- the selection's bar ----------

function SelectionBar({ s, doc, items, box, edit, remove, duplicate, front, back }: {
  s: Session; doc: Y.Doc; items: Item[]; box: Box; edit: (id: string) => void; remove: () => void; duplicate: () => void; front: () => void; back: () => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(200);
  useLayoutEffect(() => { const ow = el.current?.offsetWidth; if (ow && ow !== w) setW(ow); });
  const one = items.length === 1 ? items[0] : null;
  const all = (patch: Parameters<typeof setItem>[2]) => doc.transact(() => { for (const it of items) setItem(doc, it.id, patch); });
  const colour = items.find((it) => it.type !== 'card')?.colour;
  const coloured = items.some((it) => it.type !== 'card');
  const parent = el.current?.parentElement?.getBoundingClientRect();
  const left = Math.max(8, Math.min(box.x + box.w / 2 - w / 2, (parent?.width ?? 1e4) - w - 8));
  const dots = items.length === 1 && items[0].type !== 'line' ? 18 : 0; // clear of the connector dots
  const top = box.y > 64 + dots ? box.y - 52 - dots : box.y + box.h + 14 + dots;
  const more: MenuItem[] = [
    ...(one && one.type !== 'card' ? [{ label: one.type === 'line' ? 'Edit label' : 'Edit text', run: () => edit(one.id) }] : []),
    { label: 'Bring to front', run: front },
    { label: 'Send to back', run: back },
    { label: 'Duplicate', run: duplicate, key: '⌘D' },
    { label: 'Delete', danger: true, run: remove, key: 'Del' },
  ];
  const n = one?.type === 'card' ? s.read.notes.get(one.page) : undefined;
  return (
    <div ref={el} class="wb-ui wb-bar" style={{ left: `${left}px`, top: `${top}px` }} role="toolbar" aria-label="Selection">
      {coloured && (
        <button type="button" class="wb-b" title="Colour" onClick={(e) => openPopover((close) => (
          <div class="wb-colours" role="group" aria-label="Colour">
            {BOARD_COLOURS.map((c) => <button type="button" class={`wb-sw${c === colour ? ' on' : ''}`} style={{ background: `var(--wb-${c}-bg)`, borderColor: `var(--wb-${c})` }}
              aria-label={COLOUR_NAME[c]} title={COLOUR_NAME[c]} onClick={() => { all({ colour: c }); close(); }} />)}
          </div>
        ), e.currentTarget)}>
          <span class="wb-sw" style={{ background: `var(--wb-${colour}-bg)`, borderColor: `var(--wb-${colour})` }} /><span>Colour</span>
        </button>
      )}
      {one?.type === 'shape' && (
        <span class="wb-seg">{SHAPES.map((sh) => <button type="button" class={one.shape === sh ? 'on' : ''} title={SHAPE_NAME[sh]} aria-label={SHAPE_NAME[sh]} onClick={() => all({ shape: sh })}><ShapeGlyph shape={sh} /></button>)}</span>
      )}
      {one?.type === 'line' && <>
        <span class="wb-seg">
          {(['curve', 'straight', 'elbow'] as const).map((st) => <button type="button" class={one.style === st ? 'on' : ''} title={st[0].toUpperCase() + st.slice(1)} aria-label={st} onClick={() => all({ style: st })}><LineGlyph style={st} /></button>)}
        </span>
        <button type="button" class={`wb-b${one.dash ? ' on' : ''}`} title="Dashed" aria-pressed={one.dash} onClick={() => all({ dash: !one.dash })}>┄</button>
        <button type="button" class="wb-b" title="Arrows" onClick={() => all({ arrows: one.arrows === 'end' ? 'both' : one.arrows === 'both' ? 'none' : 'end' })}>
          {one.arrows === 'end' ? '→' : one.arrows === 'both' ? '↔' : '—'}
        </button>
        <button type="button" class="wb-b" onClick={() => edit(one.id)}>Label</button>
      </>}
      {one?.type === 'card' && n && n.kind !== WHITEBOARD && !inTrash(s.read, n.id) && (
        <span class="wb-seg text">
          <button type="button" class={!one.full ? 'on' : ''} onClick={() => setItem(doc, one.id, { full: false, ...(one.h > DEFAULT_SIZE.card.h * 1.6 ? { h: DEFAULT_SIZE.card.h, w: Math.max(DEFAULT_SIZE.card.w, Math.min(one.w, 360)) } : {}) })}>Preview</button>
          <button type="button" class={one.full ? 'on' : ''} onClick={() => setItem(doc, one.id, { full: true, ...(one.h < FULL_SIZE.h ? { w: Math.max(one.w, n.kind === 'database' ? 640 : FULL_SIZE.w), h: FULL_SIZE.h } : {}) })}>Full page</button>
        </span>
      )}
      {one?.type === 'card' && n && <button type="button" class="wb-b" onClick={() => navigate(notePath(n.id))}>Open <External size={12} /></button>}
      {coloured || one?.type === 'card' ? <span class="wb-sep" /> : null}
      <button type="button" class="wb-b" aria-label="More" title="More" onClick={(e) => openMenu(more, e.currentTarget)}><Dots /></button>
    </div>
  );
}

function LineGlyph({ style }: { style: 'curve' | 'straight' | 'elbow' }) {
  const d = style === 'curve' ? 'M2 13 C 8 13, 8 3, 14 3' : style === 'straight' ? 'M2 13 L14 3' : 'M2 13 H8 V3 H14';
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={d} /></svg>;
}

// ---------- the rest ----------

function BoardTitle({ s, n, focus }: { s: Session; n: Note; focus: boolean }) {
  const el = useRef<HTMLInputElement>(null);
  useEffect(() => { if (focus) { el.current?.focus(); history.replaceState(null, '', location.pathname); } }, []);
  return (
    <div class="wb-ui wb-title">
      <button type="button" class="wb-title-ic" aria-label="Change icon" title="Change icon" onClick={(e) => pickIcon(s, n, e.currentTarget)}><PageIcon n={n} size={18} /></button>
      <input ref={el} value={n.title} placeholder="Untitled whiteboard" aria-label="Title" size={Math.max(8, Math.min(40, (n.title || 'Untitled whiteboard').length))}
        onInput={(e) => setNote(s.treeDoc, n.id, { title: e.currentTarget.value, updated: Date.now() })}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); }} />
    </div>
  );
}

const TOOLS: Array<{ tool: Tool; label: string; key: string; icon: () => JSX.Element } | null> = [
  { tool: 'select', label: 'Select', key: 'V', icon: () => <G><path d="M4 2.5l8.5 5-3.6 1.1L7 12.5z" /></G> },
  { tool: 'hand', label: 'Hand: drag to move around', key: 'H', icon: () => <G><path d="M5.5 8.5V4a1 1 0 0 1 2 0v3.5M7.5 7V3a1 1 0 0 1 2 0v4M9.5 7V4a1 1 0 0 1 2 0v5c0 2.8-1.8 4.5-4 4.5S4.4 12.4 3.6 11L2.6 9a1 1 0 0 1 1.7-1l1.2 1.5" /></G> },
  null,
  { tool: 'sticky', label: 'Sticky', key: 'S', icon: () => <G><path d="M3 2.5h10v7l-3.5 4H3z" /><path d="M9.5 13.5v-4H13" /></G> },
  { tool: 'shape', label: 'Shape', key: 'R', icon: () => <G><rect x="2" y="3" width="7.5" height="6.5" rx="1.4" /><circle cx="10.5" cy="10.5" r="3.5" /></G> },
  { tool: 'line', label: 'Connector', key: 'C', icon: () => <G><circle cx="3.5" cy="12.5" r="1.5" /><path d="M5 11.5c4-1 3-7 8-8M10.5 2.5l2.5 1-1 2.5" /></G> },
  { tool: 'text', label: 'Text', key: 'T', icon: () => <G><path d="M3.5 4.5v-2h9v2M8 2.5v11M6 13.5h4" /></G> },
  null,
  { tool: 'page', label: 'Page', key: 'P', icon: () => <Page size={18} /> },
  { tool: 'database', label: 'Database', key: 'D', icon: () => <Table size={18} /> },
];
const G = ({ children }: { children: JSX.Element | JSX.Element[] }) => (
  <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{children}</svg>
);

function Toolbar({ tool, setTool, addExisting }: { tool: Tool; setTool: (t: Tool) => void; addExisting: () => void }) {
  return (
    <div class="wb-ui wb-tools" role="toolbar" aria-label="Tools">
      {TOOLS.map((t) => t ? (
        <button type="button" class={`wb-tool${tool === t.tool ? ' on' : ''}`} aria-pressed={tool === t.tool} aria-label={t.label} title={`${t.label} (${t.key})`} onClick={() => setTool(t.tool)}>
          <t.icon /><small>{t.key}</small>
        </button>
      ) : <span class="wb-sep" />)}
      <button type="button" class="wb-tool" aria-label="Add a page that's somewhere else" title="Add a page that's somewhere else" onClick={addExisting}><Plus size={16} /></button>
    </div>
  );
}

/** Where everything on the board is, and the part shown; a click there goes to it. */
function MiniMap({ items, view, area, go }: { items: Item[]; view: View; area: { w: number; h: number }; go: (p: Pt) => void }) {
  const W = 168, H = 104;
  const seen: Box = { x: -view.x / view.z, y: -view.y / view.z, w: area.w / view.z, h: area.h / view.z };
  const all = bounds(items);
  const x0 = Math.min(all.x, seen.x), y0 = Math.min(all.y, seen.y);
  const x1 = Math.max(all.x + all.w, seen.x + seen.w), y1 = Math.max(all.y + all.h, seen.y + seen.h);
  const k = Math.min(W / Math.max(1, x1 - x0), H / Math.max(1, y1 - y0));
  const ox = (W - (x1 - x0) * k) / 2, oy = (H - (y1 - y0) * k) / 2;
  const at = (e: PointerEvent) => {
    const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
    go({ x: (e.clientX - b.left - ox) / k + x0, y: (e.clientY - b.top - oy) / k + y0 });
  };
  return (
    <div class="wb-ui wb-mini" aria-hidden="true"
      onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); at(e); }}
      onPointerMove={(e) => { if (e.buttons) at(e); }}>
      {items.filter((it) => it.type !== 'line').map((it) => (
        <i style={{ left: `${ox + (it.x - x0) * k}px`, top: `${oy + (it.y - y0) * k}px`, width: `${Math.max(2, it.w * k)}px`, height: `${Math.max(2, it.h * k)}px`,
          background: it.type === 'card' ? 'var(--line-2)' : it.type === 'text' ? 'var(--fg-3)' : `var(--wb-${it.colour}-bg)`, borderRadius: it.type === 'shape' && it.shape === 'ellipse' ? '50%' : '1px' }} />
      ))}
      <span class="wb-mini-view" style={{ left: `${ox + (seen.x - x0) * k}px`, top: `${oy + (seen.y - y0) * k}px`, width: `${seen.w * k}px`, height: `${seen.h * k}px` }} />
    </div>
  );
}

/** Picks a page to show on the board (one that's somewhere else: it isn't moved). */
function PagePicker({ s, board, close, pick }: { s: Session; board: string; close: () => void; pick: (id: string) => void }) {
  const [q, setQ] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!coarse()) input.current?.focus(); }, []);
  const t = s.read;
  const needle = q.trim().toLowerCase();
  const list = [...t.notes.values()]
    .filter((p) => p.id !== board && !p.template && !inTrash(t, p.id) && (!needle || title(p).toLowerCase().includes(needle)))
    .sort((a, b) => b.updated - a.updated).slice(0, 40);
  return (
    <div class="move">
      <h2 class="modal-title">Add a page to the board</h2>
      <input ref={input} class="field" placeholder="Find a page…" value={q} onInput={(e) => setQ(e.currentTarget.value)} aria-label="Find a page"
        onKeyDown={(e) => { if (e.key === 'Enter' && list[0]) pick(list[0].id); }} />
      <div class="move-list" role="listbox">
        {list.map((p) => (
          <button type="button" class="move-it" onClick={() => pick(p.id)}>
            {p.kind === WHITEBOARD ? <WhiteboardIcon size={15} /> : <PageIcon n={p} size={15} />}<span class="ell">{title(p)}</span>
          </button>
        ))}
        {!list.length && <p class="menu-empty">No page called that.</p>}
      </div>
      <div class="modal-foot"><button type="button" class="btn" onClick={close}>Cancel</button></div>
    </div>
  );
}
