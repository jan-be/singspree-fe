// PitchFinderWorklet.ts — AudioWorklet that accumulates mic audio, downsamples
// to 16kHz, and sends raw samples to the main thread for ONNX pitch detection.
//
// Runs at the device's native sample rate (usually 48kHz). Resamples internally
// to 16kHz (swift-f0's native rate) using linear interpolation, the same
// chunks as MicrophoneInput's track-processor path (micChunker.ts): each
// says whether its newest 30 ms held a hissed consonant (`fric`) and where it
// ends in the audio captured while active (`pos`, seconds).
//
// While the song is paused the main thread switches the worklet to idle
// ({ type: 'active', active: false }): no resampling and no audio chunks, only
// a coarse input level a few times a second so the microphone panel's meter
// keeps working.

import { createMicCapture } from './micChunker';
import type { CaptureOutput, MicCapture, PitchWorkletOptions, PitchWorkletRequest } from './micChunker';

const SILENCE = new Float32Array(128);

class PitchFinderWorklet extends AudioWorkletProcessor {
  capture: MicCapture;
  channel: number;

  constructor({ processorOptions }: AudioWorkletProcessorOptions<PitchWorkletOptions>) {
    super();
    this.channel = processorOptions?.channel ?? 0;
    this.capture = createMicCapture({
      nativeRate: sampleRate, // a global in worklet scope
      ...processorOptions,
      onChunk: chunk => this.port.postMessage(chunk satisfies CaptureOutput, [chunk.audio.buffer]),
      onDisplay: chunk => this.port.postMessage(Object.assign(chunk, { display: 1 as const }) satisfies CaptureOutput, [chunk.audio.buffer]),
      onLevel: volume => this.port.postMessage({ volume } satisfies CaptureOutput),
    });

    this.port.onmessage = ({ data }: MessageEvent<PitchWorkletRequest | null>) => {
      if (data?.type === 'active') this.capture.setActive(data.active);
    };
  }

  process(inputs: Float32Array[][]) {
    const channels = inputs[0]; // 128 native-rate samples per render quantum, each
    // (a channel the input does not have is silence, as in micChunker.ts channelOf)
    const input = channels?.[this.channel] ?? (channels?.[0] && SILENCE);
    if (input) this.capture.push(input);
    return true;
  }
}

registerProcessor('pitch-finder-worklet', PitchFinderWorklet);
