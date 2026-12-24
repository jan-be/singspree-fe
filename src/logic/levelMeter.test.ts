import { describe, expect, it } from 'vitest';
import { faderAt, faderKey, meterFall, meterFill, MUSIC_FULL } from './levelMeter';

describe('a meter', () => {
  it('fills with the level, and never past its end', () => {
    expect(meterFill(0)).toBe(0);
    expect(meterFill(0.0625)).toBeCloseTo(0.5);
    expect(meterFill(0.25)).toBe(1);
    expect(meterFill(3)).toBe(1);
    expect(meterFill(-1)).toBe(0);
    expect(meterFill(0.25, MUSIC_FULL)).toBeLessThan(0.7); // loud music, still in the green
  });
  it('goes up at once and down slowly', () => {
    expect(meterFall(0.2, 0.9, 16)).toBe(0.9);
    expect(meterFall(0.9, 0.2, 100)).toBeCloseTo(0.7);
    expect(meterFall(0.3, 0.2, 100)).toBe(0.2);
  });
});

describe('a fader', () => {
  it('stands where the pointer is, within its track', () => {
    expect(faderAt(100, 100, 300)).toBe(100);
    expect(faderAt(300, 100, 300)).toBe(0);
    expect(faderAt(150, 100, 300)).toBe(75);
    expect(faderAt(-50, 100, 300)).toBe(100);
    expect(faderAt(900, 100, 300)).toBe(0);
    expect(faderAt(5, 0, 0)).toBe(0); // (not laid out)
  });
  it('moves with the keys', () => {
    expect(faderKey('ArrowUp', 50)).toBe(55);
    expect(faderKey('ArrowDown', 3)).toBe(0);
    expect(faderKey('PageUp', 95)).toBe(100);
    expect(faderKey('Home', 40)).toBe(0);
    expect(faderKey('End', 40)).toBe(100);
    expect(faderKey('a', 40)).toBeNull();
  });
});
