/**
 * How this screen shows the note highway (MusicBars), picked in the party's
 * settings menu (HighwayViewPicker) and kept by this browser:
 *
 *   lines   a line at a time: the line's notes stand still across the whole
 *           width and the cursor runs through them, left to right
 *           (highwayWindow.ts). What the highway always was.
 *   scroll  the cursor stands still and the notes move: in from the right,
 *           past the cursor as they are sung, out on the left, at one speed
 *           for the whole song (highwayScroll.ts)
 *   lyrics  as scroll, with every syllable written on its note
 *
 * A choice for the screen, not the party: a TV across the room and the phone
 * in a singer's hand need not show it the same way.
 *
 * `lyrics` is the default since 2026-12-24. Before, it was `lines`, and from 2026-12-15 a trial gave browsers that
 * had picked nothing one of the views by chance, by the browser's own id (givenHighwayView): people sang as long
 * with each of them, and those who chose a view themselves mostly chose `lyrics`. A view picked in the menu is
 * stored and wins, whichever it is. For another trial fill TRIAL and give it a new TRIAL_NAME.
 */
import { useSyncExternalStore } from 'react';
import { getGuestId } from './sessionId';
import { settingChanged } from './settingsUse';

export const HIGHWAY_VIEWS = ['lines', 'scroll', 'lyrics'] as const;
export type HighwayView = typeof HIGHWAY_VIEWS[number];
export const DEFAULT_HIGHWAY_VIEW: HighwayView = 'lyrics';

const KEY = 'singspree_highway_view';

export const isHighwayView = (v: unknown): v is HighwayView => HIGHWAY_VIEWS.some(view => view === v);

/** The views given by chance, each to this many of a hundred browsers that have picked nothing. Empty: no trial. */
export const TRIAL: readonly (readonly [HighwayView, number])[] = [];
/** What each view gets of a hundred in all (the admin page says so) */
export const trialShares = (trial = TRIAL): [HighwayView, number][] =>
  HIGHWAY_VIEWS.map((view): [HighwayView, number] => [view, trial.reduce((sum, [v, share]) => v === view ? sum + share : sum, 0)])
    .filter(([, share]) => share > 0);
const TRIAL_NAME = 'highway-1215'; // (a later trial under another name deals the browsers anew)

/** The view a browser with this id has while it has picked none: the same for the same id, every time. */
export function givenHighwayView(browserId: string, trial = TRIAL): HighwayView {
  // FNV-1a over the trial's name and the id: an even spread whatever an id looks like
  const text = `${TRIAL_NAME}:${browserId}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  let slot = (hash >>> 0) % 100;
  for (const [view, share] of trial) {
    if (slot < share) return view;
    slot -= share;
  }
  return DEFAULT_HIGHWAY_VIEW;
}

// Read once, then kept here: the highway asks on every mount, the picker on every render
let chosen: HighwayView | null = null;
const listeners = new Set<() => void>();

/** The view picked on this browser, else the one it is given (the trial above; for most the default). */
export const loadHighwayView = (): HighwayView => {
  if (chosen === null) {
    let stored: string | null = null;
    try { stored = localStorage.getItem(KEY); } catch { /* no storage: nothing picked */ }
    chosen = isHighwayView(stored) ? stored : givenHighwayView(getGuestId());
  }
  return chosen;
};

/** Pick a view: the highway on this page follows at once. */
export const storeHighwayView = (view: HighwayView) => {
  const from = loadHighwayView();
  if (view === from) return;
  settingChanged('highway', view, from); // (who switches, and to what: the admin page's Features tab)
  chosen = view;
  // (the default is stored too: a browser given another view by chance stays with what it picked)
  try { localStorage.setItem(KEY, view); } catch { /* the choice still holds for this page */ }
  for (const heard of [...listeners]) heard();
};

const subscribe = (heard: () => void) => {
  listeners.add(heard);
  return () => { listeners.delete(heard); };
};

/** The view picked, new when it is picked anew. */
export const useHighwayView = (): HighwayView => useSyncExternalStore(subscribe, loadHighwayView, () => DEFAULT_HIGHWAY_VIEW);
