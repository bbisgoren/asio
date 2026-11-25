import type { AsioBridge } from '../../electron/preload';
export type {
  AppSettings,
  AppleMusicAuthState,
  ArtistSummary,
  AudioQuality,
  DemoLatency,
  LibrarySnapshot,
  LocalFolder,
  Platform,
  PlaybackRate,
  PlaybackSource,
  PlaybackStreamInfo,
  Playlist,
  PreferredAudioCodec,
  RepeatModeSetting,
  SearchFilter,
  ShiftDestination,
  ShiftExecuteRequest,
  ShiftExecuteResult,
  ShiftMatchItem,
  ShiftMatchStatus,
  ShiftSourcePreview,
  SpotifyAuthState,
  SpotifyDevice,
  SpotifyPlaybackErrorCode,
  SpotifyPlaybackState,
  SpotifyPlayResult,
  SyncJob,
  SyncJobType,
  SyncStatusSnapshot,
  SyncTarget,
  Track,
  YouTubeMusicAuthState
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
  | { type: 'local' }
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

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '–';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
