// micBands.ts — the microphone's spectrum at a window's end, as the speaker
// network hears it (speakerNet.ts): 96 bands from 80 Hz to 6 kHz over the last
// 128 ms, in steps of half a dB.
//
// The network was trained on spectra made by this recipe (a Hann window of
// 2048 samples at 16 kHz, bands a sixteenth of an octave apart, never narrower
// than the spectrum's own resolution), so none of it may change without a new one.

import { fft } from './bleedDelay';

const RATE = 16000;
const WIN = 2048;
export const BANDS = 96;
export const LOWEST_HZ = 80;
export const HIGHEST_HZ = 6000;
const KEPT = 16384;         // samples kept (1 s): a pitch comes back some windows after its sound
const SAME_S = 0.005;       // a hop this near the end of the one before goes on from it

/** The microphone's newest second and its bands at a place in it (createMicBands) */
export interface MicBands {
  /** The newest samples (16 kHz), ending at `pos` on the capture's clock (s). A jump of that clock starts afresh, from silence. */
  push(samples: Float32Array, pos: number): void;
  /** The bands of the 128 ms up to `pos`, in an array that the next call reuses; null where that is not there (any more) */
  at(pos: number): Uint8Array | null;
}

/** Per band its first bin and its weights over the bins from there (they add up to 1) */
const filters = (() => {
  const edge = (b: number) => LOWEST_HZ * (HIGHEST_HZ / LOWEST_HZ) ** (b / BANDS);
  const binHz = RATE / WIN;
  return Array.from({ length: BANDS }, (_, b) => {
    const centre = Math.sqrt(edge(b) * edge(b + 1)), width = Math.max(edge(b + 1) - edge(b), 9);
    const from = Math.max(0, Math.ceil((centre - width) / binHz)), to = Math.min(WIN / 2, Math.floor((centre + width) / binHz));
    const weights = Float64Array.from({ length: to - from + 1 }, (_, i) => Math.max(0, 1 - Math.abs((from + i) * binHz - centre) / width));
    const sum = weights.reduce((a, w) => a + w, 0);
    return { from, weights: weights.map(w => w / sum) };
  });
})();
const hann = Float64Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / WIN));
const SCALE = 2 / (WIN * 0.375 * WIN / 2);

export function createMicBands(): MicBands {
  const ring = new Float32Array(KEPT);
  let written = 0, end = NaN; // samples so far, and where the newest one ends
  const re = new Float64Array(WIN), im = new Float64Array(WIN), power = new Float64Array(WIN / 2 + 1);
  const out = new Uint8Array(BANDS);
  return {
    push(samples, pos) {
      if (!(Math.abs(pos - samples.length / RATE - end) < SAME_S)) { ring.fill(0); written = 0; }
      for (let i = 0; i < samples.length; i++) ring[(written + i) % KEPT] = samples[i];
      written += samples.length;
      end = pos;
    },
    at(pos) {
      const back = Math.round((end - pos) * RATE);
      if (!(back >= 0 && back <= KEPT - WIN)) return null;
      const from = written - back - WIN + KEPT * 2; // (never below 0: what was not written yet is silence)
      for (let i = 0; i < WIN; i++) re[i] = ring[(from + i) % KEPT] * hann[i];
      im.fill(0);
      fft(re, im);
      for (let k = 0; k <= WIN / 2; k++) power[k] = re[k] * re[k] + im[k] * im[k];
      for (let b = 0; b < BANDS; b++) {
        const { from: first, weights } = filters[b];
        let sum = 0;
        for (let i = 0; i < weights.length; i++) sum += weights[i] * power[first + i];
        out[b] = Math.max(0, Math.min(255, Math.round((10 * Math.log10(sum * SCALE + 1e-11) + 110) * 2)));
      }
      return out;
    },
  };
}
