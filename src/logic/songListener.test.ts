import { describe, test, expect, vi } from 'vitest';
import { createPcmBuffer, listen, toPcm16, RATE } from './songListener';
import { HOP_SAMPLES } from './pitchModel';

describe('songListener', () => {
  test('16-bit samples, clipped', () => {
    expect(Array.from(toPcm16(Float32Array.from([0, 1, -1, 2, -2, 0.5])))).toEqual([0, 32767, -32768, 32767, -32768, 16383]);
  });

  test('the capture windows overlap: only the newest hop of each is new', () => {
    const buf = createPcmBuffer(10 * HOP_SAMPLES);
    const window = (k: number) => Float32Array.from({ length: 2 * HOP_SAMPLES }, (_, i) => (i < HOP_SAMPLES ? 0 : (k + 1) / 100));
    buf.push(window(0));
    buf.push(window(1));
    expect(buf.length).toBe(2 * HOP_SAMPLES);
    const sent = buf.take();
    expect(sent.length).toBe(2 * HOP_SAMPLES);
    expect(sent[0]).toBe(toPcm16([0.01])[0]);
    expect(sent[HOP_SAMPLES]).toBe(toPcm16([0.02])[0]);
    expect(buf.unsent).toBe(0);
  });

  test('stops taking audio at its maximum', () => {
    const buf = createPcmBuffer(RATE);
    for (let k = 0; k < 40; k++) buf.push(new Float32Array(2 * HOP_SAMPLES));
    expect(buf.length).toBe(RATE);
    expect(buf.full()).toBe(true);
  });

  test('a microphone that opens after the listen has ended is closed at once', async () => {
    const stop = vi.fn();
    let open: (stream: unknown) => void = () => {};
    vi.stubGlobal('document', { addEventListener: () => {}, removeEventListener: () => {} });
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: () => new Promise(resolve => { open = resolve; }) } });
    const { done } = listen({ fetchImpl: vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline')) });
    expect((await done).status).toBe('error');
    open({ getTracks: () => [{ stop }], getAudioTracks: () => [] });
    await new Promise(resolve => setTimeout(resolve));
    expect(stop).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  test('stopped while the microphone opens: the listen the server started is cancelled', async () => {
    vi.stubGlobal('document', { addEventListener: () => {}, removeEventListener: () => {} });
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [], getAudioTracks: () => [] }) } });
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ id: 'abc' }));
    listen({ fetchImpl }).stop();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(fetchImpl).toHaveBeenLastCalledWith(expect.stringMatching(/\/recognize\/abc$/), expect.objectContaining({ method: 'DELETE' }));
    vi.unstubAllGlobals();
  });
});
