// fastPitchFlag.ts — two opt-in changes to how the singer's microphone is read,
// to try on real devices (urlFlag.ts).
//
// `?fastpitch=1`: the highway's provisional pitch (provisionalPitch.ts).
//
// `?earlycontext=1`: where the mic is read by an AudioWorklet (Safari), start
// the AudioContext before getUserMedia. WebKit sets the capture's chunk size
// when capture starts, 1024 frames unless a page has started an AudioContext
// by then, 128 frames after; its read position stays three chunks behind, so
// that could be 50-70 ms. From reading WebKit's source: never measured on a
// device, and a context that starts before the mic may be taken over by the
// audio session's change when capture starts, hence the switch.
//
// (`?shortwindow=1`, 832-sample windows for 8 ms newer pitches, went with the
// first swift-f0 network: the second's newest frame is set inside the model,
// pitchModel.ts.)

import { isFlagOn, syncFlagFromUrl } from './urlFlag';

const FAST_KEY = 'singspree_fast_pitch';
const EARLY_KEY = 'singspree_early_context';

/** Call once at startup: ?fastpitch= and ?earlycontext= update the stored choices. */
export function syncMicFlagsFromUrl(): void {
  syncFlagFromUrl('fastpitch', FAST_KEY);
  syncFlagFromUrl('earlycontext', EARLY_KEY);
}

export function isFastPitchEnabled(): boolean {
  return isFlagOn(FAST_KEY);
}

export function isEarlyContextEnabled(): boolean {
  return isFlagOn(EARLY_KEY);
}
