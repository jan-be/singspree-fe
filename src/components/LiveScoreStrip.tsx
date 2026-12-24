import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Avatar from './Avatar';
import DifficultyTag from './DifficultyTag';
import StarMeter, { paintStars } from './StarMeter';
import { DEFAULT_DIFFICULTY, type Difficulty } from '../logic/difficulty';
import { playerHue, type PlayerColors } from '../logic/playerColor';
import { rankSingers } from '../logic/scoreStrip';
import type { AvatarPaths } from '../logic/avatar';
import type { LiveStore } from '../logic/liveStore';

export interface LiveScoreStripProps {
  store: LiveStore;
  /** the JSON scoreboard (React state): username -> { score }; null before the first */
  scores: Record<string, { score: number }> | null;
  colors?: PlayerColors;
  avatars?: AvatarPaths;
  /** your name in the party */
  me: string;
  /** username -> the duet part they sing, 1 or 2 */
  parts?: Record<string, number>;
  /** username -> the level their score is at */
  difficulties?: Record<string, Difficulty>;
  duet?: boolean;
  max?: number;
  /** one below the other with their places, everyone's stars in sight (the second screen) */
  list?: boolean;
}

/**
 * The scores, always in view above the highway: everyone who sang this song,
 * best first, with their picture (logic/scoreStrip.ts decides who and in what
 * order) and their stars filling up as they hit notes (on a phone only your
 * own: there is no room for everyone's). The tags on the highway follow the
 * singing; this stays put.
 *
 * It renders again only when who is shown, or the order, changes. The numbers
 * move with every batch of notes, many times a second, so they are written
 * straight into their elements from the live store (liveStore.ts), the way
 * the lyrics and the countdown avoid a React render per frame on weak hosts;
 * so are the stars' fill levels (paintStars).
 */
const LiveScoreStrip = ({ store, scores, colors, avatars, me, parts, difficulties, duet, max = 8, list = false }: LiveScoreStripProps) => {
  const { t } = useTranslation();
  const scoresRef = useRef(scores);
  scoresRef.current = scores;
  const read = useCallback(
    () => rankSingers({ scores: scoresRef.current, live: store.scores, lanes: store.lanes, standing: store.standing, me, max }),
    [store, me, max],
  );
  const [view, setView] = useState(read);
  const keyRef = useRef(view.key);
  const numbers = useRef(new Map<string, { el: HTMLSpanElement; score: number }>()); // username -> the number's element and the score last written there (NaN after a render: React may have left an older one)
  const meters = useRef(new Map<string, HTMLSpanElement>()); // username -> their stars

  useEffect(() => {
    const update = () => {
      const next = read();
      if (next.key !== keyRef.current) {
        keyRef.current = next.key;
        setView(next);
        return;
      }
      for (const r of next.rows) {
        const n = numbers.current.get(r.username);
        if (n && n.score !== r.score) {
          n.score = r.score;
          n.el.textContent = r.score.toLocaleString();
        }
        const m = meters.current.get(r.username);
        if (m) paintStars(m, r.score);
      }
    };
    update(); // the board in React state changed, someone's level (and so their score), or a new store
    return store.subscribe(update);
  }, [store, read, scores, difficulties]);

  if (view.rows.length === 0) return null;
  const chip = list ? 'flex items-center gap-2 h-10 px-2 rounded-xl bg-white/[0.05] ring-1 ring-inset'
    : 'flex items-center gap-1.5 h-8 sm:h-9 ps-0.5 sm:ps-1 pe-2.5 sm:pe-3 rounded-full flex-shrink-0 bg-[rgba(10,10,26,0.75)] ring-1 ring-inset';
  return (
    <div className={list ? 'min-w-0' : 'relative z-10 flex justify-center pb-1.5 min-w-0'}>
      <ol aria-label={t('party.scores')} className={list ? 'space-y-1.5' : 'flex gap-1.5 overflow-x-auto max-w-full [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'}>
        {view.rows.map(r => {
          const hue = playerHue(colors, r.username);
          const isMe = r.username === me;
          return (
            <li key={r.username} className={`${chip} ${isMe ? 'ring-white/45' : 'ring-white/10'}`} style={{ color: `hsl(${hue}, 100%, 82%)` }}>
              {list && <span className="w-5 flex-shrink-0 text-center text-xs font-semibold tabular-nums text-white/50">{r.rank}</span>}
              <Avatar username={r.username} src={avatars?.[r.username] ?? null} hue={hue} size={28} className="text-[11px]" />
              <span className={`text-xs font-medium text-white/90 truncate ${list ? 'flex-1 min-w-0' : 'max-w-[7rem]'}`}>{r.username}</span>
              {duet && <span className="text-[10px] font-semibold text-white/60">P{parts?.[r.username] ?? 1}</span>}
              <span
                ref={el => { if (el) numbers.current.set(r.username, { el, score: NaN }); else numbers.current.delete(r.username); }}
                className="text-xs font-bold tabular-nums"
              >
                {r.score.toLocaleString()}
              </span>
              <DifficultyTag level={difficulties?.[r.username] ?? DEFAULT_DIFFICULTY} />
              <StarMeter
                score={r.score}
                className={`ms-0.5 text-[15px] sm:text-[19px] ${isMe || list ? '' : 'hidden sm:inline-flex'}`}
                meterRef={el => { if (el) meters.current.set(r.username, el); else meters.current.delete(r.username); }}
              />
            </li>
          );
        })}
        {view.mine && (
          // In a crowd: your own place among everyone, when the screen shows others
          <li className={`${chip} ring-white/45 text-white/85`}>
            <Avatar username={me} src={avatars?.[me] ?? null} hue={playerHue(colors, me)} size={28} className="text-[11px]" />
            <span dir="ltr" className="text-xs font-medium tabular-nums">#{view.mine.rank} / {view.mine.total}</span>
            <span className="text-xs font-bold tabular-nums">{view.mine.score.toLocaleString()}</span>
            <DifficultyTag level={difficulties?.[me] ?? DEFAULT_DIFFICULTY} />
            <StarMeter score={view.mine.score} className="ms-0.5 text-[15px] sm:text-[19px]" />
          </li>
        )}
      </ol>
    </div>
  );
};

export default React.memo(LiveScoreStrip);
