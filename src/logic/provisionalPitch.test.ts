import { describe, it, expect } from 'vitest';
import { PROVISIONAL, addProvisional, confirmProvisional, createProvisionalTracker, expireProvisional } from './provisionalPitch';
import type { ProvisionalNote } from './provisionalPitch';

const early = (...times: number[]): ProvisionalNote[] => times.map(videoTime => ({ videoTime, freq: 220, at: videoTime * 1000 }));
const times = (list: ProvisionalNote[]) => list.map(n => n.videoTime);

describe('createProvisionalTracker', () => {
  /** A tracker that has just heard someone sing for a while, up to t = 10 */
  const afterSinging = () => {
    const p = createProvisionalTracker();
    for (let t = 8.5; t <= 10; t += 0.03) p.scored(220, t);
    return p;
  };

  it('takes a window the model is fairly sure of while someone sings', () => {
    const p = afterSinging();
    expect(p.pick(220, PROVISIONAL.entry, 10.1)).toBe(220);
    expect(p.pick(220, PROVISIONAL.entry - 0.01, 10.1)).toBe(0);
  });

  it('asks more with nobody singing: instruments reach that much at a note of theirs', () => {
    const p = createProvisionalTracker();
    expect(p.pick(220, PROVISIONAL.entryAlone - 0.01, 1)).toBe(0);
    expect(p.pick(220, PROVISIONAL.entryAlone, 1)).toBe(220);
  });

  it('counts someone as singing for as long as enough of the last seconds were sung', () => {
    const p = afterSinging();
    const conf = PROVISIONAL.entryAlone - 0.01;
    expect(p.pick(220, conf, 10 + PROVISIONAL.sungWindowS - 1.6)).toBe(220);
    expect(p.pick(220, conf, 10 + PROVISIONAL.sungWindowS)).toBe(0);
  });

  it('a few stray windows do not make anyone a singer', () => {
    const p = createProvisionalTracker();
    for (let t = 1; t < 1.3; t += 0.03) p.scored(220, t);
    expect(p.pick(220, PROVISIONAL.entry, 1.4)).toBe(0);
  });

  it('leaves pitches outside the singing range alone', () => {
    const p = createProvisionalTracker();
    expect(p.pick(30, 0.99, 1)).toBe(0);
    expect(p.pick(3000, 0.99, 1)).toBe(0);
  });

  it('runs every window on a device that has one done in 2 ms, but for those that end with a scored one', () => {
    const p = createProvisionalTracker();
    expect(p.wanted(1, 2, true)).toBe(true);
    expect(p.wanted(1.01, 2, true)).toBe(true);
    expect(p.wanted(1.02, 2, true)).toBe(true);
    expect(p.wanted(1.03, 2, false)).toBe(false);
  });

  it('never takes more than its share of a core, whatever a window costs', () => {
    for (const inferMs of [1, 2, 3, 5, 8, 12, PROVISIONAL.maxInferMs]) {
      const p = createProvisionalTracker();
      let ran = 0;
      for (let i = 0; i < 1000; i++) if (p.wanted(i / 100, inferMs, i % 3 !== 0)) ran++; // 10 s, a window every 10 ms
      expect(ran * inferMs).toBeLessThanOrEqual(10_000 * PROVISIONAL.share + 2 * inferMs);
      expect(ran).toBeGreaterThan(0);
    }
  });

  it('runs both windows between the scored ones on a phone that reads its sound in blocks of 40 ms', () => {
    const p = createProvisionalTracker();
    let ran = 0;
    for (let ms = 1000; ms < 4000; ms += 40) if (p.wanted(ms / 1000, 11, ms % 30 !== 0)) ran++;
    expect(ran).toBeGreaterThanOrEqual(48); // of 50
  });

  it('runs none until the device\'s speed is known, and none where the scored windows need it', () => {
    const p = createProvisionalTracker();
    expect(p.wanted(1, 0, true)).toBe(false);
    expect(p.wanted(1, PROVISIONAL.maxInferMs + 1, true)).toBe(false);
  });

  it('forgets the scored stream when told to start over', () => {
    const p = afterSinging();
    p.reset();
    expect(p.pick(220, PROVISIONAL.entry, 10.01)).toBe(0);
  });
});

describe('the pitches waiting for a note', () => {
  it('give way to the notes that cover them, oldest first', () => {
    const l = early(1, 1.01, 1.02);
    confirmProvisional(l, 1.01);
    expect(times(l)).toEqual([1.02]);
  });

  it('go when no note came in time', () => {
    const l = early(1, 1.05);
    expireProvisional(l, 1000 + PROVISIONAL.expireMs + 1);
    expect(times(l)).toEqual([1.05]);
    expireProvisional(l, 1050 + PROVISIONAL.expireMs + 1);
    expect(l).toEqual([]);
  });

  it('stay in order: one overtaken on its way says nothing any more, a rewind starts over', () => {
    const l = early(10, 10.02);
    const add = (videoTime: number) => addProvisional(l, { videoTime, freq: 220, at: 0 });
    add(10.01);
    expect(times(l)).toEqual([10, 10.02]);
    add(10.03);
    expect(times(l)).toEqual([10, 10.02, 10.03]);
    add(4);
    expect(times(l)).toEqual([4]);
  });

  it('do not pile up while nobody draws them', () => {
    const l: ProvisionalNote[] = [];
    for (let i = 0; i < 500; i++) addProvisional(l, { videoTime: i / 100, freq: 220, at: 0 });
    expect(l.length).toBeLessThan(50);
    expect(l.at(-1)?.videoTime).toBe(4.99);
  });
});
