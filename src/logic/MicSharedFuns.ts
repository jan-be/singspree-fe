// MicSharedFuns.ts — pitch conversions and the noise gate in front of the pitch model.

// Minimum absolute RMS threshold — below this is definitely silence/digital noise.
// The real-time pipeline uses an adaptive noise gate (see MicrophoneInput.ts) that
// tracks ambient noise and sets the gate dynamically. This constant is the absolute
// floor — even the adaptive gate won't go below this.
export const RMS_SILENCE_FLOOR = 0.002;

// Convert frequency (Hz) to MIDI note number (integer, rounded)
export const noteIntFromPitch = (frequency: number): number => {
  const noteNum = 12 * (Math.log(frequency / 440) / Math.log(2));
  return Math.round(noteNum) + 69;
};

// Convert frequency (Hz) to continuous UltraStar semitone (float, not rounded).
// A4 (440 Hz) = 33, C4 (261.63 Hz) ≈ 24. Sub-semitone precision for smooth display.
export const hzToSemitone = (freq: number): number => 12 * Math.log2(freq / 440) + 33;

// --- Adaptive noise gate ---
// Tracks ambient noise floor via exponential moving average.
// Gates frames where RMS < noiseFloor * GATE_MULTIPLIER.
// This makes pitch detection insensitive to microphone gain level.
// swift-f0's own confidence threshold (0.85) already rejects non-pitched
// audio, so the gate only needs to avoid sending obviously silent frames
// to the ONNX worker. Err on the side of letting audio through.
const GATE_MULTIPLIER = 2.0;       // frame must be 2x noise floor to be "signal"
const NOISE_FLOOR_ATTACK = 0.02;   // how fast noiseFloor rises (slow — resist transients)
const NOISE_FLOOR_DECAY = 0.05;    // how fast noiseFloor drops (~1-2s recovery from spikes)
const NOISE_FLOOR_CAP = 0.01;      // max noise floor → max threshold 0.02. The gate only
                                    // saves model calls (the model's confidence rejects noise),
                                    // and a higher cap cut quiet voice in loud rooms: at 0.04
                                    // (threshold 0.08) soft singing was gated. Costs ~3 % more
                                    // model calls. Normal ambient is 0.005–0.02, voice 0.03+.
const CALIBRATION_FRAMES = 8;      // first N frames seed noise floor (120 ms at 15 ms/frame)
const GATE_STEP_SECONDS = 0.015;   // the frame step the three constants above are tuned for
// The gate never closes on anything louder than this share of the singer's own
// voice level (MicrophoneInput hands it in as the ceiling, from
// levelCalibration.ts). "Voice 0.03+" above holds for a laptop, not for a
// phone: iPhones sing at 0.004 to 0.02. Every gated frame between the floor
// and twice the floor pulled the floor up within a second, a quiet voice sat
// exactly there, and once the floor had reached the voice the gate stayed
// shut for as long as the singing went on (a reported iPhone lost its line
// after half a minute of every song until the page was reloaded). On 24 real
// iPhone takes the gate withheld 6.1 % of the sung windows from the model, up
// to 38 % in one take; with the ceiling 2.6 %, and no take loses a tenth. The
// model is asked for 79.5 % of all windows instead of 77.5 %.
export const GATE_VOICE_SHARE = 0.35;

/** The adaptive noise gate in front of the pitch model (createNoiseGate). */
export interface NoiseGate {
  /**
   * Returns true if the frame should be GATED (i.e., is below the noise threshold).
   * `ceiling`: the threshold goes no higher than this (not below RMS_SILENCE_FLOOR).
   */
  shouldGate(rms: number, ceiling?: number): boolean;
  /** The verdict for a level that does not count as a frame: the floor stays where it is. */
  wouldGate(rms: number, ceiling?: number): boolean;
  getNoiseFloor(): number;
}

/**
 * @param options stepSeconds: time between frames; the rise, fall
 *   and calibration are scaled to it so the gate reacts in the same time
 *   whatever the frame rate (MicrophoneInput passes its hop, 30 ms)
 */
export function createNoiseGate({ stepSeconds = GATE_STEP_SECONDS }: { stepSeconds?: number } = {}): NoiseGate {
  const k = stepSeconds / GATE_STEP_SECONDS;
  const attack = 1 - (1 - NOISE_FLOOR_ATTACK) ** k;
  const decay = 1 - (1 - NOISE_FLOOR_DECAY) ** k;
  const calibrationFrames = Math.max(1, Math.round(CALIBRATION_FRAMES / k));
  let noiseFloor = 0;
  let frameCount = 0;

  const isQuiet = (rms: number, ceiling: number) => rms < Math.max(RMS_SILENCE_FLOOR, Math.min(noiseFloor * GATE_MULTIPLIER, ceiling));

  return {
    shouldGate(rms: number, ceiling = Infinity) {
      frameCount++;

      // Calibration phase: seed noise floor from early frames
      if (frameCount <= calibrationFrames) {
        noiseFloor = noiseFloor === 0 ? rms : noiseFloor + (rms - noiseFloor) * 0.3;
        noiseFloor = Math.min(noiseFloor, NOISE_FLOOR_CAP);
        return true; // gate during calibration
      }

      if (isQuiet(rms, ceiling)) {
        // Quiet frame: update noise floor estimate
        // Asymmetric smoothing: rise slowly (resist transient aftershock),
        // decay faster (recover quickly when noise subsides)
        const alpha = rms > noiseFloor ? attack : decay;
        noiseFloor += (rms - noiseFloor) * alpha;
        noiseFloor = Math.min(noiseFloor, NOISE_FLOOR_CAP);
        return true; // gated
      }

      return false; // signal detected, do NOT gate
    },

    wouldGate(rms: number, ceiling = Infinity) {
      return frameCount <= calibrationFrames || isQuiet(rms, ceiling);
    },

    getNoiseFloor() { return noiseFloor; },
  };
}
