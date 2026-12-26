import { getSchema } from '@tiptap/core';
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { CONTENT, noteText } from '../src/lib/notes';
import { jsonToMarkdown, toMarkdown } from '../src/lib/readable';
import { richExtensions } from '../src/lib/rich';
import { columnsOf, joinLists } from '../src/lib/rich-blocks';
import { EditorState } from '@tiptap/pm/state';
import { markdownToBlocks } from '../src/agent/markdown';

const schema = getSchema(richExtensions());
const t = (text: string, marks?: unknown[]) => ({ type: 'text', text, ...(marks ? { marks } : {}) });
const p = (...content: unknown[]) => ({ type: 'paragraph', content });
const h = (level: number, text: string) => ({ type: 'heading', attrs: { level }, content: [t(text)] });
/** A note holding `content`, as its Markdown. */
function md(...content: unknown[]) {
  const doc = new Y.Doc();
  prosemirrorJSONToYXmlFragment(schema, { type: 'doc', content }, doc.getXmlFragment(CONTENT));
  return toMarkdown(doc);
}

describe('the Markdown of each block', () => {
  it('writes a to-do list as task items, nested ones indented', () => {
    expect(md({ type: 'taskList', content: [
      { type: 'taskItem', attrs: { checked: true }, content: [p(t('Book flights'))] },
      { type: 'taskItem', attrs: { checked: false }, content: [p(t('Renew insurance')), { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [p(t('Compare prices'))] }] }] },
    ] })).toBe('- [x] Book flights\n- [ ] Renew insurance\n  - [ ] Compare prices');
  });

  it('writes a toggle as details with its summary', () => {
    expect(md({ type: 'toggle', attrs: { id: 'a' }, content: [p(t('Restaurants to try')), p(t('Taberna da Rua das Flores.'))] }))
      .toBe('<details>\n<summary>Restaurants to try</summary>\n\nTaberna da Rua das Flores.\n\n</details>');
    expect(md({ type: 'toggle', attrs: { id: 'b' }, content: [p(t('Ruled out'))] })).toBe('<details>\n<summary>Ruled out</summary>\n</details>');
  });

  it('writes a callout as a quote starting with its icon', () => {
    expect(md({ type: 'callout', attrs: { icon: '🚋' }, content: [p(t('Trams fill up after 10am.')), p(t('Walk.'))] }))
      .toBe('> 🚋 Trams fill up after 10am.\n>\n> Walk.');
    expect(md({ type: 'callout', content: [p(t('Default icon'))] })).toBe('> 💡 Default icon');
  });

  it('writes columns one after another', () => {
    const cols = columnsOf(2);
    cols.content[0].content = [h(3, 'Budget') as never, p(t('About €60 a day.')) as never];
    cols.content[1].content = [p(t('Right side')) as never];
    expect(md(cols)).toBe('### Budget\nAbout €60 a day.\n\nRight side');
  });

  it('writes equations between dollar signs', () => {
    expect(md({ type: 'mathBlock', attrs: { latex: 'total = 6 \\times 155' } })).toBe('$$\ntotal = 6 \\times 155\n$$');
    expect(md(p(t('Area is '), { type: 'mathInline', attrs: { latex: '\\pi r^2' } }, t('.')))).toBe('Area is $\\pi r^2$.');
  });

  it('writes a table of contents as a list of the headings, indented by level', () => {
    expect(md({ type: 'tableOfContents' }, h(2, 'Plan'), p(t('x')), h(3, 'To do'), h(2, 'Budget')))
      .toBe('- Plan\n  - To do\n- Budget\n\n## Plan\nx\n\n### To do\n## Budget');
  });

  it('keeps coloured text, and highlights as mark', () => {
    expect(md(p(t('Passport expires', [{ type: 'textColor', attrs: { color: 'red' } }]), t(' and '), t('QX7', [{ type: 'highlight', attrs: { color: 'yellow' } }]))))
      .toBe('Passport expires and <mark>QX7</mark>');
  });

  it('finds the text of new blocks for search', () => {
    const doc = new Y.Doc();
    prosemirrorJSONToYXmlFragment(schema, { type: 'doc', content: [
      { type: 'toggle', attrs: { id: 'a' }, content: [p(t('Summary')), p(t('Hidden inside'))] },
      { type: 'callout', content: [p(t('Called out'))] },
    ] }, doc.getXmlFragment(CONTENT));
    expect(noteText(doc)).toBe('Summary\nHidden inside\nCalled out');
  });
});

describe('Markdown in, for agents (src/agent/markdown.ts)', () => {
  const pages: Record<string, { id: string; inside: boolean; database?: boolean }> = {
    Packing: { id: 'pk', inside: true }, Elsewhere: { id: 'el', inside: false }, Books: { id: 'bk', inside: true, database: true },
  };
  const names: Record<string, string> = { pk: 'Packing', el: 'Elsewhere', bk: 'Books' };
  /** A note holding `content`, as Markdown with its pages named, read back in, and written out again. */
  function roundTrip(...content: unknown[]) {
    const out = (blocks: unknown[]) => {
      const doc = new Y.Doc();
      prosemirrorJSONToYXmlFragment(schema, { type: 'doc', content: blocks }, doc.getXmlFragment(CONTENT));
      return jsonToMarkdown(yXmlFragmentToProsemirrorJSON(doc.getXmlFragment(CONTENT)), (id) => names[id] ?? id);
    };
    const md = out(content);
    const back = markdownToBlocks(md, (name) => pages[name] ?? null);
    schema.nodeFromJSON({ type: 'doc', content: back }).check();
    return { md, again: out(back), back };
  }
  const same = (...content: unknown[]) => { const r = roundTrip(...content); expect(r.again).toBe(r.md); return r; };

  it('reads back every block with a Markdown form as the same block', () => {
    same(h(1, 'Title'), h(2, 'Sub'), h(3, 'Small'));
    same(p(t('Plain '), t('bold', [{ type: 'bold' }]), t(' '), t('italic', [{ type: 'italic' }]), t(' '), t('struck', [{ type: 'strike' }]), t(' '), t('code', [{ type: 'code' }]), t(' '), t('link', [{ type: 'link', attrs: { href: 'https://example.com' } }])));
    same({ type: 'bulletList', content: [{ type: 'listItem', content: [p(t('One')), { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('Nested'))] }] }] }] });
    same({ type: 'orderedList', content: [{ type: 'listItem', content: [p(t('First'))] }, { type: 'listItem', content: [p(t('Second'))] }] });
    same({ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p(t('Done'))] }, { type: 'taskItem', attrs: { checked: false }, content: [p(t('To do'))] }] });
    same({ type: 'blockquote', content: [p(t('A quote'))] });
    same({ type: 'codeBlock', attrs: { language: 'js' }, content: [t('const a = "$x$ [[Packing]]";')] });
    same({ type: 'horizontalRule' });
    same({ type: 'table', content: [
      { type: 'tableRow', content: [{ type: 'tableHeader', content: [p(t('Day'))] }, { type: 'tableHeader', content: [p(t('Plan'))] }] },
      { type: 'tableRow', content: [{ type: 'tableCell', content: [p(t('Mon'))] }, { type: 'tableCell', content: [p(t('Walk'))] }] },
    ] });
    expect(same({ type: 'toggle', attrs: { id: 'a' }, content: [p(t('Restaurants')), p(t('Taberna.')), { type: 'toggle', attrs: { id: 'b' }, content: [p(t('Inner'))] }] }).back[0].type).toBe('toggle');
    expect(same({ type: 'callout', attrs: { icon: '🚋' }, content: [p(t('Trams fill up.')), p(t('Walk.'))] }).back[0]).toMatchObject({ type: 'callout', attrs: { icon: '🚋' } });
    expect(same({ type: 'mathBlock', attrs: { latex: 'total = 6 \\times 155' } }).back[0].type).toBe('mathBlock');
    expect(same(p(t('Area is '), { type: 'mathInline', attrs: { latex: '\\pi r^2' } }, t(', cost $5 or $6.'))).back[0].content?.[1].type).toBe('mathInline');
    expect(same(p(t('Key '), t('QX7', [{ type: 'highlight', attrs: { color: 'yellow' } }]))).back[0].content?.[1].marks?.[0].type).toBe('highlight');
    expect(same(p(t('See '), { type: 'pageLink', attrs: { id: 'pk' } }, t(' and '), { type: 'mention', attrs: { id: 'el', date: '' } })).back[0].content?.map((x) => x.type)).toEqual(['text', 'pageLink', 'text', 'mention']);
    expect(same({ type: 'databaseEmbed', attrs: { id: 'bk' } }).back[0]).toEqual({ type: 'databaseEmbed', attrs: { id: 'bk' } });
    expect(same({ type: 'image', attrs: { file: 'f1', caption: 'Lisbon at night', width: 100 } }).back[0]).toEqual({ type: 'image', attrs: { file: 'f1', caption: 'Lisbon at night', width: 100 } });
    expect(same(p(t('Ticket: '), { type: 'fileChip', attrs: { file: 'f2', name: 'ticket.pdf', size: 0, type: '' } })).back[0].content?.[1]).toMatchObject({ type: 'fileChip', attrs: { file: 'f2', name: 'ticket.pdf' } });
  });

  it('reads blocks whose Markdown is another block’s as that block, keeping their words', () => {
    // Columns are written one after another, a table of contents as a list of the headings, a date as YYYY-MM-DD.
    const cols = columnsOf(2);
    cols.content[0].content = [p(t('Left')) as never];
    cols.content[1].content = [p(t('Right')) as never];
    expect(roundTrip(cols).again).toBe('Left\n\nRight');
    expect(roundTrip(p(t('On '), { type: 'mention', attrs: { id: '', date: '2026-12-20' } })).again).toBe('On 2026-12-20');
  });

  it('keeps what isn’t a block as text: unknown pages, HTML, a web image as a link', () => {
    const back = markdownToBlocks('[[Nowhere]] <span>x</span>\n\n![A view](https://example.com/v.jpg)\n\n<details>\n<summary>Never closed</summary>\n\nStill here');
    expect(back).toEqual([
      p(t('[[Nowhere]] <span>x</span>')),
      p(t('A view', [{ type: 'link', attrs: { href: 'https://example.com/v.jpg', title: null } }])),
      { type: 'toggle', attrs: { id: expect.any(String) }, content: [p(t('Never closed')), p(t('Still here'))] },
    ]);
  });
});

describe('find in page', () => {
  it('finds every match in the text, case and accents aside, across marks but not across blocks', async () => {
    const { findMatches } = await import('../src/lib/find');
    const doc = schema.nodeFromJSON({ type: 'doc', content: [
      p(t('Getting around: the tram 28.')),
      { type: 'callout', content: [p(t('Tr', [{ type: 'bold' }]), t('ams fill up. Café'))] },
      p(t('tra')), p(t('m')),
    ] });
    const hits = findMatches(doc, 'TRAM');
    expect(hits).toHaveLength(2);
    expect(hits.map((m) => doc.textBetween(m.from, m.to))).toEqual(['tram', 'Tram']);
    expect(findMatches(doc, 'cafe').map((m) => doc.textBetween(m.from, m.to))).toEqual(['Café']);
    expect(findMatches(doc, ' ')).toEqual([]);
  });
});

describe('lists that meet', () => {
  const todo = (text: string) => ({ type: 'taskItem', attrs: { checked: false }, content: [p(t(text))] });
  const list = (...items: string[]) => ({ type: 'taskList', content: items.map(todo) });
  const joined = (...content: unknown[]) => {
    const tr = EditorState.create({ doc: schema.nodeFromJSON({ type: 'doc', content }) }).tr;
    joinLists(tr);
    return tr.doc.toJSON().content.map((n: { type: string; content?: unknown[] }) => `${n.type}:${n.content?.length ?? 0}`);
  };

  it('joins to-do lists left next to each other, as deleting the line between them does', () => {
    expect(joined(list('a'), list('b', 'c'), list('d'))).toEqual(['taskList:4']);
  });

  it('leaves lists of different kinds, and lists with a line between, apart', () => {
    expect(joined(list('a'), { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('b'))] }] }, p(t('x')), list('c')))
      .toEqual(['taskList:1', 'bulletList:1', 'paragraph:1', 'taskList:1']);
  });
});
