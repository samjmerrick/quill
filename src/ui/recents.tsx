// Recents: the pages opened last, on any of this person's devices, between the favourites and the tree (lib/recents.ts).
import { useEffect, useState } from 'preact/hooks';
import { title } from '../lib/notes';
import { RECENTS, recents } from '../lib/recents';
import { navigate, notePath } from '../lib/router';
import type { Session } from '../lib/session';
import { useSpaces } from '../lib/spaces';
import { dragProps, noteItems } from './actions';
import { openMenu } from './overlay';
import { SideIcon } from './page-icon';
import { SectionHead, useShut } from './side-section';

/** Not shown while there are none. */
export function Recents({ s, current }: { s: Session; current: string }) {
  const spaces = useSpaces();
  const { sync } = spaces.get('')!; // they're among the private notes, whichever home is shown
  const [shut, toggle] = useShut('Recents');
  const [, redraw] = useState(0);
  useEffect(() => { const stop = sync.onDoc((key) => { if (key === RECENTS) redraw((n) => n + 1); }); return () => { stop(); }; }, [sync]);
  const list = recents(sync.doc(RECENTS), spaces.shown, s.read, current);
  if (!list.length) return null;
  return (
    <div class="favs">
      <SectionHead name="Recents" shut={shut} toggle={toggle} />
      {!shut && (
        <div class="fav-list" role="list" aria-label="Recents">
          {list.map((n) => (
            <div key={n.id} role="listitem" class="side-it note fav" {...dragProps(n.id)}
              onContextMenu={(e) => { e.preventDefault(); openMenu(noteItems(s, n), { x: e.clientX + 220, y: e.clientY }); }}>
              <SideIcon s={s} n={n} />
              <a href={notePath(n.id)} class="fav-link" draggable={false} onClick={(e) => { e.preventDefault(); navigate(notePath(n.id)); }}>
                <span class="ell">{title(n)}</span>
              </a>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
