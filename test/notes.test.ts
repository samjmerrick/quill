import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { ancestors, children, CONTENT, createNote, inTrash, noteText, purgeNote, readTree, search, setNote, trash } from '../src/lib/notes';

const para = (doc: Y.Doc, text: string) => {
  const p = new Y.XmlElement('paragraph');
  p.insert(0, [new Y.XmlText(text)]);
  doc.getXmlFragment(CONTENT).push([p]);
};

describe('the page tree', () => {
  it('nests notes in notes and never puts one inside itself', () => {
    const tree = new Y.Doc();
    const a = createNote(tree, '', 'A');
    const b = createNote(tree, a, 'B');
    const c = createNote(tree, b, 'C');
    setNote(tree, a, { parent: c });
    const t = readTree(tree);
    expect(t.notes.get(a)?.parent).toBe('');
    expect(ancestors(t, c).map((n) => n.title)).toEqual(['A', 'B']);
    expect(children(t, a).map((n) => n.id)).toEqual([b]);
  });

  it('breaks a loop made by two devices moving notes into each other at once', () => {
    const one = new Y.Doc();
    const a = createNote(one, '', 'A');
    const b = createNote(one, '', 'B');
    const two = new Y.Doc();
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one));
    setNote(one, a, { parent: b });
    setNote(two, b, { parent: a });
    Y.applyUpdate(one, Y.encodeStateAsUpdate(two));
    const t = readTree(one);
    expect([t.notes.get(a)?.parent, t.notes.get(b)?.parent].filter((p) => p === '').length).toBeGreaterThan(0);
    expect(ancestors(t, a).length + ancestors(t, b).length).toBeLessThan(2);
  });

  it('trashes a note with the pages inside it, and deletes them all for good', () => {
    const tree = new Y.Doc();
    const a = createNote(tree, '', 'A');
    const b = createNote(tree, a, 'In A');
    setNote(tree, a, { trashed: 1 });
    let t = readTree(tree);
    expect(inTrash(t, b)).toBe(true);
    expect(trash(t).map((n) => n.id)).toEqual([a]);
    expect(children(t, '')).toEqual([]);
    expect(purgeNote(tree, a).sort()).toEqual([a, b].sort());
    t = readTree(tree);
    expect(t.notes.size).toBe(0);
  });

  it('keeps a rename on one device and a move on another', () => {
    const one = new Y.Doc();
    const p = createNote(one, '', 'P');
    const n = createNote(one, '', 'Old');
    const two = new Y.Doc();
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one));
    setNote(one, n, { title: 'New' });
    setNote(two, n, { parent: p });
    Y.applyUpdate(one, Y.encodeStateAsUpdate(two));
    expect(readTree(one).notes.get(n)).toMatchObject({ title: 'New', parent: p });
  });
});

describe('search', () => {
  it('finds every word in titles or text, titles first, and skips the trash', () => {
    const tree = new Y.Doc();
    const docs = new Map<string, Y.Doc>();
    const note = (title: string, text: string, parent = '') => {
      const id = createNote(tree, parent, title);
      const d = new Y.Doc();
      para(d, text);
      docs.set(id, d);
      return id;
    };
    const inText = note('Shopping', 'eggs and garden seeds');
    const inTitle = note('Garden plans', 'roses');
    const old = note('Old', 'x');
    note('Garden old', 'x', old);
    setNote(tree, old, { trashed: 1 });
    const hits = search(readTree(tree), (id) => noteText(docs.get(id)!), 'garden');
    expect(hits.map((h) => h.note.id)).toEqual([inTitle, inText]);
    expect(hits[1].snippet.slice(hits[1].at, hits[1].at + hits[1].len)).toBe('garden');
    expect(search(readTree(tree), (id) => noteText(docs.get(id)!), 'eggs roses')).toEqual([]);
  });

  it('ends a long preview on a whole word, with "…"', () => {
    const tree = new Y.Doc();
    const long = `seeds ${'potatoes '.repeat(30)}`.trim();
    const texts: Record<string, string> = {};
    const add = (title: string, text: string) => { texts[createNote(tree, '', title)] = text; };
    add('Long', long);
    add('Exact', `seeds ${'x'.repeat(154)}`);
    add('One word', `seeds${'x'.repeat(200)}`);
    const by = Object.fromEntries(search(readTree(tree), (id) => texts[id] ?? '', 'seeds').map((h) => [h.note.title, h.snippet]));
    expect(by.Long).toMatch(/^seeds (potatoes )+potatoes…$/);
    expect(by.Long.length).toBeLessThanOrEqual(161);
    expect(by.Exact).toBe(`seeds ${'x'.repeat(154)}`);
    expect(by['One word']).toBe(`seeds${'x'.repeat(155)}…`);
    expect(search(readTree(tree), (id) => texts[id] ?? '', 'long')[0].snippet).toBe(by.Long); // found by its title
  });
});
