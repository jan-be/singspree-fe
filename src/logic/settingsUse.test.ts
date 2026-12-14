import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const sent: { type: string; data: Record<string, unknown> }[] = [];
vi.mock('./track', () => ({ trackEvent: (type: string, data: Record<string, unknown>) => { sent.push({ type, data }); } }));
vi.mock('./sessionId', () => ({ getGuestId: () => 'browser-1234' }));

import { SETTLE_MS, flushSettings, settingChanged, settingsWho } from './settingsUse';

beforeEach(() => { sent.length = 0; vi.useFakeTimers(); });
afterEach(() => { flushSettings(); vi.useRealTimers(); });

describe('a changed setting', () => {
  test('a switch is told at once, with the browser, the party and the name it was made under', () => {
    const done = settingsWho(() => ({ partyId: 'K7QX', nickname: 'Ann', host: true }));
    settingChanged('blur', true, false);
    expect(sent).toEqual([{ type: 'setting_change', data: { name: 'blur', value: true, from: false, guestId: 'browser-1234', partyId: 'K7QX', nickname: 'Ann', host: true } }]);
    done();
    settingChanged('blur', false, true);
    expect(sent[1].data).toEqual({ name: 'blur', value: false, from: true, guestId: 'browser-1234' });
  });

  test('a slider is told once it stood: one change, from before the first move to where it rests', () => {
    settingChanged('speed', 0.95, 1, { settle: true });
    vi.advanceTimersByTime(SETTLE_MS - 100);
    settingChanged('speed', 0.9, 0.95, { settle: true });
    settingChanged('speed', 0.85, 0.9, { settle: true });
    vi.advanceTimersByTime(SETTLE_MS - 100);
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(200);
    expect(sent.map(e => e.data)).toEqual([{ name: 'speed', value: 0.85, from: 1, guestId: 'browser-1234' }]);
    // the next move is a change of its own
    settingChanged('speed', 1, 0.85, { settle: true });
    vi.advanceTimersByTime(SETTLE_MS);
    expect(sent.map(e => [e.data.from, e.data.value])).toEqual([[1, 0.85], [0.85, 1]]);
  });

  test('moved and put back is no change; each setting settles by itself', () => {
    settingChanged('key', -1, 0, { settle: true });
    settingChanged('vocals', 40, 100, { settle: true });
    settingChanged('key', 0, -1, { settle: true });
    vi.advanceTimersByTime(SETTLE_MS);
    expect(sent.map(e => e.data.name)).toEqual(['vocals']);
    settingChanged('highway', 'lines', 'lines');
    expect(sent.length).toBe(1);
  });

  test('what is still settling when the page goes is told then, once', () => {
    settingChanged('speed', 0.8, 1, { settle: true });
    settingChanged('key', 2, 0, { settle: true });
    flushSettings();
    expect(sent.map(e => [e.data.name, e.data.from, e.data.value])).toEqual([['speed', 1, 0.8], ['key', 0, 2]]);
    vi.advanceTimersByTime(SETTLE_MS * 2);
    flushSettings();
    expect(sent.length).toBe(2);
  });

  test('a switch flipped while its slider-like change waits takes the first value as where it came from', () => {
    settingChanged('difficulty', 'medium', 'easy', { settle: true });
    settingChanged('difficulty', 'hard', 'medium');
    expect(sent.map(e => [e.data.from, e.data.value])).toEqual([['easy', 'hard']]);
    vi.advanceTimersByTime(SETTLE_MS * 2);
    expect(sent.length).toBe(1);
  });
});
