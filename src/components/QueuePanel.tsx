import React, { useState, useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useSongNames } from "../logic/useSongNames";
import { useStayPut } from "../logic/useStayPut";
import { playerHue, type PlayerColors } from "../logic/playerColor";
import { isPendingEntry, usePartyJob, type AddJobToParty, type ChartQueueEntry, type PendingEntry } from "../logic/partyChartJobs";
import type { SongNamesSource } from "../logic/lyricsScripts";
import type { AvatarPaths } from "../logic/avatar";
import type { HistorySong } from "../logic/partyHistory";
import QueueAddSong, { QueueRefused, type AddToQueue } from "./QueueAddSong";
import ChartJobProgress from "./ChartJobProgress";
import { InListMark } from "./SongPicker";
import SongThumb from "./SongThumb";
import { useDragReorder, DragHandle } from "./DragReorder";
import { draggedSong, useSongDragging } from "../logic/songDrag";
import { DropdownChevron } from "./Dropdown";
import { ToTopIcon, ToBottomIcon, MicIcon, GiveBackIcon } from "./Icons";
import Avatar from "./Avatar";
import PartyPeople from "./PartyPeople";
import { useSecondClick } from "./ProfileParts";

/** An entry of the party's queue (party:state, party:queue_updated): a song, or one still being charted */
export type QueueEntry = ChartQueueEntry & SongNamesSource & { beta?: boolean };

export interface QueuePanelProps {
  queue?: QueueEntry[];
  canManage: boolean;
  currentUserName: string;
  playerColors?: PlayerColors;
  playerAvatars?: AvatarPaths;
  members?: string[];
  partyId?: string;
  onRemove?: (index: number, entry: QueueEntry) => void;
  /** entry: the one moved, as it was when the drag began (the queue may have moved on since) */
  onReorder?: (fromIndex: number, toIndex: number, entry: QueueEntry) => void;
  /** an entry becomes `username`'s song (their name goes on it), or with '' nobody's: the name comes off */
  onAssign?: (index: number, entry: QueueEntry, username: string) => void;
  /** the host and the co-hosts: anyone may take a song one of them added */
  hosts?: readonly string[];
  onAdd?: AddToQueue;
  onAddJob?: AddJobToParty;
  onSkip?: () => void;
  /** the song that is on: a skip asked for one song is not confirmed on the next */
  currentSongId?: string;
  headerAction?: React.ReactNode;
  /** the party so far, most telling first: what the suggestions under the queue fit (QueueAddSong) */
  suggestFrom?: string[];
  /** false: "add a song" lists nothing until something is typed (the watch page has the songs that fit under the queue) */
  suggestions?: boolean;
  /** the songs that played in the party (while this browser was in it), oldest first, without the one on now */
  played?: readonly HistorySong[];
  /**
   * Docked beside the player: the panel is at most as tall as the window has room, and its songs scroll inside it.
   * Whatever the queue's length, all of it is then within reach of a song dragged in from the search, and the page
   * under it stays short. Under the songs it has "Find in queue" in place of "add a song" (the search is in the top
   * bar there).
   */
  box?: boolean;
}

/** From this many songs on, a boxed queue can be searched */
const FIND_MIN = 6;
/** How near the box's edge a drag scrolls it, and how far each time (a dragover comes many times a second) */
const EDGE_PX = 44;
const EDGE_STEP = 14;
const FLASH_MS = 1600;

const FAILED = new Set<string | undefined>(['failed', 'rejected']);

/** Songs of the queue whose charts are still being made (the party's limit counts them) */
export const pendingChartCount = (queue: QueueEntry[]) => queue.filter(e => isPendingEntry(e) && !FAILED.has(e.job.status)).length;

/** Whose song an entry is: their avatar and name ("you" for your own); `taken`: someone else added it.
 *  Without a name nobody sings it yet, and it says so */
const AddedBy = ({ name, mine, taken, playerColors, playerAvatars }: { name?: string; mine: boolean; taken: boolean; playerColors?: PlayerColors; playerAvatars?: AvatarPaths }) => {
  const { t } = useTranslation();
  if (!name) return <span className="truncate text-white/45">{t('queue.noSinger')}</span>;
  return (
    <span className="inline-flex items-center gap-1 min-w-0 max-w-full" title={t(taken ? 'queue.singsIt' : 'queue.addedBy', { name })}>
      <Avatar username={name} src={playerAvatars?.[name]} hue={playerHue(playerColors, name)} size={16} />
      <span className={`truncate ${mine ? 'text-white font-medium' : ''}`}>{mine ? t('queue.you') : name}</span>
    </span>
  );
};

/** A song still being charted: its progress (the freshest copy the party heard) */
const PendingProgress = ({ entry, waitsAtFront }: { entry: PendingEntry; waitsAtFront: boolean }) => {
  const { t } = useTranslation();
  const job = usePartyJob(entry.job);
  const failed = FAILED.has(job?.status);
  return (
    <div className="mt-1.5">
      <ChartJobProgress job={job} />
      {!failed && waitsAtFront && <p className="mt-1 text-[11px] text-white/55 leading-snug">{t('queue.pendingFront')}</p>}
    </div>
  );
};

/**
 * What already played, above the queue: folded away under "Played · N" until
 * opened, the songs greyed out, oldest first (so the list reads on into the queue).
 * Each one's "+" puts it at the end of the queue again (onAdd); one already
 * there has the tick instead (the server takes a song only once).
 */
const PlayedSongs = ({ played, queued, onAdd }: { played: readonly HistorySong[]; queued: ReadonlySet<string>; onAdd?: AddToQueue }) => {
  const { t } = useTranslation();
  const namesOf = useSongNames();
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-white/[0.06]">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        className="w-full flex items-center gap-2 px-3.5 py-2 text-start text-xs text-white/55 hover:text-white/85 hover:bg-white/[0.03] transition-colors"
      >
        {/* (pointing right while folded, down when open) */}
        <DropdownChevron open={false} className={open ? '' : '-rotate-90'} />
        <span className="font-semibold">{t('queue.played')}</span>
        <span className="tabular-nums text-white/40">{played.length}</span>
      </button>
      {open && (
        <ol className="divide-y divide-white/[0.04] pb-1" aria-label={t('queue.played')}>
          {played.map(song => {
            const names = namesOf(song);
            return (
              <li key={song.songId} className="flex items-center gap-2.5 px-3 py-1.5">
                <div className="flex-1 min-w-0 flex items-center gap-2.5 opacity-50">
                  <span aria-hidden="true" className="w-4 text-center text-xs text-white/60 flex-shrink-0">✓</span>
                  <SongThumb videoId={song.videoId} className="w-12" />
                  <div className="flex-1 min-w-0">
                    <div dir="auto" className="own-dir text-sm text-white truncate" lang={names.lang}>{names.title}</div>
                    <div dir="auto" className="own-dir text-xs text-white/60 truncate" lang={names.lang}>{names.artist}</div>
                  </div>
                </div>
                {onAdd && (queued.has(song.songId) ? <InListMark label={t('queue.inQueue')} /> : (
                  <button
                    type="button"
                    onClick={() => onAdd(song, 'sing-again')}
                    className="w-7 h-7 rounded-full bg-white/[0.08] text-white flex items-center justify-center text-base leading-none hover:bg-[#ff5cd6] transition-colors flex-shrink-0"
                    title={t('queue.queueAgain')}
                    aria-label={`${t('queue.queueAgain')}: ${names.title}`}
                  >
                    +
                  </button>
                ))}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
};

const NO_NAMES: readonly string[] = [];

/**
 * The party's queue: who sings what next. The first entry that can play is
 * marked "Up next"; a song still being charted (a pasted link, made by AI)
 * shows its progress and keeps its place — passed over until it is ready, so
 * one at the front plays as soon as it is. Every entry says whose song it is.
 *
 * canManage: the host or a co-host, who may remove any entry and reorder them (everyone else removes their own):
 * by dragging, or the arrows above and below the drag handle straight to the top (plays next) or the bottom.
 * Who sings what (onAssign): "I'll sing it", a button under the title, puts your name on a song nobody sings yet
 * (a playlist started without singers has only those), or (everyone but the hosts) on one the host or a co-host
 * added (hosts: a playlist's); the arrow takes your name off again, and for the host and co-hosts anyone's. A song
 * you took is not yours to remove.
 * played: what already played, folded away above the queue (PlayedSongs), each one's "+" queues it again.
 * onSkip (host and co-hosts): skip the current song — armed on first click, fires on the second.
 * onAddJob(jobId, videoTitle): queue a song being charted (QueueAddSong)
 * suggestFrom: the party's songs (the queue newest first, the one on, what was sung), for the songs that fit it, under the queue
 * headerAction: a control next to the title (pop the queue out into its own window, or back in).
 * members: who is in the party (usernames), shown as avatars under the title; playerAvatars: their pictures;
 * partyId: goes along when someone reports a picture from there.
 */
const QueuePanel = ({ queue = [], canManage, currentUserName, playerColors, playerAvatars, members, partyId, onRemove, onReorder, onAssign, hosts = NO_NAMES, onAdd, onAddJob, onSkip, currentSongId, headerAction, suggestFrom, suggestions = true, played = [], box }: QueuePanelProps) => {
  const { t } = useTranslation();
  const namesOf = useSongNames();
  // A skip affects everyone in the party, so a stray tap should not do it
  const skip = useSecondClick(undefined, currentSongId);

  // A song dragged in from the search or the songs that fit (logic/songDrag.ts) lands where it is let go, for
  // those who order the queue; the row it became lights up for a moment
  const placing = canManage && !!onAdd;
  const dragging = useSongDragging() && placing;
  const [flash, setFlash] = useState<number | null>(null);
  useEffect(() => {
    if (flash === null) return undefined;
    const id = setTimeout(() => setFlash(null), FLASH_MS);
    return () => clearTimeout(id);
  }, [flash]);
  const insert = (slot: number) => {
    const dragged = draggedSong();
    if (!dragged) return;
    onAdd?.(dragged.song, dragged.source, dragged.searchId, slot);
    setFlash(slot);
  };

  // Reordering by drag (host and co-hosts)
  const movingRef = useRef<QueueEntry | null>(null); // the row a drag or swipe took hold of
  const moveEntry = (from: number, to: number) => { if (movingRef.current) onReorder?.(from, to, movingRef.current); };
  const { dragOverClass, itemProps, zoneProps, zoneOver } = useDragReorder(queue.length, moveEntry, { onInsert: placing ? insert : undefined });

  // "Find in queue" (a boxed queue): the songs that match stay, each with its place and a button that shows it
  // among the others again. (Rows are hidden, not left out: every row keeps its real place for the drags)
  const [find, setFind] = useState('');
  const needle = find.trim().toLowerCase();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // (the panel keeps the height it had when the search began: the box typed into stays where it is. Null: no search)
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [held, setHeld] = useState<number | null>(null);
  const showRow = (index: number) => {
    setFind('');
    setHeld(null);
    setFlash(index);
    requestAnimationFrame(() => scrollRef.current?.querySelector(`[data-queue-row="${index}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  };
  const edgeScroll = (e: React.DragEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const { top, bottom } = el.getBoundingClientRect();
    if (e.clientY - top < EDGE_PX) el.scrollTop -= EDGE_STEP;
    else if (bottom - e.clientY < EDGE_PX) el.scrollTop += EDGE_STEP;
  };

  const nextIndex = queue.findIndex(e => e?.songId);
  // the first song still being charted ahead of the next one to play says why it is passed over
  const frontPending = queue.findIndex(e => isPendingEntry(e) && !FAILED.has(e.job.status));
  const pendingCount = pendingChartCount(queue);
  const queuedIds = useMemo(() => queue.flatMap(e => (e?.songId ? [e.songId] : [])), [queue]);
  const queuedSet = useMemo(() => new Set(queuedIds), [queuedIds]);
  // the add box does not move while someone adds (each add makes the queue above it a row longer)
  const { listRef, addRef } = useStayPut<HTMLDivElement, HTMLElement>();

  let shownCount = 0;
  const items = (
    <>
      {played.length > 0 && !needle && <PlayedSongs played={played} queued={queuedSet} onAdd={onAdd} />}
      {/* Queue items */}
      {queue.length === 0 ? (
        <div className={`px-4 py-5 text-center ${dragging ? `m-2 rounded-xl border border-dashed ${zoneOver ? 'border-[#ff5cd6] bg-[#ff5cd6]/10' : 'border-white/25'}` : ''}`} {...zoneProps(0)} data-queue-drop="">
          <div className="text-white/80 text-sm">{dragging ? t('queue.dropHere') : t('queue.empty')}</div>
          {!dragging && <div className="mt-1 text-white/45 text-xs">{t('queue.emptyHint')}</div>}
        </div>
      ) : (
        <ol className="divide-y divide-white/[0.06]" aria-label={t('queue.title')}>
          {queue.map((item, index) => {
            const mine = item.addedBy === currentUserName;
            // (its name was taken off: nobody sings it yet)
            const open = !item.addedBy;
            // (the server's rule: everyone else removes what they added, while it has their name or nobody's)
            const canRemove = canManage || (open ? item.claimedFrom === currentUserName : mine && !item.claimedFrom);
            // The button with its name, "I'll sing it": on a song nobody sings yet, or one the host or a co-host added (their playlist's)
            const canTake = !!onAssign && !mine && (open || (!canManage && hosts.includes(item.addedBy!)));
            // The arrow takes the name off again: your own, or for the host and co-hosts anyone's
            const canLetGo = !!onAssign && !open && (mine || canManage);
            const letGoLabel = mine ? t('queue.letGo') : t('queue.letGoOf', { name: item.addedBy });
            const arrows = canManage && queue.length > 1;
            const pending = isPendingEntry(item);
            const failed = pending && FAILED.has(item.job.status);
            const isNext = index === nextIndex;
            const names = namesOf(item);
            const found = !needle || `${names.title} ${names.artist} ${item.title ?? ''} ${item.artist ?? ''} ${item.addedBy ?? ''}`.toLowerCase().includes(needle);
            if (found) shownCount++;

            return (
              <li
                key={item.job ? `job-${item.job.id}` : `${item.songId}-${index}`}
                data-queue-row={index}
                hidden={!found}
                className={`relative flex items-start gap-2.5 p-3 transition-colors ${
                  dragOverClass(index)
                } ${isNext ? 'bg-white/[0.05]' : ''} ${pending && !failed ? 'bg-neon-purple/[0.08]' : ''} ${flash === index ? 'bg-[#ff5cd6]/20' : ''}`}
                {...itemProps(index, canManage)}
                onDragStartCapture={() => { movingRef.current = item; }}
                onTouchStartCapture={() => { movingRef.current = item; }}
              >
                {isNext && <span aria-hidden="true" className="absolute left-0 rtl:left-auto rtl:right-0 inset-y-2 w-[3px] rounded-r-full rtl:rounded-r-none rtl:rounded-l-full bg-neon-green/80" />}
                {/* Position, or the drag handle for the host: with the arrows straight to the top (plays next)
                    above it and to the bottom below it, without dragging it there place by place (issue #9) */}
                {arrows ? (
                  <div className="flex flex-col items-center flex-shrink-0 -my-1.5 -ms-1.5">
                    <button
                      type="button"
                      onClick={() => onReorder?.(index, 0, item)}
                      disabled={index === 0}
                      className="btn-icon w-7 h-6 text-white/40 hover:text-white disabled:invisible"
                      title={t('queue.moveTop')}
                      aria-label={`${t('queue.moveTop')}: ${names.title}`}
                    >
                      <ToTopIcon size={14} />
                    </button>
                    <DragHandle enabled position={index + 1} />
                    <button
                      type="button"
                      onClick={() => onReorder?.(index, queue.length - 1, item)}
                      disabled={index === queue.length - 1}
                      className="btn-icon w-7 h-6 text-white/40 hover:text-white disabled:invisible"
                      title={t('queue.moveBottom')}
                      aria-label={`${t('queue.moveBottom')}: ${names.title}`}
                    >
                      <ToBottomIcon size={14} />
                    </button>
                  </div>
                ) : (
                  <DragHandle enabled={canManage} position={index + 1} className="pt-2" />
                )}

                <SongThumb videoId={item.videoId} generated={item.generated} beta={item.beta} ai={pending} dim={pending} className="w-16" />

                <div className="flex-1 min-w-0">
                  {isNext && (
                    <div className="text-[10px] uppercase tracking-wider text-neon-green font-bold leading-tight">{t('queue.upNext')}</div>
                  )}
                  <div dir="auto" className={`own-dir text-sm truncate ${failed ? 'text-white/45 line-through decoration-white/35' : 'text-white'}`} lang={names.lang}>
                    {names.title || t('chartJob.pill.making')}
                  </div>
                  {/* (wraps: where the row is too narrow for both, the button goes under the names) */}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <div className="flex items-center gap-1.5 text-white/55 text-xs min-w-0 max-w-full">
                      {/* (found by "Find in queue": its place among them all) */}
                      {needle && <span className="tabular-nums text-white/75 flex-shrink-0">#{index + 1}</span>}
                      {needle && names.artist && <span aria-hidden="true">·</span>}
                      {names.artist && <span dir="auto" className="truncate min-w-0" lang={names.lang}>{names.artist}</span>}
                      {/* (a song nobody sings yet says so with the button, where there is one) */}
                      {!(open && canTake) && (
                        <>
                          {names.artist && <span aria-hidden="true">·</span>}
                          <AddedBy name={item.addedBy} mine={mine} taken={!!item.claimedFrom} playerColors={playerColors} playerAvatars={playerAvatars} />
                        </>
                      )}
                    </div>
                    {canTake && (
                      <button
                        type="button"
                        onClick={() => onAssign?.(index, item, currentUserName)}
                        className="btn h-7 px-2.5 gap-1 text-xs flex-shrink-0 bg-white/[0.09] text-white/90 hover:bg-[#ff5cd6] hover:text-white"
                        aria-label={`${t('queue.take')}: ${names.title}`}
                      >
                        <MicIcon size={12} />
                        {t('queue.take')}
                      </button>
                    )}
                  </div>
                  {pending && <PendingProgress entry={item} waitsAtFront={index === frontPending && (nextIndex === -1 || index < nextIndex)} />}
                </div>
                {needle && (
                  <button
                    type="button"
                    onClick={() => showRow(index)}
                    className="btn-icon w-8 h-8 flex-shrink-0 bg-white/[0.09] text-white/90 hover:bg-[#ff5cd6] hover:text-white"
                    title={t('queue.showInQueue')}
                    aria-label={`${t('queue.showInQueue')}: ${names.title}`}
                    data-queue-show=""
                  >
                    {/* (a row among rows) */}
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
                      <path d="M4 5h16" opacity=".45" />
                      <path d="M4 19h16" opacity=".45" />
                      <rect x="4" y="9.5" width="16" height="5" rx="1.5" fill="currentColor" stroke="none" />
                    </svg>
                  </button>
                )}
                {canLetGo && (
                  <button
                    type="button"
                    onClick={() => onAssign?.(index, item, '')}
                    className="btn-icon w-8 h-8 -me-1 text-white/45 hover:text-white"
                    title={letGoLabel}
                    aria-label={`${letGoLabel}: ${names.title}`}
                  >
                    <GiveBackIcon size={15} />
                  </button>
                )}
                {canRemove && (
                  <button
                    onClick={() => onRemove?.(index, item)}
                    className="btn-icon w-8 h-8 -me-1 text-white/45 hover:text-red-300 text-xs"
                    title={t('queue.remove')}
                    aria-label={`${t('queue.remove')}: ${names.title}`}
                  >
                    &#10005;
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {needle && queue.length > 0 && shownCount === 0 && <p className="px-4 py-5 text-center text-sm text-white/60">{t('queue.findNone')}</p>}
      {/* A song on its way in: the space under the last row puts it last */}
      {dragging && queue.length > 0 && !needle && (
        <div className={`m-2 rounded-xl border border-dashed px-3 py-2.5 text-center text-xs ${zoneOver ? 'border-[#ff5cd6] bg-[#ff5cd6]/10 text-white' : 'border-white/25 text-white/60'}`} {...zoneProps(queue.length)} data-queue-drop="">
          {t('queue.dropHere')}
        </div>
      )}
    </>
  );

  // As on Spotify: what is coming first, then "add a song" (QueueAddSong) with what it finds, or the songs that fit
  // the party, right under its box
  return (
    // Solid tint, no backdrop blur: the drawer lies over the playing video
    // (not overflow-hidden: the filters' menus open below their chips, past a short list's end)
    <div
      className={`pop transition-shadow ${box ? 'flex flex-col max-h-[calc(100vh-6.5rem)]' : ''} ${dragging ? 'ring-2 ring-[#ff5cd6]/70' : ''}`}
      data-queue-panel={box ? 'box' : ''}
      ref={panelRef}
      style={box && held ? { minHeight: held } : undefined}
    >
      {/* Header: title, the host's skip button on its own row (the sidebar is
          only 224-256px wide) */}
      <div className="p-3.5 border-b border-white/[0.07] space-y-2.5 flex-shrink-0">
        {/* (wraps: a wide control, such as naming a playlist, goes under the title) */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-white font-bold text-sm flex items-center gap-2">
            {t('queue.title')}
            {queue.length > 0 && <span className="text-white/45 font-normal tabular-nums">{queue.length}</span>}
          </h3>
          {headerAction}
        </div>
        <PartyPeople members={members} playerAvatars={playerAvatars} playerColors={playerColors} currentUserName={currentUserName} partyId={partyId} />
        {onSkip && (
          <button
            onClick={() => skip.press(onSkip)}
            title={t('queue.skipHint')}
            aria-pressed={skip.armed}
            className={`btn btn-sm w-full gap-1.5 ${
              skip.armed
                ? 'fill-hot animate-pulse'
                : 'bg-white/[0.07] text-white/80 hover:text-white hover:bg-white/[0.12]'
            }`}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polygon points="5 4 15 12 5 20 5 4" />
              <line x1="19" y1="5" x2="19" y2="19" />
            </svg>
            {skip.armed ? t('queue.skipConfirm') : t('queue.skipSong')}
          </button>
        )}
      </div>

      {box ? (
        <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain" onDragOver={edgeScroll} data-queue-scroll="">{items}</div>
      ) : (
        <div ref={el => { listRef.current = el; scrollRef.current = el; }}>{items}</div>
      )}

      {/* (docked, "add a song" is in the top bar, and says it only while its list is open) */}
      {box && <div className="px-2.5 flex-shrink-0 empty:hidden"><QueueRefused className="py-2" /></div>}

      {/* (a search under way keeps its box when the queue gets short: without it the songs it hides would stay hidden) */}
      {box ? (queue.length >= FIND_MIN || held !== null) && (
        <section className="p-2.5 border-t border-white/[0.07] flex-shrink-0 flex items-center gap-2.5" aria-label={t('queue.find')}>
          <input
            type="search"
            value={find}
            onChange={e => setFind(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape') setFind(''); }}
            onFocus={() => setHeld(panelRef.current?.offsetHeight ?? null)}
            onBlur={() => { if (!find.trim()) setHeld(null); }}
            placeholder={t('queue.find')}
            aria-label={t('queue.find')}
            data-queue-find=""
            className="flex-1 min-w-0 h-9 rounded-full bg-white/[0.07] px-3.5 text-sm text-white placeholder:text-white/45 outline-none ring-1 ring-inset ring-white/[0.08] focus:ring-white/35"
          />
          {needle && <span dir="ltr" className="text-xs text-white/55 tabular-nums flex-shrink-0 pe-1.5">{shownCount} / {queue.length}</span>}
        </section>
      ) : (
        <section ref={addRef} className="p-3.5 border-t border-white/[0.07]" aria-label={t('queue.addSong')}>
          <QueueAddSong
            onAdd={onAdd}
            onAddJob={onAddJob}
            pendingCount={pendingCount}
            queuedIds={queuedIds}
            suggestFrom={suggestFrom}
            suggestions={suggestions}
            canPlace={placing}
          />
        </section>
      )}
    </div>
  );
};

export default QueuePanel;
