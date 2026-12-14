/**
 * How this screen shows the note highway (MusicBars), picked in the party's
 * settings menu (HighwayViewPicker) and kept by this browser:
 *
 *   lines   a line at a time: the line's notes stand still across the whole
 *           width and the cursor runs through them, left to right
 *           (highwayWindow.ts). What the highway always was, and the default.
 *   scroll  the cursor stands still and the notes move: in from the right,
 *           past the cursor as they are sung, out on the left, at one speed
 *           for the whole song (highwayScroll.ts)
 *   lyrics  as scroll, with every syllable written on its note
 *
 * A choice for the screen, not the party: a TV across the room and the phone
 * in a singer's hand need not show it the same way.
 */
import { useSyncExternalStore } from 'react';
import { settingChanged } from './settingsUse';

export const HIGHWAY_VIEWS = ['lines', 'scroll', 'lyrics'] as const;
export type HighwayView = typeof HIGHWAY_VIEWS[number];
export const DEFAULT_HIGHWAY_VIEW: HighwayView = 'lines';

const KEY = 'singspree_highway_view';

export const isHighwayView = (v: unknown): v is HighwayView => HIGHWAY_VIEWS.some(view => view === v);

// Read once, then kept here: the highway asks on every mount, the picker on every render
let chosen: HighwayView | null = null;
const listeners = new Set<() => void>();

/** The view picked on this browser, else the default. */
export const loadHighwayView = (): HighwayView => {
  if (chosen === null) {
    try {
      const stored = localStorage.getItem(KEY);
      chosen = isHighwayView(stored) ? stored : DEFAULT_HIGHWAY_VIEW;
    } catch { chosen = DEFAULT_HIGHWAY_VIEW; }
  }
  return chosen;
};

/** Pick a view: the highway on this page follows at once. */
export const storeHighwayView = (view: HighwayView) => {
  const from = loadHighwayView();
  if (view === from) return;
  settingChanged('highway', view, from); // (who switches, and to what: the admin page's Features tab)
  chosen = view;
  try {
    if (view === DEFAULT_HIGHWAY_VIEW) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, view);
  } catch { /* the choice still holds for this page */ }
  for (const heard of [...listeners]) heard();
};

const subscribe = (heard: () => void) => {
  listeners.add(heard);
  return () => { listeners.delete(heard); };
};

/** The view picked, new when it is picked anew. */
export const useHighwayView = (): HighwayView => useSyncExternalStore(subscribe, loadHighwayView, () => DEFAULT_HIGHWAY_VIEW);
