import { describe, expect, it } from 'vitest';
import { duetAfter, duetByMics, firstLineAt, keepDuet, keptDuet } from './duetDefault';

describe('a song with a duet version', () => {
  it('is the duet unless exactly one microphone is on', () => {
    expect([0, 1, 2, 3, 40].map(duetByMics)).toEqual([true, false, true, true, true]);
  });

  it('follows the microphones until the first line', () => {
    expect(duetAfter({ before: 0, mics: 1, duet: true, begun: false })).toBe(false);
    expect(duetAfter({ before: 1, mics: 2, duet: false, begun: false })).toBe(true);
    expect(duetAfter({ before: 2, mics: 1, duet: true, begun: false })).toBe(false);
    expect(duetAfter({ before: 2, mics: 3, duet: true, begun: false })).toBeNull();
  });

  it('stays as it is once somebody sings', () => {
    expect(duetAfter({ before: 1, mics: 2, duet: false, begun: true })).toBeNull();
    expect(duetAfter({ before: 2, mics: 1, duet: true, begun: true })).toBeNull();
    expect(duetAfter({ before: 0, mics: 1, duet: true, begun: true })).toBe(false); // (nobody sang before)
  });

  it('knows when the first line begins', () => {
    const chart = { bpm: 240, gap: 5000, lyricLines: [[{ isBreak: true, start: 0 }, { isBreak: false, start: 8 }], [{ isBreak: false, start: 40 }]] };
    expect(firstLineAt(chart)).toBe(7);
    expect(firstLineAt({ ...chart, lyricLines: [] })).toBe(Infinity);
    expect(firstLineAt(null)).toBe(Infinity);
  });

  it('is as it was after a reload, and anew when the song is picked again', () => {
    const kept = new Map<string, string>();
    const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } };
    expect(keptDuet('a', storage, 1, true)).toBeNull();
    keepDuet({ songId: 'a', on: false, hand: true }, storage, 1);
    expect(keptDuet('a', storage, 2, true)).toEqual({ songId: 'a', on: false, hand: true });
    expect(keptDuet('a', storage, 2, false)).toBeNull(); // (a link)
    expect(keptDuet('a', storage, 1, true)).toBeNull();
    expect(keptDuet('b', storage, 2, true)).toBeNull();
    expect(keptDuet('a', { getItem: () => '{' }, 2, true)).toBeNull();
  });
});
