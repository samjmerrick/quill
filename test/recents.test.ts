import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createNote, readTree, setNote } from '../src/lib/notes';
import { noteOpened, recents } from '../src/lib/recents';

describe('recents', () => {
  const tree = new Y.Doc();
  const ids = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((t) => createNote(tree, '', t));
  const names = (doc: Y.Doc, current = '', workspace = '') => recents(doc, workspace, readTree(tree), current).map((n) => n.title).join('');

  it('lists the last five opened, newest first, without the one open now', () => {
    const doc = new Y.Doc();
    ids.forEach((id, i) => noteOpened(doc, '', id, 100 + i));
    expect(names(doc)).toBe('GFEDC');
    expect(names(doc, ids[6])).toBe('FEDCB');
    noteOpened(doc, '', ids[1], 200);
    expect(names(doc, ids[1])).toBe('GFEDC');
  });

  it('leaves out pages in the trash or deleted, and brings back one that’s restored', () => {
    const doc = new Y.Doc();
    noteOpened(doc, '', ids[0], 1);
    noteOpened(doc, '', 'gone', 2);
    setNote(tree, ids[0], { trashed: 5 });
    expect(names(doc)).toBe('');
    setNote(tree, ids[0], { trashed: 0 });
    expect(names(doc)).toBe('A');
  });

  it('keeps each workspace’s apart', () => {
    const doc = new Y.Doc();
    noteOpened(doc, '', ids[0]);
    noteOpened(doc, 'ws', ids[1]);
    expect([names(doc), names(doc, '', 'ws')]).toEqual(['A', 'B']);
  });

  it('writes nothing for the page opened last, puts a new one first past a clock that’s ahead, and keeps only the newest', () => {
    const doc = new Y.Doc();
    noteOpened(doc, '', ids[0], 1000);
    let writes = 0;
    doc.on('update', () => writes++);
    noteOpened(doc, '', ids[0], 2000);
    expect(writes).toBe(0);
    noteOpened(doc, '', ids[1], 500);
    expect(names(doc)).toBe('BA');
    for (let i = 0; i < 50; i++) noteOpened(doc, '', `n${i}`, 3000 + i);
    expect(doc.getMap('opened:').size).toBe(20);
  });
});
