import { app, BrowserWindow, ipcMain } from 'electron';
import path from 'node:path';
import type { AppSettings, SearchFilter, ShiftDestination, ShiftExecuteRequest, Track } from './types';
import { AppleMusicService } from './services/appleMusic';
import { LocalAudioProxy } from './services/audioProxy';
import { deduplicateTracks, MetadataMatchingEngine } from './services/matcher';
import { ShiftEngine } from './services/shiftEngine';
import { SpotifyService } from './services/spotify';
import { LocalDataStore } from './services/store';
import { SyncEngine } from './services/syncEngine';
import { YouTubeMusicService } from './services/ytmusic';

let mainWindow: BrowserWindow | null = null;
let store: LocalDataStore;
let spotify: SpotifyService;
let appleMusic: AppleMusicService;
let ytMusic: YouTubeMusicService;
let matcher: MetadataMatchingEngine;
let audioProxy: LocalAudioProxy;
let syncEngine: SyncEngine;
let shiftEngine: ShiftEngine;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    // Pencere 720px altına indiğinde arayüz mobil düzene geçer.
    minWidth: 360,
    minHeight: 560,
    backgroundColor: '#09090b',
    frame: false,
    titleBarStyle: 'hidden',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL ?? (!app.isPackaged ? 'http://localhost:5173' : '');
  if (devUrl && !app.isPackaged) {
    void mainWindow.loadURL(devUrl).catch(() => {
      void mainWindow?.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
    });
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  // Window controls
  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.handle('window:close', () => mainWindow?.close());
  ipcMain.handle('window:toggleDevTools', () => {
    if (!mainWindow || !store.getSettings().developerMode) return;
    mainWindow.webContents.toggleDevTools();
  });

  // Auth — Spotify & Apple Music
  ipcMain.handle('auth:spotify:state', () => spotify.getAuthState());
  ipcMain.handle('auth:spotify:redirectUri', () => spotify.getRedirectUri());
  ipcMain.handle('auth:spotify:setClientId', (_e, clientId: string) => spotify.setClientId(clientId));
  ipcMain.handle('auth:spotify:connect', (_e, clientId?: string) => spotify.connectWithPkce(clientId));
  ipcMain.handle('auth:spotify:disconnect', () => spotify.disconnect());

  ipcMain.handle('auth:apple:state', () => appleMusic.getAuthState());
  ipcMain.handle(
    'auth:apple:connect',
    (_e, devToken: string, userToken: string, storefront?: string) =>
      appleMusic.connect(devToken, userToken, storefront)
  );
  ipcMain.handle('auth:apple:connectWeb', (_e, storefront?: string) =>
    appleMusic.connectWithWebLogin(storefront)
  );
  ipcMain.handle('auth:apple:disconnect', () => appleMusic.disconnect());

  // SongShift-style Transfer (Shift)
  ipcMain.handle('shift:previewUrl', (_e, url: string) => shiftEngine.previewSourceFromUrl(url));
  ipcMain.handle('shift:previewLibrary', (_e, playlistId: string) =>
    shiftEngine.previewSourceFromLibrary(playlistId)
  );
  ipcMain.handle('shift:match', (_e, tracks: Track[], destination: ShiftDestination) =>
    shiftEngine.matchTracks(tracks, destination)
  );
  ipcMain.handle('shift:searchManual', (_e, query: string, destination: ShiftDestination) =>
    shiftEngine.searchManualMatch(query, destination)
  );
  ipcMain.handle('shift:execute', (_e, req: ShiftExecuteRequest) => shiftEngine.executeShift(req));

  // Unified Search
  ipcMain.handle('search:unified', async (_e, query: string, filter: SearchFilter) => {
    const trimmed = query.trim();
    if (!trimmed) return [];

    let tracks: Track[] = [];
    if (filter === 'SPOTIFY') {
      tracks = await spotify.searchTracks(trimmed);
    } else if (filter === 'YOUTUBE_MUSIC') {
      tracks = await ytMusic.searchSongs(trimmed);
    } else {
      const spConnected = spotify.getAuthState().isConnected;
      const [spRes, ytRes] = await Promise.allSettled([
        spConnected ? spotify.searchTracks(trimmed) : Promise.resolve([]),
        ytMusic.searchSongs(trimmed)
      ]);
      const spTracks = spRes.status === 'fulfilled' ? spRes.value : [];
      const ytTracks = ytRes.status === 'fulfilled' ? ytRes.value : [];
      if (spTracks.length === 0 && ytTracks.length === 0 && ytRes.status === 'rejected') {
        throw ytRes.reason;
      }
      tracks = deduplicateTracks(spTracks, ytTracks);
    }

    if (tracks.length > 0) {
      store.upsertTracks(tracks);
    }
    return tracks;
  });

  // Library & 2-Way Sync (Spotify + Apple Music)
  ipcMain.handle('library:snapshot', () => store.getLibrarySnapshot());
  ipcMain.handle('library:syncSpotify', () => spotify.syncUserPlaylists());
  ipcMain.handle('library:syncAll', () => syncEngine.syncAllConnected());
  ipcMain.handle('library:retrySync', () => syncEngine.retryFailedJobs());
  ipcMain.handle('library:setAutoSyncInterval', (_e, minutes: number) =>
    syncEngine.setAutoSyncInterval(minutes)
  );
  ipcMain.handle('library:mergePlaylists', (_e, title: string, sourcePlaylistIds: string[]) => {
    store.mergePlaylistsIntoUnified(title, sourcePlaylistIds);
    return store.getLibrarySnapshot();
  });

  ipcMain.handle('library:toggleFavorite', async (_e, track: Track) => {
    const isFavorite = store.toggleFavorite(track);
    void syncEngine.enqueueAndSync(isFavorite ? 'LIKE' : 'UNLIKE', track);
    return { isFavorite, snapshot: store.getLibrarySnapshot() };
  });

  ipcMain.handle('library:recordPlay', (_e, track: Track) => {
    store.recordPlay(track);
    return store.getLibrarySnapshot();
  });

  ipcMain.handle('library:createPlaylist', (_e, title: string, description?: string) => {
    store.createLocalPlaylist(title, description);
    return store.getLibrarySnapshot();
  });

  ipcMain.handle('library:addToPlaylist', async (_e, playlistId: string, track: Track) => {
    store.addTrackToPlaylist(playlistId, track);
    void syncEngine.enqueueAndSync('ADD_TO_PLAYLIST', track, playlistId);
    return store.getLibrarySnapshot();
  });

  ipcMain.handle('library:removeFromPlaylist', async (_e, playlistId: string, canonicalId: string) => {
    const track = store.getTrack(canonicalId);
    store.removeTrackFromPlaylist(playlistId, canonicalId);
    if (track) {
      void syncEngine.enqueueAndSync('REMOVE_FROM_PLAYLIST', track, playlistId);
    }
    return store.getLibrarySnapshot();
  });

  // Playback & Resolver
  ipcMain.handle('playback:prepareTrackUrl', async (_e, track: Track) => {
    store.upsertTracks([track]);
    return audioProxy.getStreamUrl(track.canonicalId);
  });

  ipcMain.handle('playback:findAlternatives', (_e, track: Track) =>
    matcher.findAlternatives(track)
  );

  ipcMain.handle(
    'playback:overrideMapping',
    (_e, spotifyId: string, ytVideoId: string, canonicalId: string) => {
      matcher.overrideMapping(spotifyId, ytVideoId);
      audioProxy.invalidate(canonicalId);
    }
  );

  ipcMain.handle('playback:clearCache', () => audioProxy.clearCache());

  // Settings
  ipcMain.handle('settings:get', () => store.getSettings());
  ipcMain.handle('settings:update', (_e, patch: Partial<AppSettings>) => {
    const prev = store.getSettings();
    const next = store.updateSettings(patch);
    if (
      prev.audioQuality !== next.audioQuality ||
      prev.preferredAudioCodec !== next.preferredAudioCodec
    ) {
      audioProxy.clearCache();
    }
    return next;
  });
}

app.whenReady().then(async () => {
  store = new LocalDataStore();
  spotify = new SpotifyService(store);
  appleMusic = new AppleMusicService(store);
  ytMusic = new YouTubeMusicService();
  matcher = new MetadataMatchingEngine(ytMusic, store);
  audioProxy = new LocalAudioProxy(store, matcher, ytMusic);
  syncEngine = new SyncEngine(store, spotify, appleMusic);
  shiftEngine = new ShiftEngine(store, spotify, appleMusic, ytMusic);

  await audioProxy.start();
  registerIpcHandlers();
  createWindow();

  syncEngine.startAutoSync((snapshot) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('library:updated', snapshot);
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  syncEngine?.stopAutoSync();
  audioProxy?.close();
  if (process.platform !== 'darwin') app.quit();
});
