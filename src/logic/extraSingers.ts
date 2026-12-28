/**
 * More microphones on one device (the microphone panel's advanced part).
 *
 * Every extra microphone is a singer of its own in the party: its own input
 * device, pitch detector and delay measurement, and its own connection, joined
 * under its own name with its own guest id. The server
 * scores it like anyone else's phone, and the page's account never gets its
 * points (`extra` on the join).
 *
 * One input cannot be split into voices afterwards (two people singing the same
 * melody into one microphone stay one singer; measured 2026-10-08): separate
 * microphones are what makes separate scores. A SingStar receiver has them: two
 * microphones on one stereo input, one per channel. The page's own microphone is
 * then the blue one (the first channel), and a slot marked `red` the other.
 */
import { initMicInput, micErrorKind } from './MicrophoneInput';
import { createAttemptLimit, isSingstar } from './micStream';
import { createBleedController, FALLBACK_DELAY } from './bleedController';
import { DEFAULT_DIFFICULTY, isDifficulty, loadDifficulty } from './difficulty';
import { createSingingGate } from './singingGate';
import { toChartKey } from './songKey';
import { createRecordingVoice, type RecordingVoice } from './recordingVoice';
import type { SongPitch } from './songPitch';
import { keepWebSocket, sendPartyJoin, sendPartyLeave, sendPingReply, sendPlayerDifficulty, sendPlayerNote, sendRtcSignal } from './WebsocketHandling';
import { socketUrl } from './sites';
import { randomId } from './sessionId';
import type { MicErrorKind, MicInput, MicLoss, MicStats, ProcessedPitch } from './MicrophoneInput';
import type { BleedController } from './bleedController';
import type { Difficulty } from './difficulty';
import type { GateLyrics } from './singingGate';
import type { KeptWebSocket, PartySocket } from './WebsocketHandling';
import type { PartyServerMessage } from '../types/party-messages';
import type { VoiceLink, VoiceLinkPhase, VoiceLinkState, VoiceSignal } from './voiceLink';

export const NAME_MAX = 24;
const STORE_KEY = 'singspree_extra_mics';

/** One extra microphone of this device, as stored */
export interface ExtraMicSlot {
  id: string;
  name: string;
  /** null: the default microphone */
  deviceId: string | null;
  /** a SingStar receiver's red microphone: the second channel of the page's own input, whatever that is (deviceId stays null) */
  red?: true;
  color: number | null;
  /** the guest id it scores under */
  guestId: string;
  /** the level it sings at, its own */
  difficulty: Difficulty;
}

/** What deviceKey and freeDevices read of an input (enumerateDevices) */
export type InputDevice = Pick<MediaDeviceInfo, 'deviceId' | 'groupId' | 'label'>;

/** Why a slot's name cannot be used (nameProblem) */
export type NameProblem = 'empty' | 'taken';

/** The page's stems as syncBleedSong reads them: decoded ones have `buffers`, streamed ones `urls` */
export interface BleedStems {
  loaded: boolean;
  /** whose stems they are */
  songId?: string;
  buffers?: { karaoke: AudioBuffer } | null;
  urls?: { karaoke: string } | null;
}

/** The part of a running microphone (initMicInput) an extra singer uses (its track: for the voices on the speakers) */
export type ExtraMic = Pick<MicInput, 'stats' | 'setOnAudio' | 'setOnProcessing' | 'setActive' | 'stopMicInput'> & Partial<Pick<MicInput, 'track' | 'voiceTrack'>>;

/** What an extra singer uses of its socket (keepWebSocket's PartySocket) */
export type SingerSocket = Pick<PartySocket, 'sendObj' | 'send' | 'readyState' | 'onmessage'>;

/** keepWebSocket's options as an extra singer gives them: its socket, handed over on every (re)connect */
export interface SingerSocketOptions {
  onOpen: (ws: SingerSocket, info: { reconnect: boolean }) => void;
  onDown?: () => void;
  /** the socket's address at the party's site (sites.ts socketUrl) */
  url?: string;
}

/**
 * What became of a microphone that went away mid-song, for a notice: the
 * default one took its place, it is off, or it is off for want of a pitch
 * detector (the page's own microphone says the same: PartyPage)
 */
export type MicLossNotice = 'default' | 'off' | 'pitch';

/** An extra singer's state for the mic panel */
export interface ExtraSingerState {
  phase: 'off' | 'starting' | 'on';
  /** 'taken': the name is someone else's; 'closed': the party takes nobody new; else why the microphone failed */
  error: null | 'taken' | 'closed' | MicErrorKind;
  stats: MicStats | null;
  /** its voice on the host's speakers (voiceLink.ts): left out where it has no connection of its own */
  voice?: VoiceLinkPhase;
}

/**
 * An extra microphone's voice on the host's speakers: on a phone, a connection
 * of its own to the host's page over its own socket (`link`); on the host's
 * page, the page's mixer takes the microphone directly (`onTrack`: its track
 * while open and wanted, null otherwise).
 */
export interface ExtraVoice {
  link?: (send: (signal: VoiceSignal) => boolean, onState: (state: VoiceLinkState) => void) => VoiceLink;
  onTrack?: (track: MediaStreamTrack | null) => void;
}

/** An extra microphone as a singer (createExtraSinger) */
export interface ExtraSinger {
  readonly state: ExtraSingerState;
  /** opens the microphone (does nothing while open or opening) */
  openMic(): Promise<void> | null;
  /** this microphone's level changed: at once, for the song so far too */
  setDifficulty(level: Difficulty): void;
  closeMic(): void;
  /** song playing or paused: the pipeline runs or idles, like the page's own */
  setActive(on: boolean): void;
  /** the song the page plays and its stems: the delay is measured against them */
  syncSong(songId: string | undefined, stems: BleedStems | null): void;
  /** the song's pitch tracks (null: none): the speakers are told from someone singing into this microphone (recordingVoice.ts) */
  setRecording(pitch: SongPitch | null): void;
  /** its voice on the host's speakers: wanted (the singer's switch, the party's voices) or not */
  setVoice(on: boolean): void;
  /** for good (slot removed, page left): the seat goes with it */
  close(): void;
}

/** the slots as stored: [{ id, name, deviceId, color, guestId, difficulty }] (bad entries dropped) */
export function loadExtraMics(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): ExtraMicSlot[] {
  try {
    const list: unknown = JSON.parse(storage?.getItem(STORE_KEY) || '[]');
    if (!Array.isArray(list)) return [];
    return list.filter(s => s && typeof s.id === 'string' && typeof s.name === 'string')
      .map((s): ExtraMicSlot => ({
        id: s.id,
        name: s.name.slice(0, NAME_MAX),
        deviceId: typeof s.deviceId === 'string' && s.deviceId ? s.deviceId : null,
        ...(s.red === true && { red: true }),
        color: typeof s.color === 'number' ? s.color : null,
        guestId: typeof s.guestId === 'string' && s.guestId ? s.guestId : `mic-${randomId()}`,
        // (a slot from when they all sang at the page's level keeps singing at it)
        difficulty: isDifficulty(s.difficulty) ? s.difficulty : loadDifficulty(),
      }));
  } catch {
    return [];
  }
}

export function saveExtraMics(list: readonly ExtraMicSlot[], storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try { storage?.setItem(STORE_KEY, JSON.stringify(list)); } catch { /* private mode: for this page only */ }
}

// Chrome lists the default and the communications microphone a second time under these ids
const ALIASES = new Set(['default', 'communications']);

/**
 * The microphone a choice means: a real device's id for Chrome's "Default"
 * alias (null or 'default': the device it stands for, same group and label;
 * else the first input, as in Firefox), the id itself otherwise.
 *   devices: enumerateDevices() inputs
 */
export function deviceKey(deviceId: string | null, devices: readonly InputDevice[]): string {
  const id = deviceId || 'default';
  if (!ALIASES.has(id)) return id;
  const alias = devices.find(d => d.deviceId === id);
  const real = devices.filter(d => !ALIASES.has(d.deviceId));
  const meant = alias && real.find(d => d.groupId === alias.groupId && d.label && alias.label.endsWith(d.label));
  return (meant ?? real[0])?.deviceId ?? id;
}

/** The real devices among these, without Chrome's aliases; none before the microphone is allowed (they have no id yet) */
export const realInputs = <D extends InputDevice>(devices: readonly D[]): D[] => devices.filter(d => d.deviceId && !ALIASES.has(d.deviceId));

/** A microphone's name for the panel: without the USB numbers Chrome and Edge add; a SingStar receiver, whose own name does not say so, by that */
export const micName = (label: string): string => {
  const name = label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, '');
  return isSingstar(label) ? `SingStar (${name})` : name;
};

/** The inputs these slots use for themselves (ids, null for the default): a red microphone is on the page's own */
export const slotInputs = (slots: readonly Pick<ExtraMicSlot, 'deviceId' | 'red'>[]): (string | null)[] =>
  slots.filter(s => !s.red).map(s => s.deviceId);

/**
 * Whether the chosen input (null: the default) is two SingStar microphones:
 * 'receiver' where its name says so, 'maybe' where it is only stereo (the panel
 * asks), null for one microphone. A browser that does not tell an input's
 * channels counts as stereo; before the microphone is allowed no input has an
 * id, and it is null.
 */
export function singstarKind(deviceId: string | null, devices: readonly (InputDevice & Partial<Pick<InputDeviceInfo, 'getCapabilities'>>)[]): 'receiver' | 'maybe' | null {
  const key = deviceKey(deviceId, devices);
  const chosen = devices.find(d => d.deviceId && d.deviceId === key);
  if (!chosen) return null;
  if (isSingstar(chosen.label)) return 'receiver';
  return (chosen.getCapabilities?.().channelCount?.max ?? 2) > 1 ? 'maybe' : null;
}

/**
 * What one microphone may still choose: the real devices nobody else on this
 * page uses (`used`: the other choices, ids or null for the default), its own
 * choice included (`own`: its id, null for the default, undefined for a new
 * one); and whether "Default microphone" is still free.
 */
export function freeDevices<D extends InputDevice>(devices: readonly D[], used: readonly (string | null)[], own?: string | null): { free: D[], defaultFree: boolean } {
  const taken = new Set(used.map(id => deviceKey(id, devices)));
  const ownKey = own === undefined ? null : deviceKey(own, devices);
  const free = devices.filter(d => !ALIASES.has(d.deviceId) && (!taken.has(d.deviceId) || d.deviceId === ownKey));
  const defaultKey = deviceKey(null, devices);
  return { free, defaultFree: !taken.has(defaultKey) || defaultKey === ownKey };
}

/**
 * A new slot: the first free "Mic N" name (`label(n)` makes it, n from 2: the
 * page's own microphone is the first), the first colour nobody here wears, the
 * first microphone nobody here uses (`device`) or the receiver's `red` one, the
 * level a new singer starts at.
 */
export function newExtraMic(list: readonly Pick<ExtraMicSlot, 'name' | 'color'>[], { label = n => `Mic ${n}`, taken = [], palette = [], usedColors = [], device = null, red = false }: {
  label?: (n: number) => string, taken?: readonly string[], palette?: readonly number[], usedColors?: readonly (number | null)[], device?: string | null, red?: boolean,
} = {}): ExtraMicSlot {
  const names = new Set([...taken, ...list.map(s => s.name)].map(n => n.trim().toLowerCase()));
  let n = 2;
  while (names.has(label(n).toLowerCase())) n++;
  const colors = new Set([...usedColors, ...list.map(s => s.color)]);
  return {
    id: randomId(),
    name: label(n),
    deviceId: device,
    ...(red && { red }),
    color: palette.find(c => !colors.has(c)) ?? palette[0] ?? null,
    guestId: `mic-${randomId()}`,
    difficulty: DEFAULT_DIFFICULTY,
  };
}

/** Why a slot's name cannot be used: 'empty', 'taken' (another singer here, or another slot), else null */
export function nameProblem(name: string, slotId: string, list: readonly Pick<ExtraMicSlot, 'id' | 'name'>[], taken: readonly string[] = []): NameProblem | null {
  const n = name.trim().toLowerCase();
  if (!n) return 'empty';
  if (taken.some(t => t.trim().toLowerCase() === n)) return 'taken';
  if (list.some(s => s.id !== slotId && s.name.trim().toLowerCase() === n)) return 'taken';
  return null;
}

/**
 * The music this microphone hears from the speakers, for measuring its delay
 * (bleedController.ts): the song's instrumental, once the page has its stems.
 * `current` is the song the controller measures now; returns the new one.
 */
export function syncBleedSong(bleed: BleedController | null, current: string | null, songId: string | undefined, stems: BleedStems | null): string | null {
  if (!bleed || !songId || songId === 'none') return current;
  if (current !== songId) bleed.startSong();
  if (stems?.loaded && stems.songId === songId && bleed.state().reference === 'none') {
    if (stems.buffers) bleed.setReference(stems.buffers.karaoke);
    else bleed.setReferenceUrl(stems.urls?.karaoke);
  }
  return songId;
}

/**
 * One extra microphone as a singer. The connection opens at once and stays (the
 * seat and its score live with it); the microphone opens and closes with the
 * page's own (openMic / closeMic: the page's standby decides when).
 *   slot         { name, deviceId, red, color, guestId, difficulty } (a red one's deviceId: the page's own input)
 *   songTime()   the song time the page scores at (the host's clock)
 *   chart()      the chart sung (lyricData), for telling singing from talking (singingGate.ts)
 *   isSongPlaying()
 *   held()       the song time is not the party's yet (the host's page on its way to its spot): no notes
 *   songKey()    the key this device hears the song in (semitones from its recording, songKey.ts): the sung
 *                pitch is taken back by it, to the chart's
 *   onState(s)   { phase: 'off' | 'starting' | 'on', error: null | 'taken' | 'closed' | mic error kind, stats }
 *   voice        its voice on the host's speakers (ExtraVoice), if the page offers it
 *   defaultFree() no other microphone of this page is the device's default one: only then does the default
 *                take the place of a microphone that went away (the same voice must not sing as two players)
 *   onLoss(what) its microphone went away by itself, once per loss
 * initMic / keep: for tests.
 */
export function createExtraSinger({ slot, partyId, songTime, chart = () => undefined, isSongPlaying, held = () => false, songKey = () => 0, onState = () => {}, gpu = false,
  defaultFree = async () => false, onLoss = () => {},
  voice, initMic = initMicInput, keep = keepWebSocket }: {
  slot: Pick<ExtraMicSlot, 'name' | 'deviceId' | 'red' | 'color' | 'guestId' | 'difficulty'>,
  partyId: string,
  songTime: () => number,
  /** undefined: no chart (yet) */
  chart?: () => GateLyrics | undefined,
  isSongPlaying: () => boolean,
  held?: () => boolean,
  songKey?: () => number,
  onState?: (state: ExtraSingerState) => void,
  gpu?: boolean,
  voice?: ExtraVoice,
  defaultFree?: () => Promise<boolean>,
  onLoss?: (what: MicLossNotice) => void,
  initMic?: (options: { deviceId?: string, channel?: 0 | 1, gpu?: boolean, onLost?: (why: MicLoss) => void }) => Promise<ExtraMic>,
  keep?: (options: SingerSocketOptions) => KeptWebSocket,
}): ExtraSinger {
  let ws: SingerSocket | null = null;
  let mic: ExtraMic | null = null;
  let bleed: BleedController | null = null;
  let bleedSong: string | null = null;
  let playing: { songId: string | undefined, stems: BleedStems | null } | null = null; // syncSong's last, for a microphone that opens mid-song
  let opening: Promise<void> | null = null;
  let micWanted = false; // closeMic may come while it is still opening
  let closed = false;
  // Its microphone went away by itself: tried again at once while a song plays,
  // and when the song goes on (setActive), a few times a minute at most
  let lost: { label: string | undefined, told: boolean } | null = null;
  const mayRetry = createAttemptLimit(3, 60_000);
  let level = slot.difficulty; // (a rejoin keeps it)
  let state: ExtraSingerState = { phase: 'off', error: null, stats: null };
  const set = (patch: Partial<ExtraSingerState>) => { state = { ...state, ...patch }; onState(state); };
  // talk near this microphone goes on without its pitch, like the page's own
  const gate = createSingingGate();
  // the recording out of the speakers is nobody's singing: this microphone's own rule, a new one per song
  let recordingVoice: RecordingVoice | null = null;
  // its voice on the host's speakers: over its own socket, or straight into the host page's mixer
  let voiceOn = false;
  let hostUp = true;
  const link = voice?.link?.(signal => (ws ? sendRtcSignal(ws, signal) : false), st => set({ voice: st.phase })) ?? null;
  const voiceTrack = () => mic?.voiceTrack ?? mic?.track ?? null;
  const giveTrack = () => voice?.onTrack?.(voiceOn ? voiceTrack() : null);

  const socket = keep({
    url: socketUrl(partyId), // the party named, as on the page's own socket
    onOpen: (sock) => {
      ws = sock;
      sock.onmessage = (e) => {
        if (typeof e.data !== 'string') return; // everyone's notes: the page's own socket draws them
        let m: PartyServerMessage;
        try { m = JSON.parse(e.data); } catch { return; }
        if (m.type === 'ping:request') sendPingReply(sock, { serverTs: m.data?.serverTs });
        else if (m.type === 'rtc:signal') link?.handleSignal(m.data);
        else if (m.type === 'party:host_status') {
          // the host's page is back: the connection it had is gone with the old one
          const up = m.data?.connected !== false;
          if (up && !hostUp) link?.hostBack();
          hostUp = up;
        }
        else if (m.type === 'error' && m.data?.code === 'name_taken') set({ error: 'taken' });
        // the party takes no new people and the server could not tell this page is in it (a page from before this one)
        else if (m.type === 'error' && m.data?.code === 'joining_closed') set({ error: 'closed' });
      };
      sendPartyJoin(sock, { partyId, username: slot.name, isShowingVideo: false, color: slot.color, difficulty: level, guestId: slot.guestId, extra: true });
    },
    onDown: () => { ws = null; },
  });

  const onPitch = (msg: { data: ProcessedPitch }) => {
    const { fric, pos } = msg.data;
    if (!isSongPlaying() || held()) return;
    const t = songTime();
    const sung = toChartKey(msg.data.freq, songKey()); // (sung along to a song in another key: back to the chart's)
    const freq = sung > 0 && recordingVoice?.push(t, sung) ? 0 : sung;
    // the speakers reach this microphone late too: its own measured delay
    if (bleed && pos !== undefined) bleed.pushStamp(pos, t);
    bleed?.pushNote(chart(), t, freq);
    const delay = bleed ? bleed.nextDelay() : FALLBACK_DELAY;
    for (const n of gate.push(chart(), { t: t - delay, freq, fric, hzFirst: msg.data.hzFirst, hzLast: msg.data.hzLast })) {
      if (ws) sendPlayerNote(ws, { freq: n.freq, videoTime: n.t, fric: n.fric });
    }
  };

  const letGo = () => {
    link?.setTrack(null);
    mic?.stopMicInput();
    mic = null;
    giveTrack();
    bleed?.dispose();
    bleed = null;
  };
  const tellLoss = (what: MicLossNotice) => {
    if (lost?.told) return;
    if (lost) lost.told = true;
    onLoss(what);
  };
  const init = (deviceId: string | null) => initMic({ deviceId: deviceId || undefined, ...(slot.red && { channel: 1 }), gpu, onLost: micLost });
  // After a loss: its own device if that is still there (only interrupted), else the default if nobody here has it
  const initAgain = async () => {
    if (slot.red) { // (only ever on its receiver: another input's second channel is no second microphone)
      const again = await init(slot.deviceId);
      if (again.track?.label === lost?.label) return again;
      again.stopMicInput();
      throw Object.assign(new Error('its receiver is gone'), { name: 'NotFoundError' });
    }
    if (slot.deviceId) {
      try { return await init(slot.deviceId); } catch (e) { if (micErrorKind(e) === 'denied') throw e; }
    }
    if (!micWanted || !(await defaultFree())) throw Object.assign(new Error('its microphone is gone'), { name: 'NotFoundError' });
    return init(null);
  };
  function micLost(why: MicLoss) {
    if (!mic) return;
    lost = { label: mic.track?.label, told: false };
    letGo();
    set({ phase: 'off', error: why === 'pitch' ? 'failed' : null, stats: null });
    if (why === 'pitch') { tellLoss('pitch'); lost = null; } else retry();
  }
  function retry() {
    if (!lost || !micWanted || mic || opening || !isSongPlaying()) return;
    if (mayRetry()) { open(initAgain); return; }
    set({ phase: 'off', error: 'noDevice', stats: null });
    tellLoss('off');
  }
  function open(start: () => Promise<ExtraMic>): Promise<void> {
    set({ phase: 'starting', error: state.error === 'taken' || state.error === 'closed' ? state.error : null });
    opening = start()
      .then((m) => {
        opening = null;
        if (!micWanted) { m.stopMicInput(); return; }
        mic = m;
        if (lost && m.track?.label !== lost.label) tellLoss('default');
        lost = null;
        bleed = createBleedController();
        bleedSong = playing && syncBleedSong(bleed, null, playing.songId, playing.stems);
        m.setOnAudio((samples, pos) => bleed?.pushAudio(samples, pos));
        m.setOnProcessing(onPitch);
        m.setActive(isSongPlaying());
        link?.setTrack(voiceTrack());
        link?.setActive(isSongPlaying());
        giveTrack();
        set({ phase: 'on', stats: m.stats });
      })
      .catch((e: unknown) => {
        opening = null;
        set({ phase: 'off', error: micErrorKind(e), stats: null });
        if (lost) tellLoss('off');
      });
    return opening;
  }

  return {
    get state() { return state; },
    openMic() {
      if (closed) return null;
      micWanted = true;
      if (mic || opening) return opening;
      lost = null;
      return open(() => init(slot.deviceId));
    },
    closeMic() {
      micWanted = false;
      lost = null;
      letGo();
      if (state.phase !== 'off') set({ phase: 'off', stats: null });
    },
    setActive(on: boolean) {
      mic?.setActive(on);
      link?.setActive(on);
      if (on) retry();
    },
    setDifficulty(next: Difficulty) {
      if (next === level) return;
      level = next;
      if (ws) sendPlayerDifficulty(ws, next);
    },
    syncSong(songId: string | undefined, stems: BleedStems | null) {
      playing = { songId, stems };
      bleedSong = syncBleedSong(bleed, bleedSong, songId, stems);
    },
    setRecording(pitch: SongPitch | null) { recordingVoice = pitch ? createRecordingVoice(pitch) : null; },
    setVoice(on: boolean) {
      if (on === voiceOn) return;
      voiceOn = on;
      link?.setWanted(on);
      giveTrack();
    },
    close() {
      closed = true;
      this.closeMic();
      link?.close();
      if (ws) sendPartyLeave(ws);
      socket.close();
    },
  };
}
