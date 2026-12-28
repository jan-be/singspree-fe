import React, { useState, useEffect, useRef, useCallback, useId } from "react";
import { useTranslation } from "react-i18next";
import GapCorrector, { type GapData } from "./GapCorrector";
import ReportSongDialog from "./ReportSongDialog";
import { useAuth } from "../logic/AuthContext";
import VolumeControl, { type VolumeControlProps } from "./VolumeControl";
import MicPanel, { type MicPanelProps } from "./MicPanel";
import CameraButton, { type CameraButtonProps } from "./CameraButton";
import HighwayViewPicker, { HighwayViewRow, NoteNamesRow } from "./HighwayViewPicker";
import HotkeysPanel, { HotkeysRow } from "./HotkeysPanel";
import type { HotkeyAction } from "../logic/hotkeys";
import { LockIcon, PopOutIcon } from "./Icons";
import QueueChartBadge from "./QueueChartBadge";
import QueueUpNext from "./QueueUpNext";
import type { LiveStore } from "../logic/liveStore";
import type { QueueEntry } from "./QueuePanel";
import { useCloseOnPressOutside } from "../logic/useCloseOnPressOutside";
import { tvAppWithoutMic } from "../logic/tvApp";
import AppIcon from "./AppIcon";
import Wordmark from "./Wordmark";
import { Link } from "react-router-dom";
import QrCode from "./QrCode";
import PartyQrCard, { type PartyQrCardProps } from "./PartyQrCard";
import { useTourOpen, type TourStepId } from "./PartyTour";
import { partyJoinUrl } from "../logic/referrer";
import { useSongNames } from "../logic/useSongNames";
import type { SongNamesSource } from "../logic/lyricsScripts";
import { SPEED_MAX, SPEED_MIN, SPEED_STEP, speedLabel } from "../logic/playbackSpeed";
import { KEY_MAX, KEY_MIN, clampKey, keyLabel } from "../logic/songKey";

// What goes while nobody touches the page (useIdleControls; index.css, .ui-fade)
const FADE = 'ui-fade [--ui-idle-transform:translateY(-0.25rem)]';

/** Whether the song on stage can be moved to another key (PartyPage keyState) */
export type KeyState = 'ready' | 'idle' | 'noStems' | 'failed';

export interface PartyBarProps
  extends Pick<VolumeControlProps, "volume" | "restoreVolume" | "vocalsLevel" | "instrumentalLevel" | "onVolumeChange" | "onVocalsLevelChange"
    | "onInstrumentalLevelChange" | "hasStems" | "volumeTooltip" | "stemsHint" | "onDismissStemsHint" | "singerVoices" | "vocalsOutput">,
  Pick<MicPanelProps, "micActive" | "micPhase" | "micError" | "multiMic" | "duetVoices" | "onDuetVoiceChange" | "askVoice" | "onVoiceAsked" | "ownColor" | "onColorChange" | "latency" | "difficulty" | "onDifficultyChange" | "saveRecordings" | "onSaveRecordingsChange" | "voice">,
  Pick<PartyQrCardProps, "joiningOpen" | "people" | "playerAvatars" | "playerColors" | "onSetCohost" | "onKick" | "onSetJoiningOpen" | "voices" | "onSetVoices"> {
  /** undefined until the party is made */
  partyId?: string;
  /** the song on stage ('none' while a joiner waits for the party's) */
  songId?: string;
  gapData: GapData;
  onGoToMenu?: () => void;
  onEndParty?: () => void;
  onLeaveParty?: () => void;
  /** whether the host's page skips intros, outros and breaks by itself (null: not known yet); onToggleAutoSkip for the host and co-hosts, who get the switch */
  autoSkip?: boolean | null;
  onToggleAutoSkip?: () => void;
  /** the song's speed (1: normal); onSpeedChange for the host and co-hosts, who get the slider */
  speed?: number;
  onSpeedChange?: (speed: number) => void;
  /** this device's stems sit out the other speed: YouTube's sound, vocals and all (PartyPage stemsSitOut) */
  speedNote?: boolean;
  /**
   * the song's key, in semitones from its recording's (0: its own); onKeyChange for the host and co-hosts, who get
   * the slider. keyState: 'ready' — the song can be moved; 'idle' — no song on stage yet; 'noStems' — its sound is
   * YouTube's here, which cannot be moved; 'failed' — this device has no pitch shifter
   */
  songKey?: number;
  onKeyChange?: (key: number) => void;
  keyState?: KeyState;
  isHost: boolean;
  isFixingTiming: boolean;
  onFixingTimingChange: (fixing: boolean) => void;
  onJoinSinging: MicPanelProps["onJoin"];
  onLeaveSinging: MicPanelProps["onLeave"];
  micStatsRef?: MicPanelProps["statsRef"];
  micDeviceId: MicPanelProps["deviceId"];
  onMicDeviceChange: MicPanelProps["onDeviceChange"];
  onMicPanelOpenChange?: (open: boolean) => void;
  showVideo?: boolean;
  onToggleVideo?: () => void;
  videoHint?: boolean;
  onDismissVideoHint?: () => void;
  /** this screen shows the video out of focus; onToggleBlurVideo while it shows one, for the switch in the settings menu */
  blurVideo?: boolean;
  onToggleBlurVideo?: () => void;
  /** what this person's hotkeys can do here (the settings menu's page of them) */
  hotkeyActions?: ReadonlySet<HotkeyAction>;
  /** whether the song is theirs to pause and seek (that page lists the video's keys too) */
  controlsSong?: boolean;
  /** opens the second screen (SecondScreen.tsx) or brings it to the front, where this device can have one */
  onSecondScreen?: () => void;
  /** the browser refused its window: said under the button */
  secondScreenBlocked?: boolean;
  onDismissSecondScreenBlocked?: () => void;
  queueOpen?: boolean;
  /** the second screen is open, the queue with it */
  queuePoppedOut?: boolean;
  onToggleQueue?: () => void;
  queueCount?: number;
  /** the song on stage, for its title and artist under the logo while the controls are up */
  song?: SongNamesSource | null;
  /** for the queue pill's "Up next" in a song's last seconds (QueueUpNext): the live store, where the song ends, the next song */
  live?: LiveStore;
  upNextEnd?: number;
  upNextSong?: QueueEntry | null;
  onFreeClick?: () => void;
  getReportContext: React.ComponentProps<typeof ReportSongDialog>["getContext"];
  canControl?: boolean;
  /** influencer mode's camera button (next to the microphone's), when the account has it */
  camera?: CameraButtonProps;
  /** the first-visit tour's step (PartyTour.tsx): the menu it holds open */
  tourStep?: TourStepId | null;
}

// isHost: this page is the host's (it ends the party, a joiner's leaves it).
// canControl: the host or a co-host (logic/partyRoles.ts), who also get the
// party's door in the QR code card: joiningOpen and its switch, and `people`
// with their co-host switches (onSetCohost(name, on), onSetJoiningOpen(open)).
const PartyBar = ({ partyId, songId, gapData, onGoToMenu, onEndParty, onLeaveParty, autoSkip, onToggleAutoSkip, speed = 1, onSpeedChange, speedNote = false, songKey = 0, onKeyChange, keyState = 'idle', isHost, isFixingTiming, onFixingTimingChange, volume, restoreVolume, vocalsLevel, instrumentalLevel, onVolumeChange, onVocalsLevelChange, onInstrumentalLevelChange, hasStems, volumeTooltip, stemsHint, onDismissStemsHint,
  micActive, micPhase, micError, onJoinSinging, onLeaveSinging, micStatsRef, micDeviceId, onMicDeviceChange, multiMic, duetVoices, onDuetVoiceChange, askVoice, onVoiceAsked, onMicPanelOpenChange, ownColor, onColorChange, latency,
  difficulty, onDifficultyChange, saveRecordings, onSaveRecordingsChange, camera,
  showVideo, onToggleVideo, videoHint, onDismissVideoHint, blurVideo = false, onToggleBlurVideo, hotkeyActions, controlsSong = false, onSecondScreen, secondScreenBlocked = false, onDismissSecondScreenBlocked, queueOpen, queuePoppedOut, onToggleQueue, queueCount = 0, song = null, live, upNextEnd = 0, upNextSong = null, onFreeClick,
  getReportContext, canControl = false, joiningOpen = true, people, playerAvatars, playerColors, onSetCohost, onKick, onSetJoiningOpen,
  voices, onSetVoices, voice, singerVoices, vocalsOutput, tourStep = null }: PartyBarProps) => {
  const { t } = useTranslation();
  const namesOf = useSongNames();
  const names = song?.title ? namesOf(song) : null;
  // Fixing a song's timing is the admins' job; everyone else reports what is wrong
  const { user } = useAuth();
  const canFixTiming = !!user?.isAdmin;
  const hasSong = !!songId && songId !== 'none';
  const [reportOpen, setReportOpen] = useState(false);
  // The vocal-track hint waits while the mic panel, the menu or the queue is open (it would cover them)
  const [micPanelOpen, setMicPanelOpen] = useState(false);
  const [cameraPanelOpen, setCameraPanelOpen] = useState(false);
  const handleMicPanelOpenChange = useCallback((open: boolean) => {
    setMicPanelOpen(open);
    onMicPanelOpenChange?.(open);
  }, [onMicPanelOpenChange]);
  // The QR code and the copied link are tagged so an arrival by them is told
  // apart from a typed address (logic/referrer.ts); the URL shown stays plain
  const urls = partyId ? { join: partyJoinUrl(partyId), qr: partyJoinUrl(partyId, 'qr'), link: partyJoinUrl(partyId, 'link') } : null;

  const [qrOpen, setQrOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // The menu's second page, the ways to show the notes (HighwayViewPicker): null, or the width the menu had, which the page keeps
  const [menuViews, setMenuViews] = useState<number | null>(null);
  const menuPopRef = useRef<HTMLDivElement>(null);
  // ... or its page of hotkeys (HotkeysPanel)
  const [menuHotkeys, setMenuHotkeys] = useState(false);
  useEffect(() => { if (!menuOpen) { setMenuViews(null); setMenuHotkeys(false); } }, [menuOpen]);
  // The tour opens the party's door for its step, and closes it again after
  const tourParty = tourStep === 'party';
  useTourOpen(tourParty, setQrOpen);
  // The QR card (sm up) and the phones' share button: either opens the party's door
  const qrRef = useRef<HTMLDivElement>(null);
  const qrPhoneRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // The Fire TV app on a TV grants no microphone (the phones in the party are the mics): no panel to join singing
  const [canSing] = useState(() => !tvAppWithoutMic());

  useCloseOnPressOutside(qrOpen, setQrOpen, qrRef, qrPhoneRef);
  useCloseOnPressOutside(menuOpen, setMenuOpen, menuRef);

  // showCode: on phones, where the bar shows no QR code of its own
  const qrCard = (showCode: boolean) => urls && (
    <PartyQrCard
      qrUrl={urls.qr}
      joinUrl={urls.join}
      linkUrl={urls.link}
      joiningOpen={joiningOpen}
      controls={canControl && !!onSetJoiningOpen}
      people={people}
      playerAvatars={playerAvatars}
      playerColors={playerColors}
      onSetCohost={onSetCohost}
      onKick={onKick}
      onSetJoiningOpen={onSetJoiningOpen}
      voices={voices}
      onSetVoices={onSetVoices}
      showCode={showCode}
      tourOpen={tourParty}
    />
  );

  return (
    // No bar: the controls float over the video in two capsules, solid tints
    // with no backdrop blur (they sit over the playing video). A strip as tall
    // as the capsules (not as the QR card, which reaches down beside the duet's
    // and the script's buttons) still catches the pointer: the player must
    // never see it. A click on it counts as free space: it pauses / resumes. Not one in the
    // controls' capsule, though: a near miss between its buttons, or a click
    // on the text or padding of a popover opened from it (they are inside),
    // paused the song.
    // From sm up the party's QR code and code are a card of their own beside
    // it, always there and always full size. While nobody touches the page
    // (useIdleControls) the capsule fades out, all but the queue button (its
    // icon and count) while songs are queued; on a phone the corner is then
    // empty, or that button. In a song's last seconds the queue's next song
    // comes into that button (QueueUpNext).
    <nav
      className="absolute top-0 inset-x-0 z-30 px-2.5 py-2.5 sm:px-4 pointer-events-none"
      onClick={e => { if (onFreeClick && !(e.target instanceof Element && e.target.closest('a, .capsule, [data-ui-keep]'))) onFreeClick(); }}
    >
      <div aria-hidden="true" className="absolute inset-x-0 top-0 h-[4.125rem] pointer-events-auto" />
      <div className="relative flex items-start justify-between gap-2 sm:gap-4 text-sm">
        {/* Left: the logo (leads home, which also leaves the party), and while the controls are up the
            song's title and artist, as a video player's. Under it they lie below this row (absolute: the
            whole width but the QR card's); on a short screen (a phone in landscape, where under the logo
            lies the highway) beside it, in the room the right side leaves (flex-1 from 0) but never under
            7rem: there an "Up next" in the queue pill gives way first */}
        <div className="relative flex-none short:flex-1 flex items-center gap-3">
        <Link to="/" onClick={() => onGoToMenu?.()} data-stage-home="" className="pointer-events-auto block no-underline flex-shrink-0 rounded-[22%] sm:rounded-full">
          {/* Phones: the icon tile on its own, as tall as the capsule */}
          <AppIcon width="46" height="46" className="sm:hidden block" />
          {/* No negative margin: the capsule must hold the mic above and the g below */}
          <span className="capsule hidden sm:flex px-3">
            <Wordmark height={32} />
          </span>
        </Link>
        {names && (
          <div
            data-now-playing=""
            className={`${FADE} grid grid-cols-[minmax(0,1fr)] absolute left-0 rtl:left-auto rtl:right-0 top-full mt-2 ps-1 w-max max-w-[calc(100vw-1.25rem)] sm:max-w-[min(36rem,calc(100vw-13rem))]
              short:static short:mt-0 short:ps-0 short:w-auto short:min-w-28 short:max-w-none leading-tight select-none [text-shadow:0_1px_3px_rgba(0,0,0,0.85),0_0_14px_rgba(0,0,0,0.55)]`}
            lang={names.lang}
          >
            <div dir="auto" className="own-dir text-base sm:text-lg short:text-sm font-semibold text-white truncate">{names.title}</div>
            {names.artist && <div dir="auto" className="own-dir text-xs sm:text-sm short:text-xs text-white/70 truncate">{names.artist}</div>}
          </div>
        )}
        </div>

        {/* Right: microphone, volume, video, settings, second screen | queue (| share, on phones), then the QR card */}
        <div className="flex items-start gap-2 min-w-0">
        {/* With songs in the queue its button (and count) stays while the rest goes: then only the
            buttons around it fade, and the capsule's look (index.css, .ui-capsule / .ui-queue).
            Where room is short the queue button's "Up next" gives way while they are up; once
            they are gone, their room folds away (.ui-capsule-rest) for it */}
        <div data-ui-keep="" className={`pointer-events-auto capsule min-w-0 ${queueCount > 0 && onToggleQueue ? 'ui-capsule' : FADE}`}>
          <div className="ui-capsule-rest flex-shrink-0">
          <div className={`flex items-center gap-0.5 ${queueCount > 0 && onToggleQueue ? FADE : ''}`}>
          {canSing && <MicPanel
            micActive={micActive}
            micPhase={micPhase}
            micError={micError}
            onJoin={onJoinSinging}
            onLeave={onLeaveSinging}
            statsRef={micStatsRef}
            deviceId={micDeviceId}
            onDeviceChange={onMicDeviceChange}
            multiMic={multiMic}
            duetVoices={duetVoices}
            onDuetVoiceChange={onDuetVoiceChange}
            askVoice={askVoice}
            onVoiceAsked={onVoiceAsked}
            ownColor={ownColor}
            onColorChange={onColorChange}
            latency={latency}
            onOpenChange={handleMicPanelOpenChange}
            tourOpen={tourStep === 'mic'}
            difficulty={difficulty}
            onDifficultyChange={onDifficultyChange}
            saveRecordings={saveRecordings}
            onSaveRecordingsChange={onSaveRecordingsChange}
            voice={voice}
          />}
          {camera && <CameraButton {...camera} onOpenChange={setCameraPanelOpen} />}
          <VolumeControl
            volume={volume}
            restoreVolume={restoreVolume}
            vocalsLevel={vocalsLevel}
            instrumentalLevel={instrumentalLevel}
            onVolumeChange={onVolumeChange}
            onVocalsLevelChange={onVocalsLevelChange}
            onInstrumentalLevelChange={onInstrumentalLevelChange}
            hasStems={hasStems}
            volumeTooltip={volumeTooltip}
            stemsHint={stemsHint && !micPanelOpen && !menuOpen && !queueOpen}
            onDismissStemsHint={onDismissStemsHint}
            singerVoices={singerVoices}
            vocalsOutput={vocalsOutput}
            tourOpen={tourStep === 'volume'}
          />

          {/* Joiners: show / hide the video (off saves mobile data while
              looking at the big screen); a one-time callout points it out */}
          {onToggleVideo && (
            <div className="relative">
              <button
                type="button"
                onClick={() => { if (videoHint) onDismissVideoHint?.(); onToggleVideo(); }}
                aria-pressed={!!showVideo}
                title={showVideo ? t('party.hideVideo') : t('party.showVideo')}
                className="btn-icon"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="2" y="3" width="20" height="14" rx="2.5" />
                  <line x1="8" y1="21" x2="16" y2="21" />
                  <line x1="12" y1="17" x2="12" y2="21" />
                  {!showVideo && <line x1="4" y1="4" x2="20" y2="16" />}
                </svg>
              </button>
              {/* (not over the microphone's or the camera's panel: on a phone they open in the same place) */}
              {videoHint && showVideo && !micPanelOpen && !cameraPanelOpen && (
                <div
                  role="note"
                  className="pop fixed inset-x-3 top-[4.25rem] sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:rtl:right-auto sm:rtl:left-0 sm:mt-2.5 sm:w-72 p-4 z-50 text-sm"
                >
                  <div className="hidden sm:block absolute -top-1.5 right-3.5 rtl:right-auto rtl:left-3.5 w-3 h-3 rotate-45 bg-[#251e48] border-l border-t border-white/[0.14]" aria-hidden="true" />
                  <p className="text-white/85 leading-snug">{t('party.videoHint')}</p>
                  <div className="mt-3 flex justify-end">
                    <button type="button" onClick={onDismissVideoHint} className="btn btn-sm btn-primary">
                      {t('volume.gotIt')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Settings: the song's speed, its key and auto-skip (host and co-hosts), blur video + fix timing */}
          <div className="relative" ref={menuRef}>
            <button
              onClick={() => setMenuOpen(p => !p)}
              className={`btn-icon relative ${isFixingTiming ? 'is-on text-neon-purple' : ''}`}
              title={t('bottom.settings')}
              aria-expanded={menuOpen}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
              </svg>
              {/* Another speed than normal stays in sight, so the next song does not surprise anyone */}
              {onSpeedChange && speed !== 1 && (
                <span data-speed-badge="" className="absolute -bottom-1 -right-1.5 rtl:right-auto rtl:-left-1.5 px-1 rounded-full bg-neon-cyan text-ink text-[10px] font-bold leading-[1.05rem] tabular-nums pointer-events-none">
                  {speedLabel(speed)}
                </span>
              )}
            </button>
            {/* How this screen shows the notes: line by line or moving, with or without the words on them (anyone, for their own screen) */}
            {menuOpen && menuViews !== null && (
              <div className="pop pop-tall fixed inset-x-3 top-[4.25rem] sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:rtl:right-auto sm:rtl:left-0 sm:mt-2.5 p-1.5 z-50 sm:w-(--menu-w) overflow-y-auto" style={{ '--menu-w': `${menuViews}px` } as React.CSSProperties}>
                <HighwayViewPicker onBack={() => setMenuViews(null)} />
              </div>
            )}
            {menuOpen && menuHotkeys && hotkeyActions && (
              <div className="pop pop-tall fixed inset-x-3 top-[4.25rem] sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:rtl:right-auto sm:rtl:left-0 sm:mt-2.5 p-1.5 z-50 sm:w-[22rem] overflow-y-auto">
                <HotkeysPanel onBack={() => setMenuHotkeys(false)} actions={hotkeyActions} controlsSong={controlsSong} />
              </div>
            )}
            {menuOpen && menuViews === null && !menuHotkeys && (
              // (on a phone it spans the width under the capsule, as the microphone's panel does: hung from the gear, in the
              // middle of a narrow screen, its left side left the screen. It scrolls where the screen is shorter than a host's menu)
              <div ref={menuPopRef} className="pop pop-tall fixed inset-x-3 top-[4.25rem] sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:rtl:right-auto sm:rtl:left-0 sm:mt-2.5 p-1.5 z-50 sm:min-w-60 overflow-y-auto">
                {onSpeedChange && (
                  <>
                    <SpeedSlider speed={speed} onChange={onSpeedChange} note={speedNote} />
                    <div className="my-1 h-px bg-white/8" aria-hidden="true" />
                  </>
                )}
                {onKeyChange && (
                  <>
                    <KeySlider songKey={songKey} onChange={onKeyChange} state={keyState} />
                    <div className="my-1 h-px bg-white/8" aria-hidden="true" />
                  </>
                )}
                <HighwayViewRow onOpen={() => setMenuViews(menuPopRef.current?.offsetWidth ?? 240)} />
                <NoteNamesRow />
                {onToggleAutoSkip && (
                  <button
                    onClick={onToggleAutoSkip}
                    title={t('bottom.autoSkipHint')}
                    role="menuitemcheckbox"
                    aria-checked={!!autoSkip}
                    className={`menu-item ${autoSkip ? 'text-neon-green hover:text-neon-green' : ''}`}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">
                      <polygon points="13,6 23,12 13,18" />
                      <polygon points="2,6 12,12 2,18" />
                    </svg>
                    {autoSkip ? t('bottom.autoSkipOn') : t('bottom.autoSkipOff')}
                  </button>
                )}
                {/* A video someone would rather not have on the big screen: out of focus here, the song goes on */}
                {onToggleBlurVideo && (
                  <button
                    onClick={onToggleBlurVideo}
                    title={t('bottom.blurVideoHint')}
                    role="menuitemcheckbox"
                    aria-checked={blurVideo}
                    data-blur-video=""
                    className={`menu-item ${blurVideo ? 'text-neon-green hover:text-neon-green' : ''}`}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 2.7l5.66 5.65a8 8 0 1 1-11.32 0z" />
                    </svg>
                    {blurVideo ? t('bottom.blurVideoOn') : t('bottom.blurVideoOff')}
                  </button>
                )}
                {hotkeyActions && <HotkeysRow onOpen={() => setMenuHotkeys(true)} />}
                {canFixTiming && (
                  <button
                    onClick={() => { onFixingTimingChange(!isFixingTiming); setMenuOpen(false); }}
                    className={`menu-item ${isFixingTiming ? 'text-neon-purple hover:text-neon-purple' : ''}`}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <circle cx="12" cy="12" r="10" />
                      <polyline points="12 6 12 12 16 14" />
                    </svg>
                    {t('gap.fixTiming')}
                  </button>
                )}
                {hasSong && (
                  <button
                    onClick={() => { setReportOpen(true); setMenuOpen(false); }}
                    className="menu-item"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M4 22V4a1 1 0 0 1 1-1h11l-2 4 2 4H5" />
                    </svg>
                    {t('report.menu')}
                  </button>
                )}
                <div className="my-1 h-px bg-white/8" aria-hidden="true" />
                <button
                  onClick={() => { setMenuOpen(false); (isHost ? onEndParty : onLeaveParty)?.(); }}
                  className="menu-item text-red-400 hover:text-red-300 hover:bg-red-500/10"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <polyline points="16 17 21 12 16 7" />
                    <line x1="21" y1="12" x2="9" y2="12" />
                  </svg>
                  {isHost ? t('party.endParty') : t('party.leaveParty')}
                </button>
              </div>
            )}
          </div>

          {/* The second screen: its name where the bar has room for it. Not on phones, tablets and TVs (canPopOut) */}
          {onSecondScreen && (
            <div className="relative">
              <button
                type="button"
                data-pop-out=""
                onClick={onSecondScreen}
                title={queuePoppedOut ? t('queue.poppedOut') : t('queue.popOutHint')}
                aria-label={t('desk.title')}
                className={`btn btn-sm h-9 px-2.5 lg:px-3 gap-1.5 ${queuePoppedOut ? 'bg-white/20 text-white' : 'text-white/85 hover:bg-white/[0.13] hover:text-white'}`}
              >
                <PopOutIcon size={16} className="flex-shrink-0" />
                <span className="hidden lg:inline whitespace-nowrap">{t('desk.title')}</span>
              </button>
              {secondScreenBlocked && !micPanelOpen && !cameraPanelOpen && !menuOpen && !queueOpen && (
                <div role="alert" data-pop-out-blocked="" className="pop absolute top-full right-0 rtl:right-auto rtl:left-0 mt-2.5 w-72 p-4 z-50 text-sm">
                  <p className="text-white/85 leading-snug">{t('queue.popOutBlocked')}</p>
                  <div className="mt-3 flex justify-end">
                    <button type="button" onClick={onDismissSecondScreenBlocked} className="btn btn-sm btn-primary">
                      {t('volume.gotIt')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {onToggleQueue && <span className="capsule-divider" aria-hidden="true" />}
          </div>
          </div>

          {/* Queue + similar songs drawer; while the queue has a window of
              its own, the button brings that window to the front */}
          {onToggleQueue && (
            <button
              type="button"
              data-queue-toggle
              onClick={onToggleQueue}
              title={queuePoppedOut ? t('queue.poppedOut') : t('queue.title')}
              aria-expanded={queuePoppedOut ? undefined : !!queueOpen}
              className={`ui-queue btn btn-sm relative min-w-0 h-9 px-3 gap-1.5 ${queueOpen ? 'fill-hot' : 'bg-white/12 text-white hover:bg-white/20'}`}
            >
              {/* (the icon, the count and the ring keep their size: only an "Up next" gives way) */}
              {queuePoppedOut ? <PopOutIcon size={15} className="flex-shrink-0" /> : (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-shrink-0">
                  <line x1="8" y1="6" x2="21" y2="6" />
                  <line x1="8" y1="12" x2="21" y2="12" />
                  <line x1="8" y1="18" x2="21" y2="18" />
                  <line x1="3" y1="6" x2="3.01" y2="6" />
                  <line x1="3" y1="12" x2="3.01" y2="12" />
                  <line x1="3" y1="18" x2="3.01" y2="18" />
                </svg>
              )}
              {/* the word goes while the controls are away, and for "Up next" (index.css, .ui-queue-label) */}
              <span className="ui-queue-label"><span>{t('queue.title')}</span></span>
              {queueCount > 0 && (
                <span className="flex-shrink-0 min-w-[1.125rem] h-[1.125rem] px-1 rounded-full bg-neon-magenta text-[10px] font-bold text-white leading-[1.125rem] text-center tabular-nums">{queueCount}</span>
              )}
              {/* songs of the queue still being charted, and a word when one is ready */}
              <QueueChartBadge />
              {live && <QueueUpNext store={live} endAt={upNextEnd} song={upNextSong} />}
            </button>
          )}

          {/* Phones: a share button for the party's card */}
          {urls && (
            <div className={`sm:hidden relative flex-shrink-0 ${queueCount > 0 && onToggleQueue ? FADE : ''}`} ref={qrPhoneRef} data-tour="party">
              <button
                onClick={() => setQrOpen(p => !p)}
                aria-expanded={qrOpen}
                className="btn-icon"
                title={joiningOpen ? t('bottom.partyCode') : t('party.joiningClosed')}
              >
                {joiningOpen ? (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
                    <polyline points="16 6 12 2 8 6" />
                    <line x1="12" y1="2" x2="12" y2="15" />
                  </svg>
                ) : <LockIcon size={18} strokeWidth={1.8} />}
              </button>
              {qrOpen && qrCard(true)}
            </div>
          )}
        </div>

        {/* sm up: the party's QR code (big enough to scan across the room) and
            code, a card of their own that stays at full size; a click opens the
            party's door (people, co-hosts, the link) */}
        {urls && (
          <div data-ui-keep="" data-qr-card="" className="hidden sm:block relative flex-shrink-0 pointer-events-auto" ref={qrRef} data-tour="party">
            <button
              type="button"
              onClick={() => setQrOpen(p => !p)}
              title={joiningOpen ? t('bottom.partyCode') : t('party.joiningClosed')}
              aria-expanded={qrOpen}
              className="flex flex-col items-center gap-1.5 p-2 pb-1.5 rounded-2xl bg-[rgba(30,24,62,0.88)] border border-white/[0.13] shadow-[0_10px_30px_-12px_rgba(0,0,0,0.7)] cursor-pointer transition-colors hover:border-white/35 aria-expanded:border-white/35"
            >
              <span className="relative block bg-white rounded-lg p-1.5">
                <QrCode value={urls.qr} size={116} className={`block w-(--party-qr) h-(--party-qr) ${joiningOpen ? '' : 'opacity-20'}`} />
                {/* joining closed: the code says so before anyone scans it */}
                {!joiningOpen && <span className="absolute inset-0 grid place-items-center text-ink"><LockIcon size={32} strokeWidth={2.4} /></span>}
              </span>
              <span className="ps-[0.2em] text-neon-cyan font-mono font-semibold text-lg short:text-sm leading-none tracking-[0.2em]">{partyId}</span>
            </button>
            {qrOpen && qrCard(false)}
          </div>
        )}
        </div>
      </div>

      {/* GapCorrector popover — rendered outside the flex so it doesn't affect layout.
          Only mounts when timing correction is active. */}
      {isFixingTiming && canFixTiming && (
        <div className="pointer-events-auto">
          <GapCorrector songId={songId!} gapData={gapData} onClose={() => onFixingTimingChange(false)} />
        </div>
      )}
      {reportOpen && hasSong && (
        <div className="pointer-events-auto">
          <ReportSongDialog songId={songId} isOpen={reportOpen} onClose={() => setReportOpen(false)} getContext={getReportContext} />
        </div>
      )}
    </nav>
  );
};

interface MiddleSliderProps {
  icon: React.ReactNode;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** the value it rests at */
  middle: number;
  /** a value in words, and the resting one */
  text: (value: number) => string;
  middleText: string;
  resetTitle: string;
  onChange: (value: number) => void;
  disabled?: boolean;
  note?: string | null;
}

/**
 * A slider that rests in the middle (a mark under it), left to right in every language. Its value, when another,
 * takes it back there.
 */
const MiddleSlider = ({ icon, label, value, min, max, step, middle, text, middleText, resetTitle, onChange, disabled = false, note }: MiddleSliderProps) => {
  const id = useId();
  const moved = value !== middle;
  return (
    <>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span id={id} className={`flex items-center gap-2.5 ${disabled ? 'text-white/45' : 'text-white/85'}`}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {icon}
          </svg>
          {label}
        </span>
        {moved ? (
          <button type="button" onClick={() => onChange(middle)} title={resetTitle} className="text-xs font-semibold text-neon-cyan tabular-nums hover:text-white">
            {text(value)}
          </button>
        ) : (
          <span className="text-xs text-white/45 tabular-nums">{middleText}</span>
        )}
      </div>
      <input
        type="range" min={min} max={max} step={step} value={value}
        onChange={e => onChange(Number(e.target.value))}
        disabled={disabled}
        dir="ltr"
        aria-labelledby={id}
        aria-valuetext={moved ? text(value) : middleText}
        className="range mt-1.5 disabled:opacity-40"
        style={{ '--v': `${(value - min) / (max - min) * 100}%`, '--accent': 'var(--color-neon-cyan)' }}
      />
      <div dir="ltr" aria-hidden="true" className="flex justify-center -mt-0.5">
        <span className={`w-1 h-1 rounded-full ${moved || disabled ? 'bg-white/30' : 'bg-white'}`} />
      </div>
      {note && <p className="mt-1.5 text-xs text-white/45 leading-snug max-w-56">{note}</p>}
    </>
  );
};

/** The song's speed, for the whole party: half to one and a half times, in steps of 0.05 */
export const SpeedSlider = ({ speed, onChange, note }: { speed: number; onChange: (speed: number) => void; note: boolean }) => {
  const { t } = useTranslation();
  return (
    <div className="px-3 pt-2 pb-2.5" data-speed="">
      <MiddleSlider
        icon={<><path d="M12 14l4-4" /><path d="M3.34 19a10 10 0 1 1 17.32 0" /></>}
        label={t('bottom.speed')}
        value={speed} min={SPEED_MIN} max={SPEED_MAX} step={SPEED_STEP} middle={1}
        text={speedLabel} middleText={t('bottom.speedNormal')} resetTitle={t('bottom.speedReset')}
        onChange={onChange}
        note={note ? t('bottom.speedNote') : null}
      />
    </div>
  );
};

/**
 * The song's key, for the whole party: up to half an octave down or up in
 * semitones ("+2", as on a karaoke machine), the recording's own in the
 * middle. A song whose sound cannot be moved shows the slider at rest and
 * says why.
 */
export const KeySlider = ({ songKey, onChange, state }: { songKey: number; onChange: (key: number) => void; state: KeyState }) => {
  const { t } = useTranslation();
  return (
    <div className="px-3 pt-2 pb-2.5" data-key="">
      <MiddleSlider
        icon={<><path d="M9 18V5l11-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" /></>}
        label={t('bottom.key')}
        value={clampKey(songKey)} min={KEY_MIN} max={KEY_MAX} step={1} middle={0}
        text={keyLabel} middleText={t('bottom.keyOriginal')} resetTitle={t('bottom.keyReset')}
        onChange={onChange}
        disabled={state !== 'ready'}
        note={state === 'failed' ? t('bottom.keyFailed') : state === 'noStems' ? t('bottom.keyNoStems') : null}
      />
    </div>
  );
};

// Memoised: the party page re-renders on queue, score and player messages,
// and the bar only needs to when one of its own props changes
export default React.memo(PartyBar);
