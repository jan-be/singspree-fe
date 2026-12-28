import { describe, it, expect, beforeEach, vi, assert } from 'vitest';
import type { Mock } from 'vitest';
import { createChunker } from './micChunker';
import type { AudioFrame, MicCaptureMessage, MicCaptureRequest, MicCaptureScope, MicChunk } from './micChunker';

const OPTIONS = { nativeRate: 48000 };

/** The worker's global scope as the test stands it in: what it posts is kept */
type WorkerScope = {
  postMessage: Mock<MicCaptureScope['postMessage']>,
  onmessage: MicCaptureScope['onmessage'],
};

// The worker's global scope, stood in
let posted: MicCaptureMessage[];
let scope: WorkerScope;
beforeEach(async () => {
  vi.resetModules();
  posted = [];
  scope = { postMessage: vi.fn<MicCaptureScope['postMessage']>(msg => { posted.push(msg); }), onmessage: null };
  vi.stubGlobal('self', scope satisfies MicCaptureScope);
  await import('./MicCaptureWorker');
});
const send = (data: MicCaptureRequest) => {
  assert(scope.onmessage, 'the worker takes no messages');
  scope.onmessage({ data });
};
/** The chunks among what the worker posted (the rest: levels, or that it failed) */
const chunksIn = (messages: MicCaptureMessage[]) => messages.filter(m => 'fric' in m);

/** Something like AudioData: `samples` handed out by copyTo. */
const frame = (samples: Float32Array) => ({ numberOfFrames: samples.length, copyTo: (dest: Float32Array) => dest.set(samples), close: vi.fn() });

/** A stream of 10 ms frames whose pulls the test drives: next(n) delivers n frames and waits until they are read. */
function frameSource(signal: Float32Array) {
  let controller: ReadableStreamDefaultController<AudioFrame>, off = 0;
  const readable = new ReadableStream<AudioFrame>({ start: c => { controller = c; } }, { highWaterMark: 0 });
  return {
    readable, // (frames with only what the worker reads)
    async next(n: number) {
      for (let k = 0; k < n && off + 480 <= signal.length; k++, off += 480) controller.enqueue(frame(signal.slice(off, off + 480)));
      for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0));
    },
    fail: (err: unknown) => controller.error(err),
  };
}

const tone = (seconds: number) => {
  const x = new Float32Array(seconds * 48000);
  for (let i = 0; i < x.length; i++) x[i] = 0.3 * Math.sin(2 * Math.PI * 220 * i / 48000) + (i % 7919 < 900 ? 0.1 * Math.sin(i * 1.7) : 0);
  return x;
};

describe('MicCaptureWorker', () => {
  it('sends the chunks the main thread would make, bit for bit', async () => {
    const signal = tone(1);
    const src = frameSource(signal);
    send({ type: 'start', readable: src.readable, options: OPTIONS });
    await src.next(100);
    const want: MicChunk[] = [];
    const chunker = createChunker({ ...OPTIONS, onChunk: c => want.push(c) });
    for (let off = 0; off + 480 <= signal.length; off += 480) chunker.push(signal.slice(off, off + 480));
    const got = chunksIn(posted);
    expect(got.length).toBe(want.length);
    expect(got.length).toBeGreaterThan(30);
    got.forEach((c, i) => {
      expect(c.gen).toBe(0);
      expect([c.pos, c.volume, c.fric]).toEqual([want[i].pos, want[i].volume, want[i].fric]);
      expect(new Uint32Array(c.audio.buffer)).toEqual(new Uint32Array(want[i].audio.buffer));
    });
    // the audio is transferred, not copied
    expect(scope.postMessage.mock.calls.every(([m, t]) => !('audio' in m) || t?.[0] === m.audio.buffer)).toBe(true);
  });

  it('only sends levels while paused, tagged with the setActive call they follow', async () => {
    const src = frameSource(tone(2));
    send({ type: 'start', readable: src.readable, options: OPTIONS });
    await src.next(20);
    send({ type: 'active', active: false, gen: 1 });
    posted.length = 0;
    await src.next(50); // 0.5 s paused: ~5 levels, no chunks
    expect(posted.some(m => 'audio' in m)).toBe(false);
    expect(posted.length).toBe(5);
    expect(posted.every(m => 'gen' in m && m.gen === 1 && m.volume > 0)).toBe(true);
    send({ type: 'active', active: true, gen: 2 });
    posted.length = 0;
    await src.next(20);
    const chunks = chunksIn(posted);
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.every(m => m.gen === 2)).toBe(true);
  });

  it('sends display chunks as well, when asked, and they change no chunk', async () => {
    const signal = tone(0.5);
    const plain = frameSource(signal);
    send({ type: 'start', readable: plain.readable, options: OPTIONS });
    await plain.next(50);
    const without = chunksIn(posted);

    vi.resetModules();
    posted = [];
    await import('./MicCaptureWorker');
    const source = frameSource(signal);
    send({ type: 'start', readable: source.readable, options: { ...OPTIONS, displaySamples: 768, displayHopSamples: 160 } });
    await source.next(50);
    const shown = posted.filter(m => 'display' in m);
    expect(shown.length).toBeGreaterThan(0);
    assert(shown[0] && 'display' in shown[0]);
    expect(shown[0].audio.length).toBe(768);
    expect(chunksIn(posted).map(c => c.pos)).toEqual(without.map(c => c.pos));
    chunksIn(posted).forEach((c, i) => expect(c.audio).toEqual(without[i].audio));
  });

  it('tells how old the frames are every few seconds', async () => {
    const dated = (samples: Float32Array, timestamp: number) => ({ ...frame(samples), timestamp, sampleRate: 48000 });
    const signal = new Float32Array(480);
    let controller: ReadableStreamDefaultController<AudioFrame>;
    const readable = new ReadableStream<AudioFrame>({ start: c => { controller = c; } }, { highWaterMark: 0 });
    send({ type: 'start', readable, options: OPTIONS });
    for (let i = 0; i < 500; i++) controller!.enqueue(dated(signal, (performance.now() - 15) * 1000));
    for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0));
    const report = posted.find(m => m.type === 'frameAge');
    assert(report?.type === 'frameAge', 'no report');
    expect(report.age.n).toBe(500);
    expect(report.age.frameMs).toBe(10);
    expect(report.age.p50).toBeGreaterThanOrEqual(15);
  });

  it('reads the channel asked for; one the input does not have is silence, not the first again', async () => {
    const left = tone(1), right = left.map((_, i) => 0.2 * Math.sin(2 * Math.PI * 330 * i / 48000));
    const volumes = async (channel: number | undefined, planes: Float32Array[]) => {
      posted.length = 0;
      const frames = Array.from({ length: 50 }, (_, k): AudioFrame => ({
        numberOfFrames: 480, numberOfChannels: planes.length, close: vi.fn(),
        copyTo: (dest, { planeIndex }) => (dest as Float32Array).set(planes[planeIndex].subarray(k * 480, (k + 1) * 480)),
      }));
      const readable = new ReadableStream<AudioFrame>({ start: c => { frames.forEach(f => c.enqueue(f)); c.close(); } });
      send({ type: 'start', readable, options: { ...OPTIONS, channel } });
      await vi.waitFor(() => expect(chunksIn(posted).length).toBeGreaterThan(10));
      return chunksIn(posted).at(-1)?.volume ?? NaN;
    };
    const rms = (x: Float32Array) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
    expect(await volumes(undefined, [left, right])).toBeCloseTo(rms(left), 1);
    expect(await volumes(1, [left, right])).toBeCloseTo(rms(right), 2);
    expect(await volumes(1, [left])).toBe(0);
  });

  it('says so when the stream cannot be read at all', async () => {
    const src = frameSource(tone(1));
    send({ type: 'start', readable: src.readable, options: OPTIONS });
    src.fail(new Error('no frames here'));
    for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 0));
    expect(posted).toEqual([{ type: 'failed', error: 'no frames here' }]);
  });
});
