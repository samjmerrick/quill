// The pages: a note (with the pages inside it), search and the trash. On a wide screen the sidebar
// (sidebar.tsx) sits beside them; on a phone each is a screen of its own.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { defaultTemplate, isRow, setDefaultTemplate } from '../lib/databases';
import { ancestors, appendLink, createNote, inTrash, linkMissing, watchLinks, search, setNote, title, trash, type Note } from '../lib/notes';
import { back, navigate, notePath } from '../lib/router';
import { useSession, type Session } from '../lib/session';
import { DatabaseTable, RowProps } from './database';
import { dragProps, dropProps, emptyTrash, noteItems, pageCount, purge, restore, trashedItems } from './actions';
import { NoteEditor } from './editor';
import { Cover } from './cover';
import { Back, Chev, Dots, Menu as MenuIcon, Search as SearchIcon, Trash } from './icons';
import { openMenu, toast } from './overlay';
import { SyncBadge } from './sync-badge';
import { FavStar } from './favourites';
import { openNewPage, TemplatesBanner } from './page-actions';
import { IconHead, PageIcon } from './page-icon';
import { WHITEBOARD } from '../lib/whiteboard';
import { Whiteboard } from './whiteboard';

export function when(ms: number) {
  if (!ms) return '';
  const d = Date.now() - ms;
  if (d < 60_000) return 'Just now';
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m ago`;
  const at = new Date(ms);
  const today = new Date();
  if (at.toDateString() === today.toDateString()) return at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (d < 6 * 86_400_000) return at.toLocaleDateString(undefined, { weekday: 'short' });
  return at.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(at.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
}

const first = (text: string) => text.split('\n').find((l) => l.trim())?.slice(0, 140) ?? '';
const pages = (n: number) => (n === 1 ? '1 page' : `${n} pages`);

/** The notes above this one, each a link (and a place to drop notes on a computer). */
function Crumbs({ s, id }: { s: Session; id: string }) {
  return (
    <nav class="crumbs" aria-label="Pages above this one">
      {ancestors(s.read, id).map((a, i) => <>{i > 0 && <Chev size={10} />}<Crumb s={s} id={a.id} label={<>{a.icon && <PageIcon n={a} size={12} />}{title(a)}</>} /></>)}
    </nav>
  );
}
function Crumb({ s, id, label }: { s: Session; id: string; label: ComponentChildren }) {
  const [over, setOver] = useState(false);
  return <a href={notePath(id)} class={`crumb ell${over ? ' drop' : ''}`} onClick={(e) => { e.preventDefault(); navigate(notePath(id)); }} {...dropProps(s, id, setOver)}>{label}</a>;
}

export function NoteRow({ s, n, trashed }: { s: Session; n: Note; trashed?: boolean }) {
  const [over, setOver] = useState(false);
  const text = first(s.text(n.id));
  const count = pageCount(s.read, n.id);
  const rows = n.kind === 'database' ? (s.read.kids.get(n.id) ?? []).filter((k) => !k.trashed && !k.template).length : 0;
  return (
    <div class={`row${over ? ' drop' : ''}`} role="listitem" {...(trashed ? {} : { ...dragProps(n.id), ...dropProps(s, n.id, setOver) })}>
      <a href={notePath(n.id)} class="row-main" draggable={false} onClick={(e) => { e.preventDefault(); navigate(notePath(n.id)); }}>
        <span class="row-title ell">{title(n)}</span>
        <span class="row-sub ell">{n.kind === 'database' ? `Database · ${rows === 1 ? '1 row' : `${rows} rows`}` : text || (count ? '' : <span class="muted">No text</span>)}{count > 0 && <span class="row-pages">{text ? ' · ' : ''}{pages(count)}</span>}</span>
      </a>
      <span class="row-when">{when(trashed ? n.trashed : n.updated)}</span>
      <button type="button" class="icon-btn row-more" aria-label={`More for ${title(n)}`}
        onClick={(e) => openMenu(trashed ? trashedItems(s, n) : noteItems(s, n), e.currentTarget)}><Dots /></button>
    </div>
  );
}

/** The top bar of a page on a phone: the menu or back, a title and buttons. */
function Bar({ title: name, backTo, menu, children: acts }: { title?: string; backTo?: string; menu?: () => void; children?: ComponentChildren }) {
  return (
    <header class="bar">
      {menu
        ? <button type="button" class="icon-btn" aria-label="Menu" onClick={menu}><MenuIcon size={18} /></button>
        : backTo !== undefined
          ? <button type="button" class="icon-btn" aria-label="Back" onClick={() => back(backTo)}><Back /></button>
          : <span class="bar-pad" />}
      <span class="bar-title ell">{name}</span>
      <div class="bar-acts">{acts}</div>
    </header>
  );
}

function Missing({ s }: { s: Session }) {
  return (
    <div class="page"><div class="empty">
      <p>{s.sync.status === 'connecting' ? 'Fetching…' : "This note isn't here. It may have been deleted on another device."}</p>
    </div></div>
  );
}

/** Everything inside a page is linked from its text (once caught up with the other devices), and taking a page's
 *  link out of the text moves the page to the trash, with Undo. Not a database or a whiteboard, which have no text. */
export function useLinkedPages(s: Session, n: Note | undefined) {
  const id = n?.id ?? '';
  const t = s.read;
  const texty = !!n && n.kind !== 'database' && n.kind !== WHITEBOARD;
  const caught = s.sync.status !== 'connecting';
  useEffect(() => { if (texty && caught) linkMissing(s.read, s.sync.doc(id), id); }, [id, texty, caught, t.kids.get(id)?.length]);
  useEffect(() => {
    if (!texty) return;
    return watchLinks(s.sync.doc(id), s.treeDoc, id, (gone) => {
      const names = gone.map((g) => title(s.read.notes.get(g)));
      toast(gone.length === 1 ? `Moved “${names[0]}” to the trash` : `Moved ${gone.length} pages to the trash`, {
        label: 'Undo',
        run: () => { for (const g of gone) { setNote(s.treeDoc, g, { trashed: 0 }); appendLink(s.sync.doc(id), 'page', g); } },
      });
    });
  }, [id, texty]);
}

export function NoteView({ id, wide, menu }: { id: string; wide: boolean; menu: () => void }) {
  const s = useSession();
  const t = s.read;
  const n = t.notes.get(id);
  const fresh = location.search.includes('new');
  const titleEl = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (fresh) { titleEl.current?.focus(); history.replaceState(null, '', location.pathname); }
  }, [id]);
  useEffect(() => { // the title grows to fit
    const el = titleEl.current;
    if (el) { el.style.height = '0'; el.style.height = `${el.scrollHeight}px`; }
  });
  useLinkedPages(s, n);
  if (!n) return <Missing s={s} />;
  const trashed = inTrash(t, id);
  const isDb = n.kind === 'database';
  const isBoard = n.kind === WHITEBOARD;
  const focusText = () => (document.querySelector('.note-pm') as HTMLElement | null)?.focus();
  return (
    <div class={`page note${isDb ? ' dbpage' : ''}${isBoard ? ' wbpage' : ''}${n.full ? ' full' : ''}`}>
      {!wide ? (
        <Bar backTo={n.parent ? notePath(n.parent) : undefined} menu={n.parent ? undefined : menu}>
          <SyncBadge s={s} />
          {!trashed && <FavStar s={s} n={n} />}
          <button type="button" class="icon-btn" aria-label="Note actions" onClick={(e) => openMenu(noteItems(s, n), e.currentTarget)}><Dots size={18} /></button>
        </Bar>
      ) : (
        <header class="note-top">
          <Crumbs s={s} id={id} />
          <span class="note-when muted">Edited {when(n.updated).toLowerCase()}</span>
          {!trashed && <FavStar s={s} n={n} />}
          <button type="button" class="icon-btn" aria-label="Note actions" onClick={(e) => openMenu(noteItems(s, n), e.currentTarget)}><Dots /></button>
        </header>
      )}
      {trashed && (
        <div class="banner">
          <span>This {isDb ? 'database' : isBoard ? 'whiteboard' : n.template ? 'template' : isRow(t, n) ? 'row' : 'note'} is in the trash.</span>
          {n.trashed > 0 && <button type="button" class="btn sm" onClick={() => restore(s, n)}>Restore</button>}
          {n.trashed > 0 && <button type="button" class="btn sm danger" onClick={() => purge(s, n)}>Delete for good</button>}
        </div>
      )}
      {isBoard && <Whiteboard key={id} s={s} n={n} />}
      {!isBoard && <>
      <TemplatesBanner n={n} />
      {n.template && !trashed && (
        <div class="banner tpl-banner">
          <span>This is a template in {title(t.notes.get(n.parent))}. New entries made from it start with its values and its text; it isn't shown in the database.</span>
          {defaultTemplate(t, s.treeDoc, n.parent) === id
            ? <span class="muted tpl-def">Used for new entries</span>
            : <button type="button" class="btn sm" onClick={() => setDefaultTemplate(s.treeDoc, n.parent, id)}>Use for new entries</button>}
        </div>
      )}
      {!isDb && <Cover s={s} id={id} />}
      <div class="note-body">
        {!wide && n.parent && (
          <div class="crumb-row">
            <button type="button" class="icon-btn" aria-label="Menu" onClick={menu}><MenuIcon size={18} /></button>
            <Crumbs s={s} id={id} />
          </div>
        )}
        <IconHead s={s} n={n} cover={!isDb && !trashed} />
        <textarea ref={titleEl} class="note-title" rows={1} placeholder={isDb ? 'Untitled database' : n.template ? 'Untitled template' : 'Untitled'} value={n.title} aria-label="Title"
          onInput={(e) => setNote(s.treeDoc, id, { title: e.currentTarget.value.replace(/\n/g, ' '), updated: Date.now() })}
          onKeyDown={(e) => { if (!isDb && (e.key === 'Enter' || (e.key === 'ArrowDown' && e.currentTarget.selectionStart === e.currentTarget.value.length))) { e.preventDefault(); focusText(); } }} />
        {isRow(t, n) && <RowProps s={s} row={n} />}
        {isDb && <DatabaseTable s={s} db={n} bare />}
        {!isDb && <NoteEditor key={id} doc={s.sync.doc(id)} note={id} placeholder="Write something, or type / for headings, pages, databases and more…"
          onMake={(kind) => {
            const made = createNote(s.treeDoc, id, '', kind === 'page' ? '' : kind === 'whiteboard' ? WHITEBOARD : 'database');
            if (kind === 'page') openNewPage(s, made);
            if (kind === 'whiteboard') navigate(`${notePath(made)}?new`);
            return made;
          }} />}
      </div>
      </>}
    </div>
  );
}

export function SearchView({ wide, query, setQuery }: { wide: boolean; query: string; setQuery: (q: string) => void }) {
  const s = useSession();
  const t = s.read;
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  const hits = search(t, (id) => s.text(id), query);
  return (
    <div class="page">
      {!wide && <Bar backTo="/" title="Search" />}
      <div class="page-body">
        <div class="search-field">
          <SearchIcon />
          <input ref={input} type="search" placeholder="Search notes" value={query} onInput={(e) => setQuery(e.currentTarget.value)}
            aria-label="Search notes" enterKeyHint="search"
            onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) navigate(notePath(hits[0].note.id)); }} />
        </div>
        <div class="rows" role="list">
          {hits.map((h) => {
            const above = ancestors(t, h.note.id);
            return (
              <div class="row hit" role="listitem" key={h.note.id}>
                <a href={notePath(h.note.id)} class="row-main" onClick={(e) => { e.preventDefault(); navigate(notePath(h.note.id)); }}>
                  <span class="row-title ell"><PageIcon n={h.note} size={13} /> {title(h.note)}{above.length > 0 && <span class="row-in"> · {above.map(title).join(' / ')}</span>}</span>
                  <span class="row-sub">
                    {h.at >= 0 ? <>{h.snippet.slice(0, h.at)}<mark>{h.snippet.slice(h.at, h.at + h.len)}</mark>{h.snippet.slice(h.at + h.len)}</> : h.snippet}
                  </span>
                </a>
                <span class="row-when">{when(h.note.updated)}</span>
              </div>
            );
          })}
        </div>
        {query.trim() && !hits.length && <div class="empty"><p>No notes match “{query.trim()}”.</p></div>}
      </div>
    </div>
  );
}

export function TrashView({ wide }: { wide: boolean }) {
  const s = useSession();
  const top = trash(s.read);
  return (
    <div class="page">
      {!wide && <Bar backTo="/" title="Trash" />}
      <div class="page-body">
        <div class="page-head">
          {wide && <h1 class="page-title">Trash</h1>}
          {top.length > 0 && <button type="button" class="btn danger" onClick={() => emptyTrash(s, top)}><Trash /> Empty trash</button>}
        </div>
        <div class="rows" role="list">
          {top.map((n) => <NoteRow s={s} n={n} key={n.id} trashed />)}
        </div>
        {!top.length && <div class="empty"><p>The trash is empty.</p></div>}
      </div>
    </div>
  );
}
