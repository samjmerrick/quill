// The bar above a database's table: its saved views as tabs, and the filter, sort and group choices of the
// open view. Each view keeps its own choices; changing them changes only what the table shows. At its end, New adds a
// row, and its ▾ makes one from an entry template, or sets the templates up.
import type * as preact from 'preact';
import { useSession, type Session } from '../lib/session';
import { addTemplate, columnsOf, defaultTemplate, moveOption, rowsOf, setDefaultTemplate, templatesOf, TYPE_LABEL, type Column } from '../lib/databases';
import {
  addView, calendarColumn, filterCount, hideColumn, hideGroups, isDateColumn, isOff, isPlain, kindOf, LAYOUT_LABEL, LAYOUTS, NAME, needsValue, OP_LABEL, opsFor, removeView, saveView, splitOf, viewColumns, viewIn, viewsOf,
  type Filter, type FilterGroup, type Layout, type View,
} from '../lib/views';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Eye, EyeOff } from './page-glyphs';
import { title } from '../lib/notes';
import { navigate, notePath } from '../lib/router';
import { newRow, trashNote } from './actions';
import { ColIcon } from './database';
import { OptChip } from './option-chip';
import { beforeOf, useReorder } from './reorder';
import { Back, Board as BoardIcon, Calendar as CalendarIcon, Caret, Chev, Close, Dots, Filter as FilterIcon, Gallery as GalleryIcon, Grip, Group, Lines, List as ListIcon, Page, Plus, Sort, Table as TableIcon } from './icons';
import { openMenu, openPopover, toast } from './overlay';

const colName = (c: Column) => c.name || TYPE_LABEL[c.type];
/** The columns a filter or sort can use: the row's name, then each column. */
const choices = (cols: Column[]) => [{ id: NAME, name: 'Name' }, ...cols.map((c) => ({ id: c.id, name: colName(c) }))];

/** Which view is open is this device's choice, remembered here; the views themselves sync. */
const KEY = (db: string) => `quill:view:${db}`;
export const rememberedView = (db: string) => { try { return localStorage.getItem(KEY(db)) ?? ''; } catch { return ''; } };
const OPEN_VIEW = 'quill:open-view';
/** Remembers the open view, and tells wherever the database is shown (and the sidebar, which lists its views). */
export function rememberView(db: string, id: string) {
  try { localStorage.setItem(KEY(db), id); } catch { /* not remembered */ }
  window.dispatchEvent(new CustomEvent(OPEN_VIEW, { detail: { db, id } }));
}
/** Calls `to` when a view of `db` (any database, for '') is opened, here or elsewhere. Returns a function that stops listening. */
export function onOpenView(db: string, to: (id: string) => void) {
  const on = (e: Event) => { const d = (e as CustomEvent<{ db: string; id: string }>).detail; if (!db || d.db === db) to(d.id); };
  window.addEventListener(OPEN_VIEW, on);
  return () => window.removeEventListener(OPEN_VIEW, on);
}

export function ViewBar({ s, db, view, setView, onNew }: { s: Session; db: string; view: View; setView: (id: string) => void; onNew: () => void }) {
  const views = viewsOf(s.treeDoc, db);
  const tabs = views.length ? views : [view]; // before anything's saved there's the plain table
  const saved = (v: View) => views.some((x) => x.id === v.id);
  /** What a view's right click (or a click on the open tab) offers. */
  const menu = (v: View, tab: Element, x: number, y: number) => openMenu([
    { label: 'Rename view', run: () => openPopover((close) => <NameForm initial={v.name} ok="Rename" done={(name) => { close(); saveView(s.treeDoc, db, { ...v, name }); }} />, tab) },
    { label: 'Duplicate view', run: () => { if (!saved(v)) saveView(s.treeDoc, db, v); setView(addView(s.treeDoc, db, `${v.name} copy`, v)); } },
    ...(saved(v) ? [{
      label: 'Delete view', danger: true,
      run: () => { removeView(s.treeDoc, db, v.id); if (v.id === view.id) setView(''); toast(`Deleted the view “${v.name}”`, { label: 'Undo', run: () => { saveView(s.treeDoc, db, v); setView(v.id); } }); },
    }] : []),
  ], { x, y });
  /** A new view, at once, with a name to be changed (right click it). */
  const create = () => {
    if (!views.length) saveView(s.treeDoc, db, view); // the plain table stays as the first tab
    setView(addView(s.treeDoc, db, `View ${tabs.length + 1}`));
  };
  const open = (kind: Kind, e: Event) => openPopover((close) => <ViewSettings db={db} viewId={view.id} kind={kind} close={close} />, at(e));
  return (
    <div class="views" role="toolbar" aria-label="Views">
      <div class="view-tabs" role="tablist">
        {tabs.map((v) => (
          <button type="button" role="tab" key={v.id} class={`view-tab${v.id === view.id ? ' cur' : ''}`} aria-selected={v.id === view.id} title="Right click for rename and more"
            onClick={(e) => { if (v.id === view.id) { const r = e.currentTarget.getBoundingClientRect(); menu(v, e.currentTarget, r.right, r.bottom + 4); } else setView(v.id); }}
            onContextMenu={(e) => { e.preventDefault(); setView(v.id); menu(v, e.currentTarget, e.clientX, e.clientY); }}>{v.name || 'Untitled view'}</button>
        ))}
        <button type="button" class="icon-btn" aria-label="New view" title="New view" onClick={create}><Plus size={14} /></button>
      </div>
      <div class="view-opts">
        <OptButton label="Filter" n={filterCount(view)} on={filterCount(view) > 0} icon={<FilterIcon size={15} />} click={(e) => open('filter', e)} />
        <OptButton label="Sort" n={view.sorts.length} on={view.sorts.length > 0} icon={<Sort size={15} />} click={(e) => open('sort', e)} />
        {(view.kind === 'table' || view.kind === 'list') && <OptButton label="Group" n={0} on={!!view.group} icon={<Group size={15} />} click={(e) => open('group', e)} />}
        {(view.kind === 'board' || view.kind === 'gallery') && <GroupButton s={s} db={db} view={view} click={(e) => open('group', e)} />}
        {view.kind === 'calendar' && <CalendarBy s={s} db={db} view={view} click={(e) => open('group', e)} />}
        {view.kind === 'table' && <OptButton label="Columns" n={view.hidden?.length ?? 0} on={!!view.hidden?.length} icon={<Eye size={15} />} click={(e) => open('fields', e)} />}
        {view.kind !== 'table' && view.kind !== 'calendar' && <OptButton label="Card fields" n={0} on={view.fields !== null} icon={<Lines size={15} />} click={(e) => open('fields', e)} />}
        <OptButton label={`Layout: ${LAYOUT_LABEL[view.kind]}`} n={0} on={view.kind !== 'table'} icon={LAYOUT_ICON[view.kind]()} click={(e) => open('layout', e)} />
        {!isPlain(view) && <span class="muted view-note">Only changes this view</span>}
        <span class="db-newbtn">
          <button type="button" class="db-newmain" onClick={onNew}>New</button>
          <button type="button" class="db-newmore" aria-label="New from a template" title="Templates"
            onClick={(e) => openPopover((close) => <Templates db={db} close={close} />, e.currentTarget)}><Caret /></button>
        </span>
      </div>
    </div>
  );
}

type Kind = 'filter' | 'sort' | 'group' | 'layout' | 'fields';
const LAYOUT_ICON: Record<Layout, () => preact.JSX.Element> = {
  table: () => <TableIcon size={15} />, board: () => <BoardIcon size={15} />, gallery: () => <GalleryIcon size={15} />,
  calendar: () => <CalendarIcon size={15} />, list: () => <ListIcon size={15} />,
};

/** The date field a calendar places entries by, named in the bar (“By Date ▾”) since it's what the calendar is. */
function CalendarBy({ s, db, view, click }: { s: Session; db: string; view: View; click: (e: Event) => void }) {
  const cols = columnsOf(s.treeDoc, db);
  const col = calendarColumn(cols, view, rowsOf(s.read, s.treeDoc, db, cols));
  return (
    <button type="button" class="view-opt on view-by" title="The date the calendar places entries by" onClick={click}>
      {col ? <>By <b>{colName(col)}</b></> : 'No date field'} <span aria-hidden="true">▾</span>
    </button>
  );
}

/** A board's or a gallery's grouping, with how many of its columns or groups are hidden. */
function GroupButton({ s, db, view, click }: { s: Session; db: string; view: View; click: (e: Event) => void }) {
  const cols = columnsOf(s.treeDoc, db);
  const { by, groups } = splitOf(rowsOf(s.read, s.treeDoc, db, cols), cols, view);
  const n = by ? groups.filter((g) => isOff(view, by.id, g.key)).length : 0;
  const board = view.kind === 'board';
  return <OptButton label={board ? 'Board columns' : 'Group'} n={n} on={n > 0 || (board ? !!view.noEmpty : !!view.group)} icon={<Group size={15} />} click={click} />;
}

const at = (e: Event) => e.currentTarget as Element;

/** An icon button for the filter, sort or group choices, marked when the view uses them. */
function OptButton({ label, n, on, icon, click }: { label: string; n: number; on: boolean; icon: preact.JSX.Element; click: (e: Event) => void }) {
  return (
    <button type="button" class={`view-opt${on ? ' on' : ''}`} aria-label={n ? `${label} (${n})` : label} title={label} onClick={click}>
      {icon}{n > 0 && <span class="view-n">{n}</span>}
    </button>
  );
}

/** A name to type, in a small panel: for a new view or renaming one. */
function NameForm({ initial, placeholder = '', ok, done }: { initial: string; placeholder?: string; ok: string; done: (name: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <form class="pop-form" onSubmit={(e) => { e.preventDefault(); const v = input.current!.value.trim(); if (v) done(v); }}>
      <input ref={input} class="field" aria-label="View name" placeholder={placeholder} defaultValue={initial} />
      <button type="submit" class="btn pri">{ok}</button>
    </form>
  );
}

/** Choosing a view's filters, sorting or grouping. Each change is saved as it's made. */
function ViewSettings({ db, viewId, kind, close }: { db: string; viewId: string; kind: Kind; close: () => void }) {
  const s = useSession();
  const cols = columnsOf(s.treeDoc, db);
  const view = viewIn(viewsOf(s.treeDoc, db), viewId);
  const all = choices(cols);
  const save = (patch: Partial<View>) => saveView(s.treeDoc, db, { ...view, ...patch });
  const title = { filter: 'Filter', sort: 'Sort', group: view.kind === 'calendar' ? 'Calendar by' : 'Group', layout: 'Layout', fields: view.kind === 'table' ? 'Columns' : 'Card fields' }[kind];
  const width = kind === 'sort' && view.sorts.length ? ' wide' : kind === 'filter' && view.filters.length + view.groups.length ? ' widest' : '';
  const pick = (patch: Partial<View>) => { save(patch); close(); };
  if (kind === 'group' && (view.kind === 'board' || view.kind === 'gallery')) return <Groups db={db} view={view} cols={cols} save={save} />;
  return (
    <div class={`pop-body${width}`}>
      <h2 class="pop-title">{title}</h2>
      {kind === 'filter' && <Filters view={view} cols={cols} all={all} save={save} />}
      {kind === 'sort' && <>
        {view.sorts.map((x, i) => (
          <div class="view-row" key={i}>
            <select class="field" aria-label="Sort by" value={x.c} onChange={(e) => save({ sorts: view.sorts.map((y, j) => (j === i ? { ...y, c: e.currentTarget.value } : y)) })}>
              {all.map((c) => <option value={c.id} key={c.id}>{c.name}</option>)}
            </select>
            <select class="field" aria-label="Direction" value={x.d ? 'desc' : 'asc'} onChange={(e) => save({ sorts: view.sorts.map((y, j) => (j === i ? { ...y, d: e.currentTarget.value === 'desc' } : y)) })}>
              <option value="asc">Ascending</option><option value="desc">Descending</option>
            </select>
            <button type="button" class="icon-btn" title="Remove" aria-label="Remove sort" onClick={() => save({ sorts: view.sorts.filter((_, j) => j !== i) })}><Close size={12} /></button>
          </div>
        ))}
        {!view.sorts.length && <p class="menu-empty">Rows are in the order they were made.</p>}
        <div class="pop-add"><button type="button" class="pop-addbtn" onClick={() => save({ sorts: [...view.sorts, { c: all.find((c) => !view.sorts.some((y) => y.c === c.id))?.id ?? NAME, d: false }] })}><Plus size={14} /> Add a sort</button></div>
        {view.sorts.length > 1 && <p class="muted view-note">Sorted by the first, then the next where those are equal.</p>}
      </>}
      {kind === 'layout' && (
        <PickList label="Layout" now={view.kind} pick={(l) => pick({ kind: l as Layout })} items={LAYOUTS.map((l) => ({ id: l, name: LAYOUT_LABEL[l], icon: LAYOUT_ICON[l]() }))} />
      )}
      {kind === 'fields' && view.kind === 'table' && <>
        {viewColumns(cols, view).map((c) => (
          <label class="field-pick" key={c.id}>
            <input type="checkbox" checked={!view.hidden?.includes(c.id)} onChange={(e) => hideColumn(s.treeDoc, db, view, c.id, !e.currentTarget.checked)} /><span class="ell">{colName(c)}</span>
          </label>
        ))}
        {!cols.length && <p class="menu-empty">No columns yet.</p>}
        {!!view.hidden?.length && <div class="pop-add"><button type="button" class="pop-addbtn" onClick={() => save({ hidden: [] })}>Show all</button></div>}
        <p class="muted view-note">This is for this view only. Rows' pages have their own hidden properties.</p>
      </>}
      {kind === 'fields' && view.kind !== 'table' && <>
        {cols.map((c) => {
          const on = (view.fields ?? cols.slice(0, 3).map((x) => x.id)).includes(c.id);
          const set = (v: boolean) => { const cur = view.fields ?? cols.slice(0, 3).map((x) => x.id); save({ fields: cols.map((x) => x.id).filter((id) => (id === c.id ? v : cur.includes(id))) }); };
          return <label class="field-pick" key={c.id}><input type="checkbox" checked={on} onChange={(e) => set(e.currentTarget.checked)} /><span class="ell">{colName(c)}</span></label>;
        })}
        {!cols.length && <p class="menu-empty">Add a column to the table to show it on cards.</p>}
        {view.kind === 'board' && <p class="muted view-note">The board's own column is the column the card is in.</p>}
      </>}
      {kind === 'group' && view.kind === 'calendar' && (() => {
        const rows = rowsOf(s.read, s.treeDoc, db, cols);
        const dates = cols.filter((c) => isDateColumn(c, rows));
        return dates.length
          ? <PickList label="Calendar by" now={calendarColumn(cols, view, rows)?.id ?? ''} pick={(date) => pick({ date })} items={colItems(dates)} />
          : <p class="menu-empty">Add a date column to the table to place entries on a calendar.</p>;
      })()}
      {kind === 'group' && view.kind !== 'calendar' && (
        <PickList label="Group by" now={view.group} pick={(group) => pick({ group })} items={[{ id: '', name: 'No grouping' }, ...colItems(cols)]} />
      )}
    </div>
  );
}

/** A board's columns or a gallery's groups: the column they're from, and each to hide, show or drag into another order. */
function Groups({ db, view, cols, save }: { db: string; view: View; cols: Column[]; save: (patch: Partial<View>) => void }) {
  const s = useSession();
  const board = view.kind === 'board';
  const { by, groups } = splitOf(rowsOf(s.read, s.treeDoc, db, cols), cols, view);
  const [picking, setPicking] = useState(!board && !by); // nothing to list yet: straight to choosing
  const body = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => { if (first.current) first.current = false; else body.current?.querySelector('button')?.focus(); }, [picking]); // what had the focus is gone
  // The groups of a choice column are its options, which have an order of their own.
  const ordered = by?.type === 'choice' || by?.type === 'multi';
  const order = useReorder((id, target, after) => { if (by) moveOption(s.treeDoc, db, by.id, id, beforeOf(by.options.map((o) => o.id), target, after)); }, true);
  const byLabel = board ? 'Columns by' : 'Group by';
  if (board && !by) return <div class="pop-body"><h2 class="pop-title">Board columns</h2><p class="menu-empty">No choice columns.</p></div>;
  if (picking) return (
    <div class="pop-body" ref={body}>
      <button type="button" class="move-it pop-back" onClick={() => setPicking(false)}><span class="menu-ic"><Back size={14} /></span>{byLabel}</button>
      <PickList label={byLabel} now={by?.id ?? ''} pick={(id) => { save(board ? { by: id } : { group: id }); setPicking(false); }}
        items={board ? colItems(cols.filter((c) => c.type === 'choice')) : [{ id: '', name: 'No grouping' }, ...colItems(cols)]} />
    </div>
  );
  const off = by ? groups.filter((g) => isOff(view, by.id, g.key)) : [];
  return (
    <div class="pop-body" ref={body}>
      <h2 class="pop-title">{board ? 'Board columns' : 'Group'}</h2>
      <button type="button" class="move-it" onClick={() => setPicking(true)}><span class="pop-lbl">{byLabel}</span><span class="pop-now"><span class="ell">{by ? colName(by) : 'None'}</span><Chev /></span></button>
      {board && (
        <button type="button" class="move-it" role="switch" aria-checked={!!view.noEmpty} onClick={() => save({ noEmpty: !view.noEmpty })}><span class="pop-lbl">Hide empty columns</span><span class="switch" /></button>
      )}
      {by && groups.length > 0 && <>
        <div class="tpl-sep" />
        <div class="pop-title pop-heads">{board ? 'Columns' : 'Groups'}
          <button type="button" class="pop-link" onClick={() => hideGroups(s.treeDoc, db, view, by.id, groups.map((g) => g.key), !off.length)}>{off.length ? 'Show all' : 'Hide all'}</button>
        </div>
        {groups.map((g) => {
          const hid = off.includes(g);
          const drag = ordered && !!g.key; // rows with no value are always last
          return (
            <div key={g.key} data-slot={drag ? g.key : undefined} data-name={g.label}
              class={`group-pick${drag ? ' grabbable' : ''}${hid ? ' off' : ''}${order.moving === g.key && g.key ? ' moving' : ''}${order.over?.id === g.key && drag ? (order.over.after ? ' drop-after' : ' drop-before') : ''}`}
              onPointerDown={(e) => { if (drag && !(e.target as Element).closest('button')) order.grab(e, g.key, e.currentTarget, body.current); }}>
              {ordered && <span class="group-grip" aria-hidden="true">{drag && <Grip size={12} />}</span>}
              {ordered && g.key ? <OptChip col={by} id={g.key} /> : <span class="ell">{g.label}</span>}
              <button type="button" class="icon-btn" aria-label={`${hid ? 'Show' : 'Hide'} ${g.label}`} title={hid ? 'Show' : 'Hide'}
                onClick={() => hideGroups(s.treeDoc, db, view, by.id, [g.key], !hid)}>{hid ? <EyeOff /> : <Eye />}</button>
            </div>
          );
        })}
      </>}
    </div>
  );
}

interface PickItem { id: string; name: string; icon?: preact.JSX.Element }
const colItems = (cols: Column[]): PickItem[] => cols.map((c) => ({ id: c.id, name: colName(c), icon: <ColIcon col={c} /> }));

/** One of a few to choose, the current one ticked. */
function PickList({ label, items, now, pick }: { label: string; items: PickItem[]; now: string; pick: (id: string) => void }) {
  return (
    <div class="move-list" role="listbox" aria-label={label}>
      {items.map((it) => (
        <button type="button" role="option" key={it.id} aria-selected={it.id === now} class="move-it" onClick={() => pick(it.id)}>
          <span class="menu-ic">{it.icon}</span><span class="ell">{it.name}</span>{it.id === now && <span class="menu-check" aria-hidden="true">✓</span>}
        </button>
      ))}
    </div>
  );
}

const NEW_FILTER: Filter = { c: NAME, op: 'contains', v: '' };

/** “Show rows where all / any of these match”: the view's filters, then its groups of filters, each with its own all / any. */
function Filters({ view, cols, all, save }: { view: View; cols: Column[]; all: ReturnType<typeof choices>; save: (patch: Partial<View>) => void }) {
  const setGroup = (i: number, g: FilterGroup | null) => save({ groups: g ? view.groups.map((x, j) => (j === i ? g : x)) : view.groups.filter((_, j) => j !== i) });
  const parts = view.filters.length + view.groups.length;
  return (
    <>
      {parts > 1 && (
        <div class="filter-mode">Show rows where <AnyAll any={view.any} set={(any) => save({ any })} label="Match" /> of these match</div>
      )}
      {view.filters.map((f, i) => <FilterRow key={i} f={f} cols={cols} all={all}
        set={(x) => save({ filters: view.filters.map((y, j) => (j === i ? x : y)) })} remove={() => save({ filters: view.filters.filter((_, j) => j !== i) })} />)}
      {view.groups.map((g, i) => (
        <div class="filter-group" key={`g${i}`}>
          <div class="filter-group-h">
            <span>Group · <AnyAll any={g.any} set={(any) => setGroup(i, { ...g, any })} label="Group matches" /> of these</span>
            <button type="button" class="icon-btn" title="Remove group" aria-label="Remove group" onClick={() => setGroup(i, null)}><Close size={12} /></button>
          </div>
          {g.filters.map((f, j) => <FilterRow key={j} f={f} cols={cols} all={all}
            set={(x) => setGroup(i, { ...g, filters: g.filters.map((y, k) => (k === j ? x : y)) })}
            remove={() => setGroup(i, g.filters.length > 1 ? { ...g, filters: g.filters.filter((_, k) => k !== j) } : null)} />)}
          <button type="button" class="pop-addbtn" onClick={() => setGroup(i, { ...g, filters: [...g.filters, NEW_FILTER] })}><Plus size={14} /> Add a condition</button>
        </div>
      ))}
      {!parts && <p class="menu-empty">Showing every row.</p>}
      <div class="pop-add filter-adds">
        <button type="button" class="pop-addbtn" onClick={() => save({ filters: [...view.filters, NEW_FILTER] })}><Plus size={14} /> Add a condition</button>
        <button type="button" class="pop-addbtn" onClick={() => save({ groups: [...view.groups, { any: false, filters: [NEW_FILTER] }] })}><Plus size={14} /> Add a group</button>
      </div>
    </>
  );
}

function AnyAll({ any, set, label }: { any: boolean; set: (any: boolean) => void; label: string }) {
  return (
    <select class="field inline" aria-label={label} value={any ? 'any' : 'all'} onChange={(e) => set(e.currentTarget.value === 'any')}>
      <option value="all">all</option><option value="any">any</option>
    </select>
  );
}

function FilterRow({ f, cols, all, set, remove }: { f: Filter; cols: Column[]; all: ReturnType<typeof choices>; set: (f: Filter) => void; remove: () => void }) {
  const col = cols.find((c) => c.id === f.c);
  const kind = kindOf(col);
  const ops = opsFor(kind);
  const input = () => {
    if (!needsValue(f.op)) return null;
    if (col && (kind === 'choice' || kind === 'multi')) return (
      <select class="field" aria-label="Value" value={f.v} onChange={(e) => set({ ...f, v: e.currentTarget.value })}>
        <option value="">Choose…</option>{col.options.map((o) => <option value={o.id} key={o.id}>{o.name}</option>)}
      </select>
    );
    const on = (e: Event) => set({ ...f, v: (e.currentTarget as HTMLInputElement).value });
    if (kind === 'number' || ['eq', 'ne', 'gt', 'lt', 'ge', 'le'].includes(f.op)) return <input class="field" aria-label="Value" type="number" step="any" value={f.v} onInput={on} />;
    if (kind === 'date') return <input class="field" aria-label="Value" type="date" value={f.v} onInput={on} />;
    return <input class="field" aria-label="Value" type="text" value={f.v} onInput={on} />;
  };
  return (
    <div class="view-row">
      <select class="field" aria-label="Filter column" value={f.c} onChange={(e) => {
        const c = e.currentTarget.value;
        set({ c, op: opsFor(kindOf(cols.find((x) => x.id === c)))[0], v: '' });
      }}>{all.map((c) => <option value={c.id} key={c.id}>{c.name}</option>)}</select>
      <select class="field" aria-label="Condition" value={f.op} onChange={(e) => set({ ...f, op: e.currentTarget.value as Filter['op'] })}>
        {ops.map((o) => <option value={o} key={o}>{OP_LABEL[o]}</option>)}
      </select>
      {input()}
      <button type="button" class="icon-btn" title="Remove" aria-label="Remove filter" onClick={remove}><Close size={12} /></button>
    </div>
  );
}

/** New from a template: the database's entry templates (the default first marked), an empty row, and making a template. */
function Templates({ db, close }: { db: string; close: () => void }) {
  const s = useSession();
  const tpls = templatesOf(s.read, db);
  const def = defaultTemplate(s.read, s.treeDoc, db);
  const make = (tpl: string) => { close(); navigate(notePath(newRow(s, db, tpl))); };
  return (
    <div class="pop-body mid tpl-menu">
      <h2 class="pop-title">New from a template</h2>
      {[...tpls.map((n) => ({ id: n.id, name: title(n) })), { id: '', name: 'Empty' }].map((t) => (
        <div class="opt" key={t.id || 'empty'}>
          <button type="button" class={`move-it${t.id === def ? ' cur-def' : ''}`} onClick={() => make(t.id)}>
            <Page size={14} /><span class="ell">{t.name}</span>{t.id === def && <span class="muted">default</span>}
          </button>
          <button type="button" class="icon-btn" aria-label={`More for ${t.name}`} onClick={(e) => openMenu([
            ...(t.id ? [{ label: 'Edit template', run: () => { close(); navigate(notePath(t.id)); } }] : []),
            ...(t.id !== def ? [{ label: 'Use for new entries', run: () => setDefaultTemplate(s.treeDoc, db, t.id) }] : []),
            ...(t.id ? [{ label: 'Delete template', danger: true, run: () => { const n = s.read.notes.get(t.id); if (n) trashNote(s, n); } }] : []),
          ], e.currentTarget)}><Dots size={14} /></button>
        </div>
      ))}
      <div class="tpl-sep" />
      <button type="button" class="pop-addbtn" onClick={() => { close(); navigate(`${notePath(addTemplate(s.treeDoc, db))}?new`); }}><Plus size={14} /> New template</button>
    </div>
  );
}
