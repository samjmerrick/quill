// A database as a table: the first column is each row's name, the rest are the database's columns. Values are
// edited in place; a row opens as a page of its own, where the same values are listed above its text. Relations,
// rollups and formulas are set up in small panels opened from a column's header.
import type * as preact from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useSession } from '../lib/session';
import {
  addColumn, addOption, addRelation, CALC_LABEL, CALCS, calcKind, canChangeType, CHANGEABLE, changeType, columnsOf, COLUMN_TYPES, hideProperty, isComputed, moveProperty, placeRow, nameWidth, removeColumn, removeOption, renameColumn, ROW_NAME, rowsOf,
  linkOf, setColumnWidth, setFormula, setNameWidth, setRollup, setValue, show, toggleLink, toggleOption,
  MIN_WIDTH, OPTION_COLOURS, setColumnIcon, setOption, duplicateColumn, propertiesOf,
  TYPE_LABEL, type Calc, type Column, type ColumnType, type Row, type Value,
} from '../lib/databases';
import { isFolded, propsKey, setFolded } from '../lib/folds';
import { FUNCTIONS, isFunction, tokenize } from '../lib/formula';
import { arrange, hideColumn, kindOf, moveInView, tableColumns, viewIn, viewsOf, type View } from '../lib/views';
import { Board, Gallery } from './board';
import { CalendarView, List } from './calendar';
import { onOpenView, rememberedView, rememberView, ViewBar } from './view-bar';
import { createNote, inTrash, setNote, title, type Note } from '../lib/notes';
import { navigate, notePath } from '../lib/router';
import type { Session } from '../lib/session';
import { DRAG, dragProps, moveDialog, newRow, trashNote } from './actions';
import { Aa, Calendar, CheckBox, Chev, Choice, Clock, Dots, Edit, External, Fx, Grip, Hash, Lines, Mail, Move, Phone, Plus, Relation, Sigma, Tags, Trash, Turn } from './icons';
import { Copy, Eye, EyeOff } from './page-glyphs';
import { openMenu, openPopover, openSubmenu, toast } from './overlay';
import { Clip } from './icons';
import { HBar } from './hbar';
import { FilesCell } from './media';
import { OptChip, OptChips } from './option-chip';
import { IconOf, livesElsewhere, PageIcon, pickAnyIcon } from './page-icon';
import { useReorder } from './reorder';

export const TYPE_ICON: Record<ColumnType, () => preact.JSX.Element> = {
  text: () => <Lines size={14} />, number: () => <Hash size={14} />, date: () => <Calendar size={14} />,
  choice: () => <Choice size={14} />, multi: () => <Tags size={14} />, checkbox: () => <CheckBox size={14} />,
  url: () => <External size={14} />, email: () => <Mail size={14} />, phone: () => <Phone size={14} />, files: () => <Clip size={14} />,
  created: () => <Clock size={14} />, edited: () => <Edit size={14} />,
  relation: () => <Relation size={14} />, rollup: () => <Sigma size={14} />, formula: () => <Fx size={14} />,
};
const colName = (c: Column) => c.name || TYPE_LABEL[c.type];

/** A column's icon: its own, if one was chosen, else its type's. */
export const ColIcon = ({ col, size = 14 }: { col: Column; size?: number }) => (col.icon ? <IconOf icon={col.icon} size={size} /> : TYPE_ICON[col.type]());
const changeIcon = (s: Session, db: string, col: Column, at: Element) => pickAnyIcon(s, col.icon ?? '', (icon) => setColumnIcon(s.treeDoc, db, col.id, icon), at);


/** A handle on a header's right edge: drag to resize, with the width shown as it moves and kept when let go. */
function Resizer({ width, set, live }: { width: number; set: (w: number) => void; live: (w: number | null) => void }) {
  const down = (e: PointerEvent) => {
    e.preventDefault();
    const x0 = e.clientX;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    let w = width;
    const move = (ev: PointerEvent) => { w = Math.max(MIN_WIDTH, width + ev.clientX - x0); live(w); };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); set(w); live(null); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  return <span class="resizer" role="separator" aria-orientation="vertical" aria-label="Resize column" onPointerDown={down}
    onDblClick={() => { set(0); }} />;
}

/** A cell's value, edited in place. `full` is on a row's own page: times show the hour too. */
export function Cell({ s, db, col, row, full }: { s: Session; db: string; col: Column; row: Row; full?: boolean }) {
  const v = row.values.get(col.id);
  const id = row.note.id;
  const set = (x: string | number | boolean | undefined) => setValue(s.treeDoc, id, col, x);
  switch (col.type) {
    case 'text':
      return <input class="cell-in" value={(v as string) ?? ''} aria-label={col.name} onInput={(e) => set(e.currentTarget.value)} />;
    case 'url': case 'email': case 'phone': {
      const text = (v as string) ?? '';
      const to = linkOf(col.type, text);
      return (
        <div class="cell-link">
          <input class={`cell-in${to ? ' is-link' : ''}`} type="text" value={text} aria-label={colName(col)}
            inputMode={col.type === 'url' ? 'url' : col.type === 'email' ? 'email' : 'tel'} autoCapitalize="off" spellcheck={false} onInput={(e) => set(e.currentTarget.value)} />
          {to && <a class="cell-go" href={to} title={col.type === 'url' ? 'Open in a new tab' : col.type === 'email' ? 'Write an email' : 'Call'} aria-label={`Open ${text}`}
            {...(col.type === 'url' ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{col.type === 'url' ? <External size={13} /> : col.type === 'email' ? <Mail size={13} /> : <Phone size={13} />}</a>}
        </div>
      );
    }
    case 'files':
      return <FilesCell s={s} col={col} row={row} />;
    case 'created': case 'edited':
      return <span class="cell-ro" title={typeof v === 'number' ? new Date(v).toLocaleString() : undefined}>{typeof v === 'number' ? (full ? new Date(v).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : show(col, v)) : ''}</span>;
    case 'rollup':
      return <span class={`cell-ro${typeof v === 'number' ? ' num' : ''}`}>{show(col, v)}</span>;
    case 'formula': {
      const err = row.errors?.get(col.id);
      if (err) return <span class="cell-ro cell-err" title={err}>{err}</span>;
      if (typeof v === 'boolean') return <label class="cell-check"><input type="checkbox" checked={v} disabled aria-label={colName(col)} /></label>;
      return <span class={`cell-ro${typeof v === 'number' ? ' num' : ''}`}>{show(col, v)}</span>;
    }
    case 'relation':
      return (
        <div class="cell-pick cell-rel" role="button" tabIndex={0} aria-label={`${colName(col)}: choose rows`}
          onClick={(e) => { if (!(e.target as Element).closest('a')) openPopover((close) => <LinkPicker db={db} colId={col.id} rowId={id} close={close} />, e.currentTarget as Element); }}
          onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) openPopover((close) => <LinkPicker db={db} colId={col.id} rowId={id} close={close} />, e.currentTarget as Element); }}>
          {((v as string[] | undefined) ?? []).map((r) => (
            <a class="chip chip-page" key={r} href={notePath(r)} onClick={(e) => { e.preventDefault(); navigate(notePath(r)); }}><PageIcon n={s.read.notes.get(r)} size={12} /><span class="ell">{col.label?.(r)}</span></a>
          ))}
        </div>
      );
    case 'number':
      // Committed when leaving the field, so typing "1." isn't rewritten as "1".
      return <input class="cell-in num" type="number" step="any" key={String(v ?? '')} defaultValue={v === undefined ? '' : String(v)} aria-label={col.name}
        onChange={(e) => set(e.currentTarget.value === '' ? undefined : Number(e.currentTarget.value))} />;
    case 'date':
      return <input class="cell-in" type="date" key={String(v ?? '')} defaultValue={(v as string) ?? ''} aria-label={col.name} onChange={(e) => set(e.currentTarget.value)} />;
    case 'checkbox':
      return <label class="cell-check"><input type="checkbox" checked={v === true} aria-label={col.name} onChange={(e) => set(e.currentTarget.checked)} /></label>;
    default: {
      const picked = [v].flat().filter((x): x is string => typeof x === 'string');
      return (
        <button type="button" class="cell-pick" aria-label={col.name} onClick={(e) => openPopover((close) => <Choices db={db} colId={col.id} rowId={id} close={close} />, e.currentTarget)}>
          <OptChips col={col} v={picked} />
        </button>
      );
    }
  }
}

/** One row with its values: also a template, which isn't among the rows but has its values listed and edited the same way. */
export function rowOf(s: Session, db: string, cols: Column[], id: string): Row | undefined {
  const n = s.read.notes.get(id);
  if (!n || n.parent !== db) return undefined;
  const t = n.template ? { ...s.read, kids: new Map([[db, [{ ...n, template: false }]]]) } : s.read;
  return rowsOf(t, s.treeDoc, db, cols).find((r) => r.note.id === id);
}

/** Picking options: one for a choice column, any for a multiple choice one. Options can be added and removed here. */
function Choices({ db, colId, rowId, close }: { db: string; colId: string; rowId: string; close: () => void }) {
  const s = useSession();
  const [name, setName] = useState('');
  const [editing, setEditing] = useState('');
  const col = columnsOf(s.treeDoc, db).find((c) => c.id === colId);
  const row = col && rowOf(s, db, [col], rowId);
  if (!col || !row) return <p class="menu-empty">This isn't here any more.</p>;
  const v = row.values.get(col.id);
  const picked = new Set([v].flat().filter((x): x is string => typeof x === 'string'));
  const multi = col.type === 'multi';
  const pick = (opt: string) => {
    if (multi) toggleOption(s.treeDoc, rowId, col.id, opt, !picked.has(opt));
    else { setValue(s.treeDoc, rowId, col, picked.has(opt) ? undefined : opt); close(); }
  };
  const add = () => {
    const n = name.trim();
    if (!n) return;
    const existing = col.options.find((o) => o.name.toLowerCase() === n.toLowerCase());
    const opt = existing?.id ?? addOption(s.treeDoc, db, col.id, n);
    if (!picked.has(opt)) { if (multi) toggleOption(s.treeDoc, rowId, col.id, opt, true); else { setValue(s.treeDoc, rowId, col, opt); close(); } }
    setName('');
  };
  return (
    <div class="pop-body mid">
      <h2 class="pop-title">{col.name || TYPE_LABEL[col.type]}</h2>
      <div class="move-list" role="listbox" aria-multiselectable={multi}>
        {col.options.map((o) => [
          <div class="opt" key={o.id}>
            <button type="button" role="option" aria-selected={picked.has(o.id)} class="move-it" onClick={() => pick(o.id)}>
              <span class="opt-mark">{picked.has(o.id) ? '✓' : ''}</span><OptChip col={col} id={o.id} />
            </button>
            <button type="button" class="icon-btn" aria-label={`Edit ${o.name}`} aria-expanded={editing === o.id} onClick={() => setEditing(editing === o.id ? '' : o.id)}><Dots size={14} /></button>
          </div>,
          editing === o.id && (
            <div class="opt-edit" key={`${o.id}-edit`}>
              <input class="field" value={o.name} aria-label="Option name" onInput={(e) => setOption(s.treeDoc, db, col.id, o.id, { name: e.currentTarget.value })} />
              <div class="opt-swatches" role="radiogroup" aria-label="Colour">
                {OPTION_COLOURS.map((c) => <button type="button" key={c} role="radio" aria-checked={o.colour === c} aria-label={c} title={c} class={`opt-sw chip opt-${c}${o.colour === c ? ' on' : ''}`} onClick={() => setOption(s.treeDoc, db, col.id, o.id, { c })} />)}
              </div>
              <button type="button" class="move-it danger" onClick={() => { removeOption(s.treeDoc, db, col.id, o.id); setEditing(''); }}><Trash size={14} /><span>Remove option</span></button>
            </div>
          ),
        ])}
        {!col.options.length && <p class="menu-empty">No options yet.</p>}
      </div>
      <form class="opt-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input class="field" placeholder="Add an option…" aria-label="New option" value={name} onInput={(e) => setName(e.currentTarget.value)} />
        <button type="submit" class="btn" disabled={!name.trim()}>Add</button>
      </form>
      {!multi && picked.size > 0 && <div class="pop-add"><button type="button" class="pop-addbtn" onClick={() => { setValue(s.treeDoc, rowId, col, undefined); close(); }}>Clear</button></div>}
    </div>
  );
}

const scrollTo = (id: string) => setTimeout(() => document.querySelector(`th[data-col="${id}"]`)?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' }), 150);

/** The column types to add, two to a row. A relation, rollup or formula opens its set-up straight away. */
function addColumnMenu(s: Session, db: string, at: Element) {
  openPopover((close) => (
    <div class="pop-body wide">
      <h2 class="pop-title">Add a column</h2>
      <div class="type-grid" role="menu">
        {COLUMN_TYPES.map((t) => (
          <button type="button" role="menuitem" class="type-it" key={t} onClick={() => {
            close();
            if (t === 'relation') return openPopover((c) => <RelationSetup db={db} close={c} />, at);
            const id = addColumn(s.treeDoc, db, t, TYPE_LABEL[t], t === 'rollup' ? { rel: columnsOf(s.treeDoc, db).find((c) => c.type === 'relation')?.id ?? '', of: ROW_NAME, fn: 'count' } : {});
            scrollTo(id); // on a phone it may be past the edge
            if (t === 'rollup') openPopover((c) => <RollupSetup db={db} colId={id} close={c} />, at);
            if (t === 'formula') openPopover((c) => <FormulaEditor db={db} colId={id} close={c} />, at);
          }}><span class="menu-ic">{TYPE_ICON[t]()}</span><span class="ell">{TYPE_LABEL[t]}</span></button>
        ))}
      </div>
    </div>
  ), at);
}

/** The types a column can be changed to, the current one ticked. */
export const typeItems = (s: Session, db: string, col: Column) => CHANGEABLE.map((t) => ({
  label: TYPE_LABEL[t], icon: TYPE_ICON[t](), on: t === col.type,
  run: () => { if (t !== col.type) { changeType(s.treeDoc, db, col.id, t); toast(`“${colName(col)}” is now ${TYPE_LABEL[t].toLowerCase()}`); } },
}));

function columnMenu(s: Session, db: string, col: Column, at: Element, view?: View) {
  openMenu([
    ...(view ? [{ label: 'Hide in this view', icon: <EyeOff />, run: () => { hideColumn(s.treeDoc, db, view, col.id, true); toast(`Hid “${colName(col)}” in this view`, { label: 'Undo', run: () => hideColumn(s.treeDoc, db, { ...view, hidden: [...(view.hidden ?? []), col.id] }, col.id, false) }); } }] : []),
    ...(canChangeType(col.type) ? [{ label: `Type: ${TYPE_LABEL[col.type]}`, icon: TYPE_ICON[col.type](), more: true, run: () => openSubmenu(typeItems(s, db, col)) }] : []),
    ...(col.type === 'relation' ? [{ label: 'Edit relation…', icon: <Relation />, run: () => openPopover((c) => <RelationSetup db={db} colId={col.id} close={c} />, at) }] : []),
    ...(col.type === 'rollup' ? [{ label: 'Edit rollup…', icon: <Sigma />, run: () => openPopover((c) => <RollupSetup db={db} colId={col.id} close={c} />, at) }] : []),
    ...(col.type === 'formula' ? [{ label: 'Edit formula…', icon: <Fx />, run: () => openPopover((c) => <FormulaEditor db={db} colId={col.id} close={c} />, at) }] : []),
    { label: col.icon ? 'Change icon' : 'Choose an icon', icon: <ColIcon col={col} />, run: () => changeIcon(s, db, col, at) },
    ...(col.type === 'relation' ? [] : [{ label: 'Duplicate column', icon: <Copy />, run: () => scrollTo(duplicateColumn(s.treeDoc, db, col.id)) }]),
    { label: 'Remove column', icon: <Trash />, danger: true, run: () => askRemove(s, db, col, at) },
  ], at);
}

/** Asks before removing a column (and, for a relation, its matching column). */
function askRemove(s: Session, db: string, col: Column, at: Element) {
  const other = col.type === 'relation' ? s.read.notes.get(col.target ?? '') : undefined;
  const pair = other && !col.back ? columnsOf(s.treeDoc, other.id).find((c) => c.id === col.pair) : undefined;
  openPopover((close) => (
    <div class="pop-body ask">
      <p class="pop-ask">Remove “{colName(col)}”{isComputed(col.type) ? '' : ' and its values'} from every row?{pair && other ? ` Its matching column “${colName(pair)}” on ${title(other)} goes too.` : ''}</p>
      <form class="pop-form pop-foot" onSubmit={(e) => { e.preventDefault(); close(); removeColumn(s.treeDoc, db, col); }}>
        <button type="button" class="btn" onClick={close}>Cancel</button>
        <button type="submit" class="btn danger">Remove</button>
      </form>
    </div>
  ), at);
}

/** A property's name on a row's page, clicked: renamed in place, its type changed, set up, hidden, copied or removed. */
function PropMenu({ db, colId, rowId, at, close }: { db: string; colId: string; rowId: string; at: Element; close: () => void }) {
  const s = useSession();
  const [types, setTypes] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!matchMedia('(pointer: coarse)').matches) input.current?.select(); }, []);
  const col = columnsOf(s.treeDoc, db).find((c) => c.id === colId);
  if (!col) return <p class="menu-empty">This property isn't here any more.</p>;
  const hidden = propertiesOf(s.treeDoc, db).hidden.some((c) => c.id === colId);
  const hide = () => {
    hideProperty(s.treeDoc, db, colId, true);
    toast(`Hid “${colName(col)}” on every page in ${title(s.read.notes.get(db))}`, { label: 'Undo', run: () => hideProperty(s.treeDoc, db, colId, false) });
  };
  const then = (fn: () => void) => () => { close(); fn(); };
  return (
    <div class={`pop-body prop-menu${types ? ' wide' : ' mid'}`}>
      <div class="prop-head">
        <button type="button" class="prop-icbtn" title="Change icon" aria-label="Change icon" onClick={() => { close(); changeIcon(s, db, col, at); }}><ColIcon col={col} size={16} /></button>
        <input ref={input} class="field" value={col.name} placeholder={TYPE_LABEL[col.type]} aria-label="Property name"
          onInput={(e) => renameColumn(s.treeDoc, db, col, e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter') close(); }} />
      </div>
      <div class="move-list" role="menu">
        {canChangeType(col.type) && <>
          <button type="button" role="menuitem" class="move-it" aria-expanded={types} onClick={() => setTypes(!types)}>
            <Turn size={14} /><span>Type</span><span class="menu-note prop-type">{TYPE_LABEL[col.type]} {types ? '▾' : '›'}</span>
          </button>
          {types && <div class="type-grid prop-types">{CHANGEABLE.map((t) => (
            <button type="button" role="menuitemradio" aria-checked={t === col.type} key={t} class={`type-it${t === col.type ? ' on' : ''}`} onClick={() => { if (t !== col.type) changeType(s.treeDoc, db, col.id, t); setTypes(false); }}>
              <span class="menu-ic">{TYPE_ICON[t]()}</span><span class="ell">{TYPE_LABEL[t]}</span>
            </button>
          ))}</div>}
        </>}
        {col.type === 'relation' && <button type="button" role="menuitem" class="move-it" onClick={then(() => openPopover((c) => <RelationSetup db={db} colId={col.id} close={c} />, at))}><Relation size={14} /><span>Edit relation…</span></button>}
        {col.type === 'rollup' && <button type="button" role="menuitem" class="move-it" onClick={then(() => openPopover((c) => <RollupSetup db={db} colId={col.id} close={c} />, at))}><Sigma size={14} /><span>Edit rollup…</span></button>}
        {col.type === 'formula' && <button type="button" role="menuitem" class="move-it" onClick={then(() => openPopover((c) => <FormulaEditor db={db} colId={col.id} rowId={rowId} close={c} />, at))}><Fx size={14} /><span>Edit formula…</span></button>}
        <button type="button" role="menuitem" class="move-it" onClick={then(hidden ? () => hideProperty(s.treeDoc, db, col.id, false) : hide)}>
          {hidden ? <Eye size={14} /> : <EyeOff size={14} />}<span>{hidden ? 'Always show property' : 'Hide property'}</span>
        </button>
        {col.type !== 'relation' && <button type="button" role="menuitem" class="move-it" onClick={then(() => duplicateColumn(s.treeDoc, db, col.id))}><Copy size={14} /><span>Duplicate property</span></button>}
        <button type="button" role="menuitem" class="move-it danger" onClick={then(() => askRemove(s, db, col, at))}><Trash size={14} /><span>Remove property</span></button>
      </div>
    </div>
  );
}

/** Every database there is, for a relation to link to. */
const databases = (s: Session) => [...s.read.notes.values()].filter((n) => n.kind === 'database' && !inTrash(s.read, n.id)).sort((a, b) => title(a).localeCompare(title(b)));

/** Setting up a relation: the database it links to and what the matching column there is called. Once made, the
 *  other database can't change, but both names can. */
function RelationSetup({ db, colId, close }: { db: string; colId?: string; close: () => void }) {
  const s = useSession();
  const here = s.read.notes.get(db);
  const col = colId ? columnsOf(s.treeDoc, db).find((c) => c.id === colId) : undefined;
  const dbs = databases(s);
  const [target, setTarget] = useState(col?.target ?? dbs.find((d) => d.id !== db)?.id ?? db);
  const other = s.read.notes.get(target);
  const pair = col ? columnsOf(s.treeDoc, target).find((c) => c.id === col.pair) : undefined;
  const [name, setName] = useState(col ? col.name : title(other));
  const [back, setBack] = useState(col ? pair?.name ?? '' : title(here));
  const label = (n: Note | undefined) => (n?.id === db ? `${title(n)} (this database)` : title(n));
  if (colId && !col) return <p class="menu-empty">This column isn't here any more.</p>;
  const done = () => {
    if (col) {
      if (name !== col.name) renameColumn(s.treeDoc, db, col, name);
      if (pair && back !== pair.name) renameColumn(s.treeDoc, target, pair, back);
    } else scrollTo(addRelation(s.treeDoc, db, target, name.trim() || title(other), back.trim() || title(here)));
    close();
  };
  return (
    <form class="pop-body wide setup" onSubmit={(e) => { e.preventDefault(); done(); }}>
      <h2 class="pop-title">{col ? `${colName(col)} · relation` : 'New relation'}</h2>
      <label class="setup-row"><span>{col?.back ? 'Links from' : 'Links to'}</span>
        <select class="field" value={target} disabled={!!col} aria-label="Links to" onChange={(e) => {
          const t = e.currentTarget.value;
          if (!col && (name === title(other) || !name)) setName(title(s.read.notes.get(t)));
          setTarget(t);
        }}>
          {(col && !dbs.some((d) => d.id === target) ? [...dbs, other!].filter(Boolean) : dbs).map((d) => <option value={d.id} key={d.id}>{label(d)}</option>)}
        </select>
      </label>
      <label class="setup-row"><span>Name</span><input class="field" value={name} aria-label="Column name" onInput={(e) => setName(e.currentTarget.value)} /></label>
      {(!col || pair) && <label class="setup-row"><span>Show on {target === db ? 'this database' : title(other)} as</span><input class="field" value={back} aria-label="Matching column name" onInput={(e) => setBack(e.currentTarget.value)} /></label>}
      {col && !pair && <p class="muted view-note">One-way: the matching column on {title(other)} was removed.</p>}
      {!col && <p class="muted view-note">Links show on both databases.</p>}
      <div class="pop-form pop-foot"><button type="button" class="btn" onClick={close}>Cancel</button><button type="submit" class="btn pri" disabled={!other}>{col ? 'Done' : 'Add relation'}</button></div>
    </form>
  );
}

/** A rollup's relation, field of the related rows and calculation, each saved as it's chosen. */
function RollupSetup({ db, colId, close }: { db: string; colId: string; close: () => void }) {
  const s = useSession();
  const cols = columnsOf(s.treeDoc, db);
  const col = cols.find((c) => c.id === colId);
  if (!col) return <p class="menu-empty">This column isn't here any more.</p>;
  const rels = cols.filter((c) => c.type === 'relation');
  const rel = rels.find((c) => c.id === col.rel);
  const fields = rel ? columnsOf(s.treeDoc, rel.target ?? '').filter((c) => !(c.type === 'rollup' && c.rel === rel.pair)) : [];
  const field = fields.find((c) => c.id === col.of);
  const kind = col.of === ROW_NAME ? 'text' : kindOf(field);
  const calcs = CALCS.filter((c) => c === 'count' || c === 'count_values' || c === 'show' || (calcKind(c) === 'number' ? kind === 'number' || kind === 'formula' : kind === 'date'));
  const save = (patch: { rel?: string; of?: string; fn?: Calc }) => setRollup(s.treeDoc, db, col, patch);
  return (
    <div class="pop-body wide setup">
      <h2 class="pop-title">{colName(col)} · rollup</h2>
      <label class="setup-row"><span>Name</span><input class="field" value={col.name} aria-label="Column name" onInput={(e) => renameColumn(s.treeDoc, db, col, e.currentTarget.value)} /></label>
      {!rels.length && <p class="muted view-note">A rollup reads through a relation: add a relation column first.</p>}
      <label class="setup-row"><span>Through</span>
        <select class="field" value={rel?.id ?? ''} aria-label="Relation" onChange={(e) => save({ rel: e.currentTarget.value, of: ROW_NAME })}>
          {!rel && <option value="">Choose a relation…</option>}
          {rels.map((c) => <option value={c.id} key={c.id}>{colName(c)}</option>)}
        </select>
      </label>
      <label class="setup-row"><span>Field</span>
        <select class="field" value={field ? field.id : ROW_NAME} disabled={!rel} aria-label="Field" onChange={(e) => save({ of: e.currentTarget.value })}>
          <option value={ROW_NAME}>Name</option>
          {fields.map((c) => <option value={c.id} key={c.id}>{colName(c)}</option>)}
        </select>
      </label>
      <label class="setup-row"><span>Show</span>
        <select class="field" value={calcs.includes(col.fn!) ? col.fn : 'count'} disabled={!rel} aria-label="Calculation" onChange={(e) => save({ fn: e.currentTarget.value as Calc })}>
          {calcs.map((c) => <option value={c} key={c}>{CALC_LABEL[c]}</option>)}
        </select>
      </label>
      <div class="pop-form pop-foot"><button type="button" class="btn pri" onClick={close}>Done</button></div>
    </div>
  );
}

/** A formula, coloured as it's typed, with its result for one row shown underneath. Saved with Done. */
export function FormulaEditor({ db, colId, rowId, close }: { db: string; colId: string; rowId?: string; close: () => void }) {
  const s = useSession();
  const cols = columnsOf(s.treeDoc, db);
  const col = cols.find((c) => c.id === colId);
  const [draft, setDraft] = useState(col?.formula ?? '');
  const area = useRef<HTMLTextAreaElement>(null);
  if (!col) return <p class="menu-empty">This column isn't here any more.</p>;
  const names = new Set(['name', ...cols.filter((c) => c.id !== colId).map((c) => colName(c).trim().toLowerCase())]);
  const toks = tokenize(draft);
  const rows = rowsOf(s.read, s.treeDoc, db, cols.map((c) => (c.id === colId ? { ...c, formula: draft } : c)));
  const row = rows.find((r) => r.note.id === rowId) ?? rows[0];
  const err = row?.errors?.get(colId);
  const insert = (text: string) => {
    const el = area.current;
    const at = el ? el.selectionStart : draft.length;
    const end = el ? el.selectionEnd : draft.length;
    const next = draft.slice(0, at) + text + draft.slice(end);
    setDraft(next);
    const caret = at + (text.endsWith('()') ? text.length - 1 : text.length);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(caret, caret); });
  };
  const save = () => { if (draft !== col.formula) setFormula(s.treeDoc, db, col, draft); close(); };
  return (
    <div class="pop-body wide setup fx">
      <h2 class="pop-title">{colName(col)} · formula</h2>
      <div class="fx-box">
        <pre class="fx-hl" aria-hidden="true">{toks.map((t, i) => {
          const prev = toks.slice(0, i).filter((x) => x.kind !== 'space');
          const inProp = t.kind === 'str' && prev.length >= 2 && prev[prev.length - 1].text === '(' && prev[prev.length - 2].text.toLowerCase() === 'prop';
          const cls = inProp || (t.kind === 'name' && names.has(t.text.toLowerCase())) ? 'fx-field' : t.kind === 'fn' ? (isFunction(t.text) ? 'fx-fn' : 'fx-bad') : t.kind === 'name' ? 'fx-bad' : `fx-${t.kind}`;
          return <span class={cls} key={i}>{t.text}</span>;
        })}{'\n'}</pre>
        <textarea ref={area} class="fx-in" value={draft} spellcheck={false} autoComplete="off" autoCapitalize="off" aria-label="Formula" placeholder='if(Status == "Done", 0, Pages - Read)'
          onInput={(e) => setDraft(e.currentTarget.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(); } }} />
      </div>
      <p class={`fx-out${err ? ' err' : ''}`}>{!draft.trim() ? 'Type a formula: fields by name, or prop("Field name").' : !row ? 'Add a row to see the result.' : err ? err : `= ${show(col, row.values.get(colId)) || 'nothing'} for ${title(row.note)}`}</p>
      <div class="fx-help">
        {cols.filter((c) => c.id !== colId).map((c) => <button type="button" class="fx-chip is-field" key={c.id} onClick={() => insert(/^[\p{L}_][\p{L}\p{N}_]*$/u.test(colName(c)) ? colName(c) : `prop("${colName(c)}")`)}>{colName(c)}</button>)}
      </div>
      <div class="fx-help fns">
        {['+ − × ÷', ...FUNCTIONS].map((f) => <button type="button" class="fx-chip" key={f} onClick={() => insert(f === '+ − × ÷' ? ' + ' : f)}>{f}</button>)}
      </div>
      <div class="pop-form pop-foot"><button type="button" class="btn" onClick={close}>Cancel</button><button type="button" class="btn pri" onClick={save}>Done</button></div>
    </div>
  );
}

/** Choosing the rows a relation links to, from a list that narrows as you type. A name that isn't there can be added. */
function LinkPicker({ db, colId, rowId, close }: { db: string; colId: string; rowId: string; close: () => void }) {
  const s = useSession();
  const [q, setQ] = useState('');
  const col = columnsOf(s.treeDoc, db).find((c) => c.id === colId);
  const row = col && rowOf(s, db, [col], rowId);
  const target = col && s.read.notes.get(col.target ?? '');
  if (!col || !row || !target) return <p class="menu-empty">This isn't here any more.</p>;
  const linked = new Set((row.values.get(col.id) as string[] | undefined) ?? []);
  const needle = q.trim().toLowerCase();
  const all = (s.read.kids.get(target.id) ?? []).filter((n) => !n.trashed && !n.template && n.id !== rowId);
  const shown = all.filter((n) => !needle || title(n).toLowerCase().includes(needle)).sort((a, b) => Number(linked.has(b.id)) - Number(linked.has(a.id)) || title(a).localeCompare(title(b)));
  const add = () => {
    const id = createNote(s.treeDoc, target.id, q.trim());
    toggleLink(s.treeDoc, rowId, col, id, true);
    setQ('');
  };
  return (
    <div class="pop-body mid">
      <h2 class="pop-title">{colName(col)} · {title(target)}</h2>
      <input class="field" placeholder={`Find a row in ${title(target)}…`} aria-label="Find a row" value={q} onInput={(e) => setQ(e.currentTarget.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (shown[0]) toggleLink(s.treeDoc, rowId, col, shown[0].id, !linked.has(shown[0].id)); else if (needle) add(); } }} />
      <div class="move-list link-list" role="listbox" aria-multiselectable="true">
        {shown.map((n) => (
          <button type="button" role="option" key={n.id} aria-selected={linked.has(n.id)} class={`move-it${linked.has(n.id) ? ' cur' : ''}`} onClick={() => toggleLink(s.treeDoc, rowId, col, n.id, !linked.has(n.id))}>
            <span class="opt-mark">{linked.has(n.id) ? '✓' : ''}</span><PageIcon n={n} /><span class="ell">{title(n)}</span>
          </button>
        ))}
        {!shown.length && <p class="menu-empty">{needle ? 'No row called that.' : `${title(target)} has no rows yet.`}</p>}
      </div>
      {needle && !all.some((n) => title(n).toLowerCase() === needle) && <div class="pop-add"><button type="button" class="pop-addbtn" onClick={add}><Plus size={14} /> New “{q.trim()}” in {title(target)}</button></div>}
      <div class="pop-add"><button type="button" class="pop-addbtn" onClick={close}>Done</button></div>
    </div>
  );
}

/** The table. Embedded in a note's text it has a header of its own (the name, a way to open it as a page); as a page
 *  (`bare`) the page's title is that. */
/** `host`: the note it's shown in, to say so when the database lives somewhere else. */
export function DatabaseTable({ s, db, bare, host }: { s: Session; db: Note; bare?: boolean; host?: string }) {
  const where = livesElsewhere(s.read, db, host);
  const t = s.read;
  const cols = columnsOf(s.treeDoc, db.id);
  const rows = rowsOf(t, s.treeDoc, db.id, cols);
  const [focus, setFocus] = useState('');
  const [viewId, setViewId] = useState(() => rememberedView(db.id));
  useEffect(() => onOpenView(db.id, setViewId), [db.id]);
  const view = viewIn(viewsOf(s.treeDoc, db.id), viewId);
  const groups = arrange(rows, cols, view, focus); // a row just added stays shown even if the filters would hide it
  const shown = groups.reduce((n, g) => n + g.rows.length, 0);
  const groupCol = cols.find((c) => c.id === view.group);
  const [drag, setDrag] = useState<{ col: string; w: number } | null>(null); // a column being resized: its width so far
  // Narrower to begin with on a phone, so a new column is on the screen.
  const small = !matchMedia('(min-width: 800px)').matches;
  const wName = drag?.col === '' ? drag.w : nameWidth(s.treeDoc, db.id) || (small ? 180 : 240);
  const wOf = (c: Column) => (drag?.col === c.id ? drag.w : c.width || (small ? 130 : 160));
  const resetName = () => setNameWidth(s.treeDoc, db.id, small ? 180 : 240);
  const visible = tableColumns(cols, view);
  const total = wName + visible.reduce((n, c) => n + wOf(c), 0) + 34;
  // A column or row being dragged over: where it would go.
  const cols_ = useReorder((id, target, after) => moveInView(s.treeDoc, db.id, view, cols, id, target, after));
  const overCol = cols_.over;
  const scroller = useRef<HTMLDivElement>(null);
  const [overRow, setOverRow] = useState<{ id: string; after: boolean } | null>(null);
  const half = (e: DragEvent, across: boolean) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); return across ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2; };
  const rowDrop = (r: Row) => ({
    onDragOver: (e: DragEvent) => { if (!e.dataTransfer?.types.includes(DRAG)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOverRow({ id: r.note.id, after: half(e, false) }); },
    onDragLeave: () => setOverRow(null),
    onDrop: (e: DragEvent) => {
      setOverRow(null);
      const id = e.dataTransfer?.getData(DRAG);
      if (!id || s.read.notes.get(id)?.parent !== db.id) return;
      e.preventDefault();
      if (view.sorts.length) { toast('This view is sorted: take the sort off to put rows in your own order.'); return; }
      placeRow(s.treeDoc, db.id, id, r.note.id, half(e, false));
    },
  });
  return (
    <section class="db" aria-label={title(db)}>
      {!bare && (
        <div class="db-head">
          {where && <span class="db-linked" title={`A link to a database in ${where}`}><PageIcon n={db} linked /></span>}
          <input class={`db-title${where ? ' fit' : ''}`} value={db.title} placeholder="Untitled database" aria-label="Database name"
            onInput={(e) => setNote(s.treeDoc, db.id, { title: e.currentTarget.value, updated: Date.now() })} />
          {where && <span class="pl-where db-where ell">in {where}</span>}
          <a class="db-open" href={notePath(db.id)} onClick={(e) => { e.preventDefault(); navigate(notePath(db.id)); }}>Open as a page</a>
          <button type="button" class="icon-btn" aria-label="Database actions" onClick={(e) => openMenu([
            { label: 'Open as a page', run: () => navigate(notePath(db.id)) },
            { label: 'Move to trash', icon: <Trash />, danger: true, run: () => trashNote(s, db) },
          ], e.currentTarget)}><Dots /></button>
        </div>
      )}
      <ViewBar s={s} db={db.id} view={view} setView={(id) => { setViewId(id); rememberView(db.id, id); }}
        onNew={() => { const id = newRow(s, db.id); if (view.kind === 'table') setFocus(id); else navigate(notePath(id)); }} />
      {view.kind === 'board' && <Board s={s} db={db} view={view} cols={cols} rows={rows} />}
      {view.kind === 'gallery' && <>
        <Gallery s={s} db={db} view={view} cols={cols} groups={groups} />
        <button type="button" class="db-new" onClick={() => navigate(notePath(newRow(s, db.id)))}><Plus size={14} /><span>New row</span></button>
      </>}
      {view.kind === 'calendar' && <CalendarView s={s} db={db} view={view} cols={cols} rows={rows} />}
      {view.kind === 'list' && <List s={s} db={db} view={view} cols={cols} groups={groups} add={() => navigate(notePath(newRow(s, db.id)))} />}
      {view.kind === 'table' && <>
      <div class="db-scroll" ref={scroller}>
        <table class="db-table" style={{ width: `${total}px` }}>
          <colgroup>
            <col style={{ width: `${wName}px` }} />
            {visible.map((c) => <col key={c.id} style={{ width: `${wOf(c)}px` }} />)}
            <col style={{ width: '34px' }} />
          </colgroup>
          <thead>
            <tr>
              <th class="db-name"><div class="db-h"><span class="col-ic"><Aa size={14} /></span><span class="col-lbl">Name</span></div>
                <Resizer width={wName} live={(w) => setDrag(w === null ? null : { col: '', w })} set={(w) => (w ? setNameWidth(s.treeDoc, db.id, w) : resetName())} /></th>
              {visible.map((c) => (
                <th key={c.id} data-col={c.id} data-slot={c.id} class={`${overCol?.id === c.id ? (overCol.after ? 'drop-after' : 'drop-before') : ''}${cols_.moving === c.id ? ' moving' : ''}`}
                  title="Drag to move the column" onPointerDown={(e) => cols_.grab(e, c.id, e.currentTarget, scroller.current)}>
                  <div class="db-h">
                    <button type="button" class="col-ic" title={TYPE_LABEL[c.type]} aria-label={`${TYPE_LABEL[c.type]} column options`} onClick={(e) => columnMenu(s, db.id, c, e.currentTarget, view)}><ColIcon col={c} /></button>
                    <input class="col-in" title={TYPE_LABEL[c.type]} value={c.name} placeholder={TYPE_LABEL[c.type]} aria-label={`Column name (${TYPE_LABEL[c.type]})`}
                      onInput={(e) => renameColumn(s.treeDoc, db.id, c, e.currentTarget.value)} />
                    <button type="button" class="icon-btn col-more" aria-label={`Column actions for ${c.name || TYPE_LABEL[c.type]}`} onClick={(e) => columnMenu(s, db.id, c, e.currentTarget, view)}><Dots size={14} /></button>
                  </div>
                  <Resizer width={wOf(c)} live={(w) => setDrag(w === null ? null : { col: c.id, w })} set={(w) => (w ? setColumnWidth(s.treeDoc, db.id, c, w) : setColumnWidth(s.treeDoc, db.id, c, small ? 130 : 160))} />
                </th>
              ))}
              <th class="db-add"><button type="button" class="icon-btn" aria-label="Add a column" title="Add a column" onClick={(e) => addColumnMenu(s, db.id, e.currentTarget)}><Plus size={14} /></button></th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => [
              g.label && <tr class="grp" key={`g:${g.key}`}><th colSpan={visible.length + 2} scope="colgroup"><span class="grp-lbl">{g.key && groupCol && (groupCol.type === 'choice' || groupCol.type === 'multi') ? <OptChip col={groupCol} id={g.key} /> : g.label}</span><span class="muted"> {g.rows.length}</span></th></tr>,
              ...g.rows.map((r) => (
              <tr key={r.note.id} class={overRow?.id === r.note.id ? (overRow.after ? 'drop-after' : 'drop-before') : undefined} {...rowDrop(r)}>
                <td class="db-name">
                  <div class="db-h">
                    <span class="row-grip" title="Drag to put it in another place, or onto a page in the sidebar to move it there" aria-hidden="true" {...dragProps(r.note.id)}><Grip size={12} /></span>
                    {r.note.icon && <span class="db-ic"><PageIcon n={r.note} size={14} /></span>}
                    <input class="cell-in" value={r.note.title} placeholder="Untitled" aria-label="Row name" autoFocus={focus === r.note.id}
                      onInput={(e) => setNote(s.treeDoc, r.note.id, { title: e.currentTarget.value.replace(/\n/g, ' '), updated: Date.now() })} />
                    <a class="row-open" aria-label={`Open ${title(r.note)}`} href={notePath(r.note.id)} draggable={false} onClick={(e) => { e.preventDefault(); navigate(notePath(r.note.id)); }}><span>Open</span><Chev size={14} /></a>
                  </div>
                </td>
                {visible.map((c) => <td key={c.id}><Cell s={s} db={db.id} col={c} row={r} /></td>)}
                <td class="db-add">
                  <button type="button" class="icon-btn row-more" aria-label={`More for ${title(r.note)}`} onClick={(e) => openMenu([
                    { label: 'Open as a page', run: () => navigate(notePath(r.note.id)) },
                    { label: 'Move into…', icon: <Move />, run: () => moveDialog(s, r.note) },
                    { label: 'Move to trash', icon: <Trash />, danger: true, run: () => trashNote(s, r.note) },
                  ], e.currentTarget)}><Dots size={14} /></button>
                </td>
              </tr>
            )),
            ])}
            {!shown && rows.length > 0 && <tr><td class="muted db-none" colSpan={visible.length + 2}>No rows match this view.</td></tr>}
          </tbody>
        </table>
      </div>
      <HBar of={scroller} />
      <button type="button" class="db-new" onClick={() => setFocus(newRow(s, db.id))}><Plus size={14} /><span>New row</span></button>
      </>}
    </section>
  );
}

/** A row's values, listed above its text on its own page: dragged into another order by their names, those hidden shown
 *  once the list is expanded (on this device, folds.ts). */
export function RowProps({ s, row }: { s: Session; row: Note }) {
  const db = s.read.notes.get(row.parent);
  const box = useRef<HTMLDivElement>(null);
  const [, redraw] = useState(0);
  const order = useReorder((id, target, after) => { if (db) moveProperty(s.treeDoc, db.id, id, target, after); }, true);
  if (!db) return null;
  const cols = columnsOf(s.treeDoc, db.id);
  const { shown, hidden } = propertiesOf(s.treeDoc, db.id, cols);
  const r = rowOf(s, db.id, cols, row.id) ?? { note: row, values: new Map<string, Value>() };
  const open = isFolded(propsKey(row.id));
  const prop = (c: Column) => {
    const grab = (e: PointerEvent) => { const el = e.currentTarget as HTMLElement; order.grab(e, c.id, el.closest<HTMLElement>('.prop')!, box.current!.closest<HTMLElement>('.wb-live, .main')); };
    const over = order.over?.id === c.id && order.moving !== c.id ? (order.over.after ? ' drop-after' : ' drop-before') : '';
    return (
      <div class={`prop${over}${order.moving === c.id ? ' moving' : ''}`} key={c.id} data-slot={c.id} data-name={colName(c)}>
        <dt>
          <span class="prop-grip" title="Drag to put it in another place" aria-hidden="true" onPointerDown={grab}><Grip size={12} /></span>
          <button type="button" class="prop-name" title={`${colName(c)} · ${TYPE_LABEL[c.type]}`} aria-label={`${colName(c)} (${TYPE_LABEL[c.type]}): rename, change type, hide, more`} onPointerDown={grab}
            onClick={(e) => { const at = e.currentTarget; openPopover((close) => <PropMenu db={db.id} colId={c.id} rowId={row.id} at={at} close={close} />, at); }}>
            <span class="prop-ic"><ColIcon col={c} /></span><span class="ell">{colName(c)}</span>
          </button>
        </dt>
        <dd><Cell s={s} db={db.id} col={c} row={r} full /></dd>
      </div>
    );
  };
  return (
    <div class="props" ref={box} data-slots>
      <dl>{shown.map(prop)}</dl>
      {hidden.length > 0 && <button type="button" class="prop-add prop-fold" aria-expanded={open} onClick={() => { setFolded(propsKey(row.id), !open); redraw((n) => n + 1); }}>
        <span class={`twisty${open ? ' open' : ''}`}><Chev size={12} /></span>
        <span>{open ? 'Hide' : hidden.length} {open ? hidden.length : 'more'} {hidden.length === 1 ? 'property' : 'properties'}</span>
      </button>}
      {open && hidden.length > 0 && <dl>{hidden.map(prop)}</dl>}
      <button type="button" class="prop-add" onClick={(e) => addColumnMenu(s, db.id, e.currentTarget)}><Plus size={14} /><span>Add a property</span></button>
    </div>
  );
}

/** A database or page drawn as a link in the text: its icon and name; a click opens it. */
/** A page named in a note's text (`host`): a page inside it, or a link to one elsewhere, which says where. */
export function PageChip({ s, id, host }: { s: Session; id: string; host?: string }) {
  useSession(); // redrawn when anything changes, also where it's drawn outside the page's own tree (the editor's nodes)
  const n = s.read.notes.get(id);
  const gone = !n || inTrash(s.read, id);
  const where = gone ? null : livesElsewhere(s.read, n, host);
  return (
    <a class={`pagelink${gone ? ' gone' : ''}`} href={notePath(id)} title={where ? `A link to a page in ${where}` : undefined}
      onClick={(e) => { e.preventDefault(); if (n) navigate(notePath(id)); }}>
      <PageIcon n={n} linked={!!where} />
      <span>{n ? title(n) : s.sync.status === 'connecting' ? '' : 'Deleted page'}{n && inTrash(s.read, id) ? ' (in the trash)' : ''}</span>
      {where && <span class="pl-where">in {where}</span>}
    </a>
  );
}

/** A database embedded in a note's text (`host`). */
export function Embed({ s, id, host }: { s: Session; id: string; host?: string }) {
  useSession();
  const n = s.read.notes.get(id);
  if (!n || inTrash(s.read, id)) return <p class="db-gone muted">{n ? `“${title(n)}” is in the trash.` : s.sync.status === 'connecting' ? '' : 'This database was deleted.'}</p>;
  return <DatabaseTable s={s} db={n} host={host} />;
}
