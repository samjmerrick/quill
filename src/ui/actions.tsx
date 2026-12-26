// What can be done to notes, shared by the sidebar, the lists and a note's own menu.
import { useEffect, useRef, useState } from 'preact/hooks';
import { defaultTemplate, isRow as isRowOf, newEntry } from '../lib/databases';
import { ancestors, appendLink, CONTENT, byTitle, children, createNote, inTrash, readTree, setNote, title, within, type Note, type Tree } from '../lib/notes';
import { noteMarkdown } from '../lib/readable';
import { currentPath, navigate, notePath, parse } from '../lib/router';
import { SessionCtx, type Session } from '../lib/session';
import { useSpaces } from '../lib/spaces';
import { cantBeDatabase, cantBeWhiteboard, hasOwnText, toDatabase, toPage, toWhiteboard } from '../lib/convert';
import { forgetPlace } from '../lib/order';
import { TEMPLATES } from '../lib/pages';
import { Download, Lock, Move, Page, People, Restore, Table, Trash, Turn, Whiteboard as WhiteboardIcon, Wide } from './icons';
import { WHITEBOARD } from '../lib/whiteboard';
import { confirmThen, openDialog, openSubmenu, toast, type Item } from './overlay';
import { pageItems } from './page-actions';
import { backlinksItem } from './backlinks';
import { PageIcon } from './page-icon';
import { useSharedWith } from './workspaces';

/** A new row in a database: from its default entry template, if it has one. */
export const newRow = (s: Session, db: string, template = defaultTemplate(s.read, s.treeDoc, db)) => newEntry(s.treeDoc, db, template, (id) => s.sync.doc(id));

/** Links a page from the text of the page it's in (on a phone, that's how it's found). Not a database's rows, and not
 *  on a whiteboard, which gives it a card when it's opened (whiteboard.ts). */
export function linkIn(s: Session, parent: string, id: string, kind: 'page' | 'inline' = 'page') {
  const p = s.read.notes.get(parent);
  if (!p || p.kind === 'database' || p.kind === WHITEBOARD) return;
  appendLink(s.sync.doc(parent), kind, id);
}

/** A new note inside `parent` ('' for the top level), opened with its title ready to type. */
export function newNote(s: Session, parent: string, replace = false) {
  const id = s.read.notes.get(parent)?.kind === 'database' ? newRow(s, parent) : createNote(s.treeDoc, parent);
  linkIn(s, parent, id);
  navigate(`${notePath(id)}?new`, replace);
}

/** A database inside `parent`, as a table in its text or as a link to a page of its own. */
export function newDatabase(s: Session, parent: string, inline = true) {
  const id = createNote(s.treeDoc, parent, '', 'database');
  linkIn(s, parent, id, inline ? 'inline' : 'page');
  navigate(notePath(parent));
}

/** A whiteboard inside `parent` ('' for the top level), opened. */
export function newWhiteboard(s: Session, parent: string) {
  const id = createNote(s.treeDoc, parent, '', WHITEBOARD);
  linkIn(s, parent, id);
  navigate(`${notePath(id)}?new`);
}

export function trashNote(s: Session, n: Note) {
  setNote(s.treeDoc, n.id, { trashed: Date.now() });
  const inside = (s.read.kids.get(n.id) ?? []).some((k) => !k.trashed);
  toast(`Moved “${title(n)}”${inside ? (n.kind === 'database' ? ' and its rows' : ' and the pages in it') : ''} to the trash`, { label: 'Undo', run: () => setNote(s.treeDoc, n.id, { trashed: 0 }) });
}

/** Out of the trash. A note whose parent is in the trash too comes back at the top level. */
export function restore(s: Session, n: Note) {
  setNote(s.treeDoc, n.id, { trashed: 0, ...(n.parent && inTrash(s.read, n.parent) ? { parent: '' } : {}) });
}

export function purge(s: Session, n: Note) {
  const inside = (s.read.kids.get(n.id) ?? []).length > 0;
  confirmThen(
    'Delete for good?',
    `“${title(n)}”${inside ? ' and every page in it' : ''} will be deleted on every device. This can't be undone.`,
    'Delete',
    () => s.purge(n.id),
  );
}

export function emptyTrash(s: Session, top: Note[]) {
  confirmThen('Empty the trash?', "Everything in the trash will be deleted on every device. This can't be undone.", 'Empty trash', () => {
    for (const n of top) s.purge(n.id);
  });
}

export function download(s: Session, n: Note) {
  const md = `# ${title(n)}\n\n${noteMarkdown(n.id, s.sync.doc(n.id), s.treeDoc)}\n`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }));
  a.download = `${title(n).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Untitled'}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Whether `n` can go inside `parent`: not inside itself, and a database holds only pages (they become its rows). */
export function canMove(t: Tree, n: Note, parent: string) {
  const into = t.notes.get(parent);
  if (parent && within(t, parent, n.id)) return false;
  return !(into?.kind === 'database' && (n.kind === 'database' || n.kind === WHITEBOARD || n.kind === TEMPLATES || n.template));
}

/** Puts a note inside another ('' for the top level), unless that would put it inside itself. A page put in a
 *  database is one of its rows. */
export function moveTo(s: Session, n: Note, parent: string) {
  if (n.parent === parent || !canMove(readTree(s.treeDoc), n, parent)) return false;
  setNote(s.treeDoc, n.id, { parent });
  forgetPlace(s.treeDoc, n.id);
  // Linked from its new page, as a new page is, unless that already has a link (or it's a row).
  const into = parent ? s.read.notes.get(parent) : undefined;
  if (into && n.kind !== 'database' && !s.sync.doc(parent).getXmlFragment(CONTENT).toString().includes(n.id)) linkIn(s, parent, n.id);
  return true;
}

export function moveDialog(s: Session, n: Note) {
  openDialog((close) => <MoveDialog s={s} n={n} close={close} />);
}

/** The pages of one home `n` can go inside, in the order of the tree. */
function places(t: Tree, n: Note) {
  const rows: Array<{ p: Note; depth: number }> = [];
  const walk = (parent: string, depth: number) => {
    for (const p of [...children(t, parent)].sort(byTitle)) {
      if (p.id === n.id) continue; // never inside itself or its own pages
      if (p.kind === 'database') { if (canMove(t, n, p.id)) rows.push({ p, depth }); continue; } // a page put in a database is a row; its rows aren't listed
      rows.push({ p, depth });
      walk(p.id, depth + 1);
    }
  };
  walk('', 1);
  return rows;
}

/** The pages here, then those of the other homes: moving a page to a workspace is how it's shared. */
function MoveDialog({ s, n, close }: { s: Session; n: Note; close: () => void }) {
  const spaces = useSpaces();
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!matchMedia('(pointer: coarse)').matches) input.current?.focus(); }, []);
  // Templates stay with the notes they're for.
  const all = n.kind === TEMPLATES || n.template ? [] : [{ id: '', name: 'Private' }, ...spaces.joined];
  const homes = [
    { id: spaces.shown, name: all.find((w) => w.id === spaces.shown)?.name ?? '', at: s },
    ...all.flatMap((w) => { const at = spaces.get(w.id); return at && at !== s ? [{ id: w.id, name: w.name, at }] : []; }),
  ];
  const several = homes.length > 1;
  const shared = useSharedWith(several ? spaces.joined.filter((w) => w.id !== spaces.shown) : []);
  const needle = q.trim().toLowerCase();
  const lists = homes.map((h) => {
    const rows = places(h.at.read, n);
    return { ...h, rows: needle ? rows.filter((r) => title(r.p).toLowerCase().includes(needle)).map((r) => ({ ...r, depth: 0 })) : rows };
  });
  const pick = async (to: Session, name: string, parent: string) => {
    if (to === s) {
      moveTo(s, n, parent);
      close();
      toast(`Moved to ${parent ? title(s.read.notes.get(parent)) : 'the top level'}`);
      return;
    }
    setBusy(true);
    try {
      const open = parse(currentPath());
      const following = open.name === 'note' && within(s.read, open.id, n.id);
      const copy = await s.moveTo(to, n.id, parent);
      close();
      if (following) navigate(notePath(copy));
      toast(`Moved “${title(n)}” to ${name}`);
    } catch (e) {
      setBusy(false);
      toast((e as Error).message);
    }
  };
  return (
    <div class="move">
      <h2 class="modal-title">Move “{title(n)}” into…</h2>
      <input ref={input} class="field" placeholder="Find a page…" value={q} onInput={(e) => setQ(e.currentTarget.value)} aria-label="Find a page" />
      <div class="move-list" role="listbox">
        {lists.map(({ id, name, at, rows }) => (
          <SessionCtx.Provider key={id} value={at}>
            {several && (!needle || rows.length > 0) && <div class="move-home"><span class="ell">{name}{shared.has(id) ? ` · ${shared.get(id)}` : ''}</span></div>}
            {!needle && (
              <button type="button" class={`move-it${at === s && n.parent === '' ? ' cur' : ''}`} disabled={busy || (at === s && n.parent === '')} onClick={() => void pick(at, name, '')}>
                {several && (id ? <People size={15} /> : <Lock size={15} />)}<span class="ell">Top level{several ? ` of ${id ? name : 'your private notes'}` : ''}</span>
              </button>
            )}
            {rows.map(({ p, depth }) => {
              const cur = at === s && n.parent === p.id;
              return (
                <button type="button" key={p.id} class={`move-it${cur ? ' cur' : ''}`} disabled={busy || cur}
                  style={{ paddingLeft: `${10 + depth * 16}px` }} onClick={() => void pick(at, name, p.id)}>
                  {p.icon || p.kind === 'database' ? <PageIcon n={p} size={15} /> : <Page size={15} />}<span class="ell">{title(p)}</span>
                  {needle && ancestors(at.read, p.id).length > 0 && <span class="muted ell">{ancestors(at.read, p.id).map(title).join(' / ')}</span>}
                </button>
              );
            })}
          </SessionCtx.Provider>
        ))}
        {needle && !lists.some((l) => l.rows.length) && <p class="menu-empty">No page called that.</p>}
      </div>
      {several && <p class="move-hint">Moved to another workspace, its pages and files go with it, and the original goes to the trash here.</p>}
      <div class="modal-foot"><button type="button" class="btn" onClick={close}>Cancel</button></div>
    </div>
  );
}

/** A page becomes a database (its pages its rows), after saying what happens to its text if it has any. */
export function turnIntoDatabase(s: Session, n: Note) {
  const why = cantBeDatabase(s.read, n.id);
  if (why) { toast(why); return; }
  const was = n.kind;
  const back = () => was === WHITEBOARD ? toWhiteboard(s.treeDoc, (id) => s.sync.doc(id), n.id) : toPage(s.treeDoc, (id) => s.sync.doc(id), n.id);
  const go = () => { if (toDatabase(s.treeDoc, n.id)) toast(`“${title(n)}” is a database now${children(s.read, n.id).length ? ': its pages are its rows' : ''}`, { label: 'Undo', run: back }); };
  if (was !== WHITEBOARD && hasOwnText(s.sync.doc(n.id))) confirmThen('Turn into a database?', 'A database shows its rows, not text: this page’s text is kept, and shows again if you turn it back into a page.', 'Turn into database', go);
  else go();
}

export function turnIntoPage(s: Session, n: Note) {
  const was = n.kind;
  const gone = toPage(s.treeDoc, (id) => s.sync.doc(id), n.id);
  toast(`“${title(n)}” is a page now${gone.length ? `; its ${gone.length === 1 ? 'template is' : 'templates are'} in the trash` : ''}`,
    was === WHITEBOARD ? { label: 'Undo', run: () => toWhiteboard(s.treeDoc, (id) => s.sync.doc(id), n.id) } : undefined);
}

/** A page or database becomes a whiteboard (what's inside it its cards), after saying what happens to a page's text. */
export function turnIntoWhiteboard(s: Session, n: Note) {
  const why = cantBeWhiteboard(s.read, n.id);
  if (why) { toast(why); return; }
  const was = n.kind;
  const go = () => {
    const gone = toWhiteboard(s.treeDoc, (id) => s.sync.doc(id), n.id);
    if (!gone) return;
    const inside = children(s.read, n.id).length;
    toast(`“${title(n)}” is a whiteboard now${inside ? `: its ${was === 'database' ? 'rows' : 'pages'} are cards on it` : ''}${gone.length ? `; its ${gone.length === 1 ? 'template is' : 'templates are'} in the trash` : ''}`,
      gone.length ? undefined : { label: 'Undo', run: () => { toPage(s.treeDoc, (id) => s.sync.doc(id), n.id); if (was === 'database') toDatabase(s.treeDoc, n.id); } });
  };
  if (was !== 'database' && hasOwnText(s.sync.doc(n.id))) confirmThen('Turn into a whiteboard?', 'A whiteboard shows what’s on it, not text: this page’s text is kept, and shows again if you turn it back into a page.', 'Turn into whiteboard', go);
  else go();
}

/** Turn into ▸: the kinds a page, database or whiteboard can become (what can't, says why when picked). */
function turnItems(s: Session, n: Note): Item[] {
  const page: Item = { label: 'Page', icon: <Page />, run: () => turnIntoPage(s, n) };
  const db: Item = { label: 'Database', icon: <Table />, run: () => turnIntoDatabase(s, n) };
  const board: Item = { label: 'Whiteboard', icon: <WhiteboardIcon />, run: () => turnIntoWhiteboard(s, n) };
  if (n.kind === 'database') return [page, board];
  if (n.kind === WHITEBOARD) return [page, db];
  return n.kind === TEMPLATES || n.template || isRowOf(s.read, n) ? [] : [db, board];
}

/** A note's ⋯ menu. New pages, databases and whiteboards are made from the note itself (/ in its text, a board's tools,
 *  a database's New), not here. */
export function noteItems(s: Session, n: Note): Item[] {
  const turn = turnItems(s, n);
  return [
    ...pageItems(s, n),
    ...backlinksItem(s, n.id),
    ...(turn.length ? [{ label: 'Turn into', icon: <Turn />, more: true, run: () => openSubmenu(turn) }] : []),
    { label: 'Move into…', icon: <Move />, run: () => moveDialog(s, n), key: 'M' },
    ...(n.kind === 'database' || n.kind === WHITEBOARD ? [] : [{ label: 'Full width', icon: <Wide />, on: n.full, run: () => setNote(s.treeDoc, n.id, { full: !n.full }) }]),
    ...(n.kind === 'database' ? [] : [{ label: 'Download as Markdown', icon: <Download />, run: () => download(s, n) }]),
    { label: 'Move to trash', icon: <Trash />, danger: true, run: () => trashNote(s, n) },
  ];
}

export const trashedItems = (s: Session, n: Note): Item[] => [
  { label: 'Restore', icon: <Restore />, run: () => restore(s, n) },
  { label: 'Delete for good…', icon: <Trash />, danger: true, run: () => purge(s, n) },
];

/** How many pages are inside a note, for its row. */
export const pageCount = (t: Tree, id: string) => children(t, id).length;

// ---------- drag and drop (desktop) ----------

export const DRAG = 'application/x-quill';
/** Makes an element drag a note. Only Quill's own type is set, never the note's address: Chrome offers to open a
 *  dragged link in a split view at the window's edge. */
export const dragProps = (id: string) => ({
  draggable: true,
  onDragStart: (e: DragEvent) => {
    e.stopPropagation();
    const dt = e.dataTransfer!;
    dt.clearData();
    dt.setData(DRAG, id);
    dt.effectAllowed = 'move';
  },
});

/** Makes an element a place to drop notes into `parent` ('' for the top level). */
export function dropProps(s: Session, parent: string, over: (on: boolean) => void) {
  return {
    onDragOver: (e: DragEvent) => { if (e.dataTransfer?.types.includes(DRAG)) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'move'; over(true); } },
    onDragLeave: () => over(false),
    onDrop: (e: DragEvent) => {
      over(false);
      const id = e.dataTransfer?.getData(DRAG);
      if (!id) return;
      e.preventDefault();
      e.stopPropagation();
      const n = s.read.notes.get(id);
      if (n && moveTo(s, n, parent)) toast(`Moved “${title(n)}” to ${parent ? title(s.read.notes.get(parent)) : 'the top level'}`);
    },
  };
}
