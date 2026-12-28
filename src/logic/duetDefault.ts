/**
 * Whether a song with a duet version is on stage as the duet. By itself it is,
 * unless exactly one microphone is on in the whole party (every page tells the
 * server how many it has on, the server the host's page: party:mics): somebody
 * singing alone gets the whole song. It follows the microphones until the
 * first line somebody sings, and stays from there: nobody loses half their
 * lines in the middle of a song. The checkbox beside the fullscreen buttons
 * has the last word for the song.
 */
import type { StartPointChart } from './startAt';

/** By how many microphones are on in the party */
export const duetByMics = (mics: number) => mics !== 1;

/** When the first line begins, in seconds of the video */
export const firstLineAt = (chart: StartPointChart | null | undefined): number => {
  const starts = (chart?.lyricLines ?? []).flatMap(line => line.find(n => !n.isBreak)?.start ?? []);
  return chart && chart.bpm > 0 && starts.length ? (chart.gap || 0) / 1000 + (Math.min(...starts) * 60) / chart.bpm : Infinity;
};

/** What the stage should be when the count of microphones went from `before` to `mics`: null, as it is */
export const duetAfter = ({ before, mics, duet, begun }: { before: number; mics: number; duet: boolean; begun: boolean }): boolean | null => {
  const wanted = duetByMics(mics);
  return wanted === duet || (before > 0 && begun) ? null : wanted;
};

/** The song on the host's stage and how it is on, kept by the tab, so a reload in the middle of it changes nothing */
interface KeptDuet {
  songId: string;
  on: boolean;
  /** switched by somebody: the microphones have no say any more */
  hand: boolean;
}
const KEY = 'singspree_duet';
type Kept = KeptDuet & { page: number };
/** One number per load of the page, and whether that was a reload (or the tab brought back), not a link followed */
const thisPage = () => performance.timeOrigin;
const wasReloaded = () => (performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]).some(n => n.type === 'reload' || n.type === 'back_forward');

export const keepDuet = (kept: KeptDuet, storage: Pick<Storage, 'setItem'> | undefined = globalThis.sessionStorage, page = thisPage()) => {
  try { storage?.setItem(KEY, JSON.stringify({ ...kept, page } satisfies Kept)); } catch { /* storage off: a reload decides anew */ }
};
/** What was kept of this song before the page was reloaded (the same song picked again, or opened by a link, is a new one) */
export const keptDuet = (songId: string, storage: Pick<Storage, 'getItem'> | undefined = globalThis.sessionStorage, page = thisPage(), reloaded = wasReloaded()): KeptDuet | null => {
  if (!reloaded) return null;
  try {
    const kept = JSON.parse(storage?.getItem(KEY) ?? 'null') as Partial<Kept> | null;
    return kept?.songId === songId && kept.page !== page ? { songId, on: !!kept.on, hand: !!kept.hand } : null;
  } catch { return null; }
};
