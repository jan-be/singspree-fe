import React, { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { MicIcon, MicOffIcon, Spinner } from './Icons';
import PingIndicator from './PingIndicator';
import { DropdownChevron } from './Dropdown';
import MicPicker, { Meter } from './MicPicker';
import { PLAYER_COLOR_PALETTE, hueToCss } from '../logic/playerColor';
import { DEFAULT_DIFFICULTY, DIFFICULTIES, TOLERANCE, type Difficulty } from '../logic/difficulty';
import { useCloseOnPressOutside } from '../logic/useCloseOnPressOutside';
import { useStoreValue } from '../logic/valueStore';
import { NAME_MAX, deviceKey, micName, nameProblem, newExtraMic, realInputs, singstarKind, slotInputs, type ExtraMicSlot, type ExtraSingerState } from '../logic/extraSingers';
import type { MicPhase, MicStats } from '../logic/MicrophoneInput';
import { useAuth } from '../logic/AuthContext';
import type { ValueStore } from '../logic/valueStore';
import type { VoiceLinkState } from '../logic/voiceLink';
import { TOUR_CAP } from './PartyTour';

/**
 * Microphone panel (top right): join / leave singing, input device, a live
 * input level, your colour and your latency. Replaces the old "join singing"
 * button and the colour dot in the scoreboard.
 *
 * Which microphone: one picker (MicPicker.tsx) for this page's own, for "Add
 * microphone" and for changing an added one, unfolded where it was asked for.
 * It listens to all of them while it shows and lights up the one tapped.
 *
 * Device names are only known once microphone access was granted; the list
 * is refreshed when the panel opens and when devices change. Before that the
 * browser lists none: the picker asks for access first (and lets go of the
 * microphone again at once).
 *
 * Joining takes a moment (the first time several seconds, see initMicInput):
 * while micPhase is set the mic button spins, closed panel or not, and the
 * join button says what is happening and cannot be pressed twice. micError
 * says why the last attempt failed (and puts a red dot on the mic button).
 *
 * SingStar microphones: a receiver is one input with a microphone on each
 * channel. This page sings into the blue one, the red one comes as another
 * microphone below. By itself for a receiver the browser names (PartyPage, as it
 * opens); taken off, "Add microphone" brings it back. Any other stereo input has
 * the box "Two microphones on this input (stereo)", off unless ticked; one with a
 * single channel has nothing (singstarKind).
 *
 * Difficulty (logic/difficulty.ts): how far off a note the singer may be, each
 * microphone its own. It takes effect at once, for the song so far too: the
 * server counts every level.
 *
 * "Save recordings" (saveRecordings, on unless turned off; logic/takes.ts):
 * on, each song sung here is kept to listen to on the singer's profile;
 * off, nothing is recorded at all.
 *
 * "My voice on the speakers" (voice, while the party has voices on;
 * usePartyVoices.ts): this microphone also plays through the host's speakers,
 * with how the connection to the host's page is doing.
 */

/** An extra microphone's state: its singer's (extraSingers.ts), or the page's 'sameDevice' (two on one input) */
export type ExtraMicState = ExtraSingerState | { phase: 'off'; error: 'sameDevice'; stats: null };

/** The page's extra microphones and their states (PartyPage multiMic) */
export interface MultiMic {
  slots: ExtraMicSlot[];
  states: Record<string, ExtraMicState | undefined>;
  /** the names others in the party sing under */
  taken: string[];
  onSlotsChange: (slots: ExtraMicSlot[]) => void;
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
  ownColor: number;
  onColorChange: (hue: number) => void;
  latency?: LatencyStore;
  onOpenChange?: (open: boolean) => void;
  difficulty?: Difficulty;
  onDifficultyChange?: (level: Difficulty) => void;
  saveRecordings?: boolean;
  onSaveRecordingsChange?: (on: boolean) => void;
  /** the singer's switch for their voice on the host's speakers; state: the connection (null on the host's page) */
  voice?: { on: boolean; onChange: (on: boolean) => void; state: VoiceLinkState | null };
  /** the party page's tour (PartyTour.tsx) holds it open for its step, "More microphones" unfolded */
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
/** How the singer's voice on the speakers is doing, under its switch */
const VoiceStatus = ({ voice, micActive, t }: { voice: NonNullable<MicPanelProps['voice']>; micActive: boolean; t: TFunction }) => {
  const st = voice.state;
  const [text, tone] = !voice.on ? [t('voices.mineHint'), 'text-white/45']
    : !st ? [t('voices.mineLocal'), 'text-white/45']           // the host's page: straight in
      : st.phase === 'on' ? [st.route === 'relay' ? t('voices.onSpeakersRelayed') : t('voices.onSpeakers'), 'text-neon-green']
        : st.phase === 'failed' ? [st.reason === 'no_answer' ? t('voices.noAnswer') : t('voices.noPath'), 'text-red-400']
          : st.phase === 'connecting' ? [t('voices.connecting'), 'text-neon-cyan']
            : [micActive ? t('voices.withSong') : t('voices.withMic'), 'text-white/45'];
  return <p id="mic-voice-out-state" role={st?.phase === 'failed' ? 'alert' : undefined} data-voice-state={st?.phase ?? 'local'} className={`mt-1 text-xs leading-snug ${tone}`}>{text}</p>;
};

/** A microphone's difficulty */
const DifficultySlider = ({ level, onChange }: { level: Difficulty; onChange: (level: Difficulty) => void }) => {
  const { t, i18n } = useTranslation();
  const id = useId(); // one per microphone
  return (
    <div>
      <div className="flex items-center justify-between gap-3 text-xs">
        <span id={`${id}-label`} className="text-white/70">{t('mic.difficulty')}</span>
        <span aria-hidden="true" data-difficulty-level="" className="text-white font-semibold">{t(`difficulty.${level}`)}</span>
      </div>
      {/* (left to right in every language: easiest to hardest, the track's fill with it) */}
      <input
        type="range" min="0" max={DIFFICULTIES.length - 1} step="1" value={DIFFICULTIES.indexOf(level)}
        onChange={e => onChange(DIFFICULTIES[Number(e.target.value)] ?? DEFAULT_DIFFICULTY)}
        dir="ltr"
        aria-labelledby={`${id}-label`}
        aria-valuetext={t(`difficulty.${level}`)}
        aria-describedby={`${id}-hint`}
        data-difficulty-slider=""
        className="range mt-1"
        style={{ '--v': `${(DIFFICULTIES.indexOf(level) / (DIFFICULTIES.length - 1)) * 100}%`, '--accent': 'var(--color-neon-green)' }}
      />
      {/* A mark per level, under where the thumb stops (its centre stays 8 px from the ends) */}
      <div dir="ltr" aria-hidden="true" className="flex justify-between px-1.5 -mt-0.5">
        {DIFFICULTIES.map(d => <span key={d} className={`w-1 h-1 rounded-full ${d === level ? 'bg-white' : 'bg-white/30'}`} />)}
      </div>
      <p id={`${id}-hint`} className="mt-1.5 text-xs text-white/45 leading-snug">
        {t('mic.difficultyHint', { n: TOLERANCE[level].toLocaleString(i18n.language) })}
      </p>
    </div>
  );
};

/** One extra microphone: its name (kept when the field is left), input, level, difficulty and state */
interface ExtraMicRowProps {
  slot: ExtraMicSlot;
  state: ExtraMicState | undefined;
  level: number | undefined;
  /** its microphone's name */
  input: string;
  /** the picker for another one, while it shows here */
  picker: ReactNode;
  onChoose: () => void;
  slots: ExtraMicSlot[];
  taken: string[];
  onChange: (slot: ExtraMicSlot) => void;
  onRemove: () => void;
  t: TFunction;
}
/** What a microphone is chosen with: the name of the one in use, the picker unfolding under it */
const MicChoice = ({ name, open, busy = false, onClick, className, t }: { name: string; open: boolean; busy?: boolean; onClick: () => void; className: string; t: TFunction }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={busy}
    aria-busy={busy}
    aria-expanded={open}
    aria-label={`${t('mic.device')}: ${name}`}
    data-mic-choice=""
    className={`field w-full text-sm cursor-pointer flex items-center justify-between gap-2 text-start ${className}`}
  >
    <span className="truncate">{name}</span>
    {busy ? <Spinner className="w-4 h-4 shrink-0" /> : <DropdownChevron open={open} />}
  </button>
);

const ExtraMicRow = ({ slot, state, level, input, picker, onChoose, slots, taken, onChange, onRemove, t }: ExtraMicRowProps) => {
  const [name, setName] = useState(slot.name);
  useEffect(() => { setName(slot.name); }, [slot.name]);
  const problem = nameProblem(name, slot.id, slots, taken);
  const commit = () => { if (!problem && name.trim() !== slot.name) onChange({ ...slot, name: name.trim() }); };
  const error = state?.error === 'taken' ? t('mic.nameTaken')
    : state?.error === 'sameDevice' ? t('mic.sameDevice')
      : state?.error ? t(`mic.error.${state.error}`) : null;
  return (
    <div className="rounded-xl bg-white/[0.04] ring-1 ring-white/10 p-2.5 space-y-2">
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className="w-3 h-3 rounded-full shrink-0" style={{ background: slot.color != null ? hueToCss(slot.color) : 'rgba(255,255,255,0.3)' }} />
        <input
          value={name}
          maxLength={NAME_MAX}
          onChange={e => setName(e.target.value)}
          onBlur={commit}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          aria-label={t('mic.name')}
          aria-invalid={!!problem}
          className="field h-9 px-2.5 text-sm flex-1 min-w-0"
        />
        <button type="button" onClick={onRemove} title={t('mic.remove')} aria-label={t('mic.remove')} className="btn-icon w-8 h-8 shrink-0">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
        </button>
      </div>
      {problem && <p role="alert" className="text-xs text-red-400">{problem === 'taken' ? t('mic.nameTaken') : t('mic.nameEmpty')}</p>}
      {slot.red ? <p className="text-xs text-white/70">{input}</p> : (
        <div>
          <MicChoice name={input} open={!!picker} onClick={onChoose} className="h-9 px-2.5" t={t} />
          {picker}
        </div>
      )}
      <Meter level={state?.phase === 'on' ? level : 0} />
      <DifficultySlider level={slot.difficulty} onChange={difficulty => onChange({ ...slot, difficulty })} />
      {state?.phase === 'starting' && <p className="text-xs text-neon-cyan">{t('mic.starting')}</p>}
      {state?.phase === 'on' && state.voice === 'on' && <p className="text-xs text-neon-green">{t('voices.onSpeakers')}</p>}
      {state?.phase === 'on' && state.voice === 'failed' && <p className="text-xs text-red-400">{t('voices.failed')}</p>}
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </div>
  );
};

const MicPanel = ({
  micActive, micPhase = null, micError = null, onJoin, onLeave, statsRef,
  deviceId, onDeviceChange, multiMic,
  ownColor, onColorChange, latency, onOpenChange,
  difficulty = DEFAULT_DIFFICULTY, onDifficultyChange,
  saveRecordings = true, onSaveRecordingsChange, voice, tourOpen = false,
}: MicPanelProps) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  // The page keeps the microphone open while the panel shows its level (micStandby.ts)
  useEffect(() => { onOpenChange?.(open); }, [open, onOpenChange]);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [level, setLevel] = useState(0);
  const [extraLevels, setExtraLevels] = useState<Record<string, number>>({});
  const [moreOpen, setMoreOpen] = useState(() => (multiMic?.slots?.length ?? 0) > 0);
  // The picker: for this page's own microphone, for a new one, or for a slot's (its id)
  const [picking, setPicking] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const extraStatesRef = useRef(multiMic?.states);
  extraStatesRef.current = multiMic?.states;

  // The tour opens the panel with "More microphones" unfolded and in sight, and
  // afterwards leaves the panel closed and that part as it found it
  const moreRef = useRef<HTMLDivElement>(null);
  const toured = useRef<{ more: boolean } | null>(null);
  useEffect(() => {
    if (tourOpen) {
      if (!toured.current) toured.current = { more: moreOpen };
      setOpen(true);
      setMoreOpen(true);
    } else if (toured.current) {
      setMoreOpen(toured.current.more);
      toured.current = null;
      setOpen(false);
    }
  }, [tourOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = moreRef.current;
    if (!tourOpen || !open || !moreOpen || !el) return undefined;
    // (and again as it grows: the microphones are listed a moment later, and "Add microphone" with them)
    const show = () => el.scrollIntoView({ block: 'nearest' });
    const ro = new ResizeObserver(show);
    ro.observe(el);
    return () => ro.disconnect();
  }, [tourOpen, open, moreOpen]);

  useCloseOnPressOutside(open, setOpen, ref);
  // (the picker listens to every microphone: never left open behind a closed panel)
  useEffect(() => { if (!open) setPicking(null); }, [open]);

  useEffect(() => {
    if (!open || !navigator.mediaDevices?.enumerateDevices) return;
    const refresh = () => navigator.mediaDevices.enumerateDevices()
      .then(list => setDevices(list.filter(d => d.kind === 'audioinput')))
      .catch(() => {});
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
  // Every microphone once: what this page's microphones use is not offered to the others
  const slots = multiMic?.slots ?? [];
  const inputs = realInputs(devices);
  const listed = inputs.length > 0;
  const nameOf = (id: string | null) => {
    const label = inputs.find(d => d.deviceId === deviceKey(id, devices))?.label;
    return label === undefined ? t('mic.defaultDevice') : micName(label) || t('mic.unnamedDevice');
  };
  const addMic = (device: string | null, red = false) => multiMic?.onSlotsChange([...multiMic.slots, newExtraMic(multiMic.slots, {
    label: n => t('mic.extraName', { n }), taken: multiMic.taken, palette: PLAYER_COLOR_PALETTE, usedColors: [ownColor], device, red,
  })]);
  // No microphone listed yet (no access): it is asked for first
  const [asking, setAsking] = useState<string | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  const choose = async (what: string) => {
    setAskError(null);
    if (picking === what) { setPicking(null); return; }
    if (listed) { setPicking(what); return; }
    setAsking(what);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      for (const track of stream.getTracks()) track.stop();
      setDevices((await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput'));
      setPicking(what);
    } catch (e) {
      setAskError(t((e as Error | null)?.name === 'NotFoundError' ? 'mic.error.noDevice' : 'mic.error.denied'));
    } finally {
      setAsking(null);
    }
  };
  /** the picker where it was asked for: `own` is the microphone chosen there now (undefined: a new one) */
  const pickerFor = (what: string, own: string | null | undefined, onPick: (deviceId: string) => void) => {
    if (picking !== what || !listed) return null;
    const inUse = new Map(slots.filter(s => !s.red && s.id !== what).map(s => [deviceKey(s.deviceId, devices), s.name]));
    if (what !== 'own') inUse.set(deviceKey(deviceId, devices), t('mic.you'));
    return (
      <MicPicker devices={inputs} chosen={own === undefined ? null : deviceKey(own, devices)} inUse={inUse} t={t} onPick={id => { setPicking(null); onPick(id); }} />
    );
  };
  const used = new Set([deviceId, ...slotInputs(slots)].map(id => deviceKey(id, devices)));
  const anyFree = inputs.some(d => !used.has(d.deviceId));
  // SingStar microphones: the red one is a slot of its own, there or not
  const singstar = slots.some(s => s.red);
  const kind = multiMic ? singstarKind(deviceId, devices) : null;
  const addRed = () => {
    setMoreOpen(true); // (where the red one shows, or why it cannot)
    // (the device by its id, not as the default: that may be another one next time)
    const own = deviceKey(deviceId, devices);
    if (own !== deviceId && devices.some(d => d.deviceId === own)) onDeviceChange(own);
    addMic(null, true);
  };
  const setSingstar = (on: boolean) => { if (on) addRed(); else multiMic?.onSlotsChange(slots.filter(s => !s.red)); };
  const redFree = kind === 'receiver' && !singstar;
  const redName = t(kind === 'receiver' ? 'mic.singstarRed' : 'mic.stereoRight');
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
          className="pop fixed inset-x-3 top-[4.25rem] sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:rtl:right-auto sm:rtl:left-0 sm:mt-2.5 sm:w-[19rem] max-h-[calc(100dvh-5.5rem)] overflow-y-auto p-4 z-50 space-y-4 text-sm"
          style={tourOpen ? TOUR_CAP(5.5) : undefined}
          data-tour-pop=""
        >
          <div className="pop-label">{t('mic.title')}</div>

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

          <div>
            <span className="block mb-1.5 text-xs text-white/55" aria-hidden="true">{t('mic.device')}</span>
            <MicChoice name={nameOf(deviceId)} open={picking === 'own'} busy={asking === 'own'} onClick={() => choose('own')} className="h-10 px-3" t={t} />
            {pickerFor('own', deviceId, id => { if (id !== deviceId) onDeviceChange(id); })}
            {askError && !listed && <p role="alert" className="mt-1.5 text-xs text-red-400">{askError}</p>}
            {picking !== 'own' && kind !== 'receiver' && (singstar || kind === 'maybe') && (
              <label className="mt-2 flex items-center gap-2 text-xs text-white/70 cursor-pointer">
                <input type="checkbox" checked={singstar} onChange={e => setSingstar(e.target.checked)} data-singstar="" className="accent-hot" />
                {t('mic.stereo')}
              </label>
            )}
            {picking !== 'own' && singstar && <p className="mt-1 text-xs text-white/45 leading-snug">{t(kind === 'receiver' ? 'mic.singstarHint' : 'mic.stereoHint')}</p>}
          </div>

          <div>
            <div className="flex items-center justify-between text-xs text-white/55">
              <span>{t('mic.level')}</span>
              {latency && <Latency store={latency} />}
            </div>
            <div className="mt-2"><Meter level={micActive ? level : 0} /></div>
          </div>

          {onDifficultyChange && <DifficultySlider level={difficulty} onChange={onDifficultyChange} />}

          {onSaveRecordingsChange && (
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
                {t(user ? 'mic.saveRecordingsHint' : 'mic.saveRecordingsHintGuest')}
              </p>
            </div>
          )}

          {voice && (
            <div>
              <div className="flex items-center justify-between gap-3">
                <span id="mic-voice-out" className="text-xs text-white/70">{t('voices.mine')}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={voice.on}
                  aria-labelledby="mic-voice-out"
                  aria-describedby={voice.state ? 'mic-voice-out-state mic-voice-out-delay' : 'mic-voice-out-state'}
                  data-voice-out=""
                  onClick={() => voice.onChange(!voice.on)}
                  className="switch"
                />
              </div>
              <VoiceStatus voice={voice} micActive={micActive} t={t} />
              {voice.state && <p id="mic-voice-out-delay" data-voice-delay="" className="mt-1 text-xs text-white/45 leading-snug">{t('voices.delayNote')}</p>}
            </div>
          )}

          {multiMic && (
            // Advanced: more microphones on this device, each its own singer (the tour's step rings it)
            <div ref={moreRef} className={`border-t border-white/10 pt-3 ${tourOpen ? 'tour-focus' : ''}`}>
              <button
                type="button"
                onClick={() => setMoreOpen(o => !o)}
                aria-expanded={moreOpen}
                className="w-full flex items-center justify-between text-sm font-medium text-white cursor-pointer"
              >
                <span>{t('mic.more')}{multiMic.slots.length > 0 && <span className="ms-1.5 text-white/45">({multiMic.slots.length})</span>}</span>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"
                  className={`transition-transform ${moreOpen ? 'rotate-180' : ''}`}><path d="m6 9 6 6 6-6" /></svg>
              </button>
              {moreOpen && (
                <div className="mt-3 space-y-3">
                  <p className="text-xs text-white/50 leading-relaxed">{t('mic.moreHint')}</p>
                  {multiMic.slots.map(slot => {
                    const change = (next: ExtraMicSlot) => multiMic.onSlotsChange(multiMic.slots.map(s => (s.id === slot.id ? next : s)));
                    return (
                      <ExtraMicRow
                        key={slot.id}
                        slot={slot}
                        state={multiMic.states[slot.id]}
                        level={extraLevels[slot.id]}
                        input={slot.red ? redName : nameOf(slot.deviceId)}
                        picker={pickerFor(slot.id, slot.deviceId, id => change({ ...slot, deviceId: id }))}
                        onChoose={() => choose(slot.id)}
                        slots={multiMic.slots}
                        taken={multiMic.taken}
                        onChange={change}
                        onRemove={() => multiMic.onSlotsChange(multiMic.slots.filter(s => s.id !== slot.id))}
                        t={t}
                      />
                    );
                  })}
                  {listed && !redFree && !anyFree ? (
                    <p className="text-xs text-white/45">{t('mic.noFreeDevice')}</p>
                  ) : !!navigator.mediaDevices?.getUserMedia && (
                    <div>
                      <button type="button" data-add-mic="" onClick={() => { if (redFree) addRed(); else choose('add'); }} disabled={asking === 'add'} aria-busy={asking === 'add'} aria-expanded={picking === 'add'} className="btn btn-ghost btn-sm w-full">
                        {asking === 'add' ? <Spinner className="w-4 h-4" /> : <MicIcon size={15} />}{t('mic.add')}
                      </button>
                      {pickerFor('add', undefined, id => addMic(id))}
                    </div>
                  )}
                  {multiMic.slots.length > 0 && !micActive && <p className="text-xs text-white/45">{t('mic.followsYours')}</p>}
                </div>
              )}
            </div>
          )}

          <div>
            <div className="text-xs text-white/55 mb-2.5">{t('party.yourColor')}</div>
            <div className="flex flex-wrap gap-2.5">
              {PLAYER_COLOR_PALETTE.map(h => (
                <button
                  key={h}
                  type="button"
                  onClick={() => onColorChange(h)}
                  aria-pressed={ownColor === h}
                  className={`w-6 h-6 rounded-full transition-transform cursor-pointer ${
                    ownColor === h ? 'ring-2 ring-white ring-offset-2 ring-offset-[#251e48]' : 'hover:scale-110'
                  }`}
                  style={{ background: hueToCss(h) }}
                  title={t('party.yourColor')}
                />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MicPanel;
