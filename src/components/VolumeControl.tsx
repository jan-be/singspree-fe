import React, { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { SpeakerIcon, MicIcon, MicOffIcon, NoteIcon } from './Icons';
import { useCloseOnPressOutside } from '../logic/useCloseOnPressOutside';
import { useStoreValue } from '../logic/valueStore';
import type { ValueStore } from '../logic/valueStore';
import type { VoiceSingerView } from '../logic/voiceMixer';
import { findOutput, listOutputs, type OutputDevice, type VocalsOutputState } from '../logic/vocalsOutput';
import Dropdown, { DropdownChevron } from './Dropdown';
import { TOUR_CAP, useTourOpen } from './PartyTour';

/** The host page's voices on the speakers (usePartyVoices.ts): the singers' level, the echo, each singer */
export interface SingerVoicesControl {
  singers: ValueStore<VoiceSingerView[]>;
  /** 0–100 */
  level: number;
  onLevelChange: (level: number) => void;
  echo: boolean;
  onEchoChange: (on: boolean) => void;
  /** the voices pulled to the song's notes (autotune.ts) */
  tune: boolean;
  /** none: the host's account has not turned the experiment on, and there is no switch */
  onTuneChange?: (on: boolean) => void;
  /** 0–1 */
  onSingerLevelChange: (name: string, level: number) => void;
}

/** The song's vocals on an output of their own (vocalsOutput.ts) */
export interface VocalsOutputControl {
  /** the output picked, null: with the music */
  device: OutputDevice | null;
  state: VocalsOutputState;
  onChange: (device: OutputDevice | null) => void;
}

/** A voice this late is heard behind the music (a Bluetooth speaker alone adds half a second) */
export const LATE_MS = 250;

export interface VolumeControlProps {
  volume: number;
  restoreVolume: number;
  vocalsLevel: number;
  instrumentalLevel: number;
  onVolumeChange: (volume: number) => void;
  onVocalsLevelChange: (level: number) => void;
  onInstrumentalLevelChange: (level: number) => void;
  hasStems: boolean;
  volumeTooltip: boolean;
  stemsHint?: boolean;
  onDismissStemsHint?: () => void;
  /** the host's page while the party has voices on */
  singerVoices?: SingerVoicesControl;
  /** where this browser can send the vocals to an output of their own */
  vocalsOutput?: VocalsOutputControl;
  /** the party page's tour (PartyTour.tsx) holds it open for its step */
  tourOpen?: boolean;
}

/** The last level above 0, which a mute toggle brings back; `start` where there was none yet */
const useLastLevel = (level: number, start: number) => {
  const last = useRef(level > 0 ? level : start);
  useEffect(() => { if (level > 0) last.current = level; }, [level]);
  return last;
};

/**
 * Volume popover for PartyBar.
 *
 *   volume             0–100  master volume — always what you hear (YouTube
 *                             volume without stems, both stem GainNodes with stems)
 *   instrumentalLevel  0–100  how much of the instrumental is mixed in; stems only
 *   vocalsLevel        0–100  how much of the original vocals is mixed in; stems only
 *
 * Each row is a horizontal slider (vertical range inputs are unreliable on
 * WebKit) with the icon+label acting as a one-tap mute toggle that restores
 * the previous level when tapped again.
 *
 * restoreVolume: the level a mute toggle brings back when the control starts
 *   at 0 (a joiner whose sound is off by default); 100 without one.
 * volumeTooltip: nudge shown when the user tried the YouTube iframe's own
 *   volume while stems are active (that player is muted on purpose).
 * stemsHint / onDismissStemsHint: one-time callout explaining the Vocals
 *   slider on the first song with stems; dismissed by its button or by
 *   opening the control.
 * singerVoices: the host's page while the party has voices on: the singers'
 *   level, the echo effect, and each voice with its level, how late it comes
 *   out and whether feedback held it down.
 * vocalsOutput: under "Advanced", folded away for the few who have use for it:
 *   the output the original vocals play on, the music staying on the speakers.
 *   Songs with stems only, and only where the browser can (Chrome, Edge).
 */
const VolumeControl = ({
  volume, restoreVolume, vocalsLevel, instrumentalLevel, onVolumeChange, onVocalsLevelChange, onInstrumentalLevelChange,
  hasStems, volumeTooltip, stemsHint = false, onDismissStemsHint, singerVoices, vocalsOutput, tourOpen = false,
}: VolumeControlProps) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(() => Boolean(vocalsOutput?.device)); // (in use: in sight)
  const ref = useRef<HTMLDivElement>(null);
  const lastVolumeRef = useLastLevel(volume, restoreVolume > 0 ? restoreVolume : 100);
  const lastVocalsRef = useLastLevel(vocalsLevel, 100);
  const lastInstrumentalRef = useLastLevel(instrumentalLevel, 100);
  const lastSingersRef = useLastLevel(singerVoices?.level ?? 0, 80);

  // Auto-open when the nudge fires so the user sees where the controls are,
  // and close again with it unless they were used meanwhile: on a TV there is
  // no pointer to click it away with
  const nudgedRef = useRef(false);
  useEffect(() => {
    if (volumeTooltip) {
      setOpen(true);
      nudgedRef.current = true;
    } else if (nudgedRef.current) {
      nudgedRef.current = false;
      setOpen(false);
    }
  }, [volumeTooltip]);
  const used = () => { nudgedRef.current = false; };

  useTourOpen(tourOpen, setOpen);
  useCloseOnPressOutside(open, setOpen, ref);

  const toggleMute = () => onVolumeChange(volume > 0 ? 0 : lastVolumeRef.current);
  const toggleVocals = () => onVocalsLevelChange(vocalsLevel > 0 ? 0 : lastVocalsRef.current);
  const toggleInstrumental = () => onInstrumentalLevelChange(instrumentalLevel > 0 ? 0 : lastInstrumentalRef.current);

  return (
    <div className="relative" ref={ref} onPointerDown={used} onKeyDown={used} data-tour="volume">
      <button
        onClick={() => {
          used();
          if (stemsHint) onDismissStemsHint?.();
          setOpen(p => !p);
        }}
        title={t('volume.title')}
        aria-expanded={open}
        className={`btn-icon ${hasStems ? 'text-neon-purple hover:text-neon-purple' : ''}`}
      >
        <SpeakerIcon size={18} strokeWidth={1.8} level={volume} />
      </button>

      {/* First-time callout: this song has a separate vocal track */}
      {stemsHint && hasStems && !open && (
        <div
          role="note"
          className="pop absolute top-full left-1/2 -translate-x-1/2 mt-2.5 w-72 p-4 z-50 text-sm"
        >
          <div className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-3 h-3 rotate-45 bg-[#251e48] border-l border-t border-white/[0.14]" aria-hidden="true" />
          <div className="flex items-start gap-3">
            <span className="grid place-items-center w-8 h-8 rounded-full bg-neon-purple/15 text-neon-purple flex-shrink-0">
              <MicIcon size={16} />
            </span>
            <p className="text-white/85 leading-snug">{t('volume.stemsHint', { vocals: t('volume.vocals') })}</p>
          </div>
          <div className="mt-3 flex justify-end">
            <button type="button" onClick={onDismissStemsHint} className="btn btn-sm btn-primary">
              {t('volume.gotIt')}
            </button>
          </div>
        </div>
      )}

      {open && (
        <div
          className="pop pop-tall absolute top-full left-1/2 -translate-x-1/2 mt-2.5 w-64 p-4 z-50 space-y-4 overflow-y-auto"
          style={tourOpen ? TOUR_CAP(5.5) : undefined}
          data-tour-pop=""
        >
          {volumeTooltip && hasStems && (
            <div className="text-xs text-neon-purple text-center animate-pulse">
              {t('volume.useTheseControls')}
            </div>
          )}

          <SliderRow
            icon={<SpeakerIcon size={16} level={volume} />}
            label={t('volume.title')}
            value={volume}
            onChange={onVolumeChange}
            onToggle={toggleMute}
            accent="#ffffff"
          />

          {hasStems && (
            <>
              <SliderRow
                icon={<NoteIcon size={16} />}
                label={t('volume.instrumental')}
                value={instrumentalLevel}
                onChange={onInstrumentalLevelChange}
                onToggle={toggleInstrumental}
                accent="var(--color-neon-purple)"
              />
              <SliderRow
                icon={vocalsLevel > 0 ? <MicIcon size={16} /> : <MicOffIcon size={16} />}
                label={t('volume.vocals')}
                value={vocalsLevel}
                onChange={onVocalsLevelChange}
                onToggle={toggleVocals}
                accent="var(--color-neon-purple)"
              />
            </>
          )}

          {singerVoices && (
            <div className="border-t border-white/10 pt-3 space-y-3" data-singer-voices="">
              <SliderRow
                icon={<MicIcon size={16} />}
                label={t('voices.singers')}
                value={singerVoices.level}
                onChange={singerVoices.onLevelChange}
                onToggle={() => singerVoices.onLevelChange(singerVoices.level > 0 ? 0 : lastSingersRef.current)}
                accent="var(--color-neon-green)"
              />
              <SingerRows control={singerVoices} />
              <div className="flex items-center justify-between gap-3 text-xs">
                <span id="voices-echo" className="text-white/70">{t('voices.echo')}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={singerVoices.echo}
                  aria-labelledby="voices-echo"
                  onClick={() => singerVoices.onEchoChange(!singerVoices.echo)}
                  className="switch"
                />
              </div>
              {singerVoices.onTuneChange && (
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span id="voices-tune" className="text-white/70">{t('voices.tune')}</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={singerVoices.tune}
                    aria-labelledby="voices-tune"
                    onClick={() => singerVoices.onTuneChange?.(!singerVoices.tune)}
                    className="switch"
                    data-voices-tune=""
                  />
                </div>
              )}
            </div>
          )}

          {vocalsOutput && hasStems && (
            <div className="border-t border-white/10 pt-3" data-volume-advanced="">
              <button
                type="button"
                onClick={() => setAdvancedOpen(o => !o)}
                aria-expanded={advancedOpen}
                className="w-full flex items-center justify-between text-xs font-medium text-white/60 hover:text-white cursor-pointer transition-colors"
              >
                <span>{t('volume.advanced')}</span>
                <DropdownChevron open={advancedOpen} />
              </button>
              {advancedOpen && <VocalsOutputRow control={vocalsOutput} />}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * Which output the original vocals play on. The browser names the outputs only
 * once the page may use the microphone, so without that there is a button that
 * asks for it (and lets go of the microphone at once).
 */
const VocalsOutputRow = ({ control: { device, state, onChange } }: { control: VocalsOutputControl }) => {
  const { t } = useTranslation();
  const [devices, setDevices] = useState<OutputDevice[] | null>(null); // (null: not listed yet)
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => { listOutputs().then(setDevices).catch(() => {}); };
    refresh();
    navigator.mediaDevices.addEventListener?.('devicechange', refresh);
    return () => navigator.mediaDevices.removeEventListener?.('devicechange', refresh);
  }, []);

  const ask = async () => {
    setError(null);
    setAsking(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      for (const track of stream.getTracks()) track.stop();
      setDevices(await listOutputs());
    } catch (e) {
      setError(t((e as Error | null)?.name === 'NotFoundError' ? 'mic.error.noDevice' : 'mic.error.denied'));
    } finally {
      setAsking(false);
    }
  };

  if (!devices) return null;
  const listed = device && findOutput(devices, device);
  const known = device && !listed ? [...devices, device] : devices; // (unplugged: still named)
  const problem = !device || !devices.length ? null
    : state === 'missing' ? t('volume.outputMissing', { device: device.label })
      : state === 'failed' ? t('volume.outputFailed') : null;
  return (
    <div className="mt-3 space-y-2">
      <div className="text-xs text-white/85">{t('volume.vocalsOutput')}</div>
      {known.length > 0 && (
        <Dropdown
          value={(listed ?? device)?.id ?? ''}
          options={[{ value: '', label: t('volume.sameOutput') }, ...known.map(d => ({ value: d.id, label: d.label }))]}
          onChange={id => onChange(known.find(d => d.id === id) ?? null)}
          label={t('volume.vocalsOutput')}
          matchWidth
          className="field h-9 px-2.5 text-xs cursor-pointer flex items-center justify-between gap-2 text-start"
        />
      )}
      {!devices.length && (
        <button type="button" onClick={ask} disabled={asking} aria-busy={asking} className="btn btn-ghost btn-sm w-full" data-show-outputs="">
          {t('volume.showOutputs')}
        </button>
      )}
      {problem && <p role="status" className="text-[11px] text-amber-300 leading-snug">{problem}</p>}
      {error && <p role="alert" className="text-[11px] text-red-400 leading-snug">{error}</p>}
      <p className="text-[11px] text-white/45 leading-snug">{t(devices.length ? 'volume.vocalsOutputHint' : 'volume.showOutputsHint')}</p>
    </div>
  );
};

/** Each voice the host's page plays: its level, a meter, how late it is and what the feedback guard did */
const SingerRows = ({ control }: { control: SingerVoicesControl }) => {
  const { t } = useTranslation();
  const singers = useStoreValue(control.singers);
  if (!singers.length) return <p className="text-xs text-white/45 leading-snug">{t('voices.nobody')}</p>;
  return (
    <ul className="space-y-2.5">
      {singers.map(s => {
        const pct = Math.min(100, Math.round(Math.sqrt(Math.min(1, s.rms / 0.25)) * 100));
        const notes = [
          s.phase === 'connecting' ? t('voices.connecting') : null,
          s.lagMs != null ? t('voices.lag', { ms: s.lagMs }) : null,
          s.route === 'relay' ? t('voices.relayed') : null,
        ].filter(Boolean).join(' · ');
        const warning = s.ducked ? t('voices.howled')
          : s.lagMs != null && s.lagMs > LATE_MS ? t('voices.late')
            : s.capped && s.open ? t('voices.capped') : null;
        return (
          <li key={s.name} data-voice={s.name}>
            <div className="flex items-center justify-between text-xs mb-1 gap-2">
              <span className="truncate text-white/85 font-medium">{s.name}</span>
              <span className="text-white/45 tabular-nums shrink-0">{Math.round(s.level * 100)}%</span>
            </div>
            <input
              type="range" min="0" max="100" step="1" value={Math.round(s.level * 100)}
              onChange={e => control.onSingerLevelChange(s.name, Number(e.target.value) / 100)}
              aria-label={t('voices.singerLevel', { name: s.name })}
              className="range"
              style={{ '--v': `${Math.round(s.level * 100)}%`, '--accent': 'var(--color-neon-green)' }}
            />
            <div className="mt-1 h-1 rounded-full bg-white/10 overflow-hidden">
              <div className={`h-full rounded-full transition-[width] duration-100 ${s.open ? 'bg-neon-green' : 'bg-white/30'}`} style={{ width: `${pct}%` }} />
            </div>
            {notes && <p className="mt-1 text-[11px] text-white/45">{notes}</p>}
            {warning && <p className="mt-0.5 text-[11px] text-amber-300 leading-snug">{warning}</p>}
          </li>
        );
      })}
    </ul>
  );
};

interface SliderRowProps {
  icon: React.ReactNode;
  label: string;
  value: number;
  onChange: (value: number) => void;
  onToggle: () => void;
  accent: string;
}

const SliderRow = ({ icon, label, value, onChange, onToggle, accent }: SliderRowProps) => (
  <div>
    <div className="flex items-center justify-between text-xs mb-1">
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={value === 0}
        title={label}
        className={`flex items-center gap-2 cursor-pointer transition-colors ${
          value > 0 ? 'text-white/85 hover:text-white' : 'text-white/40 hover:text-white/70'
        }`}
      >
        {icon}
        <span className="font-medium">{label}</span>
      </button>
      <span className="text-white/45 tabular-nums">{value}%</span>
    </div>
    <input
      type="range" min="0" max="100" step="1" value={value}
      onChange={e => onChange(Number(e.target.value))}
      aria-label={label}
      className="range"
      style={{ '--v': `${value}%`, '--accent': accent }}
    />
  </div>
);

export default VolumeControl;
