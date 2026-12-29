import { assert, describe, expect, test, vi } from 'vitest';
import { connectedMics, createExtraSinger, deviceKey, freeDevices, loadExtraMics, micName, nameProblem, namedMic, numbered, realInputs, slotInputs, newExtraMic, saveExtraMics } from './extraSingers';
import type { ExtraSingerState, SingerSocketOptions } from './extraSingers';
import { readTextFile } from './LyricsParser';
import { createMicStats } from './MicrophoneInput';
import { redMicOf } from './micStream';
import type { MicLoss, PitchCallback, ProcessedPitch } from './MicrophoneInput';
import type { ClientMessage } from './WebsocketHandling';

/** A sent binary note (sendPlayerNote sends its ArrayBuffer) */
type Binary = ArrayBuffer;
/** What the stand-in socket was sent: JSON messages parsed, binary notes as { binary } */
type Sent = ClientMessage | { binary: Binary };
/** The stand-in socket: what was sent, and the handler the singer sets */
type FakeSocket = {
  sent: Sent[],
  readyState: WebSocket['readyState'],
  onmessage: ((e: { data: unknown }) => void) | null,
  sendObj(o: ClientMessage): void,
  send(d: string | Binary): void,
};
const fakeSocket = (): FakeSocket => ({
  sent: [],
  readyState: 1, // open
  onmessage: null,
  sendObj(o) { this.sent.push(o); },
  send(d) { this.sent.push(typeof d === 'string' ? JSON.parse(d) : { binary: d }); },
});
/** The server sends the singer `message` */
const receive = (sock: FakeSocket, message: unknown) => {
  assert(sock.onmessage, 'the singer reads no messages');
  sock.onmessage({ data: JSON.stringify(message) });
};
/** The note the singer sent last (the last thing it sent must be one) */
const lastNote = (sock: FakeSocket) => {
  const last = sock.sent.at(-1);
  assert(last && 'binary' in last, 'the last thing sent is no note');
  return last.binary;
};

/** A stand-in microphone: feed() hands the singer a pitch window, as the pipeline would */
const fakeMic = () => {
  let onProcessing: PitchCallback | null = null;
  return {
    stats: createMicStats('test'),
    setOnAudio() {},
    setOnProcessing(fn: PitchCallback | null) { onProcessing = fn; },
    setActive: vi.fn(),
    stopMicInput: vi.fn(),
    feed(data: ProcessedPitch) {
      assert(onProcessing, 'the singer listens to no pitch');
      onProcessing({ data });
    },
  };
};

vi.mock('./bleedController', () => ({
  FALLBACK_DELAY: 0.14,
  createBleedController: () => ({ pushAudio() {}, pushStamp() {}, pushNote() {}, nextDelay: () => 0.1, startSong() {}, state: () => ({ reference: 'none' }), dispose() {} }),
}));

const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: unknown) => m.set(k, String(v)) }; };

describe('extra microphone slots', () => {
  test('stored and read back; bad entries dropped, as many as there are', () => {
    const s = memory();
    const list = [
      { id: 'a', name: 'Mic 2', deviceId: 'dev1', color: 120, guestId: 'mic-a', difficulty: 'hard' },
      { id: 'b', name: 'Mic 3', deviceId: '', color: 'red' },
      { nope: true }, { id: 'c', name: 'C' }, { id: 'd', name: 'D' },
    ];
    // @ts-expect-error -- bad entries on purpose: loading them back must drop them
    saveExtraMics(list, s);
    const back = loadExtraMics(s);
    expect(back.map(x => x.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(back[0]).toEqual(list[0]);
    expect(back[1]).toMatchObject({ deviceId: null, color: null });
    expect(back[1].guestId).toMatch(/^mic-/); // each microphone scores under a guest id of its own
    expect(loadExtraMics({ getItem: () => 'not json' })).toEqual([]);
  });

  test('a slot from before each had its own level keeps the one it sang at, the page\'s', () => {
    vi.stubGlobal('localStorage', { getItem: () => 'veryHard' });
    const stored = JSON.stringify([{ id: 'a', name: 'Mic 2' }, { id: 'b', name: 'Mic 3', difficulty: 'nightmare' }, { id: 'c', name: 'Mic 4', difficulty: 'easy' }]);
    expect(loadExtraMics({ getItem: () => stored }).map(s => s.difficulty)).toEqual(['veryHard', 'veryHard', 'easy']);
    vi.unstubAllGlobals();
  });

  test('a new slot takes the first free name and a colour nobody wears', () => {
    const first = newExtraMic([], { taken: ['Ann', 'mic 2'], palette: [10, 20, 30], usedColors: [10] });
    expect(first.name).toBe('Mic 3');
    expect(first.color).toBe(20);
    const second = newExtraMic([first], { palette: [10, 20, 30], usedColors: [10], label: n => `Micro ${n}` });
    expect(second.name).toBe('Micro 2');
    expect(second.color).toBe(30);
    expect(second.guestId).not.toBe(first.guestId);
    expect(second.difficulty).toBe('easy'); // a new singer, whatever the page's is
  });

  test('every microphone once: what one uses is not offered to the others', () => {
    // Chrome: the default microphone a second time under 'default' (and 'communications')
    const devices = [
      { deviceId: 'default', groupId: 'g1', label: 'Default - USB Mic (Blue)' },
      { deviceId: 'communications', groupId: 'g2', label: 'Communications - Headset (Jabra)' },
      { deviceId: 'blue', groupId: 'g1', label: 'USB Mic (Blue)' },
      { deviceId: 'jabra', groupId: 'g2', label: 'Headset (Jabra)' },
      { deviceId: 'cam', groupId: 'g3', label: 'Webcam' },
    ];
    expect(deviceKey(null, devices)).toBe('blue');
    expect(deviceKey('default', devices)).toBe('blue');
    expect(deviceKey('communications', devices)).toBe('jabra');
    expect(deviceKey('cam', devices)).toBe('cam');
    // the page's own microphone on the default (the blue one), another on the webcam: the jabra is left
    const forNew = freeDevices(devices, [null, 'cam']);
    expect(forNew.free.map(d => d.deviceId)).toEqual(['jabra']);
    expect(forNew.defaultFree).toBe(false);
    // the webcam's own row still offers the webcam
    expect(freeDevices(devices, [null], 'cam').free.map(d => d.deviceId)).toEqual(['jabra', 'cam']);
    // Firefox: no alias entries, the default is the first input
    const ff = [{ deviceId: 'a', groupId: 'x', label: 'A' }, { deviceId: 'b', groupId: 'y', label: 'B' }];
    expect(freeDevices(ff, [null]).free.map(d => d.deviceId)).toEqual(['b']);
    expect(newExtraMic([], { device: 'b' }).deviceId).toBe('b');
  });

  test("a receiver's red microphone is one like any other: stored, and in nobody's way but its own", () => {
    const s = memory();
    const red = newExtraMic([], { device: redMicOf('usb') });
    saveExtraMics([red], s);
    expect(loadExtraMics(s)).toEqual([red]);
    const devices = [{ deviceId: 'usb', groupId: 'g', label: 'Wireless Mic (1415:0020)' }, { deviceId: 'cam', groupId: 'h', label: 'Webcam' }];
    expect(deviceKey(red.deviceId, devices)).toBe(red.deviceId);
    expect(freeDevices(devices, slotInputs([red])).defaultFree).toBe(true); // (the default is the blue one)
  });

  test("a guest in the page's own singer's place: on its input, named from 1, kept in this tab only", () => {
    const s = memory(), tab = memory();
    const guest = newExtraMic([], { first: true });
    expect(guest).toMatchObject({ first: true, deviceId: null, name: 'Mic 1' });
    const ben = newExtraMic([guest], { device: 'cam' });
    expect(ben).not.toHaveProperty('first');
    expect(ben.name).toBe('Mic 2');
    expect(slotInputs([guest, ben])).toEqual(['cam']);
    saveExtraMics([ben, guest], s, tab);
    expect(loadExtraMics(s, tab)).toEqual([guest, ben]);
    expect(loadExtraMics(s, memory())).toEqual([ben]); // another evening: the first microphone is the account's again
    saveExtraMics([ben], s, tab);
    expect(loadExtraMics(s, tab)).toEqual([ben]);
  });

  test('a name for the panel: no USB numbers', () => {
    expect(micName('Webcam C920 (046d:082d)')).toBe('Webcam C920');
    expect(micName('Mikrofon (High Definition Audio Device)')).toBe('Mikrofon (High Definition Audio Device)');
    expect(micName('Wireless Mic #012000304 (1415:0020)')).toBe('Wireless Mic #012000304');
    expect(micName('')).toBe('');
  });

  test('the real inputs: no aliases, none without an id', () => {
    const input = (deviceId: string) => ({ deviceId, groupId: 'g', label: 'Mic' });
    expect(realInputs([input('default'), input('communications'), input('a'), input('')]).map(d => d.deviceId)).toEqual(['a']);
  });

  test('the microphones there are: a receiver, told by its name, is two', () => {
    const input = (deviceId: string, label: string) => ({ deviceId, groupId: deviceId, label });
    const usb = 'Wireless Mic #012000304 (1415:0020)';
    expect(connectedMics([input('default', `Default - ${usb}`), input('usb', usb), input('cam', 'Webcam')])).toEqual([
      { id: 'usb', label: usb, singstar: 'blue' }, { id: redMicOf('usb'), label: usb, singstar: 'red' }, { id: 'cam', label: 'Webcam' },
    ]);
    expect(connectedMics([input('', '')])).toEqual([]); // the microphone is not allowed yet
    // the default one is found by its name where its group is another
    expect(deviceKey(null, [{ ...input('default', `Default - ${usb}`), groupId: 'x' }, { ...input('cam', 'Webcam'), groupId: 'c' }, { ...input('usb', usb), groupId: 'u' }])).toBe('usb');
    // two receivers behind a webcam: both pairs whole and first
    const other = 'Wireless Mic #012000777 (1415:0020)';
    expect(connectedMics([input('cam', 'Webcam'), input('usb', usb), input('usb2', other)]).map(m => [m.id, m.singstar])).toEqual([
      ['usb', 'blue'], ['usb#red', 'red'], ['usb2', 'blue'], ['usb2#red', 'red'], ['cam', undefined]]);
    expect(numbered(['Blue', 'Red', 'Blue', 'Red', 'Webcam'])).toEqual(['Blue 1', 'Red 1', 'Blue 2', 'Red 2', 'Webcam']);
  });

  test('names: empty, or taken by someone in the party or another slot', () => {
    const list = [{ id: 'a', name: 'Mic 2' }, { id: 'b', name: 'Mic 3' }];
    expect(nameProblem('  ', 'a', list)).toBe('empty');
    expect(nameProblem('bob', 'a', list, ['Bob'])).toBe('taken');
    expect(nameProblem('Mic 3', 'a', list)).toBe('taken');
    expect(nameProblem('Mic 2', 'a', list)).toBeNull(); // its own name
  });
});

describe('an extra microphone as a singer', () => {
  const setup = ({ playing = true, fail = null, songKey }: { playing?: boolean, fail?: Error | null, songKey?: () => number } = {}) => {
    const sock = fakeSocket();
    const keep = vi.fn(({ onOpen }: SingerSocketOptions) => { onOpen(sock, { reconnect: false }); return { close: vi.fn() }; });
    const mic = fakeMic();
    const initMic = vi.fn(async () => { if (fail) throw fail; return mic; });
    const states: ExtraSingerState[] = [];
    const singer = createExtraSinger({
      slot: { name: 'Mic 2', deviceId: 'dev2', color: 200, guestId: 'mic-x', difficulty: 'easy' }, partyId: 'ABCD',
      songTime: () => 12.5, isSongPlaying: () => playing, songKey, onState: st => states.push(st), initMic, keep,
    });
    // (the pitch as far as the singer reads it: no level)
    return { singer, sock, keep, mic, initMic, states, pitch: (data: Omit<ProcessedPitch, 'volume'>) => mic.feed({ volume: 0, ...data }) };
  };

  test('joins as its own extra seat and sends its notes at the song time, less its delay', async () => {
    const { singer, sock, initMic, mic, states, pitch } = setup();
    expect(sock.sent[0]).toEqual({ type: 'party:join', data: expect.objectContaining({ partyId: 'ABCD', username: 'Mic 2', color: 200, guestId: 'mic-x', extra: true }) });
    await singer.openMic();
    expect(initMic).toHaveBeenCalledWith(expect.objectContaining({ deviceId: 'dev2' }));
    expect(mic.setActive).toHaveBeenCalledWith(true);
    expect(states.at(-1)).toMatchObject({ phase: 'on', error: null });
    pitch({ freq: 220, fric: 0, pos: 3 });
    const note = lastNote(sock);
    const view = new DataView(note);
    expect(view.getFloat32(1, true)).toBeCloseTo(220);
    expect(view.getFloat32(5, true)).toBeCloseTo(12.4); // 12.5 - 0.1
    singer.close();
    expect(mic.stopMicInput).toHaveBeenCalled();
    expect(sock.sent.at(-1)).toEqual({ type: 'party:leave', data: {} });
  });

  test("in the page's own singer's place: the part chosen on the page, drawn there at once", async () => {
    const sock = fakeSocket(), mic = fakeMic(), drawn: number[][] = [], early: number[][] = [];
    let provisional: ((hz: number) => void) | null = null, part = 2, playing = true;
    const initMic = vi.fn(async () => ({ ...mic, setOnProvisional(fn: ((hz: number) => void) | null) { provisional = fn; } }));
    const singer = createExtraSinger({
      slot: { name: 'Anna', deviceId: 'dev1', first: true, color: 200, guestId: 'mic-a', difficulty: 'easy' }, partyId: 'ABCD', part: () => part,
      songTime: () => 12.5, isSongPlaying: () => playing, initMic, keep: ({ onOpen }) => { onOpen(sock, { reconnect: false }); return { close: vi.fn() }; },
      onNote: (freq, t) => drawn.push([freq, t]), onEarly: (freq, t) => early.push([freq, t]),
    });
    expect(sock.sent[0]).toEqual({ type: 'party:join', data: expect.objectContaining({ username: 'Anna', part: 2, extra: true }) });
    await singer.openMic();
    expect(initMic).toHaveBeenCalledWith(expect.objectContaining({ deviceId: 'dev1', provisional: true }));
    mic.feed({ volume: 0, freq: 220, fric: 0, pos: 3 });
    const sent = new DataView(lastNote(sock));
    // (what is drawn at once must be the very number the server sends back, or the note would be there twice)
    expect(drawn.map(([freq, t]) => [Math.fround(freq), Math.fround(t)])).toEqual([[sent.getFloat32(1, true), sent.getFloat32(5, true)]]);
    assert(provisional, 'nothing listens to the early pitches');
    const ahead: (hz: number) => void = provisional;
    ahead(221);
    expect(early).toEqual([[221, 12.4]]); // taken back by the last note's delay
    playing = false;
    ahead(222);
    expect(early).toHaveLength(1);
    singer.setPart(part = 1);
    expect(sock.sent.at(-1)).toEqual({ type: 'player:part', data: { part: 1 } });
    singer.close();
  });

  test('gets its singer\'s name: the seat stays, a rejoin comes under it, its voice on the speakers moves along', async () => {
    const sock = fakeSocket(), track = {} as MediaStreamTrack, voices: [boolean, string][] = [];
    let rejoin = () => {};
    const singer = createExtraSinger({
      slot: { name: 'Mic 2', deviceId: 'dev2', color: 200, guestId: 'mic-x', difficulty: 'easy' }, partyId: 'ABCD', songTime: () => 1, isSongPlaying: () => true,
      initMic: async () => ({ ...fakeMic(), track }), voice: { onTrack: (tr, name) => voices.push([!!tr, name]) },
      keep: ({ onOpen }) => { rejoin = () => onOpen(sock, { reconnect: true }); onOpen(sock, { reconnect: false }); return { close: vi.fn() }; },
    });
    await singer.openMic();
    singer.setVoice(true);
    voices.length = 0;
    singer.rename('Bea');
    expect(sock.sent.at(-1)).toEqual({ type: 'player:name', data: { name: 'Bea' } });
    expect(voices).toEqual([[false, 'Mic 2'], [true, 'Bea']]);
    rejoin();
    expect(sock.sent.at(-1)).toMatchObject({ type: 'party:join', data: { username: 'Bea' } });
    const before = sock.sent.length;
    singer.rename('Bea');
    expect(sock.sent).toHaveLength(before);
    singer.close();
  });

  test('a new slot still has the name it was given, until one is typed', () => {
    const slot = newExtraMic([]);
    expect(slot.auto).toBe(true);
    const bea = namedMic(slot, 'Bea');
    expect(bea).not.toHaveProperty('auto');
    expect(bea).toMatchObject({ id: slot.id, guestId: slot.guestId, name: 'Bea' });
  });

  test('any other microphone has no early pitches and says no part', async () => {
    const { singer, sock, initMic } = setup();
    await singer.openMic();
    expect(initMic).toHaveBeenCalledWith(expect.not.objectContaining({ provisional: true }));
    expect(JSON.parse(JSON.stringify(sock.sent[0]))).not.toHaveProperty('data.part');
    singer.close();
  });

  test("a song played in another key: the sung pitch goes out in the chart's", async () => {
    let key = 2;
    const { singer, sock, pitch } = setup({ songKey: () => key });
    await singer.openMic();
    pitch({ freq: 220 * 2 ** (2 / 12), fric: 0, pos: 3 }); // an A3 of the chart, sung two semitones up with the music
    expect(new DataView(lastNote(sock)).getFloat32(1, true)).toBeCloseTo(220, 3);
    key = 0;
    pitch({ freq: 220, fric: 0, pos: 4 });
    expect(new DataView(lastNote(sock)).getFloat32(1, true)).toBeCloseTo(220, 3);
    singer.close();
  });

  test('switched off while its microphone still opens: that one is let go of as it comes', async () => {
    const { singer, mic, states } = setup();
    const opening = singer.openMic();
    singer.closeMic();
    await opening;
    expect(mic.stopMicInput).toHaveBeenCalledTimes(1);
    expect(states.at(-1)?.phase).toBe('off');
  });

  test('sings at its own level: joins with it, changes it once, and a rejoin keeps it', () => {
    let open: SingerSocketOptions['onOpen'] = () => {};
    const keep = vi.fn((options: SingerSocketOptions) => { open = options.onOpen; return { close: vi.fn() }; });
    const singer = createExtraSinger({ slot: { name: 'Mic 2', deviceId: null, color: 1, guestId: 'g', difficulty: 'veryHard' }, partyId: 'ABCD', songTime: () => 0, isSongPlaying: () => true, keep });
    const sock = fakeSocket();
    open(sock, { reconnect: false });
    expect(sock.sent[0]).toEqual({ type: 'party:join', data: expect.objectContaining({ difficulty: 'veryHard' }) });
    singer.setDifficulty('veryHard');
    expect(sock.sent).toHaveLength(1);
    singer.setDifficulty('medium');
    expect(sock.sent[1]).toEqual({ type: 'player:difficulty', data: { difficulty: 'medium' } });
    const again = fakeSocket();
    open(again, { reconnect: true });
    expect(again.sent[0]).toEqual({ type: 'party:join', data: expect.objectContaining({ difficulty: 'medium' }) });
  });

  test('says whether it is on, with the join and when that changes', () => {
    const sock = fakeSocket();
    let rejoin = () => {};
    const singer = createExtraSinger({
      slot: { name: 'Mic 2', deviceId: 'dev2', color: 200, guestId: 'mic-x', difficulty: 'easy' }, partyId: 'ABCD', songTime: () => 1, isSongPlaying: () => true,
      initMic: async () => fakeMic(), keep: ({ onOpen }) => { rejoin = () => onOpen(sock, { reconnect: true }); onOpen(sock, { reconnect: false }); return { close() {} }; },
    });
    expect(sock.sent[0]).toMatchObject({ type: 'party:join', data: { singing: false } });
    singer.setSinging(true);
    singer.setSinging(true);
    expect(sock.sent.slice(1)).toEqual([{ type: 'player:singing', data: { on: true } }]);
    rejoin();
    expect(sock.sent.at(-1)).toMatchObject({ type: 'party:join', data: { singing: true } });
    singer.close();
  });

  test('nothing is sent while the song is paused; a refused name and a failed microphone are reported', async () => {
    const paused = setup({ playing: false });
    await paused.singer.openMic();
    const before = paused.sock.sent.length;
    paused.pitch({ freq: 220, fric: 0, pos: 3 });
    expect(paused.sock.sent.length).toBe(before);
    receive(paused.sock, { type: 'error', data: { code: 'name_taken' } });
    expect(paused.states.at(-1)?.error).toBe('taken');
    receive(paused.sock, { type: 'error', data: { code: 'joining_closed' } });
    expect(paused.states.at(-1)?.error).toBe('closed');
    receive(paused.sock, { type: 'ping:request', data: { serverTs: 5 } });
    expect(paused.sock.sent.at(-1)).toEqual({ type: 'ping:reply', data: { serverTs: 5 } });

    const broken = setup({ fail: Object.assign(new Error('no'), { name: 'NotAllowedError' }) });
    await broken.singer.openMic();
    expect(broken.states.at(-1)).toMatchObject({ phase: 'off', error: 'denied' });
  });

  test('another colour: told to the party at once, and again as it rejoins', () => {
    const sock = fakeSocket();
    let rejoin = () => {};
    const singer = createExtraSinger({
      slot: { name: 'Mic 2', deviceId: 'dev2', color: 200, guestId: 'mic-x', difficulty: 'easy' }, partyId: 'ABCD', songTime: () => 1, isSongPlaying: () => true,
      initMic: async () => fakeMic(), keep: ({ onOpen }) => { rejoin = () => onOpen(sock, { reconnect: true }); onOpen(sock, { reconnect: false }); return { close() {} }; },
    });
    singer.setColor(45);
    singer.setColor(45);
    expect(sock.sent.slice(1)).toEqual([{ type: 'player:color', data: { color: 45 } }]);
    rejoin();
    expect(sock.sent.at(-1)).toMatchObject({ type: 'party:join', data: { color: 45 } });
    singer.close();
  });

  describe('its microphone goes away mid-song', () => {
    type InitOptions = { deviceId?: string, onLost?: (why: MicLoss) => void };
    const lossSetup = ({ defaultFree = false }: { defaultFree?: boolean } = {}) => {
      let playing = true;
      let plugged = true;
      const opened: { options: InitOptions, mic: ReturnType<typeof fakeMic> & { track: MediaStreamTrack } }[] = [];
      const initMic = vi.fn(async (options: InitOptions) => {
        if (options.deviceId && !plugged) throw Object.assign(new Error('gone'), { name: 'OverconstrainedError' });
        const mic = { ...fakeMic(), track: { label: options.deviceId ?? 'built-in' } as MediaStreamTrack };
        opened.push({ options, mic });
        return mic;
      });
      const onLoss = vi.fn();
      const onTrack = vi.fn();
      const singer = createExtraSinger({
        slot: { name: 'Mic 2', deviceId: 'usb', color: 1, guestId: 'g', difficulty: 'easy' }, partyId: 'ABCD', songTime: () => 1,
        isSongPlaying: () => playing, defaultFree: async () => defaultFree, onLoss, voice: { onTrack }, initMic,
        keep: ({ onOpen }) => { onOpen(fakeSocket(), { reconnect: false }); return { close() {} }; },
      });
      singer.setVoice(true);
      return {
        singer, initMic, opened, onLoss, onTrack,
        lose: (why: MicLoss = 'device') => opened.at(-1)?.options.onLost?.(why),
        plug: (on: boolean) => { plugged = on; }, play: (on: boolean) => { playing = on; singer.setActive(on); },
      };
    };
    const settle = () => new Promise(resolve => setTimeout(resolve));

    test('only interrupted: the same one again, without a word, its voice too', async () => {
      const s = lossSetup();
      await s.singer.openMic();
      s.lose();
      expect(s.opened[0].mic.stopMicInput).toHaveBeenCalledTimes(1);
      expect(s.onTrack).toHaveBeenLastCalledWith(null, 'Mic 2');
      await settle();
      expect(s.singer.state).toMatchObject({ phase: 'on', error: null });
      expect(s.onTrack).toHaveBeenLastCalledWith(s.opened[1].mic.track, 'Mic 2');
      expect(s.onLoss).not.toHaveBeenCalled();
    });

    test('unplugged: off and told once, not a copy of a microphone in use; back when the song goes on with it plugged in', async () => {
      const s = lossSetup();
      await s.singer.openMic();
      s.plug(false);
      s.lose();
      await settle();
      expect(s.singer.state).toMatchObject({ phase: 'off', error: 'noDevice' });
      s.play(false);
      s.play(true);
      await settle();
      expect(s.onLoss.mock.calls).toEqual([['off']]);
      s.plug(true);
      s.play(true);
      await settle();
      expect(s.singer.state).toMatchObject({ phase: 'on', error: null });
      expect(s.onLoss).toHaveBeenCalledTimes(1);
    });

    test('unplugged with the default microphone free: that one, and told', async () => {
      const s = lossSetup({ defaultFree: true });
      await s.singer.openMic();
      s.plug(false);
      s.lose();
      await settle();
      expect(s.singer.state.phase).toBe('on');
      expect(s.opened.at(-1)?.options.deviceId).toBeUndefined();
      expect(s.onLoss.mock.calls).toEqual([['default']]);
    });

    test('nothing opens while no song plays, nor once it was closed', async () => {
      const s = lossSetup();
      await s.singer.openMic();
      s.play(false);
      s.lose();
      await settle();
      expect(s.initMic).toHaveBeenCalledTimes(1);
      s.singer.closeMic();
      s.play(true);
      await settle();
      expect(s.initMic).toHaveBeenCalledTimes(1);
    });

    test('coming and going: three times a minute, then off', async () => {
      const s = lossSetup();
      await s.singer.openMic();
      for (let i = 0; i < 6; i++) { s.lose(); await settle(); }
      expect(s.opened).toHaveLength(4);
      expect(s.singer.state).toMatchObject({ phase: 'off', error: 'noDevice' });
      expect(s.onLoss.mock.calls).toEqual([['off']]);
    });

    test('no pitch detector any more: off and told', async () => {
      const s = lossSetup();
      await s.singer.openMic();
      s.lose('pitch');
      await settle();
      expect(s.opened).toHaveLength(1);
      expect(s.singer.state).toMatchObject({ phase: 'off', error: 'failed' });
      expect(s.onLoss.mock.calls).toEqual([['pitch']]);
    });
  });

  test('talking near it, not singing along the chart, goes out without its pitch (singingGate.js)', async () => {
    // lines of four half-second notes, two seconds of rest between them
    const rows = ['#BPM:150', '#GAP:0'];
    for (let l = 0; l < 12; l++) { for (let i = 0; i < 4; i++) rows.push(`: ${l * 40 + i * 5} 4 ${10 + i} la `); rows.push(`- ${l * 40 + 20}`); }
    const ld = await readTextFile([...rows, 'E'].join('\n'));
    let now = 0;
    const sock = fakeSocket();
    const mic = fakeMic();
    const singer = createExtraSinger({
      slot: { name: 'Mic 2', deviceId: 'd', color: 1, guestId: 'g', difficulty: 'easy' }, partyId: 'ABCD', songTime: () => now, chart: () => ld,
      isSongPlaying: () => true, initMic: async () => mic, keep: ({ onOpen }) => { onOpen(sock, { reconnect: false }); return { close() {} }; },
    });
    await singer.openMic();
    // syllables of 0.2 s every 0.3 s, gliding down, whatever the song does
    for (now = 0; now < 40; now += 0.03) {
      const phase = (now % 0.3) / 0.2;
      const hz = phase < 1 ? 190 * 2 ** (-3 * phase / 12) : 0;
      mic.feed({ freq: hz, volume: 0, fric: 0, pos: now, hzFirst: hz && hz * 2 ** (0.6 / 12), hzLast: hz });
    }
    const sent = sock.sent.flatMap(s => ('binary' in s ? [new DataView(s.binary)] : []));
    const late = sent.filter(v => v.getFloat32(5, true) > 10);
    expect(late.length).toBeGreaterThan(500);
    expect(late.every(v => v.getFloat32(1, true) === 0)).toBe(true);
    singer.close();
  });
});

describe("an extra microphone's voice on the host's speakers", () => {
  const voiceSetup = (kind: 'link' | 'local') => {
    const sock = fakeSocket();
    const keep = vi.fn(({ onOpen }: SingerSocketOptions) => { onOpen(sock, { reconnect: false }); return { close: vi.fn() }; });
    const track = { id: 'mic-track' } as MediaStreamTrack;
    const mic = { ...fakeMic(), track };
    const link = { setWanted: vi.fn(), setTrack: vi.fn(), setActive: vi.fn(), hostBack: vi.fn(), handleSignal: vi.fn(), close: vi.fn(), state: { phase: 'off' as const, route: null, rttMs: null, reason: null } };
    let linkSend: ((s: { link: string; bye?: true }) => boolean) | null = null;
    let linkState: ((s: { phase: 'on'; route: null; rttMs: null; reason: null }) => void) | null = null;
    const onTrack = vi.fn();
    const states: ExtraSingerState[] = [];
    const singer = createExtraSinger({
      slot: { name: 'Mic 2', deviceId: 'dev2', color: 200, guestId: 'mic-x', difficulty: 'easy' }, partyId: 'ABCD',
      songTime: () => 1, isSongPlaying: () => true, onState: st => states.push(st), initMic: async () => mic, keep,
      voice: kind === 'link' ? { link: (send, onState) => { linkSend = send; linkState = onState; return link; } } : { onTrack },
    });
    return { singer, sock, link, onTrack, states, track, send: () => linkSend, report: () => linkState };
  };

  test('on a phone: a connection of its own over its own socket, given the track once the microphone is open', async () => {
    const { singer, sock, link, states, track, send, report } = voiceSetup('link');
    singer.setVoice(true);
    expect(link.setWanted).toHaveBeenCalledWith(true);
    await singer.openMic();
    expect(link.setTrack).toHaveBeenLastCalledWith(track);
    expect(link.setActive).toHaveBeenLastCalledWith(true);
    expect(send()?.({ link: 'x', bye: true })).toBe(true);
    expect(sock.sent.at(-1)).toEqual({ type: 'rtc:signal', data: { link: 'x', bye: true } });
    receive(sock, { type: 'rtc:signal', data: { from: 'Host', link: 'x', candidate: null } });
    expect(link.handleSignal).toHaveBeenCalledWith({ from: 'Host', link: 'x', candidate: null });
    receive(sock, { type: 'party:host_status', data: { connected: false } });
    receive(sock, { type: 'party:host_status', data: { connected: true } });
    expect(link.hostBack).toHaveBeenCalledTimes(1);
    report()?.({ phase: 'on', route: null, rttMs: null, reason: null });
    expect(states.at(-1)?.voice).toBe('on');
    singer.closeMic();
    expect(link.setTrack).toHaveBeenLastCalledWith(null);
    singer.close();
    expect(link.close).toHaveBeenCalled();
  });

  test("on the host's page: its track straight to the mixer while wanted and open", async () => {
    const { singer, onTrack, track } = voiceSetup('local');
    await singer.openMic();
    expect(onTrack).toHaveBeenLastCalledWith(null, 'Mic 2');
    singer.setVoice(true);
    expect(onTrack).toHaveBeenLastCalledWith(track, 'Mic 2');
    singer.closeMic();
    expect(onTrack).toHaveBeenLastCalledWith(null, 'Mic 2');
    await singer.openMic();
    expect(onTrack).toHaveBeenLastCalledWith(track, 'Mic 2');
    singer.setVoice(false);
    expect(onTrack).toHaveBeenLastCalledWith(null, 'Mic 2');
    singer.close();
  });
});
