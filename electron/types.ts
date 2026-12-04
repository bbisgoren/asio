export type Platform = 'SPOTIFY' | 'APPLE_MUSIC' | 'YOUTUBE_MUSIC' | 'LOCAL';

export type SyncTarget = 'SPOTIFY' | 'APPLE_MUSIC' | 'YOUTUBE_MUSIC';

export type SearchFilter = 'ALL' | 'SPOTIFY' | 'YOUTUBE_MUSIC';

export type AudioQuality = 'low' | 'medium' | 'high' | 'best';

export type PreferredAudioCodec = 'auto' | 'opus' | 'aac';

export type PlaybackRate = 0.75 | 1 | 1.25 | 1.5;

export type PlaybackSource = 'local' | 'ytmusic' | 'spotify';

export type RepeatModeSetting = 'off' | 'all' | 'one';

export type ThemeMode = 'dark' | 'light' | 'system';
export type AccentColor = 'coral' | 'green' | 'blue' | 'purple' | 'pink' | 'amber';

export interface AppSettings {
  /** Appearance customization. */
  theme: ThemeMode;
  /** Interface language. */
  uiLanguage: 'system' | 'en' | 'tr';
  /** Name of the speaker or headphones ASIO plays through; '' follows Windows. */
  audioOutput: string;
  /** Genres the user added to Discover. */
  discoverGenres: string[];
  /** Keep playing in the tray when the window is closed. */
  /** Whether Spotify Premium has been applied once as the default source. */
  spotifyDefaultApplied: boolean;
  closeToTray: boolean;
  /** Start ASIO when the Windows session starts (packaged version only). */
  launchAtLogin: boolean;
  /** Listen for media keys system-wide. */
  globalMediaKeys: boolean;
  /** Device control server on the local network. */
  lanControl: boolean;
  /** Continue with similar songs when the queue ends. */
  autoplay: boolean;
  accentColor: AccentColor;
  reduceMotion: boolean;
  compactRows: boolean;
  demoMode: boolean;
  audioQuality: AudioQuality;
  preferredAudioCodec: PreferredAudioCodec;
  playbackRate: PlaybackRate;
  autoFetchLyrics: boolean;
  /** "Show technical details": source/format details and search source filter. */
  showQualityBadge: boolean;
  /** Try another source if unavailable (automatic source selection). */
  autoSourceSelect: boolean;
  /** Preferred playback source for automatic selection ('local' = My Computer → YT Music). */
  preferredPrimarySource: PlaybackSource;
  /** If Spotify cannot play in ASIO: ask, play from YouTube Music, or use the Spotify app. */
  spotifyFallback: SpotifyFallback;
  /** Use music on My Computer in the library and for matching. */
  localFilesEnabled: boolean;
  /** Persistent volume (0–1). */
  volume: number;
  /** Persistent mute state. */
  isMuted: boolean;
  /** Persistent shuffle state. */
  isShuffled: boolean;
  /** Persistent repeat mode. */
  repeatMode: RepeatModeSetting;
  /** Automatic writes and liked song/playlist mirroring across accounts. */
  crossPlatformSync: boolean;
  /** Detailed technical view: song/source details and a review step when transferring playlists. */
  advancedMode: boolean;
  /** Developer mode: debug panel, event log, and DevTools shortcut. */
  developerMode: boolean;
  /** Force audio output off in developer mode (real songs cannot be heard). */
  devSilentLock: boolean;
  /** Artificial network latency for the demo bridge (ms). Developer and demo modes only. */
  demoLatencyMs: DemoLatency;
  /** Simulate a playback error in the demo bridge. */
  demoFailPlayback: boolean;
  /** Simulate a synchronization error in the demo bridge. */
  demoFailSync: boolean;
}

/** What to do if the Spotify internal player produces no audio. */
export type SpotifyFallback = 'ask' | 'ytmusic' | 'app';

export type DemoLatency = 0 | 300 | 1500;

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'dark',
  uiLanguage: 'system',
  audioOutput: '',
  discoverGenres: [],
  spotifyDefaultApplied: false,
  closeToTray: false,
  launchAtLogin: false,
  globalMediaKeys: true,
  lanControl: true,
  autoplay: true,
  accentColor: 'coral',
  reduceMotion: false,
  compactRows: false,
  demoMode: false,
  advancedMode: false,
  developerMode: false,
  devSilentLock: false,
  demoLatencyMs: 0,
  demoFailPlayback: false,
  demoFailSync: false,
  audioQuality: 'best',
  preferredAudioCodec: 'auto',
  playbackRate: 1,
  autoFetchLyrics: true,
  showQualityBadge: false,
  autoSourceSelect: true,
  preferredPrimarySource: 'local',
  spotifyFallback: 'ask',
  localFilesEnabled: true,
  crossPlatformSync: false,
  volume: 0.85,
  isMuted: false,
  isShuffled: false,
  repeatMode: 'off'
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
  /** Spotify album ID (for "Go to album"). */
  spotifyAlbumId?: string;
  appleId?: string;
  ytVideoId?: string;
  isOfficialTopicChannel?: boolean;
  /** Full path to the local audio file (My Computer). */
  localPath?: string;
  /** Local file format (FLAC, MP3, M4A, WAV, OGG, OPUS). */
  localFormat?: string;
  /** Sample rate (Hz, for example, 44100 or 96000). */
  localSampleRate?: number;
  /** Bit depth (for example, 16 or 24). */
  localBitDepth?: number;
  /** Approximate bit rate (kbps). */
  localBitrateKbps?: number;
  /** File size (bytes). */
  localFileSize?: number;
  /** Whether the file contains embedded cover art. */
  hasLocalArtwork?: boolean;
  /** Whether the user selected a specific audio source for this track. */
  preferredSource?: PlaybackSource;
  /** Local file stream URL transferred from a paired device through the LAN Device Control System. */
  remoteStreamUrl?: string;
}

export interface LocalFolder {
  path: string;
  trackCount: number;
  addedAt: number;
  lastScannedAt: number;
}

export interface PlaybackStreamInfo {
  canonicalId: string;
  activeSource: 'local' | 'ytmusic' | 'spotify' | 'remote' | 'demo';
  formatLabel: string;
  bitrateKbps?: number;
  mimeType?: string;
  localPath?: string;
  deviceName?: string;
  availableLocalTrack?: Track;
}

export type PlaylistTarget = 'ASIO' | 'SPOTIFY' | 'APPLE_MUSIC' | 'YOUTUBE_MUSIC';

export interface PlaylistPatch {
  title?: string;
  description?: string;
  customArtworkUrl?: string;
  color?: string;
  pinned?: boolean;
}

export interface Playlist {
  id: string;
  title: string;
  description?: string;
  artworkUrl?: string;
  source: Platform;
  remoteId?: string;
  /** Customization: stored only in ASIO and preserved during sync. */
  customArtworkUrl?: string;
  color?: string;
  pinned?: boolean;
  /** Permission to add tracks known from a remote provider. */
  canAddTracks?: boolean;
  linkedRemoteIds?: {
    spotify?: string;
    appleMusic?: string;
    youtubeMusic?: string;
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
  contentLength?: number;
  userAgent?: string;
  expiresAtMs: number;
}

export interface SpotifyAuthState {
  isConnected: boolean;
  clientId: string;
  displayName?: string;
  userId?: string;
  avatarUrl?: string;
  product?: string;
  isPremium?: boolean;
  /** Spotify rejected the saved session; sign in again. */
  needsReconnect?: boolean;
}

export interface SpotifyDevice {
  id: string;
  name: string;
  type: string;
  isActive: boolean;
  volumePercent: number | null;
}

export type SpotifyPlaybackErrorCode =
  | 'NOT_CONNECTED'
  | 'PREMIUM_REQUIRED'
  | 'NO_ACTIVE_DEVICE'
  | 'TRACK_NOT_FOUND'
  | 'PLAYBACK_FAILED'
  | 'ENGINE_FAILED'
  | 'ENGINE_AUTH_REQUIRED'
  | 'AUDIO_KEY_REFUSED'
  | 'FALLBACK_CHOICE_REQUIRED'
  | 'SUPERSEDED';

export interface SpotifyPlayResult {
  ok: boolean;
  deviceId?: string;
  deviceName?: string;
  spotifyId?: string;
  errorCode?: SpotifyPlaybackErrorCode;
  message?: string;
  /** Raw technical reason for the developer log (DevPanel). */
  detail?: string;
}

export interface SpotifyPlaybackState {
  isPlaying: boolean;
  progressMs: number;
  durationMs: number;
  trackId?: string;
  deviceId?: string;
  deviceName?: string;
}

export interface AppleMusicAuthState {
  isConnected: boolean;
  storefront: string;
  hasDeveloperToken: boolean;
}

export interface YouTubeMusicAuthState {
  isConnected: boolean;
  /** Whether Google OAuth client credentials have been saved before. */
  hasClient?: boolean;
  accountName?: string;
}

export interface YouTubeWebPlayResult {
  ok: boolean;
  videoId?: string;
  errorCode?: 'TRACK_NOT_FOUND' | 'PLAYBACK_FAILED' | 'SUPERSEDED';
  message?: string;
  detail?: string;
}

export interface YouTubeWebPlaybackState {
  isPlaying: boolean;
  progressMs: number;
  durationMs: number;
  videoId?: string;
  isAdShowing?: boolean;
}

export interface SystemMemoryUsage {
  asioMb: number;
  spotifyEngineMb: number;
  spotifyProcessCount: number;
  totalMb: number;
  /** Spotify player path used and the reason (contains no credentials). */
  spotifyEnginePath?: string;
}

export interface AppBootstrapPayload {
  settings: AppSettings;
  spotifyAuth: SpotifyAuthState;
  appleAuth: AppleMusicAuthState;
  ytMusicAuth: YouTubeMusicAuthState;
  library: LibrarySnapshot;
}

export interface DiscoverSection {
  id: string;
  title: string;
  subtitle?: string;
  source: Platform;
  tracks: Track[];
}

export interface DiscoverFeed {
  sections: DiscoverSection[];
  updatedAt: number;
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
  localTracks: Track[];
  localFolders: LocalFolder[];
  mappingCount: number;
  syncStatus: SyncStatusSnapshot;
}

export type ShiftDestination = 'ASIO_LOCAL' | 'SPOTIFY' | 'YOUTUBE_MUSIC' | 'APPLE_MUSIC';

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

// --- ASIO Device Control System v1 ---

export type RemoteDevicePlatform = 'desktop' | 'android';

export type RemoteCommandAction =
  | 'PLAY'
  | 'PAUSE'
  | 'TOGGLE_PLAY'
  | 'NEXT'
  | 'PREVIOUS'
  | 'SEEK'
  | 'SET_VOLUME'
  | 'TOGGLE_MUTE'
  | 'TOGGLE_SHUFFLE'
  | 'CYCLE_REPEAT'
  | 'TOGGLE_FAVORITE'
  | 'PLAY_QUEUE'
  | 'PLAY_NEXT'
  | 'ADD_TO_QUEUE'
  | 'REMOVE_FROM_QUEUE'
  | 'HANDOFF_HERE';

export interface RemoteCommandPayload {
  action: RemoteCommandAction;
  positionMs?: number;
  volume?: number;
  tracks?: Track[];
  track?: Track;
  startIndex?: number;
  queueIndex?: number;
  isPlaying?: boolean;
  isShuffled?: boolean;
  repeatMode?: RepeatModeSetting;
}

export interface RemotePlaybackState {
  deviceId: string;
  deviceName: string;
  platform: RemoteDevicePlatform;
  currentTrack: Track | null;
  queue: Track[];
  currentIndex: number;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTimeMs: number;
  durationMs: number;
  volume: number;
  isMuted: boolean;
  isShuffled: boolean;
  repeatMode: RepeatModeSetting;
  activeSource: 'local' | 'ytmusic' | 'spotify' | 'remote' | 'demo';
  updatedAt: number;
}

export interface PairedDeviceRecord {
  deviceId: string;
  deviceName: string;
  platform: RemoteDevicePlatform;
  host: string;
  port: number;
  incomingToken: string;
  outgoingToken: string;
  pairedAt: number;
}

export interface AsioRemoteDevice {
  deviceId: string;
  deviceName: string;
  platform: RemoteDevicePlatform;
  host: string;
  port: number;
  isPaired: boolean;
  isOnline: boolean;
  lastSeenAt: number;
  playbackState: RemotePlaybackState | null;
}

export interface DeviceControlLocalInfo {
  deviceId: string;
  deviceName: string;
  platform: RemoteDevicePlatform;
  port: number;
  pin: string;
  addresses: string[];
}

export interface LanLibraryBundle {
  favorites: Track[];
  playlists: Playlist[];
  mappings: TrackMapping[];
}

/** Album/single from the Spotify catalog (artist page, search). */
export interface CatalogAlbumSummary {
  id: string;
  title: string;
  artistNames?: string;
  year?: number;
  /** ALBUM, SINGLE, EP, COMPILATION */
  type?: string;
  artworkUrl?: string;
}

export interface CatalogArtistSummary {
  id: string;
  name: string;
  imageUrl?: string;
}

export interface CatalogPlaylistSummary {
  id: string;
  title: string;
  ownerName?: string;
  artworkUrl?: string;
}

export interface ArtistPageData {
  id: string;
  name: string;
  imageUrl?: string;
  followers?: number;
  monthlyListeners?: number;
  isFollowing: boolean;
  topTracks: Track[];
  albums: CatalogAlbumSummary[];
  singles: CatalogAlbumSummary[];
  related: CatalogArtistSummary[];
}

export interface AlbumPageData {
  id: string;
  title: string;
  artists: ArtistSummary[];
  artworkUrl?: string;
  year?: number;
  label?: string;
  type?: string;
  isSaved: boolean;
  tracks: Track[];
}

export interface CatalogSearchResult {
  albums: CatalogAlbumSummary[];
  artists: CatalogArtistSummary[];
  playlists: CatalogPlaylistSummary[];
}
