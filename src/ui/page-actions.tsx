// A note's ⋯ menu items for favourites, copies and templates, and the "New page" picker that offers the templates
// (N, /page and Add a page inside) once there are any.
import { useEffect, useRef, useState } from 'preact/hooks';
import { isRow } from '../lib/databases';
import { children, createNote, descendants, title, type Note } from '../lib/notes';
import { duplicate, fillFromTemplate, newNotesParent, pageTemplates, saveAsTemplate, setNewNotesParent, TEMPLATES } from '../lib/pages';
import { navigate, notePath } from '../lib/router';
import type { Session } from '../lib/session';
import { linkIn, newNote } from './actions';
import { Page } from './icons';
import { openDialog, toast, type Item } from './overlay';
import { Copy, CopyAll, Inbox, Stamp, Star } from './page-glyphs';
import { PageIcon } from './page-icon';
import { toggleFavourite } from './favourites';

const text = (s: Session) => (id: string) => s.sync.doc(id);

/** The items a note's ⋯ menu starts with. */
export function pageItems(s: Session, n: Note): Item[] {
  const fav: Item = { label: n.fav !== undefined ? 'Remove from favourites' : 'Add to favourites', icon: <Star filled={n.fav !== undefined} />, run: () => toggleFavourite(s, n) };
  if (n.kind === TEMPLATES || n.template) return [fav];
  const hasPages = children(s.read, n.id).some((k) => n.kind !== 'database' || children(s.read, k.id).length > 0);
  const copy = (inside: boolean) => {
    const id = duplicate(s.treeDoc, text(s), n.id, inside);
    if (!id) return;
    navigate(notePath(id));
    toast(`Made “${title(s.read.notes.get(id))}”`);
  };
  return [
    fav,
    { label: 'Duplicate', icon: <Copy />, run: () => copy(false) },
    ...(hasPages ? [{ label: 'Duplicate with pages inside', icon: <CopyAll />, run: () => copy(true) }] : []),
    ...(n.kind === 'whiteboard' || isRow(s.read, n) ? [] : [{
      label: 'New notes go here', icon: <Inbox />, on: newNotesParent(s.read) === n.id,
      run: () => {
        const on = newNotesParent(s.read) !== n.id;
        setNewNotesParent(s.treeDoc, n.id, on);
        toast(on ? `New notes now go in “${title(n)}”` : 'New notes now go at the top level');
      },
    }]),
    ...(isRow(s.read, n) ? [] : [{
      label: 'Save as a template', icon: <Stamp />,
      run: () => { saveAsTemplate(s.treeDoc, text(s), n.id); toast(`Saved “${title(n)}” as a template`); },
    }]),
  ];
}

/** A new note where New note puts them (the top level, unless a page was chosen). */
export const newNoteHere = (s: Session) => newPage(s, newNotesParent(s.read));

/** A new page inside `parent`: from a template, picked first, once there are any. */
export function newPage(s: Session, parent: string) {
  if (s.read.notes.get(parent)?.kind === 'database' || !pageTemplates(s.read).length) { newNote(s, parent); return; }
  openDialog((close) => <TemplatePicker s={s} close={close} pick={(tpl) => {
    close();
    if (!tpl) { newNote(s, parent); return; }
    const id = createNote(s.treeDoc, parent);
    linkIn(s, parent, id);
    fillFromTemplate(s.treeDoc, text(s), tpl, id);
    navigate(notePath(id));
  }} />);
}

/** A page just made with /page (and linked where it was typed): offers the templates, then opens it. */
export function openNewPage(s: Session, id: string) {
  if (!pageTemplates(s.read).length) { navigate(`${notePath(id)}?new`); return; }
  openDialog((close) => <TemplatePicker s={s} close={() => { close(); navigate(`${notePath(id)}?new`); }} pick={(tpl) => {
    close();
    if (tpl) fillFromTemplate(s.treeDoc, text(s), tpl, id);
    navigate(tpl ? notePath(id) : `${notePath(id)}?new`);
  }} />);
}

function TemplatePicker({ s, pick, close }: { s: Session; pick: (template: string) => void; close: () => void }) {
  const t = s.read;
  const list = pageTemplates(t);
  const [hi, setHi] = useState(0);
  const hiRef = useRef(0);
  hiRef.current = hi;
  const all = ['', ...list.map((n) => n.id)];
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setHi((hiRef.current + 1) % all.length); }
      if (e.key === 'ArrowUp') { e.preventDefault(); setHi((hiRef.current - 1 + all.length) % all.length); }
      if (e.key === 'Enter') { e.preventDefault(); pick(all[hiRef.current]); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [all.length]);
  return (
    <div class="tpl-pick">
      <h2 class="modal-title">New page</h2>
      <div class="tpl-list" role="listbox" aria-label="Templates">
        {all.map((id, i) => {
          const n = t.notes.get(id);
          const inside = id ? descendants(t, id).length - 1 : 0;
          return (
            <button type="button" role="option" aria-selected={i === hi} class={`menu-it${i === hi ? ' hi' : ''}`}
              onMouseEnter={() => setHi(i)} onClick={() => pick(id)}>
              <span class="menu-ic">{id ? <PageIcon n={n} /> : <Page size={14} />}</span>
              <span class="menu-lbl">{id ? title(n) : 'Empty page'}</span>
              {inside > 0 && <span class="menu-note">{inside === 1 ? '1 page inside' : `${inside} pages inside`}</span>}
            </button>
          );
        })}
      </div>
      <p class="tpl-hint">Templates are the pages in the Templates page. A note's ⋯ menu has <b>Save as a template</b>.</p>
      <div class="modal-foot"><button type="button" class="btn" onClick={close}>Cancel</button></div>
    </div>
  );
}

/** On the Templates page: what it's for. */
export function TemplatesBanner({ n }: { n: Note }) {
  if (n.kind !== TEMPLATES) return null;
  return <div class="banner tpl-banner"><span>The pages in here are templates: <b>New page</b> offers them, and starts a page as a copy of the one picked, with the pages inside it.</span></div>;
}
