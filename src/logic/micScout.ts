/**
 * Which microphone is which, for the microphone panel's picker: while it is
 * open every microphone is listened to at once, each tile shows its level, and
 * the one somebody taps or talks into lights up (createTapFinder). Nothing is
 * chosen by that: a webcam's microphone is out of reach and picked by its name.
 *
 * Only while the picker is open, and only what can be opened beside the others
 * without harm (canScout, isBluetooth).
 */
import { inputOf, openMicStream, type OpenedMic } from './micStream';

/** ms: one tap reaches every microphone within this (each has a delay of its own), so it is judged only then */
const SETTLE_MS = 200;
/** the least peak (0 to 1) that counts: a finger on a microphone, not the room */
const MIN_PEAK = 0.1;
/** times what the microphone usually hears */
const RISE = 4;
/** times the loudest other one: a clap in the room reaches them all about alike and is nobody's */
const LEAD = 2;
/** ms: how long the usual level takes to follow */
const USUAL_MS = 1500;

/** Tells which microphone was tapped or talked into: fed every microphone's peak a few times each 100 ms, in order */
export interface TapFinder {
  /** peaks by microphone, 0 to 1; the one just tapped, null for none */
  push(peaks: Readonly<Record<string, number>>, atMs: number): string | null;
}

export function createTapFinder(): TapFinder {
  const usual = new Map<string, number>();
  let last: number | null = null;
  /** a sound being judged: since when, each one's loudest in it, and what each usually hears */
  let sound: { since: number; loudest: Map<string, number>; before: Map<string, number> } | null = null;
  return {
    push(peaks, atMs) {
      const follow = last === null ? 0 : 1 - Math.exp(-(atMs - last) / USUAL_MS);
      last = atMs;
      const before = new Map(usual);
      for (const [id, peak] of Object.entries(peaks)) {
        const was = usual.get(id);
        // (a microphone just opened: what it hears first is what it usually hears)
        usual.set(id, was === undefined ? peak : was + (peak - was) * follow);
        if (was === undefined) before.set(id, peak);
      }
      const loud = Object.entries(peaks).some(([id, peak]) => peak >= MIN_PEAK && peak >= RISE * (before.get(id) ?? peak));
      if (!sound) {
        if (!loud) return null;
        sound = { since: atMs, loudest: new Map(), before };
      }
      for (const [id, peak] of Object.entries(peaks)) sound.loudest.set(id, Math.max(peak, sound.loudest.get(id) ?? 0));
      if (atMs - sound.since < SETTLE_MS) return null;
      const { loudest, before: then } = sound;
      sound = null;
      const [first, second] = [...loudest].sort((a, b) => b[1] - a[1]);
      if (!first || first[1] < MIN_PEAK || first[1] < RISE * (then.get(first[0]) ?? first[1])) return null;
      return second && first[1] < LEAD * second[1] ? null : first[0];
    },
  };
}

/** A headset that turns to telephone sound as its microphone opens, music and all: listed, not listened to */
export const isBluetooth = (label: string): boolean => /bluetooth|hands-?free|airpods/i.test(label);

/**
 * Whether this browser can hold several microphones open at once: not on phones
 * and tablets, nor in Safari, where opening one takes it from the one before
 * (the singer's own, mid-song).
 */
export function canScout(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> = navigator): boolean {
  const ua = nav.userAgent;
  if (/Android|iPhone|iPad|iPod|Mobile|Silk/i.test(ua)) return false;
  if (/Macintosh/.test(ua) && nav.maxTouchPoints > 1) return false; // (an iPad that says it is a Mac)
  return /Chrome\/|Firefox\//.test(ua);
}

/** How often the levels are read, ms (an analyser holds the last 43 ms at 48 kHz) */
const READ_MS = 40;

/**
 * Listens to these microphones (their ids, a receiver's red one among them:
 * micStream.ts) until the returned function is called. One that does not open
 * is left out: its tile stays without a level.
 *   onLevels: the peak of each open one, 0 to 1
 *   onTap: one of them was tapped or talked into
 */
export function scoutMicrophones(micIds: readonly string[], { onLevels, onTap, open = deviceId => openMicStream({ deviceId }) }: {
  onLevels: (peaks: Record<string, number>) => void;
  onTap: (micId: string) => void;
  /** for tests */
  open?: (deviceId: string) => Promise<OpenedMic>;
}): () => void {
  let stopped = false;
  const context = new AudioContext();
  context.resume().catch(() => { /* the next tap on the page starts it */ });
  const heard = new Map<string, AnalyserNode>();
  const streams: MediaStream[] = [];
  // (a receiver's two are one input: opened once, each on its channel)
  const byInput = new Map<string, string[]>();
  for (const id of micIds) {
    const { deviceId } = inputOf(id);
    byInput.set(deviceId, [...(byInput.get(deviceId) ?? []), id]);
  }
  for (const [deviceId, ids] of byInput) {
    open(deviceId).then(({ stream, channel }) => {
      if (stopped) { for (const track of stream.getTracks()) track.stop(); return; }
      streams.push(stream);
      const source = context.createMediaStreamSource(stream);
      const splitter = channel === undefined ? null : context.createChannelSplitter(2);
      if (splitter) source.connect(splitter);
      for (const id of ids) {
        const analyser = new AnalyserNode(context, { fftSize: 2048 });
        if (splitter) splitter.connect(analyser, inputOf(id).red ? 1 : 0);
        else source.connect(analyser);
        heard.set(id, analyser);
      }
    }).catch(() => { /* in use by another program, or just unplugged */ });
  }
  const finder = createTapFinder();
  const samples = new Float32Array(2048);
  const timer = setInterval(() => {
    const peaks: Record<string, number> = {};
    for (const [id, analyser] of heard) {
      analyser.getFloatTimeDomainData(samples);
      let peak = 0;
      for (const s of samples) peak = Math.max(peak, Math.abs(s));
      peaks[id] = Math.min(1, peak);
    }
    onLevels(peaks);
    const tapped = finder.push(peaks, performance.now());
    if (tapped !== null) onTap(tapped);
  }, READ_MS);
  return () => {
    stopped = true;
    clearInterval(timer);
    for (const stream of streams) for (const track of stream.getTracks()) track.stop();
    context.close().catch(() => { /* closed already */ });
  };
}
