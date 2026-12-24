import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAttemptLimit } from './micStream';
import { createPitchWorkerKeeper, type PitchWorkerLike } from './pitchWorkerKeeper';
import type { PitchDetectRequest, PitchWorkerResponse } from './pitchModel';

type Fake = PitchWorkerLike & { answer(data: Partial<PitchWorkerResponse>): void; crash(message?: string): void };
const fakeWorker = (): Fake => ({
  postMessage: vi.fn(), terminate: vi.fn(), onmessage: null, onerror: null,
  answer(data) { this.onmessage?.call(this as unknown as Worker, { data: { type: 'detect', pitchHz: 220, volume: 0.1, ...data } } as MessageEvent); },
  crash(message = 'boom') { this.onerror?.call(this as unknown as Worker, { message } as ErrorEvent); },
});
const WINDOW: PitchDetectRequest = { type: 'detect', audio: new Float32Array(4), volume: 0.1 };

const setup = (starts: (Fake | Error)[]) => {
  const first = fakeWorker();
  const start = vi.fn(async () => { const next = starts.shift(); if (!next || next instanceof Error) throw next ?? new Error('none left'); return next; });
  const calls = { onAnswer: vi.fn(), onRestart: vi.fn(), onGiveUp: vi.fn() };
  return { first, start, ...calls, keeper: createPitchWorkerKeeper({ worker: first, start, ...calls }) };
};

describe('createPitchWorkerKeeper', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  const settle = () => vi.advanceTimersByTimeAsync(0);

  it('a worker that crashes is replaced, and windows go to the new one', async () => {
    const second = fakeWorker();
    const { first, start, keeper, onRestart, onAnswer, onGiveUp } = setup([second]);
    keeper.post(WINDOW, []);
    first.answer({});
    expect(onAnswer).toHaveBeenCalledTimes(1);
    first.crash();
    expect(first.terminate).toHaveBeenCalled();
    keeper.post(WINDOW, []); // (while the new one loads: dropped)
    await settle();
    expect(start).toHaveBeenCalledTimes(1);
    expect(onRestart).toHaveBeenCalledTimes(1);
    keeper.post(WINDOW, []);
    expect(first.postMessage).toHaveBeenCalledTimes(1);
    expect(second.postMessage).toHaveBeenCalledTimes(1);
    first.crash(); // the old one says so again: nothing more
    expect(second.terminate).not.toHaveBeenCalled();
    expect(onGiveUp).not.toHaveBeenCalled();
  });

  it('a worker that no longer answers, or only with errors, counts as crashed; a slow one does not', async () => {
    const { first, start, keeper } = setup([fakeWorker()]);
    for (let i = 0; i < 40; i++) { keeper.post(WINDOW, []); keeper.post(WINDOW, []); first.answer(i % 2 ? { error: 'one' } : {}); }
    for (let i = 0; i < 5; i++) keeper.post(WINDOW, []);
    expect(start).not.toHaveBeenCalled();
    keeper.post(WINDOW, []);
    expect(start).toHaveBeenCalledTimes(1);

    const broken = setup([fakeWorker()]);
    for (let i = 0; i < 29; i++) broken.first.answer({ error: 'memory access out of bounds' });
    expect(broken.start).not.toHaveBeenCalled();
    broken.first.answer({ error: 'memory access out of bounds' });
    expect(broken.start).toHaveBeenCalledTimes(1);
  });

  it('gives up after three tries, told once', async () => {
    const workers = [fakeWorker(), fakeWorker(), fakeWorker()];
    const { first, start, onGiveUp } = setup([...workers]);
    for (const w of [first, ...workers]) { w.crash(); await settle(); }
    expect(start).toHaveBeenCalledTimes(3);
    expect(onGiveUp).toHaveBeenCalledTimes(1);
  });

  it('a new worker that does not load is tried again a second later, three times at most', async () => {
    const { first, start, onGiveUp } = setup([]);
    first.crash();
    await settle();
    expect(start).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(start).toHaveBeenCalledTimes(3);
    expect(onGiveUp).toHaveBeenCalledTimes(1);
  });

  it('stopped while a new one loads: that one is ended as it comes', async () => {
    const second = fakeWorker();
    const { first, keeper, onRestart } = setup([second]);
    first.crash();
    keeper.stop();
    await settle();
    expect(second.terminate).toHaveBeenCalled();
    expect(onRestart).not.toHaveBeenCalled();
  });
});

it('createAttemptLimit: so many tries in a while, then more as the old ones age', () => {
  let now = 0;
  const allow = createAttemptLimit(2, 1000, () => now);
  expect([allow(), allow(), allow()]).toEqual([true, true, false]);
  now = 1000;
  expect([allow(), allow(), allow()]).toEqual([true, true, false]);
});
