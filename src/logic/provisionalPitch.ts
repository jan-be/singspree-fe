// provisionalPitch.ts — an earlier pitch for the highway alone.
//
// The scored stream (MicrophoneInput.ts) has a pitch every 30 ms, and on a phone
// whose sound comes in blocks of 40 ms its newest window ends up to 20 ms before
// the newest sample there is. Next to it this path looks at the newest samples
// between two scored windows, so the line reaches the newest sound a device has.
// What it finds is only drawn: on this page, and on the big screen where the
// short way is open (noteLink.ts). It is never judged or recorded, and the
// first note of the scored stream takes its place. It has a worker of its own,
// so the scored windows run on the same clock as without it.
//
// Instruments in the mic reach the confidence a voice has at its start, so a
// window only counts at `entry` while the scored stream shows someone singing.
// With nobody singing it takes `entryAlone`, which an instrument seldom reaches.
//
// How many of these windows a device runs goes by what one costs it: `share` of
// a core at most, whatever its speed, and none where the scored windows need it.
//
// ?fastpitch=0 turns it off (fastPitchFlag.ts).

import { CONFIDENCE_THRESHOLD, HOP_SAMPLES, MIN_PITCH_HZ, MAX_PITCH_HZ, MODEL_SAMPLES } from './pitchModel';

export const PROVISIONAL = {
  // What the network reads for a scored window too (createModelWindows): its newest
  // frame sits 16 ms behind the newest sample whatever the length, and wants the past
  samples: MODEL_SAMPLES,
  hopSamples: 160,  // a window every 10 ms, the mic's frames on most devices
  entry: CONFIDENCE_THRESHOLD,
  entryAlone: 0.95,  // ...with less than sungS of accepted windows in the last sungWindowS
  sungS: 1,
  sungWindowS: 3,
  // Unconfirmed for this long (ms) a provisional pitch goes: it was not a note
  expireMs: 90,
  // Scored inferences this slow (ms): the device needs its time for those
  maxInferMs: 20,
  // Of one core's time, at most
  share: 0.2,
};

const WINDOW_S = HOP_SAMPLES / 16000; // what one accepted window counts for

/** One stream's provisional decision (createProvisionalTracker); t on a clock that runs with the audio, in s */
export interface ProvisionalTracker {
  /** The scored stream's answer for a window: the pitch it accepted (0 = none). */
  scored(hz: number, t: number): void;
  /**
   * Is a window worth its inference, at this device's scored inference time
   * (ms, 0: not known yet)? `between`: it ends between two scored windows; one
   * that ends with a scored window says nothing that one does not. A yes counts
   * as run, out of a budget of `share` of the time gone by, two windows' worth
   * at most: of a phone's blocks of 40 ms, two in three end between.
   */
  wanted(t: number, inferMs: number, between: boolean): boolean;
  /** A window's newest frame → the pitch to draw (Hz), or 0. */
  pick(hz: number, confidence: number, t: number): number;
  /** Start over (the song paused). */
  reset(): void;
}

export function createProvisionalTracker(): ProvisionalTracker {
  const P = PROVISIONAL;
  let budget = 0, budgetAt = -Infinity; // ms of inference to spend, as of (s)
  const accepted: number[] = []; // when the scored stream took a window, oldest first, within sungWindowS
  const enough = Math.ceil(P.sungS / WINDOW_S);
  const singing = (t: number) => {
    while (accepted.length && t - accepted[0] > P.sungWindowS) accepted.shift();
    return accepted.length >= enough;
  };
  return {
    scored(hz, t) {
      if (!(hz > 0)) return;
      accepted.push(t);
      singing(t); // (keeps the list short)
    },
    wanted(t, inferMs, between) {
      if (!between || !(inferMs > 0 && inferMs <= P.maxInferMs)) return false;
      const gone = t - budgetAt;
      budget = gone >= 0 && gone < 1 ? Math.min(budget + gone * 1000 * P.share, 2 * inferMs) : 2 * inferMs;
      budgetAt = t;
      if (budget < inferMs - 1e-6) return false;
      budget -= inferMs;
      return true;
    },
    pick(hz, confidence, t) {
      return confidence >= (singing(t) ? P.entry : P.entryAlone) && hz >= MIN_PITCH_HZ && hz <= MAX_PITCH_HZ ? hz : 0;
    },
    reset() {
      budgetAt = -Infinity;
      accepted.length = 0;
    },
  };
}

/** A provisional pitch as the highway draws it: like a note, plus when it came */
export interface ProvisionalNote {
  videoTime: number;
  freq: number;
  /** performance.now() when it came */
  at: number;
}

/** A note of the scored stream with a pitch came: what it covers of a singer's early pitches (oldest first) is no longer provisional. */
export function confirmProvisional(early: ProvisionalNote[], videoTime: number): void {
  let n = 0;
  while (n < early.length && early[n].videoTime <= videoTime) n++;
  if (n) early.splice(0, n);
}

/** Take out what waited too long for a note (see expireMs). */
export function expireProvisional(early: ProvisionalNote[], now: number, expireMs = PROVISIONAL.expireMs): void {
  let n = 0;
  while (n < early.length && now - early[n].at > expireMs) n++;
  if (n) early.splice(0, n);
}

const MAX_WAITING = 32; // nobody draws them while the page is hidden

/** One more early pitch. Late on the way here, behind one there is already, it says nothing any more. */
export function addProvisional(early: ProvisionalNote[], note: ProvisionalNote): void {
  if (early.length && early[early.length - 1].videoTime >= note.videoTime) {
    if (early[early.length - 1].videoTime - note.videoTime < 1) return;
    early.length = 0; // (a rewind)
  }
  if (early.length >= MAX_WAITING) early.shift();
  early.push(note);
}
