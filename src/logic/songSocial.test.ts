import { describe, expect, it } from 'vitest';
import { clock, compactNumber, likesAfter, nextVote, resamplePeaks } from './songSocial';

describe('clock', () => {
  it('writes seconds as m:ss', () => {
    expect(clock(0)).toBe('0:00');
    expect(clock(9.4)).toBe('0:09');
    expect(clock(75.4)).toBe('1:15');
    expect(clock(-3)).toBe('0:00');
  });
});

describe('compactNumber', () => {
  it('shortens large counts', () => {
    expect(compactNumber(93, 'en')).toBe('93');
    expect(compactNumber(1234, 'en')).toBe('1.2K');
    expect(compactNumber(2_500_000, 'en')).toBe('2.5M');
  });

  it('falls back to the plain number for a language the browser does not know', () => {
    expect(compactNumber(12, 'not a language')).toBe('12');
  });
});

describe('resamplePeaks', () => {
  it('gives the asked number of bars, each the loudest of its share, against the loudest of all', () => {
    const levels = [...Array(50).fill(10), ...Array(50).fill(40)];
    const peaks = resamplePeaks(levels, 10);
    expect(peaks).toHaveLength(10);
    expect(peaks.slice(0, 5)).toEqual([25, 25, 25, 25, 25]);
    expect(peaks.slice(5)).toEqual([100, 100, 100, 100, 100]);
  });

  it('stretches a short recording over all the bars, and shows silence as a low bar', () => {
    expect(resamplePeaks([0, 50], 4)).toEqual([4, 4, 100, 100]);
  });

  it('nothing metered, no bars', () => {
    expect(resamplePeaks([], 48)).toEqual([]);
  });
});

describe('votes', () => {
  it('a thumb pressed again takes the vote back; the other thumb replaces it', () => {
    expect(nextVote(null, 'up')).toBe('up');
    expect(nextVote('up', 'up')).toBeNull();
    expect(nextVote('up', 'down')).toBe('down');
    expect(nextVote('down', 'down')).toBeNull();
    expect(nextVote('down', 'up')).toBe('up');
  });

  it('only a vote up moves the likes', () => {
    expect(likesAfter(3, null, 'up')).toBe(4);
    expect(likesAfter(4, 'up', null)).toBe(3);
    expect(likesAfter(4, 'up', 'down')).toBe(3);
    expect(likesAfter(3, null, 'down')).toBe(3);
    expect(likesAfter(3, 'down', null)).toBe(3);
    expect(likesAfter(3, 'down', 'up')).toBe(4);
    expect(likesAfter(0, 'up', null)).toBe(0);
  });
});
