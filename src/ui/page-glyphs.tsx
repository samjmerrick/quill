// Line icons for page icons, favourites, copies and templates, drawn like icons.tsx (16px grid, the text colour).
import type { JSX } from 'preact';

type P = { size?: number; filled?: boolean };
const S = ({ size = 16, children, fill = 'none' }: { size?: number; children: JSX.Element | JSX.Element[]; fill?: string }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill={fill} stroke="currentColor" stroke-width={1.4} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{children}</svg>
);

export const Star = ({ size, filled }: P) => <S size={size} fill={filled ? 'currentColor' : 'none'}><path d="M8 2.2l1.75 3.6 3.95.55-2.87 2.77.7 3.93L8 11.2l-3.53 1.85.7-3.93L2.3 6.35l3.95-.55z" /></S>;
export const Copy = ({ size }: P) => <S size={size}><rect x="5.5" y="5.5" width="8" height="8" rx="1.3" /><path d="M10.5 3.5v-.3a.7.7 0 0 0-.7-.7H3.2a.7.7 0 0 0-.7.7v6.6a.7.7 0 0 0 .7.7h.3" /></S>;
export const CopyAll = ({ size }: P) => <S size={size}><rect x="5.5" y="5.5" width="8" height="8" rx="1.3" /><path d="M10.5 3.5v-.3a.7.7 0 0 0-.7-.7H3.2a.7.7 0 0 0-.7.7v6.6a.7.7 0 0 0 .7.7h.3M7.8 8.5h3.4M7.8 10.8h3.4" /></S>;
export const Stamp = ({ size }: P) => <S size={size}><rect x="2.5" y="2.5" width="11" height="11" rx="1.5" /><path d="M2.5 6h11M6 6v7.5" /></S>;
export const Inbox = ({ size }: P) => <S size={size}><path d="M2.5 9.5 4 3.5h8l1.5 6v3.2a.8.8 0 0 1-.8.8H3.3a.8.8 0 0 1-.8-.8Z" /><path d="M2.5 9.5h3l.8 1.5h3.4l.8-1.5h3" /></S>;
export const Eye = ({ size }: P) => <S size={size}><path d="M1.8 8S4 3.8 8 3.8 14.2 8 14.2 8 12 12.2 8 12.2 1.8 8 1.8 8Z" /><circle cx="8" cy="8" r="2" /></S>;
export const EyeOff = ({ size }: P) => <S size={size}><path d="M6.3 4A6.6 6.6 0 0 1 8 3.8C12 3.8 14.2 8 14.2 8a10.6 10.6 0 0 1-1.6 2.1M4.2 5.1A10.3 10.3 0 0 0 1.8 8S4 12.2 8 12.2a6.3 6.3 0 0 0 3.1-.8M6.6 6.6a2 2 0 0 0 2.8 2.8M2.5 2.5l11 11" /></S>;
export const Smile = ({ size }: P) => <S size={size}><circle cx="8" cy="8" r="5.5" /><path d="M5.8 9.6a2.8 2.8 0 0 0 4.4 0" /><circle cx="6.1" cy="6.6" r=".4" /><circle cx="9.9" cy="6.6" r=".4" /></S>;
