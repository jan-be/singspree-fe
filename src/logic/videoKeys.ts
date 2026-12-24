import { inTvApp } from './tvApp';
import { actionFor, hasKeyboard, loadHotkeys, takesKeys, type Hotkeys } from './hotkeys';

/**
 * The keys every video player has, on the party page: Space or K for play /
 * pause, J and L for 10 seconds back and ahead, the left and right arrows for
 * 5, up and down for the volume, M for mute, F for fullscreen, T for the
 * stage as wide as the window, Home for the song's start.
 *
 * They are fixed, unlike the hotkeys (hotkeys.ts); a hotkey someone put on
 * one of the letters comes first.
 *
 * The arrows also move the focus around the page (spatialNav.ts). That goes
 * on where the focus came from the keys (Tab, or the arrows themselves), in
 * an open dialog, and on a TV, whose remote has nothing else. A control
 * that was clicked keeps the focus too, but nobody is on their way through
 * the page then: the keys are the video's.
 */

export const VIDEO_ACTIONS = ['toggle', 'back10', 'ahead10', 'back5', 'ahead5', 'volumeUp', 'volumeDown', 'mute', 'fullscreen', 'wide', 'start'] as const;
export type VideoAction = typeof VIDEO_ACTIONS[number];

/** Seconds each moves the song */
export const VIDEO_SEEK_STEP: Partial<Record<VideoAction, number>> = { back10: -10, ahead10: 10, back5: -5, ahead5: 5 };
/** How far one press moves the volume, of 100 */
export const VOLUME_STEP = 5;
/** Held down, the seeks go on, but not at the keyboard's own pace (ms) */
export const SEEK_REPEAT_MS = 200;

const LETTERS: Partial<Record<string, VideoAction>> = { k: 'toggle', j: 'back10', l: 'ahead10', m: 'mute', f: 'fullscreen', t: 'wide' };
const PLACES: Partial<Record<string, VideoAction>> = {
  Space: 'toggle', ArrowLeft: 'back5', ArrowRight: 'ahead5', ArrowUp: 'volumeUp', ArrowDown: 'volumeDown', Home: 'start',
};
const REPEATS = new Set<VideoAction>(['back10', 'ahead10', 'back5', 'ahead5', 'volumeUp', 'volumeDown']);

type KeyPress = Pick<KeyboardEvent, 'code' | 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>;

/** What a press asks of the video, or null. A letter is the layout's own; where that has no Latin ones, the place's */
export function videoActionFor(e: KeyPress): VideoAction | null {
  if (e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return null;
  const letter = /^[a-z]$/i.test(e.key) ? e.key : /^Key([A-Z])$/.exec(e.code)?.[1];
  return (letter ? LETTERS[letter.toLowerCase()] : PLACES[e.code]) ?? null;
}

/** Whether a hotkey of this browser's sits on a letter, which then is not the video's */
export const takenByHotkey = (keys: Hotkeys, letter: string) => Object.values(keys).some(k => (
  k.label === letter && !k.ctrl && !k.alt && !k.shift && !k.meta
));

const TV = /\bTV\b|Silk|AFT[A-Z]|GoogleTV|SmartTV|SMART-TV|BRAVIA|Chromecast|CrKey/i;
/** A TV's browser may report a mouse (its pointer), but its arrows are the remote's */
export const hasVideoKeys = (ua: string = navigator.userAgent) => hasKeyboard() && !inTvApp(ua) && !TV.test(ua);

/** Whether the key belongs to whatever has the focus, not to the video */
function pageNeeds(e: KeyboardEvent, focusFromKeys: boolean): boolean {
  if (takesKeys(e.target)) return true;
  if ([...document.querySelectorAll('[aria-modal="true"], dialog[open]')].some(d => d.getClientRects().length > 0)) return true;
  const el = document.activeElement;
  const place = PLACES[e.code];
  if (!place || !el || el === document.body) return false; // (a letter does nothing on a button)
  if (focusFromKeys) return true;
  // A slider that was just dragged goes on with left and right
  return place !== 'toggle' && !place.startsWith('volume') && el.matches('input[type="range"], [role="slider"]');
}

/**
 * Has `run` do what a key asks of the video. It answers whether it did: a key
 * it has no use for (a guest's J and L, up and down with the video scrolled
 * away) stays the page's. Returns the way to stop listening.
 */
export function listenForVideoKeys(run: (action: VideoAction) => boolean): () => void {
  let used: string | null = null;
  let soughtAt = -Infinity;
  // How the focus came to where it is. (:focus-visible says so only until the next key: Chrome then takes a
  // clicked button for one the keys reached)
  let focusFromKeys = false;
  let lastWasKey = false;
  const onPointer = () => { lastWasKey = false; focusFromKeys = false; };
  const onAnyKey = () => { lastWasKey = true; };
  const onFocus = () => { focusFromKeys = lastWasKey; };
  const onDown = (e: KeyboardEvent) => {
    used = null;
    if (e.defaultPrevented || e.isComposing) return;
    const action = videoActionFor(e);
    if (!action || actionFor(loadHotkeys(), { code: e.code, key: e.key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }) || pageNeeds(e, focusFromKeys)) return;
    if (e.repeat) {
      const waits = !REPEATS.has(action) || (VIDEO_SEEK_STEP[action] && performance.now() - soughtAt < SEEK_REPEAT_MS);
      if (waits) { e.preventDefault(); used = e.code; return; }
    }
    if (!run(action)) return;
    if (VIDEO_SEEK_STEP[action]) soughtAt = performance.now();
    used = e.code;
    e.preventDefault(); // (no scrolling, and spatialNav.ts, on the window, leaves it alone)
  };
  // Firefox presses a focused button as Space comes up, whatever became of its way down
  const onUp = (e: KeyboardEvent) => { if (e.code === used) { e.preventDefault(); used = null; } };
  document.addEventListener('pointerdown', onPointer, true);
  document.addEventListener('keydown', onAnyKey, true);
  document.addEventListener('focusin', onFocus);
  document.addEventListener('keydown', onDown);
  document.addEventListener('keyup', onUp);
  return () => {
    document.removeEventListener('pointerdown', onPointer, true);
    document.removeEventListener('keydown', onAnyKey, true);
    document.removeEventListener('focusin', onFocus);
    document.removeEventListener('keydown', onDown);
    document.removeEventListener('keyup', onUp);
  };
}
