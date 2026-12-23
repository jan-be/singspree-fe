// SoundBridgeWorklet.ts — both ends of the bridge between two AudioContexts
// (soundBridge.ts): 'bridge-in' hands on what plays into it, block by block,
// 'bridge-out' in the other context plays it. The blocks go from one audio
// thread to the other over a MessagePort of their own, past the page, whose
// thread may be busy for longer than there is sound waiting.

import { BRIDGE_BLOCK, BridgeReader, type BridgeBlock, type BridgePort, type BridgeReport } from './soundBridge';

class BridgeIn extends AudioWorkletProcessor {
  to: MessagePort | null = null;
  block: BridgeBlock = new Float32Array(2 * BRIDGE_BLOCK);
  at = 0;

  constructor() {
    super();
    this.port.onmessage = ({ data }: MessageEvent<BridgePort>) => { this.to = data.port; };
  }

  process([input]: Float32Array[][]) {
    const left = input[0], right = input[1] ?? left;
    // Nothing plays into it (no song, or the vocals are with the music): nothing to hand on, the other end falls silent
    if (!this.to || !left) { this.at = 0; return true; }
    this.block.set(left, this.at);
    this.block.set(right, BRIDGE_BLOCK + this.at);
    this.at += left.length;
    if (this.at >= BRIDGE_BLOCK) {
      this.to.postMessage(this.block, [this.block.buffer]);
      this.block = new Float32Array(2 * BRIDGE_BLOCK);
      this.at = 0;
    }
    return true;
  }
}

class BridgeOut extends AudioWorkletProcessor {
  reader = new BridgeReader(sampleRate);
  sinceReport = 0;

  constructor() {
    super();
    this.port.onmessage = ({ data }: MessageEvent<BridgePort>) => {
      data.port.onmessage = ({ data: block }: MessageEvent<BridgeBlock>) => {
        this.reader.push(block.subarray(0, BRIDGE_BLOCK), block.subarray(BRIDGE_BLOCK));
      };
    };
  }

  process(_: Float32Array[][], [[left, right]]: Float32Array[][]) {
    this.reader.pull(left, right);
    this.sinceReport += left.length;
    if (this.sinceReport >= sampleRate) {
      this.sinceReport = 0;
      this.port.postMessage({ waitingMs: Math.round((this.reader.waiting / sampleRate) * 1000), restarts: this.reader.restarts } satisfies BridgeReport);
    }
    return true;
  }
}

registerProcessor('bridge-in', BridgeIn);
registerProcessor('bridge-out', BridgeOut);
