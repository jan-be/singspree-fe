import { inTvApp } from './tvApp';

/**
 * How a song's page is laid out (components/WatchPage.tsx):
 *   'wide'    the stage as a player beside the queue and the songs to sing
 *             next, with the song's likes and comments under it;
 *   'column'  the player on top and all of that under it: a phone held
 *             upright, a narrow window;
 *   null      the stage is the whole screen, as it always was: a phone on its
 *             side (the player would leave room for nothing else).
 *
 * Our apps are laid out like any browser of their screen (the Android app is
 * one). The Fire TV app is 'wide' whatever its window says, and starts with
 * the stage filling the screen (PartyPage): a TV is there for the stage, and
 * the page with the comments is one button away.
 */
export type WatchLayout = 'wide' | 'column';

/** Two columns from here on (Tailwind's lg) */
export const WATCH_WIDE = 1024;
/** A screen on its side needs this height for a player with something under it */
export const WATCH_TALL = 540;

export interface WatchScreen {
  /** the window, in CSS pixels */
  width: number;
  height: number;
  /** the device lies on its side (the device, not the window: see deviceLandscape) */
  landscape: boolean;
  /** the Fire TV app (logic/tvApp.ts): its window is 960 px wide on every TV (drawn at twice the density) */
  tv?: boolean;
}

export function watchLayoutOf({ width, height, landscape, tv = false }: WatchScreen): WatchLayout | null {
  if (tv || width >= WATCH_WIDE) return 'wide';
  if (landscape && height < WATCH_TALL) return null;
  return 'column';
}

/**
 * Whether the device lies on its side. Asked of the device and not of the
 * window's shape: on older Android browsers an open keyboard shrinks the
 * window to a wide strip, and a phone held upright must not count as lying
 * down while someone types a comment.
 */
export function deviceLandscape(w: Pick<Window, 'innerWidth' | 'innerHeight'> & { screen?: { orientation?: { type?: string } }; orientation?: number } = window): boolean {
  const type = w.screen?.orientation?.type;
  if (type) return type.startsWith('landscape');
  if (typeof w.orientation === 'number') return Math.abs(w.orientation) === 90; // (iOS before 16.4)
  return w.innerWidth > w.innerHeight;
}

export const watchLayoutNow = (): WatchLayout | null => watchLayoutOf({
  width: window.innerWidth, height: window.innerHeight, landscape: deviceLandscape(), tv: inTvApp(),
});
