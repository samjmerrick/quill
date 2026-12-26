// Files in notes, without PocketBase: what notes point at, their Markdown, the Files column and covers. Uploading,
// downloading and deleting are in test/sync.pb.test.ts.
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { addColumn, addFiles, addTemplate, columnsOf, describeRow, filesIn, newEntry, removeFile, rowsOf, show } from '../src/lib/databases';
import { Files, fileId, isFileId, MAX_SIZE, openFileStore, sizeText, TooBig, usedBy, usedFiles, usedInText, usedInTree } from '../src/lib/files';
import { CONTENT, coverOf, createNote, notesOf, readTree, setCover, TREE } from '../src/lib/notes';
import { toMarkdown } from '../src/lib/readable';

const image = (file: string, caption = '', width = 100) => {
  const el = new Y.XmlElement('image');
  el.setAttribute('file', file);
  el.setAttribute('caption', caption);
  el.setAttribute('width', width as unknown as string);
  return el;
};
const chip = (file: string, name: string) => {
  const p = new Y.XmlElement('paragraph');
  const c = new Y.XmlElement('fileChip');
  for (const [k, v] of Object.entries({ file, name, size: '2048', type: 'application/pdf' })) c.setAttribute(k, v);
  p.insert(0, [new Y.XmlText('See '), c]);
  return p;
};

describe('files', () => {
  it('makes ids PocketBase accepts', () => {
    const ids = new Set(Array.from({ length: 200 }, fileId));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(isFileId(id)).toBe(true);
    expect(isFileId('abc')).toBe(false);
  });

  it('writes images and files in a note as Markdown that points at them', () => {
    const text = new Y.Doc();
    const a = fileId();
    const b = fileId();
    text.getXmlFragment(CONTENT).push([image(a, 'The [beach]'), chip(b, 'tickets.pdf')]);
    expect(toMarkdown(text)).toBe(`![The beach](quill-file:${a})\n\nSee [tickets.pdf](quill-file:${b})`);
  });

  it('finds the files notes use: in their text, as covers and in Files cells', () => {
    const tree = new Y.Doc();
    const [img, att, cov, cell] = [fileId(), fileId(), fileId(), fileId()];
    const page = createNote(tree, '', 'Page');
    const text = new Y.Doc();
    text.getXmlFragment(CONTENT).push([image(img), chip(att, 'a.pdf')]);
    setCover(tree, page, { file: cov });
    const db = createNote(tree, page, 'Books', 'database');
    const col = addColumn(tree, db, 'files');
    const row = createNote(tree, db, 'Dune');
    addFiles(tree, row, col, [{ id: cell, name: 'notes.pdf', type: 'application/pdf', size: 10 }]);
    expect([...usedInText(text)].sort()).toEqual([img, att].sort());
    expect([...usedInTree(tree)].sort()).toEqual([cov, cell].sort());
    expect([...usedInTree(tree, [row])]).toEqual([cell]);
    const docs = new Map([[TREE, tree], [page, text]]);
    expect([...usedBy(tree, docs, [page])].sort()).toEqual([img, att, cov].sort());
    expect(usedFiles(docs).size).toBe(4);
  });

  it('keeps a page cover and its position in the tree', () => {
    const tree = new Y.Doc();
    const id = createNote(tree, '', 'Trip');
    expect(coverOf(tree, id)).toBeNull();
    const f = fileId();
    setCover(tree, id, { file: f });
    expect(coverOf(tree, id)).toEqual({ file: f, y: 50 });
    setCover(tree, id, { y: 130 });
    expect(coverOf(tree, id)).toEqual({ file: f, y: 100 });
    setCover(tree, id, { y: 12.345 });
    expect(coverOf(tree, id)?.y).toBe(12.3);
    setCover(tree, id, null);
    expect(coverOf(tree, id)).toBeNull();
    expect(readTree(tree).notes.get(id)?.title).toBe('Trip');
  });

  it('holds files in a Files column, one key each, written out with references', () => {
    const tree = new Y.Doc();
    const db = createNote(tree, '', 'Books', 'database');
    const col = addColumn(tree, db, 'files');
    const row = createNote(tree, db, 'Dune');
    const [a, b] = [fileId(), fileId()];
    addFiles(tree, row, col, [{ id: a, name: 'notes.pdf', type: 'application/pdf', size: 2048 }, { id: b, name: 'cover.jpg', type: 'image/jpeg', size: 9 }]);
    const cols = columnsOf(tree, db);
    const [r] = rowsOf(readTree(tree), tree, db, cols);
    expect(show(cols[0], r.values.get(col))).toBe('notes.pdf, cover.jpg');
    expect(filesIn(notesOf(tree).get(row), col).map((f) => f.name)).toEqual(['notes.pdf', 'cover.jpg']);
    expect(describeRow(tree, readTree(tree).notes.get(row)!)).toBe(`Files: [notes.pdf](quill-file:${a}), [cover.jpg](quill-file:${b})`);
    removeFile(tree, row, col, a);
    expect(filesIn(notesOf(tree).get(row), col).map((f) => f.id)).toEqual([b]);
  });

  it('gives a row made from a template the template’s files (the same files, not copies)', () => {
    const tree = new Y.Doc();
    const db = createNote(tree, '', 'Books', 'database');
    const col = addColumn(tree, db, 'files');
    const tpl = addTemplate(tree, db, 'Template');
    const f = fileId();
    addFiles(tree, tpl, col, [{ id: f, name: 'form.pdf', type: 'application/pdf', size: 1 }]);
    const docs = new Map<string, Y.Doc>();
    const row = newEntry(tree, db, tpl, (id) => docs.get(id) ?? docs.set(id, new Y.Doc()).get(id)!);
    expect(filesIn(notesOf(tree).get(row), col).map((x) => x.id)).toEqual([f]);
  });

  it('refuses a file over the size limit, and shows sizes as people read them', async () => {
    const files = new Files(null as never, await openFileStore('limits'), { owner: 'x', online: () => false });
    await files.open();
    expect(() => files.add(new Blob([new Uint8Array(MAX_SIZE + 1)]), 'big.mov')).toThrow(TooBig);
    const ok = files.add(new Blob(['hi'], { type: 'text/plain' }), 'hi.txt');
    expect(files.state(ok.id)).toBe('waiting');
    expect(new TextDecoder().decode((await files.read(ok.id))!.data)).toBe('hi');
    expect(sizeText(820)).toBe('820 B');
    expect(sizeText(14_200)).toBe('14 KB');
    expect(sizeText(3_240_000)).toBe('3.2 MB');
    expect(sizeText(MAX_SIZE)).toBe('21 MB');
  });
});
