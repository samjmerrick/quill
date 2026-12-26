// Dragging things in a row, or a column, into another order: a table's columns, a board's columns, a page's properties. Pointer events rather than the
// browser's drag and drop, so it works the same with a mouse, a pen or a finger (Safari on a phone has no drag and drop
// for these). A mouse starts after a few pixels, so a click still clicks and a click in a name still edits it; a finger
// after resting a moment (moving first is scrolling). Items are marked `data-slot="<id>"` side by side in one
// element (or anywhere in one marked `data-slots`), and named by `data-name` if not by their text. `scroller` scrolls near
// its edges while dragging. Only how far along the pointer is decides where one lands, so letting go beside the row, or
// past its ends, still drops it at the nearest place; Escape leaves the order as it was.
import { useEffect, useRef, useState } from 'preact/hooks';

export interface Over { id: string; after: boolean }

/** Where a pointer at `x` would put something among `slots` (in their order across, or down with their tops as `left`): beside the one it's over, else the
 *  nearest. */
export function slotAt(slots: Array<{ id: string; left: number; right: number }>, x: number): Over | null {
  let best: Over | null = null;
  let far = Infinity;
  for (const s of slots) {
    const d = x < s.left ? s.left - x : x > s.right ? x - s.right : 0;
    if (d < far) { far = d; best = { id: s.id, after: x > (s.left + s.right) / 2 }; }
  }
  return best;
}

export function useReorder(drop: (id: string, target: string, after: boolean) => void, down = false) {
  const [over, setOver] = useState<Over | null>(null);
  const [moving, setMoving] = useState('');
  const live = useRef<(() => void) | null>(null);
  useEffect(() => () => live.current?.(), []);
  const grab = (e: PointerEvent, id: string, item: HTMLElement, scroller: HTMLElement | null) => {
    if (e.button !== 0 || (e.target as Element).closest('.resizer, .col-more, .lane-more, .lane-new')) return;
    live.current?.();
    const touch = e.pointerType !== 'mouse';
    // A database in a note's text is inside the editor, which would start dragging the whole database on a mouse
    // press; and a press in a column's name would start selecting text. A click in a name still edits it (see up).
    const field = (e.target as Element).closest('input') as HTMLInputElement | null;
    if (!touch) e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY;
    let x = x0, y = y0, started = false, cur: Over | null = null, ghost: HTMLElement | null = null, timer = 0, scroll = 0;
    const box = item.closest('[data-slots]');
    const at = () => slotAt([...(box ? box.querySelectorAll('[data-slot]') : item.parentElement?.children ?? [])].flatMap((el) => {
      const slot = (el as HTMLElement).dataset.slot;
      const r = el.getBoundingClientRect();
      return slot ? [{ id: slot, left: down ? r.top : r.left, right: down ? r.bottom : r.right }] : [];
    }), down ? y : x);
    const place = () => { if (ghost) ghost.style.transform = `translate(${x - ghost.offsetWidth / 2}px, ${y - 14}px)`; };
    const begin = () => {
      started = true;
      (document.activeElement as HTMLElement | null)?.blur?.();
      getSelection()?.removeAllRanges();
      const r = item.getBoundingClientRect();
      ghost = document.createElement('div');
      ghost.className = 'ghost reorder-ghost';
      if (!down) ghost.style.width = `${Math.min(r.width, 260)}px`;
      ghost.textContent = item.dataset.name || (item.querySelector('input') as HTMLInputElement | null)?.value || item.innerText.split('\n')[0] || '';
      document.body.appendChild(ghost);
      document.body.classList.add('reordering');
      place();
      setMoving(id);
      navigator.vibrate?.(8);
      scroll = window.setInterval(() => {
        if (!scroller) return;
        const b = scroller.getBoundingClientRect();
        if (down) {
          const edge = Math.min(60, b.height / 5);
          scroller.scrollTop += y < b.top + edge ? -12 : y > b.bottom - edge ? 12 : 0;
          return;
        }
        const edge = Math.min(60, b.width / 5);
        scroller.scrollLeft += x < b.left + edge ? -12 : x > b.right - edge ? 12 : 0;
      }, 16);
    };
    const move = (ev: PointerEvent) => {
      x = ev.clientX; y = ev.clientY;
      if (!started) {
        if (Math.hypot(x - x0, y - y0) <= (touch ? 8 : 5)) return;
        if (touch) return stop(); // moved before it was held: a scroll
        begin();
      }
      ev.preventDefault();
      place();
      const o = at();
      if (o?.id !== cur?.id || o?.after !== cur?.after) { cur = o; setOver(o); }
    };
    const block = (ev: TouchEvent) => { if (started && ev.cancelable) ev.preventDefault(); };
    const key = (ev: KeyboardEvent) => { if (started && ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); stop(); } };
    const swallow = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
    function stop() {
      clearTimeout(timer); clearInterval(scroll); ghost?.remove(); document.body.classList.remove('reordering');
      setOver(null); setMoving(''); live.current = null;
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', stop);
      window.removeEventListener('touchmove', block); window.removeEventListener('keydown', key, true);
    }
    function up() {
      const was = started, o = at();
      stop();
      if (!was) { if (field && !touch) field.focus(); return; }
      // The click that follows letting go isn't a click on what's under it.
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
      if (o && o.id !== id) drop(id, o.id, o.after);
    }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('touchmove', block, { passive: false });
    window.addEventListener('keydown', key, true);
    if (touch) timer = window.setTimeout(begin, 280);
    live.current = stop;
  };
  return { over, moving, grab };
}

/** Where a drop lands, as `before` for a move: the item dropped on, or the one after it ('' for the end). */
export const beforeOf = (ids: string[], target: string, after: boolean) => (after ? ids[ids.indexOf(target) + 1] ?? '' : target);
