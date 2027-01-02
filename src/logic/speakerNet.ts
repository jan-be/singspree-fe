// speakerNet.ts — a small network that tells the speakers from someone singing
// by the microphone's sound as well as by its pitch. An experiment of the
// account (SettingsPage: on for admins, off for everyone else, until they
// choose); without it the page has recordingVoice.ts's rule, and also where
// the network could not be loaded.
//
// The rule only knows the pitch: how near it is to the recording's and for how
// long. Someone who sings very close to the original, and a speaker playing a
// harmony or the band, look alike that way. The network also hears the
// microphone's spectrum (micBands.ts), where a voice right at the microphone
// and the same voice out of a speaker across the room differ.
//
// Per window (30 ms) it gets the spectrum against its own slow mean, a comb
// where the sung pitch's overtones lie, and 12 numbers about the pitch and the
// recording (createEvidence). Three convolutions over the bands, a layer that
// remembers what it heard before (a GRU: it only looks back), and two layers
// that turn it all into the chance that the window is the speakers'.
// 68,409 numbers, 72 kB with the weights in 8 bits.
//
// Trained in January 2027 on 4,067 real recordings of 749 people (205 hours;
// claude-generated/pitch-train-0101, full/), with the truth taken from the
// sound: the song's own stems were subtracted from the microphone, and a
// window most of which went with them was the speakers'. On 469 recordings of
// 194 people it had never heard, in points a song, with the singing gate
// refitted in the same study (singingGate.ts GATE_2027):
//   - singers lose 27 (the rule and the gate everyone has: 43);
//   - the speakers earn 21 (32), and 80 (125) where the microphone hears them.
// Three in ten people get more than 20 points more or less than with the rule.

import { BANDS, HIGHEST_HZ, LOWEST_HZ, createMicBands } from './micBands';
import { createRecordingVoice, type RecordingVoice } from './recordingVoice';
import type { SongPitch } from './songPitch';
import weightsUrl from '../vendor/speaker-net/speaker-net-1.bin?url';

/** From this chance on a window is the speakers': set to take away no more singing than the refitted rule (1 %) */
export const SPEAKERS_FROM = 0.6348;

// ── The network ──

const NUMBERS = 12;          // createEvidence's
const SIDE = NUMBERS + 5;    // ...with: there are any, a pitch, its height, the slow level, the level against it
const HIDDEN = 64;
const CHANNELS = [2, 16, 24, 32] as const;
const KERNEL = 5;
const LENGTHS = [BANDS, BANDS / 2, BANDS / 4, BANDS / 8] as const; // each convolution halves the bands

/** A layer's weights, row after row, and a bias per row */
interface Layer { rows: number; cols: number; w: Float32Array; b: Float32Array }

/** The network's weights (decodeSpeakerNet) */
export interface SpeakerNetWeights {
  mean: Float32Array;
  spread: Float32Array;
  conv: Layer[];
  squeeze: Layer;
  /** the GRU's: its input's and its memory's, each reset, update and new memory one after the other */
  gruIn: Layer;
  gruMemory: Layer;
  out1: Layer;
  out2: Layer;
}

/** The bytes of speaker-net-1.bin as weights; null for anything else */
export function decodeSpeakerNet(bytes: ArrayBuffer): SpeakerNetWeights | null {
  let at = 0;
  const floats = (n: number) => { const a = new Float32Array(bytes, at, n); at += 4 * n; return a; };
  /** a scale per row, the weights in 8 bits (filled up to 4 bytes), the biases */
  const layer = (rows: number, cols: number): Layer => {
    const scale = floats(rows), q = new Int8Array(bytes, at, rows * cols), w = new Float32Array(rows * cols);
    at += Math.ceil(rows * cols / 4) * 4;
    for (let i = 0; i < w.length; i++) w[i] = q[i] * scale[Math.floor(i / cols)];
    return { rows, cols, w, b: floats(rows) };
  };
  /** a convolution's weights lie channel by channel: turned, so a row reads the bands as they lie here, band by band */
  const conv = (from: number, to: number): Layer => {
    const l = layer(to, from * KERNEL), w = new Float32Array(l.w.length);
    for (let r = 0; r < to; r++) for (let c = 0; c < from; c++) for (let k = 0; k < KERNEL; k++) w[r * l.cols + k * from + c] = l.w[r * l.cols + c * KERNEL + k];
    return { ...l, w };
  };
  try {
    const net: SpeakerNetWeights = {
      mean: floats(SIDE), spread: floats(SIDE),
      conv: [conv(CHANNELS[0], CHANNELS[1]), conv(CHANNELS[1], CHANNELS[2]), conv(CHANNELS[2], CHANNELS[3])],
      squeeze: layer(HIDDEN, CHANNELS[3] * LENGTHS[3]),
      gruIn: layer(3 * HIDDEN, HIDDEN + SIDE), gruMemory: layer(3 * HIDDEN, HIDDEN),
      out1: layer(HIDDEN, 2 * HIDDEN + SIDE), out2: layer(1, HIDDEN),
    };
    return at === bytes.byteLength ? net : null;
  } catch {
    return null; // (too short)
  }
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
/** row r of a layer times x[from...], without the bias */
function dot(l: Layer, r: number, x: Float32Array, from = 0): number {
  const { w, cols } = l;
  let sum = 0;
  for (let i = 0, j = r * cols; i < cols; i++, j++) sum += w[j] * x[from + i];
  return sum;
}

const LN_LOW = Math.log(LOWEST_HZ), BANDS_PER_LN = BANDS / (Math.log(HIGHEST_HZ) - LN_LOW);
const OVERTONES = 10;
const COMB_WIDTH = 0.7; // bands

/** The network as it runs: one window after the other, each with what it remembers of those before */
export function createSpeakerNetRun({ mean, spread, conv, squeeze, gruIn, gruMemory, out1, out2 }: SpeakerNetWeights) {
  // the bands and what each convolution makes of them, band by band, with room for half a kernel either side
  const PAD = (KERNEL - 1) / 2;
  const maps = CHANNELS.map((c, i) => new Float32Array((LENGTHS[i] + 2 * PAD) * c));
  const flat = new Float32Array(CHANNELS[3] * LENGTHS[3]);
  const input = new Float32Array(HIDDEN + SIDE);           // the squeezed bands, the numbers
  const all = new Float32Array(2 * HIDDEN + SIDE);         // the same with the memory between them
  const memory = new Float32Array(HIDDEN), next = new Float32Array(HIDDEN), last = new Float32Array(HIDDEN);

  /**
   * The chance (0...1) that a window is the speakers'.
   *   bands   the spectrum, each band against the slow mean (dB / 20)
   *   hz      the pitch in the microphone (0: none)
   *   side    the SIDE numbers, as they come
   */
  return (bands: ArrayLike<number>, hz: number, side: ArrayLike<number>): number => {
    const first = maps[0];
    for (let b = 0; b < BANDS; b++) { first[2 * (b + PAD)] = bands[b]; first[2 * (b + PAD) + 1] = 0; }
    if (hz > 0) {
      for (let k = 1; k <= OVERTONES; k++) {
        const p = (Math.log(hz * k) - LN_LOW) * BANDS_PER_LN - 0.5, height = 1 / Math.sqrt(k);
        for (let b = Math.max(0, Math.ceil(p - 5)); b <= Math.min(BANDS - 1, p + 5); b++) {
          const v = height * Math.exp(-((b - p) ** 2) / (2 * COMB_WIDTH ** 2)), i = 2 * (b + PAD) + 1;
          if (v > first[i]) first[i] = v;
        }
      }
    }
    for (let l = 0; l < conv.length; l++) {
      const from = CHANNELS[l], to = CHANNELS[l + 1], x = maps[l], y = maps[l + 1];
      for (let b = 0; b < LENGTHS[l + 1]; b++) for (let c = 0; c < to; c++) y[(b + PAD) * to + c] = Math.max(0, dot(conv[l], c, x, 2 * b * from) + conv[l].b[c]);
    }
    const lastMap = maps[3], channels = CHANNELS[3], length = LENGTHS[3];
    for (let c = 0; c < channels; c++) for (let b = 0; b < length; b++) flat[c * length + b] = lastMap[(b + PAD) * channels + c];
    for (let i = 0; i < HIDDEN; i++) input[i] = all[i] = Math.max(0, dot(squeeze, i, flat) + squeeze.b[i]);
    for (let i = 0; i < SIDE; i++) input[HIDDEN + i] = all[2 * HIDDEN + i] = Math.max(-5, Math.min(5, (side[i] - mean[i]) / spread[i]));
    for (let i = 0; i < HIDDEN; i++) {
      const u = HIDDEN + i, n = 2 * HIDDEN + i;
      const reset = sigmoid(dot(gruIn, i, input) + gruIn.b[i] + dot(gruMemory, i, memory) + gruMemory.b[i]);
      const keep = sigmoid(dot(gruIn, u, input) + gruIn.b[u] + dot(gruMemory, u, memory) + gruMemory.b[u]);
      const fresh = Math.tanh(dot(gruIn, n, input) + gruIn.b[n] + reset * (dot(gruMemory, n, memory) + gruMemory.b[n]));
      next[i] = (1 - keep) * fresh + keep * memory[i];
    }
    memory.set(next);
    all.set(memory, HIDDEN);
    for (let i = 0; i < HIDDEN; i++) last[i] = Math.max(0, dot(out1, i, all) + out1.b[i]);
    return sigmoid(dot(out2, 0, last) + out2.b[0]);
  };
}

// ── The 12 numbers ──

const TAU_S = 20;            // s: how fast the tallies fade
const HOP_S = 0.03;          // s between two windows
const MIN_WINDOWS = 30;      // tallied before there are any numbers
const LAG_FROM_S = -0.10, LAG_TO_S = 0.60;
const BESIDE_FROM_S = 0.08, BESIDE_TO_S = 0.12;
// How much likelier a speaker's window is this near the recording than a singer's (a logarithm)
const NEARNESS: readonly (readonly [number, number])[] = [[3, 0.79], [6, 0.55], [10, 0.31], [15, 0], [20, -0.25], [30, -0.69], [45, -1.2], [60, -1.5]];
const FAR = -0.35;
const nearness = (cents: number) => NEARNESS.find(([upTo]) => cents < upTo)?.[1] ?? FAR;

/**
 * What the pitches so far say about the recording being in the microphone, in numbers for the network. They are
 * the ones it was trained with, in its order: to change one is to train it again.
 */
export function createEvidence({ stepS, tracks }: SongPitch) {
  const lags: number[] = [];
  for (let l = LAG_FROM_S; l <= LAG_TO_S + 1e-9; l += stepS) lags.push(l);
  const n = lags.length;
  const besideFrom = Math.round(BESIDE_FROM_S / stepS), besideTo = Math.round(BESIDE_TO_S / stepS);
  // per lag, faded: windows within 15, 10 and 60 cents of the recording there; of those after one within 15, the ones that are and are not
  const t15 = new Float64Array(n), t10 = new Float64Array(n), t60 = new Float64Array(n), stays = new Float64Array(n), leaves = new Float64Array(n);
  const off = new Float64Array(n); // this window's distance from the nearer track, cents
  const was = new Uint8Array(n);   // the window before was within 15
  const spans = [{ tau: 1, unknown: 3, sum: 0, count: 0 }, { tau: 5, unknown: 10, sum: 0, count: 0 }, { tau: TAU_S, unknown: 30, sum: 0, count: 0 }];
  let seen = 0, last = NaN, found = false, foundS = 0, best = 0, share = 0, farLevel = 0, farCount = 0;
  const numbers = new Float32Array(NUMBERS);

  return {
    numbers,
    state: () => ({ found, lag: Math.round(lags[best] * 1000) / 1000, share: Math.round(share * 100) / 100 }),
    /** A pitched window: song time (s), pitch in the chart's key (Hz), level. true: `numbers` are this window's; false: too early for any. */
    push(t: number, freq: number, volume: number): boolean {
      const cents = 1200 * Math.log2(freq), level = 20 * Math.log10(volume + 1e-5);
      for (let k = 0; k < n; k++) {
        const j = Math.round((t - lags[k]) / stepS);
        let nearest = Infinity;
        if (j >= 0) for (const track of tracks) {
          const d = j < track.length ? Math.abs(cents - track[j]) : Infinity;
          if (d < nearest) nearest = d; // (NaN, a rest, compares false)
        }
        off[k] = nearest;
      }
      // (a rewind or a seek: the song time jumps; the tallies fade as for a pause of that length, at most 5 s)
      const gap = Number.isNaN(last) ? 0 : Math.min(5, Math.abs(t - last));
      const follows = !Number.isNaN(last) && gap < 0.05;
      last = t;
      const dt = Math.max(gap, HOP_S), fade = Math.exp(-dt / TAU_S);
      const ready = seen >= MIN_WINDOWS;
      if (ready) {
        best = 0;
        for (let k = 1; k < n; k++) if (t15[k] > t15[best]) best = k;
        share = t15[best] / seen;
        let edge = 0;
        for (let d = besideFrom; d <= besideTo; d++) {
          if (best - d >= 0 && t15[best - d] > edge) edge = t15[best - d];
          if (best + d < n && t15[best + d] > edge) edge = t15[best + d];
        }
        const above = share - edge / seen;
        found = found ? share >= 0.2 && above >= 0.05 : share >= 0.3 && above >= 0.1;
        foundS = found ? Math.min(20, foundS + dt) : Math.max(0, foundS - dt);
        const distance = Math.min(off[best], off[Math.max(0, best - 1)], off[Math.min(n - 1, best + 1)]), near = nearness(distance);
        for (const s of spans) { const f = Math.exp(-dt / s.tau); s.sum = s.sum * f + near; s.count = s.count * f + 1; }
        const any = Math.max(t60[best], 1);
        numbers.set([
          share, t15[best] / any, t10[best] / any, above, near,
          ...spans.map(s => s.sum / (s.count + s.unknown)),
          (stays[best] + 5) / (stays[best] + leaves[best] + 10),
          farCount > 3 ? Math.max(-25, Math.min(25, level - farLevel / farCount)) : 0, // louder than the windows that are not the recording's
          foundS, distance < 60 ? 1 : 0,
        ]);
        if (distance >= 60) { farLevel = farLevel * fade + level; farCount = farCount * fade + 1; }
      }
      for (let k = 0; k < n; k++) {
        const near15 = off[k] < 15 ? 1 : 0;
        t15[k] = t15[k] * fade + near15;
        t10[k] = t10[k] * fade + (off[k] < 10 ? 1 : 0);
        t60[k] = t60[k] * fade + (off[k] < 60 ? 1 : 0);
        stays[k] = stays[k] * fade + (follows && was[k] && near15 ? 1 : 0);
        leaves[k] = leaves[k] * fade + (follows && was[k] && !near15 ? 1 : 0);
        was[k] = near15;
      }
      seen = seen * fade + 1;
      return ready;
    },
  };
}

// ── For one microphone and one song ──

const LEVEL_FADE = 1 - Math.exp(-HOP_S / 10); // the slow mean follows within 10 s
const QUIETEST_DB = -95;

/** The network for one microphone and one song, in place of recordingVoice.ts's rule. It wants the sound (pushAudio) and every window, without a pitch too. */
export function createSpeakerNet(weights: SpeakerNetWeights, pitch: SongPitch): RecordingVoice {
  const run = createSpeakerNetRun(weights);
  const evidence = createEvidence(pitch);
  const mic = createMicBands();
  const bands = new Float32Array(BANDS), side = new Float32Array(SIDE);
  let slow = NaN, windows = 0, dropped = 0;
  return {
    pushAudio: mic.push,
    push(t, freq, { freq: hz, volume, pos } = { freq, volume: 0 }) {
      const sung = freq > 0 && Number.isFinite(t);
      if (sung) windows++;
      const known = sung && evidence.push(t, freq, volume);
      const spectrum = pos === undefined ? null : mic.at(pos);
      if (!spectrum) return false;
      let level = 0;
      for (let b = 0; b < BANDS; b++) { bands[b] = Math.max(QUIETEST_DB, spectrum[b] / 2 - 110); level += bands[b] / BANDS; }
      slow = Number.isNaN(slow) ? level : slow + LEVEL_FADE * (level - slow);
      for (let b = 0; b < BANDS; b++) bands[b] = (bands[b] - slow) / 20;
      side.fill(0);
      if (sung) {
        if (known) { side.set(evidence.numbers); side[NUMBERS] = 1; }
        side[NUMBERS + 1] = 1;
        side[NUMBERS + 2] = Math.log2(hz / 220);
      }
      side[NUMBERS + 3] = (slow + 75) / 15;
      side[NUMBERS + 4] = (level - slow) / 15;
      const speakers = run(bands, sung ? hz : 0, side) > SPEAKERS_FROM && sung;
      if (speakers) dropped++;
      return speakers;
    },
    state: () => ({ ...evidence.state(), windows, dropped, net: true }),
  };
}

/** What tells the speakers from a singer in a microphone: the network where the page has one, else the rule */
export const createSpeakerFilter = (pitch: SongPitch, weights: SpeakerNetWeights | null): RecordingVoice => (weights ? createSpeakerNet(weights, pitch) : createRecordingVoice(pitch));

let loading: Promise<SpeakerNetWeights | null> | null = null;
/** The network's weights, fetched once a page; null (and asked again the next time) where they could not be had */
export function loadSpeakerNet(fetcher: (url: string) => Promise<Response> = fetch): Promise<SpeakerNetWeights | null> {
  return loading ??= fetcher(weightsUrl)
    .then(async res => (res.ok ? decodeSpeakerNet(await res.arrayBuffer()) : null), () => null)
    .catch(() => null)
    .then((weights) => { if (!weights) loading = null; return weights; });
}
