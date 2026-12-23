// soundBridge.ts — carries a sound from one AudioContext into another that
// plays on another device (vocalsOutput.ts). The arithmetic of it; the two
// worklet processors around it are SoundBridgeWorklet.ts.
//
// Two devices are two clocks. The speakers and the headphones of one PC ran
// 0.017 % apart (measured 2026-12-23): 10 ms a minute. A MediaStream between
// the two contexts evens that out by dropping a chunk whenever its buffer has
// run full or empty, which was a click in the vocals about once a minute. So
// the samples are handed over as they are and read at the speed they come in:
// the reader keeps BRIDGE_S of sound waiting and plays a hair faster or slower
// as that grows or shrinks, by far less than anyone hears as pitch.

/** s of sound kept waiting: how much later it leaves the bridge than it went in. Generous: what is played is a file, which can start that much earlier */
export const BRIDGE_S = 0.1;
/** Frames handed over at a time (two of the audio thread's quanta) */
export const BRIDGE_BLOCK = 256;

const TAPS = 16;            // samples each output sample is made of
const PHASES = 256;         // positions between two samples the filter is worked out for (the rest: between those two)
const SETTLE_S = 5;         // a surplus is worked off over about this long
const AVERAGE_S = 1;        // what is waiting goes up and down with every block: its average counts
const MAX_BEND = 0.003;     // at most this much faster or slower (5 cents)
const LOST_S = 0.08;        // further off than this (a context that slept): straight to the right place
const FADE_S = 0.01;        // in from silence

/** The filter: a windowed sinc per phase, each with a sum of 1 */
const FILTER = (() => {
  const table = new Float32Array((PHASES + 1) * TAPS);
  for (let p = 0; p <= PHASES; p++) {
    let sum = 0;
    for (let k = 0; k < TAPS; k++) {
      const x = k - (TAPS / 2 - 1) - p / PHASES; // from the wanted moment to this sample
      const w = 0.42 + 0.5 * Math.cos((2 * Math.PI * x) / TAPS) + 0.08 * Math.cos((4 * Math.PI * x) / TAPS); // Blackman
      const v = (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * (Math.abs(x) < TAPS / 2 ? w : 0);
      table[p * TAPS + k] = v;
      sum += v;
    }
    for (let k = 0; k < TAPS; k++) table[p * TAPS + k] /= sum;
  }
  return table;
})();

/** The reading end: blocks in as they arrive, sound out at the other device's pace */
export class BridgeReader {
  /** frames the reader has begun anew (nothing left to play, or far off): 0 in a sound bridge */
  restarts = 0;
  private readonly size = 1 << 16;
  private readonly rings = [new Float32Array(this.size), new Float32Array(this.size)];
  private written = 0;        // frames that came in, ever
  private at = 0;             // where the reader is, in the same count (between two frames)
  private playing = false;
  private average = 0;        // frames waiting, on average
  private level = 0;          // the fade in
  private readonly target: number;

  constructor(private readonly rate: number) {
    this.target = Math.round(BRIDGE_S * rate);
  }

  /** Frames waiting now, on average */
  get waiting() { return this.average; }

  push(left: Float32Array, right: Float32Array) {
    const mask = this.size - 1;
    for (let i = 0; i < left.length; i++) {
      this.rings[0][(this.written + i) & mask] = left[i];
      this.rings[1][(this.written + i) & mask] = right[i];
    }
    this.written += left.length;
  }

  private begin() {
    this.at = this.written - this.target;
    this.average = this.target;
    this.level = 0;
    this.playing = true;
  }

  /** The next frames, into `left` and `right`; silence until enough is waiting */
  pull(left: Float32Array, right: Float32Array) {
    const n = left.length;
    if (!this.playing) {
      if (this.written < this.target + TAPS) { left.fill(0); right.fill(0); return; }
      this.begin();
    }
    let waiting = this.written - this.at;
    // (what is played next must be there, with the filter's far half)
    if (waiting < n * (1 + MAX_BEND) + TAPS) {
      // run dry: the other side stopped, or came late. Silence until the usual amount is waiting again
      this.playing = false;
      this.written = 0;
      this.restarts++;
      left.fill(0);
      right.fill(0);
      return;
    }
    if (waiting - this.target > LOST_S * this.rate) {
      this.begin();
      this.restarts++;
      waiting = this.target;
    }
    this.average += (waiting - this.average) * Math.min(1, n / (AVERAGE_S * this.rate));
    const bend = (this.average - this.target) / (SETTLE_S * this.rate);
    const step = 1 + Math.max(-MAX_BEND, Math.min(MAX_BEND, bend));
    const mask = this.size - 1;
    const [ringL, ringR] = this.rings;
    const rise = 1 / (FADE_S * this.rate);
    for (let i = 0; i < n; i++) {
      const whole = Math.floor(this.at);
      const phase = (this.at - whole) * PHASES;
      const p = Math.floor(phase);
      const between = phase - p;
      const row = p * TAPS;
      let l = 0, r = 0;
      for (let k = 0; k < TAPS; k++) {
        const w = FILTER[row + k] + between * (FILTER[row + TAPS + k] - FILTER[row + k]);
        const j = (whole + k - (TAPS / 2 - 1)) & mask;
        l += w * ringL[j];
        r += w * ringR[j];
      }
      if (this.level < 1) this.level = Math.min(1, this.level + rise);
      left[i] = l * this.level;
      right[i] = r * this.level;
      this.at += step;
    }
  }
}

/** What a processor hears from the page: its end of the channel between the two */
export interface BridgePort { port: MessagePort }
/** A block on its way: the left samples, then the right ones */
export type BridgeBlock = Float32Array<ArrayBuffer>;
/** What the reading end tells the page, once a second */
export interface BridgeReport { waitingMs: number; restarts: number }
