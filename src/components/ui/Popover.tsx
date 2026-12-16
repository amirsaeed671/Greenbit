import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

/** Below this width a popover opens as a panel docked to the bottom of the screen, like a sheet. */
const DOCK_BELOW = 640;
const GAP = 6;
const MARGIN = 8;

const narrow = () => typeof window !== 'undefined' && window.innerWidth < DOCK_BELOW;

interface Props {
  open: boolean;
  onClose: () => void;
  anchor: RefObject<HTMLElement>;
  /** Names the panel for screen readers. */
  label: string;
  children: ReactNode;
  /** Width on wide screens; on phones the panel takes the full width. */
  width?: number;
  /** "dialog" for pickers with several controls, "listbox"/"menu" when the panel itself is the list. */
  role?: 'dialog' | 'listbox' | 'menu';
  /** Where to put focus when it opens; defaults to the first control. */
  initialFocus?: string;
  className?: string;
}

/**
 * A floating panel anchored to a button: below it on wide screens (above if there's no room), docked to the
 * bottom on phones. Escape and a click outside close it and focus returns to the anchor. It renders in a
 * portal so a scrolling sheet can't clip it, and swallows Escape so the sheet behind stays open.
 */
export function Popover({ open, onClose, anchor, label, children, width = 320, role = 'dialog', initialFocus, className = '' }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const [docked, setDocked] = useState(narrow);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const dock = narrow();
      setDocked(dock);
      const a = anchor.current?.getBoundingClientRect();
      const p = panel.current;
      if (dock || !a || !p) return setPos(null);
      const h = p.scrollHeight;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const below = vh - a.bottom - GAP - MARGIN;
      const above = a.top - GAP - MARGIN;
      let top: number;
      let maxHeight: number;
      if (h <= below) [top, maxHeight] = [a.bottom + GAP, below];
      else if (h <= above) [top, maxHeight] = [a.top - GAP - h, above];
      else {
        // Fits on neither side: slide it over the anchor as far as needed to show it whole (or scroll).
        maxHeight = vh - 2 * MARGIN;
        top = Math.max(MARGIN, Math.min(a.bottom + GAP, vh - MARGIN - h));
      }
      const left = Math.min(Math.max(MARGIN, a.left), vw - Math.min(width, vw - 2 * MARGIN) - MARGIN);
      setPos({ top, left, maxHeight });
    };
    place();
    window.addEventListener('resize', place);
    // Capture scrolls of any ancestor (the sheet), not just the window.
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, anchor, width]);

  useEffect(() => {
    if (!open) return;
    const a = anchor.current;
    const t = window.setTimeout(() => {
      const p = panel.current;
      const el = (initialFocus && p?.querySelector<HTMLElement>(initialFocus)) || p?.querySelector<HTMLElement>('input, button, [tabindex="0"], select, textarea');
      (el ?? p)?.focus();
    }, 20);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Capture phase on the document runs before the sheet's own Escape handler: close just this panel.
      e.stopPropagation();
      e.preventDefault();
      onCloseRef.current();
      a?.focus();
    };
    const onDown = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      // The phone scrim closes on its own click, so the tap can't fall through to the sheet behind it.
      if (panel.current?.contains(t) || a?.contains(t) || (t as Element).classList?.contains('pop-scrim')) return;
      onCloseRef.current();
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('touchstart', onDown, true);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('touchstart', onDown, true);
    };
  }, [open, anchor, initialFocus]);

  if (!open) return null;
  return createPortal(
    <>
      {docked && <div className="pop-scrim" aria-hidden="true" onClick={() => onCloseRef.current()} />}
      <div
        ref={panel}
        role={role}
        aria-label={label}
        aria-modal={role === 'dialog' && docked ? true : undefined}
        tabIndex={-1}
        className={`popover${docked ? ' docked' : ''} ${className}`}
        style={docked ? undefined : pos ? { top: pos.top, left: pos.left, width, maxHeight: pos.maxHeight } : { visibility: 'hidden', width }}
      >
        {docked && <div className="pop-grip" aria-hidden="true" />}
        {children}
      </div>
    </>,
    document.body,
  );
}
