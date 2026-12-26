// A database as a calendar or a list (#9). A calendar places each entry on the day of a date field: a month on a
// computer, a week with the chosen day's entries below it on a phone. Dragging an entry to another day (a press and hold
// on a phone, as on a board) changes its date, and dropping it on “No date” takes the date away. Which month or day is
// shown is this device's choice; the view's settings sync. A list is one line per entry with its chosen fields.
import { OptChips } from './option-chip';
import { useEffect, useState } from 'preact/hooks';
import { setValue, show, TYPE_LABEL, type Column, type Row } from '../lib/databases';
import { addDays, addMonths, calendarColumn, canMoveDate, cardFields, dayOf, inMonth, monthGrid, moveToDay, placeByDay, today, weekOf, type Group, type View } from '../lib/views';
import { navigate, notePath } from '../lib/router';
import { title, type Note } from '../lib/notes';
import { newRow } from './actions';
import type { Session } from '../lib/session';
import { rowMenu, useDrag } from './board';
import { Back, Chev, Dots, Plus } from './icons';
import { PageIcon } from './page-icon';

const colName = (c: Column) => c.name || TYPE_LABEL[c.type];
const name = (r: Row) => r.note.title.trim() || 'Untitled';
const at = (day: string) => new Date(`${day}T12:00:00Z`);
const fmt = (day: string, o: Intl.DateTimeFormatOptions) => at(day).toLocaleDateString(undefined, { ...o, timeZone: 'UTC' });
/** Mon … Sun in the device's language (1 January 2024 was a Monday). */
const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6].map((i) => fmt(`2024-01-0${i + 1}`, { weekday: 'short' }));
const NARROW_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6].map((i) => fmt(`2024-01-0${i + 1}`, { weekday: 'narrow' }));

function useWide() {
  const q = '(min-width: 800px)';
  const [wide, setWide] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

/** The day shown (its month on a computer, its week on a phone), remembered on this device for each view. */
function useShownDay(db: string, view: string): [string, (d: string) => void] {
  const key = `quill:cal:${db}:${view}`;
  const read = () => { try { return dayOf(localStorage.getItem(key) ?? '') ?? today(); } catch { return today(); } };
  const [day, setDay] = useState(read);
  useEffect(() => setDay(read()), [key]);
  return [day, (d) => { setDay(d); try { localStorage.setItem(key, d); } catch { /* not remembered */ } }];
}

/** One entry on a day: its name; click to open it, drag to another day. */
function Entry({ row, grab, dragging }: { row: Row; grab?: (e: PointerEvent, row: Row, el: HTMLElement) => void; dragging: boolean }) {
  const go = () => navigate(notePath(row.note.id));
  return (
    <div class={`cal-ev${dragging ? ' dragging' : ''}`} role="link" tabIndex={0} data-card={row.note.id} title={name(row)}
      onContextMenu={grab ? (e) => e.preventDefault() : undefined}
      onPointerDown={grab ? (e) => grab(e, row, e.currentTarget as HTMLElement) : undefined}
      onClick={(e) => { if (!(e.currentTarget as HTMLElement).dataset.moved) go(); }}
      onKeyDown={(e) => { if (e.key === 'Enter') go(); }}>{name(row)}</div>
  );
}

export function CalendarView({ s, db, view, cols, rows }: { s: Session; db: Note; view: View; cols: Column[]; rows: Row[] }) {
  const wide = useWide();
  const [day, setDay] = useShownDay(db.id, view.id);
  const col = calendarColumn(cols, view, rows);
  const { drag, grab } = useDrag((row, lane) => {
    if (col && (dayOf(row.values.get(col.id)) ?? '') !== lane) moveToDay(s.treeDoc, row, col, lane);
  });
  if (!col) return <p class="muted board-none">A calendar needs a date column. Add one to the table, then choose it under “By”.</p>;
  const movable = canMoveDate(col);
  const { byDay, undated } = placeByDay(rows, col, view, cols);
  const now = today();
  const add = (d: string) => { const id = newRow(s, db.id); setValue(s.treeDoc, id, col, d); navigate(notePath(id)); };
  const entry = (r: Row) => <Entry key={r.note.id} row={r} grab={movable ? grab : undefined} dragging={drag?.row === r.note.id} />;
  const over = (k: string) => (drag?.over === k ? ' over' : '');

  const nav = (step: (d: string, n: number) => string, label: string, unit: string) => (
    <div class="cal-nav">
      <h3 class="cal-title">{label}</h3>
      <button type="button" class="icon-btn" aria-label={`Previous ${unit}`} onClick={() => setDay(step(day, -1))}><Back size={14} /></button>
      <button type="button" class="btn cal-today" onClick={() => setDay(now)}>Today</button>
      <button type="button" class="icon-btn" aria-label={`Next ${unit}`} onClick={() => setDay(step(day, 1))}><Chev size={14} /></button>
    </div>
  );
  const noDate = (undated.length > 0 || (drag && movable)) && (
    <details class={`cal-undated${over('')}`} data-lane="" open={undated.length <= 5}>
      <summary>No date ({undated.length})</summary>
      <div class="cal-list">{undated.map(entry)}</div>
    </details>
  );

  if (!wide) {
    const week = weekOf(day);
    const list = byDay.get(day) ?? [];
    return (
      <div class="cal narrow-cal" role="group" aria-label={`${title(db)} by ${colName(col)}`}>
        {nav((d, n) => addDays(d, 7 * n), fmt(day, { month: 'long', year: 'numeric' }), 'week')}
        <div class="cal-week" role="tablist" aria-label="Week">
          {week.map((d, i) => (
            <button type="button" role="tab" key={d} aria-selected={d === day} data-lane={d}
              class={`cal-wd${d === day ? ' cur' : ''}${d === now ? ' today' : ''}${byDay.has(d) ? ' has' : ''}${over(d)}`}
              aria-label={fmt(d, { weekday: 'long', day: 'numeric', month: 'long' })} onClick={() => setDay(d)}>
              <span>{NARROW_WEEKDAYS[i]}</span><span class="cal-wn">{Number(d.slice(8))}</span>
            </button>
          ))}
        </div>
        <div class={`cal-daylist${over(day)}`} data-lane={day} aria-label={fmt(day, { weekday: 'long', day: 'numeric', month: 'long' })}>
          {list.map(entry)}
          {!list.length && <p class="muted cal-empty">Nothing on {fmt(day, { weekday: 'long', day: 'numeric', month: 'long' })}.</p>}
        </div>
        {movable && <button type="button" class="db-new" onClick={() => add(day)}><Plus size={14} /><span>New</span></button>}
        {noDate}
      </div>
    );
  }

  return (
    <div class="cal" role="group" aria-label={`${title(db)} by ${colName(col)}`}>
      {nav(addMonths, fmt(day, { month: 'long', year: 'numeric' }), 'month')}
      <div class="cal-head" aria-hidden="true">{WEEKDAYS.map((w) => <span key={w}>{w}</span>)}</div>
      <div class="cal-grid">
        {monthGrid(day).flat().map((d) => (
          <div key={d} data-lane={d} class={`cal-day${inMonth(d, day) ? '' : ' out'}${d === now ? ' today' : ''}${over(d)}`}>
            <div class="cal-dh">
              <span class="cal-n" aria-label={fmt(d, { weekday: 'long', day: 'numeric', month: 'long' })}>{Number(d.slice(8))}</span>
              {movable && <button type="button" class="icon-btn cal-add" aria-label={`New on ${fmt(d, { day: 'numeric', month: 'long' })}`} onClick={() => add(d)}><Plus size={12} /></button>}
            </div>
            {(byDay.get(d) ?? []).map(entry)}
          </div>
        ))}
      </div>
      {noDate}
    </div>
  );
}

/** A value as the list shows it, at the end of the line: options as chips, a date as a short day. */
function Field({ c, row }: { c: Column; row: Row }) {
  const v = row.values.get(c.id);
  if (v === undefined) return null;
  if (c.type === 'choice' || c.type === 'multi') return <OptChips col={c} v={v} />;
  if (c.type === 'checkbox') return <span class="lr-v" title={colName(c)}>✓ {colName(c)}</span>;
  const d = c.type === 'date' || typeof v === 'number' ? dayOf(v) : undefined;
  const text = d ? fmt(d, d.slice(0, 4) === today().slice(0, 4) ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' }) : show(c, v);
  return <span class="lr-v" title={`${colName(c)}: ${show(c, v)}`}>{text}</span>;
}

export function List({ s, db, view, cols, groups, add }: { s: Session; db: Note; view: View; cols: Column[]; groups: Group[]; add: () => void }) {
  const fields = cardFields(cols, view);
  const shown = groups.reduce((n, g) => n + g.rows.length, 0);
  return (
    <div class="list" aria-label={title(db)}>
      {groups.map((g) => (
        <div key={g.key} role="list" aria-label={g.label || undefined}>
          {g.label && <h3 class="list-grp"><span>{g.label}</span><span class="muted"> {g.rows.length}</span></h3>}
          {g.rows.map((r) => (
            <div class="lr" role="listitem" key={r.note.id} onClick={(e) => { if (!(e.target as Element).closest('button, a')) navigate(notePath(r.note.id)); }}>
              <span class="lr-ic"><PageIcon n={r.note} size={15} /></span>
              <a class="lr-name" href={notePath(r.note.id)} onClick={(e) => { e.preventDefault(); navigate(notePath(r.note.id)); }}>{name(r)}</a>
              <span class="lr-fs">{fields.map((c) => <Field key={c.id} c={c} row={r} />)}</span>
              <button type="button" class="icon-btn lr-more" aria-label={`More for ${title(r.note)}`} onClick={(e) => rowMenu(s, r.note, [], e.currentTarget)}><Dots size={14} /></button>
            </div>
          ))}
        </div>
      ))}
      {!shown && <p class="muted board-none">No rows to show.</p>}
      <button type="button" class="db-new" onClick={add}><Plus size={14} /><span>New</span></button>
    </div>
  );
}
