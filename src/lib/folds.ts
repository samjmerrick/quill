// What's folded on this device: which toggles are open, which headings are collapsed
// and which rows' pages show their hidden properties. It's a way of looking at a
// note, not part of it, so it never touches the document: it's kept in localStorage and other devices keep their own.
const KEY = 'quill:folds';
const MAX = 2000; // the most recent ones; older ones fall back to their default

let set: string[] | null = null;
const load = (): string[] => {
  if (set) return set;
  try { set = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '[]') as string[]; } catch { set = []; }
  if (!Array.isArray(set)) set = [];
  return set;
};

/** Whether `key` is in the set: a toggle that's open (`t:<id>`) or a heading that's folded (`h:<note>:<heading>`) or a
 *  row's page whose hidden properties are shown (`p:<row>`). */
export const isFolded = (key: string) => load().includes(key);

export function setFolded(key: string, on: boolean) {
  const s = load().filter((k) => k !== key);
  if (on) s.push(key);
  set = s.slice(-MAX);
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(set)); } catch { /* private mode: for this visit only */ }
}

export const toggleKey = (id: string) => `t:${id}`;
export const propsKey = (row: string) => `p:${row}`;
/** A heading is known by its level, text and which of the note's headings with that text it is, so folding needs no
 *  id in the document. Renaming a heading unfolds it. */
export const headingKey = (note: string, level: number, text: string, nth: number) => `h:${note}:${level}:${nth}:${text}`;
