// AutotuneWorklet.ts — one singer's voice pulled to the chart's notes on its
// way to the host's speakers (autotune.ts has the how), between the guard and
// the duck stage of their chain (voiceMixer.ts).
//
// Messages in (AutotuneRequest): the notes of the part they sing, where the
// song is (ten times a second; in between it runs on by the context's clock),
// and how fast the voice is brought to its note. Until both notes and clock
// are in, while the song is paused and where the chart has nothing to sing the
// voice goes through as it is.
// Out (AutotuneMessage): how far it is moved and how long it is held back, ten
// times a second.

import { createTuner, pickTarget } from './autotune';
import type { AutotuneMessage, AutotuneRequest, TuneClock, TuneNote } from './autotune';

const REPORTS_PER_S = 10;
const STALE_S = 1;           // a clock this old: the page stands still or is gone, no guessing on

class AutotuneWorklet extends AudioWorkletProcessor {
  tuner = createTuner(sampleRate);
  notes: readonly TuneNote[] = [];
  clock: TuneClock | null = null;
  index = 0;
  sinceReport = 0;
  ended = false;

  constructor() {
    super();
    this.port.onmessage = ({ data }: MessageEvent<AutotuneRequest>) => {
      if (data.type === 'notes') { this.notes = data.notes; this.index = 0; }
      else if (data.type === 'clock') this.clock = data;
      else if (data.type === 'glide') this.tuner.setGlide(data.seconds);
      else if (data.type === 'end') this.ended = true;
    };
  }

  /** How far a voice at `midi` has to move now */
  semitones = (midi: number) => {
    const c = this.clock;
    if (!c || !(c.rate > 0) || currentTime - c.at > STALE_S) return null;
    const sungAt = c.song + (currentTime - c.at - c.late) * c.rate;
    const { move, index } = pickTarget(this.notes, sungAt, midi - c.key, this.index);
    this.index = index;
    return move;
  };

  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    if (this.ended) return false; // (true would keep it running for as long as the page is open)
    const x = inputs[0]?.[0];
    const out = outputs[0][0];
    if (!x) { out.fill(0); return true; }
    this.tuner.process(x, out, this.semitones);
    this.sinceReport += out.length / sampleRate;
    if (this.sinceReport >= 1 / REPORTS_PER_S) {
      this.sinceReport = 0;
      this.port.postMessage({ type: 'tune', cents: Math.round(this.tuner.move * 100), delayMs: this.tuner.delay * 1000 } satisfies AutotuneMessage);
    }
    return true;
  }
}

registerProcessor('autotune', AutotuneWorklet);
