import { afterEach, describe, it, expect, vi } from 'vitest';
import file from '../vendor/speaker-net/speaker-net-1.bin?inline'; // (a data: address)
import { createSpeakerFilter, createSpeakerNetRun, decodeSpeakerNet, loadSpeakerNet } from './speakerNet';
import { isSpeakerNetOn, syncSpeakerNetFlagFromUrl } from './speakerNetFlag';
import { createExtraSinger } from './extraSingers';
import { createMicStats } from './MicrophoneInput';
import type { MicAudioCallback, PitchCallback } from './MicrophoneInput';
import type { SongPitch } from './songPitch';

const bytes = Uint8Array.from(atob(file.slice(file.indexOf(',') + 1)), c => c.charCodeAt(0)).buffer;
const weights = decodeSpeakerNet(bytes)!;

describe('the network', () => {
  it('gives what the trained one gives for the same input', () => {
    // (the trained one's answers: PyTorch, with the weights rounded to 8 bits as in the file)
    const want = [0.80846, 0.88232, 0.8188, 0.01453, 0, 0, 0.00007, 0.20809, 0.45816, 0.37427, 0.01555, 0];
    const run = createSpeakerNetRun(weights);
    want.forEach((p, w) => {
      const bands = Array.from({ length: 96 }, (_, b) => Math.sin(0.37 * w + 0.21 * b) * 1.5);
      const side = Array.from({ length: 17 }, (_, i) => Math.cos(0.9 * w + 1.7 * i));
      expect(run(bands, w % 4 === 3 ? 0 : 110 * 2 ** (w / 5), side), `window ${w}`).toBeCloseTo(p, 4);
    });
  });

  it('is nothing but its own file', () => {
    expect(decodeSpeakerNet(bytes.slice(0, 1000))).toBeNull();
    expect(decodeSpeakerNet(new ArrayBuffer(bytes.byteLength + 4))).toBeNull();
  });
});

// A made-up song: a voice that changes its note every half second, and a microphone that hears exactly that, 70 ms late
const pitch: SongPitch = { stepS: 0.01, tracks: [Float32Array.from({ length: 3000 }, (_, i) => 1200 * Math.log2(220) + 100 * ((Math.floor(i / 50) * 3) % 8))] };
const heardAt = (t: number) => 2 ** (pitch.tracks[0][Math.round((t - 0.07) * 100)] / 1200);

describe('a microphone\'s filter', () => {
  it('without the sound takes nothing away, and counts what it heard', () => {
    const filter = createSpeakerFilter(pitch, weights);
    for (let t = 1; t < 20; t += 0.03) expect(filter.push(t, heardAt(t), { freq: heardAt(t), volume: 0.05, pos: t })).toBe(false);
    expect(filter.state()).toMatchObject({ net: true, found: true, lag: 0.07, dropped: 0 });
    expect(filter.state().windows).toBeGreaterThan(600);
  });

  it('never takes away a window that has no pitch', () => {
    const filter = createSpeakerFilter(pitch, weights);
    for (let t = 1; t < 10; t += 0.03) {
      filter.pushAudio?.(new Float32Array(480).fill(0.01), t);
      expect(filter.push(t, 0, { freq: 0, volume: 0.01, pos: t })).toBe(false);
    }
    expect(filter.state()).toMatchObject({ windows: 0, dropped: 0 });
  });

  it('without the network is the rule everyone has', () => {
    const filter = createSpeakerFilter(pitch, null);
    let taken = 0;
    for (let t = 1; t < 20; t += 0.03) if (filter.push(t, heardAt(t), { freq: heardAt(t), volume: 0.05, pos: t })) taken++;
    expect(filter.state().net).toBeUndefined();
    expect(taken).toBeGreaterThan(500);
  });
});

describe('another microphone of the page', () => {
  /** what such a microphone sends of the song out of the speakers: its share with a pitch after 10 s */
  const sent = async (withSound: boolean) => {
    let now = 0, hear: MicAudioCallback | null = null, heard: PitchCallback | null = null;
    const notes: number[] = [];
    const ws = { readyState: 1 as const, onmessage: null, sendObj() {}, send(d: string | ArrayBuffer) { if (typeof d !== 'string' && now > 10) notes.push(new DataView(d).getFloat32(1, true)); } };
    const mic = { stats: createMicStats('test'), setOnAudio(fn: MicAudioCallback | null) { hear = fn; }, setOnProcessing(fn: PitchCallback | null) { heard = fn; }, setActive() {}, stopMicInput() {} };
    const singer = createExtraSinger({
      slot: { name: 'Mic 2', deviceId: 'd', color: 1, guestId: 'g', difficulty: 'easy' }, partyId: 'ABCD', songTime: () => now, trial: () => true,
      isSongPlaying: () => true, initMic: async () => mic, keep: ({ onOpen }) => { onOpen(ws, { reconnect: false }); return { close() {} }; },
    });
    await singer.openMic();
    singer.setRecording(pitch, weights);
    // a quiet tone with its overtones, as a speaker across the room gives it
    let phase = 0;
    for (let w = 0; w < 800; w++) {
      now = 0.5 + w * 0.03;
      const hz = heardAt(now);
      const samples = new Float32Array(480).map(() => { phase += 2 * Math.PI * hz / 16000; let x = 0; for (let k = 1; k <= 8; k++) x += Math.sin(k * phase) / k; return 0.004 * x; });
      if (withSound) (hear as MicAudioCallback | null)?.(samples, now);
      (heard as PitchCallback | null)?.({ data: { freq: hz, volume: 0.004, fric: 0, pos: now } });
    }
    singer.close();
    return notes.filter(f => f > 0).length / notes.length;
  };

  it('has the network too, and gives it its own sound', async () => {
    expect(await sent(false)).toBe(1); // nothing to hear: nothing taken away
    expect(await sent(true)).toBeLessThan(0.2);
  });
});

describe('fetching it', () => {
  it('a failure is no network, and is asked for again the next time; then it is kept', async () => {
    expect(await loadSpeakerNet(async () => { throw new Error('offline'); })).toBeNull();
    expect(await loadSpeakerNet(async () => new Response('', { status: 404 }))).toBeNull();
    const ok = vi.fn(async () => new Response(bytes));
    expect(await loadSpeakerNet(ok)).not.toBeNull();
    expect(await loadSpeakerNet(ok)).not.toBeNull();
    expect(ok).toHaveBeenCalledTimes(1);
  });
});

describe('who has it', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('admins, until they turn it off in this browser', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
    const open = (search: string) => { vi.stubGlobal('window', { location: { search } }); syncSpeakerNetFlagFromUrl(); };
    expect(isSpeakerNetOn(null)).toBe(false);
    expect(isSpeakerNetOn({ isAdmin: false })).toBe(false);
    expect(isSpeakerNetOn({ isAdmin: true })).toBe(true);
    open('?speakernet=0');
    expect(isSpeakerNetOn({ isAdmin: true })).toBe(false);
    open('?speakernet=1');
    expect(isSpeakerNetOn({ isAdmin: true })).toBe(true);
    expect(isSpeakerNetOn({ isAdmin: false })).toBe(false);
  });
});
