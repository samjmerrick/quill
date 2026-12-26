// Menus, dialogs and the toast: one of each open at a time, opened from anywhere with the functions below.
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

/** `more` opens another menu (shown with ›); `on` is a setting that's on (shown with ✓); `line` puts a line above it. */
export interface Item { label: string; icon?: JSX.Element; run: () => void; danger?: boolean; key?: string; more?: boolean; on?: boolean; line?: boolean }

type Layer =
  | { kind: 'menu'; items: Item[]; x: number; y: number }
  | { kind: 'popover'; render: (close: () => void) => JSX.Element; x: number; y: number; id?: number }
  | { kind: 'dialog'; render: (close: () => void) => JSX.Element; cls?: string; label?: string };

let layer: Layer | null = null;
let opened = 0;
let toastNow: { text: string; action?: { label: string; run: () => void }; id: number } | null = null;
const subs = new Set<() => void>();
const changed = () => subs.forEach((s) => s());

let lastMenu = { x: 0, y: 0 };
export function openMenu(items: Item[], at: Element | { x: number; y: number }) {
  const r = at instanceof Element ? at.getBoundingClientRect() : null;
  const x = r ? r.right : (at as { x: number }).x;
  const y = r ? r.bottom + 4 : (at as { y: number }).y;
  lastMenu = { x, y };
  layer = { kind: 'menu', items, x, y };
  changed();
}
/** A menu in place of the last one (an item's ▸ list). */
export const openSubmenu = (items: Item[]) => openMenu(items, lastMenu);
/** A small panel dropped from `at`, as wide as what it holds (a form, a list); closed by clicking outside or Esc. */
export function openPopover(render: (close: () => void) => JSX.Element, at: Element) {
  const r = at.getBoundingClientRect();
  layer = { kind: 'popover', render, x: r.left, y: r.bottom + 4, id: ++opened }; // a new one is placed afresh, also when it replaces another
  changed();
}
/** `cls` is for one laid out in its own way, and `label` its name. */
export function openDialog(render: (close: () => void) => JSX.Element, { cls, label }: { cls?: string; label?: string } = {}) { layer = { kind: 'dialog', render, cls, label }; changed(); }
export function closeLayer() { layer = null; changed(); }

let toastTimer: ReturnType<typeof setTimeout> | undefined;
/** Something to say, with perhaps something to do about it. `stay` keeps it until that's done or another takes its place. */
export function toast(text: string, action?: { label: string; run: () => void }, stay = false) {
  toastNow = { text, action, id: Date.now() };
  clearTimeout(toastTimer);
  if (!stay) toastTimer = setTimeout(() => { toastNow = null; changed(); }, action ? 6000 : 3000);
  changed();
}

/** Where a menu for what's being typed goes: under the line, or over it where there's more room, and no taller than that room. */
export interface Beside { x: number; y: number; above: boolean; room: number }
export function besideLine(line: { left: number; top: number; bottom: number }): Beside {
  const v = visualViewport; // what a phone's keyboard leaves
  const top = v?.offsetTop ?? 0;
  const over = line.top - top - 14, under = top + (v?.height ?? innerHeight) - line.bottom - 14; // 6 from the line, 8 from the edge
  const above = under < 320 && over > under;
  return { x: line.left, y: above ? line.top - 6 : line.bottom + 6, above, room: Math.max(0, above ? over : under) };
}
export const besideStyle = (b: Beside, width: number) => ({
  left: `${Math.max(8, Math.min(b.x, innerWidth - width - 8))}px`, maxHeight: `min(420px, 70vh, ${b.room}px)`,
  ...(b.above ? { bottom: `${innerHeight - b.y}px` } : { top: `${b.y}px` }),
});

/** Mount once: draws whatever is open. */
export function Overlays() {
  const [, bump] = useState(0);
  useEffect(() => { const s = () => bump((n) => n + 1); subs.add(s); return () => void subs.delete(s); }, []);
  useEffect(() => {
    if (!layer) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); closeLayer(); } };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, [layer]);
  return (
    <>
      {layer?.kind === 'menu' && <Menu items={layer.items} x={layer.x} y={layer.y} />}
      {layer?.kind === 'popover' && <Popover key={layer.id} render={layer.render} x={layer.x} y={layer.y} />}
      {layer?.kind === 'dialog' && (
        <div class={`modal-layer${layer.cls ? ` ${layer.cls}-layer` : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget) closeLayer(); }}>
          <div class={`modal${layer.cls ? ` ${layer.cls}` : ''}`} role="dialog" aria-modal="true" aria-label={layer.label}>{layer.render(closeLayer)}</div>
        </div>
      )}
      {toastNow && (
        <div class={`toast${toastNow.action ? ' with-btn' : ''}`} role="status" key={toastNow.id}>
          <span>{toastNow.text}</span>
          {toastNow.action && (
            <button type="button" class="toast-btn" onClick={() => { toastNow!.action!.run(); toastNow = null; changed(); }}>{toastNow.action.label}</button>
          )}
        </div>
      )}
    </>
  );
}

function Popover({ render, x, y }: { render: (close: () => void) => JSX.Element; x: number; y: number }) {
  const el = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  useEffect(() => {
    const m = el.current!;
    setPos({ left: Math.max(8, Math.min(x, innerWidth - m.offsetWidth - 8)), top: y + m.offsetHeight > innerHeight - 8 ? Math.max(8, y - m.offsetHeight - 40) : y });
    const first = m.querySelector<HTMLElement>('input,textarea,select,button');
    (first?.tagName === 'SELECT' ? m : first)?.focus(); // a dropdown would only be outlined: Tab goes to it
    // It grows as things are added to it (a filter, a column's types): keep all of it on the screen.
    const grown = new ResizeObserver(() => setPos((p) => {
      const left = Math.max(8, Math.min(p.left, innerWidth - m.offsetWidth - 8)), top = Math.max(8, Math.min(p.top, innerHeight - m.offsetHeight - 8));
      return left === p.left && top === p.top ? p : { left, top };
    }));
    grown.observe(m);
    return () => grown.disconnect();
  }, []);
  return (
    <div class="menu-layer" onMouseDown={(e) => { if (e.target === e.currentTarget) closeLayer(); }}>
      <div class="menu pop" ref={el} tabIndex={-1} role="dialog" style={{ left: `${pos.left}px`, top: `${pos.top}px` }}>{render(closeLayer)}</div>
    </div>
  );
}

function Menu({ items, x, y }: { items: Item[]; x: number; y: number }) {
  const el = useRef<HTMLDivElement>(null);
  const [hi, setHi] = useState(-1);
  const [pos, setPos] = useState({ left: x - 220, top: y });
  useEffect(() => {
    const m = el.current!;
    const w = m.offsetWidth;
    const h = m.offsetHeight;
    setPos({ left: Math.max(8, Math.min(x - w, innerWidth - w - 8)), top: y + h > innerHeight - 8 ? Math.max(8, y - h - 40) : y });
    m.focus();
  }, []);
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((hi + 1) % items.length); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setHi((hi - 1 + items.length) % items.length); }
    if (e.key === 'Enter' && hi >= 0) { e.preventDefault(); closeLayer(); items[hi].run(); }
  };
  return (
    <div class="menu-layer" onMouseDown={(e) => { if (e.target === e.currentTarget) closeLayer(); }}>
      <div class="menu" ref={el} tabIndex={-1} role="menu" onKeyDown={key} style={{ left: `${pos.left}px`, top: `${pos.top}px` }}>
        <div class="menu-items">
          {items.map((it, n) => (
            <button type="button" role={it.on === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={it.on === undefined ? undefined : it.on} aria-haspopup={it.more ? 'menu' : undefined} class={`menu-it${n === hi ? ' hi' : ''}${it.danger ? ' danger' : ''}${it.line ? ' line' : ''}`}
              onMouseEnter={() => setHi(n)} onClick={() => { closeLayer(); it.run(); }}>
              {it.icon && <span class="menu-ic">{it.icon}</span>}<span class="menu-lbl">{it.label}</span>{it.key && <kbd>{it.key}</kbd>}
              {it.on && <span class="menu-check" aria-label="On">✓</span>}{it.more && <span class="menu-more" aria-hidden="true">›</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Asks for a name. */
export function askName(title: string, initial: string, ok: string, done: (name: string) => void) {
  openDialog((close) => <NameDialog title={title} initial={initial} ok={ok} done={(n) => { close(); done(n); }} close={close} />);
}
function NameDialog({ title, initial, ok, done, close }: { title: string; initial: string; ok: string; done: (n: string) => void; close: () => void }) {
  const [v, setV] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (v.trim()) done(v.trim()); }}>
      <h2 class="modal-title">{title}</h2>
      <input ref={input} class="field" value={v} onInput={(e) => setV(e.currentTarget.value)} aria-label="Name" />
      <div class="modal-foot">
        <button type="button" class="btn" onClick={close}>Cancel</button>
        <button type="submit" class="btn pri" disabled={!v.trim()}>{ok}</button>
      </div>
    </form>
  );
}

/** Asks before doing something that can't be undone. */
export function confirmThen(title: string, body: string, ok: string, run: () => void) {
  openDialog((close) => (
    <div>
      <h2 class="modal-title">{title}</h2>
      <p class="modal-body">{body}</p>
      <div class="modal-foot">
        <button type="button" class="btn" onClick={close}>Cancel</button>
        <button type="button" class="btn danger" onClick={() => { close(); run(); }}>{ok}</button>
      </div>
    </div>
  ));
}
