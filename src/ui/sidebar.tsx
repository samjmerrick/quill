// The page tree beside the pages on a wide screen, in the style of Obsidian's Minimal theme: plain text rows with
// faint indentation guides. A note with pages inside it opens and closes (remembered per device). Drag a note onto
// another to put it inside (onto a database, to make it a row), above or below one to put it there (the order is kept,
// lib/order.ts), or onto "Notes" to bring it to the top level. Its right edge drags to make it wider or narrower
// (remembered per device). On a phone it slides in over the page. Above the tree are the favourites and the pages opened
// last; each of the three closes from its heading, and they scroll together.
//
// A page opened to see what's inside closes again when you go to a page that isn't it or inside it. A database opens to
// list its views; picking one opens the database with that view.
import { useEffect, useState } from 'preact/hooks';
import { pb } from '../lib/pb';
import { ancestors, children, title, type Note } from '../lib/notes';
import { placeBeside, sideChildren } from '../lib/order';
import { navigate, notePath, type Route } from '../lib/router';
import { useSession, type Session } from '../lib/session';
import { canMove, DRAG, dragProps, dropProps, moveTo, newWhiteboard, noteItems } from './actions';
import { Favourites } from './favourites';
import { Recents } from './recents';
import { SectionHead, useShut } from './side-section';
import { newNoteHere, newPage } from './page-actions';
import { newNotesParent } from '../lib/pages';
import { SideIcon } from './page-icon';
import { Star } from './page-glyphs';
import { Board as BoardIcon, Calendar as CalendarIcon, Gallery as GalleryIcon, List as ListIcon, Table as TableIcon } from './icons';
import { Chev, Plus, Search, Trash, Whiteboard as WhiteboardIcon } from './icons';
import { openMenu, toast } from './overlay';
import { SyncBadge } from './sync-badge';
import { Invitations, Switcher } from './workspaces';
import { viewIn, viewsOf, type Layout, type View } from '../lib/views';
import { onOpenView, rememberedView, rememberView } from './view-bar';

const OPEN_KEY = 'quill.open';
const WIDTH_KEY = 'quill.side-width';
const WIDTH = 260;
const clampWidth = (w: number) => Math.round(Math.max(200, Math.min(520, w)));
const loadWidth = () => { const w = Number(localStorage.getItem(WIDTH_KEY)); return w ? clampWidth(w) : WIDTH; };
const saveWidth = (w: number) => { try { if (w === WIDTH) localStorage.removeItem(WIDTH_KEY); else localStorage.setItem(WIDTH_KEY, String(w)); } catch { /* private mode */ } };
const loadOpen = () => { try { return new Set<string>(JSON.parse(localStorage.getItem(OPEN_KEY) ?? '[]')); } catch { return new Set<string>(); } };

export function Sidebar({ route, drawer }: { route: Route; drawer?: boolean }) {
  const s = useSession();
  const t = s.read;
  const [open, setOpen] = useState(loadOpen);
  const [overTop, setOverTop] = useState(false);
  const [shut, toggleShut] = useShut('Notes');
  const [width, setWidth] = useState(loadWidth);
  const resize = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const grip = e.currentTarget as HTMLElement;
    const x0 = e.clientX, w0 = width;
    let w = w0;
    grip.setPointerCapture(e.pointerId);
    document.body.classList.add('resizing');
    const move = (ev: PointerEvent) => { w = clampWidth(w0 + ev.clientX - x0); setWidth(w); };
    const up = () => {
      grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
      document.body.classList.remove('resizing');
      saveWidth(w);
    };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
  };
  const current = route.name === 'note' ? route.id : '';
  // The pages around the open note are open.
  const shown = new Set(open);
  for (const a of ancestors(t, current)) shown.add(a.id);
  const keep = (next: Set<string>) => {
    setOpen(next);
    try { localStorage.setItem(OPEN_KEY, JSON.stringify([...next])); } catch { /* private mode */ }
  };
  const toggle = (id: string) => {
    const next = new Set(open);
    if (shown.has(id)) next.delete(id); else next.add(id);
    keep(next);
  };
  // Going somewhere else closes what was opened to look inside, unless the page now open is in it.
  useEffect(() => {
    if (route.name !== 'note') return;
    const around = new Set([current, ...ancestors(t, current).map((a) => a.id)]);
    const next = new Set([...open].filter((id) => around.has(id)));
    if (next.size !== open.size) keep(next);
  }, [current]);

  return (
    <aside class={`side${drawer ? ' drawer' : ''}`} style={drawer ? undefined : { width: `${width}px` }}>
      {!drawer && <div class="side-grip" role="separator" aria-orientation="vertical" aria-label="Sidebar width" title="Drag to resize, double-click to reset"
        onPointerDown={resize} onDblClick={() => { setWidth(WIDTH); saveWidth(WIDTH); }} />}
      <div class="side-head">
        <Switcher />
        <SyncBadge s={s} text />
      </div>
      {pb.authStore.record?.label && <div class="side-label">{pb.authStore.record.label}</div>}
      <Invitations />
      <button type="button" class={`side-it${route.name === 'search' ? ' on' : ''}`} onClick={() => navigate('/search')}>
        <Search size={14} /><span>Search</span><kbd>S</kbd>
      </button>
      <button type="button" class="side-it" onClick={() => newNoteHere(s)} title={newNotesParent(s.read) ? `New notes go in ${title(s.read.notes.get(newNotesParent(s.read)))}` : undefined}>
        <Plus size={14} /><span>New note</span><kbd>N</kbd>
      </button>
      <button type="button" class="side-it" onClick={() => newWhiteboard(s, '')}>
        <WhiteboardIcon size={14} /><span>New whiteboard</span>
      </button>
      <div class="side-scroll">
        <Favourites s={s} current={current} />
        <Recents s={s} current={current} />
        <SectionHead name="Notes" shut={shut} toggle={toggleShut} over={overTop} drop={dropProps(s, '', setOverTop)} />
        {!shut && (
          <nav class="tree" aria-label="Notes">
            <Level s={s} parent="" shown={shown} toggle={toggle} current={current} />
          </nav>
        )}
      </div>
      <a href="/trash" class={`side-it faint${route.name === 'trash' ? ' on' : ''}`} onClick={(e) => { e.preventDefault(); navigate('/trash'); }}>
        <Trash size={14} /><span>Trash</span>
      </a>
    </aside>
  );
}

function Level({ s, parent, shown, toggle, current }: { s: Session; parent: string; shown: Set<string>; toggle: (id: string) => void; current: string }) {
  const list = sideChildren(s.read, parent); // the Templates page first, then as they've been dragged, then by title
  return (
    <>
      {list.map((n) => {
        const db = n.kind === 'database';
        const has = db || children(s.read, n.id).length > 0; // a database lists its views, not its rows
        const isOpen = has && shown.has(n.id);
        return (
          <div key={n.id}>
            <Line s={s} n={n} has={has} open={isOpen} toggle={toggle} on={current === n.id} />
            {isOpen && <div class="tree-in">{db ? <Views s={s} db={n.id} current={current} /> : <Level s={s} parent={n.id} shown={shown} toggle={toggle} current={current} />}</div>}
          </div>
        );
      })}
    </>
  );
}

const VIEW_ICON: Record<Layout, typeof TableIcon> = { table: TableIcon, board: BoardIcon, gallery: GalleryIcon, calendar: CalendarIcon, list: ListIcon };

/** A database's views, under it in the sidebar. The one open is marked while the database is. */
function Views({ s, db, current }: { s: Session; db: string; current: string }) {
  const saved = viewsOf(s.treeDoc, db);
  const views: View[] = saved.length ? saved : [viewIn(saved, '')]; // before any is saved, the plain table
  const [, redraw] = useState(0);
  useEffect(() => onOpenView(db, () => redraw((n) => n + 1)), [db]);
  const cur = viewIn(saved, rememberedView(db)).id;
  return (
    <>
      {views.map((v) => {
        const Icon = VIEW_ICON[v.kind];
        return (
          <a key={v.id} href={notePath(db)} class={`side-it note side-view${current === db && cur === v.id ? ' on' : ''}`}
            onClick={(e) => { e.preventDefault(); rememberView(db, v.id); navigate(notePath(db)); }}>
            <span class="twisty" /><span class="side-ic"><Icon size={14} /></span><span class="ell">{v.name || 'Untitled view'}</span>
          </a>
        );
      })}
    </>
  );
}

type Zone = '' | 'before' | 'in' | 'after';

/** Dropping a note on a line: in its top quarter above it, in its bottom quarter below it, else inside it. */
function lineDrop(s: Session, n: Note, setOver: (z: Zone) => void) {
  const zone = (e: DragEvent): Zone => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    return y < 0.28 ? 'before' : y > 0.72 ? 'after' : 'in';
  };
  return {
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes(DRAG)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
      setOver(zone(e));
    },
    onDragLeave: () => setOver(''),
    onDrop: (e: DragEvent) => {
      setOver('');
      const id = e.dataTransfer?.getData(DRAG);
      if (!id) return;
      e.preventDefault();
      e.stopPropagation();
      const moving = s.read.notes.get(id);
      if (!moving || id === n.id) return;
      const z = zone(e);
      if (z === 'in') {
        if (moveTo(s, moving, n.id)) toast(`Moved “${title(moving)}” to ${title(n)}${n.kind === 'database' ? ' as a row' : ''}`);
        else if (!canMove(s.read, moving, n.id)) toast(n.kind === 'database' ? 'Only pages can go in a database.' : 'A page can’t go inside itself.');
        return;
      }
      if (moving.parent !== n.parent && !moveTo(s, moving, n.parent)) { toast('A page can’t go inside itself.'); return; }
      placeBeside(s.treeDoc, id, n.id, z === 'after');
    },
  };
}

function Line({ s, n, has, open, toggle, on }: { s: Session; n: Note; has: boolean; open: boolean; toggle: (id: string) => void; on: boolean }) {
  const [over, setOver] = useState<Zone>('');
  return (
    <div class={`side-it note${on ? ' on' : ''}${over === 'in' ? ' drop' : over ? ` drop-${over}` : ''}`} {...dragProps(n.id)} {...lineDrop(s, n, setOver)}
      onContextMenu={(e) => { e.preventDefault(); openMenu(noteItems(s, n), { x: e.clientX + 220, y: e.clientY }); }}>
      {has
        ? <button type="button" class={`twisty${open ? ' open' : ''}`} aria-label={n.kind === 'database' ? (open ? 'Hide views' : 'Show views') : open ? 'Hide pages inside' : 'Show pages inside'} aria-expanded={open} onClick={() => toggle(n.id)}><Chev size={10} /></button>
        : <span class="twisty" />}
      <SideIcon s={s} n={n} />
      <a href={notePath(n.id)} class="side-link" draggable={false} onClick={(e) => { e.preventDefault(); navigate(notePath(n.id)); }}>
        <span class="ell">{title(n)}</span>
        {n.fav !== undefined && <span class="side-fav" aria-label="Favourite"><Star size={11} filled /></span>}
      </a>
      <button type="button" class="icon-btn side-add" aria-label={`Add ${n.kind === 'database' ? 'a row to' : 'a page inside'} ${title(n)}`} title={n.kind === 'database' ? 'Add a row' : 'Add a page inside'} onClick={() => newPage(s, n.id)}><Plus size={12} /></button>
    </div>
  );
}
