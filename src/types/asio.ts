import type { AsioBridge } from '../../electron/preload';
export type {
  AppSettings,
  AppleMusicAuthState,
  ArtistSummary,
  AudioQuality,
  DemoLatency,
  LibrarySnapshot,
  Platform,
  PlaybackRate,
  Playlist,
  PreferredAudioCodec,
  SearchFilter,
  ShiftDestination,
  ShiftExecuteRequest,
  ShiftExecuteResult,
  ShiftMatchItem,
  ShiftMatchStatus,
  ShiftSourcePreview,
  SpotifyAuthState,
  SyncJob,
  SyncJobType,
  SyncStatusSnapshot,
  SyncTarget,
  Track
} from '../../electron/types';
export { DEFAULT_APP_SETTINGS } from '../../electron/types';

declare global {
  interface Window {
    asio: AsioBridge;
  }
}

export type AppView =
  | { type: 'home' }
  | { type: 'search' }
  | { type: 'liked' }
  | { type: 'shift' }
  | { type: 'accounts' }
  | { type: 'library' }
  | { type: 'playlist'; playlistId: string };

export type RepeatMode = 'off' | 'all' | 'one';

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${sec.toString().padStart(2, '0')}`;
}

export function formatArtists(artists: Array<{ name: string }>): string {
  return artists.map((a) => a.name).join(', ') || 'Bilinmeyen Sanatçı';
}
