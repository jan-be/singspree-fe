// pitchGpuFlag.ts — opt-in GPU pitch detection (ORT's WebGPU provider), there
// to measure it on real devices: `?gpu=1`, off with `?gpu=0` (urlFlag.ts).
// Without WebGPU the WASM worker is used regardless (see MicrophoneInput.ts).

import { isFlagOn, syncFlagFromUrl } from './urlFlag';

const KEY = 'singspree_pitch_gpu';

/** Call once at startup: a ?gpu= parameter updates the stored choice. */
export function syncPitchGpuFlagFromUrl(): void {
  syncFlagFromUrl('gpu', KEY);
}

export function isPitchGpuEnabled(): boolean {
  return isFlagOn(KEY);
}
