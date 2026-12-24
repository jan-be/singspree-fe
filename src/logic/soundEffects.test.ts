import { describe, expect, it } from 'vitest';
import { createSoundBoard, EFFECT_PEAK, renderEffect, SOUND_EFFECTS } from './soundEffects';

const rms = (x: Float32Array, from = 0, to = x.length) => {
  let p = 0;
  for (let i = from; i < to; i++) p += x[i] * x[i];
  return Math.sqrt(p / Math.max(1, to - from));
};

describe('renderEffect', () => {
  for (const name of SOUND_EFFECTS) {
    it(`${name}: a clean sound of a few seconds`, () => {
      const rate = 24_000;
      const x = renderEffect(name, rate);
      expect(x.length / rate).toBeGreaterThan(1);
      expect(x.length / rate).toBeLessThanOrEqual(5);
      let peak = 0;
      for (const v of x) { if (!Number.isFinite(v)) throw new Error('not a number'); peak = Math.max(peak, Math.abs(v)); }
      expect(peak).toBeLessThanOrEqual(EFFECT_PEAK + 1e-6);
      expect(peak).toBeGreaterThan(EFFECT_PEAK * 0.9);
      expect(rms(x, 0, rate)).toBeGreaterThan(0.01); // heard from its first second on
      expect(Math.abs(x[x.length - 1])).toBeLessThan(1e-3); // no click at the end
      // no hum under it: what is left on average is nothing
      expect(Math.abs(x.reduce((s, v) => s + v, 0) / x.length)).toBeLessThan(0.01);
    });
  }

  it('is the same every time', () => {
    expect(renderEffect('applause', 8000)).toEqual(renderEffect('applause', 8000));
  });
});

/** The bits of an AudioContext the board uses, and what was played on it */
const fakeAudio = () => {
  const played: { gain: number; duration: number }[] = [];
  const node = () => ({ connect() {}, disconnect() {} });
  const param = () => ({ value: 0 });
  let made = 0;
  const ctx = {
    sampleRate: 8000, state: 'running',
    createDynamicsCompressor: () => ({ ...node(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
    createBuffer: (_: number, length: number, rate: number) => { made++; return { duration: length / rate, copyToChannel() {} }; },
    createGain: () => ({ ...node(), gain: param() }),
    createBufferSource() {
      let gain = { gain: { value: 0 } };
      return { buffer: null as { duration: number } | null, onended: null, connect(g: typeof gain) { gain = g; }, disconnect() {}, start() { played.push({ gain: gain.gain.value, duration: this.buffer!.duration }); } };
    },
  };
  return { audio: { ctx: ctx as unknown as AudioContext, music: node() as unknown as AudioNode }, played, made: () => made };
};

describe('createSoundBoard', () => {
  it('plays at the level asked for, and makes each sound once', () => {
    const { audio, played, made } = fakeAudio();
    const board = createSoundBoard(() => audio);
    expect(board.play('rimshot', 0.5)).toBeCloseTo(2.2, 1);
    board.play('rimshot', 1);
    expect(played.map(p => p.gain)).toEqual([0.5, 1]);
    expect(made()).toBe(1);
  });

  it('is silent with the volume at 0, and without Web Audio', () => {
    const { audio, played } = fakeAudio();
    expect(createSoundBoard(() => audio).play('applause', 0)).toBe(0);
    expect(createSoundBoard(() => null).play('applause', 1)).toBe(0);
    expect(played).toEqual([]);
  });
});
