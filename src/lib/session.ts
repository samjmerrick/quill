// One home's notes on this device, a signed-in person's private ones or a workspace's: their Sync (sync.ts), plus what
// the views read from it. spaces.ts opens one for each.
import { createContext } from 'preact';
import { useContext, useEffect, useState } from 'preact/hooks';
import type * as Y from 'yjs';
import { copiedWith, copyTo } from './pages';
import { Files, openFileStore, usedBy, usedFiles } from './files';
import { descendants, newId, noteText, purgeNote, readTree, setNote, TREE, type Tree } from './notes';
import { pb } from './pb';
import { RECENTS } from './recents';
import { describe } from './readable';
import { openStore } from './store';
import { Sync } from './sync';
import type { Home } from './workspaces';

const TOUCH_EVERY = 20_000; // how often typing in a note moves its "edited" time on

export class Session {
  private texts = new Map<string, string>();
  private touched = new Map<string, number>();
  private tree: Tree | null = null;
  private stops: Array<() => void> = [];

  private constructor(readonly sync: Sync, readonly files: Files) {}

  static async open(home: Home): Promise<Session> {
    // A workspace's are kept apart per person too, for a device two of its people share.
    const name = home.workspace ? `${home.owner}-${home.workspace}` : home.owner;
    const store = await openStore(`quill-${name}`);
    let tree: Y.Doc | null = null;
    const sync = new Sync(pb, store, {
      ...home,
      client: newId(),
      online: () => navigator.onLine,
      describe: (key, doc) => describe(tree!)(key, doc),
    });
    tree = sync.doc(TREE);
    const files = new Files(pb, await openFileStore(`quill-files-${name}`), { ...home, online: () => navigator.onLine });
    const s = new Session(sync, files);
    await sync.open();
    await files.open();
    s.watch();
    return s;
  }

  get treeDoc() { return this.sync.doc(TREE); }

  /** The page tree, read once per change. */
  get read(): Tree { return (this.tree ??= readTree(this.treeDoc)); }

  /** A note's plain text, for search and previews. */
  text(id: string): string {
    let t = this.texts.get(id);
    if (t === undefined) {
      const doc = this.sync.docs.get(id);
      t = doc ? noteText(doc) : '';
      this.texts.set(id, t);
    }
    return t;
  }

  /** Deletes a note and everything inside it for good, on every device, and then the files only they used. */
  purge(id: string) {
    const ids = descendants(this.read, id);
    const used = usedBy(this.treeDoc, this.sync.docs, ids);
    for (const n of purgeNote(this.treeDoc, id)) void this.sync.purge(n);
    void this.files.forget(used).then(() => this.collect());
  }

  /** Moves a page, with the pages inside it, to another home's notes (inside its page `parent`, '' for the top level).
   *  It's copied there and the original goes to this home's trash, from where it can still be restored. Returns the
   *  copy's id. Throws, changing nothing, if a file it uses can't be had now. */
  async moveTo(to: Session, id: string, parent = ''): Promise<string> {
    const kept = [];
    for (const f of usedBy(this.treeDoc, this.sync.docs, copiedWith(this.treeDoc, id))) {
      const k = await this.files.read(f);
      if (k) kept.push(k);
      else if (this.files.state(f) !== 'missing') throw new Error('One of its files isn’t on this device. Try again once you’re online.');
    }
    const files = new Map(kept.map((k) => [k.id, to.files.add(new Blob([k.data], { type: k.type }), k.name).id]));
    const set = (s: Session) => ({ tree: s.treeDoc, text: (n: string) => s.sync.doc(n) });
    const copy = copyTo(set(this), set(to), id, parent, files);
    setNote(this.treeDoc, id, { trashed: Date.now() });
    return copy;
  }

  /** Once caught up with the other devices, deletes the files notes deleted for good used that nothing uses now. */
  private collect() {
    if (this.sync.status === 'synced' && this.files.candidates) void this.files.collect(usedFiles(this.sync.docs));
  }

  private watch() {
    const { sync, files } = this;
    let was = sync.status;
    this.stops.push(sync.onChange(() => {
      if (sync.status === was) return;
      was = sync.status;
      if (was === 'synced') { void files.kick(); this.collect(); }
    }));
    this.stops.push(sync.onDoc((key, local) => {
      if (key === TREE) { this.tree = null; return; }
      if (key === RECENTS) return;
      this.texts.delete(key);
      if (!local) return;
      const now = Date.now();
      if (now - (this.touched.get(key) ?? 0) < TOUCH_EVERY) return;
      this.touched.set(key, now);
      setNote(this.treeDoc, key, { updated: now });
    }));
    const kick = () => { void sync.kick(); void files.kick(); };
    const away = () => { if (document.visibilityState === 'hidden') void sync.saveNow(); else kick(); };
    const leave = () => void sync.saveNow();
    addEventListener('online', kick);
    addEventListener('offline', kick);
    document.addEventListener('visibilitychange', away);
    addEventListener('pagehide', leave);
    this.stops.push(() => {
      removeEventListener('online', kick);
      removeEventListener('offline', kick);
      document.removeEventListener('visibilitychange', away);
      removeEventListener('pagehide', leave);
    });
  }

  async close() {
    for (const s of this.stops) s();
    await this.sync.stop();
    await this.files.stop();
  }
}

export const SessionCtx = createContext<Session>(null!);

/** The session, re-rendering on every change to it. */
export function useSession(): Session {
  const s = useContext(SessionCtx);
  const [, bump] = useState(0);
  useEffect(() => {
    let queued = false;
    // Many changes arrive together while catching up; draw once per frame.
    return s.sync.onChange(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; bump((n) => n + 1); });
    });
  }, [s]);
  return s;
}
