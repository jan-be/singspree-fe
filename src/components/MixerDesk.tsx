import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Avatar from './Avatar';
import { MicIcon, MicOffIcon, NoteIcon, SpeakerIcon } from './Icons';
import { LATE_MS, type SingerVoicesControl } from './VolumeControl';
import { faderAt, faderKey, meterFall, meterFill, tapLevel, unmuteLevel, MUSIC_FULL, type LevelTap } from '../logic/levelMeter';
import { playerHue, type PlayerColors } from '../logic/playerColor';
import { createValueStore, useStoreValue } from '../logic/valueStore';
import type { AvatarPaths } from '../logic/avatar';
import type { LiveStore } from '../logic/liveStore';
import type { VoiceSingerView } from '../logic/voiceMixer';

/** A microphone of the host's own device: its name in the party, and how loud it is (RMS; null while it is closed) */
export interface DeskMic {
  name: string;
  level: () => number | null;
  /** its switch for the speakers, where they can take it */
  out?: { on: boolean; onChange: (on: boolean) => void };
}

export interface MixerDeskProps {
  /** 0–100, as in the volume menu (VolumeControl.tsx) */
  volume: number;
  onVolumeChange: (volume: number) => void;
  /** the song's two stems; null: it plays with YouTube's sound, which has one volume and cannot be measured */
  stems: { music: number; onMusicChange: (level: number) => void; vocals: number; onVocalsChange: (level: number) => void } | null;
  /** the page's sound where it can be listened in on; null while there is none */
  nodes: () => { music: AudioNode; karaoke: AudioNode; vocals: AudioNode } | null;
  /** the singers' voices on the speakers; null while the party does not allow them */
  voices: (SingerVoicesControl & { read: () => VoiceSingerView[]; bus: () => AudioNode | null }) | null;
  /** allows them (none: not known yet) */
  onAllowVoices?: () => void;
  /** this device's own microphones, and whether they go to the speakers (none: this device cannot) */
  ownMics: DeskMic[];
  /** who sings this song */
  singers: string[];
  store: LiveStore;
  playerColors?: PlayerColors;
  playerAvatars?: AvatarPaths;
}

/** Past this many microphones that are not on the speakers the desk counts the rest (a crowd party has hundreds) */
const MAX_OFF = 16;
/** A singer's light stays on this long after their last sung note, ms (notes come in batches) */
const LIGHT_MS = 450;

/** Something on the desk that moves by itself: called on every frame of the desk's window */
type Mover = (ms: number) => void;
type Movers = Set<Mover>;

/**
 * A meter, 0..1 by the volume menu's curve: green, then yellow and red near
 * full scale. `read` is the level now (RMS); null: nothing to show.
 */
const Meter = ({ read, full, movers, className = '' }: { read: () => number | null; full?: number; movers: Movers; className?: string }) => {
  const ref = useRef<HTMLDivElement>(null);
  const readRef = useRef(read);
  readRef.current = read;
  useEffect(() => {
    let shown = 0, drawn = -1;
    const move: Mover = ms => {
      shown = meterFall(shown, meterFill(readRef.current() ?? 0, full), ms);
      const pct = Math.round(shown * 100);
      if (pct === drawn || !ref.current) return;
      drawn = pct;
      ref.current.style.clipPath = `inset(${100 - pct}% 0 0 0)`;
      ref.current.dataset.level = String(pct);
    };
    movers.add(move);
    return () => { movers.delete(move); };
  }, [movers, full]);
  return (
    <div aria-hidden="true" className={`w-1.5 rounded-full bg-white/10 overflow-hidden ${className}`}>
      <div ref={ref} data-meter="" className="h-full bg-[linear-gradient(to_top,var(--color-neon-green)_0_65%,#ffd25e_80%,#ff465a)]" style={{ clipPath: 'inset(100% 0 0 0)' }} />
    </div>
  );
};

/** On while `name` sings: their notes are all this page knows of a microphone that is not on the speakers */
const SingingLight = ({ name, store, movers }: { name: string; store: LiveStore; movers: Movers }) => {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let last: unknown = store.notes[name]?.notes.at(-1), left = 0;
    const move: Mover = ms => {
      const note = store.notes[name]?.notes.at(-1);
      left = note && note !== last ? (note.freq > 0 ? LIGHT_MS : left - ms) : left - ms;
      last = note;
      ref.current?.toggleAttribute('data-on', left > 0);
    };
    movers.add(move);
    return () => { movers.delete(move); };
  }, [name, store, movers]);
  return <span ref={ref} data-light={name} aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-white/15 transition-colors duration-100 data-on:bg-neon-green data-on:shadow-[0_0_8px_var(--color-neon-green)]" />;
};

/**
 * A fader standing up. Not a range input: vertical ones are unreliable on
 * WebKit. The knob is taken where it is touched; a press on the track beside
 * it takes it there. Left to right makes no difference to it. `onHold` and
 * `onLetGo` (with where it stands then) tell when a pointer has it.
 */
const Fader = ({ value, onChange, onHold, onLetGo, label, accent }: {
  value: number; onChange: (value: number) => void; onHold: () => void; onLetGo: (value: number) => void; label: string; accent: string;
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const grab = useRef<number | null>(null); // how far from the knob's middle it was taken; null: it is not held
  const heldAt = useRef(value); // where the pointer has it (`value` may be a render behind)
  const to = (e: React.PointerEvent) => {
    const box = trackRef.current?.getBoundingClientRect();
    if (!box) return;
    const next = faderAt(e.clientY - (grab.current ?? 0), box.top, box.bottom);
    heldAt.current = next;
    if (next !== value) onChange(next);
  };
  const end = () => {
    if (grab.current === null) return;
    grab.current = null;
    onLetGo(heldAt.current);
  };
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      aria-valuetext={`${value}%`}
      onPointerDown={e => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const box = trackRef.current?.getBoundingClientRect();
        if (!box) return;
        const knob = box.bottom - (value / 100) * box.height;
        const off = e.clientY - knob;
        grab.current = Math.abs(off) <= 12 ? off : 0;
        e.currentTarget.setPointerCapture(e.pointerId);
        onHold();
        to(e);
      }}
      onPointerMove={e => { if (grab.current !== null) to(e); }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onKeyDown={e => {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        const next = faderKey(e.key, value);
        if (next === null) return;
        e.preventDefault();
        if (next !== value) onChange(next);
      }}
      className="relative w-9 h-full py-2.5 cursor-pointer touch-none select-none rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-white/70"
    >
      <div ref={trackRef} className="relative h-full w-1 mx-auto rounded-full bg-white/15">
        <div className="absolute inset-x-0 bottom-0 rounded-full" style={{ height: `${value}%`, background: accent }} />
        <div className="absolute left-1/2 w-7 h-3.5 -ml-3.5 -mb-[7px] rounded-[5px] bg-white shadow-[0_2px_6px_rgba(0,0,0,0.5)] grid place-items-center" style={{ bottom: `${value}%` }}>
          <span className="w-4 h-0.5 rounded-full bg-ink/50" />
        </div>
      </div>
    </div>
  );
};

interface StripProps {
  name: string;
  value: number;
  onChange: (value: number) => void;
  /** null: nothing to measure, so no meter */
  read: (() => number | null) | null;
  /** the level that fills the meter, if not a microphone's */
  full?: number;
  movers: Movers;
  accent: string;
  icon: React.ReactNode;
  /** what its fader is called (its name, if nothing) */
  label?: string;
  /** what "unmute" brings back when it has stood at 0 from the start */
  usual?: number;
  note?: string;
  warning?: string | null;
}

/** A channel: its name, the fader with its meter, the value, and mute (which brings back where it stood) */
const Strip = ({ name, value, onChange, read, full, movers, accent, icon, label = name, usual = 100, note, warning }: StripProps) => {
  const { t } = useTranslation();
  const [last] = useState(() => unmuteLevel(value, usual));
  useEffect(() => { last.at(value); }, [last, value]);
  const muted = value === 0;
  return (
    <li data-strip={name} className="w-[4.75rem] flex-shrink-0 flex flex-col items-center gap-1.5">
      <span className="h-7 grid place-items-center">{icon}</span>
      <span className="w-full text-center text-xs font-medium text-white/85 truncate" title={name}>{name}</span>
      <div className="h-32 flex items-stretch justify-center gap-1">
        <Fader value={value} onChange={onChange} onHold={last.hold} onLetGo={last.letGo} label={label} accent={accent} />
        {read && <Meter read={read} full={full} movers={movers} className="my-2.5" />}
      </div>
      <button
        type="button"
        aria-pressed={muted}
        aria-label={t('desk.mute', { name })}
        title={t('desk.mute', { name })}
        onClick={() => onChange(muted ? last.level : 0)}
        className={`h-7 min-w-12 px-2 rounded-full text-xs font-semibold tabular-nums cursor-pointer transition-colors ${muted ? 'bg-[#ff465a]/20 text-[#ff8a97] ring-1 ring-inset ring-[#ff465a]/40' : 'bg-white/[0.07] text-white/80 hover:bg-white/[0.14] hover:text-white'}`}
      >
        {muted ? <SpeakerIcon level={0} size={14} className="mx-auto" /> : `${value}%`}
      </button>
      {note && <span className="text-[10px] text-white/45 text-center leading-tight">{note}</span>}
      {warning && <span role="status" className="text-[10px] text-amber-300 text-center leading-tight">{warning}</span>}
    </li>
  );
};

const DeskSwitch = ({ label, on, onChange, hook }: { label: string; on: boolean; onChange: (on: boolean) => void; hook?: string }) => (
  <span className="inline-flex items-center gap-2.5 text-xs text-white/70">
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className="switch" data-desk-switch={hook} />
    {label}
  </span>
);

const NO_VOICES = createValueStore<VoiceSingerView[]>([]);

/**
 * The host's mixer on the second screen: the page's volume, the song's music
 * and vocals, the singers together, and a channel for each microphone.
 *
 * The faders are the volume menu's own values (VolumeControl.tsx), so moving
 * one moves the other. The meters follow the sound itself, frame by frame,
 * outside React: the music's and the singers' together are listened in on
 * where they leave for the speakers, a microphone's is what comes in (muted
 * or not, so it shows whether it works).
 *
 * Only a microphone on the speakers sends its sound here. Of the others this
 * page knows the notes sung, so they get a light that is on while they sing
 * and no fader; each singer decides about the speakers on their own device.
 *
 * The frames are the desk's own window's: the party page may lie hidden
 * behind it, or on a screen where the browser draws it less often.
 */
const MixerDesk = ({ volume, onVolumeChange, stems, nodes, voices, onAllowVoices, ownMics, singers, store, playerColors, playerAvatars }: MixerDeskProps) => {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLElement>(null);
  const [movers] = useState<Movers>(() => new Set());
  const onAir = useStoreValue(voices?.singers ?? NO_VOICES);

  // The taps, on whichever node plays now (the page makes its sound on demand, and anew after it was closed)
  const taps = useRef(new Map<string, { node: AudioNode; tap: LevelTap }>());
  const listen = useCallback((what: string, node: AudioNode | null | undefined) => {
    const had = taps.current.get(what);
    if (had?.node === node) return had?.tap.read() ?? 0;
    had?.tap.close();
    taps.current.delete(what);
    if (!node) return 0;
    const tap = tapLevel(node);
    taps.current.set(what, { node, tap });
    return tap.read();
  }, []);
  useEffect(() => {
    const open = taps.current;
    return () => { for (const { tap } of open.values()) tap.close(); open.clear(); };
  }, []);

  useEffect(() => {
    const win = rootRef.current?.ownerDocument.defaultView;
    if (!win) return undefined;
    let id = 0, last = win.performance.now();
    const frame = (now: number) => {
      const ms = Math.max(0, now - last);
      last = now;
      for (const move of movers) move(ms);
      id = win.requestAnimationFrame(frame);
    };
    id = win.requestAnimationFrame(frame);
    return () => win.cancelAnimationFrame(id);
  }, [movers]);

  const singersNow = () => listen('singers', voices?.bus());
  const voiceNow = (name: string) => voices?.read().find(s => s.name === name)?.rms ?? 0;
  const face = (name: string) => <Avatar username={name} src={playerAvatars?.[name]} hue={playerHue(playerColors, name)} size={28} />;

  const heard = new Set(onAir.map(s => s.name));
  const own = ownMics.filter(m => !heard.has(m.name));
  const ownNames = new Set(own.map(m => m.name));
  const off = singers.filter(name => !heard.has(name) && !ownNames.has(name));

  return (
    <section ref={rootRef} className="pop p-3.5 min-w-0" aria-label={t('desk.mixer')} data-mixer="">
      <h2 className="pop-label mb-3">{t('desk.mixer')}</h2>
      <div className="overflow-x-auto overscroll-x-contain -mx-3.5 px-3.5 pb-1">
        <ul className="flex gap-1 w-max">
          <Strip
            name={t('volume.title')} value={volume} onChange={onVolumeChange} full={MUSIC_FULL} movers={movers} accent="#ffffff"
            icon={<SpeakerIcon size={18} level={volume} />}
            read={stems ? () => Math.hypot(listen('music', nodes()?.music), singersNow()) : null}
          />
          {stems && (
            <>
              <Strip
                name={t('volume.instrumental')} value={stems.music} onChange={stems.onMusicChange} full={MUSIC_FULL} movers={movers} accent="var(--color-neon-purple)"
                icon={<NoteIcon size={18} />} read={() => listen('karaoke', nodes()?.karaoke)}
              />
              <Strip
                name={t('volume.vocals')} value={stems.vocals} onChange={stems.onVocalsChange} full={MUSIC_FULL} movers={movers} accent="var(--color-neon-purple)"
                icon={stems.vocals > 0 ? <MicIcon size={18} /> : <MicOffIcon size={18} />} read={() => listen('vocals', nodes()?.vocals)}
              />
            </>
          )}
          {voices && (
            <Strip
              name={t('voices.singers')} value={voices.level} onChange={voices.onLevelChange} usual={80} movers={movers} accent="var(--color-neon-green)"
              icon={<MicIcon size={18} />} read={singersNow}
            />
          )}
          {onAir.length > 0 && <li aria-hidden="true" className="w-px mx-2 bg-white/10" />}
          {voices && onAir.map(s => (
            <Strip
              key={s.name} name={s.name} label={t('voices.singerLevel', { name: s.name })} movers={movers} accent="var(--color-neon-green)"
              value={Math.round(s.level * 100)} onChange={v => voices.onSingerLevelChange(s.name, v / 100)}
              icon={face(s.name)} read={() => voiceNow(s.name)}
              note={s.phase === 'connecting' ? t('voices.connecting') : s.lagMs != null ? t('voices.lag', { ms: s.lagMs }) : undefined}
              warning={s.ducked ? t('voices.howled') : s.lagMs != null && s.lagMs > LATE_MS ? t('voices.late') : s.capped && s.open ? t('voices.capped') : null}
            />
          ))}
        </ul>
      </div>

      <div className="mt-2.5 flex flex-wrap gap-x-6 gap-y-2">
        {voices && <DeskSwitch label={t('voices.echo')} on={voices.echo} onChange={voices.onEchoChange} />}
        {voices?.onTuneChange && <DeskSwitch label={t('voices.tune')} on={voices.tune} onChange={voices.onTuneChange} hook="tune" />}
        {voices && ownMics.map(m => m.out && <DeskSwitch key={m.name} label={`${m.name}: ${t('mic.speakers')}`} on={m.out.on} onChange={m.out.onChange} hook="own-out" />)}
        {!voices && onAllowVoices && <DeskSwitch label={t('voices.partySwitch')} on={false} onChange={onAllowVoices} hook="voices" />}
      </div>

      {(own.length > 0 || off.length > 0) && (
        <div className="mt-3 pt-3 border-t border-white/10" data-off-speakers="">
          <h3 className="pop-label text-[10px]">{t('desk.notOnSpeakers')}</h3>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {own.map(m => (
              <li key={m.name} data-own-mic={m.name} className="inline-flex items-center gap-2 max-w-full h-9 ps-1 pe-2.5 rounded-full bg-white/[0.07] ring-1 ring-inset ring-white/[0.1]">
                {face(m.name)}
                <span className="truncate text-xs text-white/85">{m.name}</span>
                <Meter read={m.level} movers={movers} className="h-6" />
              </li>
            ))}
            {off.slice(0, MAX_OFF).map(name => (
              <li key={name} data-off={name} className="inline-flex items-center gap-2 max-w-full h-9 ps-1 pe-3 rounded-full bg-white/[0.04] ring-1 ring-inset ring-white/[0.08]">
                {face(name)}
                <span className="truncate text-xs text-white/70">{name}</span>
                <SingingLight name={name} store={store} movers={movers} />
              </li>
            ))}
            {off.length > MAX_OFF && <li className="h-9 flex items-center px-1 text-xs text-white/50">{t('queue.moreSingers', { count: off.length - MAX_OFF })}</li>}
          </ul>
          {voices && off.length > 0 && <p className="mt-2 text-xs text-white/45 leading-snug text-pretty">{t('desk.theirSwitch', { switch: t('mic.speakers') })}</p>}
        </div>
      )}
    </section>
  );
};

export default MixerDesk;
