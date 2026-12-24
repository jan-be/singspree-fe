/**
 * How loud something is, for the mixer's meters (MixerDesk.tsx): a tap on a
 * node of the page's sound, and what a meter shows of a level.
 */

export interface LevelTap {
  /** the level now (RMS, 0..1) */
  read(): number;
  close(): void;
}

/** Listens in on `node`; it goes on to wherever it goes */
export function tapLevel(node: AudioNode): LevelTap {
  const analyser = node.context.createAnalyser();
  analyser.fftSize = 1024;
  const samples = new Float32Array(analyser.fftSize);
  node.connect(analyser);
  return {
    read() {
      analyser.getFloatTimeDomainData(samples);
      let p = 0;
      for (const v of samples) p += v * v;
      return Math.sqrt(p / samples.length);
    },
    close() { try { node.disconnect(analyser); } catch { /* its context is gone */ } },
  };
}

/** A microphone's meter is full at this level (RMS), as in the microphone panel and the volume menu */
export const VOICE_FULL = 0.25;
/** ...and the music's: a finished recording is that loud all the time, and only near clipping gets here */
export const MUSIC_FULL = 0.6;

/** How much of a meter that is full at `full` a level fills, 0..1 */
export const meterFill = (rms: number, full = VOICE_FULL) => Math.sqrt(Math.min(1, Math.max(0, rms) / full));

/** Up at once, down over about half a second: what a meter showing `shown` shows `ms` later, at a fill of `next` */
export const meterFall = (shown: number, next: number, ms: number) => (next >= shown ? next : Math.max(next, shown - ms / 500));

/** Where a fader stands for a pointer at `y` on a track from `top` down to `bottom`: 0 (down) to 100, whole */
export function faderAt(y: number, top: number, bottom: number): number {
  if (!(bottom > top)) return 0;
  return Math.round(Math.min(1, Math.max(0, (bottom - y) / (bottom - top))) * 100);
}

/**
 * What "unmute" brings back for a channel at `value` (`usual` when it starts at 0): the last level it stood at. The
 * ones a held fader passes on its way do not count, only where it is let go.
 */
export function unmuteLevel(value: number, usual: number) {
  let last = value > 0 ? value : usual, held = false;
  const at = (level: number) => { if (level > 0 && !held) last = level; };
  return {
    at,
    hold() { held = true; },
    letGo(level: number) { held = false; at(level); },
    get level() { return last; },
  };
}

/** Where a key takes a fader that stands at `value`; null for a key that is not the fader's */
export function faderKey(key: string, value: number): number | null {
  const to = key === 'ArrowUp' || key === 'ArrowRight' ? value + 5
    : key === 'ArrowDown' || key === 'ArrowLeft' ? value - 5
      : key === 'PageUp' ? value + 20 : key === 'PageDown' ? value - 20
        : key === 'Home' ? 0 : key === 'End' ? 100 : null;
  return to === null ? null : Math.min(100, Math.max(0, to));
}
