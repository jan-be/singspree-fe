// vocalsOutput.ts — the song's vocals on an output of their own ("Advanced" in
// the volume menu): the music on the speakers, the original singer in
// someone's headphones, to sing along to.
//
// A page plays through one device per AudioContext, so the vocals get a second
// context, on the device picked, and a bridge that carries them there
// (soundBridge.ts). All before that stays as it is: the stems, their sliders
// and the key. The music keeps the page's own context and with it the
// system's usual output, as YouTube's sound does, which cannot be sent
// anywhere else.
//
//   vocals ────► music ─► speakers            (as usual)
//
//   vocals ────► bridge ─► hold ─► the other device
//   karaoke ───► wait ─► music ─► speakers    (with an output of their own)
//
// The vocals come out later by the bridge and by whatever their device takes
// more than the speakers do (a Bluetooth headset: a quarter of a second), so
// the music waits for them (`delay`), and the page plays its stems that much
// earlier, as it does for the key's shifter. Where the speakers are the slow
// ones, the vocals are held instead.
//
// The vocals leave the speakers only once the other device plays. Without it
// (unplugged, not allowed, the context still waiting for a tap) they are back
// with the music: better heard by all than by nobody.
//
// Chrome and Edge only: Firefox and Safari cannot point an AudioContext at a
// device, and there the menu does not offer it.

import soundBridgeUrl from './SoundBridgeWorklet.ts?worker&url';
import { BRIDGE_S, type BridgePort, type BridgeReport } from './soundBridge';
import { contextLatency, isFireTv, nextLead } from './outputLead';

/** An output, kept with its name: a device that is not there now can still be named */
export interface OutputDevice { id: string; label: string }

/** 'off': with the music, as usual; 'starting'; 'on'; 'missing': that device is not there; 'failed': this browser would not */
export type VocalsOutputState = 'off' | 'starting' | 'on' | 'missing' | 'failed';

export interface VocalsOutput {
  /** Sends the vocals to a device, or back to the music (null) */
  set(device: OutputDevice | null): void;
  readonly state: VocalsOutputState;
  /** s: how much later the music comes out, to meet the vocals (0 while they play together) */
  readonly delay: number;
  /** Looks at how late the two devices are (asked every half second while the stems play) */
  update(): void;
  /** A tap or key on the page: a context waiting for one may start */
  resume(): void;
  close(): void;
  /** for the debug panel */
  info(): string;
}

type SinkContext = AudioContext & { setSinkId(id: string): Promise<void> };

/** The second context: the bridge into it (in the page's context), the music's wait and the vocals' hold */
interface There {
  ctx: SinkContext;
  into: AudioWorkletNode;
  wait: DelayNode;
  hold: DelayNode;
  /** the device it plays on */
  sink: string | null;
  /** it said how late that device is */
  known: boolean;
}

/** This browser can play a context on a device of its own */
export const canPickOutput = (): boolean =>
  typeof AudioContext === 'function' && 'setSinkId' in AudioContext.prototype
  && typeof AudioWorkletNode === 'function' && Boolean(navigator.mediaDevices?.enumerateDevices) && !isFireTv();

/** The outputs there are, by name; none before the page may use a microphone (the browser names no device until then) */
export async function listOutputs(): Promise<OutputDevice[]> {
  const list = await navigator.mediaDevices.enumerateDevices();
  return list
    // ('default' and 'communications' are Windows' second names for devices that are in the list themselves)
    .filter(d => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications')
    .map(d => ({ id: d.deviceId, label: d.label }));
}

/**
 * A device as the browser lists it now: by its id, or by its name where the ids
 * are new (the browser deals them anew once the site's data is cleared, and a
 * private window on every visit)
 */
export const findOutput = (list: readonly OutputDevice[], device: OutputDevice): OutputDevice | undefined =>
  list.find(d => d.id === device.id) ?? list.find(d => d.label !== '' && d.label === device.label);

const KEY = 'singspree_vocals_output';

/** The output this browser was told to play the vocals on */
export function loadVocalsDevice(): OutputDevice | null {
  try {
    const saved: Partial<OutputDevice> | null = JSON.parse(localStorage.getItem(KEY) || 'null');
    return saved && typeof saved.id === 'string' && saved.id ? { id: saved.id, label: typeof saved.label === 'string' ? saved.label : '' } : null;
  } catch { return null; }
}

export function storeVocalsDevice(device: OutputDevice | null) {
  try {
    if (device) localStorage.setItem(KEY, JSON.stringify(device));
    else localStorage.removeItem(KEY);
  } catch { /* the choice still holds for this page */ }
}

/** s: the devices' latencies must have moved this far before the music's wait is set anew (each time the stems jump) */
const MOVED_S = 0.015;
/** s: the longest wait there is room for */
const MAX_WAIT_S = 1.5;
/** How often (every 100 ms) a device that began to play is asked how late it is */
const KNOWN_TRIES = 15;

export interface VocalsOutputNodes {
  /** the vocals and the music without them, in their key, connected to nothing yet */
  vocals: AudioNode;
  karaoke: AudioNode;
  /** what the speakers play */
  music: AudioNode;
}

export interface VocalsOutputOptions {
  /** the state or the delay changed */
  onChange?: () => void;
  log?: (line: string) => void;
}

export function createVocalsOutput(ctx: AudioContext, { vocals, karaoke, music }: VocalsOutputNodes, { onChange = () => {}, log = () => {} }: VocalsOutputOptions = {}): VocalsOutput {
  vocals.connect(music);
  karaoke.connect(music);

  let wanted: OutputDevice | null = null;
  let target: string | null = null; // its id now, once found in the list
  let state: VocalsOutputState = 'off';
  let delay = 0;
  let split = false;          // the vocals go over the bridge now
  let closed = false;
  let turn = 0;               // counts follow()s: an older one's answers no longer count
  let report: BridgeReport | null = null;
  // the second context and what plays there, made with the first device picked
  let other: There | null = null;
  let making: Promise<There> | null = null;
  // how late each device is, followed slowly (the browser's estimates wobble)
  let lateHere = 0, lateThere = 0;

  const setState = (next: VocalsOutputState) => {
    if (state === next) return;
    state = next;
    log(`vocals output: ${next}`);
    onChange();
  };

  const make = async (): Promise<There> => {
    const there = new AudioContext({ sampleRate: ctx.sampleRate }) as SinkContext;
    try {
      await Promise.all([ctx, there].map(c => c.audioWorklet.addModule(soundBridgeUrl)));
      const into = new AudioWorkletNode(ctx, 'bridge-in', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' });
      const out = new AudioWorkletNode(there, 'bridge-out', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
      const channel = new MessageChannel();
      into.port.postMessage({ port: channel.port1 } satisfies BridgePort, [channel.port1]);
      out.port.postMessage({ port: channel.port2 } satisfies BridgePort, [channel.port2]);
      out.port.onmessage = ({ data }: MessageEvent<BridgeReport>) => { report = data; };
      const wait = ctx.createDelay(MAX_WAIT_S);
      const hold = there.createDelay(MAX_WAIT_S);
      out.connect(hold);
      hold.connect(there.destination);
      there.onstatechange = () => { if (!closed && other?.ctx === there) void settle(other); };
      return { ctx: there, into, wait, hold, sink: null, known: false };
    } catch (e) {
      there.close().catch(() => {});
      throw e;
    }
  };

  /** The music waits for the vocals, or they for it */
  const align = (at: There, late: number) => {
    delay = Math.min(MAX_WAIT_S, Math.max(0, late));
    at.wait.delayTime.value = delay;
    at.hold.delayTime.value = Math.min(MAX_WAIT_S, Math.max(0, -late));
    log(`vocals output: ${late >= 0 ? 'the music waits' : 'the vocals wait'} ${Math.round(Math.abs(late) * 1000)} ms (there ${Math.round(lateThere * 1000)} ms, here ${Math.round(lateHere * 1000)} ms)`);
  };
  const measure = (there: AudioContext) => {
    lateHere = nextLead(lateHere, contextLatency(ctx));
    lateThere = nextLead(lateThere, contextLatency(there));
    return BRIDGE_S + lateThere - lateHere;
  };

  /** The context started or stopped: a new device says how late it is once it plays, and the vocals go there then */
  async function settle(at: There) {
    for (let i = 0; i < KNOWN_TRIES && !at.known && at.ctx.state === 'running'; i++) {
      if (at.ctx.outputLatency > 0) at.known = true;
      else await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (at.ctx.state === 'running') at.known = true; // (a browser that never says: taken as it is)
    if (!closed) route();
  }

  /** The vocals go where they can be heard now */
  function route() {
    const on = !!other && !!target && other.sink === target && other.known && other.ctx.state === 'running';
    if (on === split) return;
    split = on;
    if (on && other) {
      lateHere = lateThere = 0;
      align(other, measure(other.ctx));
      vocals.disconnect(music);
      karaoke.disconnect(music);
      vocals.connect(other.into);
      karaoke.connect(other.wait);
      other.wait.connect(music);
      setState('on');
    } else if (other) {
      vocals.disconnect(other.into);
      karaoke.disconnect(other.wait);
      other.wait.disconnect(music);
      vocals.connect(music);
      karaoke.connect(music);
      delay = 0;
      if (state === 'on') setState(wanted ? 'starting' : 'off');
      else onChange();
    }
  }

  /** Follows `wanted`: the device looked for, the context pointed at it and started */
  async function follow() {
    const mine = ++turn;
    const stale = () => closed || mine !== turn;
    const device = wanted;
    if (!device) {
      target = null;
      route();
      setState('off');
      rest();
      return;
    }
    if (state !== 'on') setState('starting');
    try {
      const id = findOutput(await listOutputs(), device)?.id;
      if (stale()) return;
      if (!id) throw new DOMException('not in the list', 'NotFoundError');
      target = id;
      making ??= make().catch(e => { making = null; throw e; }); // (the next try makes it anew)
      const made = await making;
      if (closed) { made.ctx.close().catch(() => {}); return; }
      other = made;
      if (stale()) { rest(); return; }
      if (made.sink !== id) {
        made.sink = null;
        made.known = false;
        route(); // (from one device to another by way of the music)
        await made.ctx.setSinkId(id);
        made.sink = id;
      }
      if (stale()) { rest(); return; }
      // (without a tap on the page yet this waits for one: resume() below, then onstatechange)
      if (made.ctx.state !== 'running') made.ctx.resume().catch(() => {});
      else void settle(made);
    } catch (e) {
      if (stale()) return;
      const name = (e as Error | null)?.name;
      log(`vocals output: ${name ?? e} ${(e as Error | null)?.message ?? ''}`);
      if (other) other.sink = null;
      route();
      setState(name === 'NotFoundError' ? 'missing' : 'failed');
    }
  }
  /** Nobody wants the second context: it stops, and with it the device */
  function rest() {
    if (!wanted && other?.ctx.state === 'running') other.ctx.suspend().catch(() => {});
  }

  // Plugged in or out while it is wanted; or the page may use the microphone
  // from now on, without which it is told of no device (listOutputs) and may
  // play on none but the usual one
  const devicesChanged = () => { if (wanted) void follow(); };
  navigator.mediaDevices.addEventListener?.('devicechange', devicesChanged);
  let allowed: PermissionStatus | null = null;
  navigator.permissions?.query({ name: 'microphone' })
    .then(p => { if (!closed) { allowed = p; p.onchange = devicesChanged; } })
    .catch(() => { /* a browser that does not say */ });

  return {
    set(device) {
      if (device?.id === wanted?.id && state !== 'failed' && state !== 'missing') return;
      wanted = device;
      void follow();
    },
    get state() { return state; },
    get delay() { return delay; },
    update() {
      if (!split || !other) return;
      const late = measure(other.ctx);
      if (Math.abs(late - (other.wait.delayTime.value - other.hold.delayTime.value)) < MOVED_S) return;
      align(other, late);
      onChange();
    },
    resume() {
      if (wanted && other && other.ctx.state !== 'running') other.ctx.resume().catch(() => {});
    },
    close() {
      closed = true;
      navigator.mediaDevices.removeEventListener?.('devicechange', devicesChanged);
      if (allowed) allowed.onchange = null;
      other?.ctx.close().catch(() => {});
    },
    info: () => (state === 'off' ? 'off' : `${state} music+${Math.round(delay * 1000)}ms waiting=${report?.waitingMs ?? '-'}ms restarts=${report?.restarts ?? '-'}`),
  };
}
