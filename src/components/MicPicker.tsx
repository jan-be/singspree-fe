import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { TFunction } from 'i18next';
import { MicIcon } from './Icons';
import { canScout, isBluetooth, scoutMicrophones } from '../logic/micScout';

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

/** One microphone in the grid */
export interface MicTile {
  /** connectedMics' id; an id of its own where there is no such microphone */
  id: string;
  name: string;
  /** the device's own name, where `name` is another */
  title?: string;
  /** which of a SingStar receiver's two: its icon has that colour */
  singstar?: 'blue' | 'red';
  /** connected, so that it can be listened to */
  connected: boolean;
  /** somebody sings into it (or will, once singing is on) */
  singer?: {
    /** its level where it is open for singing anyway (RMS) */
    level?: number;
    settings: ReactNode;
  };
}

/** The grid's columns, and the panel's width to go with them */
export const threeColumns = (tiles: number): boolean => tiles === 3 || tiles > 4;

/**
 * Every microphone as a tile, side by side in the microphone panel: a press on
 * one and it sings, another press and it is off; one that sings has all its
 * settings in the tile (MicSettings.tsx). While they show, all of them are
 * listened to (micScout.ts): each has its level, and the one somebody taps or
 * talks into lights up, so it is found without knowing its name; one out of
 * reach (a webcam's) goes by its name. Phones and Safari open no second
 * microphone and a Bluetooth headset would drop to call quality: those have a
 * level only while they sing.
 */
const MicPicker = ({ tiles, singing, disabled = false, quiet = false, onPress, t }: {
  tiles: readonly MicTile[];
  /** the microphones are on, not only chosen */
  singing: boolean;
  disabled?: boolean;
  /** listens to nothing (the tour opened the panel, not the singer) */
  quiet?: boolean;
  onPress: (id: string) => void;
  t: TFunction;
}) => {
  const [levels, setLevels] = useState<Record<string, number>>({});
  const [lit, setLit] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const connected = tiles.filter(m => m.connected);
  const bluetooth = (m: MicTile) => isBluetooth(m.title ?? m.name);
  const scouting = !quiet && connected.length > 1 && canScout();
  // (a string, so that only a microphone that comes or goes starts it again)
  const heard = scouting ? connected.filter(m => !bluetooth(m)).map(m => m.id).join('\n') : '';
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
        className={`grid gap-2 grid-flow-dense ${threeColumns(tiles.length) ? 'grid-cols-2 lg:grid-cols-3' : tiles.length > 1 ? 'grid-cols-2' : ''}`}
      >
        {tiles.map(m => {
          const on = !!m.singer && singing;
          const tapped = m.id === lit;
          // (a peak: about twice the level a singing one gives)
          const level = levels[m.id] === undefined ? m.singer?.level : levels[m.id]! / 2;
          const silent = scouting && m.connected && level === undefined && bluetooth(m);
          return (
            <div
              key={m.id}
              data-mic={m.id}
              data-lit={tapped || undefined}
              data-on={on || undefined}
              // (a receiver's two stay side by side, one receiver below the other)
              className={`min-w-0 rounded-xl flex flex-col transition-[background-color,box-shadow] ${m.singstar === 'blue' ? 'col-start-1' : m.singstar === 'red' ? 'col-start-2' : ''} ${
                tapped ? 'bg-neon-cyan/25 ring-2 ring-neon-cyan'
                  : on ? 'bg-neon-green/[0.12] ring-2 ring-neon-green/80'
                    : `bg-white/[0.06] ring-1 ${m.singer ? 'ring-white/40' : 'ring-white/10'}`
              }`}
            >
              <button
                type="button"
                aria-pressed={on}
                disabled={disabled}
                title={m.title ?? m.name}
                onClick={() => onPress(m.id)}
                className={`w-full p-2.5 rounded-xl flex flex-col gap-1.5 text-start cursor-pointer disabled:cursor-default hover:bg-white/[0.07] transition-colors ${m.singer ? '' : 'flex-1'}`}
              >
                <span className="w-full flex items-start gap-1.5">
                  <MicIcon size={15} className={`shrink-0 mt-px ${m.singstar === 'blue' ? 'text-sky-400' : m.singstar === 'red' ? 'text-red-400' : tapped ? 'text-neon-cyan' : on ? 'text-neon-green' : 'text-white/50'}`} />
                  {/* (two lines' room beside others, so that what is below lines up) */}
                  <span className={`min-w-0 text-xs leading-snug text-white line-clamp-3 break-words ${tiles.length > 1 ? 'min-h-[2.75em]' : ''}`}>{m.name}</span>
                </span>
                {silent ? <span className="text-xs leading-none text-white/45">{t('mic.notHeard')}</span>
                  // (no empty bar where nothing listens: it would look like a dead microphone)
                  : (scouting || level !== undefined) && m.connected && <span className="w-full"><Meter level={level} /></span>}
              </button>
              {m.singer && <div className="px-2.5 pb-2.5 pt-0.5">{m.singer.settings}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default MicPicker;
