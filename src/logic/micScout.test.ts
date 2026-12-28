import { describe, expect, test } from 'vitest';
import { canScout, createTapFinder, isBluetooth } from './micScout';

/** Every 40 ms the peaks `at(ms)` gives, for `ms`: the microphones that lit up, in order */
const listen = (ms: number, at: (ms: number) => Record<string, number>) => {
  const finder = createTapFinder();
  const lit: string[] = [];
  for (let t = 0; t <= ms; t += 40) {
    const id = finder.push(at(t), t);
    if (id !== null) lit.push(id);
  }
  return lit;
};
/** `level` between `from` and `from + 80` ms, else `quiet` */
const tap = (t: number, from: number, level: number, quiet = 0.01) => (t >= from && t < from + 80 ? level : quiet);

describe('the microphone somebody taps', () => {
  test('lights up once, though the webcam hears it too', () => {
    expect(listen(3000, t => ({ hand: tap(t, 1000, 0.9), webcam: tap(t, 1000, 0.2, 0.02) }))).toEqual(['hand']);
  });

  test('...also when another one hears it earlier than it does itself', () => {
    expect(listen(3000, t => ({ hand: tap(t, 1120, 0.9), webcam: tap(t, 1000, 0.2, 0.02) }))).toEqual(['hand']);
  });

  test('each tap counts for its own microphone', () => {
    expect(listen(6000, t => ({ blue: tap(t, 1000, 0.8), red: tap(t, 4000, 0.7) }))).toEqual(['blue', 'red']);
  });

  test('talking into it does as well', () => {
    expect(listen(2000, t => ({ hand: t >= 1000 ? 0.3 : 0.01, webcam: t >= 1000 ? 0.08 : 0.02 }))[0]).toBe('hand');
  });

  test('a clap in the room, about as loud for all, is nobody\'s', () => {
    expect(listen(3000, t => ({ hand: tap(t, 1000, 0.4), webcam: tap(t, 1000, 0.3) }))).toEqual([]);
  });

  test('music that plays on and a quiet room light nothing up', () => {
    expect(listen(8000, () => ({ hand: 0.3, webcam: 0.05 }))).toEqual([]);
    expect(listen(8000, t => ({ hand: t % 400 ? 0.004 : 0.03, webcam: 0.002 }))).toEqual([]);
  });

  test('a microphone that opens later, in the middle of the music, is no tap', () => {
    expect(listen(4000, t => ({ hand: 0.01, ...(t >= 2000 && { late: 0.4 }) }))).toEqual([]);
  });
});

test('a Bluetooth headset is told by its name', () => {
  for (const label of ['Headset (WH-1000XM4 Hands-Free AG Audio) (Bluetooth)', 'Kopfhörer (Handsfree)', 'AirPods Pro']) expect(isBluetooth(label), label).toBe(true);
  for (const label of ['Wireless Mic #012000304 (1415:0020)', 'Webcam C920 (046d:082d)', '']) expect(isBluetooth(label), label).toBe(false);
});

test('several microphones at once: Chrome, Edge and Firefox on a computer only', () => {
  const on = (userAgent: string, maxTouchPoints = 0) => canScout({ userAgent, maxTouchPoints });
  expect(on('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36', 10)).toBe(true); // (a laptop with a touch screen)
  expect(on('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:148.0) Gecko/20100101 Firefox/148.0')).toBe(true);
  expect(on('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15')).toBe(false);
  expect(on('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Mobile Safari/537.36', 5)).toBe(false);
  expect(on('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/155.0 Mobile/15E148 Safari/604.1', 5)).toBe(false);
});
