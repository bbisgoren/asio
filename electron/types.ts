export type Platform = 'SPOTIFY' | 'APPLE_MUSIC' | 'YOUTUBE_MUSIC' | 'LOCAL';

export type SyncTarget = 'SPOTIFY' | 'APPLE_MUSIC';

export type SearchFilter = 'ALL' | 'SPOTIFY' | 'YOUTUBE_MUSIC';

export type AudioQuality = 'low' | 'medium' | 'high' | 'best';

export type PreferredAudioCodec = 'auto' | 'opus' | 'aac';

export type PlaybackRate = 0.75 | 1 | 1.25 | 1.5;

export interface AppSettings {
  demoMode: boolean;
  audioQuality: AudioQuality;
  preferredAudioCodec: PreferredAudioCodec;
  playbackRate: PlaybackRate;
  autoFetchLyrics: boolean;
  /** "Teknik bilgileri göster": kaynak/format ayrıntıları ve arama kaynak filtresi. */
  showQualityBadge: boolean;
  /** Ses kaynağını otomatik seç (Yerel → YouTube Music). */
  autoSourceSelect: boolean;
  /** Geliştirici modu: hata ayıklama paneli, olay günlüğü ve DevTools kısayolu. */
  developerMode: boolean;
  /** Geliştirici modunda ses çıkışını zorla kapatır (gerçek şarkı duyulmaz). */
  devSilentLock: boolean;
  /** Demo köprüsü yapay ağ gecikmesi (ms). Yalnızca geliştirici + demo modunda. */
  demoLatencyMs: DemoLatency;
  /** Demo köprüsünde oynatma hatası simülasyonu. */
  demoFailPlayback: boolean;
  /** Demo köprüsünde senkronizasyon hatası simülasyonu. */
  demoFailSync: boolean;
}

export type DemoLatency = 0 | 300 | 1500;

export const DEFAULT_APP_SETTINGS: AppSettings = {
  demoMode: false,
  developerMode: false,
  devSilentLock: true,
  demoLatencyMs: 0,
  demoFailPlayback: false,
  demoFailSync: false,
  audioQuality: 'best',
  preferredAudioCodec: 'auto',
  playbackRate: 1,
  autoFetchLyrics: true,
  showQualityBadge: false,
  autoSourceSelect: true
};

export interface ArtistSummary {
  id: string;
  name: string;
}

export interface Track {
  canonicalId: string;
  title: string;
  artists: ArtistSummary[];
  albumTitle?: string;
  durationMs: number;
  artworkUrl?: string;
  isrc?: string;
  isExplicit?: boolean;
  spotifyId?: string;
  appleId?: string;
  ytVideoId?: string;
  isOfficialTopicChannel?: boolean;
}

export interface Playlist {
  id: string;
  title: string;
  description?: string;
  artworkUrl?: string;
  source: Platform;
  remoteId?: string;
  linkedRemoteIds?: {
    spotify?: string;
    appleMusic?: string;
  };
  trackCount: number;
  syncToken?: string;
  tracks: Track[];
  lastSyncedAt: number;
}

export interface TrackMapping {
  spotifyId: string;
  ytVideoId: string;
  confidenceScore: number;
  isManualOverride: boolean;
  updatedAt: number;
}

export interface ResolvedAudioStream {
  videoId: string;
  streamUrl: string;
  mimeType: string;
  bitrateBps: number;
  expiresAtMs: number;
}

export interface SpotifyAuthState {
  isConnected: boolean;
  clientId: string;
  displayName?: string;
  userId?: string;
  avatarUrl?: string;
}

export interface AppleMusicAuthState {
  isConnected: boolean;
  storefront: string;
  hasDeveloperToken: boolean;
}

export type SyncJobType = 'LIKE' | 'UNLIKE' | 'ADD_TO_PLAYLIST' | 'REMOVE_FROM_PLAYLIST';

export interface SyncJob {
  id: string;
  type: SyncJobType;
  trackTitle: string;
  track: Track;
  playlistId?: string;
  targets: SyncTarget[];
  syncedTargets: SyncTarget[];
  status: 'pending' | 'synced' | 'failed';
  error?: string;
  createdAt: number;
}

export interface SyncStatusSnapshot {
  pendingCount: number;
  failedCount: number;
  lastSyncedAt: number | null;
  autoSyncIntervalMinutes: number;
  recentJobs: SyncJob[];
}

export interface LibrarySnapshot {
  favorites: Track[];
  recentTracks: Track[];
  playlists: Playlist[];
  mappingCount: number;
  syncStatus: SyncStatusSnapshot;
}

export type ShiftDestination = 'ASIO_LOCAL' | 'SPOTIFY' | 'APPLE_MUSIC';

export interface ShiftSourcePreview {
  sourcePlatform: Platform;
  title: string;
  description?: string;
  artworkUrl?: string;
  sourceUrl?: string;
  tracks: Track[];
}

export type ShiftMatchStatus = 'matched' | 'review' | 'unmatched' | 'skipped';

export interface ShiftMatchItem {
  id: string;
  sourceTrack: Track;
  matchedTrack: Track | null;
  confidence: number;
  status: ShiftMatchStatus;
  alternatives: Track[];
}

export interface ShiftExecuteRequest {
  title: string;
  description?: string;
  artworkUrl?: string;
  destination: ShiftDestination;
  existingPlaylistId?: string;
  items: ShiftMatchItem[];
}

export interface ShiftExecuteResult {
  destination: ShiftDestination;
  playlistId?: string;
  playlistTitle: string;
  transferredCount: number;
  skippedCount: number;
  failedCount: number;
  snapshot: LibrarySnapshot;
}
