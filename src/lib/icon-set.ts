// Quill's own set of page icons: line drawings on a 24×24 grid, drawn in one of the option colours (databases.ts
// OPTION_COLOURS). Bundled, like the emoji, so the app makes no outside requests. A page's icon from this set is kept
// as `<name>:<colour>` (page-keys.ts ICON_SET).
import { OPTION_COLOURS, type OptionColour } from './databases';

export interface SetIcon { name: string; words: string; d: string }

export const ICON_SET: SetIcon[] = [
  { name: 'page', words: 'page document file', d: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6' },
  { name: 'book', words: 'book read library', d: 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3' },
  { name: 'notebook', words: 'notebook journal diary', d: 'M7 3h11v18H7zM4 7h3M4 12h3M4 17h3M11 8h4' },
  { name: 'pencil', words: 'pencil write edit draft', d: 'M15.5 4.5l4 4L9 19H5v-4zM13 7l4 4' },
  { name: 'check', words: 'check done task todo', d: 'M4 4h16v16H4zM8 12.5l3 3 5-6' },
  { name: 'list', words: 'list items bullets', d: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01' },
  { name: 'calendar', words: 'calendar date schedule', d: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5' },
  { name: 'clock', words: 'clock time hour', d: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 7v5l3 2' },
  { name: 'flag', words: 'flag goal milestone', d: 'M5 21V4h11l-2 4 2 4H5' },
  { name: 'target', words: 'target aim focus', d: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 7.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9zM12 11.5a.5.5 0 1 0 0 1a.5.5 0 1 0 0-1z' },
  { name: 'star', words: 'star favourite important', d: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z' },
  { name: 'heart', words: 'heart love health', d: 'M12 20s-7.5-4.6-7.5-10.3A4.2 4.2 0 0 1 12 7.2a4.2 4.2 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z' },
  { name: 'bolt', words: 'bolt lightning energy quick', d: 'M13 3L5 13.5h6L10 21l8-10.5h-6z' },
  { name: 'bulb', words: 'bulb idea light', d: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z' },
  { name: 'home', words: 'home house', d: 'M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-6h4v6' },
  { name: 'briefcase', words: 'briefcase work job office', d: 'M3 7h18v13H3zM9 7V4h6v3M3 12h18' },
  { name: 'folder', words: 'folder files project', d: 'M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v11H3z' },
  { name: 'archive', words: 'archive box storage', d: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4' },
  { name: 'inbox', words: 'inbox tray', d: 'M3 13l2.5-8h13l2.5 8v7H3zM3 13h5l1.5 2.5h5L16 13h5' },
  { name: 'mail', words: 'mail email letter', d: 'M3 5h18v14H3zM3 6l9 7 9-7' },
  { name: 'chat', words: 'chat message talk', d: 'M4 5h16v11H9l-5 4z' },
  { name: 'people', words: 'people team family group', d: 'M9 11a3.5 3.5 0 1 0 0-7a3.5 3.5 0 1 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14a6.5 6.5 0 0 1 3.5 6' },
  { name: 'person', words: 'person user me profile', d: 'M12 11a4 4 0 1 0 0-8a4 4 0 1 0 0 8zM4.5 21a7.5 7.5 0 0 1 15 0' },
  { name: 'pin', words: 'pin place location map', d: 'M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11zM12 7.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z' },
  { name: 'globe', words: 'globe world travel web', d: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18' },
  { name: 'plane', words: 'plane travel flight trip', d: 'M10.5 13.5L3 11l1.5-1.5 7.5 1L16.5 6a2 2 0 0 1 3 3L15 13.5l1 7.5-1.5 1.5-2.5-7.5L9 18v3l-1.5 1-1-4-4-1 1-1.5h3z' },
  { name: 'car', words: 'car drive transport', d: 'M4 16v-4l2-5h12l2 5v4zM4 16v3h3v-3M17 16v3h3v-3M4 12h16M7.5 14h.01M16.5 14h.01' },
  { name: 'cart', words: 'cart shopping buy', d: 'M3 4h2.5l2.2 11h10.6L20.5 7H6.5M9 20a1 1 0 1 0 0-2a1 1 0 1 0 0 2zM17 20a1 1 0 1 0 0-2a1 1 0 1 0 0 2z' },
  { name: 'money', words: 'money finance budget cash', d: 'M3 6h18v12H3zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6zM6 9v.01M18 15v.01' },
  { name: 'chart', words: 'chart graph stats growth', d: 'M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6' },
  { name: 'code', words: 'code programming dev', d: 'M8.5 7L3.5 12l5 5M15.5 7l5 5-5 5M13.5 5l-3 14' },
  { name: 'terminal', words: 'terminal command shell', d: 'M3 5h18v14H3zM7 10l3 2.5L7 15M12 15h5' },
  { name: 'gear', words: 'gear settings cog', d: 'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6zM12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1' },
  { name: 'tool', words: 'tool wrench fix repair', d: 'M14.5 6.5a4 4 0 0 1 5-5l-2.5 2.5.5 2 2 .5 2.5-2.5a4 4 0 0 1-5 5L8 18a2.1 2.1 0 0 1-3-3z' },
  { name: 'leaf', words: 'leaf plant garden nature', d: 'M5 19C5 10 11 4.5 20 4.5 19 13.5 14 19 5 19zM5 19l8-8' },
  { name: 'tree', words: 'tree forest nature', d: 'M12 21v-5M12 3l5 6h-2.5l3.5 5H6l3.5-5H7z' },
  { name: 'sun', words: 'sun summer weather day', d: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8' },
  { name: 'moon', words: 'moon night sleep', d: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z' },
  { name: 'cloud', words: 'cloud weather sky', d: 'M7 18.5a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18 9a4.8 4.8 0 0 1-.5 9.5z' },
  { name: 'cup', words: 'cup coffee tea drink', d: 'M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 11h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3M12 3v3' },
  { name: 'food', words: 'food recipe cooking meal', d: 'M7 3v8M4.5 3v5a2.5 2.5 0 0 0 5 0V3M7 11v10M17 21V3c-2.5 1.5-3.5 4-3.5 8h3.5' },
  { name: 'music', words: 'music song audio', d: 'M9 18V5l11-2v13M6.5 15.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5zM17.5 13.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z' },
  { name: 'camera', words: 'camera photo picture', d: 'M3 8h4l2-3h6l2 3h4v12H3zM12 9.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z' },
  { name: 'film', words: 'film movie video watch', d: 'M4 4h16v16H4zM8 4v16M16 4v16M4 8h4M4 12h4M4 16h4M16 8h4M16 12h4M16 16h4' },
  { name: 'game', words: 'game play controller fun', d: 'M7 8h10a4 4 0 0 1 4 4v1.5a3 3 0 0 1-5.4 1.8L14.5 14h-5l-1.1 1.3A3 3 0 0 1 3 13.5V12a4 4 0 0 1 4-4zM7.5 10.5v3M6 12h3M15.5 11h.01M17.5 13h.01' },
  { name: 'gift', words: 'gift present birthday', d: 'M3 8h18v4H3zM5 12v9h14v-9M12 8v13M12 8C10 4 6.5 4.5 7.5 8M12 8c2-4 5.5-3.5 4.5 0' },
  { name: 'trophy', words: 'trophy win award prize', d: 'M8 4h8v6a4 4 0 0 1-8 0zM8 6H4.5a3 3 0 0 0 3.6 4M16 6h3.5a3 3 0 0 1-3.6 4M12 14v4M8 21h8M9.5 18h5' },
  { name: 'school', words: 'school learn study education', d: 'M2.5 9L12 4.5 21.5 9 12 13.5zM6 11v5c3.5 2.5 8.5 2.5 12 0v-5M21.5 9v5' },
  { name: 'health', words: 'health medical cross doctor', d: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6z' },
  { name: 'dumbbell', words: 'fitness gym exercise workout', d: 'M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11' },
  { name: 'paw', words: 'pet dog cat animal', d: 'M12 13c-3 0-5.5 3-5.5 5.2 0 1.6 1.5 2.3 3 1.8 1.6-.5 3.4-.5 5 0 1.5.5 3-.2 3-1.8C17.5 16 15 13 12 13zM6.5 8.5a1.8 2.2 0 1 0 0 4.4a1.8 2.2 0 1 0 0-4.4zM17.5 8.5a1.8 2.2 0 1 0 0 4.4a1.8 2.2 0 1 0 0-4.4zM10 3.5a1.8 2.2 0 1 0 0 4.4a1.8 2.2 0 1 0 0-4.4zM14 3.5a1.8 2.2 0 1 0 0 4.4a1.8 2.2 0 1 0 0-4.4z' },
  { name: 'key', words: 'key password secret lock', d: 'M8 11a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9zM11.2 12.3L20 3.5M16.5 7l2.5 2.5M14.5 9l2 2' },
  { name: 'lock', words: 'lock private secure', d: 'M5 11h14v10H5zM8 11V7.5a4 4 0 0 1 8 0V11M12 15v2' },
  { name: 'link', words: 'link url web chain', d: 'M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1' },
  { name: 'bookmark', words: 'bookmark save later', d: 'M6 3h12v18l-6-4.5L6 21z' },
  { name: 'tag', words: 'tag label', d: 'M3 12V3h9l9 9-9 9zM7.5 7.5h.01' },
  { name: 'compass', words: 'compass explore direction', d: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM15.5 8.5l-2 5-5 2 2-5z' },
  { name: 'rocket', words: 'rocket launch start', d: 'M12 15l-3-3c1.5-4.5 5-8.5 11-9-.5 6-4.5 9.5-9 11zM9 12H5l2.5-3.5H12M12 15v4l3.5-2.5V12M6.5 16.5C5 17 4 19 4 20c1 0 3-1 3.5-2.5' },
];

const byName = new Map(ICON_SET.map((i) => [i.name, i]));

/** An icon from the set, with its colour, from how it's kept. */
export function readSetIcon(v: string): { icon: SetIcon; colour: OptionColour } | null {
  const [name, colour] = v.split(':');
  const icon = byName.get(name);
  if (!icon) return null;
  return { icon, colour: (OPTION_COLOURS as readonly string[]).includes(colour) ? (colour as OptionColour) : 'grey' };
}

/** Icons whose name or words start with each word typed. */
export function findSetIcons(q: string): SetIcon[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return ICON_SET.filter((i) => words.every((w) => i.words.split(' ').some((x) => x.startsWith(w))));
}
