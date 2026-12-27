// The sample notes as records, for a first visit. Made in memory with the agents' tools, like those of `quill sample-data`.
import * as Y from 'yjs';
import { fill } from '../agent/sample';
import { run, type Notes } from '../agent/tools';
import { fileId, REF } from '../lib/files';
import { setNote, TREE } from '../lib/notes';
import type { Rows } from './server';

const toB64 = (u: Uint8Array) => {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};

export async function seed(owner: string): Promise<Rows> {
  const home = { owner, workspace: '' };
  const docs = new Map<string, Y.Doc>();
  const doc = (id: string) => { let d = docs.get(id); if (!d) docs.set(id, d = new Y.Doc()); return d; };
  const notes: Notes = { tree: doc(TREE), doc };
  const files: NonNullable<Rows['quill_files']> = [];
  const keep = (svg: string) => {
    const data = new TextEncoder().encode(svg).buffer;
    const id = fileId();
    files.push({ id, ...home, name: 'cover.svg', type: 'image/svg+xml', size: data.byteLength, data });
    return REF + id;
  };
  const first = await fill(async (tool, args) => run(notes, tool, typeof args.cover === 'string' ? { ...args, cover: keep(args.cover) } : args, (id) => id));
  setNote(notes.tree, first, { updated: Date.now() + 1 }); // the app opens the one changed last
  return {
    quill_docs: [...docs].map(([key, d]) => ({ id: fileId(), ...home, key, state: toB64(Y.encodeStateAsUpdate(d)), title: '', markdown: '' })),
    quill_files: files,
  };
}
