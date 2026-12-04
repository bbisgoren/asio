import { useEffect } from 'react';
import { useAppStore } from '../store/useAppStore';
import type { AccentColor } from '../types/asio';

/** [koyu tema rengi, açık tema rengi, üzerindeki yazı koyu tema, açık tema] */
export const ACCENTS: Record<AccentColor, { label: string; dark: string; light: string }> = {
  coral: { label: 'Mercan', dark: '#ff7a59', light: '#d9481f' },
  green: { label: 'Yeşil', dark: '#34d399', light: '#047857' },
  blue: { label: 'Mavi', dark: '#60a5fa', light: '#1d4ed8' },
  purple: { label: 'Mor', dark: '#a78bfa', light: '#6d28d9' },
  pink: { label: 'Pembe', dark: '#f472b6', light: '#be185d' },
  amber: { label: 'Kehribar', dark: '#fbbf24', light: '#b45309' }
};

/** Tema, vurgu rengi, animasyon ve sıklık ayarlarını kök öğeye uygular. */
export function useAppearance(): void {
  const theme = useAppStore((s) => s.settings.theme);
  const accent = useAppStore((s) => s.settings.accentColor);
  const reduceMotion = useAppStore((s) => s.settings.reduceMotion);
  const compactRows = useAppStore((s) => s.settings.compactRows);

  useEffect(() => {
    const root = document.documentElement;
    const system = window.matchMedia('(prefers-color-scheme: light)');
    const apply = () => {
      const light = theme === 'light' || (theme === 'system' && system.matches);
      const color = (ACCENTS[accent] ?? ACCENTS.coral)[light ? 'light' : 'dark'];
      root.dataset.theme = light ? 'light' : 'dark';
      root.style.setProperty('--color-asio-accent', color);
      root.style.setProperty('--asio-accent', color);
      root.style.setProperty('--color-asio-accent-ink', light ? '#ffffff' : '#150a06');
    };
    apply();
    system.addEventListener('change', apply);
    return () => system.removeEventListener('change', apply);
  }, [theme, accent]);

  useEffect(() => {
    document.documentElement.dataset.motion = reduceMotion ? 'reduced' : 'full';
    document.documentElement.dataset.density = compactRows ? 'compact' : 'normal';
  }, [reduceMotion, compactRows]);
}
