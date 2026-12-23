import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BRIDGE_S } from './soundBridge';

vi.mock('./SoundBridgeWorklet.ts?worker&url', () => ({ default: 'bridge.js' }));

// What the vocals' output uses of Web Audio and the browser's devices, enough
// to follow where the vocals go. (The bridge itself: soundBridge.test.ts; all
// of it on real devices: claude-generated/vocals-output.)
class FakeNode {
  to = new Set<FakeNode>();
  delayTime = { value: 0 };
  port = { postMessage: vi.fn(), onmessage: null };
  constructor(public name: string) {}
  connect(node: FakeNode) { this.to.add(node); return node; }
  disconnect(node: FakeNode) { if (!this.to.delete(node)) throw new Error(`${this.name} was not connected to ${node.name}`); }
}
let contexts: FakeContext[] = [];
let tapped = true; // (without a tap on the page a context stays suspended)
let sinkError: string | null = null;
class FakeContext {
  state = 'suspended';
  sampleRate = 48000;
  baseLatency = 0.01;
  outputLatency = 0;
  sink = '';
  onstatechange: (() => void) | null = null;
  destination = new FakeNode('there');
  delays: FakeNode[] = [];
  audioWorklet = { addModule: vi.fn(async () => {}) };
  constructor() { contexts.push(this); }
  createDelay() { const d = new FakeNode('delay'); this.delays.push(d); return d; }
  async setSinkId(id: string) {
    if (sinkError) throw new DOMException('no', sinkError);
    this.sink = id;
  }
  async resume() { if (tapped && this.state === 'suspended') { this.state = 'running'; this.outputLatency = 0.24; this.onstatechange?.(); } }
  async suspend() { this.state = 'suspended'; this.onstatechange?.(); }
  async close() { this.state = 'closed'; }
}

const speakers = { kind: 'audiooutput', deviceId: 'spk', label: 'Speakers' };
const phones = { kind: 'audiooutput', deviceId: 'hp', label: 'Headphones' };
const SPK = { id: 'spk', label: 'Speakers' }, HP = { id: 'hp', label: 'Headphones' };
let devices: { kind: string; deviceId: string; label: string }[] = [];
const heard: Record<string, () => void> = {};
let permission: { onchange: (() => void) | null };

const { createVocalsOutput, listOutputs } = await import('./vocalsOutput');

beforeEach(() => {
  contexts = [];
  tapped = true;
  sinkError = null;
  devices = [speakers, phones, { kind: 'audiooutput', deviceId: 'default', label: 'Default - Speakers' }, { kind: 'audioinput', deviceId: 'mic', label: 'Mic' }];
  permission = { onchange: null };
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('AudioWorkletNode', class extends FakeNode { constructor(_: unknown, name: string) { super(name); } });
  vi.stubGlobal('navigator', {
    userAgent: '',
    mediaDevices: {
      enumerateDevices: async () => devices,
      addEventListener: (name: string, f: () => void) => { heard[name] = f; },
      removeEventListener: (name: string) => { delete heard[name]; },
    },
    permissions: { query: async () => permission },
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

const settle = () => new Promise(r => setTimeout(r, 5));
function setup() {
  const here = new FakeContext();
  Object.assign(here, { state: 'running', outputLatency: 0.04 });
  const vocals = new FakeNode('vocals'), karaoke = new FakeNode('karaoke'), music = new FakeNode('music');
  const changes: string[] = [];
  const out = createVocalsOutput(here as unknown as AudioContext, { vocals, karaoke, music } as unknown as Record<'vocals' | 'karaoke' | 'music', AudioNode>, {
    onChange: () => changes.push(out.state),
  });
  const withMusic = () => vocals.to.has(music) && vocals.to.size === 1 && karaoke.to.has(music) && karaoke.to.size === 1;
  const apart = () => [...vocals.to].map(n => n.name).join() === 'bridge-in' && [...karaoke.to].map(n => n.name).join() === 'delay'
    && [...karaoke.to][0].to.has(music);
  return { here, out, vocals, karaoke, music, changes, withMusic, apart };
}

describe('listOutputs', () => {
  it('names each output once, and no input', async () => {
    expect(await listOutputs()).toEqual([{ id: 'spk', label: 'Speakers' }, { id: 'hp', label: 'Headphones' }]);
  });
});

describe('createVocalsOutput', () => {
  it('leaves the vocals with the music and makes nothing until a device is picked', async () => {
    const { out, withMusic } = setup();
    out.set(null);
    await settle();
    expect(withMusic()).toBe(true);
    expect([out.state, out.delay, contexts.length]).toEqual(['off', 0, 1]);
  });

  it('sends the vocals to the device, and the music waits for them', async () => {
    const { out, apart, withMusic, changes } = setup();
    out.set(HP);
    expect([out.state, withMusic()]).toEqual(['starting', true]);
    await settle();
    expect([out.state, apart(), contexts[1].sink]).toEqual(['on', true, 'hp']);
    expect(out.delay).toBeCloseTo(BRIDGE_S + 0.25 - 0.05); // (the bridge, and what the headphones take more than the speakers)
    expect(changes).toEqual(['starting', 'on']);

    out.set(null);
    await settle();
    expect([out.state, out.delay, withMusic(), contexts[1].state]).toEqual(['off', 0, true, 'suspended']);
    out.set(HP); // (the second time with the same context)
    await settle();
    expect([out.state, apart(), contexts.length]).toEqual(['on', true, 2]);
  });

  it('holds the vocals instead where the speakers are the slow ones', async () => {
    const { here, out } = setup();
    here.outputLatency = 0.5;
    out.set(HP);
    await settle();
    expect([out.state, out.delay]).toEqual(['on', 0]);
    expect(contexts[1].delays[0].delayTime.value).toBeCloseTo(0.51 - (BRIDGE_S + 0.25));
  });

  it('brings them back when the device goes, and sends them there again when it returns', async () => {
    const { out, apart, withMusic } = setup();
    out.set(HP);
    await settle();
    devices = [speakers];
    heard.devicechange();
    await settle();
    expect([out.state, out.delay, withMusic()]).toEqual(['missing', 0, true]);
    devices = [speakers, phones];
    heard.devicechange();
    await settle();
    expect([out.state, apart()]).toEqual(['on', true]);
  });

  it('knows it by its name when the browser has dealt new ids', async () => {
    devices = [{ ...speakers, deviceId: 'spk2' }, { ...phones, deviceId: 'hp2' }];
    const { out } = setup();
    out.set(HP);
    await settle();
    expect([out.state, contexts[1].sink]).toEqual(['on', 'hp2']);
  });

  it('looks again once the page may use the microphone: no device is named before', async () => {
    devices = [{ ...speakers, deviceId: '', label: '' }];
    const { out, apart } = setup();
    out.set(HP);
    await settle();
    expect(out.state).toBe('missing');
    devices = [speakers, phones];
    permission.onchange?.();
    await settle();
    expect([out.state, apart()]).toEqual(['on', true]);
  });

  it('keeps them with the music until the page has had a tap', async () => {
    tapped = false;
    const { out, apart, withMusic } = setup();
    out.set(HP);
    await settle();
    expect([out.state, withMusic()]).toEqual(['starting', true]);
    tapped = true;
    out.resume();
    await settle();
    expect([out.state, apart()]).toEqual(['on', true]);
  });

  it('says so when the browser will not play there', async () => {
    sinkError = 'NotAllowedError';
    const { out, withMusic } = setup();
    out.set(HP);
    await settle();
    expect([out.state, withMusic()]).toEqual(['failed', true]);
    sinkError = null;
    out.set(HP); // (picked again)
    await settle();
    expect(out.state).toBe('on');
  });

  it('goes from one device to another, and only the last one asked for counts', async () => {
    const { out, apart } = setup();
    out.set(HP);
    await settle();
    out.set(SPK);
    out.set(HP);
    out.set(SPK);
    await settle();
    expect([out.state, apart(), contexts[1].sink, contexts.length]).toEqual(['on', true, 'spk', 2]);
  });

  it('moves the wait only when a device has really become later', async () => {
    const { out, changes } = setup();
    out.set(HP);
    await settle();
    const before = out.delay;
    changes.length = 0;
    contexts[1].outputLatency += 0.004;
    for (let i = 0; i < 20; i++) out.update();
    expect([out.delay, changes.length]).toEqual([before, 0]);
    contexts[1].outputLatency += 0.1;
    for (let i = 0; i < 60; i++) out.update();
    expect(out.delay).toBeGreaterThan(before + 0.08);
    expect(changes.length).toBeGreaterThan(0);
  });

  it('closes its context with the page', async () => {
    const { out } = setup();
    out.set(HP);
    await settle();
    out.close();
    expect([contexts[1].state, Object.keys(heard).length, permission.onchange]).toEqual(['closed', 0, null]);
  });
});
