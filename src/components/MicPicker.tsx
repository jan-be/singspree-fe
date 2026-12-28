import { useEffect, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { MicIcon } from './Icons';
import { canScout, isBluetooth, scoutMicrophones } from '../logic/micScout';
import { micName } from '../logic/extraSingers';

/** A live input level (RMS, 0 to ~0.3 in practice) as a bar */
export const Meter = ({ level }: { level: number | undefined }) => (
  <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
    <div
      className="h-full rounded-full bg-gradient-to-r from-neon-green to-neon-cyan transition-[width] duration-75"
      style={{ width: `${Math.min(100, Math.round(Math.sqrt(Math.min(1, (level ?? 0) / 0.25)) * 100))}%` }}
    />
  </div>
);

/** ms: how long a tapped microphone stays lit, for the hand to get to the mouse */
const LIT_MS = 4000;

/** Who sings into a microphone, for its tile */
export interface MicSinger {
  /** "You", an added microphone's name, or both of a receiver's */
  name: string;
  color: string;
  /** its level where it is open for singing anyway (RMS) */
  level?: number;
}

/**
 * Every connected microphone as a tile, side by side in the microphone panel: a
 * press on one and it sings, another press and it is off. While they show, all
 * of them are listened to (micScout.ts): each has its level, and the one
 * somebody taps or talks into lights up, so it is found without knowing its
 * name; one out of reach (a webcam's) goes by its name. Phones and Safari open
 * no second microphone and a Bluetooth headset would drop to call quality:
 * those have a level only while they sing.
 */
const MicPicker = ({ devices, singers, singing, disabled = false, quiet = false, onPress, t }: {
  /** the real inputs, no aliases */
  devices: readonly MediaDeviceInfo[];
  /** by device id */
  singers: ReadonlyMap<string, MicSinger>;
  /** the microphones are on, not only chosen */
  singing: boolean;
  disabled?: boolean;
  /** listens to nothing (the tour opened the panel, not the singer) */
  quiet?: boolean;
  onPress: (deviceId: string) => void;
  t: TFunction;
}) => {
  const [levels, setLevels] = useState<Record<string, number>>({});
  const [lit, setLit] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const scouting = !quiet && devices.length > 1 && canScout();
  // (a string, so that only a microphone that comes or goes starts it again)
  const heard = scouting ? devices.filter(d => !isBluetooth(d.label)).map(d => d.deviceId).join('\n') : '';
  useEffect(() => {
    if (!heard) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stop: (() => void) | null = null;
    const start = () => {
      stop ??= scoutMicrophones(heard.split('\n'), {
        onLevels: setLevels,
        onTap: id => {
          setLit(id);
          clearTimeout(timer);
          timer = setTimeout(() => setLit(null), LIT_MS);
          gridRef.current?.querySelector(`[data-mic="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
        },
      });
    };
    const end = () => { stop?.(); stop = null; setLevels({}); };
    // (nothing is listened to behind another tab)
    const follow = () => { if (document.visibilityState === 'hidden') end(); else start(); };
    follow();
    document.addEventListener('visibilitychange', follow);
    return () => {
      document.removeEventListener('visibilitychange', follow);
      clearTimeout(timer);
      end();
      setLit(null);
    };
  }, [heard]);
  return (
    <div>
      {scouting && <p className="mb-2 text-xs text-white/55">{t('mic.pickHint')}</p>}
      <div
        ref={gridRef}
        role="group"
        aria-label={t('mic.device')}
        data-mic-picker=""
        className={`grid gap-2 ${devices.length > 4 ? 'grid-cols-2 sm:grid-cols-3' : devices.length > 1 ? 'grid-cols-2' : ''}`}
      >
        {devices.map(d => {
          const who = singers.get(d.deviceId);
          const on = !!who && singing;
          const tapped = d.deviceId === lit;
          const name = micName(d.label) || t('mic.unnamedDevice');
          // (a peak: about twice the level a singing one gives)
          const level = levels[d.deviceId] === undefined ? who?.level : levels[d.deviceId]! / 2;
          const silent = scouting && level === undefined && isBluetooth(d.label);
          return (
            <button
              key={d.deviceId}
              type="button"
              data-mic={d.deviceId}
              data-lit={tapped || undefined}
              aria-pressed={on}
              disabled={disabled}
              title={name}
              onClick={() => onPress(d.deviceId)}
              className={`min-w-0 rounded-xl p-2.5 flex flex-col gap-1.5 text-start cursor-pointer disabled:cursor-default transition-[background-color,box-shadow] ${
                tapped ? 'bg-neon-cyan/25 ring-2 ring-neon-cyan'
                  : on ? 'bg-neon-green/15 ring-2 ring-neon-green/80 hover:bg-neon-green/20'
                    : `bg-white/[0.06] hover:bg-white/[0.12] ring-1 ${who ? 'ring-white/40' : 'ring-white/10'}`
              }`}
            >
              <span className="w-full flex items-center gap-1.5 h-4">
                <MicIcon size={15} className={`shrink-0 ${tapped ? 'text-neon-cyan' : on ? 'text-neon-green' : 'text-white/50'}`} />
                {who && (
                  <span className="ms-auto min-w-0 flex items-center gap-1.5 text-xs text-white/80">
                    <span aria-hidden="true" className="w-2 h-2 rounded-full shrink-0" style={{ background: who.color }} />
                    <span className="truncate">{who.name}</span>
                  </span>
                )}
              </span>
              <span className="w-full flex-1 text-xs leading-snug text-white line-clamp-3 break-words">{name}</span>
              {silent ? <span className="text-xs leading-none text-white/45">{t('mic.notHeard')}</span>
                // (no empty bar where nothing listens: it would look like a dead microphone)
                : (scouting || level !== undefined) && <span className="w-full"><Meter level={level} /></span>}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default MicPicker;
