// Files as they're shown: an image block and a file chip in a note's text (nodes in src/lib/media.ts), the chips of a
// database's Files column, and choosing files to add. A file shows from the device's own copy at once, while it's
// waiting to upload too, and is downloaded and kept the first time it's shown elsewhere (src/lib/files.ts).
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { addFiles, filesIn, removeFile, type CellFile, type Column, type Row } from '../lib/databases';
import { isImage, sizeText, TooBig, type FileMeta } from '../lib/files';
import { chooseFiles, MIN_WIDTH, widthOf, type Attrs, type MediaMount, type NodeApi } from '../lib/media';
import { notesOf } from '../lib/notes';
import { SessionCtx, useSession, type Session } from '../lib/session';
import { Clip, Close, External, Plus, Trash } from './icons';
import { openPopover, toast } from './overlay';

/** Keeps a file and queues it to upload, or says why it can't. */
export function keepFile(s: Session, file: File): FileMeta | null {
  try { return s.files.add(file); } catch (e) {
    if (e instanceof TooBig) { toast(e.message); return null; }
    throw e;
  }
}

/** A file's URL on this device (downloading it the first time), and whether it's still waiting to upload. */
export function useFile(s: Session, id: string) {
  const [url, setUrl] = useState(() => s.files.url(id) ?? null);
  const [, bump] = useState(0);
  useEffect(() => s.files.onChange(() => bump((n) => n + 1)), [s]);
  const state = s.files.state(id);
  useEffect(() => {
    if (!id) return;
    let live = true;
    const now = s.files.url(id);
    if (now) { setUrl(now); return; }
    setUrl(null);
    void s.files.load(id).then((u) => { if (live && u) setUrl(u); });
    return () => { live = false; };
  }, [id, s.sync.status, state === 'missing']); // tried again once back online, or once another device has uploaded it
  return { url, state };
}

/** What opens in a tab of its own. Never SVG or HTML: from a blob: URL their scripts would run as Quill. */
const viewable = (type: string) => (isImage(type) && !/svg/i.test(type)) || /^(application\/pdf|text\/plain|audio\/|video\/)/i.test(type);

/** Opens a file in a new tab (what a browser shows safely: images, PDFs, plain text) or downloads it. */
export async function openFile(s: Session, f: { id: string; name: string; type: string }) {
  const tab = viewable(f.type) ? open('', '_blank') : null; // opened during the click, so it isn't blocked
  const url = s.files.url(f.id) ?? await s.files.load(f.id);
  if (!url) {
    tab?.close();
    toast(s.files.state(f.id) === 'missing' ? 'This file isn’t available. It may still be uploading from another device.' : 'This file opens once you’re online.');
    return;
  }
  // The type the bytes are kept as decides, not the one the note says.
  const kept = s.files.typeOf(f.id);
  if (tab && kept !== undefined && viewable(kept)) { tab.location.href = url; return; }
  tab?.close();
  const a = document.createElement('a');
  a.href = url;
  a.download = f.name;
  a.click();
}

function Status({ s, id }: { s: Session; id: string }) {
  const state = s.files.state(id);
  if (state === 'waiting') return <span class="file-state">{s.sync.status === 'offline' ? 'Uploads when online' : 'Uploading…'}</span>;
  if (state === 'failed') return <span class="file-state err">Couldn’t upload</span>;
  return null;
}

/** An image in a note's text: as wide as the text or narrower (drag a side), with a caption under it. */
function ImageView({ s, attrs, api: { set, remove, select }, selected }: { s: Session; attrs: Attrs; api: NodeApi; selected: boolean }) {
  useSession();
  const id = String(attrs.file ?? '');
  const { url, state } = useFile(s, id);
  const [live, setLive] = useState<number | null>(null);
  const fig = useRef<HTMLElement>(null);
  const width = live ?? widthOf(attrs.width);
  const caption = String(attrs.caption ?? '');
  const drag = (side: -1 | 1) => (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    const box = fig.current?.parentElement?.getBoundingClientRect().width ?? 1;
    const x0 = e.clientX;
    const w0 = (width / 100) * box;
    let w = width;
    el.setPointerCapture(e.pointerId);
    // The image stays centred, so a side moves half as far as the width changes.
    const move = (ev: PointerEvent) => { w = Math.max(MIN_WIDTH, Math.min(100, ((w0 + side * 2 * (ev.clientX - x0)) / box) * 100)); setLive(w); };
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      setLive(null);
      set({ width: Math.round(w) });
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  };
  return (
    <figure ref={fig} class={`img-block${selected ? ' sel' : ''}${caption ? ' has-cap' : ''}`} style={{ width: `${width}%` }}>
      <div class="img-frame" onClick={(e) => { if (!(e.target as Element).closest('button, [data-own]')) select(); }}>
        {url
          ? <img src={url} alt={caption} draggable={false} />
          : <div class="img-empty">{state === 'missing' ? 'This image isn’t available. It may still be uploading from another device.' : s.sync.status === 'offline' ? 'This image shows once you’re online.' : 'Loading…'}</div>}
        <span class="img-grip l" data-own role="separator" aria-label="Resize image" onPointerDown={drag(-1)} />
        <span class="img-grip r" data-own role="separator" aria-label="Resize image" onPointerDown={drag(1)} />
        <Status s={s} id={id} />
        <span class="img-acts">
          <button type="button" class="img-act" aria-label="Open the image" title="Open" onClick={() => void openFile(s, { id, name: caption || 'image', type: 'image/png' })}><External size={14} /></button>
          <button type="button" class="img-act" aria-label="Remove the image" title="Remove" onClick={remove}><Trash size={14} /></button>
        </span>
      </div>
      <input class="img-cap" value={caption} placeholder="Add a caption" aria-label="Caption" data-own
        onInput={(e) => set({ caption: e.currentTarget.value })}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.currentTarget.blur(); } }} />
    </figure>
  );
}

/** A file in a line of text, or in a Files cell: its icon, name and size. A click opens or downloads it. */
export function FileChipView({ s, f, compact }: { s: Session; f: { id: string; name: string; size: number; type: string }; compact?: boolean }) {
  useSession();
  useFile(s, f.id); // kept on the device once seen, so it opens offline
  return (
    <a class={`file-chip${compact ? ' compact' : ''}`} href="#" title={`${f.name}${f.size ? ` · ${sizeText(f.size)}` : ''}`}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); void openFile(s, f); }}>
      <Clip size={13} /><span class="file-name ell">{f.name || 'file'}</span>
      {!compact && f.size > 0 && <span class="file-size">{sizeText(f.size)}</span>}
      {!compact && <Status s={s} id={f.id} />}
    </a>
  );
}

/** Draws the editor's image and file nodes. */
export function mountMedia(s: Session): MediaMount {
  return (dom, kind, api) => {
    const draw = (attrs: Attrs, selected: boolean) => render(
      <SessionCtx.Provider value={s}>
        {kind === 'image'
          ? <ImageView s={s} attrs={attrs} selected={selected} api={api} />
          : <FileChipView s={s} f={{ id: String(attrs.file ?? ''), name: String(attrs.name ?? ''), size: Number(attrs.size) || 0, type: String(attrs.type ?? '') }} />}
      </SessionCtx.Provider>, dom);
    return { update: draw, destroy: () => render(null, dom) };
  };
}

/** A row's files in a Files column: chips that open them; the cell opens a list to add and remove them. */
export function FilesCell({ s, col, row }: { s: Session; col: Column; row: Row }) {
  const files = filesIn(notesOf(s.treeDoc).get(row.note.id), col.id);
  const edit = (at: Element) => openPopover((close) => <FilesPicker colId={col.id} name={col.name || 'Files'} rowId={row.note.id} close={close} />, at, true);
  return (
    <div class="cell-pick cell-files" role="button" tabIndex={0} aria-label={`${col.name || 'Files'}: add or remove files`}
      onClick={(e) => { if (!(e.target as Element).closest('a')) edit(e.currentTarget as Element); }}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) edit(e.currentTarget as Element); }}>
      {files.map((f) => <FileChipView s={s} f={f} key={f.id} compact />)}
    </div>
  );
}

function FilesPicker({ colId, name, rowId, close }: { colId: string; name: string; rowId: string; close: () => void }) {
  const s = useSession();
  const files: CellFile[] = filesIn(notesOf(s.treeDoc).get(rowId), colId);
  const add = () => chooseFiles('file', true, (picked) => {
    const kept = picked.map((f) => keepFile(s, f)).filter((f): f is FileMeta => !!f);
    addFiles(s.treeDoc, rowId, colId, kept);
  });
  return (
    <div class="pop-body">
      <h2 class="pop-title">{name}</h2>
      <div class="move-list" role="list">
        {files.map((f) => (
          <div class="opt" key={f.id} role="listitem">
            <FileChipView s={s} f={f} />
            <button type="button" class="icon-btn" aria-label={`Remove ${f.name}`} onClick={() => removeFile(s.treeDoc, rowId, colId, f.id)}><Close size={12} /></button>
          </div>
        ))}
        {!files.length && <p class="menu-empty">No files yet.</p>}
      </div>
      <div class="pop-add"><button type="button" class="pop-addbtn" onClick={add}><Plus size={14} /> Add files…</button></div>
      <div class="pop-add"><button type="button" class="pop-addbtn" onClick={close}>Done</button></div>
    </div>
  );
}
