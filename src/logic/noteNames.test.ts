import { describe, expect, it } from 'vitest';
import type { LyricNote } from './LyricsParser';
import { placeNames, toneName } from './noteNames';

const note = (start: number, length: number, tone: number, more: Partial<LyricNote> = {}) =>
  ({ isBreak: false, start, length, tone, syllable: 'la', isSpecial: false, ...more }) as LyricNote;

describe('toneName', () => {
  it('counts from C4 in the octave that is sung', () => {
    expect(toneName(0, { octaves: 0, songKey: 0, lang: 'en' })).toBe('C4');
    expect(toneName(9, { octaves: -1, songKey: 0, lang: 'en' })).toBe('A3');
    expect(toneName(-1, { octaves: 1, songKey: 0, lang: 'en' })).toBe('B4');
  });
  it('names no octave where it is not known', () => {
    expect(toneName(1, { songKey: 0, lang: 'en' })).toBe('C#');
    expect(toneName(-70, { songKey: 0, lang: 'en' })).toBe('D'); // (octave -2: its minus goes too)
  });
  it('follows the song into another key', () => {
    expect(toneName(11, { octaves: 0, songKey: 1, lang: 'en' })).toBe('C5');
    expect(toneName(0, { octaves: 0, songKey: -2, lang: 'en' })).toBe('A#3');
  });
  it('writes B as H where that is its name', () => {
    expect(toneName(-1, { octaves: 0, songKey: 0, lang: 'de' })).toBe('H3');
    expect(toneName(-1, { songKey: 0, lang: 'pl' })).toBe('H');
  });
});

describe('placeNames', () => {
  const naming = { octaves: 0, songKey: 0, lang: 'en' };
  const room = { widthOf: (name: string) => name.length * 7, pxPerTick: 10, pxPerTone: 8, height: 12 };

  it('names every note there is room for', () => {
    expect(placeNames([note(0, 4, 0), note(4, 4, 0), note(8, 4, 2)], naming, room)).toEqual(['C4', 'C4', 'D4']);
  });
  it('leaves out a name that would run into the one before', () => {
    // 1 tick = 10 px a note, a name 14 px wide: every other one
    expect(placeNames([0, 1, 2, 3].map(i => note(i, 1, 0)), naming, room)).toEqual(['C4', '', 'C4', '']);
  });
  it('keeps both where they stand at different heights', () => {
    expect(placeNames([note(0, 1, 0), note(1, 1, 2)], naming, room)).toEqual(['C4', 'D4']);
    expect(placeNames([note(0, 1, 0), note(1, 1, 1)], naming, room)).toEqual(['C4', '']);
  });
  it('gives rap and freestyle none', () => {
    expect(placeNames([note(0, 4, 0, { isRap: true }), note(4, 4, 0, { isFreestyle: true }), note(8, 4, 0)], naming, room)).toEqual(['', '', 'C4']);
  });
});
