// A page's cover: an image full width above the title. Added from "Add cover" above the title (page-icon.tsx); on the
// cover's top right, Change (another image, or Remove) and Reposition (drag it up or down, then Done). Kept in the page tree (notes.ts `coverOf`).
import { useRef, useState } from 'preact/hooks';
import { chooseFiles } from '../lib/media';
import { coverOf, setCover } from '../lib/notes';
import type { Session } from '../lib/session';
import { openMenu } from './overlay';
import { keepFile, useFile } from './media';

/** Asks for an image and makes it the page's cover. */
export function pickCover(s: Session, id: string) {
  chooseFiles('image', false, ([file]) => {
    const f = file && keepFile(s, file);
    if (f) setCover(s.treeDoc, id, { file: f.id });
  });
}

export function Cover({ s, id }: { s: Session; id: string }) {
  const cover = coverOf(s.treeDoc, id);
  const { url, state } = useFile(s, cover?.file ?? '');
  const [moving, setMoving] = useState<number | null>(null); // the position while repositioning
  const img = useRef<HTMLImageElement>(null);
  if (!cover) return null;
  const y = moving ?? cover.y;
  const drag = (e: PointerEvent) => {
    if (moving === null || !img.current || (e.target as Element).closest('button')) return;
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    const pic = img.current;
    // How much of the image is hidden above and below, as it's drawn to fill the cover's width.
    const frame = pic.getBoundingClientRect();
    const drawn = pic.naturalWidth ? Math.max(frame.height, (frame.width * pic.naturalHeight) / pic.naturalWidth) : frame.height;
    const spare = drawn - frame.height;
    if (spare <= 0) return;
    const y0 = e.clientY;
    const from = moving;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => setMoving(Math.max(0, Math.min(100, from - ((ev.clientY - y0) / spare) * 100)));
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  };
  return (
    <div class={`cover${moving !== null ? ' moving' : ''}`} onPointerDown={drag}>
      {url
        ? <img ref={img} src={url} alt="" draggable={false} style={{ objectPosition: `50% ${y}%` }} />
        : <div class="cover-empty">{state === 'missing' ? 'This cover isn’t available. It may still be uploading from another device.' : s.sync.status === 'offline' ? 'The cover shows once you’re online.' : ''}</div>}
      {moving !== null && <span class="cover-hint">Drag the image up or down</span>}
      <div class="cover-acts">
        {moving === null ? <>
          <button type="button" class="cover-act" aria-haspopup="menu" onClick={(e) => openMenu([
            { label: 'Choose another image', run: () => pickCover(s, id) },
            { label: 'Remove', danger: true, run: () => setCover(s.treeDoc, id, null) },
          ], e.currentTarget)}>Change</button>
          {url && <button type="button" class="cover-act" onClick={() => setMoving(cover.y)}>Reposition</button>}
        </> : <>
          <button type="button" class="cover-act" onClick={() => setMoving(null)}>Cancel</button>
          <button type="button" class="cover-act" onClick={() => { setCover(s.treeDoc, id, { y: moving }); setMoving(null); }}>Done</button>
        </>}
      </div>
    </div>
  );
}
