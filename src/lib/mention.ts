// An @ mention in a note's text (typed `@`, see src/ui/mention.tsx): a page or a date, inline like a page link.
// Unlike a page link (blocks.ts) a mention never makes the page a child, so taking it out of the text trashes nothing:
// notes.ts only watches pageLink and databaseEmbed. The Markdown copy writes a page as [[Title]] and a date as
// YYYY-MM-DD.
import { mergeAttributes, Node } from '@tiptap/core';

export interface MentionOptions {
  title?: (id: string) => string;
  /** Draws the mention into `dom` (see editor.tsx); returns a function that removes it. */
  mountMention?: (dom: HTMLElement, attrs: { id: string; date: string }) => () => void;
}

export const MENTION = 'mention';

export const Mention = Node.create<MentionOptions>({
  name: MENTION,
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addOptions: () => ({}),
  addAttributes: () => ({ id: { default: '' }, date: { default: '' } }),
  addNodeView() {
    const mount = this.options.mountMention;
    if (!mount) return null as never;
    return (({ node }: { node: { type: { name: string }; attrs: Record<string, unknown> } }) => {
      const dom = document.createElement('span');
      dom.contentEditable = 'false';
      const key = (a: Record<string, unknown>) => `${a.id ?? ''}|${a.date ?? ''}`;
      let at = key(node.attrs);
      let stop = mount(dom, { id: String(node.attrs.id ?? ''), date: String(node.attrs.date ?? '') });
      return {
        dom,
        update: (n: { type: { name: string }; attrs: Record<string, unknown> }) => {
          if (n.type.name !== MENTION) return false;
          if (key(n.attrs) !== at) { stop(); at = key(n.attrs); stop = mount(dom, { id: String(n.attrs.id ?? ''), date: String(n.attrs.date ?? '') }); }
          return true;
        },
        stopEvent: () => false,
        ignoreMutation: () => true,
        destroy: () => stop(),
      };
    }) as never;
  },
  parseHTML: () => [{
    tag: 'span[data-mention]',
    getAttrs: (el) => ({ id: (el as HTMLElement).getAttribute('data-page') ?? '', date: (el as HTMLElement).getAttribute('data-date') ?? '' }),
  }],
  renderHTML({ node, HTMLAttributes }) {
    const { id, date } = node.attrs as { id: string; date: string };
    return ['span', mergeAttributes(HTMLAttributes, { 'data-mention': '', ...(id ? { 'data-page': id } : {}), ...(date ? { 'data-date': date } : {}), class: 'mention' }),
      `@${date ? friendlyDate(date) : this.options.title?.(id) ?? 'Page'}`];
  },
  renderText({ node }) {
    const { id, date } = node.attrs as { id: string; date: string };
    return date ? friendlyDate(date) : this.options.title?.(id) ?? '';
  },
  renderMarkdown(node) {
    const { id = '', date = '' } = (node.attrs ?? {}) as { id?: string; date?: string };
    return mentionMarkdown({ id, date }, this.options.title);
  },
});

/** A mention as Markdown: a page as a wiki link, a date as YYYY-MM-DD. */
export function mentionMarkdown(m: { id: string; date: string }, title?: (id: string) => string): string {
  if (m.date) return m.date;
  return `[[${title?.(m.id) ?? m.id}]]`;
}

// ---------- dates ----------

const pad = (n: number) => String(n).padStart(2, '0');
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = (k: string) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const valid = (y: number, m: number, d: number) => { const t = new Date(y, m, d); return t.getFullYear() === y && t.getMonth() === m && t.getDate() === d ? t : null; };

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A date as a mention shows it: Today, Tomorrow, Yesterday, else like "Fri 20 Dec" (with the year if it isn't this one). */
export function friendlyDate(key: string, now = new Date()): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return key;
  const today = dayKey(now);
  if (key === today) return 'Today';
  if (key === dayKey(addDays(now, 1))) return 'Tomorrow';
  if (key === dayKey(addDays(now, -1))) return 'Yesterday';
  const d = fromKey(key);
  const day = `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${SHORT_MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? day : `${day} ${d.getFullYear()}`;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const month = (w: string) => (w.length >= 3 ? MONTHS.findIndex((m) => w.startsWith(m)) : -1);

/** A date typed after @: "today", "tomorrow", "yesterday", a weekday ("fri", "next friday"), "2026-12-20", "20 dec",
 *  "dec 20", "20/12" (day first), each with an optional year. Without a year it's the next one to come. */
export function parseDate(text: string, now = new Date()): string | null {
  const q = text.trim().toLowerCase().replace(/,/g, ' ').replace(/\s+/g, ' ');
  if (!q) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if ('today'.startsWith(q) && q.length >= 3) return dayKey(today);
  if ('tomorrow'.startsWith(q) && q.length >= 3) return dayKey(addDays(today, 1));
  if ('yesterday'.startsWith(q) && q.length >= 3) return dayKey(addDays(today, -1));
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(q);
  if (m) { const d = valid(+m[1], +m[2] - 1, +m[3]); return d && dayKey(d); }
  const upcoming = (mon: number, day: number, year?: number) => {
    if (year !== undefined) { const d = valid(year < 100 ? 2000 + year : year, mon, day); return d && dayKey(d); }
    const d = valid(today.getFullYear(), mon, day);
    if (d && d >= today) return dayKey(d);
    const n = valid(today.getFullYear() + 1, mon, day);
    return n && dayKey(n);
  };
  m = /^(\d{1,2})(?:st|nd|rd|th)? ([a-z]+)(?: (\d{2,4}))?$/.exec(q);
  if (m && month(m[2]) >= 0) return upcoming(month(m[2]), +m[1], m[3] ? +m[3] : undefined);
  m = /^([a-z]+) (\d{1,2})(?:st|nd|rd|th)?(?: (\d{2,4}))?$/.exec(q);
  if (m && month(m[1]) >= 0) return upcoming(month(m[1]), +m[2], m[3] ? +m[3] : undefined);
  m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(q);
  if (m) return upcoming(+m[2] - 1, +m[1], m[3] ? +m[3] : undefined);
  m = /^(?:next )?([a-z]{3,})$/.exec(q);
  if (m) {
    const word = m[1];
    const wd = DAY_NAMES.findIndex((d) => d.startsWith(word));
    if (wd >= 0) {
      // The coming one ("next friday" too, as most people mean it); today's weekday is a week ahead.
      return dayKey(addDays(today, (wd - today.getDay() + 7) % 7 || 7));
    }
  }
  return null;
}
