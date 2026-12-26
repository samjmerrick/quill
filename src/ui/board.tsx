// A database as a board or a gallery. A board has a column for each option of a choice field; dragging a card
// to another column (a press and hold on a phone) changes that value, and the same is in the card's menu for a screen
// reader or when dragging doesn't suit. A gallery is the same cards in a grid, under a heading for each group when it's grouped. Cards show the view's chosen fields and
// open the row as a page. Everything shown comes from the rows, so another device's changes appear as they arrive.
import { OptChip, OptChips } from './option-chip';
import { useEffect, useRef, useState } from 'preact/hooks';
import { moveOption, setValue, show, TYPE_LABEL, type Column, type Row } from '../lib/databases';
import { beforeOf, useReorder } from './reorder';
import { cardFields, boardColumn, hideGroups, isOff, lanes, moveCard, shownGroups, viewIn, viewsOf, type Group, type View } from '../lib/views';
import { navigate, notePath } from '../lib/router';
import { title, type Note } from '../lib/notes';
import { newRow } from './actions';
import type { Session } from '../lib/session';
import { trashNote } from './actions';
import { Dots, Plus, Trash } from './icons';
import { HBar } from './hbar';
import { EyeOff } from './page-glyphs';
import { openMenu, toast } from './overlay';
import { PageIcon } from './page-icon';

const colName = (c: Column) => c.name || TYPE_LABEL[c.type];

/** A card's chosen fields; what a row has no value for is left out. */
function Fields({ fields, row }: { fields: Column[]; row: Row }) {
  return (
    <>
      {fields.map((c) => {
        const v = row.values.get(c.id);
        if (v === undefined) return null;
        const text = show(c, v);
        return (
          <div class="card-f" key={c.id}>
            <span class="card-k">{colName(c)}</span>
            {c.type === 'choice' || c.type === 'multi'
              ? <span class="card-v"><OptChips col={c} v={v} /></span>
              : <span class="card-v">{c.type === 'checkbox' ? '✓ Yes' : text}</span>}
          </div>
        );
      })}
    </>
  );
}

function Card({ row, fields, menu, grab, dragging }: {
  row: Row; fields: Column[]; menu: (at: Element) => void; grab?: (e: PointerEvent, row: Row, card: HTMLElement) => void; dragging?: boolean;
}) {
  const go = () => navigate(notePath(row.note.id));
  return (
    <div class={`card${dragging ? ' dragging' : ''}`} data-card={row.note.id} tabIndex={0} role="link" aria-label={title(row.note)} onContextMenu={(e) => e.preventDefault()}
      onPointerDown={grab ? (e) => grab(e, row, e.currentTarget as HTMLElement) : undefined}
      onClick={(e) => { if (!(e.target as Element).closest('button') && !(e.currentTarget as HTMLElement).dataset.moved) go(); }}
      onKeyDown={(e) => { if (e.target === e.currentTarget && e.key === 'Enter') go(); }}>
      <div class="card-top">
        <a class="card-title" href={notePath(row.note.id)} onClick={(e) => e.preventDefault()}>{row.note.icon && <PageIcon n={row.note} size={13} />}{row.note.title.trim() || 'Untitled'}</a>
        <button type="button" class="icon-btn card-more" aria-label={`More for ${title(row.note)}`} onClick={(e) => menu(e.currentTarget)}><Dots size={14} /></button>
      </div>
      <Fields fields={fields} row={row} />
    </div>
  );
}

export const rowMenu = (s: Session, note: Note, extra: Array<{ label: string; run: () => void }>, at: Element) => openMenu([
  { label: 'Open as a page', run: () => navigate(notePath(note.id)) },
  ...extra,
  { label: 'Move to trash', icon: <Trash />, danger: true, run: () => trashNote(s, note) },
], at);

/** Tells the board (or the calendar) that a press may become a drag, and moves what's dragged. A mouse starts after a few
 *  pixels; a finger after resting a moment (moving first means it's scrolling). While dragging the page doesn't scroll.
 *  Where it can be dropped is marked `data-lane` inside the board's `.board` or `.cal`. */
export function useDrag(onDrop: (row: Row, lane: string) => void) {
  const [drag, setDrag] = useState<{ row: string; over: string } | null>(null);
  const live = useRef<{ stop: () => void } | null>(null);
  useEffect(() => () => live.current?.stop(), []);
  const grab = (e: PointerEvent, row: Row, card: HTMLElement) => {
    if (e.button !== 0 || (e.target as Element).closest('button, input, a[href]:not(.card-title)')) return;
    live.current?.stop();
    const touch = e.pointerType !== 'mouse';
    // A database in a note's text is inside the editor, which would start dragging the whole database on a mouse press.
    if (!touch) e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY;
    let x = x0, y = y0, started = false, over = '', ghost: HTMLElement | null = null, timer = 0, scroller = 0;
    const board = card.closest('.board, .cal') as HTMLElement | null;
    const laneAt = () => {
      const el = document.elementFromPoint(x, y)?.closest('[data-lane]') as HTMLElement | null;
      return el && board?.contains(el) ? el.dataset.lane! : null;
    };
    const place = () => { if (ghost) ghost.style.transform = `translate(${x - ghost.offsetWidth / 2}px, ${y - 18}px) rotate(2deg)`; };
    const begin = () => {
      started = true;
      const r = card.getBoundingClientRect();
      ghost = card.cloneNode(true) as HTMLElement;
      ghost.classList.add('ghost');
      ghost.style.width = `${r.width}px`;
      document.body.appendChild(ghost);
      place();
      over = laneAt() ?? '';
      setDrag({ row: row.note.id, over });
      navigator.vibrate?.(8);
      // Near the board's edges it scrolls sideways, so a card can reach columns that are off the screen (once it has moved: a card picked up at an edge stays put).
      const bx = x;
      scroller = window.setInterval(() => {
        if (!board || Math.abs(x - bx) < 12) return;
        const b = board.getBoundingClientRect();
        const edge = Math.min(60, b.width / 5);
        board.scrollLeft += x < b.left + edge ? -14 : x > b.right - edge ? 14 : 0;
      }, 16);
    };
    const move = (ev: PointerEvent) => {
      x = ev.clientX; y = ev.clientY;
      if (!started) {
        const far = Math.hypot(x - x0, y - y0) > (touch ? 8 : 5);
        if (!far) return;
        if (touch) return stop(); // the finger moved before it was held: that's a scroll
        begin();
      }
      place();
      const o = laneAt() ?? '';
      if (o !== over) { over = o; setDrag({ row: row.note.id, over }); }
    };
    const block = (ev: TouchEvent) => { if (started && ev.cancelable) ev.preventDefault(); };
    function stop() {
      clearTimeout(timer); clearInterval(scroller); ghost?.remove(); setDrag(null); live.current = null;
      for (const [t, f] of [['pointermove', move], ['pointerup', up], ['pointercancel', cancel]] as const) window.removeEventListener(t, f as EventListener);
      window.removeEventListener('touchmove', block);
    }
    function up() {
      const was = started, lane = laneAt();
      stop();
      if (was) {
        card.dataset.moved = '1'; // the click that follows the drop isn't a tap
        setTimeout(() => delete card.dataset.moved, 0);
        if (lane !== null) onDrop(row, lane);
      }
    }
    function cancel() { stop(); }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('touchmove', block, { passive: false });
    if (touch) timer = window.setTimeout(begin, 280);
    live.current = { stop };
  };
  return { drag, grab };
}

/** The ⋯ of a board column's or a gallery group's heading. */
function GroupMore({ s, db, view, col, group }: { s: Session; db: string; view: View; col: string; group: Group }) {
  const hide = () => {
    hideGroups(s.treeDoc, db, view, col, [group.key], true);
    toast(`Hid “${group.label}” in this view`, { label: 'Undo', run: () => hideGroups(s.treeDoc, db, viewIn(viewsOf(s.treeDoc, db), view.id), col, [group.key], false) });
  };
  return (
    <button type="button" class="icon-btn lane-more" aria-label={`More for ${group.label}`}
      onClick={(e) => openMenu([{ label: 'Hide in this view', icon: <EyeOff />, run: hide }], e.currentTarget)}><Dots size={14} /></button>
  );
}

export function Board({ s, db, view, cols, rows }: { s: Session; db: Note; view: View; cols: Column[]; rows: Row[] }) {
  const by = boardColumn(cols, view);
  const { drag, grab } = useDrag((row, lane) => { if (by && (row.values.get(by.id) ?? '') !== lane) moveCard(s.treeDoc, row.note.id, by, lane); });
  // A board column is dragged by its header: its option moves among the others.
  const order = useReorder((id, target, after) => { if (by) moveOption(s.treeDoc, db.id, by.id, id, beforeOf(by.options.map((o) => o.id), target, after)); });
  const boardEl = useRef<HTMLDivElement>(null);
  if (!by) return <p class="muted board-none">A board needs a choice column. Add one to the table, then choose it here.</p>;
  const fields = cardFields(cols, view, by.id);
  const cards = shownGroups(lanes(rows, by, view, cols), by.id, view);
  const move = (row: string, to: string, name: string) => {
    moveCard(s.treeDoc, row, by, to);
    if (isOff(view, by.id, to)) toast(`Moved to “${name}”, which is hidden in this view`);
  };
  return (
    <>
    <div class="board" role="group" aria-label={`${title(db)} by ${colName(by)}`} ref={boardEl}>
      {cards.map((l) => (
        <section class={`lane${drag?.over === l.key ? ' over' : ''}${order.over?.id === l.key ? (order.over.after ? ' drop-after' : ' drop-before') : ''}${order.moving === l.key ? ' moving' : ''}`}
          data-lane={l.key} data-slot={l.key || undefined} key={l.key} aria-label={l.label}>
          <h3 class={`lane-h${l.key ? ' grabbable' : ''}`} title={l.key ? 'Drag to move the column' : undefined}
            onPointerDown={(e) => { if (l.key) order.grab(e, l.key, e.currentTarget.parentElement as HTMLElement, boardEl.current); }}>{l.key ? <OptChip col={by} id={l.key} /> : <span class="ell">{l.label}</span>}<span class="muted">{l.rows.length}</span><GroupMore s={s} db={db.id} view={view} col={by.id} group={l} /></h3>
          <div class="lane-cards">
            {l.rows.map((r) => (
              <Card key={r.note.id} row={r} fields={fields} grab={grab} dragging={drag?.row === r.note.id}
                menu={(at) => rowMenu(s, r.note, by.options.map((o) => o.id).concat('').filter((k) => k !== l.key).map((k) => {
                  const name = k ? by.options.find((o) => o.id === k)!.name || 'Untitled' : 'No value';
                  return { label: `Move to ${name}`, run: () => move(r.note.id, k, name) };
                }), at)} />
            ))}
          </div>
          <button type="button" class="db-new lane-new" onClick={() => { const id = newRow(s, db.id); if (l.key) setValue(s.treeDoc, id, by, l.key); navigate(notePath(id)); }}><Plus size={14} /><span>New</span></button>
        </section>
      ))}
    </div>
    {!cards.length && <p class="muted board-none">Every column is hidden in this view.</p>}
    <HBar of={boardEl} />
    </>
  );
}

export function Gallery({ s, db, view, cols, groups: all }: { s: Session; db: Note; view: View; cols: Column[]; groups: Group[] }) {
  const fields = cardFields(cols, view);
  const by = cols.find((c) => c.id === view.group);
  const groups = by ? shownGroups(all, by.id, view) : all;
  return (
    <>
      {groups.map((g) => (
        <section key={g.key} aria-label={g.label || undefined}>
          {g.label && <h3 class="list-grp gallery-grp">{g.key && (by?.type === 'choice' || by?.type === 'multi') ? <OptChip col={by} id={g.key} /> : <span>{g.label}</span>}<span class="muted"> {g.rows.length}</span>{by && <GroupMore s={s} db={db.id} view={view} col={by.id} group={g} />}</h3>}
          <div class="gallery" role="list" aria-label={g.label || title(db)}>
            {g.rows.map((r) => <Card key={r.note.id} row={r} fields={fields} menu={(at) => rowMenu(s, r.note, [], at)} />)}
          </div>
        </section>
      ))}
      {!groups.some((g) => g.rows.length) && <p class="muted board-none">{all.some((g) => g.rows.length) ? 'Every group is hidden in this view.' : 'No rows to show.'}</p>}
    </>
  );
}
