/**
 * The one dialog implementation in the app.
 *
 * Both the mobile navigation drawer and the clip / error popups need the same
 * handful of behaviours (WAI-ARIA APG dialog): Escape closes it, Tab cannot
 * escape the panel, the page behind stops scrolling, focus moves inside on
 * open and back to the trigger on close. Doing that per call site is how
 * dialogs end up half-accessible, so it lives here once.
 */

import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea, [tabindex]:not([tabindex="-1"])';

/** Focus handling for any overlay. Attach `ref` to the element that holds it. */
export function useOverlayFocus(open: boolean, onClose: () => void, ref: RefObject<HTMLElement | null>) {
  const opener = useRef<HTMLElement | null>(null);
  // Callers inline their close handler, so its identity changes on every render.
  // Reading it through a ref keeps this effect keyed on `open` alone — otherwise
  // typing in a field behind an open dialog would re-run it and steal focus.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return undefined;
    const node = ref.current;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    (node?.querySelector<HTMLElement>('[data-autofocus]') || node?.querySelector<HTMLElement>(FOCUSABLE))?.focus();

    // Stop the page behind the overlay from scrolling under the thumb.
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        close.current();
        return;
      }
      if (event.key !== 'Tab' || !node) return;
      const items = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      opener.current?.focus();
    };
  }, [open, ref]);
}

interface DialogProps {
  open: boolean;
  onClose: () => void;
  /** Announced as the dialog's accessible name. */
  label: string;
  children: ReactNode;
  /** Panel classes (width, rounding, surface). */
  className?: string;
  backdropClassName?: string;
  /** alertdialog keeps a screen reader from wandering while an error is up. */
  variant?: 'dialog' | 'alertdialog';
}

const Dialog = ({
  open,
  onClose,
  label,
  children,
  className = 'w-full max-w-lg bg-white rounded-2xl',
  backdropClassName = 'bg-black/70 backdrop-blur-sm',
  variant = 'dialog',
}: DialogProps) => {
  const panel = useRef<HTMLDivElement>(null);
  useOverlayFocus(open, onClose, panel);

  if (!open) return null;

  return createPortal(
    <div
      className={`dialog-backdrop fixed inset-0 z-50 grid place-items-center p-4 ${backdropClassName}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div ref={panel} role={variant} aria-modal="true" aria-label={label} className={`dialog-in ${className}`}>
        {children}
      </div>
    </div>,
    document.body,
  );
};

export default Dialog;
