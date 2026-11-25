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
  type AppSettings,
  type AppleMusicAuthState,
  type AppView,
  type LibrarySnapshot,
  type RepeatMode,
  type SpotifyAuthState,
  type Track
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
  toastMessage: string | null;

  // Auth & Library
  spotifyAuth: SpotifyAuthState;
  appleAuth: AppleMusicAuthState;
  library: LibrarySnapshot;
  isSyncingSpotify: boolean;
  isSyncingAll: boolean;

  // Settings
  settings: AppSettings;
  isElectron: boolean;
  devLog: DevLogEntry[];

  // Playback
  queue: Track[];
  currentIndex: number;
  currentTrack: Track | null;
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
  showToast: (msg: string) => void;

  // Auth & Library Actions
  refreshAuth: () => Promise<void>;
  refreshLibrary: () => Promise<void>;
  connectSpotify: (clientId?: string) => Promise<void>;
  disconnectSpotify: () => Promise<void>;
  connectAppleMusic: (developerToken: string, musicUserToken: string, storefront?: string) => Promise<void>;
  connectAppleMusicWeb: (storefront?: string) => Promise<void>;
  disconnectAppleMusic: () => Promise<void>;
  setLibrarySnapshot: (snapshot: LibrarySnapshot) => void;
  syncSpotifyPlaylists: () => Promise<void>;
  syncAllPlatforms: () => Promise<void>;
  retryFailedSync: () => Promise<void>;
  setAutoSyncInterval: (minutes: number) => Promise<void>;
  mergePlaylists: (title: string, sourcePlaylistIds: string[]) => Promise<void>;
  toggleFavorite: (track: Track) => Promise<void>;
  createPlaylist: (title: string) => Promise<void>;
  addToPlaylist: (playlistId: string, track: Track) => Promise<void>;
  removeFromPlaylist: (playlistId: string, canonicalId: string) => Promise<void>;

  // Settings Actions
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  clearAudioCache: () => Promise<void>;
  toggleDemoMode: () => Promise<void>;
  resetDemoData: () => Promise<void>;
  toggleDeveloperMode: () => Promise<void>;
  logDev: (message: string, level?: DevLogLevel) => void;
  clearDevLog: () => void;

  // Playback Actions
  playQueue: (tracks: Track[], startIndex?: number) => Promise<void>;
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
let unsubscribeLibraryUpdates: (() => void) | null = null;

export const useAppStore = create<AppState>((set, get) => {
  const bindAudioListeners = () => {
    if (audioListenersBound) return;
    audioListenersBound = true;

    audio.addEventListener('playing', () => set({ isPlaying: true, isBuffering: false, playbackError: null }));
    audio.addEventListener('pause', () => set({ isPlaying: false }));
    audio.addEventListener('waiting', () => set({ isBuffering: true }));
    audio.addEventListener('canplay', () => set({ isBuffering: false }));
    audio.addEventListener('timeupdate', () => {
      set({
        currentTimeMs: audio.currentTime * 1000,
        durationMs: Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration * 1000
          : get().currentTrack?.durationMs ?? 0
      });
    });
    audio.addEventListener('ended', () => {
      const { repeatMode } = get();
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
  };

  const loadAndPlayIndex = async (tracks: Track[], index: number) => {
    const track = tracks[index];
    if (!track) return;

    set({
      queue: tracks,
      currentIndex: index,
      currentTrack: track,
      isBuffering: true,
      currentTimeMs: 0,
      durationMs: track.durationMs,
      playbackError: null
    });

    const { logDev } = get();
    applySilentLock(get().settings);
    logDev(`Parça hazırlanıyor: ${track.title} (${track.canonicalId})`);

    try {
      const streamUrl = await getAsioBridge().playback.prepareTrackUrl(track);
      const isDirectBlobOrData = streamUrl.startsWith('data:') || streamUrl.startsWith('blob:');
      logDev(
        `Akış kaynağı: ${isDirectBlobOrData ? 'demo tamponu (sessiz)' : 'yerel ses proxy'} • ` +
          `sessiz kilit ${audio.muted ? 'AÇIK' : 'kapalı'}`
      );
      audio.src = isDirectBlobOrData ? streamUrl : `${streamUrl}&t=${Date.now()}`;
      audio.volume = get().isMuted ? 0 : get().volume;
      audio.playbackRate = get().settings.playbackRate;
      applySilentLock(get().settings);
      await audio.play();
      const snapshot = await getAsioBridge().library.recordPlay(track);
      set({ library: snapshot });
    } catch (err) {
      // Teknik ayrıntı yalnızca geliştirici günlüğüne gider; kullanıcıya sade mesaj gösterilir.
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
    toastMessage: null,

    spotifyAuth: { isConnected: false, clientId: '' },
    appleAuth: { isConnected: false, storefront: 'tr', hasDeveloperToken: false },
    library: {
      favorites: [],
      recentTracks: [],
      playlists: [],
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

    queue: [],
    currentIndex: -1,
    currentTrack: null,
    isPlaying: false,
    isBuffering: false,
    currentTimeMs: 0,
    durationMs: 0,
    volume: 0.85,
    isMuted: false,
    isShuffled: false,
    repeatMode: 'off',
    playbackError: null,

    init: async () => {
      bindAudioListeners();
      const electron = isElectronRuntime();
      const settingsSource = getRealElectronBridge() ?? getAsioBridge();
      const loadedSettings = await settingsSource.settings.get();
      let effectiveSettings: AppSettings = electron
        ? loadedSettings
        : { ...loadedSettings, demoMode: true };

      // Eski kayıtlar: demo açık ama geliştirici kapalıysa geliştirici modunu da aç.
      if (electron && effectiveSettings.demoMode && !effectiveSettings.developerMode) {
        effectiveSettings = await settingsSource.settings.update({ developerMode: true });
      }

      setDemoModeActive(effectiveSettings.demoMode);
      setDemoSimulation(toDemoSimulation(effectiveSettings));
      audio.playbackRate = effectiveSettings.playbackRate;
      applySilentLock(effectiveSettings);

      unsubscribeLibraryUpdates?.();
      unsubscribeLibraryUpdates = getAsioBridge().library.onLibraryUpdated((snapshot) => {
        if (!get().settings.demoMode) {
          set({ library: snapshot });
        }
      });

      const bridge = getAsioBridge();
      const [spAuth, amAuth, snapshot] = await Promise.all([
        bridge.auth.getSpotifyState(),
        bridge.auth.getAppleMusicState(),
        bridge.library.getSnapshot()
      ]);
      set({
        isElectron: electron,
        settings: effectiveSettings,
        spotifyAuth: spAuth,
        appleAuth: amAuth,
        library: snapshot
      });
      get().logDev(
        `Başlatıldı • ${electron ? 'Electron' : 'Tarayıcı önizleme'} • ` +
          `${effectiveSettings.demoMode ? 'Demo köprüsü' : 'Canlı köprü'}`
      );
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
    showToast: (msg) => {
      set({ toastMessage: msg });
      setTimeout(() => {
        if (get().toastMessage === msg) set({ toastMessage: null });
      }, 3000);
    },

    refreshAuth: async () => {
      const bridge = getAsioBridge();
      const [spAuth, amAuth] = await Promise.all([
        bridge.auth.getSpotifyState(),
        bridge.auth.getAppleMusicState()
      ]);
      set({ spotifyAuth: spAuth, appleAuth: amAuth });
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

    disconnectSpotify: async () => {
      const auth = await getAsioBridge().auth.disconnectSpotify();
      set({ spotifyAuth: auth });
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

    toggleFavorite: async (track) => {
      const { isFavorite, snapshot } = await getAsioBridge().library.toggleFavorite(track);
      set({ library: snapshot });
      get().showToast(isFavorite ? 'Beğenilenlere eklendi' : 'Beğenilenlerden çıkarıldı');
    },

    createPlaylist: async (title) => {
      const snapshot = await getAsioBridge().library.createPlaylist(title);
      set({ library: snapshot });
      get().showToast(`"${title}" oluşturuldu`);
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

    updateSettings: async (rawPatch) => {
      const prev = get().settings;
      const electron = isElectronRuntime();
      const patch: Partial<AppSettings> = { ...rawPatch };
      const nextDeveloperMode = patch.developerMode ?? prev.developerMode;

      // Demo modu geliştirici modunun bir alt seçeneğidir.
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

      // Geliştirici modu kapanırsa demo da kapanır ve canlı köprüye dönülür (yalnız Electron).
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
      }

      if (demoChanged) {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        setDemoModeActive(next.demoMode);

        unsubscribeLibraryUpdates?.();
        unsubscribeLibraryUpdates = getAsioBridge().library.onLibraryUpdated((snapshot) => {
          if (!get().settings.demoMode) {
            set({ library: snapshot });
          }
        });

        const bridge = getAsioBridge();
        const [spAuth, amAuth, snapshot] = await Promise.all([
          bridge.auth.getSpotifyState(),
          bridge.auth.getAppleMusicState(),
          bridge.library.getSnapshot()
        ]);

        set({
          spotifyAuth: spAuth,
          appleAuth: amAuth,
          library: snapshot,
          queue: [],
          currentIndex: -1,
          currentTrack: null,
          isPlaying: false,
          isBuffering: false,
          currentTimeMs: 0,
          durationMs: 0,
          playbackError: null
        });

        get().logDev(`Demo modu ${next.demoMode ? 'açıldı (demo köprüsü)' : 'kapatıldı (canlı köprü)'}`);
        get().showToast(
          next.demoMode
            ? 'Demo modu açıldı — örnek kütüphane ve sessiz 30 sn demo tamponu aktif'
            : 'Demo modu kapatıldı — canlı masaüstü moduna geçildi'
        );
        return;
      }

      if (
        prev.audioQuality !== next.audioQuality ||
        prev.preferredAudioCodec !== next.preferredAudioCodec
      ) {
        get().showToast('Ses kalitesi değiştirildi.');
        if (!next.demoMode && get().currentTrack && get().isPlaying) {
          const resumeSec = audio.currentTime;
          await get().reloadCurrentTrack();
          if (resumeSec > 1) {
            audio.currentTime = resumeSec;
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
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      resetDemoBridge();
      const bridge = getAsioBridge();
      const [spAuth, amAuth, snapshot] = await Promise.all([
        bridge.auth.getSpotifyState(),
        bridge.auth.getAppleMusicState(),
        bridge.library.getSnapshot()
      ]);
      set({
        spotifyAuth: spAuth,
        appleAuth: amAuth,
        library: snapshot,
        queue: [],
        currentIndex: -1,
        currentTrack: null,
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

    playQueue: async (tracks, startIndex = 0) => {
      if (tracks.length === 0) return;
      const safeIndex = Math.max(0, Math.min(startIndex, tracks.length - 1));
      await loadAndPlayIndex(tracks, safeIndex);
    },

    togglePlayPause: () => {
      if (!get().currentTrack) return;
      if (audio.paused) {
        void audio.play();
      } else {
        audio.pause();
      }
    },

    seekTo: (ms) => {
      audio.currentTime = Math.max(0, ms / 1000);
      set({ currentTimeMs: Math.max(0, ms) });
    },

    setVolume: (vol) => {
      const clamped = Math.max(0, Math.min(1, vol));
      audio.volume = clamped;
      set({ volume: clamped, isMuted: clamped === 0 });
    },

    toggleMute: () => {
      const nextMuted = !get().isMuted;
      audio.volume = nextMuted ? 0 : get().volume || 0.5;
      set({ isMuted: nextMuted });
    },

    skipNext: () => {
      const { queue, currentIndex, isShuffled, repeatMode } = get();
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
        audio.pause();
        set({ isPlaying: false });
        return;
      }
      void loadAndPlayIndex(queue, nextIndex);
    },

    skipPrevious: () => {
      const { queue, currentIndex } = get();
      if (queue.length === 0) return;
      if (audio.currentTime > 3) {
        audio.currentTime = 0;
        set({ currentTimeMs: 0 });
        return;
      }
      const prevIndex = currentIndex > 0 ? currentIndex - 1 : 0;
      void loadAndPlayIndex(queue, prevIndex);
    },

    toggleShuffle: () => set((s) => ({ isShuffled: !s.isShuffled })),

    cycleRepeat: () =>
      set((s) => ({
        repeatMode: s.repeatMode === 'off' ? 'all' : s.repeatMode === 'all' ? 'one' : 'off'
      })),

    reloadCurrentTrack: async () => {
      const { queue, currentIndex } = get();
      if (currentIndex >= 0 && queue[currentIndex]) {
        await loadAndPlayIndex(queue, currentIndex);
      }
    }
  };
});
