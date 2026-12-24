import React, { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { draggedSong, endSongDrag } from "../logic/songDrag";

/**
 * Where a row dragged from `from` lands when it is let go over row `over`: in
 * that row's upper half before it, in its lower half (`after`) behind it. The
 * index it has once it is taken out of the list and put back in (what
 * onReorder takes), or null where that is the place it already has.
 *
 * (Let go on a row, it used to take that row's index whichever way it came.
 * Dragged down, that put it behind the row whose upper edge showed the line:
 * the first of three songs dragged between the other two ended up last.)
 */
export function dropIndex(from: number, over: number, after: boolean): number | null {
  const slot = over + (after ? 1 : 0);      // the gap it goes into, counted with the row still in its old place
  const to = slot > from ? slot - 1 : slot; // (taking it out moves the gaps behind it up by one)
  return to === from ? null : to;
}

/** Whether a drag at height `clientY` is in the lower half of the row */
const inLowerHalf = (e: React.DragEvent<HTMLElement>) => {
  const box = e.currentTarget.getBoundingClientRect();
  return e.clientY > box.top + box.height / 2;
};

/**
 * Reordering a list by dragging its rows (the queue, a playlist): with a mouse
 * the row is dragged where it should go; on a touch screen a swipe up or down
 * moves it one place. `itemProps(index)` goes on each row (spread it on the
 * <li>), `dragOverClass(index)` is the mark of the row a drag is over: a line
 * on the edge the row will land at (nothing on any other row).
 * `handleOnly`: in a list that scrolls (a playlist), only a swipe that starts
 * on the row's handle (DragHandle) moves it; elsewhere the swipe scrolls.
 * `onInsert(slot)`: the list also takes a song dragged in from another list
 * (logic/songDrag.ts: a search result into the queue): the same line shows
 * where it would land, `slot` is the place it gets (0: first; count: last).
 * `zoneProps(slot)` is for what is no row (the empty list, the space under
 * its last row), `zoneOver` whether the drag is over that.
 */
export function useDragReorder(count: number, onReorder?: (fromIndex: number, toIndex: number) => void, { handleOnly = false, onInsert }: { handleOnly?: boolean; onInsert?: (slot: number) => void } = {}) {
  const dragIndexRef = useRef<number | null>(null);
  const [dragOver, setDragOver] = useState<{ index: number; after: boolean } | null>(null);
  const [zoneOver, setZoneOver] = useState(false);
  const takes = () => !!onInsert && draggedSong() !== null;
  const zoneProps = (slot: number) => (onInsert ? {
    onDragOver: (e: React.DragEvent<HTMLElement>) => {
      if (!takes()) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setZoneOver(true);
    },
    onDragLeave: () => setZoneOver(false),
    onDrop: (e: React.DragEvent<HTMLElement>) => {
      setZoneOver(false);
      if (!takes()) return;
      e.preventDefault();
      onInsert(slot);
      endSongDrag();
    },
  } : {});
  const touchStartRef = useRef<number | null>(null);
  const touchIndexRef = useRef<number | null>(null);

  const onDragEnd = useCallback((e: React.DragEvent<HTMLElement>) => {
    e.currentTarget.style.opacity = '1';
    dragIndexRef.current = null;
    setDragOver(null);
  }, []);
  const onDragLeave = useCallback(() => setDragOver(null), []);

  const onTouchEnd = useCallback((e: React.TouchEvent<HTMLElement>) => {
    if (touchIndexRef.current === null || touchStartRef.current === null) return;
    const diff = e.changedTouches[0].clientY - touchStartRef.current;
    const fromIndex = touchIndexRef.current;
    // a swipe of 30 px or more moves the row one place
    if (Math.abs(diff) > 30) {
      const toIndex = fromIndex + (diff > 0 ? 1 : -1);
      if (toIndex >= 0 && toIndex < count) onReorder?.(fromIndex, toIndex);
    }
    touchStartRef.current = null;
    touchIndexRef.current = null;
  }, [count, onReorder]);

  /** What a row needs to be dragged (nothing when `enabled` is false) */
  const itemProps = (index: number, enabled = true) => (enabled ? {
    draggable: true,
    onDragStart: (e: React.DragEvent<HTMLElement>) => {
      // (a drag whose row left the page meanwhile never said it ended: the one that began last counts)
      endSongDrag();
      dragIndexRef.current = index;
      e.dataTransfer.effectAllowed = 'move';
      e.currentTarget.style.opacity = '0.5';
    },
    onDragEnd,
    onDragOver: (e: React.DragEvent<HTMLElement>) => {
      e.preventDefault();
      if (takes()) {
        // a song from another list: it can land on either edge of any row
        e.dataTransfer.dropEffect = 'copy';
        const after = inLowerHalf(e);
        setDragOver(prev => (prev?.index === index && prev.after === after ? prev : { index, after }));
        return;
      }
      e.dataTransfer.dropEffect = 'move';
      const fromIndex = dragIndexRef.current;
      if (fromIndex === null) return;
      // (a dragover comes many times a second: only another row, or its other half, is a change)
      const after = inLowerHalf(e);
      const lands = dropIndex(fromIndex, index, after) !== null;
      setDragOver(prev => (!lands ? null : prev?.index === index && prev.after === after ? prev : { index, after }));
    },
    onDragLeave,
    onDrop: (e: React.DragEvent<HTMLElement>) => {
      e.preventDefault();
      if (takes()) {
        onInsert?.(index + (inLowerHalf(e) ? 1 : 0));
        endSongDrag();
        setDragOver(null);
        return;
      }
      const fromIndex = dragIndexRef.current;
      const toIndex = fromIndex === null ? null : dropIndex(fromIndex, index, inLowerHalf(e));
      if (fromIndex !== null && toIndex !== null) onReorder?.(fromIndex, toIndex);
      dragIndexRef.current = null;
      setDragOver(null);
    },
    onTouchStart: (e: React.TouchEvent<HTMLElement>) => {
      if (handleOnly && !(e.target as Element | null)?.closest?.('[data-drag-handle]')) return;
      touchStartRef.current = e.touches[0].clientY;
      touchIndexRef.current = index;
    },
    onTouchEnd,
  } : {});

  /** The mark for row `index`: the line where the dragged row will land, above it or below it */
  const dragOverClass = (index: number) => (dragOver?.index !== index ? '' : dragOver.after ? DRAG_OVER_AFTER_CLASS : DRAG_OVER_BEFORE_CLASS);

  return { dragOverClass, itemProps, zoneProps, zoneOver };
}

/** The mark a row being dragged over shows: a line where the dragged row will land, on its upper edge or its lower one */
const DRAG_OVER_BEFORE_CLASS = 'bg-white/[0.08] shadow-[inset_0_2px_0_rgba(255,92,214,0.75)]';
const DRAG_OVER_AFTER_CLASS = 'bg-white/[0.08] shadow-[inset_0_-2px_0_rgba(255,92,214,0.75)]';

/** A draggable row's handle (☰), or its place in the list where it cannot be dragged */
export const DragHandle = ({ enabled, position, className = '' }: { enabled: boolean; position: number; className?: string }) => {
  const { t } = useTranslation();
  return (
    <span
      data-drag-handle={enabled ? '' : undefined}
      className={`w-4 text-center text-xs flex-shrink-0 select-none ${enabled ? 'text-white/35 hover:text-white/60 cursor-grab active:cursor-grabbing touch-none' : 'text-white/40 tabular-nums'} ${className}`}
      title={enabled ? t('queue.dragToReorder') : undefined}
    >
      {enabled ? <>&#9776;</> : position}
    </span>
  );
};
