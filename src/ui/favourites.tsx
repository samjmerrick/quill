// Favourites: pages kept above the tree in the sidebar, in the order they're dragged to (a press and hold on a
// phone). Added and removed from a note's ⋯ menu or the star in its top bar; a page dragged from the tree onto them
// is added there. The list is the page tree's `fav` keys (lib/pages.ts), so it's the same on every device.
import { useEffect, useRef, useState } from 'preact/hooks';
import { title, type Note } from '../lib/notes';
import { addFavourite, favourites, moveFavourite, removeFavourite } from '../lib/pages';
import { navigate, notePath } from '../lib/router';
import type { Session } from '../lib/session';
import { DRAG, noteItems } from './actions';
import { openMenu } from './overlay';
import { SideIcon } from './page-icon';
import { SectionHead, useShut } from './side-section';
import { Star } from './page-glyphs';

export const toggleFavourite = (s: Session, n: Note) => (n.fav !== undefined ? removeFavourite(s.treeDoc, n.id) : addFavourite(s.treeDoc, n.id));

/** The star in a note's top bar. */
export function FavStar({ s, n }: { s: Session; n: Note }) {
  const on = n.fav !== undefined;
  const label = on ? 'Remove from favourites' : 'Add to favourites';
  return (
    <button type="button" class={`icon-btn fav-star${on ? ' on' : ''}`} aria-label={label} title={label} aria-pressed={on} onClick={() => toggleFavourite(s, n)}>
      <Star filled={on} />
    </button>
  );
}

/** The favourites, above the tree. Not shown while there are none. */
export function Favourites({ s, current }: { s: Session; current: string }) {
  const list = favourites(s.read);
  const [drag, setDrag] = useState<{ id: string; before: string } | null>(null);
  const [overAdd, setOverAdd] = useState(false);
  const [shut, toggle] = useShut('Favourites');
  const live = useRef<(() => void) | null>(null);
  useEffect(() => () => live.current?.(), []);
  if (!list.length) return null;

  /** Where a row dropped at `y` goes: before the row under it (or the next one, past its middle), else at the end. */
  const beforeAt = (box: HTMLElement, y: number, self: string) => {
    const rows = [...box.querySelectorAll<HTMLElement>('[data-fav]')].filter((r) => r.dataset.fav !== self);
    const next = rows.find((r) => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; });
    return next?.dataset.fav ?? '';
  };

  const grab = (e: PointerEvent, id: string, row: HTMLElement) => {
    if (e.button !== 0 || (e.target as Element).closest('button')) return;
    live.current?.();
    const touch = e.pointerType !== 'mouse';
    if (!touch) e.preventDefault(); // no text selection while dragging
    const box = row.parentElement as HTMLElement;
    const x0 = e.clientX, y0 = e.clientY;
    let started = false, before = '', timer = 0;
    const begin = () => { started = true; before = beforeAt(box, y0, id); setDrag({ id, before }); navigator.vibrate?.(8); };
    const move = (ev: PointerEvent) => {
      if (!started) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) <= (touch ? 8 : 5)) return;
        if (touch) return stop(); // moved before it was held: a scroll
        begin();
      }
      const b = beforeAt(box, ev.clientY, id);
      if (b !== before) { before = b; setDrag({ id, before }); }
    };
    const block = (ev: TouchEvent) => { if (started && ev.cancelable) ev.preventDefault(); };
    const up = () => {
      const was = started;
      stop();
      if (!was) return;
      row.dataset.moved = '1'; // the click that follows the drop doesn't open the page
      setTimeout(() => delete row.dataset.moved, 0);
      moveFavourite(s.treeDoc, id, before);
    };
    function stop() {
      clearTimeout(timer);
      setDrag(null);
      live.current = null;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', stop);
      removeEventListener('touchmove', block);
    }
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', stop);
    addEventListener('touchmove', block, { passive: false });
    if (touch) timer = window.setTimeout(begin, 280);
    live.current = stop;
  };

  // A page dragged from the tree is added where it's dropped.
  const dropIn = {
    onDragOver: (e: DragEvent) => { if (e.dataTransfer?.types.includes(DRAG)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOverAdd(true); } },
    onDragLeave: (e: DragEvent) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setOverAdd(false); },
    onDrop: (e: DragEvent) => {
      setOverAdd(false);
      const id = e.dataTransfer?.getData(DRAG);
      if (!id || !s.read.notes.has(id)) return;
      e.preventDefault();
      e.stopPropagation();
      const before = beforeAt(e.currentTarget as HTMLElement, e.clientY, id);
      addFavourite(s.treeDoc, id);
      moveFavourite(s.treeDoc, id, before);
    },
  };

  return (
    <div class={`favs${overAdd ? ' drop' : ''}`} {...dropIn}>
      <SectionHead name="Favourites" shut={shut} toggle={toggle} />
      {!shut && <div class="fav-list" role="list" aria-label="Favourites">
        {list.map((n) => (
          <div key={n.id} role="listitem" data-fav={n.id}
            class={`side-it note fav${current === n.id ? ' on' : ''}${drag?.id === n.id ? ' dragging' : ''}${drag && drag.id !== n.id && drag.before === n.id ? ' fav-before' : ''}`}
            onPointerDown={(e) => grab(e, n.id, e.currentTarget as HTMLElement)}
            onContextMenu={(e) => { e.preventDefault(); openMenu(noteItems(s, n), { x: e.clientX + 220, y: e.clientY }); }}>
            <SideIcon s={s} n={n} />
            <a href={notePath(n.id)} class="fav-link" draggable={false}
              onClick={(e) => { e.preventDefault(); if (!(e.currentTarget.parentElement as HTMLElement).dataset.moved) navigate(notePath(n.id)); }}>
              <span class="ell">{title(n)}</span>
            </a>
          </div>
        ))}
        {drag && drag.before === '' && <div class="fav-end" />}
      </div>}
    </div>
  );
}
