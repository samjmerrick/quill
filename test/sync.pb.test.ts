// Two or three "devices" (each its own PocketBase client and IndexedDB) syncing through a real PocketBase with Quill's
// migrations. Run with `npm run test:sync`.
import { EventSource } from 'eventsource';
import { IDBFactory } from 'fake-indexeddb';
import PocketBase from 'pocketbase';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  addColumn, addOption, addRelation, addTemplate, changeType, columnsOf, defaultTemplate, hideProperty, moveColumn, moveProperty, newEntry, propertiesOf, placeRow, rowsOf, setDefaultTemplate, setOption, setValue, show, templatesOf, toggleLink, toggleOption,
} from '../src/lib/databases';
import { appendLink, children, copyText, CONTENT, createNote, notesOf, noteText, purgeNote, readTree, search, setNote, TREE } from '../src/lib/notes';
import { backlinks, refsOf } from '../src/lib/backlinks';
import { addFavourite, duplicate, favourites, moveFavourite, removeFavourite, setIcon } from '../src/lib/pages';
import { addView, calendarColumn, hideGroups, lanes, moveCard, moveToDay, NAME, placeByDay, saveView, viewIn, viewsOf } from '../src/lib/views';
import { noteOpened, RECENTS, recents } from '../src/lib/recents';
import { openStore } from '../src/lib/store';
import { Files, openFileStore, usedBy, usedFiles, usedInText } from '../src/lib/files';
import { FORMAT, Sync, type SyncOptions } from '../src/lib/sync';
import { getSchema } from '@tiptap/core';
import { prosemirrorJSONToYXmlFragment } from '@tiptap/y-tiptap';
import { noteMarkdown, toMarkdown } from '../src/lib/readable';
import { richExtensions } from '../src/lib/rich';
import { addCard, addItem, moveItems, readBoard, richOf, setItem, WHITEBOARD } from '../src/lib/whiteboard';
import { Accounts, SignedOut } from '../src/agent/accounts';
import { bringImages } from '../src/agent/images';
import { call } from '../src/agent/call';
import { run, ToolError } from '../src/agent/tools';
import { asAdmin, cookieFor, jar, person, QUILL, signedIn, tokenOf } from './quill';
import { accept, createWorkspace, deleteWorkspace, invite, readMembers, readWorkspaces, removeMember, renameWorkspace, watchWorkspaces } from '../src/lib/workspaces';

(globalThis as { EventSource?: unknown }).EventSource = EventSource;
let n = 0;

const running: Array<{ stop: () => Promise<void> }> = [];
afterEach(async () => { for (const s of running.splice(0)) await s.stop().catch(() => {}); });

/** A device signed in as `email`, with its own storage (pass one to reopen it, as after a restart). */
async function device(email: string, idb = new IDBFactory(), opts: Partial<SyncOptions> = {}, start = true, shared?: PocketBase) {
  const pb = shared ?? await signedIn(email);
  const sync = new Sync(pb, await openStore('quill-test', idb), { owner: pb.authStore.record!.id, client: `c${n++}`, sendDelayMs: 20, saveDelayMs: 10, ...opts });
  await sync.open();
  if (start) await sync.start();
  running.push(sync);
  const files = new Files(pb, await openFileStore('quill-test-files', idb), { owner: pb.authStore.record!.id, ...(opts.workspace ? { workspace: opts.workspace } : {}), ...(opts.online ? { online: opts.online } : {}) });
  await files.open();
  running.push(files);
  return { sync, idb, pb, files };
}

async function until(what: string, ok: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}
const text = (s: Sync, key: string) => s.doc(key).getText('t').toString();
/** For reading PocketBase directly, as this build does. */
const H = { headers: { 'X-Quill-Format': FORMAT } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('sync', () => {
  it('shows typing on another device within a couple of seconds', async () => {
    const email = await person();
    const a = await device(email);
    const b = await device(email);
    const tree = a.sync.doc(TREE);
    const parent = createNote(tree, '', 'Work');
    const id = createNote(tree, parent, 'Plans');
    a.sync.doc(id).getText('t').insert(0, 'Hello');
    const t0 = Date.now();
    await until('the note on b', () => text(b.sync, id) === 'Hello', 2000);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(readTree(b.sync.doc(TREE)).notes.get(id)).toMatchObject({ title: 'Plans', parent });
    a.sync.doc(id).getText('t').insert(5, ', world');
    await until('more typing on b', () => text(b.sync, id) === 'Hello, world', 2000);
  });

  it('keeps edits made offline and merges them with edits made elsewhere meanwhile', async () => {
    const email = await person();
    const a = await device(email);
    const b = await device(email);
    const id = createNote(a.sync.doc(TREE), '', 'Shared');
    a.sync.doc(id).getText('t').insert(0, 'middle');
    await until('b has the note', () => text(b.sync, id) === 'middle');

    // b loses signal: it is closed, then reopened offline from what it kept, and edited there.
    const idb = b.idb;
    await b.sync.stop();
    let online = false;
    const off = await device(email, idb, { online: () => online });
    expect(text(off.sync, id)).toBe('middle');
    off.sync.doc(id).getText('t').insert(6, ' end');
    setNote(off.sync.doc(TREE), id, { title: 'Renamed offline' });
    const offNote = createNote(off.sync.doc(TREE), '', 'Written on the train');
    off.sync.doc(offNote).getText('t').insert(0, 'no signal');
    await off.sync.saveNow();
    expect(off.sync.status).toBe('offline');

    // Meanwhile a edits the same note.
    a.sync.doc(id).getText('t').insert(0, 'start ');
    await until('a sent its edit', () => !a.sync.unsent);

    // The app is closed while still offline, and opened again once there's signal.
    await off.sync.stop();
    online = true;
    const back = await device(email, idb);
    await until('both edits on the returning device', () => text(back.sync, id) === 'start middle end');
    await until('both edits on a', () => text(a.sync, id) === 'start middle end');
    await until('the offline note on a', () => text(a.sync, offNote) === 'no signal');
    await until('the rename on a', () => readTree(a.sync.doc(TREE)).notes.get(id)?.title === 'Renamed offline'); // the tree is its own document, so it can arrive after the text
  });

  it('keeps database rows and values from two devices, one of them offline, and shows them live', async () => {
    const email = await person();
    const a = await device(email);
    const b = await device(email);
    const tree = (d: { sync: Sync }) => d.sync.doc(TREE);
    const db = createNote(tree(a), '', 'Books', 'database');
    const tags = addColumn(tree(a), db, 'multi', 'Tags');
    const x = addOption(tree(a), db, tags, 'x');
    const y = addOption(tree(a), db, tags, 'y');
    const pages = addColumn(tree(a), db, 'number', 'Pages');
    const row = createNote(tree(a), db, 'Dune');
    await until('b has the row', () => rowsOf(readTree(tree(b)), tree(b), db, columnsOf(tree(b), db)).length === 1);

    // b goes offline and works; a works meanwhile.
    const idb = b.idb;
    await b.sync.stop();
    let online = false;
    const off = await device(email, idb, { online: () => online });
    const colsOff = columnsOf(tree(off), db);
    toggleOption(tree(off), row, tags, y, true);
    setValue(tree(off), row, colsOff.find((c) => c.id === pages)!, 412);
    const rowOff = createNote(tree(off), db, 'Written offline');
    off.sync.doc(rowOff).getText('t').insert(0, 'row text');
    await off.sync.saveNow();
    toggleOption(tree(a), row, tags, x, true);
    const rowA = createNote(tree(a), db, 'From a');
    await until('a sent', () => !a.sync.unsent);

    await off.sync.stop();
    online = true;
    const back = await device(email, idb);
    for (const d of [a, back]) {
      await until('every row and value on both', () => {
        const cols = columnsOf(tree(d), db);
        const rows = rowsOf(readTree(tree(d)), tree(d), db, cols);
        return rows.length === 3 && rows.find((r) => r.note.id === row)?.values.get(tags)?.toString() === [x, y].toString()
          && rows.find((r) => r.note.id === row)?.values.get(pages) === 412 && text(d.sync, rowOff) === 'row text' && rows.some((r) => r.note.id === rowA);
      }, 5000);
    }
  });

  it('keeps relation links made from both sides on two devices, one of them offline, with both sides agreeing', async () => {
    const email = await person();
    const a = await device(email);
    const b = await device(email);
    const tree = (d: { sync: Sync }) => d.sync.doc(TREE);
    const books = createNote(tree(a), '', 'Books', 'database');
    const meetings = createNote(tree(a), '', 'Meetings', 'database');
    const club = addRelation(tree(a), books, meetings, 'Book club', 'Books');
    const back = columnsOf(tree(a), meetings).find((c) => c.type === 'relation')!.id;
    const [overstory, piranesi] = ['The Overstory', 'Piranesi'].map((n) => createNote(tree(a), books, n));
    const [jan, nov, dec] = ['Jan', 'Nov', 'Dec'].map((n) => createNote(tree(a), meetings, n));
    const col = (d: { sync: Sync }, db: string, id: string) => columnsOf(tree(d), db).find((c) => c.id === id)!;
    toggleLink(tree(a), piranesi, col(a, books, club), nov, true);
    await until('b has the relation and link', () => columnsOf(tree(b), meetings).some((c) => c.id === back) && rowsOf(readTree(tree(b)), tree(b), books, columnsOf(tree(b), books)).some((r) => r.values.has(club)));

    // b goes offline: links from the meetings' side and unlinks one; a links from the books' side meanwhile.
    const idb = b.idb;
    await b.sync.stop();
    let online = false;
    const off = await device(email, idb, { online: () => online });
    toggleLink(tree(off), jan, col(off, meetings, back), overstory, true);
    toggleLink(tree(off), nov, col(off, meetings, back), piranesi, false);
    await off.sync.saveNow();
    toggleLink(tree(a), piranesi, col(a, books, club), dec, true);
    toggleLink(tree(a), overstory, col(a, books, club), nov, true);
    await until('a sent', () => !a.sync.unsent);

    await off.sync.stop();
    online = true;
    const backOn = await device(email, idb);
    const want = [`${overstory}>${jan}`, `${overstory}>${nov}`, `${piranesi}>${dec}`].sort();
    for (const d of [a, backOn]) {
      const pairs = () => {
        const t = readTree(tree(d));
        const fwd = rowsOf(t, tree(d), books, columnsOf(tree(d), books)).flatMap((r) => ((r.values.get(club) as string[]) ?? []).map((m) => `${r.note.id}>${m}`)).sort();
        const rev = rowsOf(t, tree(d), meetings, columnsOf(tree(d), meetings)).flatMap((r) => ((r.values.get(back) as string[]) ?? []).map((x) => `${x}>${r.note.id}`)).sort();
        return { fwd, rev };
      };
      await until('every link on both devices, the same from both sides', () => JSON.stringify(pairs().fwd) === JSON.stringify(want) && JSON.stringify(pairs().rev) === JSON.stringify(want), 5000);
    }
  });

  it('keeps edits to an entry template from two devices, one of them offline, and entries made from it copy what it had', async () => {
    const email = await person();
    const a = await device(email);
    const b = await device(email);
    const tree = (d: { sync: Sync }) => d.sync.doc(TREE);
    const para = (doc: Y.Doc, text: string) => { const p = new Y.XmlElement('paragraph'); p.insert(0, [new Y.XmlText(text)]); doc.getXmlFragment(CONTENT).push([p]); };
    const books = createNote(tree(a), '', 'Books', 'database');
    const pages = addColumn(tree(a), books, 'number', 'Pages');
    const status = addColumn(tree(a), books, 'text', 'Status');
    const col = (d: { sync: Sync }, id: string) => columnsOf(tree(d), books).find((c) => c.id === id)!;
    const tpl = addTemplate(tree(a), books, 'Book I am starting');
    setValue(tree(a), tpl, col(a, pages), 300);
    para(a.sync.doc(tpl), 'Why I picked it:');
    createNote(tree(a), books, 'A row');
    await until('b has the template', () => noteText(b.sync.doc(tpl)) === 'Why I picked it:' && templatesOf(readTree(tree(b)), books).length === 1);

    const idb = b.idb;
    await b.sync.stop();
    let online = false;
    const off = await device(email, idb, { online: () => online });
    // Offline: the template gets more text and a value, and an entry is made from it.
    para(off.sync.doc(tpl), 'First impressions:');
    setValue(tree(off), tpl, col(off, status), 'Starting');
    const made = newEntry(tree(off), books, tpl, (id) => off.sync.doc(id));
    await off.sync.saveNow();
    // Meanwhile: the template is renamed, changed and made the default.
    setNote(tree(a), tpl, { title: 'Starting a book' });
    setValue(tree(a), tpl, col(a, pages), 320);
    para(a.sync.doc(tpl), 'Who recommended it:');
    setDefaultTemplate(tree(a), books, tpl);
    await until('a sent', () => !a.sync.unsent);

    await off.sync.stop();
    online = true;
    const backOn = await device(email, idb);
    for (const d of [a, backOn]) {
      await until('both edits to the template, and the entry, on both devices', () => {
        const t = readTree(tree(d));
        const tx = noteText(d.sync.doc(tpl));
        const entry = rowsOf(t, tree(d), books, columnsOf(tree(d), books)).find((r) => r.note.id === made);
        return t.notes.get(tpl)?.title === 'Starting a book' && tx.includes('First impressions:') && tx.includes('Who recommended it:')
          && entry?.values.get(pages) === 300 && entry?.values.get(status) === 'Starting'
          && noteText(d.sync.doc(made)) === 'Why I picked it:\nFirst impressions:' && defaultTemplate(t, tree(d), books) === tpl;
      }, 5000);
      const t = readTree(tree(d));
      // The template stays out of the rows and search; the entry is a row like any other.
      const ids = rowsOf(t, tree(d), books, []).map((r) => r.note.id);
      expect(ids).toHaveLength(2);
      expect(ids).toContain(made);
      expect(ids).not.toContain(tpl);
      expect(search(t, (id) => noteText(d.sync.doc(id)), 'recommended')).toEqual([]);
    }
  });

  it('keeps views of a database made on two devices, one of them offline, each with its own settings', async () => {
    const email = await person();
    const a = await device(email);
    const b = await device(email);
    const tree = (d: { sync: Sync }) => d.sync.doc(TREE);
    const db = createNote(tree(a), '', 'Tasks', 'database');
    const done = addColumn(tree(a), db, 'checkbox', 'Done');
    createNote(tree(a), db, 'One');
    await until('b has the database', () => columnsOf(tree(b), db).length === 1);

    const idb = b.idb;
    await b.sync.stop();
    let online = false;
    const off = await device(email, idb, { online: () => online });
    const offId = addView(tree(off), db, 'Offline');
    saveView(tree(off), db, { ...viewIn(viewsOf(tree(off), db), offId), sorts: [{ c: NAME, d: true }] });
    await off.sync.saveNow();
    const onId = addView(tree(a), db, 'Open');
    saveView(tree(a), db, { ...viewIn(viewsOf(tree(a), db), onId), filters: [{ c: done, op: 'unchecked', v: '' }], group: done });
    await until('a sent', () => !a.sync.unsent);

    await off.sync.stop();
    online = true;
    const back = await device(email, idb);
    for (const d of [a, back]) {
      await until('both views on both devices', () => viewsOf(tree(d), db).length === 2, 5000);
      const vs = viewsOf(tree(d), db);
      expect(viewIn(vs, offId)).toMatchObject({ name: 'Offline', filters: [], sorts: [{ c: NAME, d: true }], group: '' });
      expect(viewIn(vs, onId)).toMatchObject({ name: 'Open', filters: [{ c: done, op: 'unchecked' }], sorts: [], group: done });
      expect(rowsOf(readTree(tree(d)), tree(d), db, columnsOf(tree(d), db))).toHaveLength(1);
    }
  });

  it('keeps cards moved between board columns on two devices, one of them offline, and shows a move live', async () => {
    const email = await person();
    const a = await device(email);
    const b = await device(email);
    const tree = (d: { sync: Sync }) => d.sync.doc(TREE);
    const db = createNote(tree(a), '', 'Tasks', 'database');
    const status = addColumn(tree(a), db, 'choice', 'Status');
    const todo = addOption(tree(a), db, status, 'To do');
    const doing = addOption(tree(a), db, status, 'Doing');
    const done = addOption(tree(a), db, status, 'Done');
    const one = createNote(tree(a), db, 'One');
    const two = createNote(tree(a), db, 'Two');
    const col = () => columnsOf(tree(a), db)[0];
    setValue(tree(a), one, col(), todo);
    setValue(tree(a), two, col(), todo);
    await until('b has the rows', () => rowsOf(readTree(tree(b)), tree(b), db, columnsOf(tree(b), db)).length === 2);

    const idb = b.idb;
    await b.sync.stop();
    let online = false;
    const off = await device(email, idb, { online: () => online });
    const ocol = columnsOf(tree(off), db)[0];
    // A board view made offline, and a card dragged there; meanwhile another card is dragged on a.
    const viewId = addView(tree(off), db, 'Board');
    saveView(tree(off), db, { ...viewIn(viewsOf(tree(off), db), viewId), kind: 'board', by: status, fields: [status] });
    hideGroups(tree(off), db, viewIn(viewsOf(tree(off), db), viewId), status, [''], true); // and No value hidden in it
    moveCard(tree(off), one, ocol, doing);
    await off.sync.saveNow();
    moveCard(tree(a), two, col(), done);
    await until('a sent', () => !a.sync.unsent);
    await off.sync.stop();
    online = true;
    const back = await device(email, idb);

    for (const d of [a, back]) {
      const t = tree(d);
      await until('both moves and the board view on both devices', () => {
        const c = columnsOf(t, db)[0];
        const l = lanes(rowsOf(readTree(t), t, db, [c]), c, viewIn(viewsOf(t, db), viewId), [c]);
        return l.find((x) => x.key === doing)?.rows.length === 1 && l.find((x) => x.key === done)?.rows.length === 1;
      }, 5000);
      expect(viewIn(viewsOf(t, db), viewId)).toMatchObject({ kind: 'board', by: status, fields: [status], off: { [status]: [''] } });
      const c = columnsOf(t, db)[0];
      expect(lanes(rowsOf(readTree(t), t, db, [c]), c, viewIn(viewsOf(t, db), viewId), [c]).map((l) => [l.label, l.rows.map((r) => r.note.title)]))
        .toEqual([['To do', []], ['Doing', ['One']], ['Done', ['Two']], ['No value', []]]);
    }
    // Live: a drag on one device moves the card on the other.
    moveCard(tree(a), one, col(), '');
    await until('the card shows in No value on the other device', () => {
      const t = tree(back);
      const c = columnsOf(t, db)[0];
      return lanes(rowsOf(readTree(t), t, db, [c]), c, viewIn(viewsOf(t, db), viewId), [c]).find((l) => l.key === '')?.rows.length === 1;
    });
  });

  it('keeps calendar entries moved to other days on two devices, one of them offline, and the calendar view', async () => {
    const email = await person();
    const a = await device(email);
    const b = await device(email);
    const tree = (d: { sync: Sync }) => d.sync.doc(TREE);
    const db = createNote(tree(a), '', 'Meetings', 'database');
    addColumn(tree(a), db, 'date', 'Date');
    const due = addColumn(tree(a), db, 'date', 'Due');
    const one = createNote(tree(a), db, 'One');
    const two = createNote(tree(a), db, 'Two');
    const rows = (t: ReturnType<typeof tree>) => rowsOf(readTree(t), t, db, columnsOf(t, db));
    const row = (t: ReturnType<typeof tree>, id: string) => rows(t).find((r) => r.note.id === id)!;
    const dueCol = (t: ReturnType<typeof tree>) => columnsOf(t, db).find((c) => c.id === due)!;
    setValue(tree(a), one, dueCol(tree(a)), '2026-12-03');
    setValue(tree(a), two, dueCol(tree(a)), '2026-12-04');
    await until('b has the dates', () => rows(tree(b)).filter((r) => r.values.has(due)).length === 2);

    const idb = b.idb;
    await b.sync.stop();
    let online = false;
    const off = await device(email, idb, { online: () => online });
    // A calendar by Due made offline, and an entry dragged to another day there; meanwhile the other is dragged on a.
    const viewId = addView(tree(off), db, 'Calendar');
    saveView(tree(off), db, { ...viewIn(viewsOf(tree(off), db), viewId), kind: 'calendar', date: due });
    moveToDay(tree(off), row(tree(off), one), dueCol(tree(off)), '2026-12-10');
    await off.sync.saveNow();
    moveToDay(tree(a), row(tree(a), two), dueCol(tree(a)), '');
    await until('a sent', () => !a.sync.unsent);
    await off.sync.stop();
    online = true;
    const back = await device(email, idb);

    for (const d of [a, back]) {
      const t = tree(d);
      const days = () => {
        const v = viewIn(viewsOf(t, db), viewId);
        const col = calendarColumn(columnsOf(t, db), v)!;
        const p = placeByDay(rows(t), col, v, columnsOf(t, db));
        return { col: col.id, days: [...p.byDay.entries()].map(([k, rs]) => [k, rs.map((r) => r.note.title)]), undated: p.undated.map((r) => r.note.title) };
      };
      await until('both moves and the calendar on both devices', () => JSON.stringify(days().days) === JSON.stringify([['2026-12-10', ['One']]]) && days().undated.length === 1, 5000);
      expect(days()).toEqual({ col: due, days: [['2026-12-10', ['One']]], undated: ['Two'] });
      expect(viewIn(viewsOf(t, db), viewId)).toMatchObject({ kind: 'calendar', date: due });
    }
    // Live: a move on one device shows on the other.
    moveToDay(tree(a), row(tree(a), two), dueCol(tree(a)), '2026-12-24');
    await until('the entry shows on its new day on the other device', () => row(tree(back), two).values.get(due) === '2026-12-24');
  });

  it('keeps favourites and page icons set on two devices, one of them offline', async () => {
    const email = await person();
    const a = await device(email);
    const b = await device(email);
    const tree = (d: { sync: Sync }) => d.sync.doc(TREE);
    const [x, y, z] = ['X', 'Y', 'Z'].map((t) => createNote(tree(a), '', t));
    addFavourite(tree(a), z);
    await until('b has the notes', () => readTree(tree(b)).notes.size === 3 && favourites(readTree(tree(b))).length === 1);

    const idb = b.idb;
    await b.sync.stop();
    let online = false;
    const off = await device(email, idb, { online: () => online });
    addFavourite(tree(off), y);
    setIcon(tree(off), y, '📚');
    moveFavourite(tree(off), y, z); // Y before Z
    removeFavourite(tree(off), z);
    await off.sync.saveNow();
    addFavourite(tree(a), x);
    setIcon(tree(a), x, '🏔️');
    setNote(tree(a), z, { title: 'Z renamed' });
    await until('a sent', () => !a.sync.unsent);

    await off.sync.stop();
    online = true;
    const back = await device(email, idb);
    for (const d of [a, back]) {
      await until('both favourites and icons on both', () => {
        const t = readTree(tree(d));
        return favourites(t).map((n) => n.id).sort().join() === [x, y].sort().join()
          && t.notes.get(x)?.icon === '🏔️' && t.notes.get(y)?.icon === '📚' && t.notes.get(z)?.title === 'Z renamed';
      });
    }
  });

  it('keeps pages opened on two devices, one of them offline, in recents', async () => {
    const email = await person();
    const a = await device(email);
    const b = await device(email);
    const [x, y, z] = ['X', 'Y', 'Z'].map((t) => createNote(a.sync.doc(TREE), '', t));
    const list = (d: { sync: Sync }) => recents(d.sync.doc(RECENTS), '', readTree(d.sync.doc(TREE))).map((n) => n.title).join('');
    noteOpened(a.sync.doc(RECENTS), '', x, 1000);
    await until('b shows it, live', () => list(b) === 'X');

    const idb = b.idb;
    await b.sync.stop();
    let online = false;
    const off = await device(email, idb, { online: () => online });
    noteOpened(off.sync.doc(RECENTS), '', y, 2000);
    await off.sync.saveNow();
    noteOpened(a.sync.doc(RECENTS), '', z, 3000);
    await until('a sent', () => !a.sync.unsent);
    await off.sync.stop();
    online = true;
    const back = await device(email, idb, { compactAfterMs: 1 });
    for (const d of [a, back]) await until('both, newest first', () => list(d) === 'ZYX');
    await sleep(20);
    await back.sync.compact();
    expect(list(await device(email))).toBe('ZYX');
  });

  it('keeps option colours, column and row order, type changes and icons from two devices, one of them offline', async () => {
    const email = await person();
    const a = await device(email);
    const b = await device(email);
    const tree = (d: { sync: Sync }) => d.sync.doc(TREE);
    const db = createNote(tree(a), '', 'Books', 'database');
    const rows = ['Dune', 'Emma', 'Ulysses'].map((n, i) => { const id = createNote(tree(a), db, n); setNote(tree(a), id, { created: 1000 + i }); return id; });
    const status = addColumn(tree(a), db, 'choice', 'Status');
    const done = addOption(tree(a), db, status, 'Done');
    const genre = addColumn(tree(a), db, 'text', 'Genre');
    const pages = addColumn(tree(a), db, 'number', 'Pages');
    await until('b has the database', () => columnsOf(tree(b), db).length === 3 && readTree(tree(b)).kids.get(db)?.length === 3);

    const idb = b.idb;
    await b.sync.stop();
    let online = false;
    const off = await device(email, idb, { online: () => online });
    const col = (d: { sync: Sync }, id: string) => columnsOf(tree(d), db).find((c) => c.id === id)!;
    setValue(tree(off), rows[1], col(off, genre), 'Classic');
    setValue(tree(off), rows[0], col(off, pages), 412);
    placeRow(tree(off), db, rows[2], rows[0], false); // Ulysses first
    setIcon(tree(off), rows[0], 'i:book:violet');
    moveProperty(tree(off), db, genre, status, false); // on the rows' pages: Genre first
    await off.sync.saveNow();
    setOption(tree(a), db, status, done, { c: 'green', name: 'Finished' });
    moveColumn(tree(a), db, pages, status); // Pages first
    hideProperty(tree(a), db, pages, true);
    setValue(tree(a), rows[0], col(a, genre), 'Sci-fi');
    changeType(tree(a), db, genre, 'choice');
    await until('a sent', () => !a.sync.unsent);

    await off.sync.stop();
    online = true;
    const back = await device(email, idb);
    for (const d of [a, back]) {
      await until('everything from both, on both', () => {
        const t = readTree(tree(d));
        const cols = columnsOf(tree(d), db);
        const g = cols.find((c) => c.id === genre);
        const rs = rowsOf(t, tree(d), db, cols);
        const opt = cols.find((c) => c.id === status)?.options[0];
        return opt?.name === 'Finished' && opt.colour === 'green'
          && cols.map((c) => c.id).join() === [pages, status, genre].join()
          && propertiesOf(tree(d), db).shown.map((c) => c.id).join() === [genre, status].join() && propertiesOf(tree(d), db).hidden[0]?.id === pages
          && rs.map((r) => r.note.title).join() === 'Ulysses,Dune,Emma'
          && g?.type === 'choice' && show(g, rs.find((r) => r.note.id === rows[0])?.values.get(genre)) === 'Sci-fi'
          // Typed offline into what was still text: kept, though it isn't an option until the column is changed again.
          && tree(d).getMap<Y.Map<unknown>>('notes').get(rows[1])?.get(`v:${genre}`) === 'Classic'
          && rs.find((r) => r.note.id === rows[0])?.values.get(pages) === 412
          && t.notes.get(rows[0])?.icon === 'i:book:violet';
      });
    }
  });

  it('keeps whiteboard edits from two devices, one of them offline, and shows them live', async () => {
    const email = await person();
    const a = await device(email);
    const b = await device(email);
    const board = createNote(a.sync.doc(TREE), '', 'Plan', WHITEBOARD);
    const doc = (d: { sync: Sync }) => d.sync.doc(board);
    const sticky = addItem(doc(a), 'sticky', { x: 0, y: 0 }, 'buy milk');
    const shape = addItem(doc(a), 'shape', { x: 400, y: 0 });
    const page = createNote(a.sync.doc(TREE), board, 'Kitchen');
    const card = addCard(doc(a), page, 0, 300);
    await until('b has the board, live', () => readBoard(doc(b)).length === 3 && readBoard(doc(b))[0].text === 'buy milk');

    const idb = b.idb;
    await b.sync.stop();
    let online = false;
    const off = await device(email, idb, { online: () => online });
    // Offline: move the sticky, type in it (in bold), join it to the shape, and show the page in full.
    const words = (d: { sync: Sync }) => (richOf(doc(d), sticky)!.get(0) as Y.XmlElement).get(0) as Y.XmlText;
    moveItems(doc(off), [sticky], 50, 60);
    words(off).insert(4, 'oat', { bold: {} });
    words(off).insert(7, ' ');
    const line = addItem(doc(off), 'line', { from: { item: sticky }, to: { item: shape } }, 'then');
    setItem(doc(off), card, { full: true });
    await off.sync.saveNow();
    // Meanwhile: recolour the same sticky, type at its end, and add a sticky of its own.
    setItem(doc(a), sticky, { colour: 'pink' });
    words(a).insert(8, ' today');
    const other = addItem(doc(a), 'sticky', { x: 800, y: 0 }, 'from a');
    await until('a sent', () => !a.sync.unsent);

    await off.sync.stop();
    online = true;
    const back = await device(email, idb);
    for (const d of [a, back]) {
      await until('every edit on both', () => {
        const items = new Map(readBoard(doc(d)).map((it) => [it.id, it]));
        const s = items.get(sticky);
        return !!s && s.x === 50 && s.y === 60 && s.colour === 'pink' && s.text === 'buy oat milk today'
          && items.get(line)?.from.item === sticky && items.get(line)?.text === 'then'
          && items.get(card)?.full === true && items.get(other)?.text === 'from a';
      });
    }
    // The board is the note's readable copy: its words for search, Markdown for agents and backups.
    expect(noteText(doc(a))).toContain('buy oat milk today');
    expect(noteMarkdown(board, doc(back), back.sync.doc(TREE))).toContain('- buy **oat** milk today');
  });

  it('keeps a build from before whiteboards (format 3) away from notes, which would show a board as an empty page', async () => {
    const email = await person();
    const a = await device(email);
    const board = createNote(a.sync.doc(TREE), '', 'Plan', WHITEBOARD);
    addItem(a.sync.doc(board), 'sticky', {}, 'hi');
    await until('a sent', () => !a.sync.unsent);
    const old = await device(email, undefined, { format: '3' });
    expect(old.sync.docs.has(board)).toBe(false);
    expect(await old.pb.collection('quill_updates').getFullList({ headers: { 'X-Quill-Format': '3' } })).toHaveLength(0);
  });

  it('duplicates a page on one device while another, offline, edits it: both kept', async () => {
    const email = await person();
    const a = await device(email);
    const b = await device(email);
    const tree = (d: { sync: Sync }) => d.sync.doc(TREE);
    const xml = (d: { sync: Sync }, id: string) => d.sync.doc(id).getXmlFragment(CONTENT);
    const para = (d: { sync: Sync }, id: string, words: string, mention = '') => {
      const p = new Y.XmlElement('paragraph');
      const kids: Array<Y.XmlText | Y.XmlElement> = [new Y.XmlText(words)];
      if (mention) { const m = new Y.XmlElement('mention'); m.setAttribute('id', mention); m.setAttribute('date', ''); kids.push(m); }
      p.insert(0, kids);
      xml(d, id).push([p]);
    };
    const home = createNote(tree(a), '', 'Home');
    const trip = createNote(tree(a), home, 'Trip');
    const pack = createNote(tree(a), trip, 'Packing');
    appendLink(a.sync.doc(home), 'page', trip);
    appendLink(a.sync.doc(trip), 'page', pack);
    para(a, trip, 'Flights on Friday. See ', pack);
    para(a, pack, 'Passport');
    await until('b has the pages', () => noteText(b.sync.doc(pack)) === 'Passport' && noteText(b.sync.doc(trip)).includes('Flights'));

    const idb = b.idb;
    await b.sync.stop();
    let online = false;
    const off = await device(email, idb, { online: () => online });
    para(off, trip, 'Written offline');
    para(off, pack, 'Sun cream');
    await off.sync.saveNow();
    const text = (id: string) => a.sync.doc(id);
    const copy = duplicate(tree(a), text, trip, true);
    para(a, copy, 'Only in the copy');
    await until('a sent', () => !a.sync.unsent);

    await off.sync.stop();
    online = true;
    const back = await device(email, idb);
    for (const d of [a, back]) {
      await until('the original with the offline edits, and the copy, on both', () => {
        const t = readTree(tree(d));
        const [packCopy] = children(t, copy);
        if (!packCopy || t.notes.get(copy)?.title !== 'Trip (copy)') return false;
        const orig = noteText(d.sync.doc(trip));
        const dup = noteText(d.sync.doc(copy));
        return orig.includes('Written offline') && !orig.includes('Only in the copy')
          && dup.includes('Flights on Friday') && dup.includes('Only in the copy') && !dup.includes('Written offline')
          && noteText(d.sync.doc(pack)).includes('Sun cream') && noteText(d.sync.doc(packCopy.id)) === 'Passport'
          && d.sync.doc(copy).getXmlFragment(CONTENT).toString().includes(`id="${packCopy.id}"`)
          && d.sync.doc(home).getXmlFragment(CONTENT).toString().includes(`id="${copy}"`);
      });
      // The copy's mention of its own Packing is a backlink of the copy's Packing, worked out on the device.
      const t = readTree(tree(d));
      const [packCopy] = children(t, copy);
      expect(backlinks(t, (id) => refsOf(d.sync.doc(id)), packCopy.id).map((l) => l.note.id)).toEqual([copy]);
    }
  });

  it('keeps edits to the new blocks from two devices, one of them offline', async () => {
    const email = await person();
    const a = await device(email);
    const b = await device(email);
    const id = createNote(a.sync.doc(TREE), '', 'Lisbon');
    const t = (text: string) => ({ type: 'text', text });
    const p = (text: string) => ({ type: 'paragraph', content: [t(text)] });
    prosemirrorJSONToYXmlFragment(getSchema(richExtensions()), { type: 'doc', content: [
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [p('Book flights')] }] },
      { type: 'toggle', attrs: { id: 'tg' }, content: [p('Restaurants'), p('Ramiro')] },
      { type: 'callout', attrs: { icon: '💡' }, content: [p('Trams fill up')] },
      { type: 'columns', content: [{ type: 'column', content: [p('Left')] }, { type: 'column', content: [p('Right')] }] },
      { type: 'mathBlock', attrs: { latex: 'x' } },
      { type: 'tableOfContents' },
    ] }, a.sync.doc(id).getXmlFragment('content'));
    await until('b has the note', () => toMarkdown(b.sync.doc(id)).includes('Ramiro'));

    const idb = b.idb;
    await b.sync.stop();
    let online = false;
    const off = await device(email, idb, { online: () => online });
    // An element of the note, by its path of child indexes.
    const at = (d: { sync: Sync }, ...path: number[]) => path.reduce<Y.XmlFragment | Y.XmlElement>((el, i) => el.get(i) as Y.XmlElement, d.sync.doc(id).getXmlFragment('content')) as Y.XmlElement;
    const append = (el: Y.XmlElement, text: string) => { const x = el.get(0) as Y.XmlText; x.insert(x.length, text); };
    // Offline: tick the to-do, add to the toggle, change the callout's icon, type in the right column.
    at(off, 0, 0).setAttribute('checked', true as never);
    append(at(off, 1, 1), ', Taberna');
    at(off, 2).setAttribute('icon', '🚋');
    append(at(off, 3, 1, 0), ' (offline)');
    await off.sync.saveNow();
    // Online meanwhile: another to-do, the toggle's summary, the equation, the left column.
    const item = new Y.XmlElement('taskItem');
    item.setAttribute('checked', false as never);
    const para = new Y.XmlElement('paragraph');
    para.insert(0, [new Y.XmlText('Renew insurance')]);
    item.insert(0, [para]);
    at(a, 0).push([item]);
    append(at(a, 1, 0), ' to try');
    at(a, 4).setAttribute('latex', 'e = mc^2');
    append(at(a, 3, 0, 0), ' (online)');
    await until('a sent', () => !a.sync.unsent);

    await off.sync.stop();
    online = true;
    const back = await device(email, idb);
    const want = [
      '- [x] Book flights\n- [ ] Renew insurance',
      '<details>\n<summary>Restaurants to try</summary>\n\nRamiro, Taberna\n\n</details>',
      '> 🚋 Trams fill up',
      'Left (online)\n\nRight (offline)',
      '$$\ne = mc^2\n$$',
    ].join('\n\n');
    for (const d of [a, back]) await until('every edit on both devices', () => toMarkdown(d.sync.doc(id)) === want, 5000);
  });

  it('keeps what was typed just before the app closed', async () => {
    const email = await person();
    const { sync, idb } = await device(email, undefined, { online: () => false, saveDelayMs: 60_000 });
    const id = createNote(sync.doc(TREE), '', 'Quick');
    sync.doc(id).getText('t').insert(0, 'last words');
    await new Promise((r) => setTimeout(r, 30)); // long enough to log, far short of folding
    const again = await device(email, idb, { online: () => false }, false);
    expect(text(again.sync, id)).toBe('last words');
    expect(again.sync.unsent).toBe(true);
  });

  it('merges old changes into a snapshot that a new device starts from', async () => {
    const email = await person();
    const a = await device(email, undefined, {
      compactAfterMs: 0,
      describe: (key, doc) => ({ title: key, markdown: doc.getText('t').toString() }),
    });
    const id = createNote(a.sync.doc(TREE), '', 'Old');
    a.sync.doc(id).getText('t').insert(0, 'kept');
    await until('sent', () => !a.sync.unsent);
    await new Promise((r) => setTimeout(r, 1100)); // rows are timed to the millisecond; be clearly older
    await a.sync.compact();
    expect(await a.pb.collection('quill_updates').getFullList(H)).toHaveLength(0);
    const snap = await a.pb.collection('quill_docs').getFirstListItem(`key="${id}"`, H);
    expect(snap.markdown).toBe('kept');

    const c = await device(email);
    expect(text(c.sync, id)).toBe('kept');
    expect(readTree(c.sync.doc(TREE)).notes.get(id)?.title).toBe('Old');
  });

  it('deletes a note for good everywhere', async () => {
    const email = await person();
    const a = await device(email);
    const id = createNote(a.sync.doc(TREE), '', 'Gone');
    a.sync.doc(id).getText('t').insert(0, 'x');
    await until('sent', () => !a.sync.unsent);
    await a.sync.purge(id);
    await until('purged', () => !a.sync.unsent);
    expect(await a.pb.collection('quill_updates').getFullList({ filter: `key="${id}"`, ...H })).toHaveLength(0);
    const c = await device(email);
    expect(c.sync.docs.has(id)).toBe(false);
  });

  it("keeps each person's notes to themselves", async () => {
    const a = await device(await person());
    const id = createNote(a.sync.doc(TREE), '', 'Private');
    a.sync.doc(id).getText('t').insert(0, 'secret');
    await until('sent', () => !a.sync.unsent);
    const other = await device(await person());
    expect(other.sync.docs.has(id)).toBe(false);
    expect(await other.pb.collection('quill_updates').getFullList(H)).toHaveLength(0);
    await expect(other.pb.collection('quill_updates').create({ owner: a.pb.authStore.record!.id, key: 'x', data: 'AAA=' }, H)).rejects.toThrow();
  });

  it('keeps an older build, which would delete blocks it does not know, away from the notes until it reloads, without losing what it typed', async () => {
    const email = await person();
    const a = await device(email);
    const id = createNote(a.sync.doc(TREE), '', 'New blocks');
    const toggle = new Y.XmlElement('toggle');
    const p = new Y.XmlElement('paragraph');
    p.insert(0, [new Y.XmlText('Restaurants')]);
    toggle.insert(0, [p]);
    a.sync.doc(id).getXmlFragment('content').push([toggle]);
    await until('a sent', () => !a.sync.unsent);

    // An app that hasn't reloaded since this was deployed: it sends no format.
    const old = await device(email, undefined, { format: '' });
    expect(readTree(old.sync.doc(TREE)).notes.size).toBe(0);
    expect(old.sync.docs.has(id)).toBe(false);
    expect(await old.pb.collection('quill_updates').getFullList()).toHaveLength(0);
    expect(await old.pb.collection('quill_docs').getFullList()).toHaveLength(0);
    // What it types is refused, and waits on the device.
    const mine = createNote(old.sync.doc(TREE), '', 'Typed in an old tab');
    old.sync.doc(mine).getText('t').insert(0, 'kept');
    await until('the old build is refused', () => old.sync.status === 'offline');
    expect(old.sync.unsent).toBe(true);
    // Nor does it hear live changes.
    a.sync.doc(id).getText('t').insert(0, 'live');
    await sleep(600);
    expect(old.sync.docs.has(id)).toBe(false);

    // Reloaded as this build: what it typed goes, and it has everything, the toggle included.
    const idb = old.idb;
    await old.sync.stop();
    const now = await device(email, idb);
    await until('the old tab\'s note on a', () => text(a.sync, mine) === 'kept' && readTree(a.sync.doc(TREE)).notes.get(mine)?.title === 'Typed in an old tab', 5000);
    await until('the toggle on the reloaded tab', () => now.sync.doc(id).getXmlFragment('content').toString().includes('<toggle><paragraph>Restaurants</paragraph></toggle>'));
  });
});

describe('a sign-in that ends', () => {
  it('keeps everything written meanwhile on the device, and sends it after signing in again, with edits made elsewhere', async () => {
    const email = await person();
    const a = await device(email);
    const b = await device(email);
    const id = createNote(a.sync.doc(TREE), '', 'Shared');
    const old = createNote(a.sync.doc(TREE), '', 'To delete');
    a.sync.doc(id).getText('t').insert(0, 'middle');
    a.sync.doc(old).getText('t').insert(0, 'x');
    await until('b has the notes', () => text(b.sync, id) === 'middle' && text(b.sync, old) === 'x');

    jar(b.pb).cookie = '';
    b.sync.doc(id).getText('t').insert(6, ' end');
    const only = createNote(b.sync.doc(TREE), '', 'Only here');
    b.sync.doc(only).getText('t').insert(0, 'kept');
    for (const x of purgeNote(b.sync.doc(TREE), old)) void b.sync.purge(x);
    const file = b.files.add(new Blob([new Uint8Array([7, 8, 9])], { type: 'image/png' }), 'dot.png');
    await until('b can’t send', () => b.sync.status === 'offline', 5000);
    await b.files.kick();
    a.sync.doc(id).getText('t').insert(0, 'start ');
    await until('a sent its edit', () => !a.sync.unsent);
    expect(b.sync.unsent).toBe(true);
    await b.sync.kick();
    expect(b.sync.unsent).toBe(true);
    expect(text(b.sync, only)).toBe('kept');

    // Signing in again leaves the page and comes back to it.
    await b.sync.stop();
    await b.files.stop();
    const back = await device(email, b.idb);
    await back.files.kick();
    for (const d of [a, back]) {
      await until('both edits', () => text(d.sync, id) === 'start middle end', 5000);
      await until('the note made meanwhile', () => text(d.sync, only) === 'kept', 5000);
    }
    expect(back.sync.unsent).toBe(false);
    expect([...new Uint8Array((await a.files.read(file.id))!.data)]).toEqual([7, 8, 9]);
    expect(await a.pb.collection('quill_updates').getFullList({ filter: `key="${old}"`, ...H })).toEqual([]); // the deletion was done, not dropped
  });

  it('neither reads nor writes another person’s notes when they sign in in the same browser', async () => {
    const [alice, bob] = [await person(), await person()];
    const a = await device(alice);
    const b = await device(bob);
    const hers = createNote(a.sync.doc(TREE), '', 'Alice’s');
    const his = createNote(b.sync.doc(TREE), '', 'Bob’s');
    await until('both sent', () => !a.sync.unsent && !b.sync.unsent);

    jar(a.pb).cookie = await cookieFor(bob);
    a.sync.doc(hers).getText('t').insert(0, 'still Alice’s');
    await until('it’s refused', () => a.sync.status === 'offline', 5000);
    await a.sync.kick();
    expect(readTree(a.sync.doc(TREE)).notes.has(his)).toBe(false);
    expect(a.sync.unsent).toBe(true);
    b.sync.doc(his).getText('t').insert(0, 'live');
    await until('Bob sent', () => !b.sync.unsent);
    await sleep(300);
    expect(a.sync.docs.has(his)).toBe(false);
    expect(await b.pb.collection('quill_updates').getFullList({ filter: `key="${hers}"`, ...H })).toEqual([]);

    jar(a.pb).cookie = await cookieFor(alice);
    await a.sync.kick();
    expect(a.sync.unsent).toBe(false);
  });
});

describe('files', () => {
  const bytes = (s: string) => new Blob([new TextEncoder().encode(s)], { type: 'image/png' });
  const textOf = async (d: { files: { read: (id: string) => Promise<{ data: ArrayBuffer } | undefined> } }, id: string) => {
    const k = await d.files.read(id);
    return k ? new TextDecoder().decode(k.data) : undefined;
  };
  /** An image block in a note's text, as the editor writes it. */
  const addImage = (doc: Y.Doc, file: string, width = 100) => {
    const el = new Y.XmlElement('image');
    el.setAttribute('file', file);
    el.setAttribute('width', width as unknown as string);
    doc.getXmlFragment(CONTENT).push([el]);
    return el;
  };
  const images = (doc: Y.Doc) => doc.getXmlFragment(CONTENT).toArray().filter((n): n is Y.XmlElement => n instanceof Y.XmlElement && n.nodeName === 'image');

  it('shows an image added on one device on another', async () => {
    const email = await person();
    const a = await device(email);
    const b = await device(email);
    const id = createNote(a.sync.doc(TREE), '', 'Holiday');
    const f = a.files.add(bytes('png bytes'), 'beach.png');
    addImage(a.sync.doc(id), f.id);
    expect(a.files.state(f.id)).toBe('waiting'); // shown from the device's own copy meanwhile
    expect(await textOf(a, f.id)).toBe('png bytes');
    await until('uploaded', () => a.files.unsent === 0);
    await until('the image on b', () => images(b.sync.doc(id)).length === 1);
    const on = images(b.sync.doc(id))[0].getAttribute('file')!;
    expect(on).toBe(f.id);
    expect(await textOf(b, on)).toBe('png bytes');
    const rec = await b.pb.collection('quill_files').getOne(f.id);
    expect(rec).toMatchObject({ name: 'beach.png', type: 'image/png', size: 9 });

    // Kept: it shows on b with no signal too.
    const off = await device(email, b.idb, { online: () => false }, false);
    expect(await textOf(off, f.id)).toBe('png bytes');
  });

  it('uploads a file added offline once back online', async () => {
    const email = await person();
    let online = false;
    const off = await device(email, undefined, { online: () => online });
    const id = createNote(off.sync.doc(TREE), '', 'On the train');
    const f = off.files.add(new Blob(['%PDF-1.4 tickets'], { type: 'application/pdf' }), 'tickets.pdf');
    const p = new Y.XmlElement('paragraph');
    const chip = new Y.XmlElement('fileChip');
    for (const [k, v] of Object.entries({ file: f.id, name: f.name, size: String(f.size), type: f.type })) chip.setAttribute(k, v);
    p.insert(0, [chip]);
    off.sync.doc(id).getXmlFragment(CONTENT).push([p]);
    await off.files.kick();
    await off.sync.saveNow();
    expect(off.files.unsent).toBe(1);

    // Closed while offline, opened again with signal.
    await off.sync.stop();
    await off.files.stop();
    online = true;
    const back = await device(email, off.idb);
    expect(back.files.unsent).toBe(1);
    await back.files.kick();
    await until('uploaded', () => back.files.unsent === 0);
    const c = await device(email);
    await until('the note on another device', () => usedInText(c.sync.doc(id)).has(f.id));
    expect(await textOf(c, f.id)).toBe('%PDF-1.4 tickets');
  });

  it('keeps edits to a note with images from two devices, one of them offline', async () => {
    const email = await person();
    const a = await device(email);
    const b = await device(email);
    const id = createNote(a.sync.doc(TREE), '', 'Trip');
    const first = a.files.add(bytes('one'), 'one.png');
    const para = (doc: Y.Doc, s: string) => { const p = new Y.XmlElement('paragraph'); p.insert(0, [new Y.XmlText(s)]); doc.getXmlFragment(CONTENT).push([p]); };
    para(a.sync.doc(id), 'intro');
    addImage(a.sync.doc(id), first.id);
    await until('b has the image', () => images(b.sync.doc(id)).length === 1);
    await until('uploaded', () => a.files.unsent === 0);

    const idb = b.idb;
    await b.sync.stop();
    let online = false;
    const off = await device(email, idb, { online: () => online });
    const second = off.files.add(bytes('two'), 'two.png');
    addImage(off.sync.doc(id), second.id);
    para(off.sync.doc(id), 'written offline');
    images(off.sync.doc(id))[0].setAttribute('caption', 'From the plane');
    await off.sync.saveNow();

    images(a.sync.doc(id))[0].setAttribute('width', 60 as unknown as string); // resized meanwhile
    para(a.sync.doc(id), 'written on a');
    await until('a sent', () => !a.sync.unsent);

    await off.sync.stop();
    await off.files.stop();
    online = true;
    const back = await device(email, idb);
    await back.files.kick();
    for (const d of [a, back]) {
      await until('both edits on both devices', () => {
        const doc = d.sync.doc(id);
        const imgs = images(doc);
        const t = noteText(doc);
        return imgs.length === 2 && imgs[0].getAttribute('caption') === 'From the plane' && Number(imgs[0].getAttribute('width')) === 60
          && t.includes('written offline') && t.includes('written on a') && t.includes('intro');
      });
    }
    await until('the offline image uploaded', () => back.files.unsent === 0);
    expect(await textOf(a, second.id)).toBe('two');
    expect(await textOf(a, first.id)).toBe('one');
  });

  it('keeps a build from before images and files (format 2) away from notes, which it would damage', async () => {
    const email = await person();
    const a = await device(email);
    const id = createNote(a.sync.doc(TREE), '', 'Photos');
    addImage(a.sync.doc(id), a.files.add(bytes('x'), 'x.png').id);
    await until('a sent', () => !a.sync.unsent);
    const old = await device(email, undefined, { format: '2' });
    expect(old.sync.docs.has(id)).toBe(false);
    expect(await old.pb.collection('quill_updates').getFullList({ headers: { 'X-Quill-Format': '2' } })).toHaveLength(0);
  });

  it('shows an image whose file was still uploading from another device once it arrives', async () => {
    const email = await person();
    const a = await device(email);
    const b = await device(email);
    // a's note reaches b before its file does (a big file, a slow upload).
    let uploading = false;
    const slow = new Files(a.pb, await openFileStore('slow-files', a.idb), { owner: a.pb.authStore.record!.id, online: () => uploading });
    await slow.open();
    running.push(slow);
    const id = createNote(a.sync.doc(TREE), '', 'Photos');
    const f = slow.add(bytes('late'), 'late.png');
    addImage(a.sync.doc(id), f.id);
    await until('the image on b', () => images(b.sync.doc(id)).length === 1);
    await b.files.kick(); // listening
    expect(await b.files.read(f.id)).toBeUndefined();
    expect(b.files.state(f.id)).toBe('missing');
    uploading = true;
    await slow.kick();
    await until('b hears it arrived', () => b.files.state(f.id) === 'ready');
    expect(await textOf(b, f.id)).toBe('late');
  });

  it('deletes for good only the files no other note uses', async () => {
    const email = await person();
    const a = await device(email);
    const tree = a.sync.doc(TREE);
    const shared = a.files.add(bytes('shared'), 'shared.png');
    const own = a.files.add(bytes('own'), 'own.png');
    const cover = a.files.add(bytes('cover'), 'cover.png');
    const cell = a.files.add(bytes('cell'), 'notes.pdf');
    const page = createNote(tree, '', 'Original');
    addImage(a.sync.doc(page), shared.id);
    // A copy of the page (a duplicate, or a row made from a template) uses the same image.
    const copy = createNote(tree, '', 'Copy');
    copyText(a.sync.doc(page), a.sync.doc(copy));
    addImage(a.sync.doc(page), own.id); // added to the original after copying
    notesOf(tree).get(page)!.set('cover', cover.id);
    const db = createNote(tree, page, 'Books', 'database');
    const row = createNote(tree, db, 'Dune');
    notesOf(tree).get(row)!.set(`f:col1:${cell.id}`, JSON.stringify({ name: 'notes.pdf', type: 'application/pdf', size: 4, n: 1 }));
    await until('uploaded', () => a.files.unsent === 0);
    const onServer = async () => (await a.pb.collection('quill_files').getFullList({ fields: 'id' })).map((r) => r.id).sort();
    expect(await onServer()).toEqual([shared.id, own.id, cover.id, cell.id].sort());

    // Deleting the page for good (with its database and row) as the trash does.
    const purge = async (id: string) => {
      const ids = descendantsOf(tree, id);
      const used = usedBy(tree, a.sync.docs, ids);
      for (const n of purgeNote(tree, id)) await a.sync.purge(n);
      await a.files.forget(used);
      await a.files.collect(usedFiles(a.sync.docs));
    };
    await purge(page);
    expect(await onServer()).toEqual([shared.id]);
    expect(await a.files.read(own.id)).toBeUndefined();
    expect(a.files.candidates).toBe(0);

    await purge(copy);
    expect(await onServer()).toEqual([]);
    await until('the deletions sent', () => !a.sync.unsent);
  });

  it('keeps the image and cover of a duplicated page when the original is deleted for good', async () => {
    const email = await person();
    const a = await device(email);
    const tree = a.sync.doc(TREE);
    const img = a.files.add(bytes('img'), 'img.png');
    const cov = a.files.add(bytes('cov'), 'cov.png');
    const page = createNote(tree, '', 'Original');
    addImage(a.sync.doc(page), img.id);
    notesOf(tree).get(page)!.set('cover', cov.id);
    const copy = duplicate(tree, (id) => a.sync.doc(id), page, true);
    expect(usedInText(a.sync.doc(copy)).has(img.id)).toBe(true);
    await until('uploaded', () => a.files.unsent === 0);
    const used = usedBy(tree, a.sync.docs, [page]);
    for (const n of purgeNote(tree, page)) await a.sync.purge(n);
    await a.files.forget(used);
    await a.files.collect(usedFiles(a.sync.docs));
    expect((await a.pb.collection('quill_files').getFullList({ fields: 'id' })).map((r) => r.id).sort()).toEqual([img.id, cov.id].sort());
    await until('the deletions sent', () => !a.sync.unsent);
  });

  it("keeps each person's files to themselves", async () => {
    const a = await device(await person());
    const f = a.files.add(bytes('secret'), 'secret.png');
    await until('uploaded', () => a.files.unsent === 0);
    const rec = await a.pb.collection('quill_files').getOne(f.id);
    const mine = await fetch(a.pb.files.getURL(rec, rec.file, { token: await a.pb.files.getToken() }));
    expect(await mine.text()).toBe('secret');

    const other = await device(await person());
    expect(await other.pb.collection('quill_files').getFullList()).toHaveLength(0);
    await expect(other.pb.collection('quill_files').getOne(f.id)).rejects.toThrow();
    expect(await other.files.read(f.id)).toBeUndefined();
    // Not with the link and a token of their own, nor with the link alone.
    const theirs = await fetch(other.pb.files.getURL(rec, rec.file, { token: await other.pb.files.getToken() }));
    expect(theirs.ok).toBe(false);
    expect((await fetch(a.pb.files.getURL(rec, rec.file))).ok).toBe(false);
    // Nor add one in someone else's name, or delete theirs.
    const form = new FormData();
    form.append('owner', a.pb.authStore.record!.id);
    form.append('file', new Blob(['x']), 'x.png');
    await expect(other.pb.collection('quill_files').create(form)).rejects.toThrow();
    await expect(other.pb.collection('quill_files').delete(f.id)).rejects.toThrow();
    expect(await a.pb.collection('quill_files').getOne(f.id)).toBeTruthy();
  });
});

describe('workspaces', () => {
  /** Two people in one workspace, and someone who isn't. */
  async function shared() {
    const emails = [await person(), await person(), await person()];
    const [ann, bob, eve] = await Promise.all(emails.map(signedIn));
    const ws = await createWorkspace(ann, 'Family');
    await invite(ann, ws.id, ` ${emails[1].toUpperCase()} `);
    await accept(bob, (await readWorkspaces(bob)).invitations[0].id);
    return { emails, ann, bob, eve, ws, home: { workspace: ws.id } };
  }
  const titles = (s: Sync) => [...readTree(s.doc(TREE)).notes.values()].map((x) => x.title).sort();

  it('shows an invited person the workspace’s name and nothing in it until they accept', async () => {
    const emails = [await person(), await person(), await person()];
    const [ann, bob, eve] = await Promise.all(emails.map(signedIn));
    const ws = await createWorkspace(ann, 'Family');
    const a = await device(emails[0], undefined, { workspace: ws.id });
    createNote(a.sync.doc(TREE), '', 'Plans');
    await until('sent', () => !a.sync.unsent);
    let told = 0;
    const stop = await watchWorkspaces(bob, () => told++);
    await invite(ann, ws.id, emails[1]);
    await until('bob is told live', () => told > 0);

    const seen = await readWorkspaces(bob);
    expect(seen).toMatchObject({ joined: [], invitations: [{ workspace: { id: ws.id, name: 'Family', ownerEmail: emails[0], mine: false } }] });
    expect(await bob.collection('quill_updates').getFullList(H)).toHaveLength(0);
    expect(await readWorkspaces(eve)).toEqual({ joined: [], invitations: [] });
    expect(await readMembers(eve, ws.id)).toEqual([]);
    await expect(accept(eve, seen.invitations[0].id)).rejects.toThrow();

    await accept(bob, seen.invitations[0].id);
    expect((await readWorkspaces(bob)).joined.map((w) => w.id)).toEqual([ws.id]);
    expect(await bob.collection('quill_updates').getFullList(H)).toHaveLength(1);
    expect(await readMembers(bob, ws.id)).toMatchObject([{ email: emails[1], joined: true }]);
    stop();
  });

  it('keeps edits to one page from two people, one of them offline, and shows them live', async () => {
    const { emails, home } = await shared();
    const a = await device(emails[0], undefined, home);
    const b = await device(emails[1], undefined, home);
    const id = createNote(a.sync.doc(TREE), '', 'Groceries');
    a.sync.doc(id).getText('t').insert(0, 'middle');
    await until('bob has it, live', () => text(b.sync, id) === 'middle', 2000);

    const idb = b.idb;
    await b.sync.stop();
    let online = false;
    const off = await device(emails[1], idb, { ...home, online: () => online });
    off.sync.doc(id).getText('t').insert(6, ' end');
    setNote(off.sync.doc(TREE), id, { title: 'Shopping' });
    await off.sync.saveNow();
    a.sync.doc(id).getText('t').insert(0, 'start ');
    await until('a sent', () => !a.sync.unsent);
    await off.sync.stop();
    online = true;
    const back = await device(emails[1], idb, { ...home, compactAfterMs: 1 });
    for (const d of [a, back]) await until('both edits', () => text(d.sync, id) === 'start middle end' && titles(d.sync)[0] === 'Shopping', 5000);
    await sleep(20);
    await back.sync.compact();
    expect(await a.pb.collection('quill_updates').getFullList(H)).toHaveLength(0);
    const fresh = await device(emails[0], undefined, home);
    expect(text(fresh.sync, id)).toBe('start middle end');
    expect(titles(fresh.sync)).toEqual(['Shopping']);
  });

  it('keeps what someone opened in a workspace to themselves', async () => {
    const { emails, bob, ws, home } = await shared();
    const inWs = await device(emails[0], undefined, home);
    const id = createNote(inWs.sync.doc(TREE), '', 'Plans');
    const own = await device(emails[0]); // Ann's private notes, where the app keeps them
    noteOpened(own.sync.doc(RECENTS), ws.id, id);
    await until('sent', () => !own.sync.unsent && !inWs.sync.unsent);
    const phone = await device(emails[0], undefined, { compactAfterMs: 1 });
    await sleep(20);
    expect(recents(phone.sync.doc(RECENTS), ws.id, readTree(inWs.sync.doc(TREE))).map((n) => n.title)).toEqual(['Plans']);
    await phone.sync.compact();
    for (const c of ['quill_updates', 'quill_docs']) expect((await bob.collection(c).getFullList(H)).filter((r) => r.key === RECENTS)).toEqual([]);
  });

  it('keeps private notes and a workspace’s apart, on one connection, snapshots and deleting included', async () => {
    const { emails, ann, home } = await shared();
    const mine = await device(emails[0], undefined, { compactAfterMs: 1 }, true, ann);
    const ours = await device(emails[0], undefined, { ...home, compactAfterMs: 1 }, true, ann);
    const other = await device(emails[0]); // her phone, on her private notes
    const bob = await device(emails[1], undefined, home);
    const bobs = await device(emails[1]);
    createNote(mine.sync.doc(TREE), '', 'Diary');
    createNote(ours.sync.doc(TREE), '', 'Groceries');
    // The same key in both, as every home's tree is.
    mine.sync.doc('same').getText('t').insert(0, 'private');
    ours.sync.doc('same').getText('t').insert(0, 'shared');
    await until('each where it belongs', () => text(other.sync, 'same') === 'private' && text(bob.sync, 'same') === 'shared' && titles(other.sync).length + titles(bob.sync).length === 2);
    await until('sent', () => !mine.sync.unsent && !ours.sync.unsent);
    await sleep(20);
    await mine.sync.compact();
    await ours.sync.compact();
    expect(await ann.collection('quill_docs').getFullList(H)).toHaveLength(4);
    expect(await bob.pb.collection('quill_docs').getFullList(H)).toHaveLength(2);
    const [freshMine, freshOurs] = [await device(emails[0]), await device(emails[1], undefined, home)];
    expect([titles(freshMine.sync), text(freshMine.sync, 'same')]).toEqual([['Diary'], 'private']);
    expect([titles(freshOurs.sync), text(freshOurs.sync, 'same')]).toEqual([['Groceries'], 'shared']);

    await ours.sync.purge('same');
    await until('deleted', () => !ours.sync.unsent);
    expect((await ann.collection('quill_docs').getFullList(H)).filter((r) => r.key === 'same')).toMatchObject([{ workspace: '' }]);
    expect(titles(bobs.sync)).toEqual([]);
  });

  it('lets nobody else in, nor a record change hands', async () => {
    const { emails, ann, bob, eve, ws, home } = await shared();
    const a = await device(emails[0], undefined, home);
    const priv = await device(emails[0]);
    createNote(a.sync.doc(TREE), '', 'Groceries');
    createNote(priv.sync.doc(TREE), '', 'Diary');
    await until('sent', () => !a.sync.unsent && !priv.sync.unsent);
    const row = (home: Record<string, string>) => ({ key: 'x', data: 'AAA=', ...home });
    const put = (who: PocketBase, home: Record<string, string>) => who.collection('quill_updates').create(row(home), H);
    const id = (who: PocketBase) => who.authStore.record!.id;

    // Eve, and anyone signed out, see none of it and can add nothing.
    const nobody = new PocketBase(QUILL);
    for (const c of ['quill_updates', 'quill_docs', 'quill_files', 'quill_workspaces', 'quill_members']) {
      expect(await eve.collection(c).getFullList(H)).toHaveLength(0);
      await expect(nobody.collection(c).getFullList(H)).rejects.toMatchObject({ status: 401 });
    }
    for (const who of [eve, nobody]) await expect(put(who, { workspace: ws.id })).rejects.toThrow();
    // Rows are someone's or a workspace's: not both, not neither, and never another person's.
    for (const h of [{ owner: id(bob), workspace: ws.id }, { owner: '', workspace: '' }, { owner: id(ann), workspace: '' }]) await expect(put(bob, h)).rejects.toThrow();
    // Bob is in the workspace, and still sees nothing of Ann's own.
    expect((await bob.collection('quill_updates').getFullList(H)).every((r) => r.workspace === ws.id)).toBe(true);
    const doc = await bob.collection('quill_docs').create({ key: 'd', workspace: ws.id }, H);
    await expect(bob.collection('quill_docs').update(doc.id, { workspace: '', owner: id(bob) }, H)).rejects.toThrow();

    // Only its owner changes it or lets people in, and only the person invited joins.
    await expect(renameWorkspace(bob, ws.id, 'Mine')).rejects.toThrow();
    await expect(deleteWorkspace(bob, ws.id)).rejects.toThrow();
    await expect(invite(bob, ws.id, emails[2])).rejects.toThrow();
    await expect(ann.collection('quill_members').create({ workspace: ws.id, email: emails[2], user: id(eve) })).rejects.toThrow();
    await expect(ann.collection('quill_workspaces').update(ws.id, { owner: id(eve) })).rejects.toThrow();
    // Someone whose address isn't verified can't join as whoever it says they are.
    const admin = await asAdmin();
    await invite(ann, ws.id, emails[2]);
    await admin.collection('users').update(id(eve), { verified: false });
    expect(await readWorkspaces(eve)).toEqual({ joined: [], invitations: [] });
    await expect(createWorkspace(eve, 'Fake')).rejects.toThrow();
  });

  it('stops showing a workspace to someone taken out of it, and keeps its notes when an account goes', async () => {
    const { emails, ann, bob, ws, home } = await shared();
    const b = await device(emails[1], undefined, home, true, bob);
    const a = await device(emails[0], undefined, home);
    const id = createNote(b.sync.doc(TREE), '', 'Bob wrote this');
    await until('ann has it', () => titles(a.sync).length === 1);
    await removeMember(ann, (await readMembers(ann, ws.id))[0].id);
    expect(await readWorkspaces(bob)).toEqual({ joined: [], invitations: [] });
    setNote(a.sync.doc(TREE), id, { title: 'After Bob' });
    await until('sent', () => !a.sync.unsent);
    await sleep(300);
    expect(titles(b.sync)).toEqual(['Bob wrote this']);

    const admin = await asAdmin();
    await admin.collection('users').delete(bob.authStore.record!.id);
    expect(titles((await device(emails[0], undefined, home)).sync)).toEqual(['After Bob']);
    await deleteWorkspace(ann, ws.id);
    expect(await admin.collection('quill_updates').getFullList({ filter: `workspace="${ws.id}"` })).toHaveLength(0);
  });

  it('shows a file added in a workspace to the others in it, and only them', async () => {
    const { emails, home } = await shared();
    const a = await device(emails[0], undefined, home);
    const b = await device(emails[1], undefined, home);
    const eve = await device(emails[2]);
    const f = a.files.add(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }), 'dot.png');
    await a.files.kick();
    expect(a.files.state(f.id)).toBe('ready');
    expect([...new Uint8Array((await b.files.read(f.id))!.data)]).toEqual([1, 2, 3]);
    expect(await eve.files.read(f.id)).toBeUndefined();
  });

  it('lets an agent work in a workspace its person is in, and no longer once they’re taken out', async () => {
    const { emails, ann, bob, eve, ws, home } = await shared();
    const accounts = new Accounts({ pbUrl: QUILL });
    running.push({ stop: () => accounts.close() });
    const tool = (who: PocketBase, name: string, args: Record<string, unknown> = {}) => call(accounts, tokenOf(who), name, args, (id) => id) as Promise<Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const a = await device(emails[0], undefined, home);
    expect(await tool(bob, 'list_workspaces')).toEqual({ workspaces: [{ id: ws.id, name: 'Family', owner: emails[0] }] });
    const png = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 1]).toString('base64')}`;
    await tool(bob, 'create_page', { title: 'From Bob’s agent', icon: png, workspace: 'family' });
    await until('ann sees it', () => titles(a.sync).length === 1);
    expect(await a.files.read([...readTree(a.sync.doc(TREE)).notes.values()][0].icon!.slice(2))).toBeTruthy();
    expect((await tool(bob, 'list_pages')).pages).toEqual([]);
    await expect(tool(eve, 'list_pages', { workspace: ws.id })).rejects.toThrow(/No workspace/);
    await removeMember(ann, (await readMembers(ann, ws.id))[0].id);
    await expect(tool(bob, 'list_pages', { workspace: ws.id })).rejects.toThrow(/No workspace/);
  });
});

describe('agent tools (src/agent), as the server runs them', () => {
  const servers: Accounts[] = [];
  afterEach(async () => { for (const s of servers.splice(0)) await s.close(); });
  /** The server's copy of notes, and a call to one of its tools as `who` (a device's token). */
  const server = () => {
    const accounts = new Accounts({ pbUrl: QUILL });
    servers.push(accounts);
    const tool = async (who: { pb: PocketBase }, name: string, args: Record<string, unknown>) =>
      (await accounts.use(tokenOf(who.pb), (n) => run(n, name, args, (id) => `/n/${id}`), name !== 'read_page' && name !== 'list_pages')) as { result: Record<string, any>; sent: boolean }; // eslint-disable-line @typescript-eslint/no-explicit-any
    return { accounts, tool };
  };
  const para = (doc: Y.Doc, at: number, words: string) => {
    const el = new Y.XmlElement('paragraph');
    el.insert(0, [new Y.XmlText(words)]);
    doc.getXmlFragment(CONTENT).insert(at, [el]);
  };

  it('keeps an agent’s edits and two devices’ (one offline) to the same page', async () => {
    const email = await person();
    const a = await device(email);
    let online = true;
    const b = await device(email, new IDBFactory(), { online: () => online });
    const { tool } = server();

    const made = await tool(a, 'create_page', { title: 'Plan', markdown: 'Agent first' });
    expect(made.sent).toBe(true);
    const id = made.result.made.id as string;
    await until('the page on both devices', () => toMarkdown(a.sync.doc(id)) === 'Agent first' && toMarkdown(b.sync.doc(id)) === 'Agent first');

    online = false;
    await b.sync.kick();
    para(b.sync.doc(id), 0, 'Offline phone');
    para(a.sync.doc(id), 1, 'Computer typing');
    const added = await tool(a, 'append', { page: 'Plan', markdown: '- [ ] Agent to-do' });
    expect(added.sent).toBe(true);
    await until('a sees the agent', () => toMarkdown(a.sync.doc(id)).includes('Agent to-do'));

    online = true;
    await b.sync.kick();
    const want = ['Offline phone', 'Agent first', 'Computer typing', '- [ ] Agent to-do'];
    await until('every edit everywhere', () => [a, b].every((d) => want.every((w) => toMarkdown(d.sync.doc(id)).includes(w))), 5000);
    // The server's copy has them all too, as the next call reads.
    const read = await tool(a, 'read_page', { page: id });
    for (const w of want) expect(read.result.markdown).toContain(w);
    expect(toMarkdown(a.sync.doc(id))).toBe(toMarkdown(b.sync.doc(id)));
  });

  it('makes a database whose rows and values reach the devices, and leaves nothing of a call that fails', async () => {
    const email = await person();
    const a = await device(email);
    const { tool } = server();
    const out = await tool(a, 'create_database', { title: 'Books', columns: [{ name: 'Pages', type: 'number' }], rows: [{ title: 'Dune', values: { Pages: 412 } }] });
    const db = out.result.made.id as string;
    await until('the row on the device', () => rowsOf(readTree(a.sync.doc(TREE)), a.sync.doc(TREE), db, columnsOf(a.sync.doc(TREE), db)).length === 1);
    const cols = columnsOf(a.sync.doc(TREE), db);
    expect(show(cols[0], rowsOf(readTree(a.sync.doc(TREE)), a.sync.doc(TREE), db, cols)[0].values.get(cols[0].id))).toBe('412');

    await expect(tool(a, 'add_rows', { database: db, rows: [{ title: 'Fine' }, { title: 'Bad', values: { Pages: 'lots' } }] })).rejects.toThrow(ToolError);
    await sleep(500);
    expect([...readTree(a.sync.doc(TREE)).notes.values()].map((n) => n.title).sort()).toEqual(['Books', 'Dune']);
  });

  it('keeps an image an agent gives as the person’s own file, shown on their devices, and none of a call that fails', async () => {
    const a = await device(await person());
    const other = await device(await person());
    const { accounts } = server();
    const token = tokenOf(a.pb);
    const png = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString('base64')}`;
    const call = async (name: string, args: Record<string, unknown>) =>
      bringImages(args, await accounts.images(token), (x) => accounts.use(token, (n) => run(n, name, x, (id) => id) as Record<string, any>)); // eslint-disable-line @typescript-eslint/no-explicit-any
    const id = (await call('create_page', { title: 'Trip', icon: png, markdown: `Look\n![A dot](${png})` })).result.made.id as string;
    await until('the page on the device', () => !!readTree(a.sync.doc(TREE)).notes.get(id)?.icon);
    const file = readTree(a.sync.doc(TREE)).notes.get(id)!.icon!.slice(2);
    expect([...new Uint8Array((await a.files.read(file))!.data)]).toEqual([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    await until('the text on the device', () => toMarkdown(a.sync.doc(id)) === `Look\n\n![A dot](quill-file:${file})`);
    expect(await other.files.read(file)).toBeUndefined();

    await expect(call('update_page', { page: 'Nowhere', icon: png })).rejects.toThrow(/No page/);
    await expect(call('update_page', { page: id, icon: 'quill-file:aaaaaaaaaaaaaaa' })).rejects.toThrow(/no file/);
    expect(await a.pb.collection('quill_files').getFullList()).toHaveLength(1);
  });

  it('acts only as the person whose token it’s given', async () => {
    const a = await device(await person());
    const other = await device(await person());
    const { tool, accounts } = server();
    const mine = (await tool(a, 'create_page', { title: 'Private' })).result.made.id as string;
    expect((await tool(other, 'list_pages', {})).result.pages).toEqual([]);
    await expect(tool(other, 'read_page', { page: mine })).rejects.toThrow(/No page/);
    await expect(accounts.use('not-a-token', () => 1)).rejects.toThrow(SignedOut);
    expect(readTree(other.sync.doc(TREE)).notes.size).toBe(0);
  });
});

const descendantsOf = (tree: Y.Doc, id: string) => {
  const t = readTree(tree);
  const out = [id];
  for (let i = 0; i < out.length; i++) for (const k of t.kids.get(out[i]) ?? []) out.push(k.id);
  return out;
};
