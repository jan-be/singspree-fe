import { useLayoutEffect, useRef } from 'react';

/**
 * Where the entry page was: the grid's card at the window's top (its
 * `data-song-id`) and how far down the window it stood; the scroll height
 * for when that card is gone.
 */
interface Spot { key: string; songId: string | null; top: number; y: number }

/** The entry page's, kept while the tab lives */
let kept: Spot | null = null;

/** What ends the holding: the visitor moves the page themselves */
const INPUT = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

const cards = () => Array.from(document.querySelectorAll<HTMLElement>('[data-song-id]'));

/** The page's place now, null at its top */
function spotNow(key: string): Spot | null {
  const y = window.scrollY;
  if (y <= 0) return null;
  for (const card of cards()) {
    const box = card.getBoundingClientRect();
    if (box.bottom > 0) return { key, songId: card.dataset.songId ?? null, top: box.top, y };
  }
  return { key, songId: null, top: 0, y };
}

/**
 * Puts the spot's card back where it stood and keeps it there while the rows
 * above it arrive (they come after the grid), until the visitor scrolls, taps
 * or types, or for 5 s.
 */
function hold(s: Spot) {
  let card: HTMLElement | undefined;
  const target = () => {
    if (!card?.isConnected) card = cards().find(c => c.dataset.songId === s.songId);
    return card ? window.scrollY + card.getBoundingClientRect().top - s.top : s.y;
  };
  const place = () => {
    const to = target();
    if (Math.abs(to - window.scrollY) >= 1) window.scrollTo(0, to);
  };
  place();
  let on = true;
  // (after layout, before paint: a row arriving above never shows the cards jump)
  const resized = new ResizeObserver(place);
  resized.observe(document.body);
  const stop = () => {
    if (!on) return;
    on = false;
    resized.disconnect();
    clearTimeout(timer);
    for (const type of INPUT) window.removeEventListener(type, stop, true);
  };
  const timer = setTimeout(stop, 5_000);
  for (const type of INPUT) window.addEventListener(type, stop, { capture: true, passive: true });
  // (still held and the card where it was: the spot as it came, not a measure of a page still arriving)
  return { kept: () => on && Math.abs(target() - window.scrollY) < 2, stop };
}

/**
 * The entry page's place in its list, kept while the tab lives: someone who
 * goes into a song (or anywhere else) and comes back to the same list (the
 * logo, the party's menu button, Back) is where they left it. Any other way
 * in starts at the top: the router leaves the window's scroll as the page
 * before had it.
 *
 * Kept as the card at the window's top rather than a scroll height: the grid
 * comes back at once (useSongPages' `keep`), the rows above it (For you, the
 * season's songs, a notice) only later, and the card is held in its place
 * while they come.
 *
 * `key`: the page and its search (read when the page is left); `top`: start
 * at the top anyway (the party page sent a notice, which sits there).
 */
export function useKeptSpot(key: string, top: boolean) {
  const keyRef = useRef(key);
  useLayoutEffect(() => { keyRef.current = key; });
  useLayoutEffect(() => {
    const s = !top && kept?.key === keyRef.current ? kept : null;
    const h = s ? hold(s) : null;
    if (!s) window.scrollTo(0, 0);
    // (the page is still there while this runs: its cards are measured on the way out)
    return () => {
      kept = h?.kept() ? s : spotNow(keyRef.current);
      h?.stop();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
