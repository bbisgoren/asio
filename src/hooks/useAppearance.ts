import { t } from '../../electron/i18n';
import { useEffect } from 'react';
import { useAppStore } from '../store/useAppStore';
import type { AccentColor } from '../types/asio';

/** [dark theme color, light theme color, ink color for dark/light themes] */
export const ACCENTS: Record<AccentColor, { label: string; dark: string; light: string }> = {
  coral: { label: t('Coral'), dark: '#ff7a59', light: '#d9481f' },
  green: { label: t('Green'), dark: '#34d399', light: '#047857' },
  blue: { label: t('Blue'), dark: '#60a5fa', light: '#1d4ed8' },
  purple: { label: t('Purple'), dark: '#a78bfa', light: '#6d28d9' },
  pink: { label: t('Pink'), dark: '#f472b6', light: '#be185d' },
  amber: { label: t('Amber'), dark: '#fbbf24', light: '#b45309' }
};

/** Applies theme, accent color, motion, and density settings to the root element. */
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
