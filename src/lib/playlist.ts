import { t } from '../../electron/i18n';
import type { Playlist } from '../types/asio';

export const PLAYLIST_COLORS = [
  { value: '', label: t('None') },
  { value: '#e0533d', label: t('Terracotta') },
  { value: '#0f9d6e', label: t('Emerald') },
  { value: '#2f6fdb', label: t('Midnight blue') },
  { value: '#7c4dcc', label: t('Violet') },
  { value: '#c93a7c', label: t('Rose') },
  { value: '#c07f0e', label: t('Mustard') }
];

/** User-selected cover takes priority; when a color is chosen, automatic artwork is hidden. */
export function playlistArtwork(pl: Pick<Playlist, 'customArtworkUrl' | 'color' | 'artworkUrl' | 'tracks'>): string | undefined {
  return pl.customArtworkUrl ?? (pl.color ? undefined : pl.artworkUrl ?? pl.tracks[0]?.artworkUrl);
}

/** Pinned playlists come first; others keep their current order. */
export function sortPlaylists<T extends Pick<Playlist, 'pinned'>>(playlists: T[]): T[] {
  return [...playlists].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
}

/** Tracks to append when the queue ends: not already queued, deduplicated, up to `limit`. */
export function pickAutoplayTracks<T extends { canonicalId: string }>(
  queue: T[],
  candidates: T[],
  limit = 15,
  random: () => number = Math.random
): T[] {
  const seen = new Set(queue.map((t) => t.canonicalId));
  const fresh = candidates.filter((t) => !seen.has(t.canonicalId) && seen.add(t.canonicalId));
  for (let i = fresh.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [fresh[i], fresh[j]] = [fresh[j], fresh[i]];
  }
  return fresh.slice(0, limit);
}
