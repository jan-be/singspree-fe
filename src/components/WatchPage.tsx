import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { useAuth } from "../logic/AuthContext";
import { useSongNames } from "../logic/useSongNames";
import { useSuggestions } from "../logic/useSuggestions";
import { commentIdOf, compactNumber, fetchPlays, fetchSocial, likesAfter, nextVote, setVote, type SongSocial } from "../logic/songSocial";
import type { SongNamesSource } from "../logic/lyricsScripts";
import type { WatchLayout } from "../logic/watchLayout";
import type { AddJobToParty } from "../logic/partyChartJobs";
import QueueAddSong, { type AddToQueue } from "./QueueAddSong";
import { StreamBar } from "./StreamShell";
import SongComments from "./SongComments";
import StarRating from "./StarRating";
import AiBadge from "./AiBadge";
import { InListMark } from "./SongPicker";
import { startSongDrag, endSongDrag } from "../logic/songDrag";
import { SparklesIcon, ThumbIcon } from "./Icons";

const NO_LIMITS = { chars: 500, voiceSeconds: 30 };

/**
 * "1.2K plays". From a thousand on the number is shown shortened, and the
 * word after it takes the form that goes with a round thousand ("1,2 тыс.
 * воспроизведений"), not the one the exact count would pick (1,201 → "…ие").
 */
const playsText = (t: TFunction, plays: number, lang: string) => t('watch.plays', { count: Math.min(plays, 1000), n: compactNumber(plays, lang) });

/** A song's numbers (plays, likes, comments) for whoever looks, read again when the song or the account changes, and when asked (`reload`) */
function useSongSocial(songId: string | null) {
  const { user } = useAuth();
  const viewer = user?.id ?? null;
  const [social, setSocial] = useState<SongSocial | null>(null);
  useEffect(() => {
    if (!songId) return undefined;
    let gone = false;
    setSocial(null);
    fetchSocial(songId).then(s => { if (!gone) setSocial(s); }).catch(() => {});
    return () => { gone = true; };
  }, [songId, viewer]);
  const reload = useCallback(() => {
    if (songId) fetchSocial(songId).then(setSocial).catch(() => {});
  }, [songId]);
  return [social, setSocial, reload] as const;
}

/**
 * Under the player: the song's names, its plays, your best on it, the two
 * thumbs (how many are up is shown; how many are down nobody is told) and the
 * share button. The artist's name lists their songs (onArtist: the page's search)
 */
const SongInfo = ({ songId, song, social, onSocial, onArtist }: {
  songId: string; song: (SongNamesSource & { generated?: boolean; beta?: boolean }) | null; social: SongSocial | null;
  onSocial: (update: (s: SongSocial | null) => SongSocial | null) => void;
  onArtist?: (artist: string) => void;
}) => {
  const { t, i18n } = useTranslation();
  const { user, best } = useAuth();
  const location = useLocation();
  const names = useSongNames()(song ?? {});
  const mine = best[songId];
  const [askSignIn, setAskSignIn] = useState(false);
  const [copied, setCopied] = useState(false);
  const busy = useRef(false);

  useEffect(() => {
    if (!copied) return undefined;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);
  useEffect(() => { if (user) setAskSignIn(false); }, [user]);

  const cast = async (pressed: 'up' | 'down') => {
    if (!user) { setAskSignIn(a => !a); return; }
    if (!social || busy.current) return;
    busy.current = true;
    const before = social.vote;
    const after = nextVote(before, pressed);
    // At once on the page; the server's count follows (or the click is undone)
    onSocial(s => (s ? { ...s, vote: after, likes: likesAfter(s.likes, before, after) } : s));
    try {
      const now = await setVote(songId, after);
      onSocial(s => (s ? { ...s, ...now } : s));
    } catch {
      onSocial(s => (s ? { ...s, vote: before, likes: likesAfter(s.likes, after, before) } : s));
    } finally {
      busy.current = false;
    }
  };

  const share = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/sing/${songId}`);
      setCopied(true);
    } catch { /* no clipboard here */ }
  };

  return (
    <div className="mt-4 flex flex-wrap items-start justify-between gap-x-6 gap-y-3" data-song-info="">
      <div className="min-w-0" lang={names.lang} title={names.roman}>
        <h1 className="m-0 text-xl sm:text-[1.4rem] font-semibold tracking-[-0.015em] leading-tight text-white text-balance">
          {names.title}
        </h1>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-white/60">
          {onArtist && song?.artist ? (
            <button
              type="button"
              onClick={() => onArtist(song.artist!)}
              data-song-artist=""
              className="p-0 bg-transparent border-0 text-white/85 font-medium cursor-pointer hover:text-white hover:underline underline-offset-2 text-left"
            >
              {names.artist}
            </button>
          ) : (
            <span className="text-white/85 font-medium">{names.artist}</span>
          )}
          {social && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums" title={social.plays.toLocaleString()}>{playsText(t, social.plays, i18n.language)}</span>
            </>
          )}
          {song?.generated && (
            <span title={t(song.beta ? 'chartJob.betaTitle' : 'chartJob.aiTitle')} className="inline-flex items-center gap-1 h-5 px-1.5 rounded-full bg-neon-purple text-white text-[11px] font-bold">
              <SparklesIcon size={12} />
              {song.beta && t('chartJob.beta')}
            </span>
          )}
          {mine && (
            <span className="inline-flex items-center gap-1.5 h-6 px-2 rounded-full bg-white/[0.08] text-white/85" title={t('scores.yourBest', { score: mine.score.toLocaleString() })}>
              <StarRating stars={mine.stars} size={11} />
              <span className="text-[11px] font-mono font-medium tabular-nums">{mine.score.toLocaleString()}</span>
            </span>
          )}
        </div>
      </div>

      <div className="relative flex items-center gap-2 flex-shrink-0">
        {/* One pill, two thumbs: up with its count, down without one */}
        <div className="btn btn-ghost h-10 p-0 gap-0 overflow-hidden cursor-default" role="group" data-song-votes="">
          <button
            type="button"
            onClick={() => cast('up')}
            aria-pressed={social?.vote === 'up'}
            aria-label={t('watch.like')}
            title={t('watch.like')}
            data-like=""
            className="h-full pl-4 pr-3 inline-flex items-center gap-2 cursor-pointer text-white/85 hover:text-white hover:bg-white/[0.09] aria-pressed:text-white transition-colors"
          >
            <ThumbIcon size={18} filled={social?.vote === 'up'} />
            <span className="tabular-nums">{social ? compactNumber(social.likes, i18n.language) : '–'}</span>
          </button>
          <span aria-hidden="true" className="w-px h-5 bg-white/[0.16]" />
          <button
            type="button"
            onClick={() => cast('down')}
            aria-pressed={social?.vote === 'down'}
            aria-label={t('watch.dislike')}
            title={t('watch.dislike')}
            data-dislike=""
            className="h-full pl-3 pr-4 inline-flex items-center cursor-pointer text-white/85 hover:text-white hover:bg-white/[0.09] aria-pressed:text-white transition-colors"
          >
            <ThumbIcon size={18} down filled={social?.vote === 'down'} />
          </button>
        </div>
        <button type="button" onClick={share} className="btn btn-ghost h-10 gap-2 px-4">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M12 15V3M7.500 7.500 12 3l4.500 4.500" />
          </svg>
          {copied ? t('playlists.linkCopied') : t('watch.share')}
        </button>
        {askSignIn && (
          // (under the buttons, towards the side they have room on: a phone has them at the page's left)
          <div className="pop absolute left-0 lg:left-auto lg:right-0 top-full mt-2 z-30 w-60 p-3 text-sm text-white/85">
            <p className="m-0">{t('watch.signInToLike')}</p>
            <a href={`/login?next=${encodeURIComponent(location.pathname)}`} target="_blank" rel="noopener" className="btn btn-sm btn-primary no-underline mt-2">
              {t('auth.signIn')}
            </a>
          </div>
        )}
      </div>
    </div>
  );
};

/** What the suggestion rows need of a song */
interface Suggested extends SongNamesSource {
  songId: string;
  title: string;
  artist: string;
  videoId?: string | null;
  generated?: boolean;
  beta?: boolean;
}

/**
 * Songs that fit the party, as a streaming site lists what to watch next: a
 * click puts one in the queue (the party's way of "next"). Down the side
 * beside the player, or (`row`) as one line of cards to swipe through under a
 * phone's.
 */
const Recommendations = ({ suggestFrom, queuedIds, onAdd, row = false, canPlace = false }: { suggestFrom: string[]; queuedIds: ReadonlySet<string>; onAdd?: AddToQueue; row?: boolean; canPlace?: boolean }) => {
  const { t, i18n } = useTranslation();
  const namesOf = useSongNames();
  const { songs } = useSuggestions(suggestFrom);
  const shown: Suggested[] = useMemo(() => (songs ?? []).filter(s => s.videoId).slice(0, 14), [songs]);
  const ids = shown.map(s => s.songId).join(',');
  const [plays, setPlays] = useState<Record<string, number>>({});
  const [sent, setSent] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    if (!ids) return undefined;
    let gone = false;
    fetchPlays(ids.split(',')).then(p => { if (!gone) setPlays(p); }).catch(() => {});
    return () => { gone = true; };
  }, [ids]);
  useEffect(() => setSent(new Set()), [queuedIds]);

  if (songs && shown.length === 0) return null;

  const add = (song: Suggested) => { onAdd?.(song, 'queue-similar'); setSent(prev => new Set(prev).add(song.songId)); };
  const plus = (
    <span aria-hidden="true" className="w-7 h-7 rounded-full bg-white/[0.08] text-white grid place-items-center text-base leading-none group-hover:bg-[#ff5cd6] transition-colors">+</span>
  );

  if (row) {
    return (
      <section aria-label={t('watch.more')} data-watch-more="" className="mt-6">
        <h2 className="text-base font-semibold tracking-[-0.01em] text-white mb-3">{t('watch.more')}</h2>
        {/* (to the screen's edges: the cards scroll in from under them) */}
        <ul className="-mx-4 px-4 flex gap-3 overflow-x-auto overscroll-x-contain snap-x scroll-px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {!songs ? [0, 1, 2].map(i => (
            <li key={i} className="w-40 flex-shrink-0" aria-hidden="true">
              <div className="aspect-video rounded-xl bg-white/[0.05] animate-pulse" />
              <div className="mt-2 h-3 w-4/5 rounded-full bg-white/[0.06] animate-pulse" />
            </li>
          )) : shown.map(song => {
            const names = namesOf(song);
            const queued = queuedIds.has(song.songId) || sent.has(song.songId);
            return (
              <li key={song.songId} className="w-40 flex-shrink-0 snap-start">
                <button
                  type="button"
                  disabled={!onAdd || queued}
                  onClick={() => add(song)}
                  title={queued ? t('queue.inQueue') : t('watch.addToQueue')}
                  className="group block w-full text-left enabled:cursor-pointer"
                >
                  <span className="relative block overflow-hidden rounded-xl bg-white/[0.05]">
                    <img src={`https://i.ytimg.com/vi/${song.videoId}/mqdefault.jpg`} alt="" loading="lazy" className="block w-full aspect-video object-cover" />
                    {song.generated && <AiBadge look="pill" beta={song.beta} />}
                    <span className="absolute right-1.5 bottom-1.5">
                      {queued ? <span className="w-7 h-7 rounded-full bg-black/60 grid place-items-center"><InListMark label={t('queue.inQueue')} /></span>
                        : onAdd && <span aria-hidden="true" className="w-7 h-7 rounded-full bg-black/60 text-white grid place-items-center text-base leading-none">+</span>}
                    </span>
                  </span>
                  <span className="block mt-1.5" lang={names.lang}>
                    <span className="block text-[13px] font-semibold leading-snug text-white line-clamp-2">{names.title}</span>
                    <span className="block mt-0.5 text-xs text-white/55 truncate">{names.artist}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    );
  }

  return (
    <section aria-label={t('watch.more')} data-watch-more="">
      <h2 className="text-base font-semibold tracking-[-0.01em] text-white mb-3">{t('watch.more')}</h2>
      {!songs ? (
        <div className="space-y-3" aria-hidden="true">
          {[0, 1, 2, 3].map(i => (
            <div key={i} className="flex gap-3">
              <div className="w-40 aspect-video rounded-xl bg-white/[0.05] animate-pulse" />
              <div className="flex-1 space-y-2 pt-1">
                <div className="h-3 w-4/5 rounded-full bg-white/[0.06] animate-pulse" />
                <div className="h-3 w-1/2 rounded-full bg-white/[0.04] animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <ul className="space-y-2">
          {shown.map(song => {
            const names = namesOf(song);
            const queued = queuedIds.has(song.songId) || sent.has(song.songId);
            const n = plays[song.songId];
            const drags = canPlace && !!onAdd && !queued;
            return (
              <li
                key={song.songId}
                draggable={drags}
                onDragStart={drags ? e => {
                  e.dataTransfer.effectAllowed = 'copy';
                  e.dataTransfer.setData('text/plain', `${names.artist} - ${names.title}`);
                  startSongDrag({ song, source: 'queue-similar' });
                } : undefined}
                onDragEnd={drags ? endSongDrag : undefined}
              >
                <button
                  type="button"
                  disabled={!onAdd || queued}
                  onClick={() => add(song)}
                  title={queued ? t('queue.inQueue') : t('watch.addToQueue')}
                  className="group w-full flex items-start gap-3 rounded-xl p-1.5 -mx-1.5 text-left transition-colors enabled:cursor-pointer enabled:hover:bg-white/[0.07]"
                >
                  <span className="relative block w-40 flex-shrink-0 overflow-hidden rounded-xl bg-white/[0.05]">
                    <img src={`https://i.ytimg.com/vi/${song.videoId}/mqdefault.jpg`} alt="" loading="lazy" className="block w-full aspect-video object-cover" />
                    {song.generated && <AiBadge look="pill" beta={song.beta} />}
                  </span>
                  <span className="flex-1 min-w-0 pt-0.5" lang={names.lang}>
                    <span className="block text-sm font-semibold leading-snug text-white line-clamp-2">{names.title}</span>
                    <span className="block mt-0.5 text-[13px] text-white/55 truncate">{names.artist}</span>
                    {n ? <span className="block text-xs text-white/40 tabular-nums">{playsText(t, n, i18n.language)}</span> : null}
                  </span>
                  <span className="self-center flex-shrink-0">
                    {queued ? <InListMark label={t('queue.inQueue')} /> : onAdd && plus}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

export interface WatchPageProps {
  /** how the page is laid out on this screen (logic/watchLayout.ts); null: only the stage is here, as it always was */
  layout: WatchLayout | null;
  /** the stage is a player on the page right now (not fullscreen, not filling the window) */
  boxed: boolean;
  /** the stage: the video, the highway, the lyrics and their controls (PartyPage) */
  stage: React.ReactNode;
  songId: string;
  song: (SongNamesSource & { generated?: boolean; beta?: boolean }) | null;
  /** the party's queue, docked at the top of the side column ('wide'; in a column it stays the stage's drawer) */
  queue: React.ReactNode;
  /** the party so far, most telling first: what the songs to sing next fit */
  suggestFrom: string[];
  queuedIds: string[];
  onAdd?: AddToQueue;
  /** a song whose chart is being made joins the queue (the search's pasted link), and how many are now */
  onAddJob?: AddJobToParty;
  pendingCount?: number;
  /** the host and co-hosts, who order the queue: a song found can be dragged to its place in the queue */
  canPlace?: boolean;
  /** the wordmark's click: the party page's goodbye before it goes home */
  onHome: () => void;
}

const WIDE_PAGE = 'mx-auto max-w-[110rem] px-4 lg:px-6 pt-4 pb-24 grid grid-cols-[minmax(0,1fr)_23rem] xl:grid-cols-[minmax(0,1fr)_25.5rem] gap-6';
// z-10: the player's menus hang out over what is under it
const WIDE_BOX = 'watch-box watch-box-wide relative z-10 w-full aspect-video max-h-[calc(100vh-6.5rem)] rounded-2xl bg-black ring-1 ring-white/[0.12] shadow-[0_24px_60px_-24px_rgba(0,0,0,0.9)]';
// Stays at the top while the page scrolls under it, as a phone's video player does (z-40: over the page's own
// pop-ups). Not while a comment is being typed: a phone's keyboard leaves less room than the player takes, so the
// player goes with the page then and the comment box has what is left
const COLUMN_BOX = 'watch-box watch-box-column sticky top-0 z-40 w-full bg-black';
const COLUMN_BOX_TYPING = 'watch-box watch-box-column relative z-40 w-full bg-black';

const isTextField = (target: EventTarget) => target instanceof HTMLElement && target.matches('textarea, input');

/**
 * A song's page as a streaming site lays it out. 'wide': a top bar, the stage
 * as a player on the left with the song's names, plays, likes and comments
 * under it (SongComments: words or voice recordings), and down the right the
 * party's queue and songs that fit it. 'column' (a phone held upright): the
 * player across the top, where it stays (except while a comment is typed),
 * and under it the names, the songs to sing next as a line to swipe through,
 * and the comments; the queue stays the drawer under the stage's own pill.
 *
 * The stage is the same element in every mode, at the same place in the
 * tree, so nothing remounts (the video would start over) when the page goes
 * fullscreen, fills the window or the window changes shape: without a layout
 * the frames around it are `display: contents` and the rest is not rendered;
 * fullscreen or filling the window, the rest is only hidden (a comment being
 * written stays).
 *
 * The player's box tells the stage its height (--stage-h): what the stage
 * sizes by the screen's height (the highway) goes by the box's there.
 *
 * The song search is the front page's, adding to the queue (QueueAddSong): in
 * the top bar with the songs in a panel under it ('wide'), or under a phone's
 * player with the songs under it in the page. The artist's name under the
 * player looks for their songs there.
 */
const WatchPage = ({ layout, boxed, stage, songId, song, queue, suggestFrom, queuedIds, onAdd, onAddJob, pendingCount = 0, canPlace = false, onHome }: WatchPageProps) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const on = layout != null;
  const wide = layout === 'wide';
  const [social, setSocial, reloadSocial] = useSongSocial(on ? songId : null);
  const queued = useMemo(() => new Set(queuedIds), [queuedIds]);
  const [typing, setTyping] = useState(false);
  // A link to one comment (`?c=`, a notification's): that comment stands first. It belongs to the song the link
  // opened; the songs the party plays after it have their own comments
  const { search } = useLocation();
  const asked = commentIdOf(new URLSearchParams(search).get('c'));
  const askedFor = useRef<{ id: string; songId: string } | null>(null);
  if (asked && askedFor.current?.id !== asked) askedFor.current = { id: asked, songId };
  const focus = asked && askedFor.current?.songId === songId ? asked : null;
  // An artist's songs, asked for by their name under the player
  const [artistAsked, setArtistAsked] = useState<{ artist: string; n: number } | null>(null);
  const askArtist = useCallback((artist: string) => setArtistAsked(a => ({ artist, n: (a?.n ?? 0) + 1 })), []);
  const searchBox = on && (
    <QueueAddSong
      dropdown={wide}
      suggestions={false}
      onAdd={onAdd}
      onAddJob={onAddJob}
      pendingCount={pendingCount}
      queuedIds={queuedIds}
      suggestFrom={suggestFrom}
      asked={artistAsked}
      canPlace={canPlace}
    />
  );

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box || !boxed || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => box.style.setProperty('--stage-h', `${box.clientHeight}px`);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    return () => { ro.disconnect(); box.style.removeProperty('--stage-h'); };
  }, [boxed, layout]);

  return (
    <div className={boxed ? 'min-h-screen' : 'contents'} data-watch={on ? (boxed ? layout : 'stage') : undefined}>
      {/* (contents: the bar sticks to the top of the page, not of a box of its own) */}
      {wide && <div className={boxed ? 'contents' : 'hidden'}><StreamBar onHome={onHome} solid>{searchBox}</StreamBar></div>}
      <div className={!boxed ? 'contents' : wide ? WIDE_PAGE : 'pb-24'}>
        <div className={boxed && wide ? 'min-w-0' : 'contents'}>
          <div ref={boxRef} className={!boxed ? 'contents' : wide ? WIDE_BOX : typing ? COLUMN_BOX_TYPING : COLUMN_BOX}>
            {stage}
          </div>
          {on && (
            <div
              className={!boxed ? 'hidden' : wide ? '' : 'px-4'}
              onFocus={e => { if (isTextField(e.target)) setTyping(true); }}
              onBlur={e => { if (isTextField(e.target)) setTyping(false); }}
            >
              {!wide && <div className="mt-3" data-watch-search="">{searchBox}</div>}
              <SongInfo songId={songId} song={song} social={social} onSocial={setSocial} onArtist={askArtist} />
              {!wide && <Recommendations row suggestFrom={suggestFrom} queuedIds={queued} onAdd={onAdd} />}
              <div className="mt-6 pt-6 border-t border-white/[0.08]">
                <SongComments
                  songId={songId}
                  total={social?.comments ?? 0}
                  onTotalChange={(d) => setSocial(s => (s ? { ...s, comments: Math.max(0, s.comments + d) } : s))}
                  limits={social?.limits ?? NO_LIMITS}
                  onBlocksChange={reloadSocial}
                  focus={focus}
                />
              </div>
            </div>
          )}
        </div>
        {wide && (
          <aside className={boxed ? 'min-w-0 space-y-6' : 'hidden'} data-watch-rail="">
            {queue}
            <Recommendations suggestFrom={suggestFrom} queuedIds={queued} onAdd={onAdd} canPlace={canPlace} />
          </aside>
        )}
      </div>
    </div>
  );
};

export default WatchPage;
