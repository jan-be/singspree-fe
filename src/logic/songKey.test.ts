import { describe, it, expect } from 'vitest';
import { clampKey, readKey, keyLabel, keyRatio, toChartKey, heardKey, KEY_MIN, KEY_MAX } from './songKey';

describe('clampKey', () => {
  it('keeps the slider on whole semitones and in its range', () => {
    expect(clampKey(2)).toBe(2);
    expect(clampKey(-3)).toBe(-3);
    expect(clampKey(1.6)).toBe(2);
    expect(clampKey(40)).toBe(KEY_MAX);
    expect(clampKey(-40)).toBe(KEY_MIN);
  });

  it('takes anything that is no number as the recording\'s own key', () => {
    for (const x of [NaN, Infinity, '2', null, undefined, {}]) expect(clampKey(x)).toBe(0);
    expect(Object.is(clampKey(-0.2), 0)).toBe(true);
  });
});

describe('readKey', () => {
  it('reads a host page\'s key, and anything else as the recording\'s own', () => {
    expect(readKey(-3)).toBe(-3);
    expect(readKey(9)).toBe(9); // (wider than this page's slider: still followed)
    for (const x of [undefined, null, '2', 1.5, 13, -40, NaN]) expect(readKey(x)).toBe(0);
    expect(Object.is(readKey(-0), 0)).toBe(true);
  });
});

describe('keyLabel', () => {
  it('reads as on a karaoke machine', () => {
    expect(keyLabel(0)).toBe('0');
    expect(keyLabel(2)).toBe('+2');
    expect(keyLabel(-3)).toBe('−3');
  });
});

describe('toChartKey', () => {
  it('takes a pitch sung along to a moved song back to the chart\'s', () => {
    // a song played two semitones up: its A4 comes out as B4, and so does the singer's
    expect(toChartKey(440 * keyRatio(2), 2)).toBeCloseTo(440, 9);
    expect(toChartKey(440 * keyRatio(-5), -5)).toBeCloseTo(440, 9);
    expect(toChartKey(220, 12)).toBeCloseTo(110, 9);
  });

  it('leaves the pitch alone in the recording\'s key, and no pitch as none', () => {
    expect(toChartKey(441.3, 0)).toBe(441.3);
    expect(toChartKey(0, 3)).toBe(0);
    expect(toChartKey(-1, 3)).toBe(-1);
    expect(toChartKey(NaN, 3)).toBeNaN();
  });
});

describe('heardKey', () => {
  it('in the room: the key the host\'s speakers play', () => {
    expect(heardKey({ partyKey: 3, ownSound: false, ownKey: 0 })).toBe(3);
  });

  it('a device with its own sound on hears that: moved stems, or the recording as it is', () => {
    expect(heardKey({ partyKey: 3, ownSound: true, ownKey: 3 })).toBe(3);
    expect(heardKey({ partyKey: 3, ownSound: true, ownKey: 0 })).toBe(0);
  });
});
