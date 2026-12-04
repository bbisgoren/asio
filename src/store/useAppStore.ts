import { applyLanguage } from '../lib/language';
import { t } from '../../electron/i18n';
import { create } from 'zustand';
import { pickAutoplayTracks } from '../lib/playlist';
import {
  getAsioBridge,
  getRealElectronBridge,
  isElectronRuntime,
  resetDemoBridge,
  setDemoModeActive,
  setDemoSimulation,
  type DemoSimulation
} from '../data/demoData';
import {
  resolveRequestedSource,
  shuffleNext,
  shufflePrevious,
  type ShuffleState
} from '../../electron/playbackRules';
import { EMPTY_GUARD, evaluateEngineReport, type PlaybackGuard } from '../lib/playbackGuard';
import {
  DEFAULT_APP_SETTINGS,
  formatArtists,
  type AppSettings,
  type AppleMusicAuthState,
  type AppView,
  type AsioRemoteDevice,
  type DeviceControlLocalInfo,
  type DiscoverFeed,
  type LibrarySnapshot,
  type PlaybackSource,
  type PlaybackStreamInfo,
  type Playlist,
  type PlaylistPatch,
  type PlaylistTarget,
  type RemoteCommandPayload,
  type RemotePlaybackState,
  type RepeatMode,
  type SpotifyAuthState,
  type SpotifyDevice,
  type Track,
  type YouTubeMusicAuthState
} from '../types/asio';

const audio = new Audio();
audio.preload = 'auto';

/** Keeps audio output completely muted when developer mode and silent lock are both enabled. */
function isSilentLockActive(settings: AppSettings): boolean {
  return settings.developerMode && settings.devSilentLock;
}

function applySilentLock(settings: AppSettings): void {
  audio.muted = isSilentLockActive(settings);
}

/** Volume level (0–100) to send to the Spotify / YouTube Music web engines. */
function engineVolumePct(settings: AppSettings, muted: boolean, volume: number): number {
  return isSilentLockActive(settings) || muted ? 0 : Math.round(volume * 100);
}

/** Simulation only applies when developer mode and demo mode are both enabled. */
function toDemoSimulation(settings: AppSettings): DemoSimulation {
  const active = settings.developerMode && settings.demoMode;
  return {
    latencyMs: active ? settings.demoLatencyMs : 0,
    failPlayback: active && settings.demoFailPlayback,
    failSync: active && settings.demoFailSync
  };
}

function updateMediaSessionTrack(track: Track | null): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') {
    return;
  }
  if (!track) {
    navigator.mediaSession.metadata = null;
    return;
  }
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: formatArtists(track.artists),
      album: track.albumTitle ?? 'ASIO',
      artwork: track.artworkUrl ? [{ src: track.artworkUrl, sizes: '512x512' }] : []
    });
  } catch {
    // Ignore unsupported artwork scheme errors
  }
}

function updateMediaSessionState(isPlaying: boolean, currentTimeMs: number, durationMs: number, rate: number): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    if (durationMs > 0 && 'setPositionState' in navigator.mediaSession) {
      const durationSec = Math.max(1, durationMs / 1000);
      const posSec = Math.min(durationSec, Math.max(0, currentTimeMs / 1000));
      navigator.mediaSession.setPositionState({
        duration: durationSec,
        playbackRate: rate,
        position: posSec
      });
    }
  } catch {
    // Ignore MediaSession position errors
  }
}

export type RightPanelTab = 'now' | 'upnext' | 'lyrics';
export type PlaylistDialogState = { mode: 'create'; track?: Track } | { mode: 'edit'; playlistId: string } | null;
export type FullscreenTab = 'artwork' | 'artist' | 'lyrics';

export type DevLogLevel = 'info' | 'warn' | 'error';
export interface DevLogEntry {
  id: number;
  ts: number;
  level: DevLogLevel;
  message: string;
}
const DEV_LOG_LIMIT = 60;
const FRIENDLY_PLAYBACK_ERROR = t('This song can\'t be played right now. Try another version.');
let devLogSeq = 0;

interface AppState {
  // Navigation & UI
  view: AppView;
  searchQuery: string;
  isSidebarCollapsed: boolean;
  isQueueOpen: boolean;
  /** The window is the mini player. */
  isMini: boolean;
  toggleMini: () => Promise<void>;
  rightPanelTab: RightPanelTab;
  isFullscreenOpen: boolean;
  fullscreenTab: FullscreenTab;
  altSourceTrack: Track | null;
  infoTrack: Track | null;
  toastMessage: string | null;

  // Auth & Library
  spotifyAuth: SpotifyAuthState;
  appleAuth: AppleMusicAuthState;
  ytMusicAuth: YouTubeMusicAuthState;
  library: LibrarySnapshot;
  discoverFeed: DiscoverFeed | null;
  isLoadingDiscover: boolean;
  isSyncingSpotify: boolean;
  isSyncingAll: boolean;

  // Settings
  settings: AppSettings;
  isBootstrapped: boolean;
  isElectron: boolean;
  devLog: DevLogEntry[];

  // Playback
  activeEngine: 'html5' | 'spotify' | 'ytmusic' | 'remote';
  localDeviceInfo: DeviceControlLocalInfo | null;
  remoteDevices: AsioRemoteDevice[];
  activeRemoteDeviceId: string | null;
  spotifyDeviceName: string | null;
  spotifyDevices: SpotifyDevice[];
  selectedSpotifyDeviceId: string | null;
  spotifyNeedsDevice: boolean;
  /** Song awaiting user choice when Spotify cannot play inside ASIO. */
  spotifyFallbackPrompt: { title: string; resumeSec: number; reason?: string } | null;
  chooseSpotifyFallback: (choice: 'ytmusic' | 'app', remember: boolean) => void;
  dismissSpotifyFallback: () => void;
  sleepTimerEndsAt: number | null;
  sleepTimerEndOfTrack: boolean;
  isShortcutsOpen: boolean;
  queue: Track[];
  currentIndex: number;
  currentTrack: Track | null;
  currentStreamInfo: PlaybackStreamInfo | null;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTimeMs: number;
  durationMs: number;
  volume: number;
  isMuted: boolean;
  isShuffled: boolean;
  repeatMode: RepeatMode;
  playbackError: string | null;

  // Actions
  init: () => Promise<void>;
  setView: (view: AppView) => void;
  setSearchQuery: (q: string) => void;
  toggleSidebarCollapsed: () => void;
  toggleQueue: (tab?: RightPanelTab) => void;
  setRightPanelTab: (tab: RightPanelTab) => void;
  openFullscreen: (tab?: FullscreenTab) => void;
  closeFullscreen: () => void;
  setFullscreenTab: (tab: FullscreenTab) => void;
  openAltSourceModal: (track: Track | null) => void;
  openTrackInfo: (track: Track | null) => void;
  showToast: (msg: string) => void;
  /** Opens the artist page; searches by name if no Spotify ID is available. */
  openArtist: (artist: { id: string; name: string }) => Promise<void>;
  /** Opens the track's album page; searches by title if no album ID is available. */
  openAlbum: (track: Track) => Promise<void>;

  // Auth & Library Actions
  refreshAuth: () => Promise<void>;
  refreshLibrary: () => Promise<void>;
  connectSpotify: (clientId?: string) => Promise<void>;
  connectSpotifyWeb: () => Promise<void>;
  disconnectSpotify: () => Promise<void>;
  connectAppleMusic: (developerToken: string, musicUserToken: string, storefront?: string) => Promise<void>;
  connectAppleMusicWeb: (storefront?: string) => Promise<void>;
  disconnectAppleMusic: () => Promise<void>;
  connectYouTubeMusicWeb: (clientId?: string, clientSecret?: string) => Promise<void>;
  disconnectYouTubeMusic: () => Promise<void>;
  importPlaylistUrl: (url: string) => Promise<Playlist | undefined>;
  setLibrarySnapshot: (snapshot: LibrarySnapshot) => void;
  refreshDiscover: (force?: boolean) => Promise<void>;
  syncSpotifyPlaylists: () => Promise<void>;
  syncAllPlatforms: () => Promise<void>;
  retryFailedSync: () => Promise<void>;
  setAutoSyncInterval: (minutes: number) => Promise<void>;
  mergePlaylists: (title: string, sourcePlaylistIds: string[]) => Promise<void>;
  pushPlaylistToConnected: (playlistId: string) => Promise<void>;
  toggleFavorite: (track: Track) => Promise<void>;
  playlistDialog: PlaylistDialogState;
  /** Page navigation history (back/forward) */
  viewHistory: AppView[];
  viewFuture: AppView[];
  goBack: () => void;
  goForward: () => void;
  moveInQueue: (from: number, to: number) => void;
  clearUpcoming: () => void;
  openPlaylistDialog: (state: PlaylistDialogState) => void;
  closePlaylistDialog: () => void;
  updatePlaylist: (playlistId: string, patch: PlaylistPatch) => Promise<void>;
  reorderPlaylist: (playlistId: string, canonicalIds: string[]) => Promise<void>;
  createPlaylist: (
    title: string,
    options?: { description?: string; target?: PlaylistTarget } & PlaylistPatch
  ) => Promise<Playlist | undefined>;
  renamePlaylist: (playlistId: string, title: string) => Promise<void>;
  deletePlaylist: (playlistId: string) => Promise<void>;
  addToPlaylist: (playlistId: string, track: Track) => Promise<void>;
  removeFromPlaylist: (playlistId: string, canonicalId: string) => Promise<void>;

  // Local Music ("My Computer") Actions
  pickLocalFiles: () => Promise<void>;
  pickLocalFolder: () => Promise<void>;
  importLocalPaths: (paths: string[]) => Promise<void>;
  rescanLocalFolders: () => Promise<void>;
  removeLocalFolder: (folderPath: string) => Promise<void>;
  removeLocalTrack: (canonicalId: string) => Promise<void>;
  showTrackInFolder: (filePath: string) => Promise<void>;
  bindLocalFileToTrack: (track: Track) => Promise<void>;
  /** Global source selection from the source menu; does not persist a per-track preference. */
  selectPlaybackSource: (mode: PlaybackSource | 'auto') => Promise<void>;
  overrideTrackYtSource: (track: Track, ytVideoId: string) => Promise<void>;

  // Settings Actions
  updateSettings: (
    patch: Partial<AppSettings>,
    options?: { deferSourceReload?: boolean }
  ) => Promise<void>;
  clearAudioCache: () => Promise<void>;
  toggleDemoMode: () => Promise<void>;
  resetDemoData: () => Promise<void>;
  toggleDeveloperMode: () => Promise<void>;
  logDev: (message: string, level?: DevLogLevel) => void;
  clearDevLog: () => void;

  // Playback Actions
  refreshDevices: () => Promise<void>;
  regenerateDevicePin: () => Promise<void>;
  pairDevice: (host: string, port: number, pin: string) => Promise<void>;
  unpairDevice: (deviceId: string) => Promise<void>;
  setActiveRemoteDevice: (deviceId: string | null) => void;
  transferPlaybackToDevice: (deviceId: string) => Promise<void>;
  pullPlaybackFromDevice: (deviceId: string) => Promise<void>;
  syncDeviceLibrary: (deviceId: string) => Promise<void>;
  setSleepTimerMinutes: (minutes: number | null) => void;
  setSleepTimerEndOfTrack: (enabled: boolean) => void;
  toggleShortcutsModal: (open?: boolean) => void;
  refreshSpotifyDevices: () => Promise<SpotifyDevice[]>;
  ensureSpotifyPremiumReady: () => Promise<boolean>;
  setSelectedSpotifyDevice: (deviceId: string | null) => void;
  openSpotifyClient: () => Promise<void>;
  playQueue: (tracks: Track[], startIndex?: number) => Promise<void>;
  playNext: (track: Track) => void;
  addToQueue: (track: Track) => void;
  removeFromQueue: (queueIndex: number) => void;
  togglePlayPause: () => void;
  seekTo: (ms: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  skipNext: () => void;
  skipPrevious: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  reloadCurrentTrack: () => Promise<void>;
}

let audioListenersBound = false;
let mediaSessionBound = false;
let initPromise: Promise<void> | null = null;
let unsubscribeLibraryUpdates: (() => void) | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let volumeSaveTimer: ReturnType<typeof setTimeout> | null = null;
let spotifyPollTimer: ReturnType<typeof setInterval> | null = null;
let ytMusicPollTimer: ReturnType<typeof setInterval> | null = null;
let spotifySeekTimer: ReturnType<typeof setTimeout> | null = null;
let spotifyVolumeTimer: ReturnType<typeof setTimeout> | null = null;
let volumeSentAt = 0;
/** Minimum interval between volume commands sent to the engine while dragging. */
const VOLUME_THROTTLE_MS = 100;
let sleepTimerTimeout: ReturnType<typeof setTimeout> | null = null;
let unsubscribeDevicesUpdated: (() => void) | null = null;
let unsubscribeTray: (() => void) | null = null;
let unsubscribeIncomingCommands: (() => void) | null = null;
let lastStateReportAt = 0;
let loadSeq = 0;
let spotifyPlayPending = false;
/** If "Always" is not checked, the choice lasts until the app closes. */
let sessionSpotifyFallback: 'ytmusic' | 'app' | null = null;
/** Active load; while in flight, Play/Pause and seek only update intent. */
let pendingLoad: { seq: number; wantsPlay: boolean; seekMs: number | null } | null = null;
let playbackGuard: PlaybackGuard = EMPTY_GUARD;
/** Source changed while paused; Play must not resume the old audio. */
let sourceReloadNeeded = false;
/** Song playing via YouTube Music instead of Spotify (avoid reloading on every Play). */
let spotifyFallbackTrackId: string | null = null;
let shuffleState: ShuffleState = { history: [], upNext: [] };
/** Explicit per-track source selections made during this session. */
const sessionPins = new Set<string>();

export function isSessionPinned(canonicalId: string): boolean {
  return sessionPins.has(canonicalId);
}

function isSpotifySourceActive(track: Track, settings: AppSettings): boolean {
  if (settings.demoMode) return false;
  return resolveRequestedSource(track, settings, isSessionPinned(track.canonicalId)) === 'spotify';
}

/** Source key that triggers reloading the playing track when it changes. */
function sourceKey(track: Track, settings: AppSettings): string {
  const requested = resolveRequestedSource(track, settings, isSessionPinned(track.canonicalId));
  return requested === 'auto' ? `auto:${settings.preferredPrimarySource}` : requested;
}

function lockSeek(targetMs: number): void {
  playbackGuard = { ...playbackGuard, seek: { targetMs, issuedAt: Date.now() } };
}

function lockPlayState(isPlaying: boolean): void {
  playbackGuard = { ...playbackGuard, play: { isPlaying, issuedAt: Date.now() } };
}

/**
 * When Spotify Premium connects, play from Spotify without manual setup.
 * Only applied if the source selection has never been changed (automatic).
 */
async function useSpotifyAsDefaultSource(auth: { isConnected: boolean; isPremium?: boolean }): Promise<void> {
  const { settings, updateSettings } = useAppStore.getState();
  if (!auth.isConnected || auth.isPremium === false) return;
  if (!settings.autoSourceSelect || settings.preferredPrimarySource !== 'local') return;
  await updateSettings({ preferredPrimarySource: 'spotify', spotifyDefaultApplied: true });
}

let autoplayInFlight = false;

/** When the queue ends: tracks from the same and similar artists, falling back to library tracks. */
async function continueWithSimilar(): Promise<void> {
  if (autoplayInFlight) return;
  autoplayInFlight = true;
  try {
    const state = useAppStore.getState();
    const current = state.currentTrack;
    if (!current) return;
    const bridge = getAsioBridge();
    let candidates: Track[] = [];
    try {
      const artist = current.artists[0];
      const spotifyId = artist?.id.startsWith('sp:') ? artist.id.slice(3) : '';
      const artistId = /^[0-9A-Za-z]{22}$/.test(spotifyId)
        ? spotifyId
        : artist?.id.startsWith('demo_artist:')
          ? artist.id
          : artist
            ? await bridge.catalog.findArtist(artist.name)
            : null;
      if (artistId) {
        const page = await bridge.catalog.getArtist(artistId);
        const related = page.related.length
          ? await bridge.catalog.getArtist(page.related[Math.floor(Math.random() * Math.min(5, page.related.length))].id)
          : null;
        candidates = [...page.topTracks, ...(related?.topTracks ?? [])];
      }
    } catch (err) {
      state.logDev(`Autoplay: ${err instanceof Error ? err.message : String(err)}`, 'warn');
    }
    let picked = pickAutoplayTracks(state.queue, candidates);
    if (picked.length === 0) {
      const { favorites, recentTracks, playlists } = state.library;
      picked = pickAutoplayTracks(state.queue, [...favorites, ...recentTracks, ...playlists.flatMap((p) => p.tracks)]);
    }
    const latest = useAppStore.getState();
    // Do not interrupt if the user selected another song while waiting
    if (latest.currentTrack?.canonicalId !== current.canonicalId) return;
    if (picked.length === 0) {
      useAppStore.setState({ isPlaying: false });
      return;
    }
    useAppStore.setState({ queue: [...latest.queue, ...picked] });
    useAppStore.getState().showToast(t('Continuing with similar songs'));
    useAppStore.getState().skipNext();
  } finally {
    autoplayInFlight = false;
  }
}

let lastMedia = { action: '', at: 0 };
function runMediaAction(action: 'toggle' | 'next' | 'prev'): void {
  const now = Date.now();
  if (lastMedia.action === action && now - lastMedia.at < 400) return;
  lastMedia = { action, at: now };
  const state = useAppStore.getState();
  if (action === 'toggle') state.togglePlayPause();
  else if (action === 'next') state.skipNext();
  else state.skipPrevious();
}

export const useAppStore = create<AppState>((set, get) => {
  const stopSpotifyPoll = () => {
    if (spotifyPollTimer) {
      clearInterval(spotifyPollTimer);
      spotifyPollTimer = null;
    }
  };

  const stopYtMusicPoll = () => {
    if (ytMusicPollTimer) {
      clearInterval(ytMusicPollTimer);
      ytMusicPollTimer = null;
    }
  };

  /** Syncs the web engine volume with the current lock/mute/volume state. */
  const syncWebEngineVolume = (engine: 'spotify' | 'ytmusic') => {
    // Prevent a pending slider command from sending a stale value later
    if (spotifyVolumeTimer) {
      clearTimeout(spotifyVolumeTimer);
      spotifyVolumeTimer = null;
    }
    const { settings, isMuted, volume } = get();
    const playback = getAsioBridge().playback;
    void playback[engine].setVolume(engineVolumePct(settings, isMuted, volume)).catch(() => {});
  };

  /** Applies the current volume if it changed while the engine was starting. */
  const syncVolumeAfterStart = (engine: 'spotify' | 'ytmusic', sentPct: number) => {
    const { settings, isMuted, volume } = get();
    if (engineVolumePct(settings, isMuted, volume) !== sentPct) {
      syncWebEngineVolume(engine);
    }
  };

  /** Invalidates any in-flight load and pending commands. */
  const cancelPendingLoad = () => {
    loadSeq++;
    pendingLoad = null;
    spotifyPlayPending = false;
    playbackGuard = EMPTY_GUARD;
    if (spotifySeekTimer) clearTimeout(spotifySeekTimer);
  };

  const finishLoad = (seq: number) => {
    if (pendingLoad?.seq !== seq) return null;
    const intent = pendingLoad;
    pendingLoad = null;
    return intent;
  };

  /** Engine started: ignore stale status reports and apply commands queued during load. */
  const completeEngineStart = (seq: number, resumeSec: number) => {
    lockPlayState(true);
    if (resumeSec > 0.5) lockSeek(resumeSec * 1000);
    const intent = finishLoad(seq);
    if (!intent) return;
    if (intent.seekMs !== null) get().seekTo(intent.seekMs);
    if (!intent.wantsPlay) get().togglePlayPause();
  };

  const currentPositionSec = () =>
    pendingLoad || get().activeEngine === 'spotify' || get().activeEngine === 'ytmusic'
      ? get().currentTimeMs / 1000
      : audio.currentTime;

  /** Remote device reports can also stay stale briefly after a seek or pause. */
  const guardRemoteState = (remote: { currentTimeMs: number; isPlaying: boolean }) => {
    const verdict = evaluateEngineReport(
      playbackGuard,
      { progressMs: remote.currentTimeMs, isPlaying: remote.isPlaying },
      Date.now()
    );
    playbackGuard = verdict.guard;
    return verdict.stale
      ? { currentTimeMs: get().currentTimeMs, isPlaying: get().isPlaying }
      : { currentTimeMs: remote.currentTimeMs, isPlaying: remote.isPlaying };
  };

  /** Captures the context at poll request time; late responses are completely ignored. */
  const capturePollContext = (engine: 'spotify' | 'ytmusic', canonicalId: string) => {
    const seqAtRequest = loadSeq;
    return () => {
      const cur = get();
      return (
        loadSeq !== seqAtRequest ||
        cur.activeEngine !== engine ||
        cur.currentTrack?.canonicalId !== canonicalId
      );
    };
  };

  const startYtMusicPoll = (expectedVideoId: string) => {
    stopYtMusicPoll();
    let lastProgressMs = 0;
    let wasPlaying = true;
    let advancing = false;

    ytMusicPollTimer = setInterval(() => {
      const st = get();
      if (st.activeEngine !== 'ytmusic' || !st.currentTrack) {
        stopYtMusicPoll();
        return;
      }
      const isStaleResponse = capturePollContext('ytmusic', st.currentTrack.canonicalId);

      void getAsioBridge()
        .playback.ytmusic.getState()
        .then((remote) => {
          if (isStaleResponse()) return;
          const cur = get();
          if (!cur.currentTrack || !remote) return;
          if (remote.videoId && expectedVideoId && remote.videoId !== expectedVideoId) return;

          const verdict = evaluateEngineReport(playbackGuard, remote, Date.now());
          if (verdict.stale) return;
          playbackGuard = verdict.guard;
          if (verdict.settledSeekMs !== null) lastProgressMs = verdict.settledSeekMs;
          if (verdict.settledPlaying !== null) wasPlaying = verdict.settledPlaying;

          const dur = remote.durationMs > 0 ? remote.durationMs : cur.durationMs;
          const endedNaturally =
            !advancing &&
            !remote.isAdShowing &&
            wasPlaying &&
            !remote.isPlaying &&
            dur > 0 &&
            lastProgressMs >= Math.max(1000, dur - 2500);

          if (endedNaturally) {
            advancing = true;
            stopYtMusicPoll();
            if (cur.sleepTimerEndOfTrack) {
              set({ isPlaying: false, sleepTimerEndOfTrack: false });
              cur.showToast(t('Sleep timer: song ended, playback paused.'));
              return;
            }
            if (cur.repeatMode === 'one') {
              void loadAndPlayIndex(cur.queue, cur.currentIndex, 0);
            } else {
              cur.skipNext();
            }
            return;
          }

          wasPlaying = remote.isPlaying;
          lastProgressMs = remote.progressMs;
          set({
            isPlaying: remote.isPlaying,
            currentTimeMs: remote.progressMs,
            durationMs: dur
          });
          updateMediaSessionState(remote.isPlaying, remote.progressMs, dur, cur.settings.playbackRate);
        })
        .catch(() => {});
    }, 1000);
  };

  const startSpotifyPoll = (expectedSpotifyId: string) => {
    stopSpotifyPoll();
    let lastProgressMs = 0;
    let wasPlaying = true;
    let advancing = false;
    let mismatchCount = 0;

    /** Reflects a track selected externally (e.g., from a phone) in the UI and queue. */
    const adoptRemoteTrack = async (remoteId: string, isStale: () => boolean) => {
      const known = get().queue.find((q) => q.spotifyId === remoteId);
      const track = await getAsioBridge()
        .playback.spotify.getTrack(remoteId)
        .catch((err: unknown) => {
          get().logDev(`Could not fetch track info: ${err instanceof Error ? err.message : String(err)}`, 'warn');
          return null;
        });
      const next = known ?? track;
      const cur = get();
      if (isStale() || !next || !cur.currentTrack || cur.activeEngine !== 'spotify') {
        mismatchCount = 0;
        return;
      }
      let index = cur.queue.findIndex((q) => q.spotifyId === remoteId);
      let queue = cur.queue;
      if (index < 0) {
        index = cur.currentIndex + 1;
        queue = [...cur.queue.slice(0, index), next, ...cur.queue.slice(index)];
      }
      set({
        queue,
        currentIndex: index,
        currentTrack: next,
        durationMs: next.durationMs,
        currentTimeMs: 0,
        playbackError: null,
        currentStreamInfo: cur.currentStreamInfo
          ? { ...cur.currentStreamInfo, canonicalId: next.canonicalId }
          : null
      });
      updateMediaSessionTrack(next);
      startSpotifyPoll(remoteId);
    };

    spotifyPollTimer = setInterval(() => {
      const st = get();
      if (st.activeEngine !== 'spotify' || !st.currentTrack) {
        stopSpotifyPoll();
        return;
      }
      const isStaleResponse = capturePollContext('spotify', st.currentTrack.canonicalId);

      void getAsioBridge()
        .playback.spotify.getState()
        .then((remote) => {
          if (isStaleResponse()) return;
          const cur = get();
          if (!cur.currentTrack || !remote) return;

          if (remote.trackId && expectedSpotifyId && remote.trackId !== expectedSpotifyId) {
            const finished =
              !advancing &&
              wasPlaying &&
              cur.durationMs > 0 &&
              lastProgressMs >= cur.durationMs - 5000;
            // Do not interrupt if the user changed the song from the Spotify app
            if (!finished) {
              // Ignore brief stale reports; adopt persistent mismatches (e.g., selection from a phone)
              if (++mismatchCount === 2) void adoptRemoteTrack(remote.trackId, isStaleResponse);
              return;
            }
            advancing = true;
            stopSpotifyPoll();
      stopYtMusicPoll();
      void getAsioBridge().playback.ytmusic.stop().catch(() => {});
            if (cur.sleepTimerEndOfTrack) {
              void getAsioBridge().playback.spotify.pause().catch(() => {});
              set({ isPlaying: false, sleepTimerEndOfTrack: false });
            } else if (cur.repeatMode === 'one') {
              void loadAndPlayIndex(cur.queue, cur.currentIndex, 0);
            } else {
              cur.skipNext();
            }
            return;
          }

          mismatchCount = 0;
          const verdict = evaluateEngineReport(playbackGuard, remote, Date.now());
          if (verdict.stale) return;
          playbackGuard = verdict.guard;
          if (verdict.settledSeekMs !== null) lastProgressMs = verdict.settledSeekMs;
          if (verdict.settledPlaying !== null) wasPlaying = verdict.settledPlaying;

          const dur = remote.durationMs > 0 ? remote.durationMs : cur.durationMs;
          const endedNaturally =
            !advancing &&
            wasPlaying &&
            !remote.isPlaying &&
            ((remote.progressMs === 0 && lastProgressMs > 3000) ||
              (dur > 0 && lastProgressMs >= Math.max(1000, dur - 3000) && remote.progressMs <= 2000));

          if (endedNaturally) {
            advancing = true;
            stopSpotifyPoll();
      stopYtMusicPoll();
      void getAsioBridge().playback.ytmusic.stop().catch(() => {});
            if (cur.sleepTimerEndOfTrack) {
              set({ isPlaying: false, sleepTimerEndOfTrack: false });
              cur.showToast(t('Sleep timer: song ended, playback paused.'));
              return;
            }
            if (cur.repeatMode === 'one') {
              void loadAndPlayIndex(cur.queue, cur.currentIndex, 0);
            } else {
              cur.skipNext();
            }
            return;
          }

          wasPlaying = remote.isPlaying;
          lastProgressMs = remote.progressMs;
          set({
            isPlaying: remote.isPlaying,
            currentTimeMs: remote.progressMs,
            durationMs: dur,
            spotifyDeviceName: remote.deviceName ?? cur.spotifyDeviceName
          });
          updateMediaSessionState(remote.isPlaying, remote.progressMs, dur, 1);
        })
        .catch(() => {
          // Ignore transient polling failures
        });
    }, 1000);
  };
  const persistPlaybackPrefs = (patch: Partial<AppSettings>) => {
    const settingsSource = getRealElectronBridge() ?? getAsioBridge();
    void settingsSource.settings.update(patch).then((saved) => {
      const electron = isElectronRuntime();
      set({ settings: electron ? saved : { ...saved, demoMode: true } });
    });
  };

  const refreshStreamInfo = async (track: Track | null) => {
    if (!track) {
      set({ currentStreamInfo: null });
      return;
    }
    try {
      const info = await getAsioBridge().playback.getStreamInfo(track);
      if (get().currentTrack?.canonicalId === track.canonicalId) {
        set({ currentStreamInfo: info });
      }
    } catch {
      // ignore stream info lookup errors
    }
  };

  const bindAudioListeners = () => {
    if (audioListenersBound) return;
    audioListenersBound = true;

    audio.addEventListener('playing', () => {
      if (pendingLoad && !pendingLoad.wantsPlay) return;
      set({ isPlaying: true, isBuffering: false, playbackError: null });
      const st = get();
      updateMediaSessionState(true, st.currentTimeMs, st.durationMs, st.settings.playbackRate);
      void refreshStreamInfo(st.currentTrack);
    });
    audio.addEventListener('pause', () => {
      // Releasing the old source must not clobber a new load or web engine state
      const engine = get().activeEngine;
      if (pendingLoad || engine === 'spotify' || engine === 'ytmusic') return;
      set({ isPlaying: false });
      const st = get();
      updateMediaSessionState(false, st.currentTimeMs, st.durationMs, st.settings.playbackRate);
    });
    // Idle HTML5 element must not clobber buffering state while Spotify / YouTube Music is playing
    audio.addEventListener('waiting', () => {
      if (get().activeEngine === 'html5') set({ isBuffering: true });
    });
    audio.addEventListener('canplay', () => {
      if (get().activeEngine === 'html5') set({ isBuffering: false });
    });
    audio.addEventListener('timeupdate', () => {
      if (!audio.getAttribute('src') || get().activeEngine !== 'html5') return;
      const nextTime = audio.currentTime * 1000;
      const nextDur =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration * 1000
          : get().currentTrack?.durationMs ?? 0;
      set({ currentTimeMs: nextTime, durationMs: nextDur });
    });
    audio.addEventListener('ended', () => {
      const { repeatMode, sleepTimerEndOfTrack } = get();
      if (sleepTimerEndOfTrack) {
        audio.pause();
        set({ isPlaying: false, sleepTimerEndOfTrack: false });
        get().showToast(t('Sleep timer: song ended, playback paused.'));
        return;
      }
      if (repeatMode === 'one') {
        audio.currentTime = 0;
        void audio.play();
      } else {
        get().skipNext();
      }
    });
    audio.addEventListener('error', () => {
      if (!audio.getAttribute('src')) return;
      set({
        isPlaying: false,
        isBuffering: false,
        playbackError: FRIENDLY_PLAYBACK_ERROR
      });
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        if (!get().settings.demoMode) {
          void get().retryFailedSync();
        }
      });
    }

    if (!mediaSessionBound && typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      mediaSessionBound = true;
      const safeSetHandler = (action: MediaSessionAction, fn: MediaSessionActionHandler) => {
        try {
          navigator.mediaSession.setActionHandler(action, fn);
        } catch {
          // ignore unsupported action
        }
      };
      safeSetHandler('play', () => {
        if (!get().isPlaying) get().togglePlayPause();
      });
      safeSetHandler('pause', () => {
        if (get().isPlaying) get().togglePlayPause();
      });
      safeSetHandler('previoustrack', () => runMediaAction('prev'));
      safeSetHandler('nexttrack', () => runMediaAction('next'));
      safeSetHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          get().seekTo(details.seekTime * 1000);
        }
      });
      safeSetHandler('seekbackward', (details) => {
        const offset = (details.seekOffset ?? 10) * 1000;
        get().seekTo(Math.max(0, get().currentTimeMs - offset));
      });
      safeSetHandler('seekforward', (details) => {
        const offset = (details.seekOffset ?? 10) * 1000;
        get().seekTo(Math.min(get().durationMs, get().currentTimeMs + offset));
      });
    }
  };

  const loadAndPlayIndex = async (tracks: Track[], index: number, resumeSec = 0) => {
    const track = tracks[index];
    if (!track) return;
    const seq = ++loadSeq;
    const previousEngine = get().activeEngine;
    const wasSpotify = previousEngine === 'spotify' || spotifyPlayPending;
    spotifyPlayPending = false;
    pendingLoad = { seq, wantsPlay: true, seekMs: null };
    playbackGuard = EMPTY_GUARD;
    sourceReloadNeeded = false;
    spotifyFallbackTrackId = null;
    // Prevent commands, polls, and audio from the previous track from leaking into the new one
    if (spotifySeekTimer) clearTimeout(spotifySeekTimer);
    stopSpotifyPoll();
    stopYtMusicPoll();
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    if (previousEngine === 'ytmusic') {
      void getAsioBridge().playback.ytmusic.pause().catch(() => {});
    }

    // Optimistic UI: selection and button state do not wait for the engine response
    set({
      queue: tracks,
      currentIndex: index,
      currentTrack: track,
      activeEngine: 'html5',
      currentStreamInfo: null,
      isPlaying: true,
      isBuffering: true,
      currentTimeMs: resumeSec * 1000,
      durationMs: track.durationMs,
      playbackError: null,
      spotifyFallbackPrompt: null
    });

    updateMediaSessionTrack(track);
    void refreshStreamInfo(track);

    const { logDev, settings, spotifyAuth, volume, isMuted, selectedSpotifyDeviceId } = get();
    applySilentLock(settings);
    logDev(`Preparing track: ${track.title} (${track.canonicalId})`);

    if (isSpotifySourceActive(track, settings)) {
      void getAsioBridge().playback.ytmusic.stop().catch(() => {});

      /** Stay on Spotify: do not switch sources, and do not let the previous song keep playing. */
      const stopAfterSpotifyFailure = () => {
        finishLoad(seq);
        if (wasSpotify) {
          void getAsioBridge().playback.spotify.pause().catch(() => {});
        }
      };
      const playFromYtMusicInstead = async (notice: string) => {
        if (wasSpotify) {
          void getAsioBridge().playback.spotify.pause().catch(() => {});
        }
        spotifyFallbackTrackId = track.canonicalId;
        set({ spotifyNeedsDevice: false, spotifyDeviceName: null });
        get().showToast(notice);
        await playThroughAudio(track, seq, resumeSec, 'ytmusic');
      };

      const accountError = !spotifyAuth.isConnected
        ? t('Connect your Spotify Premium account to play from Spotify.')
        : spotifyAuth.isPremium === false
          ? t('A Spotify Premium account is required to play from Spotify.')
          : null;
      if (accountError) {
        stopAfterSpotifyFailure();
        set({
          isPlaying: false,
          isBuffering: false,
          spotifyNeedsDevice: false,
          playbackError: accountError
        });
        get().showToast(accountError);
        return;
      }

      const effectiveVolPct = engineVolumePct(settings, isMuted, volume);

      const fallback =
        settings.spotifyFallback === 'ask' ? sessionSpotifyFallback : settings.spotifyFallback;

      try {
        spotifyPlayPending = true;
        const res = await getAsioBridge().playback.spotify.play(
          track,
          Math.round(resumeSec * 1000),
          selectedSpotifyDeviceId ?? undefined,
          effectiveVolPct,
          fallback === 'app'
        );
        // Initial confirmation can take a while; ignore the result if another song was selected meanwhile
        if (seq !== loadSeq) return;
        spotifyPlayPending = false;
        if (res.errorCode === 'SUPERSEDED') {
          finishLoad(seq);
          set({ isPlaying: false, isBuffering: false });
          return;
        }
        // Only returned when searches succeed and the song is not found
        if (res.errorCode === 'TRACK_NOT_FOUND') {
          logDev(`Not in Spotify catalog: ${track.canonicalId}`, 'warn');
          await playFromYtMusicInstead(
            t('This song was not found on Spotify; playing from YouTube Music.')
          );
          return;
        }
        if (res.errorCode === 'FALLBACK_CHOICE_REQUIRED') {
          if (fallback === 'ytmusic') {
            await playFromYtMusicInstead(
              t('Playing from YouTube Music as chosen (Spotify could not play inside ASIO).')
            );
            return;
          }
          stopAfterSpotifyFailure();
          set({
            spotifyNeedsDevice: false,
            spotifyDeviceName: null,
            isPlaying: false,
            isBuffering: false,
            spotifyFallbackPrompt: { title: track.title, resumeSec, reason: res.message }
          });
          return;
        }
        if (!res.ok) {
          stopAfterSpotifyFailure();
          if (res.errorCode === 'PREMIUM_REQUIRED') {
            void get().refreshAuth();
          }
          const msg = res.message ?? FRIENDLY_PLAYBACK_ERROR;
          logDev(
            `Spotify playback error [${res.errorCode ?? '?'}]: ${res.detail ?? msg}`,
            'error'
          );
          set({
            isPlaying: false,
            isBuffering: false,
            spotifyNeedsDevice: res.errorCode === 'NO_ACTIVE_DEVICE',
            playbackError: msg
          });
          get().showToast(msg);
          return;
        }

        const formatLabel = res.deviceName
          ? `Spotify Premium · ${res.deviceName}`
          : 'Spotify Premium';
        set({
          activeEngine: 'spotify',
          isPlaying: true,
          isBuffering: false,
          playbackError: null,
          spotifyNeedsDevice: false,
          spotifyDeviceName: res.deviceName ?? null,
          currentStreamInfo: {
            canonicalId: track.canonicalId,
            activeSource: 'spotify',
            formatLabel,
            deviceName: res.deviceName
          }
        });
        syncVolumeAfterStart('spotify', effectiveVolPct);
        updateMediaSessionState(true, resumeSec * 1000, track.durationMs, 1);
        startSpotifyPoll(res.spotifyId ?? track.spotifyId ?? '');
        completeEngineStart(seq, resumeSec);
        void getAsioBridge()
          .library.recordPlay(track)
          .then((snapshot) => set({ library: snapshot }))
          .catch(() => {});
      } catch (err) {
        if (seq !== loadSeq) return;
        spotifyPlayPending = false;
        stopAfterSpotifyFailure();
        const message = err instanceof Error ? err.message : String(err);
        logDev(`Spotify playback error: ${message}`, 'error');
        set({
          isPlaying: false,
          isBuffering: false,
          playbackError: FRIENDLY_PLAYBACK_ERROR
        });
      }
      return;
    }

    if (wasSpotify) {
      void getAsioBridge().playback.spotify.pause().catch(() => {});
      set({ spotifyNeedsDevice: false });
    }

    await playThroughAudio(track, seq, resumeSec);
  };

  const playThroughAudio = async (
    track: Track,
    seq: number,
    resumeSec: number,
    via?: 'ytmusic'
  ) => {
    const { logDev, settings, volume, isMuted } = get();
    try {
      if (isElectronRuntime() && !settings.demoMode) {
        const streamInfo =
          via === 'ytmusic'
            ? { activeSource: 'ytmusic' as const }
            : await getAsioBridge().playback.getStreamInfo(track).catch(() => null);
        if (seq !== loadSeq) return;
        if (streamInfo?.activeSource === 'ytmusic') {
          audio.pause();
          const effectiveVolPct = engineVolumePct(settings, isMuted, volume);
          const webRes = await getAsioBridge().playback.ytmusic.play(
            track,
            Math.round(resumeSec * 1000),
            effectiveVolPct,
            settings.playbackRate
          );
          if (seq !== loadSeq) return;
          if (webRes.errorCode === 'SUPERSEDED') {
            // If canceled without a newer UI request, do not stay stuck in buffering
            finishLoad(seq);
            set({ isPlaying: false, isBuffering: false });
            return;
          }
          if (webRes.ok) {
            set({
              activeEngine: 'ytmusic',
              isPlaying: true,
              isBuffering: false,
              playbackError: null,
              currentStreamInfo: {
                canonicalId: track.canonicalId,
                activeSource: 'ytmusic',
                formatLabel: 'YouTube Music · Web Player'
              }
            });
            syncVolumeAfterStart('ytmusic', effectiveVolPct);
            updateMediaSessionState(true, resumeSec * 1000, track.durationMs, settings.playbackRate);
            startYtMusicPoll(webRes.videoId ?? track.ytVideoId ?? '');
            completeEngineStart(seq, resumeSec);
            void getAsioBridge()
              .library.recordPlay(track)
              .then((snapshot) => set({ library: snapshot }))
              .catch(() => {});
            return;
          }
          logDev(`YouTube Music Web Player falling back: ${webRes.detail ?? webRes.message ?? 'unknown'}`, 'warn');
        }
      }

      stopYtMusicPoll();
      set({ activeEngine: 'html5' });
      const streamUrl = await getAsioBridge().playback.prepareTrackUrl(track, via);
      if (seq !== loadSeq) return;
      const isDirectBlobOrData = streamUrl.startsWith('data:') || streamUrl.startsWith('blob:');
      logDev(
        t('Stream source: {0} • ', isDirectBlobOrData ? t('demo buffer') : t('local audio proxy')) +
          t('silent lock {0}', audio.muted ? 'ON' : 'off')
      );
      audio.src = isDirectBlobOrData ? streamUrl : `${streamUrl}&t=${Date.now()}`;
      audio.volume = get().isMuted ? 0 : get().volume;
      audio.playbackRate = get().settings.playbackRate;
      applySilentLock(get().settings);
      const startSec =
        pendingLoad && pendingLoad.seekMs !== null ? pendingLoad.seekMs / 1000 : resumeSec;
      if (startSec > 0.5) {
        audio.currentTime = startSec;
      }
      const intent = finishLoad(seq);
      if (intent && !intent.wantsPlay) {
        set({ isPlaying: false, isBuffering: false });
        return;
      }
      await audio.play();
      if (seq !== loadSeq) return;
      void refreshStreamInfo(track);
      void getAsioBridge()
        .library.recordPlay(track)
        .then((snapshot) => set({ library: snapshot }))
        .catch(() => {});
    } catch (err) {
      // Not an error if a newer playback request superseded this one.
      if (seq !== loadSeq || (err instanceof DOMException && err.name === 'AbortError')) return;
      finishLoad(seq);
      const message = err instanceof Error ? err.message : String(err);
      logDev(`Playback error: ${message}`, 'error');
      set({
        isPlaying: false,
        isBuffering: false,
        playbackError: FRIENDLY_PLAYBACK_ERROR
      });
    }
  };

  return {
    view: { type: 'home' },
    searchQuery: '',
    isSidebarCollapsed: false,
    isQueueOpen: false,
    isMini: false,
    toggleMini: async () => {
      set({ isMini: await getAsioBridge().window.toggleMini() });
    },
    rightPanelTab: 'upnext',
    playlistDialog: null,
    viewHistory: [],
    viewFuture: [],
    isFullscreenOpen: false,
    fullscreenTab: 'artwork',
    altSourceTrack: null,
    infoTrack: null,
    toastMessage: null,

    spotifyAuth: { isConnected: false, clientId: '' },
    appleAuth: { isConnected: false, storefront: 'tr', hasDeveloperToken: false },
    ytMusicAuth: { isConnected: false },
    library: {
      favorites: [],
      recentTracks: [],
      playlists: [],
      localTracks: [],
      localFolders: [],
      mappingCount: 0,
      syncStatus: {
        pendingCount: 0,
        failedCount: 0,
        lastSyncedAt: null,
        autoSyncIntervalMinutes: 15,
        recentJobs: []
      }
    },
    discoverFeed: null,
    isLoadingDiscover: false,
    isSyncingSpotify: false,
    isSyncingAll: false,

    settings: { ...DEFAULT_APP_SETTINGS },
    isBootstrapped: false,
    isElectron: false,
    devLog: [],

    activeEngine: 'html5',
    localDeviceInfo: null,
    remoteDevices: [],
    activeRemoteDeviceId: null,
    spotifyDeviceName: null,
    spotifyDevices: [],
    selectedSpotifyDeviceId: null,
    spotifyNeedsDevice: false,
    spotifyFallbackPrompt: null,
    sleepTimerEndsAt: null,
    sleepTimerEndOfTrack: false,
    isShortcutsOpen: false,
    queue: [],
    currentIndex: -1,
    currentTrack: null,
    currentStreamInfo: null,
    isPlaying: false,
    isBuffering: false,
    currentTimeMs: 0,
    durationMs: 0,
    volume: 0.85,
    isMuted: false,
    isShuffled: false,
    repeatMode: 'off',
    playbackError: null,

    init: () => {
      if (initPromise) return initPromise;
      initPromise = (async () => {
        bindAudioListeners();
        const electron = isElectronRuntime();
        const settingsSource = getRealElectronBridge() ?? getAsioBridge();
        const bootstrap = await settingsSource.system.getBootstrap();
        let effectiveSettings: AppSettings = electron
          ? bootstrap.settings
          : { ...bootstrap.settings, demoMode: true };

        if (electron && effectiveSettings.demoMode && !effectiveSettings.developerMode) {
          effectiveSettings = await settingsSource.settings.update({ developerMode: true });
        }

        applyLanguage(effectiveSettings.uiLanguage);

        const safeVolume = Math.max(0, Math.min(1, effectiveSettings.volume ?? 0.85));
        const safeMuted = Boolean(effectiveSettings.isMuted);
        audio.volume = safeMuted ? 0 : safeVolume;
        audio.playbackRate = effectiveSettings.playbackRate;
        setDemoModeActive(effectiveSettings.demoMode);
        setDemoSimulation(toDemoSimulation(effectiveSettings));
        applySilentLock(effectiveSettings);

        // Comes from the real bridge; single subscription for the app lifetime
        window.asio?.auth.onSpotifyChanged?.((state) => {
          if (!get().settings.demoMode) set({ spotifyAuth: state });
        });

        unsubscribeLibraryUpdates?.();
        unsubscribeLibraryUpdates = getAsioBridge().library.onLibraryUpdated((snapshot) => {
          if (!get().settings.demoMode) {
            set({ library: snapshot });
          }
        });
        unsubscribeDevicesUpdated?.();
        unsubscribeDevicesUpdated = getAsioBridge().devices.onDevicesUpdated((devices) => {
          const activeId = get().activeRemoteDeviceId;
          const activePeer = activeId ? devices.find((d) => d.deviceId === activeId) : undefined;
          if (activePeer?.playbackState && get().activeEngine === 'remote') {
            const st = activePeer.playbackState;
            set({
              remoteDevices: devices,
              currentTrack: st.currentTrack,
              queue: st.queue,
              currentIndex: st.currentIndex,
              ...guardRemoteState(st),
              isBuffering: st.isBuffering,
              durationMs: st.durationMs,
              volume: st.volume,
              isMuted: st.isMuted,
              isShuffled: st.isShuffled,
              repeatMode: st.repeatMode,
              currentStreamInfo: st.currentTrack
                ? {
                    canonicalId: st.currentTrack.canonicalId,
                    activeSource: 'remote',
                    formatLabel: activePeer.deviceName,
                    deviceName: activePeer.deviceName
                  }
                : null
            });
          } else {
            set({ remoteDevices: devices });
          }
        });
        unsubscribeIncomingCommands?.();
        unsubscribeIncomingCommands = getAsioBridge().devices.onIncomingCommand((command) => {
          const st = get();
          switch (command.action) {
            case 'PLAY':
              if (!st.isPlaying) st.togglePlayPause();
              break;
            case 'PAUSE':
              if (st.isPlaying) st.togglePlayPause();
              break;
            case 'TOGGLE_PLAY':
              st.togglePlayPause();
              break;
            case 'NEXT':
              st.skipNext();
              break;
            case 'PREVIOUS':
              st.skipPrevious();
              break;
            case 'SEEK':
              if (typeof command.positionMs === 'number') st.seekTo(command.positionMs);
              break;
            case 'SET_VOLUME':
              if (typeof command.volume === 'number') st.setVolume(command.volume);
              break;
            case 'TOGGLE_MUTE':
              st.toggleMute();
              break;
            case 'TOGGLE_SHUFFLE':
              st.toggleShuffle();
              break;
            case 'TOGGLE_FAVORITE':
              if (st.currentTrack) void st.toggleFavorite(st.currentTrack);
              break;
            case 'CYCLE_REPEAT':
              st.cycleRepeat();
              break;
            case 'PLAY_QUEUE':
              if (command.tracks?.length) {
                set({ activeRemoteDeviceId: null });
                void loadAndPlayIndex(
                  command.tracks,
                  command.startIndex ?? 0,
                  (command.positionMs ?? 0) / 1000
                );
              }
              break;
            case 'PLAY_NEXT':
              if (command.track) st.playNext(command.track);
              break;
            case 'ADD_TO_QUEUE':
              if (command.track) st.addToQueue(command.track);
              break;
            case 'REMOVE_FROM_QUEUE':
              if (typeof command.queueIndex === 'number') st.removeFromQueue(command.queueIndex);
              break;
            case 'HANDOFF_HERE':
              if (command.tracks?.length) {
                set({ activeRemoteDeviceId: null });
                void loadAndPlayIndex(
                  command.tracks,
                  command.startIndex ?? 0,
                  (command.positionMs ?? 0) / 1000
                );
              }
              break;
          }
        });
        unsubscribeTray?.();
        unsubscribeTray = getAsioBridge().window.onTrayMediaAction((action) => {
          runMediaAction(action);
        });

        const bridge = getAsioBridge();
        const authAndLibrary =
          !electron || !effectiveSettings.demoMode
            ? bootstrap
            : await bridge.system.getBootstrap();
        const [spAuth, amAuth, ytAuth] = [
          authAndLibrary.spotifyAuth,
          authAndLibrary.appleAuth,
          authAndLibrary.ytMusicAuth
        ];
        const [localDevInfo, initialDevices] = await Promise.all([
          bridge.devices.getInfo().catch(() => null),
          bridge.devices.list().catch(() => [])
        ]);
        if (!effectiveSettings.spotifyDefaultApplied && !effectiveSettings.demoMode && spAuth.isConnected) {
          // Run once for previously connected users; subsequent manual choices are preserved
          queueMicrotask(() => {
            void useSpotifyAsDefaultSource(spAuth).then(() => get().updateSettings({ spotifyDefaultApplied: true }));
          });
        }
        set({
          isBootstrapped: true,
          isElectron: electron,
          settings: effectiveSettings,
          volume: safeVolume,
          isMuted: safeMuted,
          isShuffled: Boolean(effectiveSettings.isShuffled),
          repeatMode: effectiveSettings.repeatMode ?? 'off',
          spotifyAuth: spAuth,
          appleAuth: amAuth,
          ytMusicAuth: ytAuth,
          library: authAndLibrary.library,
          localDeviceInfo: localDevInfo,
          remoteDevices: initialDevices
        });
        if (
          spAuth.isConnected &&
          !effectiveSettings.demoMode &&
          (spAuth.product === undefined ||
            !spAuth.userId ||
            spAuth.displayName === 'Spotify Hesabı' ||
            spAuth.displayName === 'Spotify Account' ||
            spAuth.displayName === 'Spotify account')
        ) {
          void bridge.auth
            .refreshSpotifyProfile()
            .then((updated) => {
              set({ spotifyAuth: updated });
              if (updated.isConnected) {
                void get().syncAllPlatforms();
              }
            })
            .catch(() => {});
        }
        get().logDev(
          t('Initialized • {0} • ', electron ? 'Electron' : t('Browser preview')) +
            `${effectiveSettings.demoMode ? t('Demo bridge') : t('Live bridge')}`
        );
      })();
      return initPromise;
    },

    goBack: () =>
      set((s) => {
        const view = s.viewHistory.at(-1);
        if (!view) return s;
        return { view, viewHistory: s.viewHistory.slice(0, -1), viewFuture: [s.view, ...s.viewFuture], isFullscreenOpen: false };
      }),
    goForward: () =>
      set((s) => {
        const [view, ...rest] = s.viewFuture;
        if (!view) return s;
        return { view, viewFuture: rest, viewHistory: [...s.viewHistory, s.view], isFullscreenOpen: false };
      }),

    setView: (view) =>
      set((s) => ({
        ...(JSON.stringify(view) === JSON.stringify(s.view)
          ? {}
          : { viewHistory: [...s.viewHistory, s.view].slice(-50), viewFuture: [] }),
        view,
        isFullscreenOpen: false,
        searchQuery: view.type === 'search' ? s.searchQuery : ''
      })),
    setSearchQuery: (searchQuery) => set({ searchQuery }),
    toggleSidebarCollapsed: () => set((s) => ({ isSidebarCollapsed: !s.isSidebarCollapsed })),
    toggleQueue: (tab) =>
      set((s) => {
        if (tab && (!s.isQueueOpen || s.rightPanelTab !== tab)) {
          return { isQueueOpen: true, rightPanelTab: tab };
        }
        return { isQueueOpen: !s.isQueueOpen };
      }),
    setRightPanelTab: (rightPanelTab) => set({ rightPanelTab, isQueueOpen: true }),
    openFullscreen: (tab) =>
      set((s) => ({
        isFullscreenOpen: true,
        fullscreenTab: tab ?? s.fullscreenTab
      })),
    closeFullscreen: () => set({ isFullscreenOpen: false }),
    setFullscreenTab: (fullscreenTab) => set({ fullscreenTab, isFullscreenOpen: true }),
    openAltSourceModal: (track) => set({ altSourceTrack: track }),
    openTrackInfo: (track) => set({ infoTrack: track }),
    showToast: (msg) => {
      if (toastTimer) clearTimeout(toastTimer);
      set({ toastMessage: msg });
      toastTimer = setTimeout(() => {
        toastTimer = null;
        set({ toastMessage: null });
      }, 3000);
    },

    openArtist: async (artist) => {
      const spotifyId = artist.id.startsWith('sp:') ? artist.id.slice(3) : '';
      if (/^[0-9A-Za-z]{22}$/.test(spotifyId)) {
        get().setView({ type: 'artist', artistId: spotifyId });
        return;
      }
      if (artist.id.startsWith('demo_artist:')) {
        get().setView({ type: 'artist', artistId: artist.id });
        return;
      }
      try {
        const id = await getAsioBridge().catalog.findArtist(artist.name);
        if (id) get().setView({ type: 'artist', artistId: id });
        else get().showToast(t('"{0}" was not found on Spotify.', artist.name));
      } catch (err) {
        get().logDev(`Artist search failed: ${err instanceof Error ? err.message : String(err)}`, 'warn');
        get().showToast(t('Could not open artist page. Check your Spotify connection.'));
      }
    },

    openAlbum: async (track) => {
      if (track.spotifyAlbumId) {
        get().setView({ type: 'album', albumId: track.spotifyAlbumId });
        return;
      }
      if (!track.albumTitle) {
        get().showToast(t('This song has no album info.'));
        return;
      }
      try {
        const id = await getAsioBridge().catalog.findAlbum(track.albumTitle, track.artists[0]?.name ?? '');
        if (id) get().setView({ type: 'album', albumId: id });
        else get().showToast(t('"{0}" was not found on Spotify.', track.albumTitle));
      } catch (err) {
        get().logDev(`Album search failed: ${err instanceof Error ? err.message : String(err)}`, 'warn');
        get().showToast(t('Could not open album page. Check your Spotify connection.'));
      }
    },

    refreshAuth: async () => {
      const bridge = getAsioBridge();
      const [spAuth, amAuth, ytAuth] = await Promise.all([
        bridge.auth.getSpotifyState(),
        bridge.auth.getAppleMusicState(),
        bridge.auth.getYouTubeMusicState()
      ]);
      set({ spotifyAuth: spAuth, appleAuth: amAuth, ytMusicAuth: ytAuth });
    },

    refreshLibrary: async () => {
      const snapshot = await getAsioBridge().library.getSnapshot();
      set({ library: snapshot });
    },

    connectSpotify: async (clientId) => {
      const auth = await getAsioBridge().auth.connectSpotify(clientId);
      set({ spotifyAuth: auth });
      await useSpotifyAsDefaultSource(auth);
      get().showToast(t('Spotify connected, loading your library…'));
      void get().syncAllPlatforms();
      void get().refreshDiscover(true);
    },

    connectSpotifyWeb: async () => {
      const auth = await getAsioBridge().auth.connectSpotifyWeb();
      set({ spotifyAuth: auth });
      await useSpotifyAsDefaultSource(auth);
      get().showToast(t('Spotify connected, loading your library…'));
      void get().syncAllPlatforms();
      void get().refreshDiscover(true);
    },

    disconnectSpotify: async () => {
      if (get().activeEngine === 'spotify' || spotifyPlayPending) {
        cancelPendingLoad();
        stopSpotifyPoll();
        await getAsioBridge().playback.spotify.pause().catch(() => {});
        set({
          activeEngine: 'html5',
          isPlaying: false,
          isBuffering: false,
          spotifyDeviceName: null,
          spotifyNeedsDevice: false
        });
      }
      if (get().settings.preferredPrimarySource === 'spotify') {
        await get().updateSettings({ autoSourceSelect: true, preferredPrimarySource: 'local' });
      }
      const auth = await getAsioBridge().auth.disconnectSpotify();
      set({ spotifyAuth: auth, spotifyDevices: [], selectedSpotifyDeviceId: null });
      get().showToast(t('Spotify disconnected.'));
      void get().refreshDiscover(true);
    },

    connectAppleMusic: async (developerToken, musicUserToken, storefront) => {
      const auth = await getAsioBridge().auth.connectAppleMusic(developerToken, musicUserToken, storefront);
      set({ appleAuth: auth });
      get().showToast(t('Apple Music connected, loading your library…'));
      void get().syncAllPlatforms();
    },

    connectAppleMusicWeb: async (storefront) => {
      const auth = await getAsioBridge().auth.connectAppleMusicWeb(storefront);
      set({ appleAuth: auth });
      get().showToast(t('Apple Music connected, loading your library…'));
      void get().syncAllPlatforms();
    },

    disconnectAppleMusic: async () => {
      const auth = await getAsioBridge().auth.disconnectAppleMusic();
      set({ appleAuth: auth });
      get().showToast(t('Apple Music disconnected.'));
    },

    connectYouTubeMusicWeb: async (clientId, clientSecret) => {
      const auth = await getAsioBridge().auth.connectYouTubeMusicWeb(clientId, clientSecret);
      set({ ytMusicAuth: auth });
      get().showToast(t('YouTube Music connected, loading your library…'));
      void get().syncAllPlatforms();
      void get().refreshDiscover(true);
    },

    disconnectYouTubeMusic: async () => {
      if (get().activeEngine === 'ytmusic') {
        cancelPendingLoad();
        stopYtMusicPoll();
        await getAsioBridge().playback.ytmusic.stop().catch(() => {});
        set({ activeEngine: 'html5', isPlaying: false, isBuffering: false });
      }
      if (get().settings.preferredPrimarySource === 'ytmusic') {
        await get().updateSettings({ autoSourceSelect: true, preferredPrimarySource: 'local' });
      }
      const auth = await getAsioBridge().auth.disconnectYouTubeMusic();
      set({ ytMusicAuth: auth });
      get().showToast(t('YouTube Music disconnected.'));
      void get().refreshDiscover(true);
    },

    importPlaylistUrl: async (url) => {
      const { playlist, snapshot } = await getAsioBridge().library.importPlaylistUrl(url);
      set({ library: snapshot, view: { type: 'playlist', playlistId: playlist.id } });
      get().showToast(
        t('"{0}" added to your library ({1} {2}).', playlist.title, playlist.trackCount, playlist.trackCount === 1 ? 'song' : 'songs')
      );
      return playlist;
    },

    setLibrarySnapshot: (snapshot) => set({ library: snapshot }),

    refreshDiscover: async (force = false) => {
      if (get().isLoadingDiscover && !force) return;
      set({ isLoadingDiscover: true });
      try {
        const feed = await getAsioBridge().discover.getFeed(force);
        set({ discoverFeed: feed, isLoadingDiscover: false });
      } catch (err) {
        set({ isLoadingDiscover: false });
        get().logDev(
          `Discover sync failed: ${err instanceof Error ? err.message : String(err)}`,
          'warn'
        );
      }
    },

    syncSpotifyPlaylists: async () => {
      set({ isSyncingSpotify: true });
      try {
        const bridge = getAsioBridge();
        await bridge.library.syncSpotifyPlaylists();
        const snapshot = await bridge.library.getSnapshot();
        set({ library: snapshot, isSyncingSpotify: false });
        get().showToast(t('Spotify playlists updated.'));
      } catch (err) {
        set({ isSyncingSpotify: false });
        get().logDev(`Spotify sync error: ${err instanceof Error ? err.message : String(err)}`, 'error');
        get().showToast(t('Could not update library right now. Try again later.'));
      }
    },

    syncAllPlatforms: async () => {
      set({ isSyncingAll: true });
      try {
        const snapshot = await getAsioBridge().library.syncAllPlatforms();
        set({ library: snapshot, isSyncingAll: false });
        get().showToast(t('Library updated.'));
        void get().refreshAuth();
        void get().refreshDiscover(true);
      } catch (err) {
        set({ isSyncingAll: false });
        get().logDev(`Sync error: ${err instanceof Error ? err.message : String(err)}`, 'error');
        get().showToast(t('Could not update library right now. Try again later.'));
      }
    },

    retryFailedSync: async () => {
      const snapshot = await getAsioBridge().library.retryFailedSync();
      set({ library: snapshot });
      get().showToast(t('Unsaved changes resent.'));
    },

    setAutoSyncInterval: async (minutes) => {
      const snapshot = await getAsioBridge().library.setAutoSyncInterval(minutes);
      set({ library: snapshot });
      get().showToast(
        minutes === 0
          ? t('Auto-sync disabled.')
          : t('Library will sync every {0} {1}.', minutes, minutes === 1 ? t('minute') : t('minutes'))
      );
    },

    mergePlaylists: async (title, sourcePlaylistIds) => {
      const snapshot = await getAsioBridge().library.mergePlaylists(title, sourcePlaylistIds);
      set({ library: snapshot });
      get().showToast(t('Playlist "{0}" created.', title));
    },

    pushPlaylistToConnected: async (playlistId) => {
      try {
        const snapshot = await getAsioBridge().library.pushPlaylistToConnected(playlistId);
        set({ library: snapshot });
        get().showToast(t('Playlist synced to your connected accounts.'));
      } catch (err) {
        get().logDev(
          `Playlist sync error: ${err instanceof Error ? err.message : String(err)}`,
          'error'
        );
        get().showToast(t('Could not push playlist to connected accounts.'));
      }
    },

    toggleFavorite: async (track) => {
      const { isFavorite, snapshot } = await getAsioBridge().library.toggleFavorite(track);
      set({ library: snapshot });
      get().showToast(isFavorite ? t('Added to Liked Songs') : t('Removed from Liked Songs'));
    },

    openPlaylistDialog: (playlistDialog) => set({ playlistDialog }),
    closePlaylistDialog: () => set({ playlistDialog: null }),

    updatePlaylist: async (playlistId, patch) => {
      const snapshot = await getAsioBridge().library.updatePlaylist(playlistId, patch);
      set({ library: snapshot });
    },

    reorderPlaylist: async (playlistId, canonicalIds) => {
      const snapshot = await getAsioBridge().library.reorderPlaylist(playlistId, canonicalIds);
      set({ library: snapshot });
    },

    createPlaylist: async (title, options) => {
      let snapshot = await getAsioBridge().library.createPlaylist(title, options?.description, options?.target);
      const created = snapshot.playlists[0];
      if (created && (options?.color || options?.customArtworkUrl || options?.pinned)) {
        const { color, customArtworkUrl, pinned } = options;
        snapshot = await getAsioBridge().library.updatePlaylist(created.id, { color, customArtworkUrl, pinned });
      }
      set({ library: snapshot });
      const target = options?.target;
      const linked = snapshot.playlists.find((p) => p.id === created?.id)?.linkedRemoteIds;
      const failedService =
        target === 'SPOTIFY' && !linked?.spotify
          ? 'Spotify'
          : target === 'APPLE_MUSIC' && !linked?.appleMusic
            ? 'Apple Music'
            : null;
      get().showToast(
        failedService
          ? t('"{0}" was created only in ASIO; could not add to {1}.', title, failedService)
          : t('"{0}" created', title)
      );
      return snapshot.playlists.find((p) => p.id === created?.id) ?? created;
    },

    renamePlaylist: async (playlistId, title) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      const snapshot = await getAsioBridge().library.renamePlaylist(playlistId, trimmed);
      set({ library: snapshot });
      get().showToast(t('Playlist renamed.'));
    },

    deletePlaylist: async (playlistId) => {
      const snapshot = await getAsioBridge().library.deletePlaylist(playlistId);
      const currentView = get().view;
      set({
        library: snapshot,
        view:
          currentView.type === 'playlist' && currentView.playlistId === playlistId
            ? { type: 'home' }
            : currentView
      });
      get().showToast(t('Playlist deleted.'));
    },

    addToPlaylist: async (playlistId, track) => {
      const snapshot = await getAsioBridge().library.addToPlaylist(playlistId, track);
      set({ library: snapshot });
      get().showToast(t('Added to playlist'));
    },

    removeFromPlaylist: async (playlistId, canonicalId) => {
      const snapshot = await getAsioBridge().library.removeFromPlaylist(playlistId, canonicalId);
      set({ library: snapshot });
    },

    // --- Local Music Actions ---

    pickLocalFiles: async () => {
      const { addedCount, snapshot } = await getAsioBridge().local.pickFiles();
      set({ library: snapshot });
      if (addedCount > 0) {
        get().showToast(t('{0} {1} added to My Computer.', addedCount, addedCount === 1 ? 'song' : 'songs'));
      }
    },

    pickLocalFolder: async () => {
      const { addedCount, snapshot } = await getAsioBridge().local.pickFolder();
      set({ library: snapshot });
      if (addedCount > 0) {
        get().showToast(t('Folder scanned · {0} {1} found.', addedCount, addedCount === 1 ? 'song' : 'songs'));
      } else if (snapshot.localFolders.length > 0) {
        get().showToast(t('Folder added.'));
      }
    },

    importLocalPaths: async (paths) => {
      if (paths.length === 0) return;
      const { addedCount, snapshot } = await getAsioBridge().local.importPaths(paths);
      set({ library: snapshot });
      get().showToast(
        addedCount > 0
          ? t('{0} {1} added to My Computer.', addedCount, addedCount === 1 ? 'song' : 'songs')
          : t('No new supported audio files found.')
      );
    },

    rescanLocalFolders: async () => {
      const { totalCount, snapshot } = await getAsioBridge().local.rescanFolders();
      set({ library: snapshot });
      get().showToast(t('Folders scanned ({0} {1}).', totalCount, totalCount === 1 ? 'song' : 'songs'));
    },

    removeLocalFolder: async (folderPath) => {
      const snapshot = await getAsioBridge().local.removeFolder(folderPath);
      set({ library: snapshot });
      get().showToast(t('Folder removed.'));
    },

    removeLocalTrack: async (canonicalId) => {
      const snapshot = await getAsioBridge().local.removeTrack(canonicalId);
      set({ library: snapshot });
      get().showToast(t('Song removed from My Computer.'));
    },

    showTrackInFolder: async (filePath) => {
      await getAsioBridge().local.showInFolder(filePath);
    },

    selectPlaybackSource: async (mode) => {
      const start = get();
      const trackId = start.currentTrack?.canonicalId;
      const before = start.currentTrack ? sourceKey(start.currentTrack, start.settings) : null;
      const wasFallback = trackId !== undefined && spotifyFallbackTrackId === trackId;

      // Settings and track preference change together; reload the track at most once
      await get().updateSettings(
        mode === 'auto'
          ? { autoSourceSelect: true, preferredPrimarySource: 'local' }
          : { autoSourceSelect: false, preferredPrimarySource: mode },
        { deferSourceReload: true }
      );
      get().showToast(
        mode === 'local'
          ? t('Audio source: My Computer')
          : mode === 'ytmusic'
            ? t('Audio source: YouTube Music')
            : mode === 'spotify'
              ? t('Audio source: Spotify Premium')
              : t('Audio source: Automatic')
      );
      if (!trackId) return;
      sessionPins.delete(trackId);

      const playing = get().currentTrack;
      if (playing?.canonicalId !== trackId) return;
      if (playing.preferredSource) {
        const { track, snapshot } = await getAsioBridge().playback.setPreferredSource(trackId, null);
        const unpinned: Track = { ...(track ?? playing) };
        delete unpinned.preferredSource;
        const { queue, currentTrack } = get();
        set({
          library: snapshot,
          queue: queue.map((q) => (q.canonicalId === trackId ? unpinned : q)),
          currentTrack: currentTrack?.canonicalId === trackId ? unpinned : currentTrack
        });
      }

      const cur = get();
      if (cur.currentTrack?.canonicalId !== trackId || cur.currentIndex < 0) return;
      if (!wasFallback && before === sourceKey(cur.currentTrack, cur.settings)) return;
      if (cur.isPlaying) {
        await loadAndPlayIndex(cur.queue, cur.currentIndex, currentPositionSec());
      } else {
        sourceReloadNeeded = true;
        void refreshStreamInfo(cur.currentTrack);
      }
    },

    bindLocalFileToTrack: async (track) => {
      const { track: updated, snapshot } = await getAsioBridge().playback.bindLocalFile(track);
      if (!updated) return;
      sessionPins.add(track.canonicalId);
      const { queue, currentIndex, currentTrack, isPlaying } = get();
      const updatedQueue = queue.map((q) => (q.canonicalId === track.canonicalId ? updated : q));
      set({
        library: snapshot,
        queue: updatedQueue,
        currentTrack: currentTrack?.canonicalId === track.canonicalId ? updated : currentTrack
      });
      if (currentTrack?.canonicalId === track.canonicalId && currentIndex >= 0) {
        if (isPlaying) {
          await loadAndPlayIndex(updatedQueue, currentIndex, currentPositionSec());
        } else {
          sourceReloadNeeded = true;
          void refreshStreamInfo(updated);
        }
      }
      get().showToast(t('Local audio file linked.'));
    },

    overrideTrackYtSource: async (track, ytVideoId) => {
      const mappingKey = track.spotifyId ?? track.appleId ?? track.canonicalId;
      const bridge = getAsioBridge();
      await bridge.playback.overrideMapping(mappingKey, ytVideoId, track.canonicalId);
      const { track: updated, snapshot } = await bridge.playback.setPreferredSource(
        track.canonicalId,
        'ytmusic'
      );
      sessionPins.add(track.canonicalId);
      const { queue, currentIndex, currentTrack, isPlaying } = get();
      const nextTrack: Track = {
        ...(updated ?? track),
        ytVideoId,
        preferredSource: 'ytmusic'
      };
      const updatedQueue = queue.map((q) => (q.canonicalId === track.canonicalId ? nextTrack : q));
      set({
        library: snapshot,
        queue: updatedQueue,
        currentTrack: currentTrack?.canonicalId === track.canonicalId ? nextTrack : currentTrack
      });
      if (currentTrack?.canonicalId === track.canonicalId && currentIndex >= 0) {
        if (isPlaying) {
          await loadAndPlayIndex(updatedQueue, currentIndex, currentPositionSec());
        } else {
          sourceReloadNeeded = true;
          void refreshStreamInfo(nextTrack);
        }
      }
      get().showToast(t('Audio source updated to YouTube version.'));
    },

    updateSettings: async (rawPatch, options) => {
      if (rawPatch.spotifyFallback === 'ask') sessionSpotifyFallback = null;
      const prev = get().settings;
      const electron = isElectronRuntime();
      const patch: Partial<AppSettings> = { ...rawPatch };

      const nextDeveloperMode = patch.developerMode ?? prev.developerMode;

      if (typeof patch.demoMode === 'boolean' && patch.demoMode !== prev.demoMode) {
        if (!electron) {
          get().showToast(t('Demo mode is always active in browser preview.'));
          delete patch.demoMode;
          if (Object.keys(patch).length === 0) return;
        } else if (patch.demoMode && !nextDeveloperMode) {
          get().showToast(t('Demo mode is inside developer mode — enable developer mode first (Ctrl+Shift+G).'));
          return;
        }
      }

      if (
        electron &&
        patch.developerMode === false &&
        prev.developerMode &&
        (patch.demoMode ?? prev.demoMode)
      ) {
        patch.demoMode = false;
      }

      const demoChanged = typeof patch.demoMode === 'boolean' && patch.demoMode !== prev.demoMode;

      const settingsSource = getRealElectronBridge() ?? getAsioBridge();
      const saved = await settingsSource.settings.update(patch);
      const next: AppSettings = electron ? saved : { ...saved, demoMode: true };

      const trackBefore = get().currentTrack;
      const sourceBefore = trackBefore ? sourceKey(trackBefore, prev) : null;
      if (
        prev.preferredPrimarySource !== next.preferredPrimarySource ||
        prev.autoSourceSelect !== next.autoSourceSelect
      ) {
        sessionPins.clear();
      }

      audio.playbackRate = next.playbackRate;
      applySilentLock(next);
      setDemoSimulation(toDemoSimulation(next));
      set({ settings: next });
      applyLanguage(next.uiLanguage);

      if (
        prev.demoLatencyMs !== next.demoLatencyMs ||
        prev.demoFailPlayback !== next.demoFailPlayback ||
        prev.demoFailSync !== next.demoFailSync
      ) {
        get().logDev(
          t('Demo simulation • latency {0} ms • playback error ', next.demoLatencyMs) +
            t('{0} • sync error {1}', next.demoFailPlayback ? 'ON' : 'off', next.demoFailSync ? 'ON' : 'off'),
          next.demoFailPlayback || next.demoFailSync ? 'warn' : 'info'
        );
      }

      if (prev.developerMode !== next.developerMode) {
        get().logDev(`Developer mode ${next.developerMode ? 'enabled' : 'disabled'}`);
        get().showToast(
          next.developerMode
            ? t('Developer mode enabled{0}', next.devSilentLock ? t(' — silent lock active') : '')
            : t('Developer mode disabled')
        );
      } else if (prev.devSilentLock !== next.devSilentLock && next.developerMode) {
        get().logDev(`Silent lock ${next.devSilentLock ? 'enabled' : 'disabled'}`, 'warn');
      }

      // Lock can change via developer mode or the silent lock toggle
      if (isSilentLockActive(prev) !== isSilentLockActive(next)) {
        const engine = get().activeEngine;
        if (engine === 'spotify' || engine === 'ytmusic') {
          syncWebEngineVolume(engine);
        }
      }

      if (demoChanged) {
        cancelPendingLoad();
        sessionPins.clear();
        stopSpotifyPoll();
        stopYtMusicPoll();
        void getAsioBridge().playback.ytmusic.stop().catch(() => {});
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        updateMediaSessionTrack(null);
        setDemoModeActive(next.demoMode);

        unsubscribeLibraryUpdates?.();
        unsubscribeLibraryUpdates = getAsioBridge().library.onLibraryUpdated((snapshot) => {
          if (!get().settings.demoMode) {
            set({ library: snapshot });
          }
        });
        unsubscribeDevicesUpdated?.();
        unsubscribeDevicesUpdated = getAsioBridge().devices.onDevicesUpdated((devices) => {
          const activeId = get().activeRemoteDeviceId;
          const activePeer = activeId ? devices.find((d) => d.deviceId === activeId) : undefined;
          if (activePeer?.playbackState && get().activeEngine === 'remote') {
            const st = activePeer.playbackState;
            set({
              remoteDevices: devices,
              currentTrack: st.currentTrack,
              queue: st.queue,
              currentIndex: st.currentIndex,
              ...guardRemoteState(st),
              isBuffering: st.isBuffering,
              durationMs: st.durationMs,
              volume: st.volume,
              isMuted: st.isMuted,
              isShuffled: st.isShuffled,
              repeatMode: st.repeatMode,
              currentStreamInfo: st.currentTrack
                ? {
                    canonicalId: st.currentTrack.canonicalId,
                    activeSource: 'remote',
                    formatLabel: activePeer.deviceName,
                    deviceName: activePeer.deviceName
                  }
                : null
            });
          } else {
            set({ remoteDevices: devices });
          }
        });
        unsubscribeIncomingCommands?.();
        unsubscribeIncomingCommands = getAsioBridge().devices.onIncomingCommand((command) => {
          const st = get();
          switch (command.action) {
            case 'PLAY':
              if (!st.isPlaying) st.togglePlayPause();
              break;
            case 'PAUSE':
              if (st.isPlaying) st.togglePlayPause();
              break;
            case 'TOGGLE_PLAY':
              st.togglePlayPause();
              break;
            case 'NEXT':
              st.skipNext();
              break;
            case 'PREVIOUS':
              st.skipPrevious();
              break;
            case 'SEEK':
              if (typeof command.positionMs === 'number') st.seekTo(command.positionMs);
              break;
            case 'SET_VOLUME':
              if (typeof command.volume === 'number') st.setVolume(command.volume);
              break;
            case 'TOGGLE_MUTE':
              st.toggleMute();
              break;
            case 'TOGGLE_SHUFFLE':
              st.toggleShuffle();
              break;
            case 'TOGGLE_FAVORITE':
              if (st.currentTrack) void st.toggleFavorite(st.currentTrack);
              break;
            case 'CYCLE_REPEAT':
              st.cycleRepeat();
              break;
            case 'PLAY_QUEUE':
              if (command.tracks?.length) {
                set({ activeRemoteDeviceId: null });
                void loadAndPlayIndex(
                  command.tracks,
                  command.startIndex ?? 0,
                  (command.positionMs ?? 0) / 1000
                );
              }
              break;
            case 'PLAY_NEXT':
              if (command.track) st.playNext(command.track);
              break;
            case 'ADD_TO_QUEUE':
              if (command.track) st.addToQueue(command.track);
              break;
            case 'REMOVE_FROM_QUEUE':
              if (typeof command.queueIndex === 'number') st.removeFromQueue(command.queueIndex);
              break;
            case 'HANDOFF_HERE':
              if (command.tracks?.length) {
                set({ activeRemoteDeviceId: null });
                void loadAndPlayIndex(
                  command.tracks,
                  command.startIndex ?? 0,
                  (command.positionMs ?? 0) / 1000
                );
              }
              break;
          }
        });
        unsubscribeTray?.();
        unsubscribeTray = getAsioBridge().window.onTrayMediaAction((action) => {
          runMediaAction(action);
        });

        const bridge = getAsioBridge();
        const [spAuth, amAuth, ytAuth, snapshot] = await Promise.all([
          bridge.auth.getSpotifyState(),
          bridge.auth.getAppleMusicState(),
          bridge.auth.getYouTubeMusicState(),
          bridge.library.getSnapshot()
        ]);

        set({
          spotifyAuth: spAuth,
          appleAuth: amAuth,
          ytMusicAuth: ytAuth,
          library: snapshot,
          discoverFeed: null,
          activeEngine: 'html5',
    localDeviceInfo: null,
    remoteDevices: [],
    activeRemoteDeviceId: null,
    spotifyDeviceName: null,
    spotifyDevices: [],
    selectedSpotifyDeviceId: null,
    spotifyNeedsDevice: false,
    sleepTimerEndsAt: null,
    sleepTimerEndOfTrack: false,
    isShortcutsOpen: false,
    queue: [],
          currentIndex: -1,
          currentTrack: null,
          currentStreamInfo: null,
          isPlaying: false,
          isBuffering: false,
          currentTimeMs: 0,
          durationMs: 0,
          playbackError: null
        });

        get().logDev(`Demo mode ${next.demoMode ? t('enabled (demo bridge)') : t('disabled (live bridge)')}`);
        get().showToast(
          next.demoMode
            ? t('Demo mode enabled — sample library active')
            : t('Demo mode disabled — switched to live desktop mode')
        );
        return;
      }

      const formatChanged =
        prev.audioQuality !== next.audioQuality ||
        prev.preferredAudioCodec !== next.preferredAudioCodec;
      const playingTrack = get().currentTrack;
      const sourceChanged =
        !options?.deferSourceReload &&
        playingTrack !== null &&
        playingTrack.canonicalId === trackBefore?.canonicalId &&
        sourceBefore !== sourceKey(playingTrack, next);

      if (formatChanged || sourceChanged) {
        if (formatChanged) {
          get().showToast(t('Audio quality changed.'));
        }
        if (get().currentTrack) {
          if (get().isPlaying && !next.demoMode) {
            await loadAndPlayIndex(get().queue, get().currentIndex, currentPositionSec());
          } else {
            if (sourceChanged && !get().isPlaying) sourceReloadNeeded = true;
            void refreshStreamInfo(get().currentTrack);
          }
        }
      } else if (prev.playbackRate !== next.playbackRate) {
        if (get().activeEngine === 'ytmusic') {
          void getAsioBridge().playback.ytmusic.setRate(next.playbackRate).catch(() => {});
        }
        get().showToast(t('Playback speed: {0}x', next.playbackRate));
      }
    },

    clearAudioCache: async () => {
      const cleared = await getAsioBridge().playback.clearCache();
      get().showToast(
        cleared > 0 ? t('Temporary files cleared.') : t('No temporary files to clear.')
      );
    },

    toggleDemoMode: () => get().updateSettings({ demoMode: !get().settings.demoMode }),

    resetDemoData: async () => {
      if (!get().settings.demoMode) {
        get().showToast(t('Demo data can only be reset while Demo mode is enabled.'));
        return;
      }
      cancelPendingLoad();
      sessionPins.clear();
      stopSpotifyPoll();
      stopYtMusicPoll();
      void getAsioBridge().playback.ytmusic.stop().catch(() => {});
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      updateMediaSessionTrack(null);
      resetDemoBridge();
      const bridge = getAsioBridge();
      const [spAuth, amAuth, ytAuth, snapshot] = await Promise.all([
        bridge.auth.getSpotifyState(),
        bridge.auth.getAppleMusicState(),
        bridge.auth.getYouTubeMusicState(),
        bridge.library.getSnapshot()
      ]);
      set({
        spotifyAuth: spAuth,
        appleAuth: amAuth,
        ytMusicAuth: ytAuth,
        library: snapshot,
        discoverFeed: null,
        activeEngine: 'html5',
    localDeviceInfo: null,
    remoteDevices: [],
    activeRemoteDeviceId: null,
    spotifyDeviceName: null,
    spotifyDevices: [],
    selectedSpotifyDeviceId: null,
    spotifyNeedsDevice: false,
    sleepTimerEndsAt: null,
    sleepTimerEndOfTrack: false,
    isShortcutsOpen: false,
    queue: [],
        currentIndex: -1,
        currentTrack: null,
        currentStreamInfo: null,
        isPlaying: false,
        isBuffering: false,
        currentTimeMs: 0,
        durationMs: 0,
        playbackError: null
      });
      get().logDev('Demo data reset', 'warn');
      get().showToast(t('Demo data restored to defaults'));
    },

    toggleDeveloperMode: () =>
      get().updateSettings({ developerMode: !get().settings.developerMode }),

    logDev: (message, level = 'info') => {
      if (level === 'error') console.error('[ASIO]', message);
      set((s) => ({
        devLog: [{ id: ++devLogSeq, ts: Date.now(), level, message }, ...s.devLog].slice(
          0,
          DEV_LOG_LIMIT
        )
      }));
    },

    clearDevLog: () => set({ devLog: [] }),

    refreshDevices: async () => {
      const devices = await getAsioBridge().devices.refresh().catch(() => []);
      if (devices.length > 0) set({ remoteDevices: devices });
      else {
        const list = await getAsioBridge().devices.list().catch(() => []);
        set({ remoteDevices: list });
      }
    },

    regenerateDevicePin: async () => {
      const info = await getAsioBridge().devices.regeneratePin();
      set({ localDeviceInfo: info });
      get().showToast(t('New pairing code generated.'));
    },

    pairDevice: async (host, port, pin) => {
      const paired = await getAsioBridge().devices.pair(host, port, pin);
      const list = await getAsioBridge().devices.list().catch(() => [paired]);
      set({ remoteDevices: list });
      get().showToast(t('Paired with {0}.', paired.deviceName));
    },

    unpairDevice: async (deviceId) => {
      const list = await getAsioBridge().devices.unpair(deviceId);
      set((s) => ({
        remoteDevices: list,
        activeRemoteDeviceId: s.activeRemoteDeviceId === deviceId ? null : s.activeRemoteDeviceId,
        activeEngine:
          s.activeRemoteDeviceId === deviceId && s.activeEngine === 'remote'
            ? 'html5'
            : s.activeEngine
      }));
      get().showToast(t('Device unpaired.'));
    },

    setActiveRemoteDevice: (deviceId) => {
      if (!deviceId) {
        set({ activeRemoteDeviceId: null, activeEngine: 'html5' });
        return;
      }
      const peer = get().remoteDevices.find((d) => d.deviceId === deviceId);
      if (!peer) return;
      audio.pause();
      stopSpotifyPoll();
      stopYtMusicPoll();
      const st = peer.playbackState;
      if (pendingLoad) {
        void getAsioBridge().playback.ytmusic.stop().catch(() => {});
        void getAsioBridge().playback.spotify.pause().catch(() => {});
      }
      cancelPendingLoad();
      set({
        activeRemoteDeviceId: deviceId,
        activeEngine: 'remote',
        ...(st
          ? {
              currentTrack: st.currentTrack,
              queue: st.queue,
              currentIndex: st.currentIndex,
              isPlaying: st.isPlaying,
              isBuffering: st.isBuffering,
              currentTimeMs: st.currentTimeMs,
              durationMs: st.durationMs,
              volume: st.volume,
              isMuted: st.isMuted,
              isShuffled: st.isShuffled,
              repeatMode: st.repeatMode,
              currentStreamInfo: st.currentTrack
                ? {
                    canonicalId: st.currentTrack.canonicalId,
                    activeSource: 'remote',
                    formatLabel: peer.deviceName,
                    deviceName: peer.deviceName
                  }
                : null
            }
          : {})
      });
      get().showToast(t('Now controlling {0}.', peer.deviceName));
    },

    transferPlaybackToDevice: async (deviceId) => {
      const st = get();
      if (!st.currentTrack || st.queue.length === 0) {
        st.setActiveRemoteDevice(deviceId);
        return;
      }
      const posMs =
        st.activeEngine === 'remote' ? st.currentTimeMs : Math.round(currentPositionSec() * 1000);
      cancelPendingLoad();
      audio.pause();
      stopSpotifyPoll();
      stopYtMusicPoll();
      void getAsioBridge().playback.ytmusic.stop().catch(() => {});
      void getAsioBridge().playback.spotify.pause().catch(() => {});
      const remoteState = await getAsioBridge().devices.sendCommand(deviceId, {
        action: 'HANDOFF_HERE',
        tracks: st.queue,
        startIndex: Math.max(0, st.currentIndex),
        positionMs: posMs
      });
      set({
        activeRemoteDeviceId: deviceId,
        activeEngine: 'remote',
        ...(remoteState ? { isPlaying: remoteState.isPlaying } : {})
      });
      const peerName =
        get().remoteDevices.find((d) => d.deviceId === deviceId)?.deviceName ?? t('Other device');
      get().showToast(t('Playback transferred to {0}.', peerName));
    },

    pullPlaybackFromDevice: async (deviceId) => {
      const peer = get().remoteDevices.find((d) => d.deviceId === deviceId);
      const st = peer?.playbackState;
      if (!st?.currentTrack || st.queue.length === 0) {
        get().showToast(t('Nothing is playing on this device.'));
        return;
      }
      void getAsioBridge()
        .devices.sendCommand(deviceId, { action: 'PAUSE' })
        .catch(() => {});
      set({ activeRemoteDeviceId: null });
      await loadAndPlayIndex(st.queue, Math.max(0, st.currentIndex), st.currentTimeMs / 1000);
      get().showToast(t('Playback moved to this computer.'));
    },

    syncDeviceLibrary: async (deviceId) => {
      const res = await getAsioBridge().devices.syncLibrary(deviceId);
      const snap = await getAsioBridge().library.getSnapshot();
      set({ library: snap });
      get().showToast(
        t('Library synced · {0} {1}, {2} {3}.', res.playlistCount, res.playlistCount === 1 ? 'playlist' : 'playlists', res.favoriteCount, res.favoriteCount === 1 ? 'like' : 'likes')
      );
    },

    setSleepTimerMinutes: (minutes) => {
      if (sleepTimerTimeout) {
        clearTimeout(sleepTimerTimeout);
        sleepTimerTimeout = null;
      }
      if (!minutes || minutes <= 0) {
        set({ sleepTimerEndsAt: null, sleepTimerEndOfTrack: false });
        get().showToast(t('Sleep timer turned off.'));
        return;
      }
      const endsAt = Date.now() + minutes * 60_000;
      set({ sleepTimerEndsAt: endsAt, sleepTimerEndOfTrack: false });
      sleepTimerTimeout = setTimeout(() => {
        sleepTimerTimeout = null;
        const st = get();
        if (pendingLoad) pendingLoad.wantsPlay = false;
        lockPlayState(false);
        if (st.activeEngine === 'remote' && st.activeRemoteDeviceId) {
          // No PAUSE command: only send toggle if currently playing
          if (st.isPlaying) {
            void getAsioBridge().devices.sendCommand(st.activeRemoteDeviceId, { action: 'TOGGLE_PLAY' });
          }
        } else if (st.activeEngine === 'spotify') {
          void getAsioBridge().playback.spotify.pause().catch(() => {});
        } else if (st.activeEngine === 'ytmusic') {
          void getAsioBridge().playback.ytmusic.pause().catch(() => {});
        } else {
          audio.pause();
        }
        set({ isPlaying: false, sleepTimerEndsAt: null });
        get().showToast(t('Sleep timer: playback paused.'));
      }, minutes * 60_000);
      get().showToast(t('Sleep timer set for {0} {1}.', minutes, minutes === 1 ? t('minute') : t('minutes')));
    },

    setSleepTimerEndOfTrack: (enabled) => {
      if (sleepTimerTimeout) {
        clearTimeout(sleepTimerTimeout);
        sleepTimerTimeout = null;
      }
      set({ sleepTimerEndsAt: null, sleepTimerEndOfTrack: enabled });
      get().showToast(
        enabled ? t('Playback will pause after this song.') : t('Sleep timer turned off.')
      );
    },

    toggleShortcutsModal: (open) =>
      set((s) => ({ isShortcutsOpen: typeof open === 'boolean' ? open : !s.isShortcutsOpen })),

    refreshSpotifyDevices: async () => {
      try {
        const devices = await getAsioBridge().playback.spotify.getDevices();
        set({ spotifyDevices: devices, spotifyNeedsDevice: devices.length === 0 });
        return devices;
      } catch {
        return [];
      }
    },

    ensureSpotifyPremiumReady: async () => {
      const st = get();
      if (st.settings.demoMode) return true;
      if (!st.spotifyAuth.isConnected) return false;
      if (st.spotifyAuth.isPremium) return true;
      try {
        const updated = await getAsioBridge().auth.refreshSpotifyProfile();
        set({ spotifyAuth: updated });
        return Boolean(updated.isPremium);
      } catch {
        return false;
      }
    },

    setSelectedSpotifyDevice: (deviceId) => {
      set({ selectedSpotifyDeviceId: deviceId });
    },

    chooseSpotifyFallback: (choice, remember) => {
      const prompt = get().spotifyFallbackPrompt;
      if (!prompt) return;
      sessionSpotifyFallback = choice;
      set({ spotifyFallbackPrompt: null });
      const saved = remember
        ? get().updateSettings({ spotifyFallback: choice })
        : Promise.resolve();
      void saved.then(() => {
        const { queue, currentIndex } = get();
        return loadAndPlayIndex(queue, currentIndex, prompt.resumeSec);
      });
    },

    dismissSpotifyFallback: () => set({ spotifyFallbackPrompt: null }),

    openSpotifyClient: async () => {
      await getAsioBridge().playback.spotify.openClient();
      get().showToast(t('Opening Spotify… Press Play again once it opens.'));
    },

    playQueue: async (tracks, startIndex = 0) => {
      // Every user-initiated playback starts a new shuffle round
      shuffleState = { history: [], upNext: [] };
      if (tracks.length === 0) return;
      const safeIndex = Math.max(0, Math.min(startIndex, tracks.length - 1));
      const { activeEngine, activeRemoteDeviceId } = get();
      if (activeEngine === 'remote' && activeRemoteDeviceId) {
        void getAsioBridge().devices.sendCommand(activeRemoteDeviceId, {
          action: 'PLAY_QUEUE',
          tracks,
          startIndex: safeIndex
        });
        return;
      }
      await loadAndPlayIndex(tracks, safeIndex);
    },

    playNext: (track) => {
      const { queue, currentIndex, activeEngine, activeRemoteDeviceId } = get();
      if (activeEngine === 'remote' && activeRemoteDeviceId) {
        void getAsioBridge().devices.sendCommand(activeRemoteDeviceId, { action: 'PLAY_NEXT', track });
        get().showToast(t('Playing next on remote device'));
        return;
      }
      if (queue.length === 0 || currentIndex < 0) {
        void loadAndPlayIndex([track], 0);
        return;
      }
      const nextQueue = [...queue];
      nextQueue.splice(currentIndex + 1, 0, track);
      set({ queue: nextQueue });
      if (get().isShuffled) shuffleState.upNext.unshift(track.canonicalId);
      get().showToast(t('Playing next'));
    },

    addToQueue: (track) => {
      const { queue, currentIndex, activeEngine, activeRemoteDeviceId } = get();
      if (activeEngine === 'remote' && activeRemoteDeviceId) {
        void getAsioBridge().devices.sendCommand(activeRemoteDeviceId, { action: 'ADD_TO_QUEUE', track });
        get().showToast(t('Added to remote device queue'));
        return;
      }
      if (queue.length === 0 || currentIndex < 0) {
        void loadAndPlayIndex([track], 0);
        return;
      }
      set({ queue: [...queue, track] });
      get().showToast(t('Added to queue'));
    },

    moveInQueue: (from, to) => {
      const { queue, currentIndex, activeEngine } = get();
      // Only upcoming tracks can be moved; remote device queues are not reordered here
      if (activeEngine === 'remote') return;
      if (from <= currentIndex || to <= currentIndex || from >= queue.length || to >= queue.length || from === to) return;
      const next = [...queue];
      next.splice(to, 0, ...next.splice(from, 1));
      set({ queue: next });
    },

    clearUpcoming: () => {
      const { queue, currentIndex, activeEngine } = get();
      if (activeEngine === 'remote' || currentIndex < 0) return;
      shuffleState = { history: shuffleState.history, upNext: [] };
      set({ queue: queue.slice(0, currentIndex + 1) });
    },

    removeFromQueue: (queueIndex) => {
      const { queue, currentIndex, activeEngine, activeRemoteDeviceId } = get();
      if (activeEngine === 'remote' && activeRemoteDeviceId) {
        void getAsioBridge().devices.sendCommand(activeRemoteDeviceId, {
          action: 'REMOVE_FROM_QUEUE',
          queueIndex
        });
        return;
      }
      if (queueIndex < 0 || queueIndex >= queue.length || queueIndex === currentIndex) return;
      const nextQueue = queue.filter((_, idx) => idx !== queueIndex);
      const nextCurrent = queueIndex < currentIndex ? currentIndex - 1 : currentIndex;
      set({ queue: nextQueue, currentIndex: nextCurrent });
    },

    togglePlayPause: () => {
      const {
        currentTrack,
        activeEngine,
        activeRemoteDeviceId,
        isPlaying,
        selectedSpotifyDeviceId,
        currentTimeMs,
        durationMs
      } = get();
      if (activeEngine === 'remote' && activeRemoteDeviceId) {
        lockPlayState(!isPlaying);
        set({ isPlaying: !isPlaying });
        void getAsioBridge().devices.sendCommand(activeRemoteDeviceId, { action: 'TOGGLE_PLAY' });
        return;
      }
      if (!currentTrack) return;
      // Do not restart while loading; only update intent
      if (pendingLoad) {
        pendingLoad.wantsPlay = !pendingLoad.wantsPlay;
        set({ isPlaying: pendingLoad.wantsPlay });
        return;
      }
      /** When Spotify is selected, a non-fallback song must not resume on another engine. */
      const mustReturnToSpotify = () =>
        isSpotifySourceActive(currentTrack, get().settings) &&
        spotifyFallbackTrackId !== currentTrack.canonicalId;
      // If the choice dialog was dismissed, Play brings up the same prompt again
      if (activeEngine === 'html5' && !audio.getAttribute('src')) {
        const { queue, currentIndex } = get();
        void loadAndPlayIndex(queue, currentIndex, currentTimeMs / 1000);
        return;
      }
      if (activeEngine === 'spotify') {
        const nextPlaying = !isPlaying;
        // If the source changed while paused, start from the new source at the current position
        const { settings, queue, currentIndex } = get();
        if (nextPlaying && (sourceReloadNeeded || !isSpotifySourceActive(currentTrack, settings))) {
          void loadAndPlayIndex(queue, currentIndex, currentTimeMs / 1000);
          return;
        }
        lockPlayState(nextPlaying);
        set({ isPlaying: nextPlaying });
        updateMediaSessionState(nextPlaying, currentTimeMs, durationMs, 1);
        const call = nextPlaying
          ? getAsioBridge().playback.spotify.resume(selectedSpotifyDeviceId ?? undefined)
          : getAsioBridge().playback.spotify.pause();
        void call.catch((err) => {
          playbackGuard = { ...playbackGuard, play: null };
          set({ isPlaying });
          const message = err instanceof Error ? err.message : String(err);
          get().logDev(`Spotify play/pause error: ${message}`, 'error');
          get().showToast(t('Spotify player did not respond. Restart the song.'));
        });
        return;
      }
      if (activeEngine === 'ytmusic') {
        const nextPlaying = !isPlaying;
        const { settings, queue, currentIndex } = get();
        if (nextPlaying && (sourceReloadNeeded || mustReturnToSpotify())) {
          void loadAndPlayIndex(queue, currentIndex, currentTimeMs / 1000);
          return;
        }
        lockPlayState(nextPlaying);
        set({ isPlaying: nextPlaying });
        updateMediaSessionState(nextPlaying, currentTimeMs, durationMs, settings.playbackRate);
        const revert = () => {
          playbackGuard = { ...playbackGuard, play: null };
          set({ isPlaying });
        };
        if (!nextPlaying) {
          void getAsioBridge().playback.ytmusic.pause().catch(revert);
          return;
        }
        const seqAtResume = loadSeq;
        void getAsioBridge()
          .playback.ytmusic.resume()
          .then((resumed) => {
            // Idle closed player cannot resume: reload from the current position
            if (resumed || seqAtResume !== loadSeq || !get().isPlaying) return;
            const latest = get();
            void loadAndPlayIndex(latest.queue, latest.currentIndex, latest.currentTimeMs / 1000);
          })
          .catch(revert);
        return;
      }
      if (audio.paused) {
        if (sourceReloadNeeded || mustReturnToSpotify()) {
          const { queue, currentIndex } = get();
          void loadAndPlayIndex(queue, currentIndex, currentTimeMs / 1000);
          return;
        }
        set({ isPlaying: true });
        void audio.play().catch(() => set({ isPlaying: false }));
      } else {
        set({ isPlaying: false });
        audio.pause();
      }
    },

    seekTo: (ms) => {
      const safeMs = Math.max(0, ms);
      if (get().activeEngine === 'remote' && get().activeRemoteDeviceId) {
        lockSeek(safeMs);
        set({ currentTimeMs: safeMs });
        void getAsioBridge().devices.sendCommand(get().activeRemoteDeviceId!, {
          action: 'SEEK',
          positionMs: Math.round(safeMs)
        });
        return;
      }
      if (pendingLoad) {
        pendingLoad.seekMs = safeMs;
        set({ currentTimeMs: safeMs });
        return;
      }
      const engine = get().activeEngine;
      if (engine === 'spotify' || engine === 'ytmusic') {
        lockSeek(safeMs);
        set({ currentTimeMs: safeMs });
        if (spotifySeekTimer) clearTimeout(spotifySeekTimer);
        spotifySeekTimer = setTimeout(() => {
          // Guard window starts when the command is actually sent
          lockSeek(safeMs);
          void getAsioBridge()
            .playback[engine].seek(Math.round(safeMs))
            .catch(() => {
              playbackGuard = { ...playbackGuard, seek: null };
            });
        }, 180);
        return;
      }
      audio.currentTime = safeMs / 1000;
      set({ currentTimeMs: safeMs });
    },

    setVolume: (vol) => {
      const clamped = Math.max(0, Math.min(1, vol));
      const muted = clamped === 0;
      if (get().activeEngine === 'remote' && get().activeRemoteDeviceId) {
        set({ volume: clamped, isMuted: muted });
        void getAsioBridge().devices.sendCommand(get().activeRemoteDeviceId!, {
          action: 'SET_VOLUME',
          volume: clamped
        });
        return;
      }
      audio.volume = clamped;
      set({ volume: clamped, isMuted: muted });
      if (get().activeEngine === 'spotify' || get().activeEngine === 'ytmusic') {
        const { settings, activeEngine } = get();
        const effectivePct =
          (settings.developerMode && settings.devSilentLock) || muted ? 0 : Math.round(clamped * 100);
        // First move fires immediately; volume updates during drag and the final value is always sent
        if (spotifyVolumeTimer) clearTimeout(spotifyVolumeTimer);
        spotifyVolumeTimer = null;
        const send = () => {
          spotifyVolumeTimer = null;
          volumeSentAt = Date.now();
          const call =
            activeEngine === 'spotify'
              ? getAsioBridge().playback.spotify.setVolume(effectivePct)
              : getAsioBridge().playback.ytmusic.setVolume(effectivePct);
          void call.catch(() => {});
        };
        const wait = VOLUME_THROTTLE_MS - (Date.now() - volumeSentAt);
        if (wait <= 0) send();
        else spotifyVolumeTimer = setTimeout(send, wait);
      }
      if (volumeSaveTimer) clearTimeout(volumeSaveTimer);
      volumeSaveTimer = setTimeout(() => {
        persistPlaybackPrefs({ volume: clamped, isMuted: muted });
      }, 250);
    },

    toggleMute: () => {
      if (get().activeEngine === 'remote' && get().activeRemoteDeviceId) {
        set((s) => ({ isMuted: !s.isMuted }));
        void getAsioBridge().devices.sendCommand(get().activeRemoteDeviceId!, {
          action: 'TOGGLE_MUTE'
        });
        return;
      }
      const nextMuted = !get().isMuted;
      const restoredVol = get().volume || 0.5;
      audio.volume = nextMuted ? 0 : restoredVol;
      set({ isMuted: nextMuted, volume: restoredVol });
      if (get().activeEngine === 'spotify' || get().activeEngine === 'ytmusic') {
        const { settings, activeEngine } = get();
        const effectivePct =
          (settings.developerMode && settings.devSilentLock) || nextMuted
            ? 0
            : Math.round(restoredVol * 100);
        const call =
          activeEngine === 'spotify'
            ? getAsioBridge().playback.spotify.setVolume(effectivePct)
            : getAsioBridge().playback.ytmusic.setVolume(effectivePct);
        void call.catch(() => {});
      }
      persistPlaybackPrefs({ isMuted: nextMuted, volume: restoredVol });
    },

    skipNext: () => {
      const { queue, currentIndex, isShuffled, repeatMode, activeEngine, activeRemoteDeviceId } =
        get();
      if (activeEngine === 'remote' && activeRemoteDeviceId) {
        void getAsioBridge().devices.sendCommand(activeRemoteDeviceId, { action: 'NEXT' });
        return;
      }
      if (queue.length === 0) return;

      let nextIndex: number;
      let shuffled: number | null = null;
      if (isShuffled && queue.length > 1) {
        const picked = shuffleNext(
          queue.map((q) => q.canonicalId),
          currentIndex,
          shuffleState,
          repeatMode === 'all'
        );
        shuffleState = picked.state;
        shuffled = picked.index;
      }
      if (shuffled !== null) {
        nextIndex = shuffled;
      } else if (!(isShuffled && queue.length > 1) && currentIndex + 1 < queue.length) {
        nextIndex = currentIndex + 1;
      } else if (repeatMode === 'all') {
        nextIndex = 0;
      } else {
        if (get().settings.autoplay && repeatMode === 'off') {
          void continueWithSimilar();
          return;
        }
        if (pendingLoad) pendingLoad.wantsPlay = false;
        if (activeEngine === 'spotify') {
          stopSpotifyPoll();
          void getAsioBridge().playback.spotify.pause().catch(() => {});
        } else if (activeEngine === 'ytmusic') {
          stopYtMusicPoll();
          void getAsioBridge().playback.ytmusic.pause().catch(() => {});
        } else {
          audio.pause();
        }
        set({ isPlaying: false });
        return;
      }
      void loadAndPlayIndex(queue, nextIndex);
    },

    skipPrevious: () => {
      const { queue, currentIndex, activeEngine, activeRemoteDeviceId, currentTimeMs } = get();
      if (activeEngine === 'remote' && activeRemoteDeviceId) {
        void getAsioBridge().devices.sendCommand(activeRemoteDeviceId, { action: 'PREVIOUS' });
        return;
      }
      if (queue.length === 0) return;
      const elapsedMs =
        pendingLoad || activeEngine === 'spotify' || activeEngine === 'ytmusic'
          ? currentTimeMs
          : audio.currentTime * 1000;
      if (elapsedMs > 3000) {
        get().seekTo(0);
        return;
      }
      let prevIndex = currentIndex > 0 ? currentIndex - 1 : 0;
      if (get().isShuffled) {
        const picked = shufflePrevious(queue.map((q) => q.canonicalId), shuffleState);
        shuffleState = picked.state;
        prevIndex = picked.index ?? currentIndex;
      }
      void loadAndPlayIndex(queue, prevIndex);
    },

    toggleShuffle: () => {
      if (get().activeEngine === 'remote' && get().activeRemoteDeviceId) {
        set((s) => ({ isShuffled: !s.isShuffled }));
        void getAsioBridge().devices.sendCommand(get().activeRemoteDeviceId!, {
          action: 'TOGGLE_SHUFFLE'
        });
        return;
      }
      const next = !get().isShuffled;
      set({ isShuffled: next });
      persistPlaybackPrefs({ isShuffled: next });
    },

    cycleRepeat: () => {
      if (get().activeEngine === 'remote' && get().activeRemoteDeviceId) {
        void getAsioBridge().devices.sendCommand(get().activeRemoteDeviceId!, {
          action: 'CYCLE_REPEAT'
        });
        return;
      }
      const cur = get().repeatMode;
      const next: RepeatMode = cur === 'off' ? 'all' : cur === 'all' ? 'one' : 'off';
      set({ repeatMode: next });
      persistPlaybackPrefs({ repeatMode: next });
    },

    reloadCurrentTrack: async () => {
      const { queue, currentIndex } = get();
      if (currentIndex >= 0 && queue[currentIndex]) {
        await loadAndPlayIndex(queue, currentIndex);
      }
    }
  };
});

// Report local playback state to Device Control peers (at most ~2x/sec, immediately on important changes)
useAppStore.subscribe((state, prev) => {
  if (!state.isBootstrapped || state.activeEngine === 'remote') return;
  const importantChange =
    state.currentTrack?.canonicalId !== prev.currentTrack?.canonicalId ||
    state.isPlaying !== prev.isPlaying ||
    state.isBuffering !== prev.isBuffering ||
    state.currentIndex !== prev.currentIndex ||
    state.isMuted !== prev.isMuted ||
    state.isShuffled !== prev.isShuffled ||
    state.repeatMode !== prev.repeatMode ||
    Math.abs(state.volume - prev.volume) > 0.02 ||
    state.queue.length !== prev.queue.length;
  const now = Date.now();
  if (!importantChange && now - lastStateReportAt < 900) return;
  lastStateReportAt = now;
  const activeSource =
    state.currentStreamInfo?.activeSource ??
    (state.activeEngine === 'spotify'
      ? 'spotify'
      : state.activeEngine === 'ytmusic'
        ? 'ytmusic'
        : 'ytmusic');
  void getAsioBridge()
    .devices.reportState({
      currentTrack: state.currentTrack,
      queue: state.queue,
      currentIndex: state.currentIndex,
      isPlaying: state.isPlaying,
      isBuffering: state.isBuffering,
      currentTimeMs: state.currentTimeMs,
      durationMs: state.durationMs,
      volume: state.volume,
      isMuted: state.isMuted,
      isShuffled: state.isShuffled,
      repeatMode: state.repeatMode,
      activeSource
    })
    .catch(() => {});
});
