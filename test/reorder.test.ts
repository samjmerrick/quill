import { describe, expect, it } from 'vitest';
import { beforeOf, slotAt } from '../src/ui/reorder';

describe('dragging a column', () => {
  const slots = [{ id: 'a', left: 100, right: 200 }, { id: 'b', left: 200, right: 300 }, { id: 'c', left: 300, right: 400 }];
  it('lands beside the column it’s over, or the nearest one past either end', () => {
    expect(slotAt(slots, 220)).toEqual({ id: 'b', after: false });
    expect(slotAt(slots, 280)).toEqual({ id: 'b', after: true });
    expect(slotAt(slots, 20)).toEqual({ id: 'a', after: false }); // over the Name column
    expect(slotAt(slots, 900)).toEqual({ id: 'c', after: true }); // over the + or past the table
    expect(slotAt([], 10)).toBeNull();
  });
  it('is put before the column dropped on, or the one after it', () => {
    expect(beforeOf(['a', 'b', 'c'], 'b', false)).toBe('b');
    expect(beforeOf(['a', 'b', 'c'], 'b', true)).toBe('c');
    expect(beforeOf(['a', 'b', 'c'], 'c', true)).toBe('');
  });
});
