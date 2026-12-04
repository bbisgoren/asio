import { useEffect, useState } from 'react';

export type LayoutMode = 'full' | 'compact' | 'mobile';

/** Window width thresholds: ≥1100 full, 720–1099 compact, <720 mobile. */
export const LAYOUT_BREAKPOINTS = { compact: 1100, mobile: 720 } as const;
const HYSTERESIS = 16;

const RANK: Record<LayoutMode, number> = { mobile: 0, compact: 1, full: 2 };

function rawMode(width: number): LayoutMode {
  if (width < LAYOUT_BREAKPOINTS.mobile) return 'mobile';
  if (width < LAYOUT_BREAKPOINTS.compact) return 'compact';
  return 'full';
}

function modeFor(width: number, prev?: LayoutMode): LayoutMode {
  const next = rawMode(width);
  if (!prev || next === prev) return next;
  // Require crossing the threshold by HYSTERESIS before switching modes to avoid flicker near the boundary.
  return rawMode(width + (RANK[next] < RANK[prev] ? HYSTERESIS : -HYSTERESIS));
}

/** Returns the layout mode for the current window size and updates on resize. */
export function useLayoutMode(): LayoutMode {
  const [mode, setMode] = useState<LayoutMode>(() =>
    typeof window === 'undefined' ? 'full' : modeFor(window.innerWidth)
  );

  useEffect(() => {
    // Not tied to the render loop, so hidden or tray windows also stay in the right layout.
    // React skips re-rendering if the same mode is returned.
    const onResize = () => setMode((prev) => modeFor(window.innerWidth, prev));
    window.addEventListener('resize', onResize);
    onResize();
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return mode;
}
