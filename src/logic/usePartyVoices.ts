/**
 * The singers' voices on the host's speakers, for the party page: the
 * singer's side (voiceLink.ts) on a phone, the mixer (voiceMixer.ts) on the
 * host's page, and the settings around them.
 *
 *   - The party allows voices or not (party:settings `voices`: the host's or a
 *     co-host's switch on the QR card): allowed from the start (POST /parties).
 *     The host's page leaves the page's audio alone until a voice comes (most
 *     parties have none, and a TV or an old tablet should not pay for them).
 *   - Each singer has a switch of their own for each microphone ("Amplify", the
 *     mic panel), off until they turn it on. A singer's holds for one party (a
 *     party link can come from a stranger); the host's is remembered
 *     (singspree_voice_out).
 *   - A phone sends its microphone (and each of its extra microphones its own)
 *     to the host's page; on the host's page its own microphones go into the
 *     mixer directly, except on a phone or tablet acting as the host (opening
 *     the microphone into Web Audio would put it in call mode, see
 *     MicrophoneInput.ts).
 *   - Where two devices cannot reach each other directly (a firewall, a VPN
 *     app, a Wi-Fi that keeps its devices apart), the audio goes through
 *     Cloudflare's TURN relay: the server hands it out while the party has
 *     voices on (rtc:ice), so each page asks again when they come on, and a
 *     phone waits for that (at most ICE_WAIT_MS) before its first try.
 *     ?voicerelay: through the relay only, to try it out.
 *   - The same setup carries a short way for the notes to the host's page, for
 *     its highway (noteLink.ts): a phone answers whatever the host's page
 *     offers, once it is seen to keep up with its frames.
 *   - The host's page sets the singers' level, the echo effect and autotune
 *     (singspree_voices_level, _echo, _tune) and each singer's level
 *     (the volume panel), and plays the voices at the page's volume.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createVoiceLink } from './voiceLink';
import { createVoiceMixer } from './voiceMixer';
import { createNoteReceiver, createNoteSender, isNoteLink, noteLinkWanted } from './noteLink';
import { createValueStore } from './valueStore';
import { isAppleMobile } from './youtubeSilence';
import { sendRtcIce, sendRtcReport, sendRtcSignal } from './WebsocketHandling';
import { debugLog } from './debugLog';
import type { VoiceLink, VoiceLinkState } from './voiceLink';
import type { TuneSource, VoiceMixer, VoiceSingerView } from './voiceMixer';
import type { NoteReport } from './noteLink';
import type { HitNote } from './MicInputToTick';
import type { ValueStore } from './valueStore';
import { loadExtraMics, type ExtraVoice } from './extraSingers';
import type { PartySocket } from './WebsocketHandling';
import type { PartyServerMessage } from '../types/party-messages';

/** Cloudflare's STUN, until the server named its own (rtc:ice) */
const DEFAULT_ICE: RTCIceServer[] = [{ urls: ['stun:stun.cloudflare.com:3478'] }];
const OUT_KEY = 'singspree_voice_out';
/** A singer's switch in one party (session storage: this tab, while it stays open) */
const partyOutKey = (partyId: string | undefined) => `singspree_voice_out_${partyId ?? ''}`;
/** ...and this device's other microphones that are on the speakers (their slots' ids), kept like the page's own switch */
const OUT_MICS_KEY = 'singspree_voice_out_mics';
const LEVEL_KEY = 'singspree_voices_level';
const ECHO_KEY = 'singspree_voices_echo';
const TUNE_KEY = 'singspree_voices_tune';
const VIEW_MS = 400;
const ICE_WAIT_MS = 3_000;
/** Whether ICE servers include a TURN relay */
const hasRelay = (servers: RTCIceServer[]) => servers.some(s => [s.urls].flat().some(u => /^turns?:/.test(u)));

const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const readPartyOut = (partyId: string | undefined) => { try { return sessionStorage.getItem(partyOutKey(partyId)) === '1'; } catch { return false; } };
const idsOf = (stored: string | null): string[] => {
  try {
    const list: unknown = JSON.parse(stored || '[]');
    return Array.isArray(list) ? list.filter(id => typeof id === 'string') : [];
  } catch { return []; }
};
// (from before each had its own switch: they all followed the page's)
const readHostMics = () => { const kept = read(OUT_MICS_KEY); return kept === null && read(OUT_KEY) === '1' ? loadExtraMics().map(m => m.id) : idsOf(kept); };
const readPartyMics = (partyId: string | undefined) => { try { return idsOf(sessionStorage.getItem(`${partyOutKey(partyId)}_mics`)); } catch { return []; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode: this page only */ } };

/**
 * Whether this page's own microphones may go into the mixer directly: not on
 * a phone or tablet (Android, Fire OS, iOS, iPadOS), where a microphone in an
 * AudioContext switches the device to call mode.
 */
export function canMixLocally(nav: { userAgent?: string; platform?: string; maxTouchPoints?: number } | undefined = globalThis.navigator): boolean {
  return !/Android/.test(String(nav?.userAgent ?? '')) && !isAppleMobile(nav);
}

export interface PartyVoicesOptions {
  isHost: boolean;
  /** the party's code: a singer's switch holds for this party alone */
  partyId?: string;
  /** the party has voices on (party:settings) */
  partyVoices: boolean;
  /** the page's socket now (null while it is down) */
  socket: () => Pick<PartySocket, 'sendObj' | 'readyState'> | null;
  /** the page's own singer name: its microphone's voice on the host page */
  myName: string;
  /** the page's AudioContext and the music's mix (the stems), made on demand; null without Web Audio */
  pageAudio: () => { ctx: AudioContext; music: AudioNode } | null;
  /** the page's volume, 0–100 */
  volume: number;
  /** a singer's note came down a link (noteLink.ts): returns whether it was there already */
  onDirectNote?: (name: string, freq: number, videoTime: number) => boolean;
  /** ...and a singer's pitch ahead of its note */
  onEarlyPitch?: (name: string, freq: number, videoTime: number) => void;
  /** the page's frames a second (pageSpeed.ts), for the report on a singer who was offered no link */
  pageFps?: () => number | null;
  /** whether the account has the autotune experiment on (SettingsPage): without it the voices stay as sung, whatever this browser remembers */
  tuneAllowed?: boolean;
  /** what a singer sings now, for autotune (null: nothing to hold them to) */
  tuneSource?: (name: string) => TuneSource | null;
}

export interface PartyVoices {
  /** this singer wants their voice on the speakers (the mic panel's switch) */
  voiceOut: boolean;
  setVoiceOut(on: boolean): void;
  /** the party's voices are on and this page has a way to them */
  available: boolean;
  /** this page's own microphone's connection (a phone's); null on the host's page */
  linkState: VoiceLinkState | null;
  /** the host's page: the voices it plays (refreshed while there are any), and its controls */
  singers: ValueStore<VoiceSingerView[]> | null;
  singersLevel: number;
  setSingersLevel(level: number): void;
  echo: boolean;
  setEcho(on: boolean): void;
  /** the voices pulled to the chart's notes (autotune.ts) */
  tune: boolean;
  setTune(on: boolean): void;
  setSingerLevel(name: string, level: number): void;
  /** the voices as they are this moment, for meters that move faster than `singers` is refreshed */
  readSingers(): VoiceSingerView[];
  /** ...and the voices together as they leave for the speakers (null: none) */
  singersOut(): AudioNode | null;
  /** this page's microphone opened (its track) or closed (null) */
  setMicTrack(track: MediaStreamTrack | null): void;
  /** the song plays or is paused */
  setActive(on: boolean): void;
  /** a party socket opened: ask for the STUN/TURN servers */
  onSocketOpen(ws: Pick<PartySocket, 'sendObj'>): void;
  /** every message of the party socket */
  onMessage(msg: PartyServerMessage): void;
  /** what an extra microphone of this page needs for its voice (createExtraSinger's `voice`) */
  extraVoice(name: string): ExtraVoice;
  /** the extra microphones wanted on the speakers, by their slots' ids: each has a switch of its own */
  extrasOut: readonly string[];
  setExtraOut(id: string, on: boolean): void;
  /** the way there is open to them now */
  extraReady: boolean;
  /** this page's note, for the short way to the host's page, if there is one (noteLink.ts) */
  noteOut(freq: number, videoTime: number): void;
  /** ...and a pitch ahead of its note, which goes no other way (provisionalPitch.ts) */
  earlyOut(freq: number, videoTime: number): void;
  /** the host's page is seen to keep up with its frames, or no longer: only then the short way for the notes (pageSpeed.ts) */
  setKeepsUp(keepsUp: boolean): void;
  /** a host's page with the short way on: told of each note the socket brought */
  socketNote?: (name: string, there: HitNote | null) => void;
  /** lines for the ?debug panel */
  debugLines(): string[];
}

export function usePartyVoices({ isHost, partyId, partyVoices, socket, myName, pageAudio, volume, onDirectNote, onEarlyPitch, pageFps, tuneAllowed = false, tuneSource }: PartyVoicesOptions): PartyVoices {
  // Off until turned on. The host's own microphone stays on its own screen. A singer's goes to
  // someone else's page, and a party link can come from a stranger: it starts off in each party
  const [hostOut, setHostOut] = useState(() => read(OUT_KEY) === '1');
  const [partyOut, setPartyOut] = useState(() => readPartyOut(partyId));
  useEffect(() => setPartyOut(readPartyOut(partyId)), [partyId]);
  const voiceOut = isHost ? hostOut : partyOut;
  const [hostMics, setHostMics] = useState(readHostMics);
  const [partyMics, setPartyMics] = useState(() => readPartyMics(partyId));
  useEffect(() => setPartyMics(readPartyMics(partyId)), [partyId]);
  const extrasOut = isHost ? hostMics : partyMics;
  const [singersLevel, setSingersLevelState] = useState(() => {
    const v = Number(read(LEVEL_KEY));
    return read(LEVEL_KEY) !== null && Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 80;
  });
  const [echo, setEchoState] = useState(() => read(ECHO_KEY) === '1');
  const [tuneOn, setTuneState] = useState(() => read(TUNE_KEY) === '1');
  const tune = tuneOn && tuneAllowed;
  const tuneSourceRef = useRef(tuneSource);
  tuneSourceRef.current = tuneSource;
  const [linkState, setLinkState] = useState<VoiceLinkState | null>(null);
  const iceRef = useRef<RTCIceServer[]>(DEFAULT_ICE);
  // the servers for a party with voices on are in (with the relay), or waited for long enough
  const [iceReady, setIceReady] = useState(false);
  const [relayOnly] = useState(() => new URLSearchParams(window.location.search).has('voicerelay'));
  const socketRef = useRef(socket);
  socketRef.current = socket;
  const pageAudioRef = useRef(pageAudio);
  pageAudioRef.current = pageAudio;
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const hostUpRef = useRef(true);
  const localDirect = isHost && canMixLocally();
  const wanted = partyVoices && voiceOut;
  const wantedRef = useRef(wanted);
  wantedRef.current = wanted;

  const send = useCallback((signal: Parameters<typeof sendRtcSignal>[1]) => {
    const ws = socketRef.current();
    return ws ? sendRtcSignal(ws, signal) : false;
  }, []);
  const log = useCallback((line: string) => debugLog('voice', line), []);
  // how each try went, to the server's event log (voice_link events)
  const report = useCallback((r: NoteReport & { mic?: string }) => {
    const ws = socketRef.current();
    if (ws) sendRtcReport(ws, r);
    debugLog('voice', `${r.side} ${r.singer ?? r.mic ?? ''} ${r.result} after ${r.ms} ms: answered=${r.answered} local=${JSON.stringify(r.local)} remote=${JSON.stringify(r.remote)} ${r.states}${r.pairs ? ` pairs=${JSON.stringify(r.pairs)}` : ''}${r.route ? ` route=${r.route}` : ''}`);
  }, []);

  // A phone: its own microphone's connection to the host's page
  const link = useMemo<VoiceLink | null>(() => (isHost ? null : createVoiceLink({
    send, iceServers: () => iceRef.current, relayOnly, onState: setLinkState, log, report,
  })), [isHost, send, log, report, relayOnly]);
  useEffect(() => () => link?.close(), [link]);

  // The host's page: the mixer, and what it shows
  const singers = useMemo(() => (isHost ? createValueStore<VoiceSingerView[]>([]) : null), [isHost]);
  const mixer = useMemo(() => {
    if (!singers) return null;
    const m: VoiceMixer = createVoiceMixer({
      send: (to, signal) => send({ ...signal, to }),
      iceServers: () => iceRef.current, relayOnly, log, report,
      onChange: () => singers.set(m.singers()),
    });
    return m;
  }, [send, log, report, singers, relayOnly]);
  useEffect(() => () => mixer?.close(), [mixer]);

  // The mixer takes the page's AudioContext (made for it, if the song has no stems) when a voice comes, not before
  const attachedRef = useRef(false);
  const attachMixer = useCallback(() => {
    const audio = mixer && pageAudioRef.current();
    if (!audio) return;
    attachedRef.current = true;
    mixer.attach(audio.ctx, audio.music);
    if (audio.ctx.state === 'suspended') audio.ctx.resume().catch(() => {});
  }, [mixer]);

  // The short way for the notes (noteLink.ts): a phone only answers, the host's page starts it
  const onDirectNoteRef = useRef(onDirectNote);
  onDirectNoteRef.current = onDirectNote;
  const onEarlyPitchRef = useRef(onEarlyPitch);
  onEarlyPitchRef.current = onEarlyPitch;
  const pageFpsRef = useRef(pageFps);
  pageFpsRef.current = pageFps;
  const [keepsUp, setKeepsUp] = useState(false);
  const noteSender = useMemo(() => (isHost ? null : createNoteSender({ send, iceServers: () => iceRef.current, relayOnly, log, report })), [isHost, send, relayOnly, log, report]);
  useEffect(() => () => noteSender?.close(), [noteSender]);
  const noteReceiver = useMemo(() => (isHost && noteLinkWanted() ? createNoteReceiver({
    send: (to, signal) => send({ ...signal, to }),
    onNote: (name, freq, videoTime) => onDirectNoteRef.current?.(name, freq, videoTime) ?? false,
    onEarly: (name, freq, videoTime) => onEarlyPitchRef.current?.(name, freq, videoTime),
    iceServers: () => iceRef.current, relayOnly, log, report,
    notOffered: r => { const ws = socketRef.current(); if (ws) sendRtcReport(ws, r); },
    fps: () => pageFpsRef.current?.() ?? null,
  }) : null), [isHost, send, relayOnly, log, report]);
  useEffect(() => { noteReceiver?.setEnabled(partyVoices && keepsUp, partyVoices ? 'slow' : 'voices_off'); }, [noteReceiver, partyVoices, keepsUp]);
  useEffect(() => () => noteReceiver?.close(), [noteReceiver]);

  // Voices on: the servers again (now with the relay), and until they are in (or ICE_WAIT_MS) no try
  useEffect(() => {
    setIceReady(false);
    if (!partyVoices) return;
    const ws = socketRef.current();
    if (ws) sendRtcIce(ws);
    const t = setTimeout(() => setIceReady(true), ICE_WAIT_MS);
    return () => clearTimeout(t);
  }, [partyVoices]);

  // The singer's side follows the switches
  useEffect(() => { link?.setWanted(wanted && iceReady); }, [link, wanted, iceReady]);

  // The host's side: on with the party's voices
  useEffect(() => {
    if (!mixer) return;
    const local = partyVoices && localDirect;
    if (local && voiceOut && trackRef.current) attachMixer();
    mixer.setEnabled(partyVoices);
    if (local) mixer.setLocal(myName, voiceOut ? trackRef.current : null);
    return () => mixer.setLocal(myName, null); // (renamed mid-party: not under both names)
  }, [mixer, partyVoices, localDirect, myName, voiceOut, attachMixer]);
  // Voices are on from the start, with no tap on the party's switch to wake a suspended
  // context, and a song without stems never asks for one: the next tap or key does
  useEffect(() => {
    if (!mixer || !partyVoices) return;
    const wake = () => {
      if (!attachedRef.current) return;
      const ctx = pageAudioRef.current()?.ctx;
      if (ctx?.state === 'suspended') ctx.resume().catch(() => {});
    };
    window.addEventListener('pointerup', wake, true);
    window.addEventListener('keydown', wake, true);
    return () => {
      window.removeEventListener('pointerup', wake, true);
      window.removeEventListener('keydown', wake, true);
    };
  }, [mixer, partyVoices]);
  useEffect(() => { mixer?.setLevels(singersLevel / 100, volume / 100); }, [mixer, singersLevel, volume]);
  useEffect(() => { mixer?.setEcho(echo); }, [mixer, echo]);
  useEffect(() => { mixer?.setTune(tune ? name => tuneSourceRef.current?.(name) ?? null : null); }, [mixer, tune]);
  // The meters and the measured lag, a few times a second while voices play
  useEffect(() => {
    if (!mixer || !singers || !partyVoices) return;
    const id = setInterval(() => singers.set(mixer.singers()), VIEW_MS);
    return () => clearInterval(id);
  }, [mixer, singers, partyVoices]);

  const setMicTrack = useCallback((track: MediaStreamTrack | null) => {
    trackRef.current = track;
    link?.setTrack(track);
    if (localDirect && mixer?.enabled) {
      if (track && wantedRef.current) attachMixer();
      mixer.setLocal(myName, wantedRef.current ? track : null);
    }
  }, [link, mixer, localDirect, myName, attachMixer]);

  const onMessage = useCallback((msg: PartyServerMessage) => {
    if (msg.type === 'rtc:ice' && Array.isArray(msg.data?.iceServers)) {
      iceRef.current = msg.data.iceServers.length ? msg.data.iceServers : DEFAULT_ICE;
      if (hasRelay(iceRef.current)) setIceReady(true);
    } else if (msg.type === 'rtc:signal' && msg.data) {
      const { from, ...signal } = msg.data;
      if (isNoteLink(signal.link)) {
        if (noteReceiver) noteReceiver.handleSignal(from, signal);
        else noteSender?.handleSignal(signal);
      } else if (mixer) {
        if (signal.description?.type === 'offer' && mixer.enabled) attachMixer();
        mixer.handleSignal(from, signal);
      } else link?.handleSignal(signal);
    } else if (msg.type === 'party:host_status' && link) {
      // the host's page came back: the connection it had went with the old one
      const up = msg.data?.connected !== false;
      if (up && !hostUpRef.current) link.hostBack();
      if (!up) noteSender?.hostGone();
      hostUpRef.current = up;
    } else if (msg.type === 'party:player_left' && msg.data?.username) {
      mixer?.drop(msg.data.username);
      noteReceiver?.drop(msg.data.username);
    } else if (msg.type === 'player:renamed' && msg.data?.from && msg.data?.to) {
      mixer?.rename(msg.data.from, msg.data.to);
      noteReceiver?.rename(msg.data.from, msg.data.to);
    } else if (msg.type === 'party:state' && msg.data?.players) {
      noteReceiver?.setExtras(msg.data.players.filter(p => p.extra).map(p => p.username));
    } else if (msg.type === 'party:player_joined' && msg.data?.username) {
      noteReceiver?.joined(msg.data.username, !!msg.data.extra);
    }
  }, [link, mixer, noteReceiver, noteSender, attachMixer]);

  const extraVoice = useCallback((name: string): ExtraVoice => (isHost
    ? { onTrack: (track, now) => { if (!localDirect) return; if (track) attachMixer(); mixer?.setLocal(now, track); } }
    : { link: (sendSignal, onState) => createVoiceLink({ send: sendSignal, iceServers: () => iceRef.current, relayOnly, onState, log: line => log(`${name}: ${line}`), report: r => report({ ...r, mic: name }) }) }
  ), [isHost, mixer, localDirect, log, report, relayOnly, attachMixer]);

  return {
    voiceOut,
    setVoiceOut: useCallback((on: boolean) => {
      if (isHost) { setHostOut(on); write(OUT_KEY, on ? '1' : '0'); return; }
      setPartyOut(on);
      try { sessionStorage.setItem(partyOutKey(partyId), on ? '1' : '0'); } catch { /* private mode: this page only */ }
    }, [isHost, partyId]),
    available: partyVoices && (!isHost || localDirect),
    linkState: link ? linkState ?? link.state : null,
    singers,
    singersLevel,
    setSingersLevel: useCallback((level: number) => { setSingersLevelState(level); write(LEVEL_KEY, String(level)); }, []),
    echo,
    setEcho: useCallback((on: boolean) => { setEchoState(on); write(ECHO_KEY, on ? '1' : '0'); }, []),
    tune,
    setTune: useCallback((on: boolean) => { setTuneState(on); write(TUNE_KEY, on ? '1' : '0'); }, []),
    setSingerLevel: useCallback((name: string, level: number) => mixer?.setSingerLevel(name, level), [mixer]),
    readSingers: useCallback(() => mixer?.singers() ?? [], [mixer]),
    singersOut: useCallback(() => mixer?.output() ?? null, [mixer]),
    setMicTrack,
    setActive: useCallback((on: boolean) => link?.setActive(on), [link]),
    onSocketOpen: useCallback((ws: Pick<PartySocket, 'sendObj'>) => sendRtcIce(ws), []),
    onMessage,
    extraVoice,
    extrasOut,
    setExtraOut: useCallback((id: string, on: boolean) => {
      // (slots come and go: only the latest are kept)
      const next = [...extrasOut.filter(other => other !== id), ...(on ? [id] : [])].slice(-20);
      if (isHost) { setHostMics(next); write(OUT_MICS_KEY, JSON.stringify(next)); return; }
      setPartyMics(next);
      try { sessionStorage.setItem(`${partyOutKey(partyId)}_mics`, JSON.stringify(next)); } catch { /* private mode: this page only */ }
    }, [isHost, partyId, extrasOut]),
    extraReady: partyVoices && (isHost ? localDirect : iceReady),
    noteOut: useCallback((freq: number, videoTime: number) => noteSender?.note(freq, videoTime), [noteSender]),
    earlyOut: useCallback((freq: number, videoTime: number) => noteSender?.early(freq, videoTime), [noteSender]),
    setKeepsUp,
    socketNote: noteReceiver?.socketNote,
    debugLines: useCallback(() => {
      const notes = noteReceiver?.debugLines() ?? [];
      if (mixer) {
        if (!mixer.enabled) return ['voices: off', ...notes];
        const list = mixer.singers();
        if (!list.length) return ['voices: on, nobody yet', ...notes];
        return [...notes, ...list.map(s => `voice ${s.name}: ${s.kind} ${s.phase}${s.route ? ` ${s.route}` : ''} lag=${s.lagMs ?? '?'}ms back=${s.couplingDb ?? '?'}dB gain=${s.gainDb.toFixed(1)}dB${s.capped ? ' capped' : ''} jitter=${s.jitterMs ?? '?'}ms loss=${s.lossPct ?? '?'}% pkt=${s.packetsPerSec ?? '?'}/s${s.howls ? ` howls=${s.howls}` : ''}${s.ducked ? ' ducked' : ''}${s.tuneCents !== null ? ` tune=${s.tuneCents}c` : ''} rms=${s.rms.toFixed(4)}${s.open ? ' open' : ''}`)];
      }
      const st = link?.state;
      return [`voice: ${wantedRef.current ? st?.phase ?? 'off' : 'not wanted'}${st?.route ? ` ${st.route}` : ''}${st?.rttMs != null ? ` rtt=${st.rttMs}ms` : ''}${st?.reason ? ` last failure: ${st.reason}` : ''}`];
    }, [link, mixer, noteReceiver]),
  };
}
