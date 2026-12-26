// "Linked from N pages" in a page's ⋯ menu: the pages whose text links to it or mentions it, each with the line
// around it, in a dialog. Worked out from the notes on this device (lib/backlinks.ts), so it's there offline and
// follows other devices' typing.
import { around, backlinks, refsOf, type Part } from '../lib/backlinks';
import { friendlyDate } from '../lib/mention';
import { title } from '../lib/notes';
import { navigate, notePath } from '../lib/router';
import type { Session } from '../lib/session';
import { Link as Linked } from './icons';
import { openDialog, type Item } from './overlay';
import { PageIcon } from './page-icon';

function Line({ s, parts }: { s: Session; parts: Part[] }) {
  return (
    <span class="bl-ctx">
      {parts.map((p) => (typeof p === 'string' ? p
        : 'date' in p ? <span class="bl-date">@{friendlyDate(p.date)}</span>
        : <span class="bl-chip"><PageIcon n={s.read.notes.get(p.page)} size={12} />{title(s.read.notes.get(p.page))}</span>))}
    </span>
  );
}

const linking = (s: Session, id: string) => backlinks(s.read, (n) => { const d = s.sync.docs.get(n); return d ? refsOf(d) : []; }, id);
const pages = (n: number) => (n === 1 ? '1 page' : `${n} pages`);

/** The ⋯ menu's "Linked from N pages", when any do. */
export function backlinksItem(s: Session, id: string): Item[] {
  const n = linking(s, id).length;
  return n ? [{ label: `Linked from ${pages(n)}`, icon: <Linked />, run: () => openDialog((close) => <Backlinks s={s} id={id} close={close} />) }] : [];
}

function Backlinks({ s, id, close }: { s: Session; id: string; close: () => void }) {
  const found = linking(s, id);
  return (
    <section class="backlinks" aria-label="Linked from">
      <h2 class="modal-title">Linked from {pages(found.length)}</h2>
      <div class="bl-list">
      {found.map(({ note, lines }) => {
        const shown = lines.map((l) => around(l, id)).filter((l) => l.length).slice(0, 2);
        return (
          <div class="bl-it" key={note.id}>
            <a class="bl-page" href={notePath(note.id)} onClick={(e) => { e.preventDefault(); close(); navigate(notePath(note.id)); }}>
              <PageIcon n={note} /><span class="bl-title">{title(note)}</span>
            </a>
            {shown.map((l) => <Line s={s} parts={l} />)}
          </div>
        );
      })}
      </div>
      {!found.length && <p class="muted">No page links here any more.</p>}
      <div class="modal-foot"><button type="button" class="btn" onClick={close}>Close</button></div>
    </section>
  );
}
