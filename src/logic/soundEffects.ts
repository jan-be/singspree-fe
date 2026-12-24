/**
 * The second screen's sound effects (SoundBoard.tsx): applause, a drum roll
 * and the like, played on the party's speakers by the host's page.
 *
 * They are made here, sample by sample, not loaded: no files to fetch or to
 * license, and they sound the same in every browser. renderEffect is the
 * recipe (plain numbers, the same ones every time), createSoundBoard plays
 * it through the page's AudioContext: into the music's mix, so whatever is
 * measured against the music (the voices' feedback guard, voiceMixer.ts)
 * knows them as part of it.
 */

export const SOUND_EFFECTS = ['applause', 'drumRoll', 'fanfare', 'rimshot', 'airHorn', 'trombone'] as const;
export type SoundEffect = typeof SOUND_EFFECTS[number];

/** The loudest sample of a rendered effect: room for a second one on top, and for the music under it */
export const EFFECT_PEAK = 0.8;

const TAU = 2 * Math.PI;

/** Random numbers in 0..1, the same row for the same seed (mulberry32) */
function randomFrom(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What an effect is drawn on: its samples, their rate, and its random numbers */
interface Sheet {
  out: Float32Array<ArrayBuffer>;
  rate: number;
  random: () => number;
}

/**
 * A burst of noise that dies away, through a resonator at `freq` (width ~ freq / q): a clap, a snare, a cymbal
 * (`high`: only what lies above, for the hiss of one).
 */
function burst({ out, rate, random }: Sheet, at: number, { gain, decay, freq, q, high = false }: { gain: number; decay: number; freq: number; q: number; high?: boolean }) {
  const from = Math.round(at * rate);
  const n = Math.min(out.length - from, Math.ceil(decay * 7 * rate));
  const w = TAU * Math.min(freq, rate * 0.45) / rate;
  const alpha = Math.sin(w) / (2 * q), cos = Math.cos(w), a0 = 1 + alpha;
  // (the cookbook's biquads: a band-pass, or a high-pass)
  const b0 = (high ? (1 + cos) / 2 : alpha) / a0, b1 = (high ? -(1 + cos) : 0) / a0, b2 = (high ? (1 + cos) / 2 : -alpha) / a0;
  const a1 = (-2 * cos) / a0, a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < n; i++) {
    const x = (random() * 2 - 1) * Math.exp(-i / (decay * rate));
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    if (from + i >= 0) out[from + i] += y * gain;
  }
}

/** A drum's skin: a sine that falls to its pitch and dies away */
function thump({ out, rate }: Sheet, at: number, { gain, decay, freq, drop = 0.6 }: { gain: number; decay: number; freq: number; drop?: number }) {
  const from = Math.round(at * rate);
  const n = Math.min(out.length - from, Math.ceil(decay * 7 * rate));
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    phase += (TAU * freq * (1 + drop * Math.exp(-t / 0.02))) / rate;
    out[from + i] += Math.sin(phase) * Math.exp(-t / decay) * gain;
  }
}

/**
 * A blown note: a row of overtones that gets brighter as it is blown harder.
 * `pitch(t)` and `bright(t)` (0..1) by the seconds since it began.
 */
function blow({ out, rate }: Sheet, at: number, length: number, { gain, pitch, bright, attack = 0.03, release = 0.08 }: {
  gain: number; pitch: (t: number) => number; bright: (t: number) => number; attack?: number; release?: number;
}) {
  const from = Math.round(at * rate);
  const n = Math.min(out.length - from, Math.ceil(length * rate));
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const f = pitch(t);
    phase += (TAU * f) / rate;
    const falloff = 0.35 + 0.55 * bright(t); // each overtone this much of the one before
    let y = 0, a = 1;
    for (let h = 1; h <= 18 && f * h < rate * 0.45; h++) { y += Math.sin(phase * h) * a; a *= falloff; }
    const env = Math.min(1, t / attack) * Math.min(1, Math.max(0, length - t) / release);
    out[from + i] += y * (1 - falloff) * env * gain;
  }
}

/** A cymbal: bright noise, some of it ringing on */
const crash = (s: Sheet, at: number, gain: number, decay = 0.45) => {
  burst(s, at, { gain, decay, freq: 5200, q: 0.7, high: true });
  burst(s, at, { gain: gain * 1.6, decay: decay * 0.7, freq: 3400, q: 2 });
};
const snare = (s: Sheet, at: number, gain: number) => {
  burst(s, at, { gain, decay: 0.035, freq: 1800, q: 0.6, high: true });
  thump(s, at, { gain: gain * 0.5, decay: 0.03, freq: 190, drop: 0.3 });
};

/** The room it is played in: a few echoes too close to tell apart */
function room({ out, rate }: Sheet, amount: number) {
  for (const [delay, back] of [[0.0297, 0.55], [0.0371, 0.5], [0.0431, 0.45]]) {
    const d = Math.round(delay * rate);
    for (let i = d; i < out.length; i++) out[i] += out[i - d] * back * amount;
  }
}

const RECIPES: Record<SoundEffect, { seconds: number; draw: (s: Sheet) => void }> = {
  // Some forty people, each clapping at a pace and with hands of their own
  applause: {
    seconds: 5,
    draw: s => {
      for (let person = 0; person < 42; person++) {
        const every = 0.19 + s.random() * 0.1;
        const freq = 850 + s.random() * 1500;
        const near = 0.25 + s.random() * s.random() * 0.9;
        const until = 2.9 + s.random() * 1.7;
        for (let t = s.random() * 0.45; t < until; t += every * (0.88 + s.random() * 0.24)) {
          const fade = Math.min(1, (until - t) / 0.8);
          burst(s, t, { gain: near * (0.5 + 0.5 * fade) * (0.7 + s.random() * 0.6), decay: 0.006 + s.random() * 0.006, freq, q: 1.3 });
        }
      }
      room(s, 0.6);
    },
  },
  drumRoll: {
    seconds: 4,
    draw: s => {
      for (let t = 0; t < 2.6; t += 0.041 + s.random() * 0.006) {
        const up = t / 2.6;
        snare(s, t, 0.12 + 0.5 * up * up + s.random() * 0.05);
      }
      thump(s, 2.7, { gain: 1, decay: 0.16, freq: 62 });
      snare(s, 2.7, 0.8);
      crash(s, 2.7, 0.55, 0.4);
    },
  },
  // Ta ta-ta taaa, the last one a chord
  fanfare: {
    seconds: 2.7,
    draw: s => {
      const note = (at: number, length: number, freq: number, gain = 0.5) => blow(s, at, length, {
        gain, pitch: t => freq * (1 - 0.03 * Math.exp(-t / 0.02)) * (1 + 0.004 * Math.sin(TAU * 5.5 * t) * Math.min(1, t / 0.4)), bright: t => 0.35 + 0.5 * Math.min(1, t / 0.06),
      });
      const G4 = 392, C5 = 523.25, E5 = 659.25, G5 = 783.99;
      note(0, 0.26, G4);
      note(0.32, 0.12, G4);
      note(0.48, 0.12, G4);
      note(0.64, 0.24, C5);
      note(0.92, 0.24, E5);
      for (const f of [C5, E5, G5]) note(1.2, 1.2, f, 0.36);
      room(s, 0.35);
    },
  },
  // Ba-dum tss
  rimshot: {
    seconds: 2.2,
    draw: s => {
      snare(s, 0, 0.55);
      thump(s, 0, { gain: 0.7, decay: 0.09, freq: 165 });
      thump(s, 0.19, { gain: 0.9, decay: 0.13, freq: 98 });
      thump(s, 0.58, { gain: 0.8, decay: 0.12, freq: 60 });
      crash(s, 0.58, 0.6, 0.35);
    },
  },
  airHorn: {
    seconds: 1.9,
    draw: s => {
      const blast = (at: number, length: number) => {
        for (const f of [466, 469.5, 587]) {
          blow(s, at, length, { gain: 0.4, pitch: t => f * (1 - 0.12 * Math.exp(-t / 0.018)), bright: () => 0.95, attack: 0.008, release: 0.05 });
        }
      };
      blast(0, 0.16);
      blast(0.24, 0.16);
      blast(0.48, 1.2);
    },
  },
  // Four notes down, the last one long and sorry for itself
  trombone: {
    seconds: 3.4,
    draw: s => {
      const wah = (at: number, length: number, freq: number, shake: number) => blow(s, at, length, {
        gain: 0.7, attack: 0.05, release: 0.14,
        pitch: t => freq * (1 - 0.02 * (t / length)) * (1 + shake * Math.sin(TAU * 5 * t) * Math.min(1, t / 0.3)),
        bright: t => 0.2 + 0.6 * Math.sin(Math.PI * Math.min(1, t / Math.min(length, 0.5))) + (shake ? 0.15 * Math.sin(TAU * 5 * t) : 0),
      });
      wah(0, 0.42, 233.08, 0);
      wah(0.48, 0.42, 220, 0);
      wah(0.96, 0.42, 207.65, 0);
      wah(1.44, 1.7, 196, 0.025);
      room(s, 0.3);
    },
  },
};

/** An effect's samples (mono), its loudest one at EFFECT_PEAK, silent at its end */
export function renderEffect(name: SoundEffect, rate: number): Float32Array<ArrayBuffer> {
  const { seconds, draw } = RECIPES[name];
  const out = new Float32Array(Math.ceil(seconds * rate));
  draw({ out, rate, random: randomFrom(SOUND_EFFECTS.indexOf(name) + 1) });
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const gain = peak > 0 ? EFFECT_PEAK / peak : 0;
  const fade = Math.min(out.length, Math.round(0.15 * rate));
  for (let i = 0; i < out.length; i++) out[i] *= gain * Math.min(1, (out.length - 1 - i) / fade);
  return out;
}

export interface SoundBoardPlayer {
  /** Plays it at `level` (0..1), over whatever still sounds; returns how long it takes, s (0: it could not) */
  play(name: SoundEffect, level: number): number;
}

/** pageAudio: the page's AudioContext and its music's mix, made on demand (PartyPage); null without Web Audio */
export function createSoundBoard(pageAudio: () => { ctx: AudioContext; music: AudioNode } | null): SoundBoardPlayer {
  const made = new Map<SoundEffect, AudioBuffer>();
  let of: AudioContext | null = null;
  let limiter: DynamicsCompressorNode | null = null;
  return {
    play(name, level) {
      const audio = pageAudio();
      if (!audio || !(level > 0)) return 0;
      const { ctx, music } = audio;
      if (of !== ctx || !limiter) { // (the page's context was made anew)
        of = ctx;
        made.clear();
        // several at once stay below full scale
        limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -4;
        limiter.knee.value = 0;
        limiter.ratio.value = 20;
        limiter.attack.value = 0.002;
        limiter.release.value = 0.1;
        limiter.connect(music);
      }
      let buffer = made.get(name);
      if (!buffer) {
        const samples = renderEffect(name, ctx.sampleRate);
        buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
        buffer.copyToChannel(samples, 0);
        made.set(name, buffer);
      }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buffer;
      gain.gain.value = level;
      source.connect(gain);
      gain.connect(limiter);
      source.onended = () => { source.disconnect(); gain.disconnect(); };
      source.start();
      return buffer.duration;
    },
  };
}
