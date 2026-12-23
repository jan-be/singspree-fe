import { describe, it, expect } from 'vitest';
import { BRIDGE_BLOCK, BRIDGE_S, BridgeReader } from './soundBridge';

const RATE = 48_000;
const QUANTUM = 128;

/**
 * A tone handed over by a device whose clock runs `drift` faster than the reader's, in callbacks of 480 frames as
 * Chrome's are. Returns what came out and the reader.
 */
function carry(seconds: number, { drift = 0, hz = 441, pauseAt = Infinity, pauseS = 0 } = {}) {
  const reader = new BridgeReader(RATE);
  const out = new Float32Array(Math.floor((seconds * RATE) / QUANTUM) * QUANTUM);
  const right = new Float32Array(QUANTUM);
  let sent = 0;
  for (let t = 0; t < out.length; t += QUANTUM) {
    const paused = t / RATE >= pauseAt && t / RATE < pauseAt + pauseS;
    // what the other device has played by now, in its own frames
    const due = Math.floor((t * (1 + drift)) / 480) * 480;
    while (!paused && sent + BRIDGE_BLOCK <= due) {
      const block = Float32Array.from({ length: BRIDGE_BLOCK }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * (sent + i)) / RATE));
      reader.push(block, block);
      sent += BRIDGE_BLOCK;
    }
    reader.pull(out.subarray(t, t + QUANTUM), right);
  }
  return { out, reader, right };
}

/** The most a sample strays from the pure tone its two neighbours before it foretell (a click is a large one) */
function roughest(out: Float32Array, hz: number, from: number) {
  const c = 2 * Math.cos((2 * Math.PI * hz) / RATE);
  let worst = 0;
  for (let i = from + 2; i < out.length; i++) worst = Math.max(worst, Math.abs(out[i] - c * out[i - 1] + out[i - 2]));
  return worst;
}

describe('BridgeReader', () => {
  it('is silent until its share is waiting, then plays the sound that much later', () => {
    const { out, reader } = carry(1);
    const first = out.findIndex(v => Math.abs(v) > 1e-4);
    expect(first / RATE).toBeGreaterThan(BRIDGE_S - 0.005);
    expect(first / RATE).toBeLessThan(BRIDGE_S + 0.03);
    expect(reader.restarts).toBe(0);
    expect(Math.max(...out)).toBeCloseTo(0.5, 2);
  });

  for (const drift of [0.0002, -0.0002, 0.001]) {
    it(`a clock ${drift * 100} % off: no click, no gap, and the same amount waiting`, () => {
      const { out, reader } = carry(120, { drift });
      expect(reader.restarts).toBe(0);
      expect(roughest(out, 441, RATE)).toBeLessThan(1e-3); // (a dropped block of this tone is 0.05 and more)
      expect(Math.abs(reader.waiting / RATE - BRIDGE_S)).toBeLessThan(0.008);
    });
  }

  it('high sounds stay as loud, wherever between two samples they are read (an s in the vocals)', () => {
    const { out } = carry(10, { drift: 0.0002, hz: 12_000 });
    // (by their energy: at four samples a cycle the highest sample says nothing)
    const loudness: number[] = [];
    for (let t = RATE; t + 480 <= out.length; t += 480) loudness.push(Math.sqrt(out.subarray(t, t + 480).reduce((sum, v) => sum + v * v, 0) / 480) * Math.SQRT2);
    expect(Math.min(...loudness)).toBeGreaterThan(0.475); // (of 0.5: under half a dB)
    expect(Math.max(...loudness)).toBeLessThan(0.505);
  });

  it('the other side stops and comes back: silence between, then the usual delay again', () => {
    const { out, reader } = carry(4, { pauseAt: 1, pauseS: 1 });
    expect(reader.restarts).toBe(1);
    expect(Math.max(...out.subarray(1.5 * RATE, 1.9 * RATE))).toBe(0);
    expect(Math.max(...out.subarray(3 * RATE))).toBeCloseTo(0.5, 2);
    expect(Math.abs(reader.waiting / RATE - BRIDGE_S)).toBeLessThan(0.03);
  });
});
