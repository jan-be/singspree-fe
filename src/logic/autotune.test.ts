import { describe, expect, test } from 'vitest';
import { createPeriodTracker, createTuner, MAX_PULL, pickTarget, tuneNotes, tuneNotesOf } from './autotune';
import type { TuneNote } from './autotune';
import type { LyricLine } from './LyricsParser';

const RATE = 48_000;
/** A voice-like tone: eight harmonics, `hz` at each moment */
const voice = (seconds: number, hz: (t: number) => number) => {
  const x = new Float32Array(Math.round(seconds * RATE));
  let phase = 0;
  for (let i = 0; i < x.length; i++) {
    phase += 2 * Math.PI * hz(i / RATE) / RATE;
    for (let h = 1; h <= 8; h++) x[i] += 0.1 * Math.sin(h * phase) / h;
  }
  return x;
};
/** Through the tuner as the browser hands it over, 128 samples at a time */
const tuned = (x: Float32Array, semitones: (midi: number) => number | null, glide?: number) => {
  const tuner = createTuner(RATE, { glide }), out = new Float32Array(x.length), delays: number[] = [];
  for (let i = 0; i + 128 <= x.length; i += 128) {
    tuner.process(x.subarray(i, i + 128), out.subarray(i, i + 128), semitones);
    delays.push(tuner.delay * 1000);
  }
  return { out, delays };
};
/** The pitch of the second half of a sound, Hz */
const pitchOf = (x: Float32Array) => {
  const tracker = createPeriodTracker(RATE), found: number[] = [];
  for (let i = 0; i + 128 <= x.length; i += 128) if (tracker.push(x.subarray(i, i + 128)) && i > x.length / 2) found.push(tracker.period);
  found.sort((a, b) => a - b);
  return RATE / found[found.length >> 1];
};
const midi = (hz: number) => 69 + 12 * Math.log2(hz / 440);
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);

describe('createPeriodTracker', () => {
  test('finds a voice\'s pitch from low to high within 3 cents', () => {
    for (const hz of [82, 110, 196.5, 330, 523, 880]) expect(Math.abs(cents(pitchOf(voice(0.5, () => hz)), hz)), `${hz} Hz`).toBeLessThan(3);
  });
  test('hears no pitch in silence or in a hiss', () => {
    const tracker = createPeriodTracker(RATE);
    let seed = 1;
    const hiss = Float32Array.from({ length: RATE / 2 }, () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 0.2 - 0.1; });
    for (const x of [new Float32Array(RATE / 2), hiss]) for (let i = 0; i + 128 <= x.length; i += 128) { tracker.push(x.subarray(i, i + 128)); expect(tracker.period).toBe(0); }
  });
});

describe('createTuner', () => {
  test('brings a voice up or down to the note, by up to two and a half semitones', () => {
    for (const [hz, to] of [[210, 220], [232, 220], [118, 130.8], [500, 440], [700, 740]]) {
      const { out } = tuned(voice(1, () => hz), m => midi(to) - m);
      expect(Math.abs(cents(pitchOf(out), to)), `${hz} → ${to}`).toBeLessThan(5);
    }
  });
  test('holds the voice back by about one of its periods at most', () => {
    for (const [hz, to] of [[105, 110], [116, 110], [420, 440], [460, 440]]) {
      const { delays } = tuned(voice(1, () => hz), m => midi(to) - m);
      expect(Math.max(...delays), `${hz} → ${to}`).toBeLessThan(1000 / hz * 1.1 + 1);
    }
  });
  test('jumps without clicks: no step in the wave larger than the voice\'s own', () => {
    const x = voice(1, () => 205), { out } = tuned(x, m => midi(220) - m);
    const step = (y: Float32Array) => { let top = 0; for (let i = RATE / 10; i < y.length - 128; i++) top = Math.max(top, Math.abs(y[i] - y[i - 1])); return top; };
    expect(step(out)).toBeLessThan(step(x) * 1.15);
  });
  test('left alone, the voice goes through as it is, a sixth of a millisecond later', () => {
    const x = voice(0.3, () => 220), { out } = tuned(x, () => null);
    for (let i = 1000; i < x.length - 128; i++) expect(Math.abs(out[i] - x[i - 8])).toBeLessThan(1e-6);
  });
  test('vibrato stays, mostly', () => {
    const wobble = (t: number) => 215 * 2 ** (0.5 * Math.sin(2 * Math.PI * 5.5 * t) / 12);
    const spread = (x: Float32Array) => {
      const tracker = createPeriodTracker(RATE), found: number[] = [];
      for (let i = 0; i + 128 <= x.length; i += 128) if (tracker.push(x.subarray(i, i + 128)) && i > x.length / 2) found.push(midi(RATE / tracker.period));
      return Math.max(...found) - Math.min(...found);
    };
    const x = voice(1.5, wobble);
    expect(spread(tuned(x, m => midi(220) - m).out) / spread(x)).toBeGreaterThan(0.7);
    expect(spread(tuned(x, m => midi(220) - m, 0.003).out) / spread(x)).toBeLessThan(0.45); // (a hard autotune irons it out)
  });
});

describe('pickTarget', () => {
  const notes: TuneNote[] = [{ start: 1, end: 2, midi: 60 }, { start: 2, end: 3, midi: 64 }, { start: 5, end: 6, midi: null }, { start: 8, end: 9, midi: 60 }];
  const move = (t: number, m: number) => pickTarget(notes, t, m).move;
  test('to the chart\'s note, in the octave the voice is in', () => {
    expect(move(1.5, 59.2)).toBeCloseTo(0.8);
    expect(move(1.5, 48.6)).toBeCloseTo(-0.6);
    expect(move(1.5, 73)).toBeCloseTo(-1);
  });
  test('around a change of note, to the one the voice is on', () => {
    expect(move(2.1, 60.3)).toBeCloseTo(-0.3); // still on the last one
    expect(move(1.9, 63.8)).toBeCloseTo(0.2);  // already on the next
  });
  test('a voice further off than a slip (a harmony) goes to the nearest semitone', () => {
    expect(move(1.5, 60 + MAX_PULL + 0.6)).toBeCloseTo(-0.1);
  });
  test('left alone in rap, in the pauses, before and after the song', () => {
    for (const t of [0, 4, 5.5, 7, 20]) expect(move(t, 61.3), `${t} s`).toBeNull();
    expect(pickTarget([], 1, 60).move).toBeNull();
  });
  test('a note held on past its end is still that note', () => { expect(move(3.4, 63.5)).toBeCloseTo(0.5); });
  test('goes on from its last place, also after the song went back', () => {
    const { index } = pickTarget(notes, 8.5, 60);
    expect(pickTarget(notes, 1.5, 59.5, index).move).toBeCloseTo(0.5);
    expect(pickTarget(notes, 8.5, 59.5, 0).move).toBeCloseTo(0.5);
  });
});

describe('tuneNotes', () => {
  const line = [
    { isBreak: true, start: 0, length: 0, tone: 0, syllable: '', isSpecial: false },
    { isBreak: false, start: 0, length: 4, tone: 9, syllable: 'la', isSpecial: false, isRap: false, isFreestyle: false },
    { isBreak: false, start: 6, length: 2, tone: 0, syllable: 'yo', isSpecial: false, isRap: true, isFreestyle: false },
  ] as LyricLine;
  test('a part in seconds of the song; rap has no pitch to hold', () => {
    expect(tuneNotes({ lyricLines: [line], bpm: 240, gap: 1000 })).toEqual([{ start: 1, end: 2, midi: 69 }, { start: 2.5, end: 3, midi: null }]);
  });
  test('the same array until the timing changes', () => {
    const track = { lyricLines: [line] };
    const first = tuneNotesOf({ bpm: 240, gap: 1000 }, track);
    expect(tuneNotesOf({ bpm: 240, gap: 1000 }, track)).toBe(first);
    expect(tuneNotesOf({ bpm: 240, gap: 1200 }, track)[0].start).toBeCloseTo(1.2);
  });
});
