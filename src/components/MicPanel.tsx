import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DuetIcon, MicIcon, MicOffIcon, Spinner } from './Icons';
import PingIndicator from './PingIndicator';
import MicPicker, { threeColumns, type MicTile } from './MicPicker';
import MicSettings, { type ExtraMicState, type MicVoice, type DuetPart } from './MicSettings';
import { PLAYER_COLOR_PALETTE } from '../logic/playerColor';
import { DEFAULT_DIFFICULTY, type Difficulty } from '../logic/difficulty';
import { canScout } from '../logic/micScout';
import { inputOf } from '../logic/micStream';
import { useCloseOnPressOutside } from '../logic/useCloseOnPressOutside';
import { useStoreValue } from '../logic/valueStore';
import { connectedMics, deviceKey, micName, nameProblem, namedMic, newExtraMic, numbered, type ExtraMicSlot } from '../logic/extraSingers';
import type { MicPhase, MicStats } from '../logic/MicrophoneInput';
import { useAuth } from '../logic/AuthContext';
import type { ValueStore } from '../logic/valueStore';
import { TOUR_CAP } from './PartyTour';

/**
 * Microphone panel (top right): join / leave singing, your latency, and every
 * microphone as a tile (MicPicker.tsx) that has all there is to set for it
 * (MicSettings.tsx): who sings into it, their colour and difficulty, and
 * whether their voice comes out of the speakers.
 *
 * A press on a tile and that microphone sings, another press and it is off. The
 * first is this page's own input, each further one an added singer. Into the
 * first one you sing, until "You" is turned off there or another name typed:
 * then it is a guest like the others (a slot marked `first`), and nothing sung
 * here is yours. While you sing into none, every tile has "You", and your own
 * name typed does the same. With the first one turned off, the next takes its
 * place, its singer the same. Pressed again, a microphone is whose it was. On
 * phones and in Safari, which open one microphone at a time, a press changes to
 * it instead.
 *
 * A SingStar receiver, told by its name, is two tiles: one input with a
 * microphone on each channel (micStream.ts).
 *
 * Device names are only known once microphone access was granted; the list
 * is refreshed when the panel opens and when devices change. Before that the
 * browser lists none: one tile stands for the microphone it will be, and a
 * button asks for access (and lets go of the microphone again at once).
 *
 * Joining takes a moment (the first time several seconds, see initMicInput):
 * while micPhase is set the mic button spins, closed panel or not, and the
 * join button says what is happening and cannot be pressed twice. micError
 * says why the last attempt failed (and puts a red dot on the mic button).
 *
 * Difficulty (logic/difficulty.ts): how far off a note the singer may be. It
 * takes effect at once, for the song so far too: the server counts every level.
 *
 * "Save recordings" (saveRecordings, on unless turned off; logic/takes.ts):
 * on, each song sung here is kept to listen to on the singer's profile;
 * off, nothing is recorded at all. Only guests have the switch here: whoever is
 * signed in has it in the settings, which guests cannot open.
 */

/** The page's extra microphones and their states (PartyPage multiMic) */
export interface MultiMic {
  slots: ExtraMicSlot[];
  states: Record<string, ExtraMicState | undefined>;
  /** the names others in the party sing under */
  taken: string[];
  /** this page's own singer */
  me: string;
  onSlotsChange: (slots: ExtraMicSlot[]) => void;
}

/** A duet in the panel: whether two parts are on stage, and who sings which */
export interface DuetPanel {
  on: boolean;
  /** the host's and co-hosts' switch, where the song has one part and two */
  onToggle?: () => void;
  /** who sings them on the recording, where the chart says */
  singers: readonly [string | null | undefined, string | null | undefined];
  /** the parts here, by the microphone's slot ('' this page's own singer; none: the first) */
  parts: Readonly<Record<string, DuetPart>>;
  onPart: (id: string, part: DuetPart) => void;
  /** opens the panel for that choice, and closes it again after */
  ask: boolean;
  /** it was closed without one */
  onAsked: () => void;
}

/** Your latency in ms as it is measured, undefined until it is (logic/valueStore.ts createValueStore) */
export type LatencyStore = ValueStore<number | undefined>;

export interface MicPanelProps {
  micActive: boolean;
  /** joining: 'starting', or 'loading' the first time */
  micPhase?: MicPhase | null;
  /** why the last attempt failed: 'denied', 'noDevice', 'failed' */
  micError?: string | null;
  onJoin: () => void;
  onLeave: () => void;
  statsRef?: React.RefObject<MicStats | null>;
  /** null: the default microphone */
  deviceId: string | null;
  onDeviceChange: (deviceId: string | null) => void;
  multiMic?: MultiMic;
  /** left out: the song is no duet (or not this person's to make one) */
  duet?: DuetPanel;
  ownColor: number;
  onColorChange: (hue: number) => void;
  latency?: LatencyStore;
  onOpenChange?: (open: boolean) => void;
  difficulty?: Difficulty;
  onDifficultyChange?: (level: Difficulty) => void;
  saveRecordings?: boolean;
  onSaveRecordingsChange?: (on: boolean) => void;
  /** the voices on the host's speakers, each microphone's by its slot's id ('' this page's own singer); left out: the party has none */
  voice?: (id: string) => MicVoice;
  /** the party page's tour (PartyTour.tsx) holds it open for its step */
  tourOpen?: boolean;
}

// Your latency comes in a store (valueStore.ts), measured every few seconds:
// only the open panel shows it, so only this line re-renders for it, not the
// party page around it
const Latency = ({ store }: { store: LatencyStore }) => {
  const latencyMs = useStoreValue(store);
  if (latencyMs == null) return null;
  return <span dir="ltr" className="flex items-center gap-1"><PingIndicator latencyMs={latencyMs} size={10} />{Math.round(latencyMs)} ms</span>;
};
/** px: the panel's distance from the window's sides, at least */
const POP_MARGIN = 12;

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const MicPanel = ({
  micActive, micPhase = null, micError = null, onJoin, onLeave, statsRef,
  deviceId, onDeviceChange, multiMic, duet,
  ownColor, onColorChange, latency, onOpenChange,
  difficulty = DEFAULT_DIFFICULTY, onDifficultyChange,
  saveRecordings = true, onSaveRecordingsChange, voice, tourOpen = false,
}: MicPanelProps) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  // The page keeps the microphone open while the panel shows its level (micStandby.ts)
  useEffect(() => { onOpenChange?.(open); }, [open, onOpenChange]);
  const [devices, setDevices] = useState<MediaDeviceInfo[] | null>(null); // null: not listed yet
  const [level, setLevel] = useState(0);
  const [extraLevels, setExtraLevels] = useState<Record<string, number>>({});
  const ref = useRef<HTMLDivElement>(null);
  const extraStatesRef = useRef(multiMic?.states);
  extraStatesRef.current = multiMic?.states;

  // The tour opens the panel, and afterwards leaves it closed
  const toured = useRef(false);
  useEffect(() => {
    if (tourOpen !== toured.current) setOpen(tourOpen);
    toured.current = tourOpen;
  }, [tourOpen]);

  // So does a duet that asks for the part, once it has it
  const askPart = !!duet?.ask;
  const cameToAsk = useRef(false);
  const askedRef = useRef(duet?.onAsked);
  askedRef.current = duet?.onAsked;
  useEffect(() => {
    if (askPart) setOpen(was => { cameToAsk.current ||= !was; return true; });
    else if (cameToAsk.current) { cameToAsk.current = false; setOpen(false); }
  }, [askPart]);
  useEffect(() => { if (!open) askedRef.current?.(); }, [open]);

  useCloseOnPressOutside(open, setOpen, ref);
  useEffect(() => {
    if (!open) return;
    if (!navigator.mediaDevices?.enumerateDevices) { setDevices([]); return; }
    const refresh = () => navigator.mediaDevices.enumerateDevices()
      .then(list => setDevices(list.filter(d => d.kind === 'audioinput')))
      .catch(() => setDevices(known => known ?? []));
    refresh();
    navigator.mediaDevices.addEventListener?.('devicechange', refresh);
    return () => navigator.mediaDevices.removeEventListener?.('devicechange', refresh);
  }, [open, micActive]);

  // Live input level while the panel is open (RMS from the mic pipeline, ~0..0.3 in practice)
  useEffect(() => {
    if (!open || !micActive) { setLevel(0); return; }
    const id = setInterval(() => {
      setLevel(statsRef?.current?.lastVolume ?? 0);
      // the other microphones' levels, from their singers' pipelines
      const levels: Record<string, number> = {};
      for (const [slotId, st] of Object.entries(extraStatesRef.current ?? {})) levels[slotId] = st?.stats?.lastVolume ?? 0;
      setExtraLevels(levels);
    }, 80);
    return () => clearInterval(id);
  }, [open, micActive, statsRef]);
  const starting = micPhase != null;
  const slots = multiMic?.slots ?? [];
  const mics = connectedMics(devices ?? []);
  const chosen = deviceKey(deviceId, devices ?? []);
  // (the one chosen is not plugged in: the default one opens in its place)
  const own = !mics.length || mics.some(m => m.id === chosen) ? chosen : deviceKey(null, devices ?? []);
  const at = (slot: ExtraMicSlot) => deviceKey(slot.deviceId, devices ?? []);
  const first = slots.find(s => s.first); // who sings into this page's own input, if not you
  const further = slots.filter(s => !s.first); // (each on an input of its own)
  const off = useRef(new Map<string, ExtraMicSlot | 'you'>()); // whose a microphone was that is turned off
  const setSlots = (next: ExtraMicSlot[]) => multiMic?.onSlotsChange(next);
  const change = (slot: ExtraMicSlot, to: Partial<ExtraMicSlot>) => setSlots(slots.map(s => (s === slot ? { ...s, ...to } : s)));
  const addMic = (device: string | null, isFirst = false) => newExtraMic(slots, {
    label: n => t('mic.extraName', { n }), taken: multiMic?.taken, palette: PLAYER_COLOR_PALETTE, usedColors: [ownColor], device, first: isFirst,
  });
  // You sing into this microphone from now on, in place of `slot`; the guest at this page's own input stays on theirs, as one of the others
  const beYou = (id: string | null, slot?: ExtraMicSlot) => {
    setSlots(slots.filter(s => s !== slot).map(s => {
      if (!s.first) return s;
      const { first: _, ...guest } = s;
      return { ...guest, deviceId };
    }));
    onDeviceChange(id);
  };
  const setName = (slot: ExtraMicSlot | undefined, name: string) => {
    const you = !!multiMic && sameName(name, multiMic.me);
    if (!slot) { if (!you) setSlots([namedMic(addMic(null, true), name), ...slots]); }
    else if (!you) setSlots(slots.map(s => (s === slot ? namedMic(s, name) : s)));
    else if (slot.first) setSlots(further);
    else beYou(slot.deviceId, slot);
  };
  const press = (id: string) => {
    if (!mics.length) { if (micActive) onLeave(); else onJoin(); return; }
    const slot = further.find(s => tileOf(s) === id);
    const several = !!multiMic && canScout();
    if (!micActive || (!several && id !== own && !slot)) {
      // Nobody sings yet, or only one can: this page sings into it (by its id: the default may be another one next
      // time). One that has its singer already starts with the others
      if (!slot || !several) {
        if (slot) setSlots(slots.filter(s => s !== slot));
        if (id !== deviceId) onDeviceChange(id);
      }
      if (!micActive) onJoin();
    } else if (id === own) {
      const next = further.find(s => tileOf(s) === at(s));
      if (!next) { onLeave(); return; }
      // (the others sing on as who they are: you are not put on somebody else's microphone)
      off.current.set(id, first ?? 'you');
      setSlots([{ ...next, first: true, deviceId: null }, ...further.filter(s => s !== next)]);
      onDeviceChange(next.deviceId);
    } else if (slot) {
      off.current.set(id, slot);
      setSlots(slots.filter(s => s !== slot));
    } else {
      const was = off.current.get(id);
      if (was === 'you' && first) { beYou(id); return; }
      if (was && was !== 'you' && !nameProblem(was.name, was.id, slots, multiMic?.taken)) {
        const { first: _, ...again } = was;
        setSlots([...slots, { ...again, deviceId: id }]);
      } else setSlots([...slots, addMic(id)]);
    }
  };
  // The tiles: the microphones there are, then the singers whose own is not there (unplugged, or taken by another one here)
  const tileOf = (slot: ExtraMicSlot) => {
    const id = at(slot);
    const there = id !== own && mics.some(m => m.id === id) && further.find(s => at(s) === id) === slot;
    return there ? id : `slot ${slot.id}`;
  };
  const settings = (slot: ExtraMicSlot | undefined) => (
    <MicSettings
      name={multiMic && {
        value: slot?.name ?? multiMic.me, id: slot?.id ?? '', slots,
        taken: slot && !first ? multiMic.taken : multiMic.taken.filter(name => !sameName(name, multiMic.me)),
        onChange: name => setName(slot, name),
      }}
      me={!multiMic || (slot && !first) ? undefined : {
        on: !slot,
        onChange: on => { if (!on) setSlots([addMic(null, true), ...slots]); else if (slot?.first) setSlots(further); else if (slot) beYou(slot.deviceId, slot); },
      }}
      part={duet?.on ? { value: duet.parts[slot?.id ?? ''] ?? 1, singers: duet.singers, onChange: part => duet.onPart(slot?.id ?? '', part) } : undefined}
      color={slot ? slot.color ?? ownColor : ownColor}
      onColor={hue => { if (slot) change(slot, { color: hue }); else onColorChange(hue); }}
      difficulty={slot?.difficulty ?? difficulty}
      onDifficulty={slot ? level => change(slot, { difficulty: level }) : onDifficultyChange}
      voice={voice?.(slot?.id ?? '')}
      micActive={micActive}
      state={slot && multiMic?.states[slot.id]}
    />
  );
  const singerAt = (id: string): MicTile['singer'] => {
    const slot = id === own ? first : further.find(s => tileOf(s) === id);
    if (id !== own && !slot) return undefined;
    return { level: micActive ? (slot ? extraLevels[slot.id] ?? 0 : level) : undefined, settings: settings(slot) };
  };
  const listed = mics.length ? mics : [{ id: own, label: '', singstar: undefined }];
  const names = numbered(listed.map(({ label, singstar }) =>
    (singstar ? t(singstar === 'red' ? 'mic.singstarRed' : 'mic.singstarBlue') : micName(label) || t('mic.unnamedDevice'))));
  const tiles: MicTile[] = [
    ...listed.map(({ id, label, singstar }, i) => ({
      id, singstar, connected: mics.length > 0, title: micName(label) || undefined, singer: singerAt(id),
      name: names[i]!,
    })),
    ...further.filter(s => tileOf(s) !== at(s)).map(s => ({
      id: tileOf(s), connected: false, singer: singerAt(tileOf(s)),
      name: micName(devices?.find(d => d.deviceId === inputOf(at(s)).deviceId)?.label ?? '') || t('mic.unnamedDevice'),
    })),
  ];
  // No microphone listed yet (no access): it is asked for first
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const ask = async () => {
    setAskError(null);
    setAsking(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      for (const track of stream.getTracks()) track.stop();
      setDevices((await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput'));
    } catch (e) {
      setAskError(t((e as Error | null)?.name === 'NotFoundError' ? 'mic.error.noDevice' : 'mic.error.denied'));
    } finally {
      setAsking(false);
    }
  };
  // The panel hangs off its button, which may be anywhere in the bar: moved sideways where the window would cut it off
  // (looked at with every render: the bar moves with the page around it)
  const popRef = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  const fit = () => {
    const pop = popRef.current;
    const button = ref.current?.getBoundingClientRect();
    if (!pop || !button) return;
    const { position, direction } = getComputedStyle(pop);
    const left = direction === 'rtl' ? button.left : button.right - pop.offsetWidth;
    const furthest = document.documentElement.clientWidth - pop.offsetWidth - POP_MARGIN;
    setShift(position === 'fixed' ? 0 : Math.round(Math.max(POP_MARGIN, Math.min(left, furthest)) - left));
  };
  useLayoutEffect(fit);
  const phaseText = micPhase === 'loading' ? t('mic.loading') : t('mic.starting');

  return (
    <div className="relative" ref={ref} data-tour="mic">
      <button
        type="button"
        onClick={() => setOpen(p => !p)}
        title={starting ? phaseText : micActive ? t('mic.on') : t('mic.off')}
        aria-expanded={open}
        aria-busy={starting}
        className={`btn-icon ${
          starting
            ? 'text-neon-cyan'
            : micActive
              ? 'bg-neon-green/15 text-neon-green hover:bg-neon-green/25 hover:text-neon-green'
              : ''
        }`}
      >
        {starting ? <Spinner className="w-4 h-4" /> : micActive ? <MicIcon size={18} strokeWidth={1.8} /> : <MicOffIcon size={18} strokeWidth={1.8} />}
        {micError && !starting && <span aria-hidden="true" className="absolute top-1 right-1 rtl:right-auto rtl:left-1 w-2 h-2 rounded-full bg-red-500 ring-2 ring-[#1e183e]" />}
      </button>

      {open && (
        // On phones the button sits near the middle of a narrow screen, so the
        // panel spans the width under the capsule instead of hanging off its edge
        <div
          className={`pop fixed inset-x-3 top-[4.25rem] sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:rtl:right-auto sm:rtl:left-0 sm:mt-2.5 ${tiles.length < 2 ? 'sm:w-[23rem]' : threeColumns(tiles.length) ? 'sm:w-[26rem] lg:w-[37rem]' : 'sm:w-[26rem]'} max-h-[calc(100dvh-5.5rem)] overflow-y-auto p-4 z-50 space-y-4 text-sm`}
          ref={popRef}
          style={{ ...(tourOpen && TOUR_CAP(5.5)), ...(shift && { translate: `${shift}px` }) }}
          data-tour-pop=""
        >
          <div className="flex items-center justify-between">
            <span className="pop-label">{t('mic.title')}</span>
            {latency && <span className="text-xs text-white/55"><Latency store={latency} /></span>}
          </div>

          <div className={`space-y-4 ${tourOpen ? 'tour-focus' : ''}`}>
          <button
            type="button"
            onClick={micActive ? onLeave : onJoin}
            disabled={starting}
            aria-busy={starting}
            className={`btn w-full ${
              starting
                ? 'btn-ghost text-neon-cyan'
                : micActive
                  ? 'btn-stop'
                  : 'btn-go'
            }`}
          >
            {starting
              ? <><Spinner className="w-4 h-4" />{phaseText}</>
              : micActive
                ? <><span className="w-2 h-2 rounded-full bg-current animate-pulse" />{t('party.leaveSinging')}</>
                : <><MicIcon size={17} />{t('party.joinSinging')}</>}
          </button>
          {micPhase === 'loading' && <p className="text-xs text-white/50 -mt-2">{t('mic.firstTime')}</p>}
          {micError && !starting && <p role="alert" className="text-xs text-red-400 -mt-2">{t(`mic.error.${micError}`)}</p>}

          {duet?.onToggle && (
            <div className="flex items-center justify-between gap-3" title={t(duet.on ? 'party.switchSolo' : 'party.switchDuet')}>
              <span id="mic-duet" className="flex items-center gap-1.5 text-xs text-white/70"><DuetIcon size={14} />{t('party.duetOn')}</span>
              <button type="button" role="switch" aria-checked={duet.on} aria-labelledby="mic-duet" data-duet="" onClick={duet.onToggle} className="switch" />
            </div>
          )}

          {devices && <MicPicker tiles={tiles} singing={micActive} disabled={starting} quiet={tourOpen} onPress={press} t={t} />}
          {devices && !mics.length && canScout() && !!navigator.mediaDevices?.getUserMedia && !starting && (
            <button type="button" data-mic-ask="" onClick={ask} disabled={asking} aria-busy={asking} className="btn btn-ghost btn-sm w-full">
              {asking ? <Spinner className="w-4 h-4" /> : <MicIcon size={15} />}{t('mic.choose')}
            </button>
          )}
          {askError && !mics.length && <p role="alert" className="text-xs text-red-400">{askError}</p>}
          </div>

          {/* (signed in, it is in the settings: SettingsPage) */}
          {onSaveRecordingsChange && !user && (
            <div>
              <div className="flex items-center justify-between gap-3">
                <span id="mic-save-recordings" className="text-xs text-white/70">{t('mic.saveRecordings')}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={saveRecordings}
                  aria-labelledby="mic-save-recordings"
                  aria-describedby="mic-save-recordings-hint"
                  data-save-recordings=""
                  onClick={() => onSaveRecordingsChange(!saveRecordings)}
                  className="switch"
                />
              </div>
              <p id="mic-save-recordings-hint" className="mt-1 text-xs text-white/45 leading-snug">
                {t('mic.saveRecordingsHintGuest')}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default MicPanel;
