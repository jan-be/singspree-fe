import { useEffect, useRef, type RefObject } from 'react';
import { markPopoverClosed } from './popoverGuard';

/**
 * While `open`, a press outside all of `inside` closes the popover (and does not count as a click on the stage: popoverGuard.ts).
 * A selector among them names what else is not outside: the button that toggles it */
export function useCloseOnPressOutside(open: boolean, setOpen: (open: boolean) => void, ...inside: (RefObject<HTMLElement | null> | string)[]) {
  const insideRef = useRef(inside);
  useEffect(() => {
    if (!open) return undefined;
    const onPress = (e: PointerEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el && insideRef.current.some(i => (typeof i === 'string' ? el.closest(i) : i.current?.contains(el)))) return;
      setOpen(false);
      markPopoverClosed();
    };
    document.addEventListener('pointerdown', onPress);
    return () => document.removeEventListener('pointerdown', onPress);
  }, [open, setOpen]);
}
