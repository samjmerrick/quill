// A small history router.
import { useEffect, useState } from 'preact/hooks';

export const currentPath = () => location.pathname;
const subs = new Set<() => void>();
let depth = 0; // pages pushed in this session, so back() never leaves the app

export function navigate(to: string, replace = false) {
  if (to === location.pathname) return;
  if (replace) history.replaceState(null, '', to); else { history.pushState(null, '', to); depth++; }
  subs.forEach((s) => s());
}
addEventListener('popstate', () => { depth = Math.max(0, depth - 1); subs.forEach((s) => s()); });

export function usePath(): string {
  const [path, set] = useState(currentPath());
  useEffect(() => {
    const s = () => set(currentPath());
    subs.add(s);
    return () => void subs.delete(s);
  }, []);
  return path;
}

export function back(fallback = '/') {
  if (depth > 0) history.back(); else navigate(fallback, true);
}

export type Route =
  | { name: 'start' } // no page of its own: the app goes to a note
  | { name: 'note'; id: string }
  | { name: 'search' }
  | { name: 'trash' };

export function parse(path: string): Route {
  const [a, b] = path.split('/').filter(Boolean).map(decodeURIComponent);
  if (a === 'n' && b) return { name: 'note', id: b };
  if (a === 'search') return { name: 'search' };
  if (a === 'trash') return { name: 'trash' };
  return { name: 'start' };
}

/** A note's page. */
export const notePath = (id: string) => `/n/${id}`;
