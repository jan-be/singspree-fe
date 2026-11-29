import { describe, it, expect } from 'vitest';
import { dropIndex } from './DragReorder';

/** The list after `from` is taken out and put back at `to`, as the queue and a playlist do it */
const moved = (list: string[], from: number, to: number | null) => {
  if (to === null) return list;
  const next = [...list];
  const [row] = next.splice(from, 1);
  next.splice(to, 0, row);
  return next;
};
const drop = (list: string[], from: number, over: number, after: boolean) => moved(list, from, dropIndex(from, over, after)).join('');

describe('dropIndex', () => {
  it('the first song dragged between the two others lands between them', () => {
    // (let go on the upper half of C, where the line shows above C; it used to end up last)
    expect(drop(['A', 'B', 'C'], 0, 2, false)).toBe('BAC');
    // (or on the lower half of B: the same gap)
    expect(drop(['A', 'B', 'C'], 0, 1, true)).toBe('BAC');
  });

  it('the last song dragged between the two others lands between them', () => {
    expect(drop(['A', 'B', 'C'], 2, 1, false)).toBe('ACB');
    expect(drop(['A', 'B', 'C'], 2, 0, true)).toBe('ACB');
  });

  it('reaches both ends', () => {
    expect(drop(['A', 'B', 'C'], 0, 2, true)).toBe('BCA');
    expect(drop(['A', 'B', 'C'], 2, 0, false)).toBe('CAB');
    expect(drop(['A', 'B', 'C', 'D'], 1, 3, true)).toBe('ACDB');
    expect(drop(['A', 'B', 'C', 'D'], 2, 0, false)).toBe('CABD');
  });

  it('a row lands in every gap of a longer list, from either side', () => {
    const list = ['A', 'B', 'C', 'D', 'E'];
    for (let from = 0; from < list.length; from++) {
      for (let slot = 0; slot <= list.length; slot++) {
        // the gap before row `slot`: reached as that row's upper half, or the lower half of the row above
        const want = [...list.slice(0, slot).filter(x => x !== list[from]), list[from], ...list.slice(slot).filter(x => x !== list[from])].join('');
        if (slot < list.length) expect(drop(list, from, slot, false)).toBe(want);
        if (slot > 0) expect(drop(list, from, slot - 1, true)).toBe(want);
      }
    }
  });

  it('is no move where the row already is: on itself, and on the near half of its neighbours', () => {
    expect(dropIndex(1, 1, false)).toBeNull();
    expect(dropIndex(1, 1, true)).toBeNull();
    expect(dropIndex(1, 0, true)).toBeNull();
    expect(dropIndex(1, 2, false)).toBeNull();
    expect(dropIndex(1, 0, false)).toBe(0);
    expect(dropIndex(1, 2, true)).toBe(2);
  });
});
