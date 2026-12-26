// @ mentions in the editor: typing @ opens a menu of pages (titles matched like Search) and dates (Today, Tomorrow
// or a typed one); picking one puts a mention in the text (lib/mention.ts). A page mention shows the page's icon and
// live title and opens it; a date shows as a friendly day. The menu follows the editor without being part of it, so
// the editor only mounts it (editor.tsx).
import type { Editor } from '@tiptap/core';
import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type * as Y from 'yjs';
import { byRecent, inTrash, title, type Note } from '../lib/notes';
import { dayKey, friendlyDate, MENTION, parseDate } from '../lib/mention';
import { navigate, notePath } from '../lib/router';
import { SessionCtx, useSession, type Session } from '../lib/session';
import { Calendar } from './icons';
import { livesElsewhere, PageIcon } from './page-icon';

/** A mention in the text: a page (icon and title, a click opens it) or a date. */
/** `host`: the note it's in; a page that isn't inside it is marked as a link (where it is shows on hover). */
export function MentionChip({ s, id, date, host }: { s: Session; id: string; date: string; host?: string }) {
  useSession(); // redrawn as titles and icons change
  if (date || !id) return <span class="mention date">@{friendlyDate(date)}</span>;
  const n = s.read.notes.get(id);
  const gone = !n || inTrash(s.read, id);
  const where = gone ? null : livesElsewhere(s.read, n, host);
  return (
    <a class={`mention${gone ? ' gone' : ''}`} href={notePath(id)} title={where ? `In ${where}` : undefined} onClick={(e) => { e.preventDefault(); if (n) navigate(notePath(id)); }}>
      <span class="mention-at">@</span><PageIcon n={n} size={13} linked={!!where} />
      <span>{n ? title(n) : s.sync.status === 'connecting' ? '' : 'Deleted page'}{n && gone ? ' (in the trash)' : ''}</span>
    </a>
  );
}

/** Draws a mention node into the editor (see the editor's `mountMention`). */
export function mountMention(s: Session, dom: HTMLElement, attrs: { id: string; date: string }, host?: string) {
  render(<SessionCtx.Provider value={s}><MentionChip s={s} id={attrs.id} date={attrs.date} host={host} /></SessionCtx.Provider>, dom);
  return () => render(null, dom);
}

type Pick = { kind: 'page'; note: Note } | { kind: 'date'; date: string; label: string };

/** What the menu offers for what's typed after @: a few pages, then dates. */
export function mentionItems(s: Session, query: string, self = ''): Pick[] {
  const t = s.read;
  const q = query.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const pages = [...t.notes.values()].filter((n) => n.id !== self && !n.template && !inTrash(t, n.id)
    && words.every((w) => title(n).toLowerCase().includes(w)));
  pages.sort((a, b) => Number(!title(b).toLowerCase().startsWith(q)) - Number(!title(a).toLowerCase().startsWith(q)) || byRecent(a, b));
  const out: Pick[] = pages.slice(0, q ? 6 : 5).map((note) => ({ kind: 'page', note }));
  const now = new Date();
  const today = dayKey(now);
  const tomorrow = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const dates = new Map<string, string>();
  if (!q || 'today'.startsWith(q)) dates.set(today, 'Today');
  if (!q || 'tomorrow'.startsWith(q)) dates.set(tomorrow, 'Tomorrow');
  const typed = parseDate(q, now);
  if (typed && !dates.has(typed)) dates.set(typed, friendlyDate(typed, now));
  for (const [date, label] of dates) out.push({ kind: 'date', date, label });
  return out;
}

/** Text typed after an @ at the start of a word, and where that starts. */
function atQuery(editor: Editor): { query: string; from: number; to: number } | null {
  const { selection } = editor.state;
  const { $from } = selection;
  if (!selection.empty || !$from.parent.isTextblock || $from.parent.type.spec.code) return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼');
  const m = /(?:^|\s)@((?:[^\s@￼][^@￼\n]{0,39})?)$/.exec(before);
  if (!m || /\s{2}$/.test(m[1])) return null;
  return { query: m[1], from: $from.pos - m[1].length - 1, to: $from.pos };
}

const keep = (e: MouseEvent) => e.preventDefault(); // a click on the menu leaves the text focused

interface At { query: string; from: number; to: number; x: number; y: number; above: boolean }

/** The @ menu for one editor, editing the text `doc` (whose own page isn't offered). */
export function MentionMenu({ s, editor, doc }: { s: Session; editor: Editor; doc: Y.Doc }) {
  const self = useMemo(() => [...s.sync.docs].find(([, d]) => d === doc)?.[0] ?? '', [doc]);
  const [at, setAt] = useState<At | null>(null);
  const [hi, setHi] = useState(0);
  const atRef = useRef(at);
  const hiRef = useRef(hi);
  atRef.current = at;
  hiRef.current = hi;
  const dismissed = useRef(-1); // where Escape closed it, so it stays closed for that @

  const choose = (p: Pick) => {
    const a = atRef.current;
    if (!a) return;
    const attrs = p.kind === 'page' ? { id: p.note.id, date: '' } : { id: '', date: p.date };
    editor.chain().focus().deleteRange({ from: a.from, to: a.to }).insertContent([{ type: MENTION, attrs }, { type: 'text', text: ' ' }]).run();
    setAt(atRef.current = null);
  };

  useEffect(() => {
    const update = () => {
      const a = editor.isDestroyed ? null : atQuery(editor);
      if (!a || a.from === dismissed.current || !editor.view.hasFocus() || !mentionItems(s, a.query, self).length) {
        if (!a) dismissed.current = -1;
        if (atRef.current) setAt(atRef.current = null);
        return;
      }
      const c = editor.view.coordsAtPos(a.from);
      const h = visualViewport?.height ?? innerHeight;
      const above = c.bottom + 320 > h && c.top > 320;
      if (atRef.current?.query !== a.query) setHi(hiRef.current = 0);
      setAt(atRef.current = { ...a, x: c.left, y: above ? c.top - 6 : c.bottom + 6, above });
    };
    const blur = () => setAt(atRef.current = null);
    const key = (e: KeyboardEvent) => {
      const a = atRef.current;
      if (!a) return;
      const items = mentionItems(s, a.query, self);
      if (!items.length) return;
      const stop = () => { e.preventDefault(); e.stopPropagation(); };
      if (e.key === 'ArrowDown') { stop(); setHi(hiRef.current = (hiRef.current + 1) % items.length); }
      else if (e.key === 'ArrowUp') { stop(); setHi(hiRef.current = (hiRef.current - 1 + items.length) % items.length); }
      else if (e.key === 'Enter' || e.key === 'Tab') { stop(); choose(items[Math.min(hiRef.current, items.length - 1)]); }
      else if (e.key === 'Escape') { stop(); dismissed.current = a.from; setAt(atRef.current = null); }
    };
    editor.on('transaction', update);
    editor.on('focus', update);
    editor.on('blur', blur);
    // Before the editor's own keys, so arrows and Enter move in the menu while it's open.
    const host = editor.view.dom.parentElement!;
    host.addEventListener('keydown', key, true);
    return () => {
      editor.off('transaction', update);
      editor.off('focus', update);
      editor.off('blur', blur);
      host.removeEventListener('keydown', key, true);
    };
  }, [editor]);

  if (!at) return null;
  const items = mentionItems(s, at.query, self);
  const firstDate = items.findIndex((p) => p.kind === 'date');
  return (
    <div class={`menu rt-slash mention-menu${at.above ? ' above' : ''}`} role="listbox" aria-label="Mention"
      style={{ left: `${Math.max(8, Math.min(at.x, innerWidth - 268))}px`, ...(at.above ? { bottom: `${innerHeight - at.y}px` } : { top: `${at.y}px` }) }}>
      <div class="menu-items">
        {items.map((p, n) => (
          <>
            {n === 0 && p.kind === 'page' && <div class="mention-h">Pages</div>}
            {n === firstDate && <div class="mention-h">Dates</div>}
            <button type="button" role="option" aria-selected={n === hi} class={`menu-it${n === hi ? ' hi' : ''}`}
              onMouseDown={keep} onMouseEnter={() => setHi(n)} onClick={() => choose(p)}>
              {p.kind === 'page'
                ? <><span class="menu-ic"><PageIcon n={p.note} /></span><span class="menu-lbl">{title(p.note)}</span></>
                : <><span class="menu-ic"><Calendar size={14} /></span><span class="menu-lbl">{p.label}</span>{/^(Today|Tomorrow)$/.test(p.label) && <span class="menu-note">{shortDay(p.date)}</span>}</>}
            </button>
          </>
        ))}
      </div>
    </div>
  );
}

/** Today's or tomorrow's day, beside its name. */
const shortDay = (key: string) => friendlyDate(key, new Date(2000, 0, 1)).replace(/ \d{4}$/, '');
