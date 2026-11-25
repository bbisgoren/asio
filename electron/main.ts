import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, shell, Tray } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AppSettings,
  PlaybackSource,
  Playlist,
  SearchFilter,
  ShiftDestination,
  ShiftExecuteRequest,
  Track
} from './types';
import { AppleMusicService } from './services/appleMusic';
import { LocalAudioProxy } from './services/audioProxy';
import { scanAudioFile, scanAudioFolder, SUPPORTED_AUDIO_EXTENSIONS } from './services/localMusic';
import { deduplicateTracks, MetadataMatchingEngine } from './services/matcher';
import { ShiftEngine } from './services/shiftEngine';
import { SpotifyService } from './services/spotify';
import { LocalDataStore } from './services/store';
import { SyncEngine } from './services/syncEngine';
import { YouTubeMusicService } from './services/ytmusic';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let store: LocalDataStore;
let spotify: SpotifyService;
let appleMusic: AppleMusicService;
let ytMusic: YouTubeMusicService;
let matcher: MetadataMatchingEngine;
let audioProxy: LocalAudioProxy;
let syncEngine: SyncEngine;
let shiftEngine: ShiftEngine;
const folderWatchers = new Map<string, fs.FSWatcher>();
const folderWatchTimers = new Map<string, ReturnType<typeof setTimeout>>();

function closeAllFolderWatchers(): void {
  for (const t of folderWatchTimers.values()) clearTimeout(t);
  folderWatchTimers.clear();
  for (const w of folderWatchers.values()) {
    try {
      w.close();
    } catch {
      // ignore
    }
  }
  folderWatchers.clear();
}

function refreshFolderWatchers(): void {
  if (!store) return;
  const activeFolders = new Set(store.getLocalFolders().map((f) => f.path));

  for (const [folderPath, watcher] of folderWatchers.entries()) {
    if (!activeFolders.has(folderPath)) {
      try {
        watcher.close();
      } catch {
        // ignore
      }
      folderWatchers.delete(folderPath);
    }
  }

  for (const folderPath of activeFolders) {
    if (folderWatchers.has(folderPath) || !fs.existsSync(folderPath)) continue;
    try {
      const watcher = fs.watch(folderPath, { recursive: true }, () => {
        const existingTimer = folderWatchTimers.get(folderPath);
        if (existingTimer) clearTimeout(existingTimer);
        const timer = setTimeout(() => {
          folderWatchTimers.delete(folderPath);
          if (!fs.existsSync(folderPath)) return;
          const scanned = scanAudioFolder(folderPath);
          store.addOrUpdateLocalFolder(folderPath, scanned);
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('library:updated', getSnapshot());
          }
        }, 1500);
        folderWatchTimers.set(folderPath, timer);
      });
      watcher.on('error', () => {
        folderWatchers.delete(folderPath);
      });
      folderWatchers.set(folderPath, watcher);
    } catch {
      // Ignore platforms/filesystems without recursive watch support
    }
  }
}

function resolveAppIcon(): string | undefined {
  const candidates = [
    path.join(__dirname, '..', 'build', 'icon.ico'),
    path.join(__dirname, '..', 'build', 'icon.png'),
    path.join(process.resourcesPath ?? '', 'icon.ico'),
    path.join(process.resourcesPath ?? '', 'icon.png')
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function setupTray(): void {
  if (tray) return;
  try {
    const iconPath = resolveAppIcon();
    if (!iconPath) return;
    const img = nativeImage.createFromPath(iconPath);
    if (img.isEmpty()) return;

    tray = new Tray(img);
    tray.setToolTip('ASIO — All Songs In One');
    const showMainWindow = () => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        createWindow();
        return;
      }
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    };
    const sendMedia = (action: 'toggle' | 'next' | 'prev') => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('tray:media-action', action);
      }
    };
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: "ASIO'yu Göster", click: showMainWindow },
        { type: 'separator' },
        { label: 'Oynat / Duraklat', click: () => sendMedia('toggle') },
        { label: 'Sonraki Şarkı', click: () => sendMedia('next') },
        { label: 'Önceki Şarkı', click: () => sendMedia('prev') },
        { type: 'separator' },
        { label: 'Çıkış', click: () => app.quit() }
      ])
    );
    tray.on('click', showMainWindow);
    tray.on('double-click', showMainWindow);
  } catch {
    // Non-fatal if tray initialization is unsupported
  }
}

function getSnapshot(): ReturnType<LocalDataStore['getLibrarySnapshot']> {
  return audioProxy.enrichSnapshot(store.getLibrarySnapshot());
}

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
    icon: resolveAppIcon(),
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

  mainWindow.on('focus', () => {
    syncEngine?.triggerSmartSyncIfStale(120_000);
  });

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
  ipcMain.handle('auth:spotify:setClientId', (_e, clientId: string) =>
    spotify.setClientId(String(clientId ?? ''))
  );
  ipcMain.handle('auth:spotify:connect', (_e, clientId?: string) => spotify.connectWithPkce(clientId));
  ipcMain.handle('auth:spotify:connectWeb', () => spotify.connectWithWebLogin());
  ipcMain.handle('auth:spotify:refreshProfile', () => spotify.refreshProfile());
  ipcMain.handle('auth:spotify:disconnect', () => spotify.disconnect());

  ipcMain.handle('auth:apple:state', () => appleMusic.getAuthState());
  ipcMain.handle(
    'auth:apple:connect',
    (_e, devToken: string, userToken: string, storefront?: string) =>
      appleMusic.connect(String(devToken ?? ''), String(userToken ?? ''), storefront)
  );
  ipcMain.handle('auth:apple:connectWeb', (_e, storefront?: string) =>
    appleMusic.connectWithWebLogin(storefront)
  );
  ipcMain.handle('auth:apple:disconnect', () => appleMusic.disconnect());

  ipcMain.handle('auth:ytmusic:state', () => ytMusic.getAuthState());
  ipcMain.handle('auth:ytmusic:connectWeb', () => ytMusic.connectWithWebLogin());
  ipcMain.handle('auth:ytmusic:disconnect', () => ytMusic.disconnect());

  // SongShift-style Transfer (Shift)
  ipcMain.handle('shift:previewUrl', (_e, url: string) =>
    shiftEngine.previewSourceFromUrl(String(url ?? ''))
  );
  ipcMain.handle('shift:previewLibrary', (_e, playlistId: string) =>
    shiftEngine.previewSourceFromLibrary(String(playlistId ?? ''))
  );
  ipcMain.handle('shift:match', (_e, tracks: Track[], destination: ShiftDestination) =>
    shiftEngine.matchTracks(tracks, destination)
  );
  ipcMain.handle('shift:searchManual', (_e, query: string, destination: ShiftDestination) =>
    shiftEngine.searchManualMatch(String(query ?? ''), destination)
  );
  ipcMain.handle('shift:execute', async (_e, req: ShiftExecuteRequest) => {
    const res = await shiftEngine.executeShift(req);
    return { ...res, snapshot: audioProxy.enrichSnapshot(res.snapshot) };
  });

  // Unified Search (Local + Spotify + YouTube Music)
  ipcMain.handle('search:unified', async (_e, query: string, filter: SearchFilter) => {
    const trimmed = String(query ?? '').trim().slice(0, 200);
    if (!trimmed) return [];

    let tracks: Track[] = [];
    if (filter === 'SPOTIFY') {
      tracks = await spotify.searchTracks(trimmed);
    } else if (filter === 'YOUTUBE_MUSIC') {
      tracks = await ytMusic.searchSongs(trimmed);
    } else {
      const localHits = store.searchLocalTracks(trimmed).map((t) => audioProxy.enrichTrack(t));
      const spConnected = spotify.getAuthState().isConnected;
      const [spRes, ytRes] = await Promise.allSettled([
        spConnected ? spotify.searchTracks(trimmed) : Promise.resolve([]),
        ytMusic.searchSongs(trimmed)
      ]);
      const spTracks = spRes.status === 'fulfilled' ? spRes.value : [];
      const ytTracks = ytRes.status === 'fulfilled' ? ytRes.value : [];
      if (
        localHits.length === 0 &&
        spTracks.length === 0 &&
        ytTracks.length === 0 &&
        ytRes.status === 'rejected'
      ) {
        throw ytRes.reason;
      }
      const remoteMerged = deduplicateTracks(spTracks, ytTracks);
      const seenIds = new Set(localHits.map((t) => t.canonicalId));
      tracks = [...localHits, ...remoteMerged.filter((t) => !seenIds.has(t.canonicalId))];
    }

    if (tracks.length > 0) {
      store.upsertTracks(tracks);
    }
    return tracks.map((t) => audioProxy.enrichTrack(t));
  });

  // Library & 2-Way Sync (Spotify + Apple Music)
  ipcMain.handle('library:snapshot', () => getSnapshot());
  ipcMain.handle('library:syncSpotify', () => spotify.syncUserPlaylists());
  ipcMain.handle('library:syncAll', async () =>
    audioProxy.enrichSnapshot(await syncEngine.syncAllConnected())
  );
  ipcMain.handle('library:retrySync', async () =>
    audioProxy.enrichSnapshot(await syncEngine.retryFailedJobs())
  );
  ipcMain.handle('library:setAutoSyncInterval', (_e, minutes: number) =>
    audioProxy.enrichSnapshot(syncEngine.setAutoSyncInterval(Number(minutes)))
  );
  ipcMain.handle('library:mergePlaylists', (_e, title: string, sourcePlaylistIds: string[]) => {
    store.mergePlaylistsIntoUnified(String(title ?? ''), sourcePlaylistIds);
    return getSnapshot();
  });

  ipcMain.handle('library:pushPlaylist', async (_e, playlistId: string) =>
    audioProxy.enrichSnapshot(await syncEngine.pushLocalPlaylistToConnected(String(playlistId ?? '')))
  );

  ipcMain.handle('library:toggleFavorite', async (_e, track: Track) => {
    const isFavorite = store.toggleFavorite(track);
    void syncEngine.enqueueAndSync(isFavorite ? 'LIKE' : 'UNLIKE', track);
    return { isFavorite, snapshot: getSnapshot() };
  });

  ipcMain.handle('library:recordPlay', (_e, track: Track) => {
    store.recordPlay(track);
    return getSnapshot();
  });

  ipcMain.handle('library:createPlaylist', (_e, title: string, description?: string) => {
    store.createLocalPlaylist(String(title ?? ''), description);
    return getSnapshot();
  });

  ipcMain.handle('library:importUrl', async (_e, rawUrl: string) => {
    const preview = await shiftEngine.previewSourceFromUrl(String(rawUrl ?? ''));
    const created: Playlist = {
      id: `local:import-${Date.now()}`,
      title: preview.title,
      description: preview.description,
      artworkUrl: preview.artworkUrl ?? preview.tracks[0]?.artworkUrl,
      source: 'LOCAL',
      trackCount: preview.tracks.length,
      tracks: preview.tracks,
      lastSyncedAt: Date.now()
    };
    store.upsertPlaylists([created]);
    return { playlist: created, snapshot: getSnapshot() };
  });

  ipcMain.handle('library:renamePlaylist', (_e, playlistId: string, title: string) => {
    store.renamePlaylist(String(playlistId ?? ''), String(title ?? ''));
    return getSnapshot();
  });

  ipcMain.handle('library:deletePlaylist', (_e, playlistId: string) => {
    store.deletePlaylist(String(playlistId ?? ''));
    return getSnapshot();
  });

  ipcMain.handle('library:addToPlaylist', async (_e, playlistId: string, track: Track) => {
    store.addTrackToPlaylist(String(playlistId ?? ''), track);
    void syncEngine.enqueueAndSync('ADD_TO_PLAYLIST', track, playlistId);
    return getSnapshot();
  });

  ipcMain.handle('library:removeFromPlaylist', async (_e, playlistId: string, canonicalId: string) => {
    const track = store.getTrack(canonicalId);
    store.removeTrackFromPlaylist(String(playlistId ?? ''), String(canonicalId ?? ''));
    if (track) {
      void syncEngine.enqueueAndSync('REMOVE_FROM_PLAYLIST', track, playlistId);
    }
    return getSnapshot();
  });

  // Local Music ("Bilgisayarım")
  ipcMain.handle('local:pickFiles', async () => {
    const extensions = Array.from(SUPPORTED_AUDIO_EXTENSIONS).map((ext) => ext.slice(1));
    const res = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: 'Müzik dosyalarını seç',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Ses Dosyaları', extensions }]
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { addedCount: 0, snapshot: getSnapshot() };
    }
    const scanned = res.filePaths
      .map((p) => scanAudioFile(p))
      .filter((t): t is Track => Boolean(t));
    const addedCount = store.addLocalFiles(scanned);
    return { addedCount, snapshot: getSnapshot() };
  });

  ipcMain.handle('local:pickFolder', async () => {
    const res = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: 'Müzik klasörü seç',
      properties: ['openDirectory']
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { addedCount: 0, snapshot: getSnapshot() };
    }
    const folderPath = res.filePaths[0];
    const scanned = scanAudioFolder(folderPath);
    store.addOrUpdateLocalFolder(folderPath, scanned);
    refreshFolderWatchers();
    return { addedCount: scanned.length, snapshot: getSnapshot() };
  });

  ipcMain.handle('local:importPaths', (_e, rawPaths: string[]) => {
    if (!Array.isArray(rawPaths) || rawPaths.length === 0) {
      return { addedCount: 0, snapshot: getSnapshot() };
    }
    let addedCount = 0;
    const singleFiles: Track[] = [];
    for (const raw of rawPaths) {
      if (typeof raw !== 'string' || !raw.trim()) continue;
      try {
        const stat = fs.statSync(raw);
        if (stat.isDirectory()) {
          const folderTracks = scanAudioFolder(raw);
          store.addOrUpdateLocalFolder(raw, folderTracks);
          addedCount += folderTracks.length;
        } else if (stat.isFile()) {
          const t = scanAudioFile(raw);
          if (t) singleFiles.push(t);
        }
      } catch {
        // ignore invalid path
      }
    }
    if (singleFiles.length > 0) {
      addedCount += store.addLocalFiles(singleFiles);
    }
    refreshFolderWatchers();
    return { addedCount, snapshot: getSnapshot() };
  });

  ipcMain.handle('local:rescanFolders', () => {
    let totalCount = 0;
    for (const folder of store.getLocalFolders()) {
      if (fs.existsSync(folder.path)) {
        const scanned = scanAudioFolder(folder.path);
        store.addOrUpdateLocalFolder(folder.path, scanned);
        totalCount += scanned.length;
      }
    }
    return { totalCount, snapshot: getSnapshot() };
  });

  ipcMain.handle('local:removeFolder', (_e, folderPath: string) => {
    store.removeLocalFolder(String(folderPath ?? ''));
    refreshFolderWatchers();
    return getSnapshot();
  });

  ipcMain.handle('local:removeTrack', (_e, canonicalId: string) => {
    store.removeLocalTrack(String(canonicalId ?? ''));
    audioProxy.invalidate(String(canonicalId ?? ''));
    return getSnapshot();
  });

  ipcMain.handle('local:showInFolder', (_e, filePath: string) => {
    const target = String(filePath ?? '').trim();
    if (target && fs.existsSync(target)) {
      shell.showItemInFolder(target);
    }
  });

  // Playback & Resolver
  ipcMain.handle('playback:prepareTrackUrl', async (_e, track: Track) => {
    store.upsertTracks([track]);
    return audioProxy.getStreamUrl(track.canonicalId);
  });

  ipcMain.handle('playback:getStreamInfo', (_e, track: Track) => {
    return audioProxy.getStreamInfo(track);
  });

  ipcMain.handle(
    'playback:setPreferredSource',
    (_e, canonicalId: string, source: PlaybackSource | null) => {
      const updated = store.setTrackPreferredSource(String(canonicalId ?? ''), source);
      audioProxy.invalidate(String(canonicalId ?? ''));
      return {
        track: updated ? audioProxy.enrichTrack(updated) : undefined,
        snapshot: getSnapshot()
      };
    }
  );

  ipcMain.handle('playback:bindLocalFile', async (_e, track: Track) => {
    const extensions = Array.from(SUPPORTED_AUDIO_EXTENSIONS).map((ext) => ext.slice(1));
    const res = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: `"${track.title}" için ses dosyası seç`,
      properties: ['openFile'],
      filters: [{ name: 'Ses Dosyaları', extensions }]
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { track: undefined, snapshot: getSnapshot() };
    }
    const scanned = scanAudioFile(res.filePaths[0]);
    if (!scanned) {
      throw new Error('Seçilen ses dosyası okunamadı.');
    }
    const merged: Track = {
      ...track,
      localPath: scanned.localPath,
      localFormat: scanned.localFormat,
      localSampleRate: scanned.localSampleRate,
      localBitDepth: scanned.localBitDepth,
      localBitrateKbps: scanned.localBitrateKbps,
      localFileSize: scanned.localFileSize,
      hasLocalArtwork: scanned.hasLocalArtwork,
      preferredSource: 'local'
    };
    store.upsertTracks([merged]);
    store.addLocalFiles([merged]);
    audioProxy.invalidate(track.canonicalId);
    return { track: audioProxy.enrichTrack(merged), snapshot: getSnapshot() };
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

  ipcMain.handle(
    'playback:spotify:play',
    (_e, track: Track, positionMs?: number, deviceId?: string, volumePercent?: number) =>
      spotify.playTrackForAsio(track, positionMs, deviceId, volumePercent)
  );
  ipcMain.handle('playback:spotify:pause', () => spotify.pausePlayback());
  ipcMain.handle('playback:spotify:resume', (_e, deviceId?: string) =>
    spotify.resumePlayback(deviceId)
  );
  ipcMain.handle('playback:spotify:seek', (_e, positionMs: number) =>
    spotify.seekPlayback(positionMs)
  );
  ipcMain.handle('playback:spotify:volume', (_e, volumePercent: number) =>
    spotify.setPlaybackVolume(volumePercent)
  );
  ipcMain.handle('playback:spotify:state', () => spotify.getPlaybackState());
  ipcMain.handle('playback:spotify:devices', () => spotify.getDevices());
  ipcMain.handle('playback:spotify:openClient', () => spotify.openSpotifyClient());

  // Settings
  ipcMain.handle('settings:get', () => store.getSettings());
  ipcMain.handle('settings:update', (_e, patch: Partial<AppSettings>) => {
    const prev = store.getSettings();
    const next = store.updateSettings(patch);
    if (
      prev.audioQuality !== next.audioQuality ||
      prev.preferredAudioCodec !== next.preferredAudioCodec ||
      prev.preferredPrimarySource !== next.preferredPrimarySource ||
      prev.localFilesEnabled !== next.localFilesEnabled ||
      prev.autoSourceSelect !== next.autoSourceSelect
    ) {
      audioProxy.clearCache();
    }
    return next;
  });
}

app.commandLine.appendSwitch('disable-blink-features', 'AutomationControlled');

app.whenReady().then(async () => {
  store = new LocalDataStore();
  spotify = new SpotifyService(store);
  appleMusic = new AppleMusicService(store);
  ytMusic = new YouTubeMusicService(store);
  matcher = new MetadataMatchingEngine(ytMusic, store);
  audioProxy = new LocalAudioProxy(store, matcher, ytMusic);
  syncEngine = new SyncEngine(store, spotify, appleMusic, ytMusic);
  shiftEngine = new ShiftEngine(store, spotify, appleMusic, ytMusic);

  await audioProxy.start();
  registerIpcHandlers();
  createWindow();
  setupTray();
  refreshFolderWatchers();

  syncEngine.startAutoSync((snapshot) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('library:updated', audioProxy.enrichSnapshot(snapshot));
    }
  });
  setTimeout(() => syncEngine.triggerSmartSyncIfStale(10_000), 2500);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  tray?.destroy();
  tray = null;
});

app.on('window-all-closed', () => {
  closeAllFolderWatchers();
  syncEngine?.stopAutoSync();
  audioProxy?.close();
  if (process.platform !== 'darwin') app.quit();
});
