// A running microphone that goes away (MicrophoneInput.ts onLost), with the
// browser's part stood in for: the stream, the capture and the workers.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  terminate = vi.fn();
  constructor() { FakeWorker.made.push(this); }
  postMessage(m: { type: string }) { if (m.type === 'init') queueMicrotask(() => this.onmessage?.({ data: { type: 'init', status: 'ok', provider: 'wasm-min' } })); }
}
class FakeCaptureWorker { onmessage = null; onerror = null; postMessage() {} terminate() {} }
vi.mock('./PitchWorkerMinimal.ts?worker', () => ({ default: FakeWorker }));
vi.mock('./PitchWorkerGpu.ts?worker', () => ({ default: FakeWorker }));
vi.mock('./MicCaptureWorker.ts?worker', () => ({ default: FakeCaptureWorker }));
vi.mock('./PitchFinderWorklet.ts?worker&url', () => ({ default: '' }));

class FakeTrack extends EventTarget {
  readyState: MediaStreamTrackState = 'live';
  label = 'USB';
  stop = vi.fn(() => { this.readyState = 'ended'; }); // (fires no 'ended', as in browsers)
  getSettings() { return { sampleRate: 48000 }; }
  unplug() { this.readyState = 'ended'; this.dispatchEvent(new Event('ended')); }
}
let track: FakeTrack;
let initMicInput: typeof import('./MicrophoneInput').initMicInput;
beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  FakeWorker.made = [];
  track = new FakeTrack();
  vi.stubGlobal('MediaStreamTrackProcessor', class { readable = {}; });
  vi.stubGlobal('window', { location: { origin: 'https://singspree.test' } });
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }) } });
  vi.resetModules();
  ({ initMicInput } = await import('./MicrophoneInput'));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

test('unplugged: told once; let go of by the page: not told', async () => {
  const onLost = vi.fn();
  const mic = await initMicInput({ onLost });
  track.unplug();
  track.unplug();
  expect(onLost.mock.calls).toEqual([['device']]);
  mic.stopMicInput();

  track = new FakeTrack();
  const other = vi.fn();
  (await initMicInput({ onLost: other })).stopMicInput();
  track.unplug();
  await vi.advanceTimersByTimeAsync(5000);
  expect(other).not.toHaveBeenCalled();
});

test('gone while the pitch detector was loading: told once the caller has the microphone', async () => {
  const onLost = vi.fn();
  track.readyState = 'ended';
  await initMicInput({ onLost });
  expect(onLost).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(onLost.mock.calls).toEqual([['device']]);
});

test('the pitch worker crashes: another takes its place, and after a few the page hears of it', async () => {
  const onLost = vi.fn();
  await initMicInput({ onLost });
  for (let i = 0; i < 4; i++) {
    expect(FakeWorker.made).toHaveLength(i + 1);
    expect(onLost).not.toHaveBeenCalled();
    FakeWorker.made[i].onerror?.({ message: 'boom' });
    await vi.advanceTimersByTimeAsync(0);
  }
  expect(FakeWorker.made).toHaveLength(4);
  expect(onLost.mock.calls).toEqual([['pitch']]);
});

test('another microphone was chosen while this one opened: let go of, before anything loads', async () => {
  await expect(initMicInput({ stillWanted: () => false })).rejects.toThrow('another microphone');
  expect(track.stop).toHaveBeenCalled();
  expect(FakeWorker.made).toHaveLength(0);
});
