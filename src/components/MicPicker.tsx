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

/**
 * Every connected microphone to pick one from, in the microphone panel. While
 * it shows, all of them are listened to (micScout.ts): each has its level, and
 * the one somebody taps or talks into lights up. It is still a press that picks
 * it, so one out of reach (a webcam's) goes by its name. No levels on phones and
 * in Safari, and none for a Bluetooth headset.
 */
const MicPicker = ({ devices, chosen, inUse, onPick, t }: {
  /** the real inputs, no aliases */
  devices: readonly MediaDeviceInfo[];
  /** the one this choice is on now */
  chosen: string | null;
  /** who else here sings into which one, by device id: shown, not to be picked */
  inUse: ReadonlyMap<string, string>;
  onPick: (deviceId: string) => void;
  t: TFunction;
}) => {
  const [levels, setLevels] = useState<Record<string, number>>({});
  const [lit, setLit] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const scouting = devices.length > 1 && canScout();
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
          listRef.current?.querySelector(`[data-mic="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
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
    <div ref={listRef} role="group" aria-label={t('mic.device')} data-mic-picker="" className="mt-2 rounded-xl bg-black/20 ring-1 ring-white/10 p-1.5 space-y-1">
      {scouting && <p className="px-2 pt-1 pb-1.5 text-xs text-white/70 leading-snug">{t('mic.pickHint')}</p>}
      {devices.map(d => {
        const who = inUse.get(d.deviceId);
        const mine = d.deviceId === chosen;
        const on = d.deviceId === lit;
        return (
          <button
            key={d.deviceId}
            type="button"
            data-mic={d.deviceId}
            data-lit={on || undefined}
            aria-pressed={mine}
            disabled={who !== undefined}
            onClick={() => onPick(d.deviceId)}
            className={`w-full rounded-lg px-2.5 py-2 text-start transition-colors ${
              on ? 'bg-neon-green/20 ring-2 ring-neon-green' : mine ? 'bg-white/[0.12]' : ''
            } ${who === undefined ? 'cursor-pointer hover:bg-white/10' : 'cursor-default opacity-60'}`}
          >
            <span className="flex items-start gap-2">
              <MicIcon size={14} className={`mt-0.5 shrink-0 ${on || mine ? 'text-neon-green' : 'text-white/50'}`} />
              <span className="flex-1 min-w-0 text-sm leading-snug break-words text-white">{micName(d.label) || t('mic.unnamedDevice')}</span>
              {(on || mine || who) && (
                <span className={`shrink-0 text-xs mt-0.5 ${on ? 'font-semibold text-neon-green' : 'text-white/55'}`}>
                  {on ? t('mic.tapped') : who ?? '✓'}
                </span>
              )}
            </span>
            {scouting && (isBluetooth(d.label)
              ? <span className="block mt-1 ps-[1.375rem] text-xs text-white/45 leading-snug">{t('mic.notHeard')}</span>
              // (a peak: about twice the level the other bars show)
              : <span className="block mt-1.5 ps-[1.375rem]"><Meter level={(levels[d.deviceId] ?? 0) / 2} /></span>)}
          </button>
        );
      })}
    </div>
  );
};

export default MicPicker;
