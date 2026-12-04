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
  /** Görünüm kişiselleştirmesi */
  theme: ThemeMode;
  /** Pencere kapatılınca tepside çalmaya devam et */
  /** Premium Spotify varsayılan kaynak olarak bir kez uygulandı mı */
  spotifyDefaultApplied: boolean;
  closeToTray: boolean;
  /** Windows oturumu açılınca ASIO'yu başlat (yalnız paketli sürüm) */
  launchAtLogin: boolean;
  /** Klavyedeki medya tuşlarını sistem genelinde dinle */
  globalMediaKeys: boolean;
  /** Yerel ağdan cihaz kontrolü sunucusu */
  lanControl: boolean;
  /** Sıra bitince benzer şarkılarla devam et */
  autoplay: boolean;
  accentColor: AccentColor;
  reduceMotion: boolean;
  compactRows: boolean;
  demoMode: boolean;
  audioQuality: AudioQuality;
  preferredAudioCodec: PreferredAudioCodec;
  playbackRate: PlaybackRate;
  autoFetchLyrics: boolean;
  /** "Teknik bilgileri göster": kaynak/format ayrıntıları ve arama kaynak filtresi. */
  showQualityBadge: boolean;
  /** Bulunamazsa diğer kaynağı dene (otomatik kaynak seçimi). */
  autoSourceSelect: boolean;
  /** Otomatik seçimde öncelikli çalma kaynağı ('local' = Bilgisayarım → YT Music). */
  preferredPrimarySource: PlaybackSource;
  /** Spotify ASIO içinde çalamazsa: sor, YouTube Music'ten çal ya da Spotify uygulamasını kullan. */
  spotifyFallback: SpotifyFallback;
  /** Bilgisayarımdaki müzikleri kitaplıkta ve eşleştirmede kullan. */
  localFilesEnabled: boolean;
  /** Kalıcı ses yüksekliği (0–1). */
  volume: number;
  /** Kalıcı sessize alma durumu. */
  isMuted: boolean;
  /** Kalıcı karıştırma durumu. */
  isShuffled: boolean;
  /** Kalıcı tekrar modu. */
  repeatMode: RepeatModeSetting;
  /** Hesaplar arası otomatik yazma ve beğeni/liste yansıtma. */
  crossPlatformSync: boolean;
  /** Ayrıntılı teknik görünüm: şarkı/kaynak ayrıntıları ve liste taşımada inceleme adımı. */
  advancedMode: boolean;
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

/** Spotify dahili oynatıcıya ses vermezse ne yapılacağı. */
export type SpotifyFallback = 'ask' | 'ytmusic' | 'app';

export type DemoLatency = 0 | 300 | 1500;

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'dark',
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
  /** Spotify albüm kimliği ("Albüme git" için). */
  spotifyAlbumId?: string;
  appleId?: string;
  ytVideoId?: string;
  isOfficialTopicChannel?: boolean;
  /** Yerel ses dosyası tam yolu (Bilgisayarım). */
  localPath?: string;
  /** Yerel dosya biçimi (FLAC, MP3, M4A, WAV, OGG, OPUS). */
  localFormat?: string;
  /** Örnekleme hızı (Hz, ör. 44100, 96000). */
  localSampleRate?: number;
  /** Bit derinliği (ör. 16, 24). */
  localBitDepth?: number;
  /** Yaklaşık bit hızı (kbps). */
  localBitrateKbps?: number;
  /** Dosya boyutu (bayt). */
  localFileSize?: number;
  /** Dosya içinde gömülü kapak görseli var mı? */
  hasLocalArtwork?: boolean;
  /** Kullanıcı bu parça için belirli bir ses kaynağı seçtiyse. */
  preferredSource?: PlaybackSource;
  /** LAN Cihaz Kontrol Sistemi üzerinden eş cihazdan aktarılan yerel dosya akış adresi. */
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
  /** Kişiselleştirme: yalnız ASIO'da saklanır, eşitleme korur. */
  customArtworkUrl?: string;
  color?: string;
  pinned?: boolean;
  /** Uzak sağlayıcıdan bilinen parça ekleme izni. */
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
  /** Kayıtlı oturum Spotify tarafından kabul edilmiyor; yeniden giriş gerekir. */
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
  /** Geliştirici günlüğü (DevPanel) için ham teknik neden. */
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
  /** Google OAuth istemci bilgileri daha önce kaydedildi mi */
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
  /** Kullanılan Spotify oynatıcı yolu ve nedeni (kimlik bilgisi içermez). */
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

// --- ASIO Cihaz Kontrol Sistemi v1 ---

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

/** Spotify kataloğundaki albüm/single (sanatçı sayfası, arama). */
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
