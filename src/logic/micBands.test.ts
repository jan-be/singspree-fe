import { describe, it, expect } from 'vitest';
import { createMicBands } from './micBands';

// A tone, a quieter and higher one, and a faint one that climbs: what the study's own code (spec.py) made of it
const sound = Float32Array.from({ length: 16000 }, (_, i) => {
  const t = i / 16000;
  return 0.1 * Math.sin(2 * Math.PI * 220 * t) + 0.02 * Math.sin(2 * Math.PI * 1500 * t) + 0.001 * Math.sin(2 * Math.PI * (300 * t + 2000 * t * t));
});
const AT_HALF = [3, 4, 5, 5, 6, 7, 9, 10, 12, 14, 17, 21, 24, 28, 33, 39, 47, 56, 67, 82, 105, 162, 174, 163, 108, 78, 57, 44, 32, 23, 16, 10, 6, 3, 2, 1, 1, ...new Array(27).fill(0), 124, 130, 0, 0, 2, 36, 60, 70, 70, 60, 34, ...new Array(21).fill(0)];
const AT_END = [3, 4, 5, 5, 6, 7, 9, 10, 12, 14, 17, 21, 24, 28, 33, 39, 47, 56, 67, 82, 105, 162, 174, 163, 108, 78, 57, 44, 32, 23, 16, 10, 6, 3, 2, 1, 1, ...new Array(27).fill(0), 124, 130, ...new Array(19).fill(0), 26, 63, 68, 48, ...new Array(7).fill(0)];

const HOP = 480;
const feed = (mic: ReturnType<typeof createMicBands>, startS = 0) => {
  for (let i = 0; i + HOP <= sound.length; i += HOP) mic.push(sound.slice(i, i + HOP), startS + (i + HOP) / 16000);
};
const near = (got: Uint8Array | null, want: number[]) => {
  expect(got).toHaveLength(want.length);
  want.forEach((w, i) => expect(Math.abs(got![i] - w), `band ${i}`).toBeLessThanOrEqual(1));
};

describe('the microphone\'s bands', () => {
  it('are the ones the network was trained on, at the newest sound and at a place before it', () => {
    const mic = createMicBands();
    feed(mic, 7);
    mic.push(sound.slice(15840), 8); // (the last third of a hop)
    near(mic.at(8), AT_END);
    near(mic.at(7.5), AT_HALF);
  });

  it('there are none for sound that has not come yet or is long gone', () => {
    const mic = createMicBands();
    expect(mic.at(0)).toBeNull();
    feed(mic);
    expect(mic.at(1.2)).toBeNull();
    expect(mic.at(0.05)).toBeNull();
  });

  it('a clock that jumps starts from silence', () => {
    const mic = createMicBands();
    feed(mic);
    mic.push(new Float32Array(HOP), 20);
    expect([...mic.at(20)!].every(b => b === 0)).toBe(true);
  });
});
