import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Avatar from './Avatar';
import DifficultyTag from './DifficultyTag';
import StarMeter, { paintStars } from './StarMeter';
import { DEFAULT_DIFFICULTY, type Difficulty } from '../logic/difficulty';
import { playerHue, type PlayerColors } from '../logic/playerColor';
import { rankSingers } from '../logic/scoreStrip';
import type { AvatarPaths } from '../logic/avatar';
import type { LiveStore } from '../logic/liveStore';
import { partSign, partText, type PartVoices } from '../logic/voices';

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
  /** whose voices the duet's parts are */
  voices?: PartVoices;
  max?: number;
  /** one below the other with their places, everyone's stars in sight (the second screen) */
  list?: boolean;
}

const NARROW = 'sm:group-data-[dense=2]/strip:hidden sm:group-data-[dense=3]/strip:hidden';

/**
 * The scores, always in view above the highway: everyone who sang this song,
 * best first, with their picture (logic/scoreStrip.ts decides who and in what
 * order) and their stars filling up as they hit notes (on a phone only your
 * own: there is no room for everyone's). The tags on the highway follow the
 * singing; this stays put.
 *
 * It keeps clear of the party's QR card (--qr-room, useQrRoom.ts), and with more
 * singers than fit beside it, or across a screen, the chips get narrower until
 * they do (`data-dense`, 1 to 3): first the others' stars go, then the levels,
 * then the names, which leaves the pictures and the scores.
 *
 * It renders again only when who is shown, or the order, changes. The numbers
 * move with every batch of notes, many times a second, so they are written
 * straight into their elements from the live store (liveStore.ts), the way
 * the lyrics and the countdown avoid a React render per frame on weak hosts;
 * so are the stars' fill levels (paintStars).
 */
const LiveScoreStrip = ({ store, scores, colors, avatars, me, parts, difficulties, duet, voices, max = 8, list = false }: LiveScoreStripProps) => {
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

  // How narrow the chips have to be for everyone to be in sight: tried from the widest, whenever who is shown or the room changes
  const rowRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const shown = view.rows.length > 0;
  useLayoutEffect(() => {
    const row = rowRef.current, ol = listRef.current;
    if (list || !row || !ol) return undefined;
    const fit = () => {
      for (const dense of ['0', '1', '2', '3']) {
        ol.dataset.dense = dense;
        if (ol.scrollWidth <= ol.clientWidth + 1) break;
      }
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const sizes = new ResizeObserver(fit);
    sizes.observe(row);
    return () => sizes.disconnect();
  }, [view, list, shown, duet, difficulties]);

  if (!shown) return null;
  const chip = list ? 'flex items-center gap-2 h-10 px-2 rounded-xl bg-white/[0.05] ring-1 ring-inset'
    : 'flex items-center gap-1.5 h-8 sm:h-9 ps-0.5 sm:ps-1 pe-2.5 sm:pe-3 rounded-full flex-shrink-0 bg-[rgba(10,10,26,0.75)] ring-1 ring-inset';
  return (
    <div ref={rowRef} data-qr-clear={list ? undefined : ''} className={list ? 'min-w-0' : 'relative z-10 flex justify-center pb-1.5 min-w-0 pe-(--qr-room,0px)'}>
      <ol ref={listRef} aria-label={t('party.scores')} className={list ? 'space-y-1.5' : 'group/strip flex gap-1.5 overflow-x-auto max-w-full [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'}>
        {view.rows.map(r => {
          const hue = playerHue(colors, r.username);
          const isMe = r.username === me;
          const part = parts?.[r.username] === 2 ? 2 : 1;
          return (
            <li key={r.username} className={`${chip} ${isMe ? 'ring-white/45' : 'ring-white/10'}`} style={{ color: `hsl(${hue}, 100%, 82%)` }}>
              {list && <span className="w-5 flex-shrink-0 text-center text-xs font-semibold tabular-nums text-white/50">{r.rank}</span>}
              <Avatar username={r.username} src={avatars?.[r.username] ?? null} hue={hue} size={28} className="text-[11px]" />
              <span className={`text-xs font-medium text-white/90 truncate ${list ? 'flex-1 min-w-0' : 'max-w-[7rem] sm:group-data-[dense=2]/strip:max-w-[4.5rem] sm:group-data-[dense=3]/strip:sr-only'}`}>{r.username}</span>
              {duet && <span role="img" aria-label={partText(t, part, voices)} title={partText(t, part, voices)} className="text-[13px] leading-none font-semibold text-white/85">{partSign(part, voices)}</span>}
              <span
                ref={el => { if (el) numbers.current.set(r.username, { el, score: NaN }); else numbers.current.delete(r.username); }}
                // (as wide as a score gets, so the chips stand still while the numbers grow)
                className={`text-xs font-bold tabular-nums ${list ? '' : 'min-w-[2.375rem] text-end'}`}
              >
                {r.score.toLocaleString()}
              </span>
              <DifficultyTag level={difficulties?.[r.username] ?? DEFAULT_DIFFICULTY} className={list ? '' : NARROW} />
              <StarMeter
                score={r.score}
                className={`ms-0.5 text-[15px] sm:text-[19px] ${list ? '' : isMe ? 'sm:group-data-[dense=3]/strip:hidden' : 'hidden sm:inline-flex sm:group-data-[dense=1]/strip:hidden sm:group-data-[dense=2]/strip:hidden sm:group-data-[dense=3]/strip:hidden'}`}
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
            <DifficultyTag level={difficulties?.[me] ?? DEFAULT_DIFFICULTY} className={list ? '' : NARROW} />
            <StarMeter score={view.mine.score} className={`ms-0.5 text-[15px] sm:text-[19px] ${list ? '' : 'sm:group-data-[dense=3]/strip:hidden'}`} />
          </li>
        )}
      </ol>
    </div>
  );
};

export default React.memo(LiveScoreStrip);
