import { t } from './i18n';
import type { PlaylistPatch } from './types';
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, shell, Tray } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isAllowedAppNavigation, isSafeExternalUrl } from './windowSecurity';
import type {
  AppSettings,
  DiscoverFeed,
  DiscoverSection,
  PlaybackSource,
  Playlist,
  RemoteCommandPayload,
  RemotePlaybackState,
  SearchFilter,
  ShiftDestination,
  ShiftExecuteRequest,
  Track
} from './types';
import { AppleMusicService } from './services/appleMusic';
import { LocalAudioProxy } from './services/audioProxy';
import { CoverResolver, isVideoArt } from './services/coverResolver';
import { DeviceControlService } from './services/deviceControl';
import { scanAudioFile, scanAudioFolder, SUPPORTED_AUDIO_EXTENSIONS } from './services/localMusic';
import { deduplicateTracks, MetadataMatchingEngine } from './services/matcher';
import { ShiftEngine } from './services/shiftEngine';
import { SpotifyService } from './services/spotify';
import type { SpotifyEngineMemory } from './services/spotifyWebEngine';
import { LocalDataStore } from './services/store';
import { SyncEngine } from './services/syncEngine';
import { resolveLanguage, setLanguage, type LanguageChoice } from './i18n';
import { startAutoUpdate } from './services/updater';
import { parseYouTubePlaylistUrl, parseYouTubeVideoUrl } from './services/urlParsers';
import { YouTubeMusicService } from './services/ytmusic';
import { YouTubeMusicWebEngine } from './services/ytMusicWebEngine';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let store: LocalDataStore;
let spotify: SpotifyService;
let appleMusic: AppleMusicService;
let ytMusic: YouTubeMusicService;
let covers: CoverResolver;
let ytMusicWeb: YouTubeMusicWebEngine;
let matcher: MetadataMatchingEngine;
let audioProxy: LocalAudioProxy;
let syncEngine: SyncEngine;
let shiftEngine: ShiftEngine;
let deviceControl: DeviceControlService;
const folderWatchers = new Map<string, fs.FSWatcher>();
const folderWatchTimers = new Map<string, ReturnType<typeof setTimeout>>();
let discoverCache: DiscoverFeed | null = null;
/** Shared monotonic request counter for all players: the latest request wins. */
let playbackGeneration = 0;

/** Starts a new play/stop request; the returned function indicates whether the request is stale. */
function beginPlaybackRequest(): () => boolean {
  const generation = ++playbackGeneration;
  return () => generation !== playbackGeneration;
}
const DISCOVER_CACHE_TTL_MS = 15 * 60_000;
const appStartedAt = Date.now();
const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  });
}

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
  const candidates = app.isPackaged
    ? [
        path.join(process.resourcesPath ?? '', 'icon.ico'),
        path.join(process.resourcesPath ?? '', 'icon.png'),
        path.join(__dirname, '..', 'build', 'icon.ico'),
        path.join(__dirname, '..', 'build', 'icon.png')
      ]
    : [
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
        { label: t('Show ASIO'), click: showMainWindow },
        { type: 'separator' },
        { label: t('Play / Pause'), click: () => sendMedia('toggle') },
        { label: t('Next song'), click: () => sendMedia('next') },
        { label: t('Previous song'), click: () => sendMedia('prev') },
        { type: 'separator' },
        { label: t('Quit'), click: () => app.quit() }
      ])
    );
    tray.on('click', showMainWindow);
    tray.on('double-click', showMainWindow);
  } catch {
    // Non-fatal if tray initialization is unsupported
  }
}

let isQuitting = false;
let lanRunning = false;

function sendMediaAction(action: 'toggle' | 'next' | 'prev'): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('tray:media-action', action);
  }
}

/** Applies the system behavior settings at startup and whenever they change. */
function applySystemSettings(): void {
  const settings = store.getSettings();
  globalShortcut.unregisterAll();
  if (settings.globalMediaKeys) {
    globalShortcut.register('MediaPlayPause', () => sendMediaAction('toggle'));
    globalShortcut.register('MediaNextTrack', () => sendMediaAction('next'));
    globalShortcut.register('MediaPreviousTrack', () => sendMediaAction('prev'));
  }
  // In development, the setting would launch electron.exe.
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: settings.launchAtLogin });
}

function applySystemLanguage(choice: LanguageChoice): void {
  setLanguage(resolveLanguage(choice, app.getPreferredSystemLanguages()[0] ?? app.getLocale()));
}

/** Gives songs already in the library their album art in place of a video frame, a few at a time. */
async function repairLibraryCovers(): Promise<void> {
  if (store.getSettings().demoMode) return;
  const pending = store.listAllTracks().filter((track) => isVideoArt(track.artworkUrl));
  for (let i = 0; i < pending.length; i += 12) {
    const batch = await covers.withAlbumArt(pending.slice(i, i + 12), 15_000);
    const art = new Map(batch.filter((t) => t.artworkUrl && !isVideoArt(t.artworkUrl)).map((t) => [t.canonicalId, t.artworkUrl!]));
    if (art.size === 0) continue;
    store.replaceArtwork(art);
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('library:updated', getSnapshot());
  }
}

function getSnapshot(): ReturnType<LocalDataStore['getLibrarySnapshot']> {
  return audioProxy.enrichSnapshot(store.getLibrarySnapshot());
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    // The UI switches to its mobile layout when the window is narrower than 720px.
    minWidth: 360,
    minHeight: 560,
    show: false,
    backgroundColor: '#09090b',
    frame: false,
    titleBarStyle: 'hidden',
    icon: resolveAppIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  let shown = false;
  const showWindowOnce = () => {
    // Keep the window hidden for automated verification.
    if (process.env.ASIO_HIDDEN === '1') return;
    if (shown || !mainWindow || mainWindow.isDestroyed()) return;
    shown = true;
    mainWindow.show();
  };
  mainWindow.on('close', (event) => {
    if (isQuitting || !store.getSettings().closeToTray) return;
    setupTray();
    if (!tray) return;
    event.preventDefault();
    mainWindow?.hide();
  });
  mainWindow.once('ready-to-show', showWindowOnce);
  setTimeout(showWindowOnce, 1500);

  const indexPath = path.join(__dirname, '..', 'dist', 'index.html');
  const devUrl = app.isPackaged
    ? ''
    : (process.env.VITE_DEV_SERVER_URL ?? 'http://localhost:5173');
  const appUrls = [pathToFileURL(indexPath).href, ...(devUrl ? [devUrl] : [])];

  // Do not open new windows in the app; send HTTPS links to the system browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedAppNavigation(url, appUrls)) event.preventDefault();
  });
  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());

  if (devUrl) {
    void mainWindow.loadURL(devUrl).catch(() => {
      void mainWindow?.loadFile(indexPath);
    });
  } else {
    void mainWindow.loadFile(indexPath);
  }

  mainWindow.on('focus', () => {
    if (Date.now() - appStartedAt < 4000) return;
    syncEngine?.triggerSmartSyncIfStale(30_000);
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
  // Small window shapes: the mini player (always on top) and the phone-sized layout.
  let windowMode: 'normal' | 'mini' | 'mobile' = 'normal';
  let normalBounds: Electron.Rectangle | null = null;
  const toggleWindowMode = (target: 'mini' | 'mobile'): boolean => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    const next = windowMode === target ? 'normal' : target;
    if (windowMode === 'normal') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      normalBounds = mainWindow.getBounds();
    }
    windowMode = next;
    mainWindow.setAlwaysOnTop(next === 'mini');
    mainWindow.setMinimumSize(320, next === 'mini' ? 360 : 560);
    if (next === 'mini') mainWindow.setSize(400, 420);
    else if (next === 'mobile') mainWindow.setSize(400, 760);
    else if (normalBounds) mainWindow.setBounds(normalBounds);
    return next === target;
  };
  ipcMain.handle('window:toggleMini', () => toggleWindowMode('mini'));
  ipcMain.handle('window:toggleMobile', () => toggleWindowMode('mobile'));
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
  ipcMain.handle('auth:spotify:connect', (_e, clientId?: string) => {
    discoverCache = null;
    return spotify.connectWithPkce(clientId);
  });
  ipcMain.handle('auth:spotify:connectWeb', async () => {
    discoverCache = null;
    return spotify.connectWithWebLogin();
  });
  ipcMain.handle('auth:spotify:refreshProfile', () => spotify.refreshProfile());
  ipcMain.handle('auth:spotify:disconnect', () => {
    discoverCache = null;
    return spotify.disconnect();
  });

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
  ipcMain.handle('auth:ytmusic:connectWeb', async (_e, clientId?: string, clientSecret?: string) => {
    discoverCache = null;
    return ytMusic.connectWithGoogle(
      typeof clientId === 'string' ? clientId : undefined,
      typeof clientSecret === 'string' ? clientSecret : undefined
    );
  });
  ipcMain.handle('auth:ytmusic:disconnect', async () => {
    discoverCache = null;
    return ytMusic.disconnect();
  });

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
  // Spotify catalog: artist and album pages, broad search.
  const text = (value: unknown, max = 200) => String(value ?? '').trim().slice(0, max);
  ipcMain.handle('catalog:saved', () => spotify.getSavedLibrary());
  ipcMain.handle('catalog:search', (_e, query: string) => spotify.searchCatalog(text(query)));
  ipcMain.handle('catalog:artist', async (_e, artistId: string) => {
    const page = await spotify.getArtistPage(text(artistId, 40));
    store.upsertTracks(page.topTracks);
    return page;
  });
  ipcMain.handle('catalog:album', async (_e, albumId: string) => {
    const page = await spotify.getAlbumPage(text(albumId, 40));
    store.upsertTracks(page.tracks);
    return page;
  });
  ipcMain.handle('catalog:findArtist', (_e, name: string) => spotify.findArtistId(text(name)));
  ipcMain.handle('catalog:findAlbum', (_e, title: string, artistName: string) =>
    spotify.findAlbumId(text(title), text(artistName))
  );
  ipcMain.handle('catalog:followArtist', (_e, artistId: string, follow: boolean) =>
    spotify.setArtistFollowed(text(artistId, 40), Boolean(follow))
  );
  ipcMain.handle('catalog:saveAlbum', (_e, albumId: string, saved: boolean) =>
    spotify.setAlbumSaved(text(albumId, 40), Boolean(saved))
  );

  ipcMain.handle('search:unified', async (_e, query: string, filter: SearchFilter) => {
    const trimmed = String(query ?? '').trim().slice(0, 200);
    if (!trimmed) return [];

    if (filter !== 'SPOTIFY') {
      const directYtVideoId = parseYouTubeVideoUrl(trimmed);
      if (directYtVideoId) {
        const directTrack = await ytMusic.fetchTrackByVideoId(directYtVideoId);
        if (directTrack) {
          const shown = await covers.withAlbumArt([directTrack]);
          store.upsertTracks(shown);
          return shown.map((t) => audioProxy.enrichTrack(t));
        }
      } else {
        const directYtPlaylist = parseYouTubePlaylistUrl(trimmed);
        if (directYtPlaylist) {
          const preview = await ytMusic.fetchPublicPlaylistByUrl(trimmed).catch(() => null);
          if (preview && preview.tracks.length > 0) {
            const shown = await covers.withAlbumArt(preview.tracks);
            store.upsertTracks(shown);
            return shown.map((t) => audioProxy.enrichTrack(t));
          }
        }
      }
    }

    let tracks: Track[] = [];
    if (filter === 'SPOTIFY') {
      // The UI handles the connection redirect.
      if (!spotify.getAuthState().isConnected) return [];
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

    tracks = await covers.withAlbumArt(tracks);
    if (tracks.length > 0) {
      store.upsertTracks(tracks);
    }
    return tracks.map((t) => audioProxy.enrichTrack(t));
  });

  // Discovery Feed (Connected Spotify & YouTube Music)
  ipcMain.handle('discover:feed', async (_e, forceRefresh = false): Promise<DiscoverFeed> => {
    if (
      !forceRefresh &&
      discoverCache &&
      Date.now() - discoverCache.updatedAt < DISCOVER_CACHE_TTL_MS
    ) {
      return discoverCache;
    }

    const spConnected = spotify.getAuthState().isConnected;
    const ytConnected = ytMusic.getAuthState().isConnected;
    const [spRes, ytRes] = await Promise.allSettled([
      spConnected ? spotify.fetchDiscoverFeed() : Promise.resolve([]),
      ytConnected ? ytMusic.fetchDiscoverFeed() : Promise.resolve([])
    ]);

    const found: DiscoverSection[] = [
      ...(spRes.status === 'fulfilled' ? spRes.value : []),
      ...(ytRes.status === 'fulfilled' ? ytRes.value : [])
    ];
    const rawSections = await Promise.all(
      found.map(async (section) => ({ ...section, tracks: await covers.withAlbumArt(section.tracks) }))
    );
    const allTracks = rawSections.flatMap((s) => s.tracks);
    if (allTracks.length > 0) {
      store.upsertTracks(allTracks);
    }

    const sections = rawSections.map((section) => ({
      ...section,
      tracks: section.tracks.map((t) => audioProxy.enrichTrack(t))
    }));
    discoverCache = { sections, updatedAt: Date.now() };
    return discoverCache;
  });

  // Library & 2-Way Sync (Spotify + Apple Music)
  ipcMain.handle('library:snapshot', () => getSnapshot());
  ipcMain.handle('library:syncSpotify', () => {
    discoverCache = null;
    return spotify.syncUserPlaylists();
  });
  ipcMain.handle('library:syncAll', async () => {
    discoverCache = null;
    return audioProxy.enrichSnapshot(await syncEngine.syncAllConnected());
  });
  ipcMain.handle('library:retrySync', async () =>
    audioProxy.enrichSnapshot(await syncEngine.retryFailedJobs())
  );
  ipcMain.handle('library:setAutoSyncInterval', (_e, minutes: number) =>
    audioProxy.enrichSnapshot(syncEngine.setAutoSyncInterval(Number(minutes)))
  );
  ipcMain.handle('library:mergePlaylists', (_e, title: string, sourcePlaylistIds: string[]) => {
    const merged = store.mergePlaylistsIntoUnified(String(title ?? ''), sourcePlaylistIds);
    if (store.getSettings().crossPlatformSync && syncEngine.getWritableTargets().length > 0) {
      void syncEngine.pushLocalPlaylistToConnected(merged.id).catch(() => {});
    }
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

  ipcMain.handle('library:createPlaylist', async (_e, title: string, description?: string, target?: string) => {
    const created = store.createLocalPlaylist(String(title ?? ''), description);
    // The ASIO playlist is not written to any account; use an account only when the user selects it.
    if (target === 'SPOTIFY' || target === 'APPLE_MUSIC') {
      // Wait for the result so the UI can report whether it was added to the account.
      await syncEngine.syncCreatePlaylist(created, target).catch(() => {});
    }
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
    if (store.getSettings().crossPlatformSync && syncEngine.getWritableTargets().length > 0) {
      void syncEngine.pushLocalPlaylistToConnected(created.id).catch(() => {});
    }
    return { playlist: created, snapshot: getSnapshot() };
  });

  ipcMain.handle('library:updatePlaylist', (_e, playlistId: string, patch: PlaylistPatch) => {
    const id = String(playlistId ?? '');
    const before = store.getPlaylist(id)?.title;
    const updated = store.updatePlaylist(id, patch ?? {});
    if (updated && updated.title !== before) {
      void syncEngine.syncRenamePlaylist(updated, updated.title).catch(() => {});
    }
    return getSnapshot();
  });
  ipcMain.handle('library:reorderPlaylist', (_e, playlistId: string, ids: string[]) => {
    store.reorderPlaylist(String(playlistId ?? ''), Array.isArray(ids) ? ids.map(String) : []);
    return getSnapshot();
  });
  ipcMain.handle('library:renamePlaylist', (_e, playlistId: string, title: string) => {
    const updated = store.renamePlaylist(String(playlistId ?? ''), String(title ?? ''));
    if (updated) {
      void syncEngine.syncRenamePlaylist(updated, String(title ?? '')).catch(() => {});
    }
    return getSnapshot();
  });

  ipcMain.handle('library:deletePlaylist', (_e, playlistId: string) => {
    const id = String(playlistId ?? '');
    const existing = store.getPlaylist(id);
    store.deletePlaylist(id);
    if (existing) {
      void syncEngine.syncDeletePlaylist(existing).catch(() => {});
    }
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

  // Local Music ("My Computer")
  ipcMain.handle('local:pickFiles', async () => {
    const extensions = Array.from(SUPPORTED_AUDIO_EXTENSIONS).map((ext) => ext.slice(1));
    const res = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: t('Select music files'),
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: t('Audio files'), extensions }]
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
      title: t('Select a music folder'),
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
  ipcMain.handle('playback:prepareTrackUrl', async (_e, track: Track, via?: 'ytmusic') => {
    // Other embedded engines are not kept in memory while YouTube Music / My Computer is playing.
    beginPlaybackRequest();
    spotify.releaseEmbeddedEngine();
    ytMusicWeb.stop();
    store.upsertTracks([track]);
    return audioProxy.getStreamUrl(track.canonicalId, via);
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
      title: t('Select an audio file for "{0}"', track.title),
      properties: ['openFile'],
      filters: [{ name: t('Audio files'), extensions }]
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { track: undefined, snapshot: getSnapshot() };
    }
    const scanned = scanAudioFile(res.filePaths[0]);
    if (!scanned) {
      throw new Error(t('The selected audio file could not be read.'));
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
    store.markSessionPin(track.canonicalId);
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
    async (
      _e,
      track: Track,
      positionMs?: number,
      deviceId?: string,
      volumePercent?: number,
      useDesktopApp?: boolean
    ) => {
      const isStale = beginPlaybackRequest();
      ytMusicWeb.stop();
      // The service does not start the engine if a newer request arrives.
      const result = await spotify.playTrackForAsio(
        track,
        positionMs,
        deviceId,
        volumePercent,
        useDesktopApp
      );
      return isStale() ? { ok: false, errorCode: 'SUPERSEDED' } : result;
    }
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
  ipcMain.handle('playback:spotify:track', async (_e, trackId: string) => {
    const track = await spotify.getTrack(String(trackId ?? '').slice(0, 40));
    if (track) store.upsertTracks([track]);
    return track;
  });
  ipcMain.handle('playback:spotify:devices', () => spotify.getDevices());
  ipcMain.handle('playback:spotify:openClient', () => spotify.openSpotifyClient());

  ipcMain.handle(
    'playback:ytmusic:play',
    async (_e, track: Track, positionMs?: number, volumePercent?: number, playbackRate?: number) => {
      const isStale = beginPlaybackRequest();
      spotify.releaseEmbeddedEngine();
      store.upsertTracks([track]);
      const videoId = await matcher.resolveVideoId(track).catch(() => '');
      // Do not start the engine if another song was requested while matching.
      if (isStale()) return { ok: false, errorCode: 'SUPERSEDED' };
      if (!videoId) {
        return {
          ok: false,
          errorCode: 'TRACK_NOT_FOUND',
          message: t('This song could not be found in the YouTube Music catalog.')
        };
      }
      const result = await ytMusicWeb.play(videoId, positionMs, volumePercent, playbackRate);
      return isStale() ? { ok: false, errorCode: 'SUPERSEDED' } : result;
    }
  );
  ipcMain.handle('playback:ytmusic:pause', () => ytMusicWeb.pause());
  ipcMain.handle('playback:ytmusic:resume', () => ytMusicWeb.resume());
  ipcMain.handle('playback:ytmusic:seek', (_e, positionMs: number) => ytMusicWeb.seek(positionMs));
  ipcMain.handle('playback:ytmusic:volume', (_e, volumePercent: number) =>
    ytMusicWeb.setVolume(volumePercent)
  );
  ipcMain.handle('playback:ytmusic:rate', (_e, rate: number) => ytMusicWeb.setPlaybackRate(rate));
  ipcMain.handle('playback:ytmusic:state', () => ytMusicWeb.getStatus());
  ipcMain.handle('playback:ytmusic:stop', () => {
    // An explicit stop also cancels a pending request whose engine has not started yet.
    beginPlaybackRequest();
    ytMusicWeb.stop();
  });

  // Settings & single-round bootstrap
  ipcMain.handle('app:bootstrap', () => ({
    settings: store.getSettings(),
    spotifyAuth: spotify.getAuthState(),
    appleAuth: appleMusic.getAuthState(),
    ytMusicAuth: ytMusic.getAuthState(),
    library: getSnapshot()
  }));
  ipcMain.handle('settings:get', () => store.getSettings());
  ipcMain.handle('system:memoryUsage', async () => {
    const spMem: SpotifyEngineMemory = await spotify
      .getEmbeddedMemoryUsage()
      .catch(() => ({ mb: 0, processCount: 0 }));
    // privateBytes (Windows only) does not count shared DLL memory once per process.
    const asioKb = app
      .getAppMetrics()
      .reduce((sum, m) => sum + (m.memory?.privateBytes ?? m.memory?.workingSetSize ?? 0), 0);
    const asioMb = Math.round((asioKb / 1024) * 10) / 10;
    return {
      asioMb,
      spotifyEngineMb: spMem.mb,
      spotifyProcessCount: spMem.processCount,
      totalMb: Math.round((asioMb + (spMem.includedInApp ? 0 : spMem.mb)) * 10) / 10,
      spotifyEnginePath: spotify.getEmbeddedEnginePath()
    };
  });
  ipcMain.handle('settings:update', (_e, patch: Partial<AppSettings>) => {
    const prev = store.getSettings();
    const next = store.updateSettings(patch);
    if (
      prev.globalMediaKeys !== next.globalMediaKeys ||
      prev.launchAtLogin !== next.launchAtLogin
    ) {
      applySystemSettings();
    }
    if (prev.uiLanguage !== next.uiLanguage) {
      applySystemLanguage(next.uiLanguage);
      tray?.destroy();
      tray = null;
      setupTray();
    }
    if (prev.audioOutput !== next.audioOutput) {
      spotify.setAudioOutput(next.audioOutput);
      ytMusicWeb.setAudioOutput(next.audioOutput);
    }
    if (prev.lanControl !== next.lanControl) toggleLanControl(next.lanControl);
    // Cancel pending consent when leaving the Spotify source (or real mode).
    if (
      (prev.preferredPrimarySource === 'spotify' && next.preferredPrimarySource !== 'spotify') ||
      (next.demoMode && !prev.demoMode)
    ) {
      spotify.releaseEmbeddedEngine();
    }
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

  // ASIO Device Control System.
  ipcMain.handle('devices:info', () => deviceControl.getLocalInfo());
  ipcMain.handle('devices:regeneratePin', () => deviceControl.regeneratePin());
  ipcMain.handle('devices:list', () => deviceControl.getDevices());
  ipcMain.handle('devices:refresh', () => deviceControl.refreshDiscovery());
  ipcMain.handle('devices:pair', (_e, host: string, port: number, pin: string) =>
    deviceControl.pairWithPeer(String(host ?? ''), Number(port) || 43825, String(pin ?? ''))
  );
  ipcMain.handle('devices:unpair', (_e, deviceId: string) =>
    deviceControl.unpairDevice(String(deviceId ?? ''))
  );
  ipcMain.handle('devices:sendCommand', (_e, deviceId: string, command: RemoteCommandPayload) =>
    deviceControl.sendCommand(String(deviceId ?? ''), command)
  );
  ipcMain.handle('devices:reportState', (_e, state: Partial<RemotePlaybackState>) => {
    deviceControl.reportLocalState(state);
  });
  ipcMain.handle('devices:syncLibrary', (_e, deviceId: string) =>
    deviceControl.syncLibraryWithPeer(String(deviceId ?? ''))
  );
}

app.commandLine.appendSwitch('disable-blink-features', 'AutomationControlled');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Memory budget (measured: 310 MB -> ~126 MB for a 267-song playlist): disable the GPU process's
// ~110 MB hardware acceleration and make V8 prioritize size over speed.
// Tradeoff: CPU usage increases during intensive scrolling and animation.
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('js-flags', '--optimize-for-size');

let toggleLanControl: (enabled: boolean) => void = () => {};

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  store = new LocalDataStore();
  applySystemLanguage(store.getSettings().uiLanguage);
  spotify = new SpotifyService(store);
  spotify.onAuthChanged = () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('auth:spotify:changed', spotify.getAuthState());
    }
  };
  appleMusic = new AppleMusicService(store);
  ytMusic = new YouTubeMusicService(store);
  ytMusicWeb = new YouTubeMusicWebEngine();
  spotify.setAudioOutput(store.getSettings().audioOutput);
  ytMusicWeb.setAudioOutput(store.getSettings().audioOutput);
  covers = new CoverResolver((query) => ytMusic.searchSongs(query, 5, true));
  matcher = new MetadataMatchingEngine(ytMusic, store);
  audioProxy = new LocalAudioProxy(store, matcher, ytMusic);
  syncEngine = new SyncEngine(store, spotify, appleMusic, ytMusic);
  shiftEngine = new ShiftEngine(store, spotify, appleMusic, ytMusic);
  deviceControl = new DeviceControlService(store);

  await audioProxy.start();
  const startLanControl = async () => {
    if (lanRunning) return;
    lanRunning = true;
    // The app should start even if device control cannot (for example, if all ports are in use).
    await deviceControl.start({
    onDevicesUpdated: (devices) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('devices:updated', devices);
      }
    },
    onIncomingCommand: (command, fromDeviceId) => {
      if (command.track) store.upsertTracks([command.track]);
      if (command.tracks?.length) store.upsertTracks(command.tracks);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('devices:incoming-command', command, fromDeviceId);
      }
    },
    onLibraryMerged: () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('library:updated', getSnapshot());
      }
    }
    }).catch((err) => {
    // The app should start even if device control cannot (for example, if all ports are in use).
    console.error('Device Control System failed to start:', err);
  });
  };
  toggleLanControl = (enabled) => {
    if (enabled) void startLanControl();
    else if (lanRunning) {
      lanRunning = false;
      deviceControl.dispose();
    }
  };
  if (store.getSettings().lanControl) await startLanControl();
  registerIpcHandlers();
  createWindow();
  applySystemSettings();

  setTimeout(() => {
    setupTray();
    refreshFolderWatchers();
  }, 150);

  setTimeout(() => {
    const s = store.getSettings();
    if (!s.demoMode) void spotify.verifySession();
    if (!s.demoMode && s.preferredPrimarySource === 'spotify') {
      spotify.prewarmConnectObserver();
    } else if (
      !s.demoMode &&
      (s.preferredPrimarySource === 'ytmusic' || ytMusic.getAuthState().isConnected)
    ) {
      ytMusicWeb.prewarm();
    }
  }, 1500);

  syncEngine.startAutoSync((snapshot) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('library:updated', audioProxy.enrichSnapshot(snapshot));
    }
  });
  setTimeout(() => syncEngine.triggerSmartSyncIfStale(10_000), 2500);
  setTimeout(() => void repairLibraryCovers(), 8000);
  startAutoUpdate(() => {
    isQuitting = true;
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  globalShortcut.unregisterAll();
  deviceControl?.dispose();
  spotify?.dispose();
  ytMusic?.dispose();
  ytMusicWeb?.dispose();
  tray?.destroy();
  tray = null;
});

app.on('window-all-closed', () => {
  closeAllFolderWatchers();
  deviceControl?.dispose();
  spotify?.dispose();
  ytMusic?.dispose();
  ytMusicWeb?.dispose();
  syncEngine?.stopAutoSync();
  audioProxy?.close();
  if (process.platform !== 'darwin') app.quit();
});
