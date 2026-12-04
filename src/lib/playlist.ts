import type { Playlist } from '../types/asio';

export const PLAYLIST_COLORS = [
  { value: '', label: 'Renksiz' },
  { value: '#e0533d', label: 'Kiremit' },
  { value: '#0f9d6e', label: 'Zümrüt' },
  { value: '#2f6fdb', label: 'Gece mavisi' },
  { value: '#7c4dcc', label: 'Eflatun' },
  { value: '#c93a7c', label: 'Gül' },
  { value: '#c07f0e', label: 'Hardal' }
];

/** Kullanıcının seçtiği kapak önceliklidir; renk seçilmişse otomatik kapak gösterilmez. */
export function playlistArtwork(pl: Pick<Playlist, 'customArtworkUrl' | 'color' | 'artworkUrl' | 'tracks'>): string | undefined {
  return pl.customArtworkUrl ?? (pl.color ? undefined : pl.artworkUrl ?? pl.tracks[0]?.artworkUrl);
}

/** Sabitlenen listeler üstte; diğerleri mevcut sırasını korur. */
export function sortPlaylists<T extends Pick<Playlist, 'pinned'>>(playlists: T[]): T[] {
  return [...playlists].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
}

/** Sıra bitince eklenecek parçalar: sırada olmayanlar, aynı şarkı bir kez, en fazla `limit`. */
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
