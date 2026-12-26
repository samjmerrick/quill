// An option of a Choice or Multiple choice column, as a chip in its colour (databases.ts OPTION_COLOURS).
import type { Column } from '../lib/databases';

export function OptChip({ col, id }: { col: Column; id: string }) {
  const o = col.options.find((x) => x.id === id);
  if (!o) return null;
  return <span class={`chip opt-${o.colour}`}>{o.name}</span>;
}

/** The chips of a value of a Choice or Multiple choice column. */
export const OptChips = ({ col, v }: { col: Column; v: unknown }) => (
  <>{[v].flat().filter((x): x is string => typeof x === 'string').map((o) => <OptChip key={o} col={col} id={o} />)}</>
);
