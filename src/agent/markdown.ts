// Markdown in: what an agent writes, as the editor's blocks. The opposite of readable.ts, so a note an agent reads as
// Markdown and writes back keeps its blocks. Tiptap's Markdown reader handles CommonMark, tables and to-dos; Quill's
// own blocks are written as readable.ts writes them and picked out here:
//   <details><summary>…</summary> … </details>   a toggle
//   > 💡 …                                         a callout (a quote starting with an emoji)
//   $$ … $$  and  $…$                              equations
//   <mark>…</mark>                                 a highlight
//   [[Title]]                                      a page: a link if it's inside this note, else a mention
//   ![[Title]]                                     a database shown in the text, on a line of its own
//   ![caption](quill-file:<id>), [name](quill-file:<id>)   an image or file already in Quill (files.ts)
// An image from the web becomes a link to it: Quill only shows images it keeps itself. Those on a line of their own have
// been fetched and kept by now (images.ts), so they come as quill-file: too.
// Nothing is dropped: what isn't one of these stays as text.
import type { JSONContent } from '@tiptap/core';
import { MarkdownManager } from '@tiptap/markdown';
import { richExtensions } from '../lib/rich';

let manager: MarkdownManager | null = null;
const reader = () => (manager ??= new MarkdownManager({ extensions: richExtensions() }));

/** A page named in `[[…]]`: its id, and whether it lives inside the note being written (a link) or elsewhere (a mention). */
export type FindPage = (name: string) => { id: string; inside: boolean; database?: boolean } | null;

const randomId = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
const EMOJI = /^(\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*)\s+/u;
const plainText = (n: JSONContent | undefined) => (n?.content?.length === 1 && n.content[0].type === 'text' && !n.content[0].marks?.length ? n.content[0].text ?? '' : null);

/** Markdown as the editor's blocks (the content of a `doc`). */
export function markdownToBlocks(md: string, find: FindPage = () => null): JSONContent[] {
  const text = md.replace(/\r\n?/g, '\n').replaceAll(MARK, '').trim()
    // Files already in Quill are marked for after reading, as the reader would make them plain links (or drop them).
    .replace(/!\[([^\]\n]*)\]\(quill-file:([\w-]+)\)/g, (_, cap: string, id: string) => `${MARK}image:${id}:${encodeURIComponent(cap)}${MARK}`)
    .replace(/\[([^\]\n]*)\]\(quill-file:([\w-]+)\)/g, (_, name: string, id: string) => `${MARK}file:${id}:${encodeURIComponent(name)}${MARK}`)
    .replace(/!\[([^\]\n]*)\]\(([^)\s]+)\)/g, (_, alt: string, url: string) => `[${alt || url}](${url})`);
  if (!text) return [];
  const doc = reader().parse(text) as JSONContent;
  return blocks(doc.content ?? [], find);
}

/** Marks a file already in Quill while the Markdown is read (an invisible separator, which no one types). */
const MARK = '\u2063';
const IMAGE = new RegExp(`^${MARK}image:([\\w-]+):([^${MARK}]*)${MARK}$`);

function blocks(list: JSONContent[], find: FindPage): JSONContent[] {
  return toggles(list).map((n) => block(n, find));
}

function block(n: JSONContent, find: FindPage): JSONContent {
  if (n.type === 'text') return block({ type: 'paragraph', content: [n] }, find); // a stray line
  if (n.type === 'paragraph') {
    const embed = /^!\[\[([^\]\n]+)\]\]$/.exec(plainText(n)?.trim() ?? '');
    const db = embed ? find(embed[1].trim()) : null;
    if (db?.database) return { type: 'databaseEmbed', attrs: { id: db.id } };
    const image = IMAGE.exec(plainText(n)?.trim() ?? '');
    if (image) return { type: 'image', attrs: { file: image[1], caption: decodeURIComponent(image[2]), width: 100 } };
    const math = /^\$\$\s*\n?([\s\S]*?)\n?\s*\$\$$/.exec(plainText(n)?.trim() ?? '');
    if (math) return { type: 'mathBlock', attrs: { latex: math[1].trim() } };
  }
  if (n.type === 'blockquote') {
    const first = n.content?.[0];
    const lead = first?.type === 'paragraph' ? first.content?.[0] : undefined;
    const icon = lead?.type === 'text' && !lead.marks?.length ? EMOJI.exec(lead.text ?? '') : null;
    if (icon && first && lead) {
      const rest = (lead.text ?? '').slice(icon[0].length);
      const para = { ...first, content: [...(rest ? [{ ...lead, text: rest }] : []), ...(first.content ?? []).slice(1)] };
      return { type: 'callout', attrs: { icon: icon[1] }, content: blocks([para, ...(n.content ?? []).slice(1)], find) };
    }
  }
  if (n.type === 'codeBlock' || !n.content) return n;
  const inline = n.content.some((c) => c.type === 'text');
  return { ...n, content: inline ? inlines(n.content, find) : blocks(n.content, find) };
}

// ---------- toggles ----------

const OPEN = /^<details>\s*\n?\s*<summary>([\s\S]*?)<\/summary>\s*([\s\S]*)$/;
const CLOSE = '</details>';

/** Paragraphs from `<details>` to `</details>` as a toggle, nested ones too. */
function toggles(list: JSONContent[]): JSONContent[] {
  const out: JSONContent[] = [];
  const open: JSONContent[][] = [];
  const push = (n: JSONContent) => (open.length ? open[open.length - 1] : out).push(n);
  for (const n of list) {
    const t = n.type === 'paragraph' ? plainText(n) : null;
    const m = t !== null ? OPEN.exec(t.trim()) : null;
    if (m) {
      const summary = { type: 'paragraph', ...(m[1].trim() ? { content: [{ type: 'text', text: m[1].trim() }] } : {}) };
      const toggle: JSONContent = { type: 'toggle', attrs: { id: randomId() }, content: [summary] };
      push(toggle);
      const after = m[2].trim();
      if (after === CLOSE) continue; // empty: opened and closed in one paragraph
      open.push(toggle.content!);
      if (after) push({ type: 'paragraph', content: [{ type: 'text', text: after }] });
      continue;
    }
    if (t !== null && open.length && (t.trim() === CLOSE || t.trimEnd().endsWith(`\n${CLOSE}`))) {
      const before = t.trim() === CLOSE ? '' : t.trimEnd().slice(0, -CLOSE.length).trim();
      if (before) push({ type: 'paragraph', content: [{ type: 'text', text: before }] });
      open.pop();
      continue;
    }
    push(n);
  }
  return out;
}

// ---------- inside a line ----------

// $…$ is an equation when it doesn't start or end with a space and isn't followed by a digit, so "$5 and $6" stays text.
const INLINE = new RegExp(`(\\$(?!\\s)([^$\\n]+?)(?<!\\s)\\$(?!\\d))|(<mark>([\\s\\S]*?)</mark>)|(\\[\\[([^\\]\\n]+)\\]\\])|(${MARK}(image|file):([\\w-]+):([^${MARK}]*)${MARK})`, 'g');

function inlines(list: JSONContent[], find: FindPage): JSONContent[] {
  const out: JSONContent[] = [];
  for (const n of list) {
    if (n.type !== 'text' || !n.text || n.marks?.some((m) => m.type === 'code')) { out.push(n); continue; }
    let at = 0;
    const text = n.text.replace(/\n/g, ' '); // a line break in Markdown is a space
    const plain = (s: string, marks = n.marks) => { if (s) out.push({ type: 'text', text: s, ...(marks?.length ? { marks } : {}) }); };
    for (const m of text.matchAll(INLINE)) {
      plain(text.slice(at, m.index));
      at = m.index + m[0].length;
      if (m[1]) out.push({ type: 'mathInline', attrs: { latex: m[2] } });
      else if (m[3]) plain(m[4], [...(n.marks ?? []), { type: 'highlight', attrs: { color: 'yellow' } }]);
      else if (m[7]) {
        const name = decodeURIComponent(m[10]);
        if (m[8] === 'file') out.push({ type: 'fileChip', attrs: { file: m[9], name, size: 0, type: '' } });
        else plain(name); // an image in the middle of a line: its caption
      } else {
        const page = find(m[6].trim());
        if (!page) plain(m[0]);
        else out.push(page.inside ? { type: 'pageLink', attrs: { id: page.id } } : { type: 'mention', attrs: { id: page.id, date: '' } });
      }
    }
    plain(text.slice(at));
  }
  // Text left in pieces with the same marks is one piece.
  return out.reduce<JSONContent[]>((all, x) => {
    const last = all[all.length - 1];
    if (last?.type === 'text' && x.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(x.marks ?? [])) all[all.length - 1] = { ...last, text: (last.text ?? '') + (x.text ?? '') };
    else all.push(x);
    return all;
  }, []);
}
