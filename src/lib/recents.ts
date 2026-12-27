// The pages this person opened last, for Recents in the sidebar. They follow the person from device to device but are
// nobody else's business, so they're a document (RECENTS) among their private notes, also for the pages of a workspace:
// nothing of them is kept where the others in it could read it.
//
// The document has a map for each home (the private notes, or a workspace), of a note's id to when it was opened. Each
// note is a key of its own, so pages opened on two devices at once, or offline, all stay.
import type * as Y from 'yjs';
import { inTrash, type Note, type Tree } from './notes';

export const RECENTS = 'recents';
const SHOWN = 5;
const KEEP = 20; // more than are shown, for when some are in the trash or deleted

const opened = (doc: Y.Doc, workspace: string) => doc.getMap<number>(`opened:${workspace}`);
const newest = (m: Y.Map<number>) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

/** Notes that a page was opened. Nothing is written when it's the newest already, as after a reload. */
export function noteOpened(doc: Y.Doc, workspace: string, id: string, now = Date.now()) {
  const m = opened(doc, workspace);
  const was = newest(m);
  if (was[0]?.[0] === id) return;
  doc.transact(() => {
    m.set(id, Math.max(now, (was[0]?.[1] ?? 0) + 1)); // first, also when another device's clock is ahead
    for (const [old] of was.filter(([k]) => k !== id).slice(KEEP - 1)) m.delete(old);
  });
}

/** The pages opened last, newest first: not `current` (the one open now), nor any in the trash. */
export function recents(doc: Y.Doc, workspace: string, t: Tree, current = ''): Note[] {
  return newest(opened(doc, workspace)).map(([id]) => t.notes.get(id))
    .filter((n): n is Note => !!n && n.id !== current && !n.template && !inTrash(t, n.id)).slice(0, SHOWN);
}
