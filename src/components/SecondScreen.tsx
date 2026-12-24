import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSongNames } from "../logic/useSongNames";
import QueuePanel, { type QueueEntry, type QueuePanelProps } from "./QueuePanel";
import { PopOutIcon, PopInIcon } from "./Icons";
import type { PlayerColors } from "../logic/playerColor";
import type { AvatarPaths } from "../logic/avatar";
import type { SongNamesSource } from "../logic/lyricsScripts";
import Wordmark from "./Wordmark";
import AiBadge from "./AiBadge";
import SongTimeline, { type SongTimelineProps } from "./SongTimeline";
import { LiveStageLyrics, type LiveStageLyricsProps } from "./LiveView";
import LiveScoreStrip, { type LiveScoreStripProps } from "./LiveScoreStrip";
import MixerDesk, { type MixerDeskProps } from "./MixerDesk";
import SoundBoard, { type SoundBoardProps } from "./SoundBoard";
import { StageMessageForm, type StageMessageFormProps } from "./StageMessage";
import PartyQrCard, { type PartyQrCardProps } from "./PartyQrCard";
import { KeySlider, SpeedSlider, type KeyState } from "./PartyBar";

/** The song on stage, as the window shows it */
export interface SecondScreenSong extends SongNamesSource {
  videoId?: string | null;
  generated?: boolean;
  beta?: boolean;
}

/** The song's progress, and what the host and co-hosts do with it (each left out for everyone else) */
export interface SongControls {
  timeline: Omit<SongTimelineProps, "timeRef" | "className">;
  playing: boolean;
  onTogglePlay?: () => void;
  /** the score screen is up: once more, or on to the next song */
  ended: boolean;
  onAgain?: () => void;
  onNext?: () => void;
  speed: number;
  onSpeedChange?: (speed: number) => void;
  speedNote: boolean;
  songKey: number;
  onKeyChange?: (key: number) => void;
  keyState: KeyState;
}

export interface SecondScreenProps extends Pick<QueuePanelProps, "canManage" | "currentUserName" | "onAdd" | "onAddJob" | "onRemove" | "onReorder" | "onAssign" | "hosts" | "onSkip" | "currentSongId" | "played"> {
  queue: QueueEntry[];
  partyId?: string;
  song: SecondScreenSong | null;
  controls: SongControls;
  lyrics: LiveStageLyricsProps & { lang?: string };
  scores: LiveScoreStripProps;
  playerColors?: PlayerColors;
  playerAvatars?: AvatarPaths;
  members?: string[];
  /** the party so far: what the songs suggested under the queue fit (QueuePanel) */
  suggestFrom?: string[];
  onDock?: () => void;
  extraAction?: React.ReactNode;
  /** the host's page only: it makes the party's sound, and it is the big screen */
  mixer?: MixerDeskProps;
  sounds?: SoundBoardProps;
  message?: StageMessageFormProps;
  /** the host's and co-hosts': the QR code, who may come in and who runs the party */
  party?: PartyQrCardProps;
}

/** Lyric lines in sight, and scores */
const LYRIC_ROWS = 3;
const MAX_SCORES = 20;
// (a render only when their own props change, as on the stage: PartyPage.tsx)
const StageLyrics = React.memo(LiveStageLyrics);

const windowButtonClass = "btn btn-sm h-7 px-2.5 gap-1.5 text-xs font-medium flex-shrink-0 bg-white/[0.07] text-white/80 hover:bg-white/[0.12] hover:text-white";

/** The drawer's button that opens the second screen, with the queue in it. */
export const PopOutButton = ({ onClick }: { onClick: () => void }) => {
  const { t } = useTranslation();
  return (
    <button type="button" onClick={onClick} title={t('queue.popOutHint')} className={windowButtonClass} data-pop-out="">
      <PopOutIcon size={13} />
      {t('desk.title')}
    </button>
  );
};

/** The song on stage: what it is, how far it is, and the host's and co-hosts' controls */
const NowPlaying = ({ song, controls }: { song: SecondScreenSong; controls: SongControls }) => {
  const { t } = useTranslation();
  const names = useSongNames()(song);
  const timeRef = useRef<HTMLSpanElement>(null);
  const { timeline, playing, onTogglePlay, ended, onAgain, onNext, speed, onSpeedChange, speedNote, songKey, onKeyChange, keyState } = controls;
  return (
    <section className="pop p-3.5" aria-label={t('queue.nowPlaying')} data-now-playing="">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <div className="flex-1 basis-64 min-w-0 flex items-center gap-3">
          {song.videoId && (
            <div className="relative flex-shrink-0">
              <img
                src={`https://i.ytimg.com/vi/${song.videoId}/mqdefault.jpg`}
                alt=""
                className="block w-20 sm:w-24 aspect-video rounded-lg object-cover"
              />
              {song.generated && <AiBadge beta={song.beta} />}
            </div>
          )}
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-neon-green font-bold">{t('queue.nowPlaying')}</div>
            <div className="text-white font-semibold truncate" lang={names.lang}>{names.title}</div>
            <div className="text-white/55 text-xs truncate" lang={names.lang}>{names.artist}</div>
          </div>
        </div>
        {(onSpeedChange || onKeyChange) && (
          <div className="flex-1 basis-72 max-w-lg min-w-0 grid grid-cols-2 -mx-3 sm:mx-0">
            {onSpeedChange && <SpeedSlider speed={speed} onChange={onSpeedChange} note={speedNote} />}
            {onKeyChange && <KeySlider songKey={songKey} onChange={onKeyChange} state={keyState} />}
          </div>
        )}
      </div>

      {ended ? (onAgain || onNext) && (
        <div className="mt-3 flex flex-wrap justify-end gap-2" data-song-ended="">
          {onAgain && <button type="button" onClick={onAgain} className="btn btn-sm btn-ghost">{t('party.playAgain')}</button>}
          {onNext && <button type="button" onClick={onNext} className="btn btn-sm btn-primary">{t('party.nextSong')}</button>}
        </div>
      ) : (
        <div className="mt-3 flex items-center gap-2.5">
          {onTogglePlay && (
            <button
              type="button"
              onClick={onTogglePlay}
              title={playing ? t('bottom.pause') : t('bottom.play')}
              aria-label={playing ? t('bottom.pause') : t('bottom.play')}
              className="btn-icon flex-shrink-0 bg-white/[0.08]"
              data-play-pause=""
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                {playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8.5 5.5v13l10-6.5z" />}
              </svg>
            </button>
          )}
          {/* (before the bar, which writes it: it has to be there by then) */}
          <span ref={timeRef} className="text-xs font-medium tabular-nums text-white/75 whitespace-nowrap" data-song-time="" />
          <SongTimeline {...timeline} timeRef={timeRef} className="flex-1" />
        </div>
      )}
    </section>
  );
};

type Tab = 'queue' | 'mixer' | 'stage' | 'party';

/**
 * The party's second screen: a window of its own (see popoutWindow.ts), for a
 * laptop beside the screen everyone looks at. The party page renders it
 * through a portal, so it shows the page's own state and its buttons call the
 * page's own handlers: whatever the page can do, this can too.
 *
 *   everyone       the song and how far it is, the lyrics, the scores, the queue
 *   + co-hosts     play / pause, seeking, speed and key, who may come in
 *   + the host     the mixer, sound effects, a message on the stage
 *
 * A wide window shows it all side by side; a narrow one a part at a time,
 * with tabs. Both are the same elements (CSS hides the parts not picked), so
 * nothing starts over when the window is resized.
 *
 * Its elements belong to another document than the page's code: `instanceof`
 * with this window's classes, `document` and `navigator.clipboard` are the
 * page's, not its own (ownerDocument is).
 *
 * song: { title, artist, videoId } of the current song, or null
 * members: usernames of everyone in the party
 * playerAvatars: username -> picture path (logic/avatar.ts)
 * onDock: close the window and show the queue in the party window again
 * extraAction: another control next to that one (the host's "Save as playlist")
 */
const SecondScreen = ({
  partyId, song, controls, lyrics, scores, playerColors, playerAvatars, members,
  queue, canManage, currentUserName, onAdd, onAddJob, onRemove, onReorder, onAssign, hosts, onSkip, currentSongId,
  suggestFrom, played, onDock, extraAction, mixer, sounds, message, party,
}: SecondScreenProps) => {
  const { t, i18n } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);

  // The window's title (with the queue length, for the taskbar) and language
  const title = `${t('desk.title')}${queue.length ? ` (${queue.length})` : ''} · SingSpree`;
  useEffect(() => {
    const doc = rootRef.current?.ownerDocument;
    if (!doc) return;
    doc.title = title;
    doc.documentElement.lang = i18n.language;
  }, [title, i18n.language]);

  const { lang: lyricsLang, ...lyricsProps } = lyrics;
  const side = !!(message || party);
  const tabs: [Tab, string][] = [
    ['queue', t('queue.title')],
    ...(mixer ? [['mixer', t('desk.mixer')] as [Tab, string]] : []),
    ...(song ? [['stage', t('desk.lyrics')] as [Tab, string]] : []),
    ...(side ? [['party', t('desk.party')] as [Tab, string]] : []),
  ];
  const [picked, setPicked] = useState<Tab>('queue');
  const tab = tabs.some(([id]) => id === picked) ? picked : 'queue'; // (between songs there are no lyrics)
  const on = (id: Tab) => (tab === id ? '' : 'max-md:hidden');

  return (
    <div ref={rootRef} className="min-h-dvh flex flex-col text-sm" data-second-screen="">
      <header className="sticky top-0 z-10 bg-stage/95 border-b border-white/[0.08]">
        <div className="flex items-center gap-3 px-3 sm:px-4 py-2">
          <span className="flex items-center flex-shrink-0">
            <Wordmark height={28} className="-my-1.5" />
          </span>
          {partyId && (
            <span className="ml-auto flex items-baseline gap-2 min-w-0">
              <span className="hidden min-[400px]:inline text-white/45 text-[9.5px] font-semibold uppercase tracking-[0.14em] truncate">{t('bottom.partyCode')}</span>
              <span className="text-neon-cyan font-mono font-semibold tracking-[0.2em]">{partyId}</span>
            </span>
          )}
        </div>
        {tabs.length > 1 && (
          <nav className="md:hidden flex gap-1.5 px-3 pb-2 overflow-x-auto [scrollbar-width:none]" aria-label={t('desk.title')}>
            {tabs.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={tab === id} onClick={() => setPicked(id)} data-desk-tab={id} className="chip h-8 px-3 text-xs flex-shrink-0">
                {label}
              </button>
            ))}
          </nav>
        )}
      </header>

      <main className="flex-1 w-full max-w-[110rem] mx-auto p-3 sm:p-4 flex flex-col gap-3 sm:gap-4">
        {song && <NowPlaying song={song} controls={controls} />}

        {/* From md: the mixer, the lyrics and the scores beside the queue, the party's own things under it;
            from xl a column for each */}
        <div className={`grid gap-3 sm:gap-4 items-start ${song || mixer ? 'md:grid-cols-[minmax(0,1fr)_minmax(0,21rem)]' : 'max-w-xl w-full mx-auto'} ${side && (song || mixer) ? 'xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)_minmax(0,19rem)]' : ''}`}>
          {(song || mixer) && (
            <div className={`min-w-0 grid gap-3 sm:gap-4 md:col-start-1 md:row-start-1 md:row-span-2 ${side ? 'xl:col-start-2' : ''}`}>
              {mixer && <div className={`min-w-0 ${on('mixer')}`}><MixerDesk {...mixer} /></div>}
              {song && (
                <section className={`pop min-w-0 overflow-hidden ${on('stage')}`} aria-label={t('desk.lyrics')} lang={lyricsLang} data-desk-lyrics="">
                  <StageLyrics {...lyricsProps} fixedRows={LYRIC_ROWS} />
                </section>
              )}
              {sounds && <div className={`min-w-0 ${on('mixer')}`}><SoundBoard {...sounds} /></div>}
              {song && (
                <section className={`min-w-0 ${on('stage')}`} aria-label={t('party.scores')} data-desk-scores="">
                  <LiveScoreStrip {...scores} list max={MAX_SCORES} />
                </section>
              )}
            </div>
          )}
          <div className={`min-w-0 ${on('queue')} ${song || mixer ? 'md:col-start-2 md:row-start-1' : ''} ${side ? 'xl:col-start-1' : ''}`}>
            <QueuePanel
              queue={queue}
              canManage={canManage}
              currentUserName={currentUserName}
              playerColors={playerColors}
              playerAvatars={playerAvatars}
              members={members}
              partyId={partyId}
              onAdd={onAdd}
              onAddJob={onAddJob}
              onRemove={onRemove}
              onReorder={onReorder}
              onAssign={onAssign}
              hosts={hosts}
              onSkip={onSkip}
              currentSongId={currentSongId}
              suggestFrom={suggestFrom}
              played={played}
              headerAction={(onDock || extraAction) && (
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  {extraAction}
                  {onDock && (
                    <button type="button" onClick={onDock} title={t('queue.popInHint')} className={windowButtonClass}>
                      <PopInIcon size={13} />
                      {t('queue.popIn')}
                    </button>
                  )}
                </div>
              )}
            />
          </div>
          {side && (
            <div className={`min-w-0 grid gap-3 sm:gap-4 ${on('party')} ${song || mixer ? 'md:col-start-2 md:row-start-2 xl:col-start-3 xl:row-start-1' : ''}`}>
              {message && <StageMessageForm {...message} />}
              {party && <PartyQrCard {...party} inline />}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default SecondScreen;
