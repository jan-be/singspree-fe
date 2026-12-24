import { useSyncExternalStore } from "react";
import type { QueueSong } from "../components/QueueAddSong";

/**
 * A song on its way from a list of songs (the search's results, the songs that
 * fit the party) into the queue, dragged with the mouse (issue #10): the list's
 * row says which song when the drag starts (startSongDrag), the queue's rows
 * show where it would land and take it when it is let go (draggedSong, in
 * DragReorder). A drag's own data cannot be read while it is still over a row,
 * so the song waits here.
 */
export interface DraggedSong {
  song: QueueSong;
  /** how it was found, for the statistics (queue-search | queue-similar) */
  source: string;
  searchId?: string | null;
}

let current: DraggedSong | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach(fn => fn());

export function startSongDrag(dragged: DraggedSong) {
  current = dragged;
  // (after the drag has begun: a page that changes under the pointer in dragstart loses the drag in Chrome)
  setTimeout(tell, 0);
}

export function endSongDrag() {
  if (!current) return;
  current = null;
  setTimeout(tell, 0);
}

export const draggedSong = () => current;

const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
// (told a moment after it changes, see startSongDrag: what the pages show lags the drag by a tick)
let shown = false;
listeners.add(() => { shown = current !== null; });

/** Is a song being dragged towards the queue right now? */
export const useSongDragging = () => useSyncExternalStore(subscribe, () => shown, () => false);
