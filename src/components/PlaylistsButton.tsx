import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { savePendingQueue } from "../logic/partyHistory";
import { loadPartySession, clearPartySession } from "../logic/partySession";
import { apiUrl } from "../GlobalConsts";
import {
  usePlaylists, createPlaylist, renamePlaylist, setPlaylistSongs, duplicatePlaylist, deletePlaylist, restorePlaylist,
  shuffled, playlistUrl, cleanName, loadStartNoSingers, storeStartNoSingers, MAX_NAME, MAX_PLAYLIST_SONGS, type Playlist,
} from "../logic/playlists";
import { trackPick } from "../logic/track";
import { PlaylistIcon } from "./Icons";
import SongThumb from "./SongThumb";
import SongPicker from "./SongPicker";
import { useStayPut } from "../logic/useStayPut";
import { useDragReorder, DragHandle } from "./DragReorder";

/** How long a deleted list can still be put back */
const UNDO_MS = 8000;

const smallButton = "btn btn-sm h-8 px-3 text-[13px] bg-white/[0.07] text-white/85 hover:bg-white/[0.12] hover:text-white";

/** How often the dialog asks what the party it stands over has queued (guests add songs meanwhile) */
const PARTY_ASK_MS = 5000;

/** The party this tab hosts: its code, and how many songs it has queued (null: not heard yet) */
interface HostParty { partyId: string; queued: number | null }

/**
 * The party this tab still hosts while its host is at the Playlists dialog (the tab keeps its party on the
 * way to the menu, partySession.ts), by the tab's word at once and then the server's: one that is over there
 * is none (and forgotten, as on the home page), and its queue's length follows what guests add meanwhile.
 * With no answer the tab's word stands.
 */
function useHostParty(): HostParty | null {
  const [party, setParty] = useState<HostParty | null>(() => {
    const session = loadPartySession();
    return session?.isHost && session.partyId ? { partyId: session.partyId, queued: null } : null;
  });
  const partyId = party?.partyId;
  useEffect(() => {
    if (!partyId) return undefined;
    let gone = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const ask = async () => {
      try {
        const r = await fetch(`${apiUrl}/parties/${encodeURIComponent(partyId)}`);
        if (gone) return;
        if (r.status === 404) { // closed meanwhile
          if (loadPartySession()?.partyId === partyId) clearPartySession();
          clearInterval(timer);
          setParty(null);
          return;
        }
        if (!r.ok) return;
        const queue: unknown = (await r.json())?.data?.queue;
        const queued = Array.isArray(queue) ? queue.length : 0;
        if (!gone) setParty(p => (p && p.queued !== queued ? { ...p, queued } : p));
      } catch { /* no answer: as the tab has it */ }
    };
    ask();
    timer = setInterval(ask, PARTY_ASK_MS);
    return () => { gone = true; clearInterval(timer); };
  }, [partyId]);
  return party;
}

/**
 * How a list goes to a party. start: its first song opens (a new party, where the tab hosts none), the others
 * wait for the queue (as Start again does). fresh, in the party the tab hosts: the same, and they take the
 * queue's place. append, there too: the whole list joins the queue's end, and the party goes on as it is.
 */
type StartHow = 'start' | 'fresh' | 'append';

/** noSingers: the songs join the queue without a name, for the party to share out; otherwise they are the host's */
function useStart(onStarted: () => void, noSingers: boolean) {
  const navigate = useNavigate();
  return (list: Playlist, how: StartHow) => {
    const [first, ...rest] = list.songs;
    if (!first) return;
    if (how === 'append') {
      // (the page opens without a song of its own and takes up the party's: PartyPage, party:state)
      savePendingQueue(list.songs, { playlistId: list.id, noSinger: noSingers, append: true });
      onStarted();
      navigate('/sing/none');
      return;
    }
    // A joiner's tab (the dialog is in the side menu of the profile and the like): starting a list is starting
    // a party of one's own, as picking a song on the home page is. Still in the host's, the page would go back
    // there with the list left waiting
    const session = loadPartySession();
    if (session && !session.isHost) clearPartySession();
    savePendingQueue(rest, { playlistId: list.id, noSinger: noSingers, fresh: how === 'fresh' }); // (the party's "Save as playlist" offers to update this one)
    trackPick('playlist', { songId: first.songId, position: 0 });
    onStarted();
    navigate(`/sing/${first.songId}`);
  };
}

/**
 * A list's ways to a party. Start; or, while this tab hosts a party, "Start fresh" (the list in place of what
 * is queued there) and "Add to queue" (the list after it; the song that is on plays on). Both are on the row,
 * so nothing is asked afterwards (issue #10: a list of 50 started over 30 queued songs came out as 80).
 */
const StartButtons = ({ list, hosting, onStart }: { list: Playlist; hosting: boolean; onStart: (list: Playlist, how: StartHow) => void }) => {
  const { t } = useTranslation();
  const none = !list.songs.length;
  return (
    <>
      <button
        type="button"
        disabled={none}
        onClick={() => onStart(list, hosting ? 'fresh' : 'start')}
        title={t(hosting ? 'playlists.startFreshHint' : 'playlists.startHint')}
        className="btn btn-sm btn-primary h-8 px-3.5 text-[13px] disabled:opacity-40"
        data-playlist-start={hosting ? 'fresh' : 'start'}
      >
        ▶ {t(hosting ? 'playlists.startFresh' : 'playlists.start')}
      </button>
      {hosting && (
        <button type="button" disabled={none} onClick={() => onStart(list, 'append')} title={t('playlists.addToQueueHint')} className={`${smallButton} disabled:opacity-40`} data-playlist-start="append">
          {t('playlists.addToQueue')}
        </button>
      )}
    </>
  );
};

/** Over the Start buttons while this tab hosts a party: what the two of them do to its queue, and how long that is */
const HostPartyNote = ({ party }: { party: HostParty }) => {
  const { t } = useTranslation();
  return (
    <p className="rounded-xl bg-white/[0.05] px-3 py-2 text-xs text-white/60 leading-relaxed text-pretty m-0" data-host-party="">
      {t('playlists.partyOn', { code: party.partyId, fresh: t('playlists.startFresh'), add: t('playlists.addToQueue') })}
      {(party.queued ?? 0) > 0 && <> <span className="text-white/85" data-host-party-queued="">{t('playlists.partyQueued', { songs: t('again.songs', { count: party.queued ?? 0 }) })}</span></>}
    </p>
  );
};

/**
 * "Start without singers", under the Start buttons (the list of playlists, and a list's own screen): ticked, a
 * started list's songs carry nobody's name in the party's queue, and everyone picks theirs there ("I'll sing it",
 * QueuePanel). Kept for the next time.
 */
const NoSingersCheck = ({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) => {
  const { t } = useTranslation();
  return (
    <label className="flex items-start gap-2 text-xs text-white/55 cursor-pointer select-none">
      <input type="checkbox" checked={on} onChange={e => onChange(e.target.checked)} className="accent-hot mt-0.5 flex-shrink-0" />
      <span className="text-pretty">
        <span className="block text-white/85 font-medium">{t('playlists.noSingers')}</span>
        {t('playlists.noSingersHint', { take: t('queue.take') })}
      </span>
    </label>
  );
};

/**
 * One list: its name, its songs in order (dragged into place as in the queue:
 * useDragReorder), more songs (SongPicker: the songs that fit the list, newest
 * songs counting most, and the entry page's search), and what can be done
 * with it.
 */
const PlaylistEditor = ({ list, party, onBack, onStart, onDeleted, startOptions }: { list: Playlist; party: HostParty | null; onBack: () => void; onStart: (list: Playlist, how: StartHow) => void; onDeleted: (gone: { playlist: Playlist; index: number }) => void; startOptions?: ReactNode }) => {
  const { t } = useTranslation();
  const [name, setName] = useState(list.name);
  const [copied, setCopied] = useState(false);
  useEffect(() => setName(list.name), [list.name]);
  const songs = list.songs;
  const inList = useMemo(() => new Set(songs.map(s => s.songId)), [songs]);
  const newestFirst = useMemo(() => songs.map(s => s.songId).reverse(), [songs]);
  // "Add songs" does not move while someone adds (each add makes the list above it a row longer)
  const { listRef, addRef } = useStayPut<HTMLDivElement, HTMLDivElement>();
  const { dragOverClass, itemProps } = useDragReorder(songs.length, (from, to) => {
    const next = [...songs];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setPlaylistSongs(list.id, next);
  }, { handleOnly: true }); // (the list scrolls: a swipe elsewhere on a row is a scroll)
  const commitName = () => {
    const clean = cleanName(name);
    if (clean && clean !== list.name) renamePlaylist(list.id, clean);
    else setName(list.name);
  };
  const share = async () => {
    try {
      await navigator.clipboard.writeText(playlistUrl(window.location.origin, list));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* no clipboard: nothing to say */ }
  };
  const [noRoom, setNoRoom] = useState(false);
  const duplicate = () => setNoRoom(!duplicatePlaylist(list.id, t('playlists.copyName', { name: list.name })));
  const full = songs.length >= MAX_PLAYLIST_SONGS;
  return (
    <div className="flex flex-col gap-3.5 min-h-0">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onBack} className="btn btn-sm btn-ghost h-8 px-2 -ms-2 text-white/60">← {t('playlists.back')}</button>
      </div>
      <input
        value={name}
        maxLength={MAX_NAME}
        onChange={e => setName(e.target.value)}
        onBlur={commitName}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setName(list.name); e.stopPropagation(); } }}
        aria-label={t('playlists.name')}
        className="field w-full h-10 px-3 text-base font-semibold"
      />
      <div className="flex flex-wrap items-center gap-1.5">
        <StartButtons list={list} hosting={!!party} onStart={onStart} />
        <button type="button" disabled={songs.length < 2} onClick={() => setPlaylistSongs(list.id, shuffled(songs))} className={`${smallButton} disabled:opacity-40`}>{t('playlists.shuffle')}</button>
        <button type="button" disabled={!songs.length} onClick={share} className={`${smallButton} disabled:opacity-40`}>{copied ? t('playlists.linkCopied') : t('playlists.share')}</button>
        <button type="button" onClick={duplicate} className={smallButton}>{t('playlists.duplicate')}</button>
        <button
          type="button"
          onClick={() => { const gone = deletePlaylist(list.id); if (gone) onDeleted(gone); }}
          className={`${smallButton} hover:text-red-300 hover:bg-red-500/10`}
        >
          {t('playlists.delete')}
        </button>
      </div>
      {noRoom && <div role="status" className="text-white/45 text-xs">{t('playlists.tooMany')}</div>}
      {party && songs.length > 0 && <HostPartyNote party={party} />}
      {(party ? songs.length > 0 : songs.length > 1) && startOptions}

      <div className="text-white/45 text-xs">{t('again.songs', { count: songs.length })}</div>
      <div ref={listRef}>
        {songs.length === 0 ? (
          <div className="text-white/55 text-sm py-2">{t('playlists.noSongs')}</div>
        ) : (
          <ol className="max-h-[38vh] overflow-y-auto overscroll-contain -mx-1.5 px-1.5 divide-y divide-white/[0.06]" aria-label={t('playlists.title')}>
            {songs.map((s, i) => (
              <li key={s.songId} className={`flex items-center gap-2.5 px-1.5 py-1.5 transition-colors ${dragOverClass(i)}`} {...itemProps(i)}>
                <DragHandle enabled position={i + 1} />
                <SongThumb videoId={s.videoId} />
                <div className="min-w-0 flex-1 text-sm">
                  <div dir="auto" className="own-dir text-white truncate">{s.title}</div>
                  <div dir="auto" className="own-dir text-white/50 text-xs truncate">{s.artist}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setPlaylistSongs(list.id, songs.filter(x => x.songId !== s.songId))}
                  className="btn-icon w-8 h-8 -me-1 text-white/45 hover:text-red-300 text-xs"
                  aria-label={`${t('playlists.remove')}: ${s.title}`}
                  title={t('playlists.remove')}
                >
                  &#10005;
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
      <div ref={addRef} className="border-t border-white/[0.07] pt-3">
        <div className="text-white/70 text-xs font-semibold mb-1.5">{t('playlists.addSongs')}</div>
        <SongPicker
          onPick={song => setPlaylistSongs(list.id, [...songs, song])}
          picked={inList}
          full={full}
          addLabel={t('playlists.add')}
          pickedLabel={t('playlists.inList')}
          suggestFrom={newestFirst}
          suggestionsLabel={t('playlists.suggestions')}
          placeholder={t('playlists.searchPlaceholder')}
        />
        {full && <div className="text-white/45 text-xs mt-1.5">{t('playlists.full', { count: MAX_PLAYLIST_SONGS })}</div>}
      </div>
    </div>
  );
};

/** Every list: start one, open one, make one */
export const PlaylistsDialog = ({ onClose }: { onClose: () => void }) => {
  const { t } = useTranslation();
  const lists = usePlaylists();
  const [openId, setOpenId] = useState<string | null>(null);
  const [gone, setGone] = useState<{ playlist: Playlist; index: number } | null>(null);
  const [noRoom, setNoRoom] = useState(false);
  const [noSingers, setNoSingers] = useState(loadStartNoSingers);
  const start = useStart(onClose, noSingers);
  // The party this tab hosts, if any: its lists then have "Start fresh" and "Add to queue" (StartButtons)
  const party = useHostParty();
  const startOptions = <NoSingersCheck on={noSingers} onChange={on => { setNoSingers(on); storeStartNoSingers(on); }} />;
  const panelRef = useRef<HTMLDivElement>(null);
  const open = lists.find(p => p.id === openId) ?? null;

  useEffect(() => { panelRef.current?.focus(); }, []);
  useEffect(() => {
    // (Escape in a box with text in it empties the box first: SearchBar)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement && e.target.value)) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  useEffect(() => {
    if (!gone) return undefined;
    const timer = setTimeout(() => setGone(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [gone]);

  const make = () => {
    const list = createPlaylist(t('playlists.newName'), []);
    if (list) setOpenId(list.id);
    setNoRoom(!list);
  };
  const deleted = (g: { playlist: Playlist; index: number }) => { setGone(g); setOpenId(null); };

  return createPortal(
    <>
      <div className="fixed inset-0 z-[60] bg-black/50" onClick={onClose} />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="playlists-title"
        className="pop fixed z-[61] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[560px] max-w-[92vw] max-h-[86vh] overflow-y-auto overscroll-contain p-5 outline-none"
      >
        <div className="flex items-start justify-between gap-4 mb-3">
          <div>
            <h2 id="playlists-title" className="text-white font-semibold text-lg tracking-[-0.01em] m-0 flex items-center gap-2">
              <PlaylistIcon size={18} />{t('playlists.title')}
            </h2>
            {!open && <p className="text-white/55 text-xs mt-1 mb-0 text-pretty">{t('playlists.hint')}</p>}
          </div>
          <button type="button" onClick={onClose} className="btn-icon w-8 h-8 text-white/50 -me-1.5 -mt-1" aria-label={t('playlists.close')} title={t('playlists.close')}>✕</button>
        </div>

        {gone && (
          <div role="status" className="mb-3 flex items-center justify-between gap-3 rounded-xl bg-white/[0.05] ps-3 pe-1 py-1 text-sm text-white/75">
            <span className="truncate">{t('playlists.deleted', { name: gone.playlist.name })}</span>
            <button type="button" onClick={() => { restorePlaylist(gone); setGone(null); }} className="btn btn-sm btn-ghost h-8 px-3 text-white">{t('playlists.undo')}</button>
          </div>
        )}

        {open ? (
          <PlaylistEditor list={open} party={party} onBack={() => setOpenId(null)} onStart={start} onDeleted={deleted} startOptions={startOptions} />
        ) : (
          <>
            {party && lists.some(list => list.songs.length > 0) && <div className="mb-2.5"><HostPartyNote party={party} /></div>}
            {lists.length === 0 ? (
              <div className="text-white/55 text-sm py-3">{t('playlists.empty')}</div>
            ) : (
              <ul className="space-y-1 mb-3">
                {lists.map(list => (
                  // (three buttons and a long name: the buttons go under the name where the row is narrow)
                  <li key={list.id} className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1.5 rounded-xl px-2 py-1.5 hover:bg-white/[0.04]">
                    <button type="button" onClick={() => setOpenId(list.id)} className="min-w-[8rem] flex-1 text-start cursor-pointer" title={t('playlists.edit')}>
                      <div className="text-white text-sm font-semibold truncate">{list.name}</div>
                      <div className="text-white/45 text-xs">{t('again.songs', { count: list.songs.length })}</div>
                    </button>
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <button type="button" onClick={() => setOpenId(list.id)} className={smallButton}>{t('playlists.edit')}</button>
                      <StartButtons list={list} hosting={!!party} onStart={start} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {lists.some(list => (party ? list.songs.length > 0 : list.songs.length > 1)) && <div className="mb-3.5 px-2">{startOptions}</div>}
            <button type="button" onClick={make} className={smallButton}>+ {t('playlists.new')}</button>
            {noRoom && <div className="text-white/45 text-xs mt-2">{t('playlists.tooMany')}</div>}
          </>
        )}
      </div>
    </>,
    document.body,
  );
};

/**
 * "Playlists" in the home page's top bar, next to Join Party: for the power
 * users who plan their nights (logic/playlists.ts). From sm on; a phone has
 * them in its side menu (SideMenu).
 */
const PlaylistsButton = () => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn btn-sm btn-ghost hidden sm:inline-flex" aria-haspopup="dialog">
        <PlaylistIcon size={16} />
        {t('playlists.title')}
      </button>
      {open && <PlaylistsDialog onClose={() => setOpen(false)} />}
    </>
  );
};

export default PlaylistsButton;
