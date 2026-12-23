// keyShift.ts — the stems in another key (the Key slider, songKey.ts): the
// page's mix on its way to the speakers, through a pitch shifter while the
// song is moved and straight through while it is not.
//
// The shifter is Signalsmith Stretch (the library behind the SpectralShift
// plugin that singspree-fe issue #9 points to), run as an AudioWorklet
// (KeyShiftWorklet.ts): it moves the pitch and keeps the tempo, on a live
// signal, for the price of a fixed delay (`latency`, about a seventh of a
// second). The page plays its stems that much earlier while they are moved
// (PartyPage stemLead), so the music still meets the picture and the lyrics.
//
// Each path has two ways from its inputs to the output, both always wired:
//
//   inputs ─► direct ──────────────► output     (the recording's key)
//   inputs ─► shifter ─► moved ────► output     (any other)
//
// and a change of key between the recording's and another is a short fade from
// one to the other (a cut clicks). At the recording's key the shifter is told
// to idle: it then reads silence, which costs next to nothing. Nothing of it
// is loaded before the first song is moved: the module (a quarter of a
// megabyte) and its worklet come with the first move of the slider.
//
// A path can keep the formants in place (the vocals: a voice two semitones up
// should still sound like the same throat, not a smaller one), which is the
// library's own formant compensation.

import keyShiftWorkletUrl from './KeyShiftWorklet.ts?worker&url';
import type { StretchNode } from 'signalsmith-stretch';
import { isFireTv } from './outputLead';

const FADE = 0.03;          // s: from the direct way to the moved one and back
const LOAD_TIMEOUT_MS = 10_000;
// The library's own default sizes (its presetDefault), with the work spread
// over the blocks between two steps: one big step every 30 ms is a spike an
// audio thread on a TV stick may not get through in time
const CONFIG = { blockMs: 120, intervalMs: 30, splitComputation: true };

/** A way through the shifter: what plays into it, whether its formants stay where they were, and what it plays into */
export interface KeyShiftPath {
  inputs: AudioNode[];
  formants: boolean;
  output: AudioNode;
}

/** The page's two stems, and where each goes on to in its key (vocalsOutput.ts: they need not play on the same device) */
export interface KeyShiftStems {
  karaoke: AudioNode;
  vocals: AudioNode;
  karaokeOut: AudioNode;
  vocalsOut: AudioNode;
}

/**
 * The page's two stems as paths: the vocals on their own, formants kept, and
 * the instrumental beside them (instruments have no throat to keep). Two
 * shifters with the same delay, so the stems stay together. Measured on a
 * desktop (Chrome, 48 kHz stereo, a real song's stems): 2.8 % of one core for
 * the two, 1.4 % for one, 0.4 % once loaded and idle.
 *
 * `light`: both stems through one shifter, formants moving with the pitch as
 * on a karaoke machine. A Fire TV stick's cores are an order of magnitude
 * slower and already busy with the video (not measured on one). Both come
 * out as one sound then (karaokeOut), whose vocals have no output of their own.
 */
export const keyShiftPaths = ({ karaoke, vocals, karaokeOut, vocalsOut }: KeyShiftStems, light = isFireTv()): KeyShiftPath[] => (light
  ? [{ inputs: [vocals, karaoke], formants: false, output: karaokeOut }]
  : [{ inputs: [vocals], formants: true, output: vocalsOut }, { inputs: [karaoke], formants: false, output: karaokeOut }]);

/** 'off': the recording's key; 'loading': the shifter is on its way; 'on': moved; 'failed': this browser cannot */
export type KeyShiftState = 'off' | 'loading' | 'on' | 'failed';

export interface KeyShift {
  /** Asks for a key (semitones; 0: the recording's). The first other key loads the shifter, and the sound follows once it is in. */
  set(key: number): void;
  /** the key the sound has now (0 while the shifter loads, or where there is none) */
  readonly key: number;
  /** the key asked for */
  readonly wanted: number;
  /** s: how much later the sound comes out while it is moved (0 at the recording's key) */
  readonly latency: number;
  readonly state: KeyShiftState;
}

export interface KeyShiftOptions {
  /** the key the sound has, its latency or its state changed */
  onChange?: () => void;
  log?: (line: string) => void;
  /** (for the tests) a shifter node on the context, ready to be scheduled */
  makeNode?: (ctx: BaseAudioContext) => Promise<StretchNode>;
}

/** The library's node on `ctx`, configured: our worklet module first, so the package finds its processor registered */
async function stretchNode(ctx: BaseAudioContext): Promise<StretchNode> {
  if (!ctx.audioWorklet || typeof AudioWorkletNode !== 'function') throw new Error('no AudioWorklet here');
  await ctx.audioWorklet.addModule(keyShiftWorkletUrl);
  const { default: SignalsmithStretch } = await import('signalsmith-stretch');
  // Two channels in and out, whatever plays in: the processor counts on the number it was made with
  const node = await SignalsmithStretch(ctx, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
  await node.configure(CONFIG);
  return node;
}

const within = <T,>(promise: Promise<T>, ms: number, what: string) => new Promise<T>((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`${what} took over ${ms / 1000} s`)), ms);
  promise.then(v => { clearTimeout(timer); resolve(v); }, e => { clearTimeout(timer); reject(e instanceof Error ? e : new Error(String(e))); });
});

/**
 * Wires `paths` to their outputs (directly, until a key is asked for) and returns
 * the key's control. The inputs must play into nothing else that is heard.
 */
export function createKeyShift(ctx: BaseAudioContext, paths: KeyShiftPath[], { onChange = () => {}, log = () => {}, makeNode = stretchNode }: KeyShiftOptions = {}): KeyShift {
  const direct = paths.map(({ inputs, output }) => {
    const gain = ctx.createGain();
    for (const input of inputs) input.connect(gain);
    gain.connect(output);
    return gain;
  });
  let shifters: { node: StretchNode; moved: GainNode; formants: boolean }[] | null = null;
  let loading: Promise<void> | null = null;
  let wanted = 0;
  let key = 0;
  let latency = 0;
  let nodeLatency = 0;
  let failed = false;

  const fade = (gain: GainNode, to: number) => {
    const now = ctx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(to, now + FADE);
  };

  const load = async () => {
    // (silence that keeps each shifter's input alive while the stems stand still: it then stays on its live path)
    const idle = ctx.createConstantSource();
    idle.offset.value = 0;
    const made = await Promise.all(paths.map(async ({ inputs, formants, output }) => {
      const node = await makeNode(ctx);
      const moved = ctx.createGain();
      moved.gain.value = 0;
      for (const input of inputs) input.connect(node);
      idle.connect(node);
      node.connect(moved);
      moved.connect(output);
      return { node, moved, formants };
    }));
    idle.start();
    nodeLatency = await made[0].node.latency();
    shifters = made;
  };

  /** The sound follows `wanted`, as far as the shifters are there */
  const apply = () => {
    const to = shifters ? wanted : 0;
    if (to === key) return;
    const was = key;
    key = to;
    for (const { node, formants } of shifters ?? []) {
      void node.schedule(to === 0 ? { active: false } : { active: true, semitones: to, formantCompensation: formants });
    }
    if ((was === 0) !== (to === 0)) {
      for (const gain of direct) fade(gain, to === 0 ? 1 : 0);
      for (const { moved } of shifters ?? []) fade(moved, to === 0 ? 0 : 1);
      latency = to === 0 ? 0 : nodeLatency;
    }
    log(`key ${to === 0 ? 'back to the recording\'s' : `${to > 0 ? '+' : ''}${to}`}${to !== 0 && was === 0 ? ` (the shifter adds ${Math.round(nodeLatency * 1000)} ms)` : ''}`);
    onChange();
  };

  return {
    set(next: number) {
      wanted = next;
      if (wanted !== 0 && !shifters && !loading && !failed) {
        loading = within(load(), LOAD_TIMEOUT_MS, 'the pitch shifter').then(() => {
          log(`pitch shifter ready, ${Math.round(nodeLatency * 1000)} ms`);
          apply();
        }, (e: unknown) => {
          failed = true;
          log(`pitch shifter unavailable (${e instanceof Error ? e.message : e}): the song stays in its own key`);
          onChange();
        });
        onChange();
      }
      apply();
    },
    get key() { return key; },
    get wanted() { return wanted; },
    get latency() { return latency; },
    get state(): KeyShiftState { return failed ? 'failed' : key !== 0 ? 'on' : wanted !== 0 && !shifters ? 'loading' : 'off'; },
  };
}
