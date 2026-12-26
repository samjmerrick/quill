// Line icons on a 16px grid.
import type { JSX } from 'preact';

type P = { size?: number };
const S = (p: { size?: number; children: JSX.Element | JSX.Element[]; vb?: string; sw?: number }) => (
  <svg width={p.size ?? 16} height={p.size ?? 16} viewBox={p.vb ?? '0 0 16 16'} fill="none" stroke="currentColor"
    stroke-width={p.sw ?? 1.4} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{p.children}</svg>
);

export const Search = ({ size }: P) => <S size={size} sw={1.5}><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" /></S>;
export const Plus = ({ size }: P) => <S size={size} sw={1.6}><path d="M8 3v10M3 8h10" /></S>;
export const Menu = ({ size }: P) => <S size={size} sw={1.6}><path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" /></S>;
export const Dots = ({ size }: P) => <svg width={size ?? 16} height={size ?? 16} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.2" /><circle cx="8" cy="8" r="1.2" /><circle cx="12.5" cy="8" r="1.2" /></svg>;
export const Link = ({ size }: P) => <S size={size} sw={1.5}><path d="M7 9a3 3 0 0 0 4.2 0l2-2A3 3 0 0 0 9 2.8l-.8.8M9 7a3 3 0 0 0-4.2 0l-2 2A3 3 0 0 0 7 13.2l.8-.8" /></S>;
export const Chev = ({ size = 12 }: P) => <S size={size} sw={1.6}><path d="M6 4l4 4-4 4" /></S>;
export const Back = ({ size = 20 }: P) => <S size={size} sw={1.6}><path d="M10 3L5 8l5 5" /></S>;
export const Close = ({ size }: P) => <S size={size} sw={1.6}><path d="M4 4l8 8M12 4l-8 8" /></S>;
export const Trash = ({ size }: P) => <S size={size}><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" /></S>;
export const Out = ({ size }: P) => <S size={size}><path d="M9.5 3H13v10H9.5M6.5 5L3.5 8l3 3M3.5 8H10" /></S>;
export const Lock = ({ size }: P) => <S size={size}><rect x="3.5" y="7" width="9" height="6.5" rx="1.2" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></S>;
export const Person = ({ size }: P) => <S size={size}><circle cx="8" cy="5.5" r="2.6" /><path d="M3 13.5a5 5 0 0 1 10 0" /></S>;
export const Gear = ({ size }: P) => <S size={size}><circle cx="8" cy="8" r="2" /><path d="M8 2v2M8 12v2M2 8h2M12 8h2M3.8 3.8l1.4 1.4M10.8 10.8l1.4 1.4M12.2 3.8l-1.4 1.4M5.2 10.8l-1.4 1.4" /></S>;
export const People = ({ size }: P) => <S size={size}><circle cx="6" cy="5.5" r="2.3" /><path d="M2 13a4 4 0 0 1 8 0M10.6 3.5a2.2 2.2 0 0 1 0 4.1M11.8 9.4A4 4 0 0 1 14 13" /></S>;
export const Edit = ({ size }: P) => <S size={size} sw={1.5}><path d="M10.5 2.5l3 3L6 13H3v-3z" /></S>;
export const Move = ({ size }: P) => <S size={size}><path d="M2 4.5V12a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V6.5a1 1 0 0 0-1-1H8L6.5 3.5H3a1 1 0 0 0-1 1z" /><path d="M6.5 9.3h4M9 7.5l1.7 1.8L9 11" /></S>;
export const Page = ({ size }: P) => <S size={size}><path d="M4 2h5.5L12.5 5v8.5a.5.5 0 0 1-.5.5H4a.5.5 0 0 1-.5-.5v-11A.5.5 0 0 1 4 2z" /><path d="M9.5 2v3h3M5.8 8h4.4M5.8 10.5h4.4" /></S>;
export const Table = ({ size }: P) => <S size={size}><rect x="2.5" y="3" width="11" height="10" rx="1" /><path d="M2.5 6.5h11M2.5 9.8h11M6.3 6.5V13" /></S>;
export const Aa = ({ size }: P) => <S size={size}><path d="M2 12L5 4l3 8M3 9.5h4M9.5 12V8.2a1.7 1.7 0 0 1 3.2-.5M9.5 10.6a1.6 1.6 0 1 0 3.2.2V8.4" /></S>;
export const Lines = ({ size }: P) => <S size={size}><path d="M2.5 4h11M2.5 8h11M2.5 12h6.5" /></S>;
export const Hash = ({ size }: P) => <S size={size}><path d="M6 2.5L5 13.5M11 2.5L10 13.5M3 6h10.5M2.5 10h10.5" /></S>;
export const Calendar = ({ size }: P) => <S size={size}><rect x="2.5" y="3.5" width="11" height="10" rx="1.5" /><path d="M2.5 7h11M5.5 2v3M10.5 2v3" /></S>;
export const Choice = ({ size }: P) => <S size={size}><circle cx="8" cy="8" r="5.5" /><path d="M5.8 7l2.2 2.4L10.2 7" /></S>;
export const Tags = ({ size }: P) => <S size={size}><path d="M5.5 4h8M5.5 8h8M5.5 12h8" /><circle cx="2.8" cy="4" r=".6" /><circle cx="2.8" cy="8" r=".6" /><circle cx="2.8" cy="12" r=".6" /></S>;
export const CheckBox = ({ size }: P) => <S size={size}><rect x="2.5" y="2.5" width="11" height="11" rx="2" /><path d="M5.5 8.2l1.9 1.9 3.2-3.8" /></S>;
export const Turn = ({ size }: P) => <S size={size}><path d="M3 5.5h10l-2.5-2.5M13 10.5H3l2.5 2.5" /></S>;
export const External = ({ size }: P) => <S size={size}><path d="M5.5 10.5L12.5 3.5M7 3.5h5.5V9" /></S>;
export const Mail = ({ size }: P) => <S size={size}><rect x="2.5" y="3.5" width="11" height="9" rx="1.5" /><path d="M3 4.5l5 4 5-4" /></S>;
export const Phone = ({ size }: P) => <S size={size}><path d="M5.2 2.5H3.4a.9.9 0 0 0-.9 1 10 10 0 0 0 10 10 .9.9 0 0 0 1-.9v-1.8l-2.6-1-1.3 1.3a7 7 0 0 1-3.6-3.6l1.3-1.3z" /></S>;
export const Clock = ({ size }: P) => <S size={size}><circle cx="8" cy="8" r="5.5" /><path d="M8 5v3.2l2 1.3" /></S>;
export const Relation = ({ size }: P) => <S size={size}><path d="M2.5 8h9M9 5l3 3-3 3" /><path d="M2.5 5v6" /></S>;
export const Sigma = ({ size }: P) => <S size={size}><path d="M12 3.5H4l4.2 4.5L4 12.5h8" /></S>;
export const Fx = ({ size }: P) => <S size={size}><path d="M9.5 3a2 2 0 0 0-2.3 1.6L5.6 13a2 2 0 0 1-2.3 1.6M4 7.5h5M9.5 8.5l4 4M13.5 8.5l-4 4" /></S>;
export const Caret = ({ size = 12 }: P) => <S size={size} sw={1.6}><path d="M4 6l4 4 4-4" /></S>;
export const Filter = ({ size }: P) => <S size={size}><path d="M2.5 3.5h11L9.5 8.5V13l-3-1.5V8.5z" /></S>;
export const Sort = ({ size }: P) => <S size={size}><path d="M5 13V3M2.5 5.5L5 3l2.5 2.5M11 3v10M8.5 10.5L11 13l2.5-2.5" /></S>;
export const Group = ({ size }: P) => <S size={size}><rect x="2.5" y="2.5" width="11" height="3.5" rx="1" /><rect x="2.5" y="10" width="11" height="3.5" rx="1" /></S>;
export const Whiteboard = ({ size }: P) => <S size={size}><rect x="2" y="3" width="12" height="9" rx="1.2" /><path d="M5 9.5c1.2-2.6 2.4-2.6 3 0s1.8 2.6 3-1M6 12l-1 2M10 12l1 2" /></S>;
export const Board = ({ size }: P) => <S size={size}><rect x="2.5" y="2.5" width="3.2" height="11" rx=".8" /><rect x="6.4" y="2.5" width="3.2" height="7" rx=".8" /><rect x="10.3" y="2.5" width="3.2" height="9" rx=".8" /></S>;
export const Gallery = ({ size }: P) => <S size={size}><rect x="2.5" y="2.5" width="4.8" height="4.8" rx="1" /><rect x="8.7" y="2.5" width="4.8" height="4.8" rx="1" /><rect x="2.5" y="8.7" width="4.8" height="4.8" rx="1" /><rect x="8.7" y="8.7" width="4.8" height="4.8" rx="1" /></S>;
export const List = ({ size }: P) => <S size={size}><rect x="2.5" y="3.5" width="2" height="2" rx=".5" /><rect x="2.5" y="7" width="2" height="2" rx=".5" /><rect x="2.5" y="10.5" width="2" height="2" rx=".5" /><path d="M7 4.5h6.5M7 8h6.5M7 11.5h6.5" /></S>;
export const Download = ({ size }: P) => <S size={size}><path d="M8 2.5v7.5M5 7l3 3 3-3M3 12.5h10" /></S>;
export const Copy = ({ size }: P) => <S size={size}><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" /><path d="M10.5 3.5v-.5A1.5 1.5 0 0 0 9 1.5H4A1.5 1.5 0 0 0 2.5 3v5A1.5 1.5 0 0 0 4 9.5h.5" /></S>;
/** Six dots, to drag a block by. */
export const Grip = ({ size = 14 }: P) => <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">{[5.5, 10.5].flatMap((x) => [3.5, 8, 12.5].map((y) => <circle cx={x} cy={y} r="1.3" />))}</svg>;
export const Wide = ({ size }: P) => <S size={size}><path d="M2.5 8h11M5 5.5L2.5 8 5 10.5M11 5.5l2.5 2.5-2.5 2.5" /></S>;
export const Restore = ({ size }: P) => <S size={size} sw={1.5}><path d="M3 8a5 5 0 1 0 1.5-3.6M3 2.5v2.5h2.5" /></S>;
export const Cloud = ({ size }: P) => <S size={size}><path d="M4.5 12.5h7a3 3 0 0 0 .4-6 4 4 0 0 0-7.7 1A2.5 2.5 0 0 0 4.5 12.5z" /></S>;
export const CloudOff = ({ size }: P) => <S size={size}><path d="M4.5 12.5h7a3 3 0 0 0 .4-6 4 4 0 0 0-7.7 1A2.5 2.5 0 0 0 4.5 12.5zM2 2l12 12" /></S>;

/** Quill's mark: an ink nib, drawn in the text colour. */
export const Logo = ({ size = 20 }: P) => (
  <svg class="logo" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
    <path d="M32 9C41 18 45.5 28 45.5 36.5L37 50L32 57L27 50L18.5 36.5C18.5 28 23 18 32 9Z" fill="currentColor" />
    <path d="M32 31.5V57" stroke="var(--side, var(--bg))" stroke-width="2.6" />
    <circle cx="32" cy="30.5" r="3.4" fill="var(--side, var(--bg))" />
  </svg>
);
export const Clip = ({ size }: P) => <S size={size}><path d="M13 7.5l-5 5a3.2 3.2 0 0 1-4.5-4.5l5.5-5.5a2.1 2.1 0 0 1 3 3L6.6 10.9a1 1 0 0 1-1.5-1.5L10 4.5" /></S>;
export const Picture = ({ size }: P) => <S size={size}><rect x="2" y="3" width="12" height="10" rx="1.5" /><circle cx="5.8" cy="6.5" r="1.2" /><path d="M2.5 12l3.8-3.8 2.7 2.7 1.8-1.8 2.7 2.7" /></S>;
