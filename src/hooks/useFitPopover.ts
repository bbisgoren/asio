import { useLayoutEffect, useState, type RefObject } from 'react';

const MARGIN = 12;
/** Gap between trigger button and popover (mb-3 / mt-3). */
const GAP = 12;

/**
 * Keeps a right-aligned popover inside the viewport:
 * shifts horizontally if it overflows, and caps height so it scrolls internally if needed.
 */
export function useFitPopover(
  anchorRef: RefObject<HTMLElement | null>,
  popoverRef: RefObject<HTMLElement | null>,
  open: boolean,
  placement: 'up' | 'down'
): void {
  const [, setResizeTick] = useState(0);

  useLayoutEffect(() => {
    if (!open) return;
    const onResize = () => setResizeTick((n) => n + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [open]);

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const popover = popoverRef.current;
    if (!open || !anchor || !popover) return;
    const rect = anchor.getBoundingClientRect();
    const width = popover.offsetWidth;
    const left = Math.max(MARGIN, Math.min(rect.right - width, window.innerWidth - width - MARGIN));
    popover.style.right = `${rect.right - (left + width)}px`;
    const space = placement === 'up' ? rect.top : window.innerHeight - rect.bottom;
    popover.style.maxHeight = `${Math.max(160, space - GAP - MARGIN)}px`;
  });
}
