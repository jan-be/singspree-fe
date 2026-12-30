import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { confirmWith } from '../logic/confirmAdmin';
import ConfirmIdentity from './ConfirmIdentity';

/**
 * Asks an admin to confirm that it is them when an action was refused for want of it (logic/confirmAdmin.ts). Once
 * on the page (index.tsx), above whatever is open.
 */
const ConfirmDialog = () => {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const settle = useRef<((confirmed: boolean) => void) | null>(null);
  const answer = (confirmed: boolean) => { setOpen(false); settle.current?.(confirmed); settle.current = null; };

  useEffect(() => {
    confirmWith(() => new Promise<boolean>(resolve => { settle.current = resolve; setOpen(true); }));
    return () => { confirmWith(null); settle.current?.(false); settle.current = null; };
  }, []);
  useEffect(() => {
    if (!open) return;
    // The page underneath is out of reach meanwhile, and has the focus back afterwards where it was
    const page = document.getElementById('root');
    const opener = document.activeElement;
    if (page) page.inert = true;
    dialogRef.current?.querySelector('button')?.focus();
    // (first in line: the page behind has its own keys, and closing it is not what Escape is for here)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); answer(false); } };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      if (page) page.inert = false;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <>
      <div className="fixed inset-0 z-[120] bg-black/60" onClick={() => answer(false)} />
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="confirm-title" className="pop fixed z-[121] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 p-5 w-[360px] max-w-[92vw]">
        <ConfirmIdentity titleId="confirm-title" onDone={() => answer(true)} onCancel={() => answer(false)} />
      </div>
    </>,
    document.body,
  );
};

export default ConfirmDialog;
