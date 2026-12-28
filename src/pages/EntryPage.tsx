import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useSongNames } from "../logic/useSongNames";
import JoinPartyButton from "../components/JoinPartyButton";
import SearchBar from "../components/SearchBar";
import PartyRecap from "../components/PartyRecap";
import FinalScores, { type PartyFinal } from "../components/FinalScores";
import { DuetIcon } from "../components/Icons";
import FiltersButton from "../components/FiltersButton";
import StreamShell from "../components/StreamShell";
import StreamChips from "../components/StreamChips";
import { readFilters, writeFilters, filtersToQuery, hasTagFilters, listContext, type BrowseSong, type ListContext, type SongFilters } from "../logic/songFilters";
import { useSongPages } from "../logic/useSongPages";
import { useKeptSpot } from "../logic/keptSpot";
import { apiUrl } from "../GlobalConsts";
import { loadPartySession, clearPartySession } from "../logic/partySession";
import { useAuth } from "../logic/AuthContext";
import StarRating from "../components/StarRating";
import AiBadge from "../components/AiBadge";
import { PreviewStage, useHoverPreview } from "../components/HoverPreview";
import { trackPick, currentSearch, endSearch } from "../logic/track";
import { probeYouTube, inMainlandChinaTimeZone } from "../logic/youtubeReachable";
import { useChartOffer } from "../logic/useChartOffer";
import { ChartHint } from "../components/ChartOfferCard";
import SingAgainCard from "../components/SingAgainCard";
import AfterSongsPrompt from "../components/AfterSongsPrompt";
import ForYouRow from "../components/ForYouRow";
import SeasonRow from "../components/SeasonRow";
import { useSeason } from "../seasons/seasons";
import type { SearchBarHandle } from "../components/SearchBar";
import type { PartyRecapInfo } from "../components/PartyRecap";
import type { FinalScore } from "../types/party-messages";

// ── SongCard ───────────────────────────────────────────────────────────
const SongCard = ({ song, position, context }: { song: BrowseSong; position: number; context: ListContext }) => {
  const { best } = useAuth();
  const names = useSongNames()(song);
  const mine = best[song.songId]; // the signed-in user's best score on this song
  // Its video from the chorus on, with sound, while the mouse rests on the picture or the arrows' focus on the card
  const hover = useHoverPreview(song.videoId, song.preview);
  // A pick, with how the grid was showing it (a search, or browsing with sort and tags), for the admin page
  const picked = () => {
    const search = context?.q ? currentSearch('entry') : null;
    trackPick(context?.q ? 'search' : 'browse', {
      songId: song.songId, position,
      ...(context?.q ? { q: context.q } : {}), ...(search ? { searchId: search.id } : {}),
      sort: context?.sort, ...(context?.tags?.length ? { tags: context.tags } : {}), ...(context?.language ? { language: context.language } : {}),
    });
    if (search) endSearch('entry');
  };
  return (
    <Link
      to={`/sing/${song.songId}`}
      onClick={picked}
      data-song-id={song.songId}
      className="group block rounded-2xl no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white/70"
    >
      <div {...hover} className="relative aspect-video overflow-hidden rounded-2xl bg-white/[0.04] ring-1 ring-inset ring-white/[0.1] transition-shadow duration-300 group-hover:shadow-[0_18px_40px_-16px_rgba(var(--hot-glow),0.5)] group-hover:ring-white/20 group-focus-visible:shadow-[0_18px_40px_-16px_rgba(var(--hot-glow),0.5)]">
        {song.videoId ? (
          <img
            src={`https://i.ytimg.com/vi/${song.videoId}/hqdefault.jpg`}
            alt={`${names.artist} - ${names.title}`}
            className="w-full h-full object-cover scale-[1.01] group-hover:scale-[1.05] group-focus-visible:scale-[1.05] transition-transform duration-500 ease-out"
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-white/30">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-10 h-10" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2z" /></svg>
          </div>
        )}
        {/* the thumbnail's own edge, drawn over the picture */}
        <div className="absolute inset-0 rounded-2xl ring-1 ring-inset ring-white/10 pointer-events-none" />
        {song.generated && <AiBadge look="pill" beta={song.beta} />}
        {song.isDuet && (
          <span className="absolute top-2 right-2 rtl:right-auto rtl:left-2 h-6 px-1.5 rounded-full bg-black/65 text-white flex items-center" title="Duet">
            <DuetIcon size={12} strokeWidth={2.2} />
          </span>
        )}
        {mine && (
          <div className="absolute bottom-2 left-2 rtl:left-auto rtl:right-2 h-6 px-2 rounded-full bg-black/70 flex items-center gap-1.5" title={mine.score.toLocaleString()}>
            <StarRating stars={mine.stars} size={11} />
            <span className="text-[11px] font-mono font-medium text-white/90 tabular-nums">{mine.score.toLocaleString()}</span>
          </div>
        )}
      </div>
      <div className="pt-2.5 px-0.5" lang={names.lang} title={names.roman}>
        <div dir="auto" className="own-dir text-white font-semibold text-[15px] leading-snug tracking-[-0.01em] truncate">{names.title}</div>
        <div dir="auto" className="own-dir text-white/50 text-[13px] leading-snug truncate">{names.artist}</div>
      </div>
    </Link>
  );
};

// One column on phones, two on tablets, three on desktop
// The window's whole width beside the rail: a fourth column where there is room
const GRID = 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-6 sm:gap-y-7';

const SongCardSkeleton = () => (
  <div aria-hidden="true">
    <div className="aspect-video rounded-2xl bg-white/[0.05] animate-pulse" />
    <div className="mt-3 h-3.5 w-3/4 rounded-full bg-white/[0.06] animate-pulse" />
    <div className="mt-2 h-3 w-1/2 rounded-full bg-white/[0.04] animate-pulse" />
  </div>
);

// ── InfiniteScrollGrid ─────────────────────────────────────────────────
// The songs of /songs/browse as cards, a page at a time (logic/useSongPages.ts).
// `hint`: shown above the cards when the search found nothing that answers
// it well (the first page's `match`: 'weak', or no songs at all).
const PAGE_SIZE = 30;

const InfiniteScrollGrid = ({ query, emptyMessage, hint = null }: { query: string; emptyMessage?: string; hint?: React.ReactNode }) => {
  const { songs, match, loading, loadedOnce, sentinelRef } = useSongPages(query, { pageSize: PAGE_SIZE, searchScope: 'entry', keep: 'entry' });
  const { t } = useTranslation();
  // What the grid is showing, for the pick events
  const context = useMemo(() => listContext(query), [query]);

  if (!loadedOnce) {
    // The grid's shape while the first page loads
    return (
      <div className={GRID} aria-busy="true" aria-label={t('sections.loadingSongs')}>
        {Array.from({ length: 6 }, (_, i) => <SongCardSkeleton key={i} />)}
      </div>
    );
  }

  const showHint = hint && (match === 'weak' || match === 'none');

  if (songs.length === 0 && !loading) {
    return (
      <>
        {showHint && hint}
        <div className="text-white/45 text-center py-12">{emptyMessage ?? t('sections.noSongs')}</div>
      </>
    );
  }

  return (
    <>
      {showHint && hint}
      <div className={`${GRID} transition-opacity duration-200 ${loading && songs.length > 0 ? 'opacity-60' : ''}`}>
        {songs.map((song, i) => <SongCard key={song.songId} song={song} position={i} context={context} />)}
      </div>
      {/* Sentinel for triggering next page load */}
      <div ref={sentinelRef} className="h-1" />
      {loading && (
        <div className="text-white/40 text-sm text-center py-6 animate-pulse">{t('sections.loading')}</div>
      )}
    </>
  );
};

// ── EntryPage ──────────────────────────────────────────────────────────
const EntryPage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  // A joiner who comes back to the menu has left the party: choosing a song
  // here starts their own. A host keeps the party (the joiners wait), sees it
  // here with the code and who is connected, and just picks the next song.
  const [hostParty, setHostParty] = useState<{ partyId: string; username: string; connected: number | null } | null>(() => {
    const s = loadPartySession();
    if (s && !s.isHost) { clearPartySession(); return null; }
    return s ? { partyId: s.partyId, username: s.username, connected: null } : null;
  });
  useEffect(() => {
    if (!hostParty?.partyId) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const r = await fetch(`${apiUrl}/parties/${hostParty.partyId}`);
        if (cancelled) return;
        if (r.status === 404) { clearPartySession(); setHostParty(null); return; } // closed meanwhile
        if (!r.ok) return; // (a restarting backend: keep the last count)
        const j = await r.json();
        const players = j?.data?.players ?? [];
        const connected = players.filter((p: { connected: boolean; username: string }) => p.connected && p.username !== j.data.owner).length;
        setHostParty(h => (h && h.connected !== connected ? { ...h, connected } : h));
      } catch { /* keep the last count */ }
    };
    poll();
    const id = setInterval(poll, 5000);
    return () => { cancelled = true; clearInterval(id); };
  }, [hostParty?.partyId]);
  // Who sang how much in the party that just ended, over everything here until it is closed
  const [partyFinal, setPartyFinal] = useState<PartyFinal | null>(location.state?.partyFinal ?? null);
  const closeFinal = useCallback(() => setPartyFinal(null), []);
  // (its button is on the party's line: it passes the party)
  const endHostParty = async (p: { partyId: string; username: string }) => {
    setHostParty(null);
    clearPartySession();
    try {
      const r = await fetch(`${apiUrl}/parties/${p.partyId}/close`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ owner: p.username }),
      });
      const players: FinalScore[] | undefined = (await r.json())?.data?.final; // (none from a server from before)
      if (players?.length) setPartyFinal({ players, me: p.username, host: true });
    } catch { /* the sweep closes it eventually */ }
  };
  // Why the party page sent us here (the host ended the party / stayed gone)
  const [partyNotice, setPartyNotice] = useState(location.state?.partyNotice ?? null);
  // A joiner's night there, when the party sent one home (PartyRecap): { partyId, reason }
  const [partyRecap, setPartyRecap] = useState<PartyRecapInfo | null>(location.state?.partyRecap ?? null);
  useEffect(() => {
    if (location.state?.partyNotice) navigate(location.pathname + location.search, { replace: true, state: null });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [searchParams, setSearchParams] = useSearchParams();
  // Halloween and the like (src/seasons): its decorations on the wall, its songs above the grid
  const season = useSeason();

  const filters = readFilters(searchParams);
  const query = filtersToQuery(filters);
  const hasFilters = hasTagFilters(filters);
  const updateFilters = (patch: Partial<SongFilters>) =>
    setSearchParams(writeFilters(searchParams, { ...filters, ...patch }), { replace: true });

  // Back from a song (or another page) to the same list: where it was left; else from the top (logic/keptSpot.ts)
  useKeptSpot(location.pathname + location.search, Boolean(location.state?.partyNotice || location.state?.partyRecap));
  // A new search or filter: its best songs are at the top, so the page goes there
  const shownQuery = useRef(query);
  useEffect(() => {
    if (shownQuery.current === query) return;
    shownQuery.current = query;
    window.scrollTo(0, 0);
  }, [query]);

  // Nothing found answers the search well: say that a song can be made from
  // its YouTube link, to whoever the backend's switch offers it (after a few
  // letters, and not while the box is busy with a pasted link of its own)
  const offerKind = useChartOffer();
  const [linkActive, setLinkActive] = useState(false);
  const searchBarRef = useRef<SearchBarHandle>(null);   // the hint's "make it" starts the chart in the search bar's card
  const chartHint = filters.q && filters.q.length >= 3 && !linkActive && offerKind
    ? <ChartHint query={filters.q} offerKind={offerKind} onMake={(videoId, title) => searchBarRef.current?.makeChart(videoId, title)} />
    : null;

  // Mainland China blocks YouTube, so no song would start there: visitors on
  // its clock are told before they pick one (if YouTube is out of reach)
  const [youtubeBlocked, setYoutubeBlocked] = useState(false);
  useEffect(() => {
    if (!inMainlandChinaTimeZone()) return undefined;
    let gone = false;
    probeYouTube().then(ok => { if (!gone) setYoutubeBlocked(!ok); });
    return () => { gone = true; };
  }, []);

  // What the party page sent along, and what goes on meanwhile: under the line of pills, where the songs begin
  // (each as wide as its words, at the start of the songs' column)
  const notices = (
    <>
        {/* The host's party is still on while they pick the next song — worth
            mentioning only while somebody is actually in it */}
        {hostParty && (hostParty.connected ?? 0) >= 1 && ( // (not counted yet: none)
          <div className="relative mb-4 w-fit max-w-md rounded-2xl bg-panel border border-white/10 ps-4 pe-2.5 py-3 flex items-center justify-between gap-4">
            <div className="text-start min-w-0">
              <div className="text-white text-sm font-semibold flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-neon-green flex-shrink-0" aria-hidden="true" />
                {t('party.stillOn', { code: hostParty.partyId })}
                <span className="text-white/50 font-normal">· {t('party.connectedCount', { count: hostParty.connected })}</span>
              </div>
              <div className="text-white/50 text-xs mt-0.5">{t('party.pickNextHint')}</div>
            </div>
            <button
              type="button"
              onClick={() => endHostParty(hostParty)}
              className="btn btn-sm btn-ghost hover:text-red-300 hover:bg-red-500/10 flex-shrink-0"
            >
              {t('party.endParty')}
            </button>
          </div>
        )}

        {/* Why the party page sent us here: a joiner's night there, or a line */}
        {partyRecap ? (
          <PartyRecap recap={partyRecap} onClose={() => { setPartyRecap(null); setPartyNotice(null); }} />
        ) : partyNotice && (
          <div className="relative mb-4 w-fit max-w-md rounded-2xl bg-panel border border-white/10 ps-4 pe-2 py-2.5 flex items-center justify-between gap-4 text-sm text-white/80">
            <span className="text-start">{partyNotice === 'account_deleted' ? t('profile.deletionScheduled') : partyNotice === 'ended' ? t('party.endedNotice') : partyNotice === 'removed' ? t('party.removedNotice') : t('party.hostLeftNotice')}</span>
            <button type="button" onClick={() => setPartyNotice(null)} className="btn-icon w-8 h-8 text-white/50" aria-label="close">✕</button>
          </div>
        )}

        {youtubeBlocked && (
          <div role="status" className="relative mb-4 w-fit max-w-md rounded-2xl bg-panel border border-white/10 px-4 py-3 text-sm text-white/80 text-pretty text-start">
            {t('party.youtubeBlocked')}
          </div>
        )}
    </>
  );

  // Search — drives the grid below via the q filter
  const searchBox = (
    <SearchBar ref={searchBarRef} value={filters.q ?? ''} onChange={(q) => updateFilters({ q: q || null })} onLinkActive={setLinkActive} />
  );

  // A streaming site's page (StreamShell): the search in the top bar, a rail down the left with the lists,
  // Playlists and what a footer holds, and one line of pills over a grid as wide as the window
  return (
    <>
      <StreamShell
        filters={filters}
        onChange={updateFilters}
        actions={<JoinPartyButton />}
        search={(
          <div className="flex items-start gap-2">
            <div className="flex-1 min-w-0">{searchBox}</div>
            <FiltersButton filters={filters} onChange={updateFilters} />
          </div>
        )}
      >
        {/* (pinned under the bar from sm on: a phone's bar is two lines tall, and its screen short) */}
        <div className="sm:sticky sm:top-14 z-30 -mx-4 px-4 sm:-mx-6 sm:px-6 py-3 mb-3 bg-ink/90 backdrop-blur-md">
          <StreamChips filters={filters} onChange={updateFilters} />
        </div>
        {/* Song grid — search results or the browse list, same component. The season's songs first, then what goes
            with the songs this browser or account sang, on the plain grid only */}
        <section>
          {notices}
          {/* Rarely, in the same place: a planned party's link, the last party's unsung songs, after a long one the home screen (not while it is still on) */}
          {!hostParty && <SingAgainCard justEnded={partyNotice === 'ended'} />}
          {/* (a card's video plays over its picture while the mouse, or the arrows' focus, rests on it: HoverPreview) */}
          <PreviewStage>
            {!filters.q && !hasFilters && season && <SeasonRow key={season.id} season={season} />}
            {!filters.q && !hasFilters && <ForYouRow />}
            <InfiniteScrollGrid
              query={query}
              emptyMessage={filters.q ? t('search.noResults', { query: filters.q }) : undefined}
              hint={chartHint}
            />
          </PreviewStage>
        </section>
      </StreamShell>

      {/* "How do you like SingSpree?", on Android the app's test for now, for someone who has sung a few songs (logic/songPrompt.ts) */}
      {!partyFinal && <AfterSongsPrompt where="home" />}

      {partyFinal && <FinalScores final={partyFinal} onClose={closeFinal} />}
    </>
  );
};

export default EntryPage;
