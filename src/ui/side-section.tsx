// The headings of the sidebar's sections (Favourites, Recents, Notes). Clicking one closes or opens its section, which is
// remembered on this device.
import { useState } from 'preact/hooks';
import { Chev } from './icons';

const KEY = 'quill.shut';
const load = (): string[] => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };

/** Whether a section is closed, and what closes or opens it. */
export function useShut(name: string): [boolean, () => void] {
  const [shut, setShut] = useState(() => load().includes(name));
  const toggle = () => {
    setShut(!shut);
    try { localStorage.setItem(KEY, JSON.stringify([...load().filter((n) => n !== name), ...(shut ? [] : [name])])); } catch { /* private mode: for this visit only */ }
  };
  return [shut, toggle];
}

export function SectionHead({ name, shut, toggle, over, drop }: { name: string; shut: boolean; toggle: () => void; over?: boolean; drop?: object }) {
  return (
    <button type="button" class={`side-sec${shut ? ' shut' : ''}${over ? ' drop' : ''}`} aria-expanded={!shut} onClick={toggle} {...drop}>
      <span>{name}</span><Chev size={10} />
    </button>
  );
}
