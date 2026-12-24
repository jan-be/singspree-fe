import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { currentSearch } from "../logic/track";
import { usePartyChartState, clearPartyNotice, type AddJobToParty } from "../logic/partyChartJobs";
import type { SongNamesSource } from "../logic/lyricsScripts";
import SongPicker, { type PickSource } from "./SongPicker";
import { startSongDrag } from "../logic/songDrag";

/** A song the queue adds (an API song: the catalogue's search, a pasted link's match, a suggestion) */
export interface QueueSong extends SongNamesSource {
  songId: string;
  title: string;
  artist: string;
  videoId?: string | null;
  generated?: boolean;
  beta?: boolean;
}

/** Queue a song: from where (the analytics' source), the search session that led to it, and (the host and
 *  co-hosts) its place in the queue, where it is not the end */
export type AddToQueue = (song: QueueSong, source: string, searchId?: string | null, at?: number) => void;

export interface QueueAddSongProps {
  onAdd?: AddToQueue;
  onAddJob?: AddJobToParty;
  pendingCount?: number;
  /** the songs in the queue now: ticked, and not added again from here */
  queuedIds?: string[];
  /** the party so far, most telling first (the queue newest first, the song on, what was sung): what the suggestions fit */
  suggestFrom?: string[];
  /** false: no songs listed until something is typed (SongPicker) */
  suggestions?: boolean;
  /** the songs found hang under the box (the party page's top bar: SongPicker) */
  dropdown?: boolean;
  /** an artist's songs, asked for by the song page (SongPicker) */
  asked?: { artist: string; n: number } | null;
  /** the host and co-hosts, who order the queue: a song can be dragged to its place */
  canPlace?: boolean;
}

/** Why the queue did not take a song (party:queue_refused), for a few seconds */
export const QueueRefused = ({ className = '' }: { className?: string }) => {
  const { t } = useTranslation();
  const maxPending = usePartyChartState(s => s.maxPending);
  const refused = usePartyChartState(s => s.notice);
  useEffect(() => {
    if (!refused) return undefined;
    const id = setTimeout(clearPartyNotice, 6000);
    return () => clearTimeout(id);
  }, [refused]);
  return refused && <p role="status" className={`px-1 text-xs text-[#ff8a97] ${className}`}>{t(`queue.refused.${refused.reason}`, { count: maxPending, defaultValue: t('queue.refused.unknown') })}</p>;
};

/**
 * The queue's "add a song" (SongPicker): with nothing typed, songs that fit
 * the party, new ones after each add; typed, the entry page's search. The
 * songs in the queue are ticked. A pasted YouTube link that no song is gets
 * a karaoke chart made, which joins the queue right away and plays once it
 * is ready (who may: the backend's switch, useChartOffer; the party's limit
 * on songs being charted: maxPending, pendingCount of them now).
 */
const QueueAddSong = ({ onAdd, onAddJob, pendingCount = 0, queuedIds, suggestFrom, suggestions = true, dropdown = false, asked = null, canPlace = false }: QueueAddSongProps) => {
  const { t } = useTranslation();
  const maxPending = usePartyChartState(s => s.maxPending);
  const refused = usePartyChartState(s => s.notice);
  const atLimit = maxPending > 0 && pendingCount >= maxPending;
  const queued = useMemo(() => new Set(queuedIds), [queuedIds]);
  const notice = refused && <QueueRefused />;

  const found = (source: PickSource) => (source === 'suggestion'
    ? { source: 'queue-similar', searchId: undefined }
    : { source: 'queue-search', searchId: currentSearch('queue')?.id });

  return (
    <SongPicker
      onPick={(song, source) => onAdd?.(song, found(source).source, found(source).searchId)}
      onDragSong={canPlace ? (song, source) => startSongDrag({ song, ...found(source) }) : undefined}
      picked={queued}
      pickedLabel={t('queue.inQueue')}
      addLabel={t('queue.addSong')}
      suggestFrom={suggestFrom}
      suggestions={suggestions}
      suggestionsLabel={t('queue.suggestions')}
      searchScope="queue"
      placeholder={t('queue.searchOrPaste')}
      signInNewTab
      chart={{
        onJob: onAddJob,
        handedText: t('queue.chartAdded'),
        blocked: atLimit ? t('queue.pendingLimit', { count: maxPending }) : null,
        allowed: Boolean(onAddJob) && maxPending > 0,
      }}
      notice={notice}
      dropdown={dropdown}
      asked={asked}
    />
  );
};

export default QueueAddSong;
