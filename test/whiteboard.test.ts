import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { readRefs } from '../src/lib/backlinks';
import { createNote, noteText, readTree, TREE } from '../src/lib/notes';
import { duplicate } from '../src/lib/pages';
import { jsonToMarkdown, noteMarkdown } from '../src/lib/readable';
import { yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap';
import {
  addCard, addItem, boardOf, bounds, boardMarkdown, cardsOf, duplicateItems, edgeToward, linePath, moveItems, placeMissing, readBoard, removeItems, setItem, setText,
  richOf, snap, textOf, toBack, toFront, watchCards, WHITEBOARD,
} from '../src/lib/whiteboard';

const line = (d: Y.Doc, id: string, n: number) => (richOf(d, id)!.get(n) as Y.XmlElement).get(0) as Y.XmlText;
const sync = (a: Y.Doc, b: Y.Doc) => { Y.applyUpdate(b, Y.encodeStateAsUpdate(a)); Y.applyUpdate(a, Y.encodeStateAsUpdate(b)); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('whiteboard items', () => {
  it('adds, reads and changes items, each in front of the last', () => {
    const doc = new Y.Doc();
    const a = addItem(doc, 'sticky', { x: 10, y: 20, colour: 'pink' }, 'Hello');
    const b = addItem(doc, 'shape', { x: 300, y: 0, shape: 'ellipse' });
    const items = readBoard(doc);
    expect(items.map((i) => i.id)).toEqual([a, b]);
    expect(items[0]).toMatchObject({ type: 'sticky', x: 10, y: 20, w: 180, h: 160, colour: 'pink', text: 'Hello' });
    expect(items[1]).toMatchObject({ type: 'shape', shape: 'ellipse', colour: 'yellow' });
    setItem(doc, a, { w: 5, colour: 'blue' });
    expect(readBoard(doc)[0]).toMatchObject({ w: 24, colour: 'blue' });
    toBack(doc, [b]);
    expect(readBoard(doc).map((i) => i.id)).toEqual([b, a]);
    toFront(doc, [b]);
    expect(readBoard(doc).map((i) => i.id)).toEqual([a, b]);
  });

  it('edits text as a change where it differs, so typing elsewhere in it at the same time is kept', () => {
    const one = new Y.Doc();
    const two = new Y.Doc();
    const id = addItem(one, 'shape', {}, 'buy milk');
    sync(one, two);
    setText(textOf(one, id)!, 'buy oat milk');
    setText(textOf(two, id)!, 'buy milk today');
    sync(one, two);
    expect(readBoard(one)[0].text).toBe('buy oat milk today');
    expect(readBoard(two)[0].text).toBe('buy oat milk today');
  });

  it('keeps a sticky’s rich text, formatted on two devices at once', () => {
    const one = new Y.Doc();
    const two = new Y.Doc();
    const id = addItem(one, 'sticky', {}, 'buy milk\nand bread');
    expect(readBoard(one)[0]).toMatchObject({ rich: true, text: 'buy milk\nand bread' });
    sync(one, two);
    line(one, id, 0).insert(4, 'oat', { bold: {} });
    line(one, id, 0).insert(7, ' ');
    line(two, id, 1).format(4, 5, { italic: {} });
    sync(one, two);
    for (const d of [one, two]) {
      expect(readBoard(d)[0].text).toBe('buy oat milk\nand bread');
      expect(boardMarkdown(d, () => '', (f) => jsonToMarkdown(yXmlFragmentToProsemirrorJSON(f)))).toBe('- buy **oat** milk\n\n  and *bread*');
    }
    // A sticky made before stickies had rich text keeps its plain text.
    const old = new Y.Doc();
    const m = new Y.Map<unknown>();
    boardOf(old).set('s1', m);
    m.set('t', 'sticky');
    m.set('text', new Y.Text('plain'));
    expect(readBoard(old)[0]).toMatchObject({ rich: false, text: 'plain' });
    expect(richOf(old, 's1')).toBeNull();
  });

  it('keeps a move on one device and a colour change on another', () => {
    const one = new Y.Doc();
    const two = new Y.Doc();
    const id = addItem(one, 'sticky', { x: 0, y: 0 });
    sync(one, two);
    moveItems(one, [id], 50, 60);
    setItem(two, id, { colour: 'green' });
    sync(one, two);
    expect(readBoard(two)[0]).toMatchObject({ x: 50, y: 60, colour: 'green' });
  });

  it('takes lines off with what they join, and moves only the free ends of lines', () => {
    const doc = new Y.Doc();
    const a = addItem(doc, 'sticky', { x: 0, y: 0 });
    const b = addItem(doc, 'sticky', { x: 400, y: 0 });
    const join = addItem(doc, 'line', { from: { item: a }, to: { item: b } });
    const free = addItem(doc, 'line', { from: { item: a }, to: { x: 100, y: 500 } });
    moveItems(doc, [free], 10, 10);
    expect(readBoard(doc).find((i) => i.id === free)!.to).toMatchObject({ x: 110, y: 510 });
    expect(removeItems(doc, [b]).sort()).toEqual([b, join].sort());
    expect(readBoard(doc).map((i) => i.id)).toEqual([a, free]);
  });

  it('duplicates items, joining a copied line to the copies', () => {
    const doc = new Y.Doc();
    const a = addItem(doc, 'sticky', { x: 0, y: 0 }, 'A');
    const b = addItem(doc, 'sticky', { x: 400, y: 0 }, 'B');
    addItem(doc, 'line', { from: { item: a }, to: { item: b } }, 'next');
    const c = addItem(doc, 'shape', { x: 0, y: 400 });
    const line2 = addItem(doc, 'line', { from: { item: a }, to: { item: c } });
    const ids = readBoard(doc).filter((i) => i.id !== c && i.id !== line2).map((i) => i.id);
    const copies = duplicateItems(doc, [...ids, line2]);
    const all = new Map(readBoard(doc).map((i) => [i.id, i]));
    const [ca, cb, cl, cl2] = copies.map((id) => all.get(id)!);
    expect(ca).toMatchObject({ x: 24, y: 24, text: 'A' });
    expect(cb.text).toBe('B');
    expect(cl).toMatchObject({ from: { item: ca.id }, to: { item: cb.id }, text: 'next' });
    // Joined to something not copied: a free end where it was, moved along.
    expect(cl2.from.item).toBe(ca.id);
    expect(cl2.to.item).toBe('');
    expect(cl2.to.y).toBeGreaterThan(400);
    // The copy's text is its own.
    setText(textOf(doc, ca.id)!, 'A2');
    expect(all.get(a)!.text).toBe('A');
    expect(readBoard(doc).find((i) => i.id === a)!.text).toBe('A');
  });

  it('draws lines between the edges of what they join', () => {
    const doc = new Y.Doc();
    const a = addItem(doc, 'shape', { x: 0, y: 0, w: 100, h: 100 });
    const b = addItem(doc, 'shape', { x: 300, y: 0, w: 100, h: 100, shape: 'ellipse' });
    const l = addItem(doc, 'line', { from: { item: a }, to: { item: b }, style: 'straight' });
    const items = readBoard(doc);
    const p = linePath(items, items.find((i) => i.id === l)!);
    expect(p.a).toEqual({ x: 100, y: 50 });
    expect(p.b).toEqual({ x: 300, y: 50 });
    expect(p.d).toBe('M 100 50 L 300 50');
    const diamond = { ...items[0], shape: 'diamond' as const };
    expect(edgeToward(diamond, { x: 50, y: -500 })).toEqual({ x: 50, y: 0 });
    setItem(doc, l, { style: 'elbow' });
    const e = readBoard(doc);
    expect(linePath(e, e.find((i) => i.id === l)!).d).toBe('M 100 50 L 200 50 L 200 50 L 300 50');
    expect(bounds(e)).toEqual({ x: 0, y: 0, w: 400, h: 100 });
  });
});

describe('pages on a whiteboard', () => {
  it('gives a card to every page inside the board that has none', () => {
    const tree = new Y.Doc();
    const board = createNote(tree, '', 'Plan', WHITEBOARD);
    const doc = new Y.Doc();
    const p1 = createNote(tree, board, 'One');
    const p2 = createNote(tree, board, 'Two');
    addCard(doc, p1, 0, 0);
    expect(placeMissing(readTree(tree), doc, board)).toBe(1);
    expect(cardsOf(doc)).toEqual(new Set([p1, p2]));
    expect(placeMissing(readTree(tree), doc, board)).toBe(0);
  });

  it('moves a page inside the board to the trash when its card is taken off, and back on undo', async () => {
    const tree = new Y.Doc();
    const board = createNote(tree, '', 'Plan', WHITEBOARD);
    const elsewhere = createNote(tree, '', 'Elsewhere');
    const inside = createNote(tree, board, 'Inside');
    const doc = new Y.Doc();
    const c1 = addCard(doc, inside, 0, 0);
    const c2 = addCard(doc, elsewhere, 300, 0);
    const trashed: string[][] = [];
    const stop = watchCards(doc, tree, board, (ids) => trashed.push(ids), 5);
    const undo = new Y.UndoManager(boardOf(doc));
    removeItems(doc, [c1, c2]);
    await sleep(20);
    expect(trashed).toEqual([[inside]]);
    expect(readTree(tree).notes.get(inside)!.trashed).toBeGreaterThan(0);
    expect(readTree(tree).notes.get(elsewhere)!.trashed).toBe(0);
    undo.undo();
    await sleep(20);
    expect(readTree(tree).notes.get(inside)!.trashed).toBe(0);
    stop();
  });

  it('is searchable, readable as Markdown and linked from the pages it shows', () => {
    const tree = new Y.Doc();
    const board = createNote(tree, '', 'Plan', WHITEBOARD);
    const page = createNote(tree, board, 'Kitchen notes');
    const doc = new Y.Doc();
    const a = addItem(doc, 'text', { x: 0, y: 0 }, 'Q1 plan');
    const b = addItem(doc, 'sticky', { x: 0, y: 100 }, 'Ship the\nwhiteboard');
    const c = addCard(doc, page, 0, 300);
    addItem(doc, 'line', { from: { item: b }, to: { item: c } }, 'needs');
    addItem(doc, 'line', { from: { item: a }, to: { item: b }, arrows: 'none' });
    expect(noteText(doc)).toContain('Ship the\nwhiteboard');
    expect(boardMarkdown(doc, (id) => readTree(tree).notes.get(id)!.title)).toBe([
      '- **Q1 plan**',
      '- Ship the whiteboard',
      `- [Kitchen notes](quill-page:${page})`,
      '- Ship the whiteboard → Kitchen notes (needs)',
      '- Q1 plan — Ship the whiteboard',
    ].join('\n'));
    expect(noteMarkdown(board, doc, tree)).toContain('Kitchen notes');
    expect(readRefs(doc)).toEqual([{ to: page, line: [] }]);
  });

  it('duplicates a board with its items, cards showing the copies of pages copied along', () => {
    const tree = new Y.Doc();
    const docs = new Map<string, Y.Doc>([[TREE, tree]]);
    const text = (id: string) => { let d = docs.get(id); if (!d) { d = new Y.Doc(); docs.set(id, d); } return d; };
    const board = createNote(tree, '', 'Plan', WHITEBOARD);
    const page = createNote(tree, board, 'Inside');
    const other = createNote(tree, '', 'Other');
    const s = addItem(text(board), 'sticky', {}, 'Hi');
    const c = addCard(text(board), page, 0, 300);
    addCard(text(board), other, 300, 300);
    addItem(text(board), 'line', { from: { item: s }, to: { item: c } });

    const plain = duplicate(tree, text, board, false);
    const items = readBoard(text(plain));
    expect(readTree(tree).notes.get(plain)!.kind).toBe(WHITEBOARD);
    expect(items.map((i) => i.type)).toEqual(['sticky', 'card', 'card', 'line']);
    expect(cardsOf(text(plain))).toEqual(new Set([page, other])); // the page inside wasn't copied: the card shows it
    const line = items[3];
    expect([line.from.item, line.to.item]).toEqual([items[0].id, items[1].id]);

    const deep = duplicate(tree, text, board, true);
    const t = readTree(tree);
    const copy = (t.kids.get(deep) ?? []).find((n) => n.title === 'Inside')!;
    expect(cardsOf(text(deep))).toEqual(new Set([copy.id, other]));
  });
});

describe('snapping', () => {
  const other = { x: 100, y: 100, w: 200, h: 100 };
  it('lines up an edge or middle with the nearest of another item, within reach, with a guide', () => {
    const s = snap({ x: 104, y: 400, w: 50, h: 50 }, [other], 6);
    expect(s).toMatchObject({ dx: -4, dy: 0 });
    expect(s.guides).toEqual([{ axis: 'x', at: 100, from: 100, to: 450 }]);
    const mid = snap({ x: 173, y: 147, w: 50, h: 10 }, [other], 6); // middles: 198 → 200, 152 → 150
    expect(mid).toMatchObject({ dx: 2, dy: -2 });
    expect(snap({ x: 120, y: 400, w: 50, h: 50 }, [other], 6)).toMatchObject({ dx: 0, dy: 0, guides: [] });
  });

  it('moves only the edges being dragged when resizing', () => {
    const s = snap({ x: 0, y: 0, w: 297, h: 40 }, [other], 6, { x: [2], y: [2] });
    expect(s).toMatchObject({ dx: 3, dy: 0 });
    expect(s.guides[0]).toMatchObject({ axis: 'x', at: 300 });
  });
});
