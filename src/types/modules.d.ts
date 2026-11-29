// Packages without types that the logic modules import (ambient: this file is no module)

/** Signalsmith Stretch's Web Audio release (keyShift.ts, KeyShiftWorklet.ts): what the key shift uses of it */
declare module 'signalsmith-stretch' {
  /** What a scheduled change may set (the package's README has the rest: this is a live input's) */
  export interface StretchSchedule {
    /** processing audio: off, it puts out silence */
    active?: boolean;
    /** the pitch shift */
    semitones?: number;
    /** above this the sound is taken as noise, not tones (default 8000) */
    tonalityHz?: number;
    /** keep the formants where they were while the pitch moves */
    formantCompensation?: boolean;
    /** a rough fundamental for the formant analysis, 0 to track it */
    formantBaseHz?: number;
  }
  /** The AudioWorkletNode it makes, with its own methods (each a message to the processor) */
  export interface StretchNode extends AudioWorkletNode {
    schedule(change: StretchSchedule): Promise<unknown>;
    /** s: how much later a live input comes out */
    latency(): Promise<number>;
    configure(config: { blockMs?: number | null; intervalMs?: number; splitComputation?: boolean; preset?: 'default' | 'cheaper' }): Promise<unknown>;
  }
  /** A stretch node on `context`, once its processor is ready (it loads the worklet module itself where nobody did) */
  export default function SignalsmithStretch(context: BaseAudioContext, options?: AudioWorkletNodeOptions): Promise<StretchNode>;
}

/** seedrandom (RandomUtility.ts); @types/seedrandom would replace this */
declare module 'seedrandom' {
  /** A generator seeded with `seed`: each call the next number in [0, 1) */
  export default function seedrandom(seed?: string): () => number;
}
