/**
 * autotune.ts — a singer's voice on the host's speakers pulled to the note the
 * chart has there (the "Autotune" switch next to the echo; AutotuneWorklet.ts
 * runs it, voiceMixer.ts puts it into the singer's chain). Only what the
 * speakers play is changed: the score, the highway and the recordings take the
 * microphone before it.
 *
 * The voice is late enough on the speakers, so this adds as little as it can:
 *
 *   - createPeriodTracker: the voice's period, from how well the last ~35 ms
 *     match themselves a period earlier (McLeod's normalised difference).
 *   - pickTarget: which note. The chart's, in whatever octave is nearest to the
 *     voice; around a change of note the one the singer is closer to, since
 *     nobody changes on the tick. A voice far from it (a harmony) goes to the
 *     nearest semitone. No chart note there, rap or freestyle: left alone.
 *   - createTuner: the voice read a little faster or slower than it comes in,
 *     which moves its pitch. When the reading runs into the newest sound, or
 *     falls a period behind it, it jumps by exactly one period, crossfaded: the
 *     wave is the same there. So the voice is held back by less than one of its
 *     own periods (2 to 10 ms), where a general pitch shifter (keyShift.ts)
 *     works on whole windows of sound.
 */
import type { LyricTrack, TimedLyrics } from './LyricsParser';

/** A note to sing, in seconds of the song. midi null: rap or freestyle, no pitch to hold */
export interface TuneNote {
  start: number;
  end: number;
  midi: number | null;
}

/** Where the song is, for the worklet: `song` seconds in at the context's time `at` */
export interface TuneClock {
  song: number;
  at: number;
  /** song seconds a second (0: paused) */
  rate: number;
  /** semitones the song plays above its chart (the Key slider) */
  key: number;
  /** how long after the music left the page this voice comes back to it, s */
  late: number;
}

export type AutotuneRequest =
  | { type: 'notes'; notes: readonly TuneNote[] }
  | ({ type: 'clock' } & TuneClock)
  | { type: 'glide'; seconds: number }
  /** out of the chain for good: the worklet stops */
  | { type: 'end' };

/** Ten times a second: how far the voice is moved (cents) and how long it is held back */
export interface AutotuneMessage { type: 'tune'; cents: number; delayMs: number }

/** The chart's C4 (tone 0) as a MIDI note */
const CHART_C4 = 60;

/** A part's notes in seconds of the song */
export function tuneNotes({ lyricLines, bpm, gap }: Pick<TimedLyrics, 'lyricLines' | 'bpm' | 'gap'>): TuneNote[] {
  const tick = 60 / bpm;
  const notes: TuneNote[] = [];
  for (const line of lyricLines) for (const n of line) {
    if (n.isBreak || !(n.length > 0)) continue;
    const start = gap / 1000 + n.start * tick;
    notes.push({ start, end: start + n.length * tick, midi: n.isRap || n.isFreestyle ? null : CHART_C4 + n.tone });
  }
  return notes.sort((a, b) => a.start - b.start);
}

const made = new WeakMap<LyricTrack['lyricLines'], { bpm: number; gap: number; notes: TuneNote[] }>();
/** The same, made once for a part and its timing (the host's timing fix moves the gap in place): the same array while nothing changed */
export function tuneNotesOf({ bpm, gap }: Pick<TimedLyrics, 'bpm' | 'gap'>, { lyricLines }: Pick<LyricTrack, 'lyricLines'>): TuneNote[] {
  const kept = made.get(lyricLines);
  if (kept && kept.bpm === bpm && kept.gap === gap) return kept.notes;
  const notes = tuneNotes({ lyricLines, bpm, gap });
  made.set(lyricLines, { bpm, gap, notes });
  return notes;
}

const REACH_S = 0.15;          // a singer is this early or late on a note
const HOLD_ON_S = 0.5;         // the last note counts this long after its end, until the next (held longer than the chart says)
const OFF_TIME_COST = 6;       // semitones a second outside its time a note must be closer by to win
/** Further than this from the chart's note a voice sings another one (a harmony): to the nearest semitone */
export const MAX_PULL = 2.5;

/** `x` semitones folded into the octave around 0: −6 to 6 */
const fold = (x: number) => x - 12 * Math.round(x / 12);

/**
 * How many semitones a voice at `midi` has to move at `t` (seconds of the
 * song, when it was sung), or null to leave it alone. `from`: where in the
 * notes to start looking (the last answer's index), as the song goes forward.
 */
export function pickTarget(notes: readonly TuneNote[], t: number, midi: number, from = 0): { move: number | null; index: number } {
  let i = Math.min(Math.max(0, from), Math.max(0, notes.length - 1));
  while (i > 0 && notes[i].start > t - REACH_S - HOLD_ON_S) i--;       // the song went back
  while (i < notes.length && notes[i].end + HOLD_ON_S < t) i++;
  const index = i;
  let best: number | null = null, cost = Infinity, last: TuneNote | null = null;
  const consider = (n: TuneNote, outside: number) => {
    // (a rap note asks for nothing: as good as sung on pitch)
    const move = n.midi === null ? null : fold(n.midi - midi);
    const c = Math.abs(move ?? 0) + outside * OFF_TIME_COST;
    if (c < cost) { cost = c; best = move; }
  };
  for (; i < notes.length && notes[i].start - REACH_S <= t; i++) {
    const n = notes[i];
    if (n.end + REACH_S >= t) consider(n, Math.max(0, n.start - t, t - n.end));
    else last = n;
  }
  if (cost === Infinity && last) consider(last, 0);
  if (cost === Infinity || best === null) return { move: null, index };
  return { move: Math.abs(best) <= MAX_PULL ? best : Math.round(midi) - midi, index };
}

const F_MIN = 70, F_MAX = 1000;  // Hz: sung pitches
const LOW_RATE = 12_000;         // the search runs at about this rate
const WINDOW_S = 0.021;
const HOP_S = 0.0053;
const CLEAR = 0.8;               // a voice matches itself this well a period on (a consonant, a breath does not)
const KEY_PEAK = 0.9;            // the first peak this close to the best one is the period, not two of them
const QUIET = 1e-4;              // RMS below which there is nothing to follow

/** The voice's period in samples (0: no pitch), looked up every HOP_S. `push` takes the samples as they come and says when it looked */
export function createPeriodTracker(rate: number) {
  const step = Math.max(1, Math.round(rate / LOW_RATE));
  const low = rate / step;
  const minLag = Math.floor(low / F_MAX), maxLag = Math.ceil(low / F_MIN);
  const W = Math.round(WINDOW_S * low), N = W + maxLag + 2;
  const FULL_W = Math.round(0.0107 * rate);
  const full = new Float32Array(4096);        // the last samples as they came (a power of two)
  const mask = full.length - 1;
  const x = new Float32Array(N), nsdf = new Float32Array(maxLag + 2);
  const hop = Math.round(HOP_S * rate);
  let at = 0, since = 0, period = 0;

  const look = () => {
    // the newest N at the low rate, averaged down (the mixer took out everything above 9 kHz, and a voice's pitch sits low)
    let energy = 0;
    for (let i = 0; i < N; i++) {
      let s = 0;
      const end = at - (N - 1 - i) * step;
      for (let k = 0; k < step; k++) s += full[(end - 1 - k) & mask];
      x[i] = s / step;
      energy += x[i] * x[i];
    }
    if (Math.sqrt(energy / N) < QUIET) return 0;
    let top = 0;
    // (the energy of the window `lag` back slides along with the lag)
    let now = 0, back = 0;
    for (let i = N - W; i < N; i++) { now += x[i] * x[i]; const b = x[i - minLag + 1]; back += b * b; }
    for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
      let ac = 0;
      for (let i = N - W; i < N; i++) ac += x[i] * x[i - lag];
      nsdf[lag] = now + back > 0 ? 2 * ac / (now + back) : 0;
      if (lag <= maxLag) back += x[N - W - lag - 1] ** 2 - x[N - 1 - lag] ** 2;
    }
    const isPeak = (l: number) => nsdf[l] > nsdf[l - 1] && nsdf[l] >= nsdf[l + 1];
    for (let l = minLag; l <= maxLag; l++) if (isPeak(l) && nsdf[l] > top) top = nsdf[l];
    if (top < CLEAR) return 0;
    let lag = minLag;
    while (!(isPeak(lag) && nsdf[lag] >= KEY_PEAK * top)) lag++;
    // ...and at the full rate around it, to a fraction of a sample
    const mid = lag * step;
    const score = (p: number) => {
      let ac = 0, m = 0;
      for (let i = 1; i <= FULL_W; i++) { const a = full[(at - i) & mask], b = full[(at - i - p) & mask]; ac += a * b; m += a * a + b * b; }
      return m > 0 ? 2 * ac / m : 0;
    };
    let bestP = mid, best = -Infinity;
    for (let p = mid - step; p <= mid + step; p++) { const s = score(p); if (s > best) { best = s; bestP = p; } }
    const a = score(bestP - 1), c = score(bestP + 1), den = a - 2 * best + c;
    return bestP + (den < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / den)) : 0);
  };

  return {
    /** Takes n samples of the voice; true when it looked anew */
    push(samples: Float32Array): boolean {
      for (let i = 0; i < samples.length; i++) full[at++ & mask] = samples[i];
      since += samples.length;
      if (since < hop) return false;
      since = 0;
      period = look();
      return true;
    },
    get period() { return period; },
  };
}

/** How fast the voice is brought to its note (time constant, s): vibrato and slides stay, what is held is in tune */
export const NATURAL_GLIDE_S = 0.05;
const LET_GO_S = 0.03;
const NEAREST = 8;               // samples the reading stays behind the newest: what the interpolation needs, and some
const FADE_MAX_S = 0.008;

/** The voice in, the voice in tune out, block by block (`semitones`: how far a voice at that pitch has to move, null: leave it) */
export function createTuner(rate: number, { glide = NATURAL_GLIDE_S }: { glide?: number } = {}) {
  const tracker = createPeriodTracker(rate);
  const ring = new Float32Array(8192);
  const mask = ring.length - 1;
  let w = 0;                     // samples written
  let r = -NEAREST;              // where the voice is read
  let from = 0, fade = 0, fadeLen = 0; // while a jump is crossfaded: where it is read as well, and how much is left
  let move = 0, voiced = false, want: number | null = null;

  const at = (pos: number) => {
    // four points, Hermite
    const i = Math.floor(pos), f = pos - i;
    const a = ring[(i - 1) & mask], b = ring[i & mask], c = ring[(i + 1) & mask], d = ring[(i + 2) & mask];
    const c1 = 0.5 * (c - a), c2 = a - 2.5 * b + 2 * c - 0.5 * d, c3 = 0.5 * (d - a) + 1.5 * (b - c);
    return ((c3 * f + c2) * f + c1) * f + b;
  };
  /** The distance near one period at which the wave around `pos` repeats best */
  const matching = (pos: number, period: number, direction: 1 | -1) => {
    const p0 = Math.round(period), spread = Math.max(2, Math.round(period * 0.04)), n = Math.min(320, p0);
    const i0 = Math.floor(pos);
    let best = p0, top = -Infinity;
    for (let p = p0 - spread; p <= p0 + spread; p++) {
      let ac = 0, m = 0;
      for (let k = 0; k < n; k += 2) {
        const a = ring[(i0 - k) & mask], b = ring[(i0 + direction * p - k) & mask];
        ac += a * b; m += a * a + b * b;
      }
      const s = m > 0 ? 2 * ac / m : 0;
      if (s > top) { top = s; best = p; }
    }
    return best;
  };

  return {
    process(x: Float32Array, out: Float32Array, semitones: (midi: number) => number | null) {
      const n = x.length;
      for (let i = 0; i < n; i++) ring[(w + i) & mask] = x[i];
      if (tracker.push(x)) {
        const p = tracker.period;
        want = p > 0 ? semitones(69 + 12 * Math.log2(rate / p / 440)) : null;
        // a voice that starts is on its note at once: nothing before it to slide from
        if (p > 0 && !voiced && want !== null) move = want;
        voiced = p > 0;
      }
      const tau = want === null ? LET_GO_S : glide;
      const k = tau > 0 ? 1 - Math.exp(-n / (tau * rate)) : 1;
      move += ((want ?? 0) - move) * k;
      if (want === null && Math.abs(move) < 0.01) move = 0;
      const speed = 2 ** (move / 12);
      const period = tracker.period;
      for (let i = 0; i < n; i++) {
        const newest = w + i;
        const behind = newest - r;
        if (fade === 0) {
          // (the crossfade's length, and what the reading gains on the newest sample meanwhile)
          const len = Math.min(period || FADE_MAX_S * rate, FADE_MAX_S * rate) | 0;
          const least = NEAREST + Math.max(0, speed - 1) * len;
          if (speed > 1 && behind <= least) {
            const p = matching(r, period || len, -1);
            from = r; r -= p; fade = fadeLen = len;
          } else if (speed < 1 && period > 0 && behind >= NEAREST + 1 + period * 1.04) {
            const p = matching(r, period, 1);
            if (behind - p >= NEAREST) { from = r; r += p; fade = fadeLen = len; }
          }
        }
        let y = at(r);
        if (fade > 0) {
          const g = 0.5 - 0.5 * Math.cos(Math.PI * fade / fadeLen); // 1 → 0: what it was read from
          y += (at(from) - y) * g;
          from += speed;
          fade--;
        }
        out[i] = y;
        r += speed;
      }
      w += n;
    },
    /** how the voice is moved now, semitones */
    get move() { return move; },
    /** how far it is held back now, s */
    get delay() { return (w - r) / rate; },
    setGlide(seconds: number) { glide = Math.max(0, seconds); },
  };
}
