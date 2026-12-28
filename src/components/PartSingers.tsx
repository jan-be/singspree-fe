import React, { useCallback, useSyncExternalStore } from 'react';
import Avatar from './Avatar';
import css from './Lyrics.module.css';
import { partSingers } from '../logic/scoreStrip';
import { playerHue, type PlayerColors } from '../logic/playerColor';
import type { AvatarPaths } from '../logic/avatar';
import type { LiveStore } from '../logic/liveStore';
import type { DuetPart } from '../logic/voices';

/** More than this: a number */
const MAX = 5;

export interface PartSingersProps {
  store: LiveStore;
  part: DuetPart;
  /** who sings it on the recording */
  name: string | null;
  /** username -> the part they sing */
  parts: Record<string, number>;
  scores: Record<string, unknown> | null;
  colors: PlayerColors;
  avatars: AvatarPaths;
  me: string;
  /** who has a microphone on at this page */
  here: readonly string[];
}

/** In the corner of a duet part's lyrics: its singer on the recording, and under the name the pictures of who sings it here */
const PartSingers = ({ store, part, name, parts, scores, colors, avatars, me, here }: PartSingersProps) => {
  // (the store tells of every note: as one string, this renders again only when somebody comes or goes)
  const read = useCallback(
    () => partSingers({ part, parts, scores, live: store.scores, lanes: store.lanes, me, here }).join('\n'),
    [store, part, parts, scores, me, here],
  );
  const key = useSyncExternalStore(store.subscribe, read, read);
  const names = key ? key.split('\n') : [];
  const shown = names.length > MAX ? names.slice(0, MAX - 1) : names;
  return (
    <>
      {name && <div className={css.singerName}>{name}</div>}
      {names.length > 0 && (
        <div className={css.players} role="img" aria-label={names.join(', ')} data-part-singers={part}>
          {shown.map(who => <Avatar key={who} username={who} src={avatars[who] ?? null} hue={playerHue(colors, who)} size={18} />)}
          {names.length > shown.length && <span>+{names.length - shown.length}</span>}
        </div>
      )}
    </>
  );
};

export default React.memo(PartSingers);
