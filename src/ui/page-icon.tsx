// A page's icon: an emoji, an icon from Quill's own set in a colour (lib/icon-set.ts) or a picture of its own, drawn big
// above its title and small wherever the page is named (the sidebar, favourites, crumbs, links in text, search,
// databases). Clicking it, big or in the sidebar, opens the picker (Emoji, Icons, Upload), which also removes it. A page
// without one shows the page glyph, as before. The emoji and icons are bundled (lib/emoji.ts, lib/icon-set.ts).
import { useEffect, useRef, useState } from 'preact/hooks';
import { OPTION_COLOURS, type OptionColour } from '../lib/databases';
import { findSetIcons, ICON_SET, readSetIcon, type SetIcon } from '../lib/icon-set';
import { chooseFiles } from '../lib/media';
import { keepFile, useFile } from './media';
import { EMOJI, findEmoji } from '../lib/emoji';
import { title, type Note, type Tree } from '../lib/notes';
import { setIcon } from '../lib/pages';
import { useSession, type Session } from '../lib/session';
import { Page, Picture, Table, Whiteboard } from './icons';
import { openPopover } from './overlay';
import { Smile } from './page-glyphs';
import { coverOf } from '../lib/notes';
import { pickCover } from './cover';

/** A page's icon, small: its emoji, else the page (or database) glyph. `linked`: the page is shown somewhere it doesn't
 *  live (a link to it, not a page inside), marked with a small arrow. */
export function PageIcon({ n, size = 14, linked }: { n: Note | undefined; size?: number; linked?: boolean }) {
  const icon = n?.icon
    ? <IconOf icon={n.icon} size={size} />
    : n?.kind === 'database' ? <Table size={size} /> : n?.kind === 'whiteboard' ? <Whiteboard size={size} /> : <Page size={size} />;
  if (!linked) return icon;
  return (
    <span class="pg-linked" aria-hidden="true">
      {icon}
      <span class="pg-arrow"><svg viewBox="0 0 8 8" width="8" height="8"><path d="M2.2 5.8 5.8 2.2M3 2.2h2.8V5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" /></svg></span>
    </span>
  );
}

/** An icon drawn from its set's line drawing, in its colour. */
export const Glyph = ({ icon, size }: { icon: SetIcon; size: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" stroke-width={size >= 32 ? 1.5 : 1.8} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={icon.d} /></svg>
);

/** A picture used as an icon. */
function IconPicture({ s, file, size }: { s: Session; file: string; size: number }) {
  const { url } = useFile(s, file);
  return url ? <img class="pg-pic" src={url} alt="" width={size} height={size} draggable={false} /> : <span class="pg-pic empty" style={{ width: `${size}px`, height: `${size}px` }} />;
}

/** A page's icon as Note.icon has it (an emoji, `i:…` or `f:…`), at a size. */
export function IconOf({ icon, size }: { icon: string; size: number }) {
  const s = useSession();
  const box = { width: `${size}px`, height: `${size}px` };
  if (icon.startsWith('f:')) return <span class="pg-ic" style={box} aria-hidden="true"><IconPicture s={s} file={icon.slice(2)} size={size} /></span>;
  if (icon.startsWith('i:')) {
    const got = readSetIcon(icon.slice(2));
    return <span class={`pg-ic oc-${got?.colour ?? 'grey'}`} style={box} aria-hidden="true">{got && <Glyph icon={got.icon} size={size} />}</span>;
  }
  return <span class="pg-ic" style={{ fontSize: `${Math.round(size * 0.95)}px`, ...box }} aria-hidden="true">{icon}</span>;
}

/** Where a page shown in `host` (a note's text, a whiteboard) lives when that isn't inside `host`: its parent's name,
 *  or 'Notes' at the top. null if it's inside `host`, or there's no host or page. */
export function livesElsewhere(t: Tree, n: Note | undefined, host: string | undefined): string | null {
  if (!n || host === undefined || n.parent === host) return null;
  return n.parent ? title(t.notes.get(n.parent)) : 'Notes';
}

/** Opens the icon picker below `at`. */
export function pickIcon(s: Session, n: Note, at: Element) {
  openPopover((close) => <IconPicker s={s} current={n.icon ?? ''} set={(icon) => setIcon(s.treeDoc, n.id, icon)} close={close} />, at);
}

/** Opens the picker for any icon (a database column's): emoji and Quill's icons, no pictures. */
export function pickAnyIcon(s: Session, current: string, set: (icon: string) => void, at: Element) {
  openPopover((close) => <IconPicker s={s} current={current} set={set} close={close} noUpload />, at);
}

type Tab = 'emoji' | 'icons' | 'upload';
const TAB_KEY = 'quill.icon-tab';
const COLOUR_KEY = 'quill.icon-colour';
const remembered = <T extends string>(key: string, ok: readonly T[], or: T): T => { try { const v = localStorage.getItem(key) as T; return ok.includes(v) ? v : or; } catch { return or; } };
const remember = (key: string, v: string) => { try { localStorage.setItem(key, v); } catch { /* private mode */ } };

/** Emoji, Quill's icons in a colour, or a picture of your own (each tab remembered on this device). */
function IconPicker({ s, current, set: save, close, noUpload }: { s: Session; current: string; set: (icon: string) => void; close: () => void; noUpload?: boolean }) {
  const tabs = noUpload ? (['emoji', 'icons'] as const) : (['emoji', 'icons', 'upload'] as const);
  const [tab, setTab] = useState<Tab>(() => (current.startsWith('i:') ? 'icons' : current.startsWith('f:') && !noUpload ? 'upload' : remembered<Tab>(TAB_KEY, tabs, 'emoji')));
  const set = (icon: string) => { save(icon); close(); };
  const go = (t: Tab) => { setTab(t); remember(TAB_KEY, t); };
  return (
    <div class="icon-pick">
      <div class="icon-tabs" role="tablist">
        {tabs.map((t) => (
          <button type="button" role="tab" key={t} aria-selected={tab === t} class={`icon-tab${tab === t ? ' on' : ''}`} onClick={() => go(t)}>{t === 'emoji' ? 'Emoji' : t === 'icons' ? 'Icons' : 'Upload'}</button>
        ))}
        {current && <button type="button" class="icon-tab rm" onClick={() => set('')}>{noUpload ? 'Reset' : 'Remove'}</button>}
      </div>
      {tab === 'emoji' && <EmojiPicker has={false} pick={set} />}
      {tab === 'icons' && <SetPicker current={current.startsWith('i:') ? current.slice(2) : ''} pick={(v) => set(`i:${v}`)} />}
      {tab === 'upload' && (
        <button type="button" class="icon-drop" onClick={() => chooseFiles('image', false, ([file]) => { const f = file && keepFile(s, file); if (f) set(`f:${f.id}`); })}
          onDragOver={(e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); e.currentTarget.classList.add('over'); } }}
          onDragLeave={(e) => e.currentTarget.classList.remove('over')}
          onDrop={(e) => {
            const file = [...(e.dataTransfer?.files ?? [])].find((f) => f.type.startsWith('image/'));
            if (!file) return;
            e.preventDefault();
            const f = keepFile(s, file);
            if (f) set(`f:${f.id}`);
          }}>
          <span>Choose a picture</span><small>or drop one here · square works best</small>
        </button>
      )}
    </div>
  );
}

/** Quill's own icons, found by name, drawn in the colour chosen. */
function SetPicker({ current, pick }: { current: string; pick: (v: string) => void }) {
  const [q, setQ] = useState('');
  const cur = current ? readSetIcon(current) : null;
  const [colour, setColour] = useState<OptionColour>(() => cur?.colour ?? remembered(COLOUR_KEY, OPTION_COLOURS, 'grey'));
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!matchMedia('(pointer: coarse)').matches) input.current?.focus(); }, []);
  const list = q.trim() ? findSetIcons(q) : ICON_SET;
  return (
    <div class="emoji-pick">
      <input ref={input} class="field" placeholder="Find an icon…" value={q} aria-label="Find an icon" onInput={(e) => setQ(e.currentTarget.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && list[0]) { e.preventDefault(); pick(`${list[0].name}:${colour}`); } }} />
      <div class="icon-colours" role="radiogroup" aria-label="Colour">
        {OPTION_COLOURS.map((c) => <button type="button" key={c} role="radio" aria-checked={c === colour} aria-label={c} title={c} class={`icon-colour oc-${c}${c === colour ? ' on' : ''}`} onClick={() => { setColour(c); remember(COLOUR_KEY, c); }} />)}
      </div>
      <div class={`emoji-scroll oc-${colour}`}>
        {list.length
          ? <div class="emoji-grid">{list.map((i) => <button type="button" class={`emo set-ic${cur?.icon.name === i.name ? ' on' : ''}`} key={i.name} title={i.name} aria-label={i.name} onClick={() => pick(`${i.name}:${colour}`)}><Glyph icon={i} size={20} /></button>)}</div>
          : <p class="menu-empty">No icon called that.</p>}
      </div>
    </div>
  );
}

/** Above the title: one row with Add icon and Add cover, for whichever the page lacks (shown on hover on a computer),
 *  then the icon, big; clicking it changes or removes it. */
export function IconHead({ s, n, cover }: { s: Session; n: Note; cover: boolean }) {
  const addCover = cover && !coverOf(s.treeDoc, n.id);
  return (
    <div class={`pg-head${n.icon ? ' has' : ''}`}>
      {(!n.icon || addCover) && (
        <div class="pg-adds">
          {!n.icon && <button type="button" class="pg-act" onClick={(e) => pickIcon(s, n, e.currentTarget)}><Smile size={14} /><span>Add icon</span></button>}
          {addCover && <button type="button" class="pg-act" onClick={() => pickCover(s, n.id)}><Picture size={14} /><span>Add cover</span></button>}
        </div>
      )}
      {n.icon && <button type="button" class={`pg-big${n.icon.startsWith('i:') || n.icon.startsWith('f:') ? ' drawn' : ''}`} aria-label="Change icon" title="Change icon" onClick={(e) => pickIcon(s, n, e.currentTarget)}>{n.icon.startsWith('i:') || n.icon.startsWith('f:') ? <IconOf icon={n.icon} size={64} /> : n.icon}</button>}
    </div>
  );
}

/** A page's small icon in the sidebar, as a button that opens the picker. */
export function SideIcon({ s, n }: { s: Session; n: Note }) {
  return (
    <button type="button" class="side-ic" aria-label={n.icon ? 'Change icon' : 'Add icon'} title={n.icon ? 'Change icon' : 'Add icon'}
      onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); pickIcon(s, n, e.currentTarget); }}>
      <PageIcon n={n} />
    </button>
  );
}

export function EmojiPicker({ has, pick }: { has: boolean; pick: (emoji: string) => void }) {
  const [q, setQ] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!matchMedia('(pointer: coarse)').matches) input.current?.focus(); }, []);
  const found = q.trim() ? findEmoji(q) : null;
  const cell = (char: string, words: string) => (
    <button type="button" class="emo" key={char} title={words} aria-label={words} onClick={() => pick(char)}>{char}</button>
  );
  return (
    <div class="emoji-pick">
      <div class="emoji-top">
        <input ref={input} class="field" placeholder="Find an emoji…" value={q} aria-label="Find an emoji"
          onInput={(e) => setQ(e.currentTarget.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && found?.[0]) { e.preventDefault(); pick(found[0].char); } }} />
        {has && <button type="button" class="btn sm" onClick={() => pick('')}>Remove</button>}
      </div>
      <div class="emoji-scroll">
        {found
          ? (found.length ? <div class="emoji-grid">{found.map((e) => cell(e.char, e.words))}</div> : <p class="menu-empty">No emoji called that.</p>)
          : EMOJI.map((g) => (
            <section key={g.name} aria-label={g.name}>
              <h3 class="emoji-h">{g.name}</h3>
              <div class="emoji-grid">{g.emoji.map((e) => cell(e.char, e.words))}</div>
            </section>
          ))}
      </div>
    </div>
  );
}
