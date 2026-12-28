import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import SongTimeline, { type SongTimelineProps } from './SongTimeline';
import Dropdown from './Dropdown';
import { TranslateIcon } from './Icons';
import { languageNames, supportedLanguages } from '../i18n/i18n';
import { fullscreenSupported, isFullscreen, toggleFullscreen } from '../logic/fullscreen';
import { storeTranslationLang, translatable, useTranslationLang } from '../logic/lyricsTranslation';

export interface StageControlsProps extends Omit<SongTimelineProps, 'timeRef' | 'className'> {
  /** whether the song plays (the play / pause button's icon) */
  playing: boolean;
  /** play / pause: the host, or a co-host through the host's page (joiners get no button) */
  onTogglePlay?: () => void;
  /** the watch page: whether the stage fills the window, and the button that switches (none: no button) */
  wide?: boolean;
  onToggleWide?: () => void;
  /** the song has a duet version: whether both its parts are on, and the switch (the host's and co-hosts'; none: no such box) */
  duet?: boolean;
  onToggleDuet?: () => void;
  /** what the song is sung in, where its lyrics can be translated (logic/lyricsTranslation.ts); none: no such button */
  lyricsLanguage?: string | null;
  /** how the translation stands. `waiting`: the first line is on its way; `away`: not to be had now; `off`: none wanted, or the song is in that language already */
  translation?: 'off' | 'waiting' | 'on' | 'away';
}

const NAMES: Record<string, string | undefined> = languageNames;
const OFF = 'off';

/**
 * The bottom of the singing page, under the lyrics, like a video player's:
 * the song's progress bar across the page, under it play / pause and the time
 * on the left, the lyrics' translation (where a player has its subtitles),
 * the duet's box and fullscreen on the right. While nobody touches the page
 * (useIdleControls) the buttons fade away and the bar, as wide as before,
 * gets slim and moves to the very bottom (index.css, `.ui-bar`).
 */
const StageControls = ({ playing, onTogglePlay, wide = false, onToggleWide, duet = false, onToggleDuet, lyricsLanguage, translation = 'off', ...timeline }: StageControlsProps) => {
  const { t, i18n } = useTranslation();
  const lang = useTranslationLang();
  // Off, the page's language, the others; not the song's own, unless it is what was picked before
  const page = i18n.resolvedLanguage;
  const languages = useMemo(() => [
    { value: OFF, label: t('party.translationOff') },
    ...[...supportedLanguages].sort((a, b) => Number(b === page) - Number(a === page))
      .filter(l => l === lang || translatable(lyricsLanguage, l)).map(l => ({ value: l, label: NAMES[l] ?? l })),
  ], [t, page, lang, lyricsLanguage]);
  const timeRef = useRef<HTMLSpanElement>(null);

  // Browser fullscreen: only hides the browser and OS chrome, the page keeps
  // its layout (with a little more room). Hidden where the API is missing (iOS)
  // and in the TV app (full screen already). Same toggle as the stage's
  // double click, so the icon and the gesture never disagree.
  const [supported] = useState(fullscreenSupported);
  const [inFullscreen, setInFullscreen] = useState(isFullscreen);
  useEffect(() => {
    const onChange = () => setInFullscreen(isFullscreen());
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
    };
  }, []);

  return (
    <div
      // Over the stage's bottom padding (PartyPage), whose room the lyrics take while the controls are away:
      // only the bar and the buttons take the pointer, the rest is the stage's. (No text selection here: a
      // drag along the bar that started on a selection dragged the selection instead)
      className="absolute inset-x-0 bottom-0 z-20 pb-[env(safe-area-inset-bottom)] select-none pointer-events-none"
    >
      {/* (left to right in every language, as a player's controls are) */}
      <div dir="ltr" className="relative mx-4 h-[3.25rem]">
        {/* The progress bar: across the page above the buttons, or, the controls away, slim at the very bottom.
            A compositor layer of its own: the cursor moves every few frames */}
        <div data-ui-keep="" className="ui-bar absolute inset-x-0 bottom-10 will-change-transform pointer-events-auto">
          <SongTimeline {...timeline} timeRef={timeRef} className="ui-bar-track" />
        </div>

        <div data-ui-keep="" className="ui-fade [--ui-idle-transform:translateY(0.5rem)] absolute inset-x-0 bottom-0 -mx-1.5 h-10 flex items-center gap-1 pointer-events-auto">
          {onTogglePlay && (
            <button
              type="button"
              onClick={onTogglePlay}
              title={playing ? t('bottom.pause') : t('bottom.play')}
              aria-label={playing ? t('bottom.pause') : t('bottom.play')}
              className="btn-icon"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                {playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8.5 5.5v13l10-6.5z" />}
              </svg>
            </button>
          )}
          {/* "1:05 / 3:20", written by the timeline as the song moves (or a drag) */}
          <span ref={timeRef} className={`${onTogglePlay ? 'ps-1' : 'ps-1.5'} text-[13px] font-medium tabular-nums text-white/85 whitespace-nowrap`} />
          <span className="flex-1" />
          {lyricsLanguage && (
            <span className="contents" data-translation={translation}>
              <Dropdown
                value={lang ?? OFF}
                options={languages}
                onChange={l => storeTranslationLang(l === OFF ? null : l)}
                label={t('party.translation')}
                title={translation === 'away' ? t('party.translationAway') : t('party.translationHint')}
                align="end"
                className="btn-icon inline-flex items-center w-auto px-2.5 gap-1.5 text-[13px] font-medium"
              >
                {() => (
                  <>
                    <TranslateIcon size={18} strokeWidth={1.8} className={translation === 'off' ? undefined : translation === 'away' ? 'text-white/40' : `text-[#ff7ade] ${translation === 'waiting' ? 'animate-pulse' : ''}`} />
                    <span className="hidden sm:inline">{translation === 'off' ? t('party.translation') : NAMES[lang ?? '']}</span>
                  </>
                )}
              </Dropdown>
            </span>
          )}
          {/* (a button, not an input: Space stays the player's play / pause after a click, logic/hotkeys.ts) */}
          {onToggleDuet && (
            <button
              type="button"
              role="checkbox"
              aria-checked={duet}
              onClick={onToggleDuet}
              title={duet ? t('party.switchSolo') : t('party.switchDuet')}
              data-duet=""
              className="btn-icon inline-flex items-center w-auto min-w-0 shrink px-1.5 gap-1.5 text-xs sm:px-2.5 sm:gap-2 sm:text-[13px] font-medium"
            >
              <span className={`flex items-center justify-center shrink-0 w-[18px] h-[18px] rounded-[5px] border-2 transition-colors ${duet ? 'border-transparent bg-origin-border bg-linear-[135deg,var(--hot-from),var(--hot-to)]' : 'border-white/75'}`}>
                {duet && (
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polyline points="4.5 12.5 10 18 19.5 6.5" />
                  </svg>
                )}
              </span>
              <span className="truncate">{t('party.duetOn')}</span>
            </button>
          )}
          {/* The watch page (WatchPage): the stage as wide as the window, or back in its place on the page.
              Not in fullscreen, which is the whole screen either way */}
          {onToggleWide && !inFullscreen && (
            <button
              type="button"
              onClick={onToggleWide}
              title={wide ? t('watch.unwide') : t('watch.wide')}
              aria-label={wide ? t('watch.unwide') : t('watch.wide')}
              aria-pressed={wide}
              data-stage-wide=""
              className="btn-icon aria-pressed:bg-transparent"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                {wide ? <><rect x="3" y="5" width="18" height="14" rx="2" /><rect x="6" y="8" width="8" height="6" rx="1" fill="currentColor" stroke="none" /></> : <rect x="2.5" y="6.5" width="19" height="11" rx="2" />}
              </svg>
            </button>
          )}
          {supported && (
            <button
              type="button"
              onClick={toggleFullscreen}
              title={inFullscreen ? t('bottom.exitFullscreen') : t('bottom.enterFullscreen')}
              aria-label={inFullscreen ? t('bottom.exitFullscreen') : t('bottom.enterFullscreen')}
              className="btn-icon"
            >
              {inFullscreen ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="4 14 10 14 10 20" />
                  <polyline points="20 10 14 10 14 4" />
                  <line x1="10" y1="14" x2="3" y2="21" />
                  <line x1="21" y1="3" x2="14" y2="10" />
                </svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="15 3 21 3 21 9" />
                  <polyline points="9 21 3 21 3 15" />
                  <line x1="21" y1="3" x2="14" y2="10" />
                  <line x1="3" y1="21" x2="10" y2="14" />
                </svg>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

// Memoised: the party page re-renders on queue, score and player messages
export default React.memo(StageControls);
