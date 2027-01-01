import { describe, expect, test } from 'vitest';
import { createPageSpeed } from './pageSpeed';

/** `seconds` of frames at `fps`, from `t`; returns where it ended */
const run = (speed: ReturnType<typeof createPageSpeed>, t: number, fps: number, seconds: number) => {
  const end = t + seconds * 1000;
  for (let now = t; now < end; now += 1000 / fps) speed.frame(now);
  return end;
};

describe('createPageSpeed', () => {
  test('a page that keeps up says nothing', () => {
    const changes: boolean[] = [];
    const speed = createPageSpeed(s => changes.push(s));
    run(speed, 0, 60, 30);
    expect(changes).toEqual([]);
    expect(speed.slow).toBe(false);
  });

  test('a real stick at 40 frames a second is fine with the messages', () => {
    const changes: boolean[] = [];
    run(createPageSpeed(s => changes.push(s)), 0, 40, 30);
    expect(changes).toEqual([]);
  });

  test('three seconds under 30 frames: it asks for the flush, once', () => {
    const changes: boolean[] = [];
    const speed = createPageSpeed(s => changes.push(s));
    const t = run(speed, 0, 60, 5);
    run(speed, t, 15, 20);
    expect(changes).toEqual([true]);
    expect(speed.slow).toBe(true);
  });

  test('a hiccup of two seconds does not count', () => {
    const changes: boolean[] = [];
    const speed = createPageSpeed(s => changes.push(s));
    let t = 0;
    for (let i = 0; i < 5; i++) {
      t = run(speed, t, 60, 4);
      t = run(speed, t, 15, 2);
    }
    expect(changes).toEqual([]);
  });

  test('back at 40 frames for five seconds it asks for the notes again, not before', () => {
    const changes: boolean[] = [];
    const speed = createPageSpeed(s => changes.push(s));
    let t = run(speed, 0, 15, 6);
    t = run(speed, t, 35, 20); // in between: stays as it is, or it would flip back and forth
    expect(changes).toEqual([true]);
    t = run(speed, t, 60, 3);
    expect(speed.slow).toBe(true);
    run(speed, t, 60, 4);
    expect(changes).toEqual([true, false]);
  });

  test('a song that stood still is no frame rate', () => {
    const changes: boolean[] = [];
    const speed = createPageSpeed(s => changes.push(s));
    for (let t = 0; t < 60_000; t += 5_000) speed.frame(t);
    expect(changes).toEqual([]);
  });

  test('seen to keep up after two good seconds in a row, once', () => {
    let steady = 0;
    const speed = createPageSpeed(() => {}, () => steady++);
    let t = run(speed, 0, 20, 4); // the song starts, the page is busy
    t = run(speed, t, 60, 1.5);
    t = run(speed, t, 20, 2);
    expect(steady).toBe(0);
    t = run(speed, t, 60, 4);
    expect(steady).toBe(1);
    t = run(speed, t, 15, 10);
    run(speed, t, 60, 20);
    expect(steady).toBe(1);
  });

  test('tells the frames a second it last counted: none at first, a capped page near its cap', () => {
    const speed = createPageSpeed(() => {});
    expect(speed.fps).toBeNull();
    const t = run(speed, 0, 30, 5);
    expect(Math.round(speed.fps ?? 0)).toBe(30);
    run(speed, t, 60, 5);
    expect(Math.round(speed.fps ?? 0)).toBe(60);
  });

  test('each second is there to tell once', () => {
    const speed = createPageSpeed(() => {});
    expect(speed.untold).toBeNull();
    const t = run(speed, 0, 60, 1.1);
    expect(speed.untold).toBe(60);
    speed.told();
    expect(speed.untold).toBeNull();
    run(speed, t, 20, 2.1);
    expect(speed.untold).toBe(20);
  });

  test('a second in which the song stood still, or the tab was hidden, is not told', () => {
    const speed = createPageSpeed(() => {});
    let t = 0;
    const frames = (seconds: number, playing: boolean) => { for (const end = t + seconds * 1000; t < end; t += 1000 / 50) speed.frame(t, playing); };
    frames(3, false);
    expect(speed.untold).toBeNull();
    expect(Math.round(speed.fps ?? 0)).toBe(50); // (still counted, for the messages and the links)
    frames(0.6, true); // part of a second
    expect(speed.untold).toBeNull();
    frames(2, true);
    expect(speed.untold).toBe(50);
  });

  test('a gap too long for a frame rate is not told either', () => {
    const speed = createPageSpeed(() => {});
    for (let t = 0; t < 20_000; t += 4_000) speed.frame(t);
    expect(speed.untold).toBeNull();
  });

  test('a weak page is never seen to', () => {
    let steady = 0;
    run(createPageSpeed(() => {}, () => steady++), 0, 33, 60);
    expect(steady).toBe(0);
  });
});
