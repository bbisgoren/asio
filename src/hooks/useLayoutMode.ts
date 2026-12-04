import { useEffect, useState } from 'react';

export type LayoutMode = 'full' | 'compact' | 'mobile';

/** Pencere genişliği eşikleri: ≥1100 tam, 720–1099 kompakt, <720 mobil. */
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
  // Eşik çevresinde titremeyi önlemek için eşiği HYSTERESIS kadar geçmeden mod değiştirme.
  return rawMode(width + (RANK[next] < RANK[prev] ? HYSTERESIS : -HYSTERESIS));
}

/** Pencere boyutuna göre uygulama düzenini döndürür ve yeniden boyutlandırmada günceller. */
export function useLayoutMode(): LayoutMode {
  const [mode, setMode] = useState<LayoutMode>(() =>
    typeof window === 'undefined' ? 'full' : modeFor(window.innerWidth)
  );

  useEffect(() => {
    // Ekran yenileme döngüsüne bağlı değildir: gizli ya da tepsideki pencere de doğru düzende kalır.
    // Aynı mod dönerse React yeniden çizmez.
    const onResize = () => setMode((prev) => modeFor(window.innerWidth, prev));
    window.addEventListener('resize', onResize);
    onResize();
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return mode;
}
