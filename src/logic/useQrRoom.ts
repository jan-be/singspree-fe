import { useLayoutEffect, type RefObject } from 'react';

/**
 * Keeps the stage's rows clear of the party's QR card (PartyBar, [data-qr-card]).
 *
 * The card lies over the stage's top corner, and how far down the stage's column
 * the first rows are goes by the screen: on a tall one they are well under the
 * card, on a short one (a TV of 960 x 540, the watch page's player) the scores
 * and the lyrics script's button ran behind it. A row marked [data-qr-clear] gets
 * --qr-room, how far the card reaches into it from its end side, 0 where it does
 * not, and leaves that much free itself.
 *
 * The rows move when something in the column changes its height or comes or goes,
 * so those are what it watches; `deps`: what else shows or hides a row or the card.
 */
export function useQrRoom(columnRef: RefObject<HTMLElement | null>, deps: unknown[]): void {
  useLayoutEffect(() => {
    const column = columnRef.current;
    if (!column || typeof ResizeObserver === 'undefined') return undefined;
    const GAP = 8;
    const fit = () => {
      const card = document.querySelector('[data-qr-card]')?.getBoundingClientRect(); // (all zeros where it is not shown: a phone)
      for (const row of column.querySelectorAll<HTMLElement>('[data-qr-clear]')) {
        const r = row.getBoundingClientRect(), around = (row.offsetParent ?? column).getBoundingClientRect();
        const beside = card && card.width > 0 && r.top < card.bottom + GAP && r.bottom > card.top;
        const reach = !beside ? 0 : getComputedStyle(row).direction === 'rtl' ? card.right - around.left : around.right - card.left;
        const room = reach > 0 ? `${Math.ceil(reach + GAP)}px` : '0px';
        if (row.style.getPropertyValue('--qr-room') !== room) row.style.setProperty('--qr-room', room);
      }
    };
    const sizes = new ResizeObserver(fit);
    const watch = () => {
      sizes.disconnect();
      sizes.observe(column);
      for (const el of column.children) sizes.observe(el);
      const card = document.querySelector('[data-qr-card]');
      if (card) sizes.observe(card);
    };
    const rows = new MutationObserver(() => { watch(); fit(); });
    rows.observe(column, { childList: true });
    watch();
    fit();
    return () => { sizes.disconnect(); rows.disconnect(); };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}
