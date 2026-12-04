import { t } from '../../electron/i18n';
import type { AsioBridge } from '../../electron/preload';
export type {
  PlaylistPatch,
  PlaylistTarget,
  AccentColor,
  ThemeMode,
  AlbumPageData,
  AppBootstrapPayload,
  AppSettings,
  AppleMusicAuthState,
  ArtistPageData,
  ArtistSummary,
  AsioRemoteDevice,
  CatalogAlbumSummary,
  CatalogArtistSummary,
  CatalogPlaylistSummary,
  CatalogSearchResult,
  AudioQuality,
  DemoLatency,
  DeviceControlLocalInfo,
  DiscoverFeed,
  DiscoverSection,
  LanLibraryBundle,
  LibrarySnapshot,
  LocalFolder,
  Platform,
  PlaybackRate,
  PlaybackSource,
  PlaybackStreamInfo,
  Playlist,
  PreferredAudioCodec,
  RemoteCommandAction,
  RemoteCommandPayload,
  RemoteDevicePlatform,
  RemotePlaybackState,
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
  SpotifyFallback,
  SpotifyPlaybackErrorCode,
  SpotifyPlaybackState,
  SpotifyPlayResult,
  SyncJob,
  SyncJobType,
  SyncStatusSnapshot,
  SyncTarget,
  SystemMemoryUsage,
  Track,
  YouTubeMusicAuthState,
  YouTubeWebPlaybackState,
  YouTubeWebPlayResult
} from '../../electron/types';
export { DEFAULT_APP_SETTINGS } from '../../electron/types';

declare global {
  interface Window {
    asio: AsioBridge;
  }
}

export type AccountsTabId = 'accounts' | 'appearance' | 'app' | 'shift' | 'playback' | 'library' | 'advanced';

export type AppView =
  | { type: 'home' }
  | { type: 'search' }
  | { type: 'liked' }
  | { type: 'local' }
  | { type: 'accounts'; tab?: AccountsTabId }
  | { type: 'library' }
  | { type: 'playlist'; playlistId: string }
  | { type: 'artist'; artistId: string }
  | { type: 'album'; albumId: string };

export type RepeatMode = 'off' | 'all' | 'one';

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${sec.toString().padStart(2, '0')}`;
}

export function formatArtists(artists: Array<{ name: string }>): string {
  return artists.map((a) => a.name).join(', ') || t('Unknown artist');
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '–';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
