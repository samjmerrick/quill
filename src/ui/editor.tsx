// A note's text, edited in place: it reads as the note does, selecting
// text shows a small formatting toolbar, and typing / opens a menu of blocks. Markdown typed as you go (#, -, **, `)
// turns into formatting. The text is the note's Yjs document, so edits from other devices show as they're typed and
// everything typed here is kept and sent without a save step.
import { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { Collaboration } from '@tiptap/extension-collaboration';
import { Placeholder } from '@tiptap/extension-placeholder';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import type { JSX } from 'preact';
import { render } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type * as Y from 'yjs';
import { findKey, findPlugin } from '../lib/find';
import { CONTENT, title } from '../lib/notes';
import { richExtensions } from '../lib/rich';
import { COLOURS } from '../lib/rich-blocks';
import { SessionCtx, useSession } from '../lib/session';
import { addBelow, type At, type Block, blockAtPoint, blockAtSelection, blockItems, canTurn, colourItems, dragBlock, type Made, matching, Swatch, turnIntoItems } from './block-menu';
import { Embed, PageChip } from './database';
import { Close, Grip, Link } from './icons';
import { FileDrop } from '../lib/media';
import { keepFile, mountMedia } from './media';
import { type Item, openMenu, openPopover } from './overlay';
import { MentionMenu, mountMention } from './mention';
import { convertItems } from './convert';
import { jsonToMarkdown } from '../lib/readable';

export type { Made } from './block-menu';

/** Text typed after a slash at the start of a word, and where that starts. */
function slashAt(editor: Editor): { query: string; from: number; to: number } | null {
  const { selection } = editor.state;
  const { $from } = selection;
  if (!selection.empty || !$from.parent.isTextblock || $from.parent.type.spec.code) return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼');
  const m = /(?:^|\s)\/([^\s/]{0,24})$/.exec(before);
  return m ? { query: m[1], from: $from.pos - m[1].length - 1, to: $from.pos } : null;
}

const coarse = () => matchMedia('(pointer: coarse)').matches;
const fine = () => matchMedia('(hover: hover) and (pointer: fine)').matches;
const viewHeight = () => visualViewport?.height ?? innerHeight;
const withScheme = (href: string) => (/^[a-z][\w+.-]*:/i.test(href) ? href : href.includes('@') && !href.includes('/') ? `mailto:${href}` : `https://${href}`);
const keep = (e: MouseEvent) => e.preventDefault(); // a click on the toolbar or menu leaves the text focused

interface Bar { x: number; y: number; below: boolean }
/** The handle beside the block under the pointer, where it's drawn (relative to the editor). */
interface Handle { at: At; x: number; y: number }
interface Find { query: string; tick: number }
interface Slash { query: string; from: number; to: number; x: number; y: number; above: boolean }

/** Only these open from a description; anything else an agent linked (a file on its own machine) stays text. */
const openable = (href: string | null) => !!href && /^(https?:|mailto:)/i.test(href);

const EMOJI = ['💡', '📌', '⚠️', '❗', '✅', '❓', 'ℹ️', '🔥', '⭐', '📝', '📎', '🗓️', '⏰', '💬', '🧭', '🚋', '✈️', '🏠', '💰', '🎯', '🔒', '🧪', '🐛', '🎉'];

/** A callout's icon: one of a few, or any emoji typed. */
function IconPicker({ current, set, close }: { current: string; set: (v: string) => void; close: () => void }) {
  const [v, setV] = useState('');
  const pick = (e: string) => { set(e); close(); };
  return (
    <div class="icon-pick">
      <div class="icon-grid" role="listbox" aria-label="Icons">
        {EMOJI.map((e) => <button type="button" role="option" aria-selected={e === current} class={`icon-it${e === current ? ' on' : ''}`} onClick={() => pick(e)}>{e}</button>)}
      </div>
      <form class="icon-own" onSubmit={(e) => { e.preventDefault(); const c = [...v.trim()].slice(0, 2).join(''); if (c) pick(c); }}>
        <input class="field" value={v} placeholder="Or type an emoji" aria-label="Emoji" onInput={(e) => setV(e.currentTarget.value)} />
      </form>
    </div>
  );
}

/** An equation's source, with how it looks as it's typed. Changes apply as they're typed. */
function MathEditor({ latex, block, set, close }: { latex: string; block: boolean; set: (v: string) => void; close: () => void }) {
  const [v, setV] = useState(latex);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  let preview = '';
  try { preview = v.trim() ? katex.renderToString(v, { throwOnError: false, displayMode: block }) : ''; } catch { preview = ''; }
  return (
    <div class="math-edit">
      <textarea ref={input} class="field math-src" rows={block ? 3 : 1} value={v} spellcheck={false} placeholder={block ? 'e = mc^2' : 'x^2'} aria-label="Equation (LaTeX)"
        onInput={(e) => { setV(e.currentTarget.value); set(e.currentTarget.value); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && (!block || e.metaKey || e.ctrlKey)) { e.preventDefault(); close(); } }} />
      {preview ? <div class="math-preview" dangerouslySetInnerHTML={{ __html: preview }} /> : <div class="math-preview muted">LaTeX, as in $x^2$</div>}
      <div class="math-foot"><span class="muted">{block ? 'Ctrl+Enter' : 'Enter'} to finish</span><button type="button" class="btn sm" onClick={close}>Done</button></div>
    </div>
  );
}

/** Edits `doc` in place. Mount one per note (key it by the note), since the binding is made once. */
/** Popups over the text (the toolbar, the / menu, find, mentions) are fixed to the window, outside the note: inside a
 *  whiteboard's card the note is zoomed with the board, which would otherwise move them. */
function Float({ children }: { children: preact.ComponentChildren }) {
  return createPortal(<>{children}</>, document.querySelector('.shell') ?? document.body);
}

/** `inCard`: shown in a card on a whiteboard, among others, so Ctrl+F is left to the page. `fragment`: edits that rich
 *  text (a sticky's on a whiteboard) instead of the note's, with formatting but without the / menu, mentions, the block
 *  handle or files. `ready` is given the editor once it's made. `host`: the note the text is in, when that isn't `note`
 *  (a sticky's whiteboard), so a page named in it shows whether it's inside that note or a link to one elsewhere. */
export function NoteEditor({ doc, note, host: hostNote = note, placeholder, focus, inCard, fragment, ready, onMake }: {
  doc: Y.Doc; note?: string; host?: string; placeholder: string; focus?: boolean; inCard?: boolean; fragment?: Y.XmlFragment; ready?: (editor: Editor) => void; onMake: (kind: Made) => string;
}) {
  const small = !!fragment;
  const s = useSession();
  const wrap = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const ed = useRef<Editor | null>(null);
  const [, redraw] = useState(0);
  const [bar, setBar] = useState<Bar | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const [slash, setSlash] = useState<Slash | null>(null);
  const [hi, setHi] = useState(0);
  const [colouring, setColouring] = useState(false);
  const [handle, setHandle] = useState<Handle | null>(null);
  const [find, setFind] = useState<Find | null>(null);
  const findInput = useRef<HTMLInputElement>(null);
  const overHandle = useRef(false);
  const barEl = useRef<HTMLDivElement>(null);
  const [barW, setBarW] = useState(200);
  useLayoutEffect(() => { const w = barEl.current?.offsetWidth; if (w && w !== barW) setBarW(w); });
  const dismissed = useRef(-1); // where the slash menu was closed with Escape, so it stays closed for that slash
  const linkingRef = useRef(linking);
  linkingRef.current = linking;
  const slashRef = useRef(slash);
  slashRef.current = slash;
  const hiRef = useRef(hi);
  hiRef.current = hi;

  const place = () => {
    const editor = ed.current;
    if (!editor) return;
    const { from, to, empty } = editor.state.selection;
    const inCode = editor.isActive('codeBlock') || editor.state.selection instanceof NodeSelection; // a whole block (just dragged, or an equation) has no text to format
    // Typing a link in the toolbar keeps it up.
    if (!empty && !inCode && !('node' in editor.state.selection) && (editor.view.hasFocus() || linkingRef.current !== null)) {
      const a = editor.view.coordsAtPos(from);
      const b = editor.view.coordsAtPos(to);
      // On a phone the system's own copy and paste menu sits above a selection, so this goes below it.
      const below = coarse() || a.top < 56;
      setBar({ x: (Math.min(a.left, b.left) + Math.max(a.right, b.right)) / 2, y: below ? b.bottom + 8 : a.top - 8, below });
    } else { setBar(null); setLinking(null); setColouring(false); }
    const s = small ? null : slashAt(editor);
    if (s && s.from !== dismissed.current && matching(s.query).length) {
      const c = editor.view.coordsAtPos(s.from);
      const above = c.bottom + 320 > viewHeight() && c.top > 320;
      if (slashRef.current?.query !== s.query) { setHi(0); hiRef.current = 0; }
      setSlash(slashRef.current = { ...s, x: c.left, y: above ? c.top - 6 : c.bottom + 6, above }); // the next key may come before a redraw
    } else {
      if (!s) dismissed.current = -1;
      setSlash(slashRef.current = null);
    }
    redraw((n) => n + 1); // active marks
  };

  const choose = (b: Block) => {
    const editor = ed.current;
    const s = slashRef.current;
    if (!editor || !s) return;
    editor.chain().focus().deleteRange({ from: s.from, to: s.to }).run();
    b.run(editor, (kind) => {
      const id = onMake(kind);
      const node = kind === 'inline' ? { type: 'databaseEmbed', attrs: { id } } : { type: 'pageLink', attrs: { id } };
      editor.chain().focus().insertContent(node).run();
    });
    setSlash(slashRef.current = null);
  };

  useLayoutEffect(() => {
    const editor = new Editor({
      element: host.current!,
      extensions: [...richExtensions({
        title: (id) => title(s.read.notes.get(id)),
        // Pages and databases in the text are drawn by the same components as elsewhere, kept up to date by the session.
        mount: (dom, id) => {
          const embed = dom.tagName === 'DIV';
          render(<SessionCtx.Provider value={s}>{embed ? <Embed s={s} id={id} host={hostNote} /> : <PageChip s={s} id={id} host={hostNote} />}</SessionCtx.Provider>, dom);
          return () => render(null, dom);
        },
        media: mountMedia(s),
        mountMention: (dom, attrs) => mountMention(s, dom, attrs, hostNote),
      }, {
        note,
        pickIcon: (at, current, set) => openPopover((close) => <IconPicker current={current} set={set} close={close} />, at, true),
        editMath: (at, latex, block, set) => openPopover((close) => <MathEditor latex={latex} block={block} set={set} close={close} />, at),
      }), ...(small ? [] : [FileDrop.configure({ upload: (f: File) => keepFile(s, f) })]),
      Collaboration.configure(fragment ? { fragment } : { document: doc, field: CONTENT }), Placeholder.configure({ placeholder })],
      autofocus: focus ? 'end' : false,
      editorProps: {
        attributes: { class: small ? 'md wb-rich' : 'md note-pm', 'aria-label': small ? 'Text' : 'Note', 'aria-multiline': 'true', role: 'textbox' },
        // Copied as Markdown, so a list pasted elsewhere stays a list (- [ ] for a to-do) rather than lines with gaps.
        // A copy from within one line is its plain text.
        clipboardTextSerializer: (slice) => {
          const first = slice.content.firstChild;
          if (!first || first.isInline) return slice.content.textBetween(0, slice.content.size, '\n', (leaf) => (leaf.attrs.id ? title(s.read.notes.get(String(leaf.attrs.id))) : String(leaf.attrs.latex ?? leaf.attrs.date ?? '')));
          try {
            return jsonToMarkdown({ type: 'doc', content: slice.content.toJSON() ?? [] }, (id) => title(s.read.notes.get(id)));
          } catch { return slice.content.textBetween(0, slice.content.size, '\n\n', ' '); }
        },
        handleKeyDown: (_view, e) => {
          const s = slashRef.current;
          const items = s ? matching(s.query) : [];
          if (s && items.length) {
            if (e.key === 'ArrowDown') { setHi((hiRef.current + 1) % items.length); return true; }
            if (e.key === 'ArrowUp') { setHi((hiRef.current - 1 + items.length) % items.length); return true; }
            if (e.key === 'Enter' || e.key === 'Tab') { choose(items[Math.min(hiRef.current, items.length - 1)]); return true; }
            if (e.key === 'Escape') { dismissed.current = s.from; setSlash(null); e.stopPropagation(); return true; }
          }
          if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
            e.stopPropagation();
            (editor.view.dom as HTMLElement).blur(); // at once, so a shortcut typed straight after works
            return true;
          }
          return false;
        },
        // A link opens on a click, as it reads. Selecting across it doesn't.
        handleDOMEvents: {
          click: (_view, e) => {
            const a = (e.target as Element).closest('a');
            const href = a?.getAttribute('href') ?? null;
            if (!a || !openable(href) || !editor.state.selection.empty || e.button !== 0) return false;
            e.preventDefault();
            open(href!, '_blank', 'noopener,noreferrer');
            return true;
          },
        },
      },
      onTransaction: place,
      onFocus: place,
    });
    editor.registerPlugin(findPlugin());
    ed.current = editor;
    ready?.(editor);
    const onScroll = () => place();
    addEventListener('scroll', onScroll, true);
    addEventListener('resize', onScroll);
    return () => {
      removeEventListener('scroll', onScroll, true);
      removeEventListener('resize', onScroll);
      editor.destroy();
      ed.current = null;
    };
  }, []);
  // Ctrl/Cmd+F finds in this note; the browser's own find can't see into folded blocks.
  useEffect(() => {
    if (inCard || small) return;
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'f' || document.querySelector('.modal-layer')) return;
      e.preventDefault();
      setFind((f) => f ?? { query: '', tick: 0 });
      requestAnimationFrame(() => { findInput.current?.focus(); findInput.current?.select(); });
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);

  // The block handle follows the pointer on a computer.
  useEffect(() => {
    if (small) return;
    const el = wrap.current!;
    let hide: ReturnType<typeof setTimeout> | undefined;
    const move = (e: MouseEvent) => {
      const editor = ed.current;
      if (!editor || !fine() || !editor.isEditable || e.buttons) return;
      if ((e.target as Element).closest('.blk-handle')) { clearTimeout(hide); return; }
      const box = editor.view.dom.getBoundingClientRect();
      const at = blockAtPoint(editor.view, e.clientX, e.clientY, e.clientX < box.left);
      const dom = at && editor.view.nodeDOM(at.pos);
      if (!at || !(dom instanceof HTMLElement)) return;
      clearTimeout(hide);
      const r = dom.getBoundingClientRect();
      const w = el.getBoundingClientRect();
      const k = w.width / (el.offsetWidth || w.width) || 1; // zoomed on a whiteboard
      const line = parseFloat(getComputedStyle(dom).lineHeight) || 26;
      // A heading's fold caret sits between, and so does a list item's bullet or number (drawn outside the item).
      const caret = at.node.type.name === 'heading' && at.node.textContent.trim() ? 24
        : at.node.type.name === 'listItem' ? (dom.parentElement?.tagName === 'OL' ? 26 : 18) : 0;
      const x = (r.left - w.left) / k - 50 - caret;
      if (r.left - (50 + caret) * k < 0 || (inCard && x < 0)) { setHandle(null); return; } // no room beside the text (a narrow window)
      setHandle({ at, x, y: (r.top - w.top) / k + Math.max(0, (Math.min(line, r.height / k) - 24) / 2) });
    };
    const leave = () => { clearTimeout(hide); hide = setTimeout(() => { if (!overHandle.current) setHandle(null); }, 300); };
    el.addEventListener('mousemove', move);
    el.addEventListener('mouseleave', leave);
    return () => { el.removeEventListener('mousemove', move); el.removeEventListener('mouseleave', leave); clearTimeout(hide); };
  }, []);

  const editor = ed.current;
  const items = slash ? matching(slash.query) : [];
  const found = editor ? findKey.getState(editor.state) : undefined;
  const findTo = (query: string, current: number) => {
    if (!editor) return;
    editor.view.dispatch(editor.state.tr.setMeta(findKey, { query, current }));
    requestAnimationFrame(() => host.current?.querySelector('.find-hit.cur')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  };
  const step = (by: number) => {
    const m = found?.matches.length ?? 0;
    if (m) findTo(found!.query, (found!.current + by + m) % m);
  };
  const closeFind = () => { setFind(null); findTo('', 0); };

  const mark = (name: string, run: () => void, label: string, glyph: JSX.Element) => (
    <button type="button" class={`rt-b${editor?.isActive(name) ? ' on' : ''}`} title={label} aria-label={label} aria-pressed={!!editor?.isActive(name)}
      onMouseDown={keep} onClick={run}>{glyph}</button>
  );
  const applyLink = (href: string) => {
    if (!editor) return;
    const chain = editor.chain().focus().extendMarkRange('link');
    (href.trim() ? chain.setLink({ href: withScheme(href.trim()) }) : chain.unsetLink()).run();
    setLinking(null);
  };

  return (
    <div class="note-rich" ref={wrap}>
      <div ref={host} />
      {editor && !small && <Float><MentionMenu s={s} editor={editor} doc={doc} /></Float>}
      {editor && handle && (
        <div class="blk-handle" style={{ left: `${handle.x}px`, top: `${handle.y}px` }}
          onMouseEnter={() => { overHandle.current = true; }} onMouseLeave={() => { overHandle.current = false; }}>
          <button type="button" class="blk-b" title="Add a block below" aria-label="Add a block below" onMouseDown={keep} onClick={() => addBelow(editor, handle.at)}>+</button>
          <button type="button" class="blk-b grip" title="Drag to move, click for more" aria-label="Block menu" draggable
            onDragStart={(e) => dragBlock(editor.view, handle.at, e)} onDragEnd={() => setHandle(null)}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const at = { x: r.left + 220, y: r.bottom + 4 }; // the menu opens to the right of the handle, and so does a submenu
              openMenu(blockItems(editor, handle.at, (sub: Item[]) => openMenu(sub, at), convertItems(s, editor, handle.at, note)), at);
            }}><Grip /></button>
        </div>
      )}
      {editor && find && <Float>
        <div class="find-bar" role="search">
          <input ref={findInput} value={find.query} placeholder="Find in page" aria-label="Find in page" enterKeyHint="search"
            onInput={(e) => { const q = e.currentTarget.value; setFind({ query: q, tick: find.tick + 1 }); findTo(q, 0); }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind(); editor.commands.focus(); }
              if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); step(e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey) ? -1 : 1); }
            }} />
          <span class="find-count">{found?.matches.length ? `${found.current + 1} of ${found.matches.length}` : find.query.trim() ? 'No matches' : ''}</span>
          <button type="button" class="icon-btn" aria-label="Previous match" disabled={!found?.matches.length} onClick={() => step(-1)}>↑</button>
          <button type="button" class="icon-btn" aria-label="Next match" disabled={!found?.matches.length} onClick={() => step(1)}>↓</button>
          <button type="button" class="icon-btn" aria-label="Close find" onClick={closeFind}><Close size={14} /></button>
        </div>
      </Float>}
      {editor && bar && <Float>
        <div ref={barEl} class={`rt-bar${bar.below ? ' below' : ''}`} role="toolbar" aria-label="Formatting"
          style={{ left: `${Math.max(8 + barW / 2, Math.min(bar.x, innerWidth - 8 - barW / 2))}px`, top: `${bar.y}px` }}>
          {colouring ? (
            <div class="rt-colours" role="group" aria-label="Colour">
              <button type="button" class="rt-b" title="Default" aria-label="Default colour" onMouseDown={keep} onClick={() => { colourItems(editor, null)[0].run(); setColouring(false); }}><Swatch c="" /></button>
              {COLOURS.map((c, i) => (
                <button type="button" class="rt-b" title={colourItems(editor, null)[1 + i].label} aria-label={colourItems(editor, null)[1 + i].label} onMouseDown={keep}
                  onClick={() => { colourItems(editor, null)[1 + i].run(); setColouring(false); }}><Swatch c={c} /></button>
              ))}
              <span class="rt-sep" />
              {COLOURS.map((c, i) => (
                <button type="button" class="rt-b" title={colourItems(editor, null)[1 + COLOURS.length + i].label} aria-label={colourItems(editor, null)[1 + COLOURS.length + i].label} onMouseDown={keep}
                  onClick={() => { colourItems(editor, null)[1 + COLOURS.length + i].run(); setColouring(false); }}><Swatch c={c} bg /></button>
              ))}
            </div>
          ) : linking === null ? (
            <>
              {mark('bold', () => editor.chain().focus().toggleBold().run(), 'Bold', <b>B</b>)}
              {mark('italic', () => editor.chain().focus().toggleItalic().run(), 'Italic', <i>I</i>)}
              {mark('strike', () => editor.chain().focus().toggleStrike().run(), 'Strikethrough', <s>S</s>)}
              {mark('code', () => editor.chain().focus().toggleCode().run(), 'Code', <span class="rt-mono">{'</>'}</span>)}
              <span class="rt-sep" />
              {mark('link', () => setLinking((editor.getAttributes('link').href as string | undefined) ?? ''), 'Link', <Link size={14} />)}
              <button type="button" class={`rt-b${editor.isActive('textColor') || editor.isActive('highlight') ? ' on' : ''}`} title="Colour" aria-label="Colour" onMouseDown={keep}
                onClick={() => setColouring(true)}><span class="rt-a">A</span></button>
              {coarse() && (() => {
                const at = blockAtSelection(editor);
                return at && canTurn(at) && (
                  <button type="button" class="rt-b rt-turn" onMouseDown={keep} onClick={(e) => openMenu([...turnIntoItems(editor, at), ...convertItems(s, editor, at, note)], e.currentTarget)}>Turn into</button>
                );
              })()}
            </>
          ) : (
            <form class="rt-link" onSubmit={(e) => { e.preventDefault(); applyLink(linking); }}>
              <input autoFocus value={linking} placeholder="Paste a link…" aria-label="Link"
                onInput={(e) => setLinking(e.currentTarget.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setLinking(null); editor.commands.focus(); } }} />
              <button type="submit" class="rt-b" onMouseDown={keep}>{linking.trim() || !editor.isActive('link') ? 'Apply' : 'Remove'}</button>
            </form>
          )}
        </div>
      </Float>}
      {slash && items.length > 0 && <Float>
        <div class={`menu rt-slash${slash.above ? ' above' : ''}`} role="listbox" aria-label="Blocks"
          style={{ left: `${Math.max(8, Math.min(slash.x, innerWidth - 248))}px`, ...(slash.above ? { bottom: `${innerHeight - slash.y}px` } : { top: `${slash.y}px` }) }}>
          <div class="menu-items">
            {items.map((b, n) => (
              <button type="button" role="option" aria-selected={n === hi} class={`menu-it${n === hi ? ' hi' : ''}`}
                onMouseDown={keep} onMouseEnter={() => setHi(n)} onClick={() => choose(b)}>
                <span class="menu-ic">{b.icon}</span><span class="menu-lbl">{b.label}</span>
                {b.hint && <span class="menu-note">{b.hint}</span>}
              </button>
            ))}
          </div>
        </div>
      </Float>}
    </div>
  );
}


