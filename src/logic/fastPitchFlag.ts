// fastPitchFlag.ts — two switches for how the singer's microphone is read (urlFlag.ts).
//
// `?fastpitch=0`: without the highway's provisional pitch (provisionalPitch.ts),
// which is on for every device with the cores and the memory for it.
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

import { isFlagOn, syncFlagFromUrl, syncOffFlagFromUrl } from './urlFlag';

const FAST_OFF_KEY = 'singspree_fast_pitch_off';
const EARLY_KEY = 'singspree_early_context';

/** Call once at startup: ?fastpitch= and ?earlycontext= update the stored choices. */
export function syncMicFlagsFromUrl(): void {
  syncOffFlagFromUrl('fastpitch', FAST_OFF_KEY);
  syncFlagFromUrl('earlycontext', EARLY_KEY);
}

/** A second pitch worker is ~16 MB and a thread of its own (deviceMemory: Chrome's, in GB, 8 at most) */
export function isFastPitchEnabled(nav: { hardwareConcurrency?: number; deviceMemory?: number } = navigator): boolean {
  return !isFlagOn(FAST_OFF_KEY) && (nav.hardwareConcurrency ?? 4) >= 4 && (nav.deviceMemory ?? 4) >= 3;
}

export function isEarlyContextEnabled(): boolean {
  return isFlagOn(EARLY_KEY);
}
