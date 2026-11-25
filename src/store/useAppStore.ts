import { create } from 'zustand';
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
  DEFAULT_APP_SETTINGS,
  formatArtists,
  type AppSettings,
  type AppleMusicAuthState,
  type AppView,
  type LibrarySnapshot,
  type PlaybackSource,
  type PlaybackStreamInfo,
  type Playlist,
  type RepeatMode,
  type SpotifyAuthState,
  type SpotifyDevice,
  type Track,
  type YouTubeMusicAuthState
} from '../types/asio';

const audio = new Audio();
audio.preload = 'auto';

/** Geliştirici modu + sessiz kilit açıkken ses çıkışı tamamen kapalı tutulur. */
function applySilentLock(settings: AppSettings): void {
  audio.muted = settings.developerMode && settings.devSilentLock;
}

function toDemoSimulation(settings: AppSettings): DemoSimulation {
  return {
    latencyMs: settings.demoLatencyMs,
    failPlayback: settings.demoFailPlayback,
    failSync: settings.demoFailSync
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

export type RightPanelTab = 'upnext' | 'lyrics' | 'related';
export type FullscreenTab = 'artwork' | 'artist' | 'lyrics';

export type DevLogLevel = 'info' | 'warn' | 'error';
export interface DevLogEntry {
  id: number;
  ts: number;
  level: DevLogLevel;
  message: string;
}
const DEV_LOG_LIMIT = 60;
const FRIENDLY_PLAYBACK_ERROR = 'Bu şarkı şu an çalınamıyor. Başka bir sürüm deneyin.';
let devLogSeq = 0;

interface AppState {
  // Navigation & UI
  view: AppView;
  searchQuery: string;
  isSidebarCollapsed: boolean;
  isQueueOpen: boolean;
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
  isSyncingSpotify: boolean;
  isSyncingAll: boolean;

  // Settings
  settings: AppSettings;
  isElectron: boolean;
  devLog: DevLogEntry[];

  // Playback
  activeEngine: 'html5' | 'spotify';
  spotifyDeviceName: string | null;
  spotifyDevices: SpotifyDevice[];
  selectedSpotifyDeviceId: string | null;
  spotifyNeedsDevice: boolean;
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

  // Auth & Library Actions
  refreshAuth: () => Promise<void>;
  refreshLibrary: () => Promise<void>;
  connectSpotify: (clientId?: string) => Promise<void>;
  connectSpotifyWeb: () => Promise<void>;
  disconnectSpotify: () => Promise<void>;
  connectAppleMusic: (developerToken: string, musicUserToken: string, storefront?: string) => Promise<void>;
  connectAppleMusicWeb: (storefront?: string) => Promise<void>;
  disconnectAppleMusic: () => Promise<void>;
  connectYouTubeMusicWeb: () => Promise<void>;
  disconnectYouTubeMusic: () => Promise<void>;
  importPlaylistUrl: (url: string) => Promise<Playlist | undefined>;
  setLibrarySnapshot: (snapshot: LibrarySnapshot) => void;
  syncSpotifyPlaylists: () => Promise<void>;
  syncAllPlatforms: () => Promise<void>;
  retryFailedSync: () => Promise<void>;
  setAutoSyncInterval: (minutes: number) => Promise<void>;
  mergePlaylists: (title: string, sourcePlaylistIds: string[]) => Promise<void>;
  pushPlaylistToConnected: (playlistId: string) => Promise<void>;
  toggleFavorite: (track: Track) => Promise<void>;
  createPlaylist: (title: string) => Promise<Playlist | undefined>;
  renamePlaylist: (playlistId: string, title: string) => Promise<void>;
  deletePlaylist: (playlistId: string) => Promise<void>;
  addToPlaylist: (playlistId: string, track: Track) => Promise<void>;
  removeFromPlaylist: (playlistId: string, canonicalId: string) => Promise<void>;

  // Local Music ("Bilgisayarım") Actions
  pickLocalFiles: () => Promise<void>;
  pickLocalFolder: () => Promise<void>;
  importLocalPaths: (paths: string[]) => Promise<void>;
  rescanLocalFolders: () => Promise<void>;
  removeLocalFolder: (folderPath: string) => Promise<void>;
  removeLocalTrack: (canonicalId: string) => Promise<void>;
  showTrackInFolder: (filePath: string) => Promise<void>;
  setTrackPreferredSource: (canonicalId: string, source: PlaybackSource | null) => Promise<void>;
  bindLocalFileToTrack: (track: Track) => Promise<void>;
  overrideTrackYtSource: (track: Track, ytVideoId: string) => Promise<void>;

  // Settings Actions
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  clearAudioCache: () => Promise<void>;
  toggleDemoMode: () => Promise<void>;
  resetDemoData: () => Promise<void>;
  toggleDeveloperMode: () => Promise<void>;
  logDev: (message: string, level?: DevLogLevel) => void;
  clearDevLog: () => void;

  // Playback Actions
  setSleepTimerMinutes: (minutes: number | null) => void;
  setSleepTimerEndOfTrack: (enabled: boolean) => void;
  toggleShortcutsModal: (open?: boolean) => void;
  refreshSpotifyDevices: () => Promise<SpotifyDevice[]>;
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
let spotifySeekTimer: ReturnType<typeof setTimeout> | null = null;
let spotifyVolumeTimer: ReturnType<typeof setTimeout> | null = null;
let sleepTimerTimeout: ReturnType<typeof setTimeout> | null = null;
let loadSeq = 0;

function isSpotifySourceActive(track: Track, settings: AppSettings): boolean {
  if (settings.demoMode) return false;
  if (track.preferredSource) return track.preferredSource === 'spotify';
  return !settings.autoSourceSelect && settings.preferredPrimarySource === 'spotify';
}

export const useAppStore = create<AppState>((set, get) => {
  const stopSpotifyPoll = () => {
    if (spotifyPollTimer) {
      clearInterval(spotifyPollTimer);
      spotifyPollTimer = null;
    }
  };

  const startSpotifyPoll = (expectedSpotifyId: string) => {
    stopSpotifyPoll();
    let lastProgressMs = 0;
    let wasPlaying = true;
    let advancing = false;

    spotifyPollTimer = setInterval(() => {
      const st = get();
      if (st.activeEngine !== 'spotify' || !st.currentTrack) {
        stopSpotifyPoll();
        return;
      }

      void getAsioBridge()
        .playback.spotify.getState()
        .then((remote) => {
          const cur = get();
          if (cur.activeEngine !== 'spotify' || !cur.currentTrack) return;
          if (!remote) return;

          if (remote.trackId && expectedSpotifyId && remote.trackId !== expectedSpotifyId) {
            // User manually changed track on Spotify app; keep UI in sync without hijacking
            return;
          }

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
            if (cur.sleepTimerEndOfTrack) {
              set({ isPlaying: false, sleepTimerEndOfTrack: false });
              cur.showToast('Uyku zamanlayıcısı: şarkı bitti, oynatma duraklatıldı.');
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
      set({ isPlaying: true, isBuffering: false, playbackError: null });
      const st = get();
      updateMediaSessionState(true, st.currentTimeMs, st.durationMs, st.settings.playbackRate);
      void refreshStreamInfo(st.currentTrack);
    });
    audio.addEventListener('pause', () => {
      set({ isPlaying: false });
      const st = get();
      updateMediaSessionState(false, st.currentTimeMs, st.durationMs, st.settings.playbackRate);
    });
    audio.addEventListener('waiting', () => set({ isBuffering: true }));
    audio.addEventListener('canplay', () => set({ isBuffering: false }));
    audio.addEventListener('timeupdate', () => {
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
        get().showToast('Uyku zamanlayıcısı: şarkı bitti, oynatma duraklatıldı.');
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
      safeSetHandler('previoustrack', () => get().skipPrevious());
      safeSetHandler('nexttrack', () => get().skipNext());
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

    set({
      queue: tracks,
      currentIndex: index,
      currentTrack: track,
      isBuffering: true,
      currentTimeMs: resumeSec * 1000,
      durationMs: track.durationMs,
      playbackError: null
    });

    updateMediaSessionTrack(track);
    void refreshStreamInfo(track);

    const { logDev, settings, spotifyAuth, volume, isMuted, selectedSpotifyDeviceId } = get();
    applySilentLock(settings);
    logDev(`Parça hazırlanıyor: ${track.title} (${track.canonicalId})`);

    if (isSpotifySourceActive(track, settings)) {
      audio.pause();
      stopSpotifyPoll();

      if (!spotifyAuth.isConnected) {
        const msg = 'Spotify üzerinden dinlemek için Spotify Premium hesabını bağla.';
        set({
          activeEngine: 'html5',
          isPlaying: false,
          isBuffering: false,
          spotifyNeedsDevice: false,
          playbackError: msg
        });
        get().showToast(msg);
        return;
      }

      if (spotifyAuth.isPremium === false) {
        const msg = 'Spotify üzerinden dinlemek için Spotify Premium hesabı zorunludur.';
        set({
          activeEngine: 'html5',
          isPlaying: false,
          isBuffering: false,
          spotifyNeedsDevice: false,
          playbackError: msg
        });
        get().showToast(msg);
        return;
      }

      const effectiveVolPct =
        (settings.developerMode && settings.devSilentLock) || isMuted ? 0 : Math.round(volume * 100);

      try {
        const res = await getAsioBridge().playback.spotify.play(
          track,
          Math.round(resumeSec * 1000),
          selectedSpotifyDeviceId ?? undefined,
          effectiveVolPct
        );
        if (!res.ok) {
          if (res.errorCode === 'PREMIUM_REQUIRED') {
            void get().refreshAuth();
          }
          const msg = res.message ?? FRIENDLY_PLAYBACK_ERROR;
          logDev(`Spotify oynatma hatası: ${msg}`, 'error');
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
        updateMediaSessionState(true, resumeSec * 1000, track.durationMs, 1);
        startSpotifyPoll(res.spotifyId ?? track.spotifyId ?? '');
        const snapshot = await getAsioBridge().library.recordPlay(track);
        set({ library: snapshot });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logDev(`Spotify oynatma hatası: ${message}`, 'error');
        set({
          isPlaying: false,
          isBuffering: false,
          playbackError: FRIENDLY_PLAYBACK_ERROR
        });
      }
      return;
    }

    if (get().activeEngine === 'spotify') {
      stopSpotifyPoll();
      void getAsioBridge().playback.spotify.pause().catch(() => {});
      set({ activeEngine: 'html5', spotifyNeedsDevice: false });
    }

    try {
      const streamUrl = await getAsioBridge().playback.prepareTrackUrl(track);
      if (seq !== loadSeq) return;
      const isDirectBlobOrData = streamUrl.startsWith('data:') || streamUrl.startsWith('blob:');
      logDev(
        `Akış kaynağı: ${isDirectBlobOrData ? 'demo tamponu' : 'yerel ses proxy'} • ` +
          `sessiz kilit ${audio.muted ? 'AÇIK' : 'kapalı'}`
      );
      audio.src = isDirectBlobOrData ? streamUrl : `${streamUrl}&t=${Date.now()}`;
      audio.volume = get().isMuted ? 0 : get().volume;
      audio.playbackRate = get().settings.playbackRate;
      applySilentLock(get().settings);
      if (resumeSec > 0.5) {
        audio.currentTime = resumeSec;
      }
      await audio.play();
      if (seq !== loadSeq) return;
      void refreshStreamInfo(track);
      const snapshot = await getAsioBridge().library.recordPlay(track);
      set({ library: snapshot });
    } catch (err) {
      // Daha yeni bir oynatma isteği bu isteğin yerini aldıysa hata değildir.
      if (seq !== loadSeq || (err instanceof DOMException && err.name === 'AbortError')) return;
      const message = err instanceof Error ? err.message : String(err);
      logDev(`Oynatma hatası: ${message}`, 'error');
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
    rightPanelTab: 'upnext',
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
    isSyncingSpotify: false,
    isSyncingAll: false,

    settings: { ...DEFAULT_APP_SETTINGS },
    isElectron: false,
    devLog: [],

    activeEngine: 'html5',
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
        const loadedSettings = await settingsSource.settings.get();
        let effectiveSettings: AppSettings = electron
          ? loadedSettings
          : { ...loadedSettings, demoMode: true };

        if (electron && effectiveSettings.demoMode && !effectiveSettings.developerMode) {
          effectiveSettings = await settingsSource.settings.update({ developerMode: true });
        }

        const safeVolume = Math.max(0, Math.min(1, effectiveSettings.volume ?? 0.85));
        const safeMuted = Boolean(effectiveSettings.isMuted);
        audio.volume = safeMuted ? 0 : safeVolume;
        audio.playbackRate = effectiveSettings.playbackRate;
        setDemoModeActive(effectiveSettings.demoMode);
        setDemoSimulation(toDemoSimulation(effectiveSettings));
        applySilentLock(effectiveSettings);

        unsubscribeLibraryUpdates?.();
        unsubscribeLibraryUpdates = getAsioBridge().library.onLibraryUpdated((snapshot) => {
          if (!get().settings.demoMode) {
            set({ library: snapshot });
          }
        });
        getAsioBridge().window.onTrayMediaAction((action) => {
          if (action === 'toggle') get().togglePlayPause();
          else if (action === 'next') get().skipNext();
          else if (action === 'prev') get().skipPrevious();
        });

        const bridge = getAsioBridge();
        const [spAuth, amAuth, ytAuth, snapshot] = await Promise.all([
          bridge.auth.getSpotifyState(),
          bridge.auth.getAppleMusicState(),
          bridge.auth.getYouTubeMusicState(),
          bridge.library.getSnapshot()
        ]);
        set({
          isElectron: electron,
          settings: effectiveSettings,
          volume: safeVolume,
          isMuted: safeMuted,
          isShuffled: Boolean(effectiveSettings.isShuffled),
          repeatMode: effectiveSettings.repeatMode ?? 'off',
          spotifyAuth: spAuth,
          appleAuth: amAuth,
          ytMusicAuth: ytAuth,
          library: snapshot
        });
        if (spAuth.isConnected && spAuth.product === undefined && !effectiveSettings.demoMode) {
          void bridge.auth
            .refreshSpotifyProfile()
            .then((updated) => set({ spotifyAuth: updated }))
            .catch(() => {});
        }
        get().logDev(
          `Başlatıldı • ${electron ? 'Electron' : 'Tarayıcı önizleme'} • ` +
            `${effectiveSettings.demoMode ? 'Demo köprüsü' : 'Canlı köprü'}`
        );
      })();
      return initPromise;
    },

    setView: (view) =>
      set((s) => ({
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
      get().showToast('Spotify bağlandı, kitaplığın getiriliyor…');
      void get().syncAllPlatforms();
    },

    connectSpotifyWeb: async () => {
      const auth = await getAsioBridge().auth.connectSpotifyWeb();
      set({ spotifyAuth: auth });
      get().showToast('Spotify bağlandı, kitaplığın getiriliyor…');
      void get().syncAllPlatforms();
    },

    disconnectSpotify: async () => {
      if (get().activeEngine === 'spotify') {
        stopSpotifyPoll();
        await getAsioBridge().playback.spotify.pause().catch(() => {});
        set({ activeEngine: 'html5', isPlaying: false, spotifyDeviceName: null, spotifyNeedsDevice: false });
      }
      if (get().settings.preferredPrimarySource === 'spotify') {
        await get().updateSettings({ autoSourceSelect: true, preferredPrimarySource: 'local' });
      }
      const auth = await getAsioBridge().auth.disconnectSpotify();
      set({ spotifyAuth: auth, spotifyDevices: [], selectedSpotifyDeviceId: null });
      get().showToast('Spotify bağlantısı kesildi.');
    },

    connectAppleMusic: async (developerToken, musicUserToken, storefront) => {
      const auth = await getAsioBridge().auth.connectAppleMusic(developerToken, musicUserToken, storefront);
      set({ appleAuth: auth });
      get().showToast('Apple Music bağlandı, kitaplığın getiriliyor…');
      void get().syncAllPlatforms();
    },

    connectAppleMusicWeb: async (storefront) => {
      const auth = await getAsioBridge().auth.connectAppleMusicWeb(storefront);
      set({ appleAuth: auth });
      get().showToast('Apple Music bağlandı, kitaplığın getiriliyor…');
      void get().syncAllPlatforms();
    },

    disconnectAppleMusic: async () => {
      const auth = await getAsioBridge().auth.disconnectAppleMusic();
      set({ appleAuth: auth });
      get().showToast('Apple Music bağlantısı kesildi.');
    },

    connectYouTubeMusicWeb: async () => {
      const auth = await getAsioBridge().auth.connectYouTubeMusicWeb();
      set({ ytMusicAuth: auth });
      get().showToast('YouTube Music bağlandı, kitaplığın getiriliyor…');
      void get().syncAllPlatforms();
    },

    disconnectYouTubeMusic: async () => {
      const auth = await getAsioBridge().auth.disconnectYouTubeMusic();
      set({ ytMusicAuth: auth });
      get().showToast('YouTube Music bağlantısı kesildi.');
    },

    importPlaylistUrl: async (url) => {
      const { playlist, snapshot } = await getAsioBridge().library.importPlaylistUrl(url);
      set({ library: snapshot, view: { type: 'playlist', playlistId: playlist.id } });
      get().showToast(`"${playlist.title}" kitaplığına eklendi (${playlist.trackCount} şarkı).`);
      return playlist;
    },

    setLibrarySnapshot: (snapshot) => set({ library: snapshot }),

    syncSpotifyPlaylists: async () => {
      set({ isSyncingSpotify: true });
      try {
        const bridge = getAsioBridge();
        await bridge.library.syncSpotifyPlaylists();
        const snapshot = await bridge.library.getSnapshot();
        set({ library: snapshot, isSyncingSpotify: false });
        get().showToast('Spotify listelerin güncellendi.');
      } catch (err) {
        set({ isSyncingSpotify: false });
        get().logDev(`Spotify senkronizasyon hatası: ${err instanceof Error ? err.message : String(err)}`, 'error');
        get().showToast('Kitaplık şu an güncellenemedi. Biraz sonra tekrar dene.');
      }
    },

    syncAllPlatforms: async () => {
      set({ isSyncingAll: true });
      try {
        const snapshot = await getAsioBridge().library.syncAllPlatforms();
        set({ library: snapshot, isSyncingAll: false });
        get().showToast('Kitaplığın güncellendi.');
      } catch (err) {
        set({ isSyncingAll: false });
        get().logDev(`Senkronizasyon hatası: ${err instanceof Error ? err.message : String(err)}`, 'error');
        get().showToast('Kitaplık şu an güncellenemedi. Biraz sonra tekrar dene.');
      }
    },

    retryFailedSync: async () => {
      const snapshot = await getAsioBridge().library.retryFailedSync();
      set({ library: snapshot });
      get().showToast('Kaydedilemeyen değişiklikler yeniden gönderildi.');
    },

    setAutoSyncInterval: async (minutes) => {
      const snapshot = await getAsioBridge().library.setAutoSyncInterval(minutes);
      set({ library: snapshot });
      get().showToast(
        minutes === 0
          ? 'Otomatik güncelleme kapatıldı.'
          : `Kitaplık her ${minutes} dakikada bir güncellenecek.`
      );
    },

    mergePlaylists: async (title, sourcePlaylistIds) => {
      const snapshot = await getAsioBridge().library.mergePlaylists(title, sourcePlaylistIds);
      set({ library: snapshot });
      get().showToast(`"${title}" listesi oluşturuldu.`);
    },

    pushPlaylistToConnected: async (playlistId) => {
      try {
        const snapshot = await getAsioBridge().library.pushPlaylistToConnected(playlistId);
        set({ library: snapshot });
        get().showToast('Çalma listesi bağlı hesaplarına eşitlendi.');
      } catch (err) {
        get().logDev(
          `Liste eşitleme hatası: ${err instanceof Error ? err.message : String(err)}`,
          'error'
        );
        get().showToast('Liste bağlı hesaplara gönderilemedi.');
      }
    },

    toggleFavorite: async (track) => {
      const { isFavorite, snapshot } = await getAsioBridge().library.toggleFavorite(track);
      set({ library: snapshot });
      get().showToast(isFavorite ? 'Beğenilenlere eklendi' : 'Beğenilenlerden çıkarıldı');
    },

    createPlaylist: async (title) => {
      const snapshot = await getAsioBridge().library.createPlaylist(title);
      set({ library: snapshot });
      get().showToast(`"${title}" oluşturuldu`);
      return snapshot.playlists[0];
    },

    renamePlaylist: async (playlistId, title) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      const snapshot = await getAsioBridge().library.renamePlaylist(playlistId, trimmed);
      set({ library: snapshot });
      get().showToast('Liste adı güncellendi.');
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
      get().showToast('Çalma listesi silindi.');
    },

    addToPlaylist: async (playlistId, track) => {
      const snapshot = await getAsioBridge().library.addToPlaylist(playlistId, track);
      set({ library: snapshot });
      get().showToast('Çalma listesine eklendi');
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
        get().showToast(`${addedCount} şarkı Bilgisayarım'a eklendi.`);
      }
    },

    pickLocalFolder: async () => {
      const { addedCount, snapshot } = await getAsioBridge().local.pickFolder();
      set({ library: snapshot });
      if (addedCount > 0) {
        get().showToast(`Klasör tarandı · ${addedCount} şarkı bulundu.`);
      } else if (snapshot.localFolders.length > 0) {
        get().showToast('Klasör eklendi.');
      }
    },

    importLocalPaths: async (paths) => {
      if (paths.length === 0) return;
      const { addedCount, snapshot } = await getAsioBridge().local.importPaths(paths);
      set({ library: snapshot });
      get().showToast(
        addedCount > 0
          ? `${addedCount} şarkı Bilgisayarım'a eklendi.`
          : 'Desteklenen yeni ses dosyası bulunamadı.'
      );
    },

    rescanLocalFolders: async () => {
      const { totalCount, snapshot } = await getAsioBridge().local.rescanFolders();
      set({ library: snapshot });
      get().showToast(`Klasörler tarandı (${totalCount} şarkı).`);
    },

    removeLocalFolder: async (folderPath) => {
      const snapshot = await getAsioBridge().local.removeFolder(folderPath);
      set({ library: snapshot });
      get().showToast('Klasör kaldırıldı.');
    },

    removeLocalTrack: async (canonicalId) => {
      const snapshot = await getAsioBridge().local.removeTrack(canonicalId);
      set({ library: snapshot });
      get().showToast('Şarkı Bilgisayarım listesinden kaldırıldı.');
    },

    showTrackInFolder: async (filePath) => {
      await getAsioBridge().local.showInFolder(filePath);
    },

    setTrackPreferredSource: async (canonicalId, source) => {
      if (source === 'spotify' && !get().settings.demoMode) {
        const { spotifyAuth } = get();
        if (!spotifyAuth.isConnected) {
          get().showToast('Spotify üzerinden dinlemek için önce Spotify hesabını bağla.');
          return;
        }
        if (spotifyAuth.isPremium === false) {
          get().showToast('Spotify üzerinden dinlemek için Spotify Premium zorunludur.');
          return;
        }
      }
      const { track, snapshot } = await getAsioBridge().playback.setPreferredSource(canonicalId, source);
      const { queue, currentIndex, currentTrack, isPlaying, activeEngine, currentTimeMs } = get();
      const updatedQueue = queue.map((q) =>
        q.canonicalId === canonicalId && track ? track : q
      );
      set({
        library: snapshot,
        queue: updatedQueue,
        currentTrack: currentTrack?.canonicalId === canonicalId && track ? track : currentTrack
      });

      if (currentTrack?.canonicalId === canonicalId && currentIndex >= 0) {
        const resumeSec = activeEngine === 'spotify' ? currentTimeMs / 1000 : audio.currentTime;
        if (isPlaying) {
          await loadAndPlayIndex(updatedQueue, currentIndex, resumeSec);
        } else {
          void refreshStreamInfo(track ?? currentTrack);
        }
      }
      get().showToast(
        source === 'local'
          ? 'Ses kaynağı: Bilgisayarım'
          : source === 'ytmusic'
            ? 'Ses kaynağı: YouTube Music'
            : source === 'spotify'
              ? 'Ses kaynağı: Spotify Premium'
              : 'Ses kaynağı: Otomatik'
      );
    },

    bindLocalFileToTrack: async (track) => {
      const { track: updated, snapshot } = await getAsioBridge().playback.bindLocalFile(track);
      if (!updated) return;
      const { queue, currentIndex, currentTrack, isPlaying } = get();
      const updatedQueue = queue.map((q) => (q.canonicalId === track.canonicalId ? updated : q));
      set({
        library: snapshot,
        queue: updatedQueue,
        currentTrack: currentTrack?.canonicalId === track.canonicalId ? updated : currentTrack
      });
      if (currentTrack?.canonicalId === track.canonicalId && currentIndex >= 0) {
        const resumeSec =
          get().activeEngine === 'spotify' ? get().currentTimeMs / 1000 : audio.currentTime;
        if (isPlaying) {
          await loadAndPlayIndex(updatedQueue, currentIndex, resumeSec);
        } else {
          void refreshStreamInfo(updated);
        }
      }
      get().showToast('Bilgisayarındaki ses dosyası bağlandı.');
    },

    overrideTrackYtSource: async (track, ytVideoId) => {
      const mappingKey = track.spotifyId ?? track.appleId ?? track.canonicalId;
      const bridge = getAsioBridge();
      await bridge.playback.overrideMapping(mappingKey, ytVideoId, track.canonicalId);
      const { track: updated, snapshot } = await bridge.playback.setPreferredSource(
        track.canonicalId,
        'ytmusic'
      );
      const { queue, currentIndex, currentTrack, isPlaying } = get();
      const nextTrack = updated ?? { ...track, ytVideoId, preferredSource: 'ytmusic' as const };
      const updatedQueue = queue.map((q) => (q.canonicalId === track.canonicalId ? nextTrack : q));
      set({
        library: snapshot,
        queue: updatedQueue,
        currentTrack: currentTrack?.canonicalId === track.canonicalId ? nextTrack : currentTrack
      });
      if (currentTrack?.canonicalId === track.canonicalId && currentIndex >= 0) {
        const resumeSec =
          get().activeEngine === 'spotify' ? get().currentTimeMs / 1000 : audio.currentTime;
        if (isPlaying) {
          await loadAndPlayIndex(updatedQueue, currentIndex, resumeSec);
        } else {
          void refreshStreamInfo(nextTrack);
        }
      }
      get().showToast('Ses kaynağı YouTube sürümüne güncellendi.');
    },

    updateSettings: async (rawPatch) => {
      const prev = get().settings;
      const electron = isElectronRuntime();
      const patch: Partial<AppSettings> = { ...rawPatch };

      if (patch.advancedMode === false) {
        if (patch.showQualityBadge === undefined) patch.showQualityBadge = false;
        if (patch.developerMode === undefined) patch.developerMode = false;
      } else if (patch.developerMode === true && patch.advancedMode === undefined) {
        patch.advancedMode = true;
      }

      const nextDeveloperMode = patch.developerMode ?? prev.developerMode;

      if (typeof patch.demoMode === 'boolean' && patch.demoMode !== prev.demoMode) {
        if (!electron) {
          get().showToast('Tarayıcı önizlemesinde Demo Modu her zaman aktiftir.');
          delete patch.demoMode;
          if (Object.keys(patch).length === 0) return;
        } else if (patch.demoMode && !nextDeveloperMode) {
          get().showToast('Demo modu geliştirici modunun içinde — önce geliştirici modunu aç (Ctrl+Shift+G).');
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

      audio.playbackRate = next.playbackRate;
      applySilentLock(next);
      setDemoSimulation(toDemoSimulation(next));
      set({ settings: next });

      if (
        prev.demoLatencyMs !== next.demoLatencyMs ||
        prev.demoFailPlayback !== next.demoFailPlayback ||
        prev.demoFailSync !== next.demoFailSync
      ) {
        get().logDev(
          `Demo simülasyonu • gecikme ${next.demoLatencyMs} ms • oynatma hatası ` +
            `${next.demoFailPlayback ? 'AÇIK' : 'kapalı'} • sync hatası ${next.demoFailSync ? 'AÇIK' : 'kapalı'}`,
          next.demoFailPlayback || next.demoFailSync ? 'warn' : 'info'
        );
      }

      if (prev.developerMode !== next.developerMode) {
        get().logDev(`Geliştirici modu ${next.developerMode ? 'açıldı' : 'kapatıldı'}`);
        get().showToast(
          next.developerMode
            ? `Geliştirici modu açıldı${next.devSilentLock ? ' — sessiz kilit aktif' : ''}`
            : 'Geliştirici modu kapatıldı'
        );
      } else if (prev.devSilentLock !== next.devSilentLock && next.developerMode) {
        get().logDev(`Sessiz kilit ${next.devSilentLock ? 'açıldı' : 'kapatıldı'}`, 'warn');
        if (get().activeEngine === 'spotify') {
          const volPct = next.devSilentLock || get().isMuted ? 0 : Math.round(get().volume * 100);
          void getAsioBridge().playback.spotify.setVolume(volPct).catch(() => {});
        }
      }

      if (demoChanged) {
        stopSpotifyPoll();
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
        getAsioBridge().window.onTrayMediaAction((action) => {
          if (action === 'toggle') get().togglePlayPause();
          else if (action === 'next') get().skipNext();
          else if (action === 'prev') get().skipPrevious();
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
          activeEngine: 'html5',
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

        get().logDev(`Demo modu ${next.demoMode ? 'açıldı (demo köprüsü)' : 'kapatıldı (canlı köprü)'}`);
        get().showToast(
          next.demoMode
            ? 'Demo modu açıldı — örnek kitaplık aktif'
            : 'Demo modu kapatıldı — canlı masaüstü moduna geçildi'
        );
        return;
      }

      if (
        prev.audioQuality !== next.audioQuality ||
        prev.preferredAudioCodec !== next.preferredAudioCodec ||
        prev.preferredPrimarySource !== next.preferredPrimarySource
      ) {
        if (prev.audioQuality !== next.audioQuality || prev.preferredAudioCodec !== next.preferredAudioCodec) {
          get().showToast('Ses kalitesi değiştirildi.');
        }
        if (get().currentTrack) {
          if (get().isPlaying && !next.demoMode) {
            const resumeSec =
              get().activeEngine === 'spotify' ? get().currentTimeMs / 1000 : audio.currentTime;
            await loadAndPlayIndex(get().queue, get().currentIndex, resumeSec);
          } else {
            void refreshStreamInfo(get().currentTrack);
          }
        }
      } else if (prev.playbackRate !== next.playbackRate) {
        get().showToast(`Oynatma hızı: ${next.playbackRate}x`);
      }
    },

    clearAudioCache: async () => {
      const cleared = await getAsioBridge().playback.clearCache();
      get().showToast(
        cleared > 0 ? 'Geçici dosyalar temizlendi.' : 'Temizlenecek geçici dosya yok.'
      );
    },

    toggleDemoMode: () => get().updateSettings({ demoMode: !get().settings.demoMode }),

    resetDemoData: async () => {
      if (!get().settings.demoMode) {
        get().showToast('Demo verisi yalnızca Demo modu açıkken sıfırlanabilir.');
        return;
      }
      stopSpotifyPoll();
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
        activeEngine: 'html5',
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
      get().logDev('Demo verisi sıfırlandı', 'warn');
      get().showToast('Demo verisi ilk haline döndürüldü');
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

    setSleepTimerMinutes: (minutes) => {
      if (sleepTimerTimeout) {
        clearTimeout(sleepTimerTimeout);
        sleepTimerTimeout = null;
      }
      if (!minutes || minutes <= 0) {
        set({ sleepTimerEndsAt: null, sleepTimerEndOfTrack: false });
        get().showToast('Uyku zamanlayıcısı kapatıldı.');
        return;
      }
      const endsAt = Date.now() + minutes * 60_000;
      set({ sleepTimerEndsAt: endsAt, sleepTimerEndOfTrack: false });
      sleepTimerTimeout = setTimeout(() => {
        sleepTimerTimeout = null;
        const st = get();
        if (st.activeEngine === 'spotify') {
          void getAsioBridge().playback.spotify.pause().catch(() => {});
        } else {
          audio.pause();
        }
        set({ isPlaying: false, sleepTimerEndsAt: null });
        get().showToast('Uyku zamanlayıcısı: oynatma duraklatıldı.');
      }, minutes * 60_000);
      get().showToast(`Uyku zamanlayıcısı: ${minutes} dakika ayarlandı.`);
    },

    setSleepTimerEndOfTrack: (enabled) => {
      if (sleepTimerTimeout) {
        clearTimeout(sleepTimerTimeout);
        sleepTimerTimeout = null;
      }
      set({ sleepTimerEndsAt: null, sleepTimerEndOfTrack: enabled });
      get().showToast(
        enabled ? 'Bu şarkı bitince oynatma duraklatılacak.' : 'Uyku zamanlayıcısı kapatıldı.'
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

    setSelectedSpotifyDevice: (deviceId) => {
      set({ selectedSpotifyDeviceId: deviceId });
    },

    openSpotifyClient: async () => {
      await getAsioBridge().playback.spotify.openClient();
      get().showToast("Spotify açılıyor… Açıldıktan sonra tekrar Oynat'a bas.");
    },

    playQueue: async (tracks, startIndex = 0) => {
      if (tracks.length === 0) return;
      const safeIndex = Math.max(0, Math.min(startIndex, tracks.length - 1));
      await loadAndPlayIndex(tracks, safeIndex);
    },

    playNext: (track) => {
      const { queue, currentIndex } = get();
      if (queue.length === 0 || currentIndex < 0) {
        void loadAndPlayIndex([track], 0);
        return;
      }
      const nextQueue = [...queue];
      nextQueue.splice(currentIndex + 1, 0, track);
      set({ queue: nextQueue });
      get().showToast('Bundan sonra çalınacak');
    },

    addToQueue: (track) => {
      const { queue, currentIndex } = get();
      if (queue.length === 0 || currentIndex < 0) {
        void loadAndPlayIndex([track], 0);
        return;
      }
      set({ queue: [...queue, track] });
      get().showToast('Sıraya eklendi');
    },

    removeFromQueue: (queueIndex) => {
      const { queue, currentIndex } = get();
      if (queueIndex < 0 || queueIndex >= queue.length || queueIndex === currentIndex) return;
      const nextQueue = queue.filter((_, idx) => idx !== queueIndex);
      const nextCurrent = queueIndex < currentIndex ? currentIndex - 1 : currentIndex;
      set({ queue: nextQueue, currentIndex: nextCurrent });
    },

    togglePlayPause: () => {
      const { currentTrack, activeEngine, isPlaying, selectedSpotifyDeviceId, currentTimeMs, durationMs } =
        get();
      if (!currentTrack) return;
      if (activeEngine === 'spotify') {
        const nextPlaying = !isPlaying;
        set({ isPlaying: nextPlaying });
        updateMediaSessionState(nextPlaying, currentTimeMs, durationMs, 1);
        const call = nextPlaying
          ? getAsioBridge().playback.spotify.resume(selectedSpotifyDeviceId ?? undefined)
          : getAsioBridge().playback.spotify.pause();
        void call.catch(() => {
          set({ isPlaying });
        });
        return;
      }
      if (audio.paused) {
        void audio.play();
      } else {
        audio.pause();
      }
    },

    seekTo: (ms) => {
      const safeMs = Math.max(0, ms);
      if (get().activeEngine === 'spotify') {
        set({ currentTimeMs: safeMs });
        if (spotifySeekTimer) clearTimeout(spotifySeekTimer);
        spotifySeekTimer = setTimeout(() => {
          void getAsioBridge().playback.spotify.seek(Math.round(safeMs)).catch(() => {});
        }, 180);
        return;
      }
      audio.currentTime = safeMs / 1000;
      set({ currentTimeMs: safeMs });
    },

    setVolume: (vol) => {
      const clamped = Math.max(0, Math.min(1, vol));
      const muted = clamped === 0;
      audio.volume = clamped;
      set({ volume: clamped, isMuted: muted });
      if (get().activeEngine === 'spotify') {
        const { settings } = get();
        const effectivePct =
          (settings.developerMode && settings.devSilentLock) || muted ? 0 : Math.round(clamped * 100);
        if (spotifyVolumeTimer) clearTimeout(spotifyVolumeTimer);
        spotifyVolumeTimer = setTimeout(() => {
          void getAsioBridge().playback.spotify.setVolume(effectivePct).catch(() => {});
        }, 180);
      }
      if (volumeSaveTimer) clearTimeout(volumeSaveTimer);
      volumeSaveTimer = setTimeout(() => {
        persistPlaybackPrefs({ volume: clamped, isMuted: muted });
      }, 250);
    },

    toggleMute: () => {
      const nextMuted = !get().isMuted;
      const restoredVol = get().volume || 0.5;
      audio.volume = nextMuted ? 0 : restoredVol;
      set({ isMuted: nextMuted, volume: restoredVol });
      if (get().activeEngine === 'spotify') {
        const { settings } = get();
        const effectivePct =
          (settings.developerMode && settings.devSilentLock) || nextMuted
            ? 0
            : Math.round(restoredVol * 100);
        void getAsioBridge().playback.spotify.setVolume(effectivePct).catch(() => {});
      }
      persistPlaybackPrefs({ isMuted: nextMuted, volume: restoredVol });
    },

    skipNext: () => {
      const { queue, currentIndex, isShuffled, repeatMode, activeEngine } = get();
      if (queue.length === 0) return;

      let nextIndex: number;
      if (isShuffled && queue.length > 1) {
        do {
          nextIndex = Math.floor(Math.random() * queue.length);
        } while (nextIndex === currentIndex);
      } else if (currentIndex + 1 < queue.length) {
        nextIndex = currentIndex + 1;
      } else if (repeatMode === 'all') {
        nextIndex = 0;
      } else {
        if (activeEngine === 'spotify') {
          stopSpotifyPoll();
          void getAsioBridge().playback.spotify.pause().catch(() => {});
        } else {
          audio.pause();
        }
        set({ isPlaying: false });
        return;
      }
      void loadAndPlayIndex(queue, nextIndex);
    },

    skipPrevious: () => {
      const { queue, currentIndex, activeEngine, currentTimeMs } = get();
      if (queue.length === 0) return;
      const elapsedMs = activeEngine === 'spotify' ? currentTimeMs : audio.currentTime * 1000;
      if (elapsedMs > 3000) {
        get().seekTo(0);
        return;
      }
      const prevIndex = currentIndex > 0 ? currentIndex - 1 : 0;
      void loadAndPlayIndex(queue, prevIndex);
    },

    toggleShuffle: () => {
      const next = !get().isShuffled;
      set({ isShuffled: next });
      persistPlaybackPrefs({ isShuffled: next });
    },

    cycleRepeat: () => {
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
