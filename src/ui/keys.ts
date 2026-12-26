// Single-letter shortcuts, when not typing (in the editor, a title or a field) and nothing is open over the page.
//   S search · N new note · P new page inside the open note · E edit the open note's text
//   M move the open note into another · T trash · Escape (in the editor) stops editing
import { useEffect } from 'preact/hooks';
import { navigate, type Route } from '../lib/router';
import type { Session } from '../lib/session';
import { moveDialog } from './actions';
import { newNoteHere, newPage } from './page-actions';

/** Letters a whiteboard uses for its tools while it's open. */
const BOARD_KEYS = 'vhsrctpd';

const typing = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

export function useShortcuts(s: Session, route: Route) {
  const open = route.name === 'note' ? route.id : '';
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || typing(e.target)) return;
      if (document.querySelector('.modal-layer, .menu-layer')) return;
      const note = s.read.notes.get(open);
      if (note?.kind === 'whiteboard' && BOARD_KEYS.includes(e.key.toLowerCase())) return; // the board's tools (whiteboard.tsx)
      const run: Record<string, () => void> = {
        s: () => navigate('/search'),
        n: () => newNoteHere(s),
        p: () => { if (note) newPage(s, note.id); },
        e: () => (document.querySelector('.note-pm') as HTMLElement | null)?.focus(),
        m: () => { if (note) moveDialog(s, note); },
        t: () => navigate('/trash'),
      };
      const fn = run[e.key.toLowerCase()];
      if (!fn) return;
      e.preventDefault();
      fn();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [s, open]);
}
