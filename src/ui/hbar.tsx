// A sideways scrollbar for something wide that may also be tall (a table, a board). Its own scrollbar would be under its
// last row, off the screen in a large database, so that one is hidden and this one, straight after it, sticks to the
// bottom of the window until the end is reached. On a touch screen a finger scrolls it, so there's no bar (styles.css).
import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

export function HBar({ of }: { of: RefObject<HTMLElement | null> }) {
  const bar = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0); // what's scrolled, 0 when it all fits
  const measure = () => { const el = of.current; setWidth(el && el.scrollWidth > el.clientWidth + 1 ? el.scrollWidth : 0); };
  useLayoutEffect(measure); // a column added, hidden or resized
  useEffect(() => {
    const el = of.current;
    if (!el) return;
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    const follow = () => { if (bar.current && Math.abs(bar.current.scrollLeft - el.scrollLeft) > 1) bar.current.scrollLeft = el.scrollLeft; };
    el.addEventListener('scroll', follow, { passive: true });
    return () => { seen.disconnect(); el.removeEventListener('scroll', follow); };
  }, []);
  useLayoutEffect(() => { if (width && bar.current && of.current) bar.current.scrollLeft = of.current.scrollLeft; }, [width]);
  if (!width) return null;
  return (
    <div class="hbar" ref={bar} aria-hidden="true" tabIndex={-1}
      onScroll={(e) => { const el = of.current; const x = e.currentTarget.scrollLeft; if (el && Math.abs(el.scrollLeft - x) > 1) el.scrollLeft = x; }}>
      <div style={{ width: `${width}px` }} />
    </div>
  );
}
