import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SOUND_EFFECTS, type SoundEffect } from '../logic/soundEffects';

const FACES: Record<SoundEffect, string> = { applause: '👏', drumRoll: '🥁', fanfare: '🎺', rimshot: '🃏', airHorn: '📢', trombone: '😢' };

export interface SoundBoardProps {
  /** plays it on the party's speakers; returns for how long, s (0: it could not) */
  onPlay: (name: SoundEffect) => number;
  /** the page's volume is at 0: nothing would be heard */
  silent: boolean;
}

/** The host's sound effects on the second screen (logic/soundEffects.ts): a button each, lit while it sounds */
const SoundBoard = ({ onPlay, silent }: SoundBoardProps) => {
  const { t } = useTranslation();
  const [until, setUntil] = useState<Partial<Record<SoundEffect, number>>>({}); // (Date.now() when it has sounded)
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => { const all = timers.current; return () => { for (const id of all) clearTimeout(id); }; }, []);
  const play = (name: SoundEffect) => {
    const ms = onPlay(name) * 1000;
    if (!ms) return;
    const end = Date.now() + ms;
    setUntil(u => ({ ...u, [name]: end }));
    const id = setTimeout(() => {
      timers.current.delete(id);
      setUntil(u => (u[name] === end ? { ...u, [name]: undefined } : u)); // (played again meanwhile: that one's timer)
    }, ms);
    timers.current.add(id);
  };
  return (
    <section className="pop p-3.5" aria-label={t('desk.sounds')} data-sound-board="">
      <h2 className="pop-label mb-2.5">{t('desk.sounds')}</h2>
      <div className="grid grid-cols-2 min-[400px]:grid-cols-3 gap-1.5">
        {SOUND_EFFECTS.map(name => (
          <button
            key={name}
            type="button"
            data-sound={name}
            data-playing={until[name] ? '' : undefined}
            disabled={silent}
            onClick={() => play(name)}
            className="flex items-center gap-2 h-10 px-3 rounded-xl text-start text-xs font-medium text-white/85 bg-white/[0.07] ring-1 ring-inset ring-white/[0.1] hover:bg-white/[0.14] hover:text-white active:scale-[0.97] transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed data-playing:bg-[#ff5cd6]/25 data-playing:ring-[#ff5cd6]/60"
          >
            <span aria-hidden="true" className="text-base leading-none">{FACES[name]}</span>
            <span className="truncate">{t(`desk.sound.${name}`)}</span>
          </button>
        ))}
      </div>
    </section>
  );
};

export default SoundBoard;
