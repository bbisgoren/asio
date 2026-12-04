import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  AlbumPageData,
  AppBootstrapPayload,
  AppSettings,
  AppleMusicAuthState,
  ArtistPageData,
  AsioRemoteDevice,
  CatalogSearchResult,
  DeviceControlLocalInfo,
  DiscoverFeed,
  LibrarySnapshot,
  PlaybackSource,
  PlaybackStreamInfo,
  Playlist,
  PlaylistPatch,
  PlaylistTarget,
  RemoteCommandPayload,
  RemotePlaybackState,
  SearchFilter,
  ShiftDestination,
  ShiftExecuteRequest,
  ShiftExecuteResult,
  ShiftMatchItem,
  ShiftSourcePreview,
  SpotifyAuthState,
  SpotifyDevice,
  SpotifyPlaybackState,
  SpotifyPlayResult,
  SystemMemoryUsage,
  Track,
  YouTubeMusicAuthState,
  YouTubeWebPlaybackState,
  YouTubeWebPlayResult
} from './types';

export interface AsioBridge {
  window: {
    minimize: () => Promise<void>;
    maximize: () => Promise<void>;
    close: () => Promise<void>;
    /** Toggles the mini player and returns whether it is open. */
    toggleMini: () => Promise<boolean>;
    /** Toggles the phone-sized window and returns whether it is on. */
    toggleMobile: () => Promise<boolean>;
    toggleDevTools: () => Promise<void>;
    onTrayMediaAction: (cb: (action: 'toggle' | 'next' | 'prev') => void) => () => void;
  };
  auth: {
    getSpotifyState: () => Promise<SpotifyAuthState>;
    onSpotifyChanged: (cb: (state: SpotifyAuthState) => void) => () => void;
    getSpotifyRedirectUri: () => Promise<string>;
    setSpotifyClientId: (clientId: string) => Promise<SpotifyAuthState>;
    connectSpotify: (clientId?: string) => Promise<SpotifyAuthState>;
    connectSpotifyWeb: () => Promise<SpotifyAuthState>;
    refreshSpotifyProfile: () => Promise<SpotifyAuthState>;
    disconnectSpotify: () => Promise<SpotifyAuthState>;
    getAppleMusicState: () => Promise<AppleMusicAuthState>;
    connectAppleMusic: (
      developerToken: string,
      musicUserToken: string,
      storefront?: string
    ) => Promise<AppleMusicAuthState>;
    connectAppleMusicWeb: (storefront?: string) => Promise<AppleMusicAuthState>;
    disconnectAppleMusic: () => Promise<AppleMusicAuthState>;
    getYouTubeMusicState: () => Promise<YouTubeMusicAuthState>;
    connectYouTubeMusicWeb: (
      clientId?: string,
      clientSecret?: string
    ) => Promise<YouTubeMusicAuthState>;
    disconnectYouTubeMusic: () => Promise<YouTubeMusicAuthState>;
  };
  shift: {
    previewUrl: (url: string) => Promise<ShiftSourcePreview>;
    previewLibrary: (playlistId: string) => Promise<ShiftSourcePreview>;
    match: (tracks: Track[], destination: ShiftDestination) => Promise<ShiftMatchItem[]>;
    searchManual: (query: string, destination: ShiftDestination) => Promise<Track[]>;
    execute: (req: ShiftExecuteRequest) => Promise<ShiftExecuteResult>;
  };
  search: {
    unified: (query: string, filter: SearchFilter) => Promise<Track[]>;
  };
  catalog: {
    search: (query: string) => Promise<CatalogSearchResult>;
    getSaved: () => Promise<Pick<CatalogSearchResult, 'albums' | 'artists'>>;
    getArtist: (artistId: string) => Promise<ArtistPageData>;
    getAlbum: (albumId: string) => Promise<AlbumPageData>;
    /** Spotify ID for an artist or album with an unknown ID (null if unavailable). */
    findArtist: (name: string) => Promise<string | null>;
    findAlbum: (title: string, artistName: string) => Promise<string | null>;
    setArtistFollowed: (artistId: string, follow: boolean) => Promise<void>;
    setAlbumSaved: (albumId: string, saved: boolean) => Promise<void>;
  };
  discover: {
    getFeed: (forceRefresh?: boolean) => Promise<DiscoverFeed>;
  };
  library: {
    getSnapshot: () => Promise<LibrarySnapshot>;
    syncSpotifyPlaylists: () => Promise<Playlist[]>;
    syncAllPlatforms: () => Promise<LibrarySnapshot>;
    retryFailedSync: () => Promise<LibrarySnapshot>;
    setAutoSyncInterval: (minutes: number) => Promise<LibrarySnapshot>;
    onLibraryUpdated: (cb: (snapshot: LibrarySnapshot) => void) => () => void;
    mergePlaylists: (title: string, sourcePlaylistIds: string[]) => Promise<LibrarySnapshot>;
    pushPlaylistToConnected: (playlistId: string) => Promise<LibrarySnapshot>;
    toggleFavorite: (track: Track) => Promise<{ isFavorite: boolean; snapshot: LibrarySnapshot }>;
    recordPlay: (track: Track) => Promise<LibrarySnapshot>;
    createPlaylist: (title: string, description?: string, target?: PlaylistTarget) => Promise<LibrarySnapshot>;
    updatePlaylist: (playlistId: string, patch: PlaylistPatch) => Promise<LibrarySnapshot>;
    reorderPlaylist: (playlistId: string, canonicalIds: string[]) => Promise<LibrarySnapshot>;
    importPlaylistUrl: (url: string) => Promise<{ playlist: Playlist; snapshot: LibrarySnapshot }>;
    renamePlaylist: (playlistId: string, title: string) => Promise<LibrarySnapshot>;
    deletePlaylist: (playlistId: string) => Promise<LibrarySnapshot>;
    addToPlaylist: (playlistId: string, track: Track) => Promise<LibrarySnapshot>;
    removeFromPlaylist: (playlistId: string, canonicalId: string) => Promise<LibrarySnapshot>;
  };
  local: {
    pickFiles: () => Promise<{ addedCount: number; snapshot: LibrarySnapshot }>;
    pickFolder: () => Promise<{ addedCount: number; snapshot: LibrarySnapshot }>;
    importPaths: (paths: string[]) => Promise<{ addedCount: number; snapshot: LibrarySnapshot }>;
    rescanFolders: () => Promise<{ totalCount: number; snapshot: LibrarySnapshot }>;
    removeFolder: (folderPath: string) => Promise<LibrarySnapshot>;
    removeTrack: (canonicalId: string) => Promise<LibrarySnapshot>;
    showInFolder: (filePath: string) => Promise<void>;
    getPathForDroppedFile: (file: File) => string;
  };
  playback: {
    prepareTrackUrl: (track: Track, via?: 'ytmusic') => Promise<string>;
    getStreamInfo: (track: Track) => Promise<PlaybackStreamInfo>;
    setPreferredSource: (
      canonicalId: string,
      source: PlaybackSource | null
    ) => Promise<{ track?: Track; snapshot: LibrarySnapshot }>;
    bindLocalFile: (track: Track) => Promise<{ track?: Track; snapshot: LibrarySnapshot }>;
    findAlternatives: (track: Track) => Promise<Track[]>;
    overrideMapping: (spotifyId: string, ytVideoId: string, canonicalId: string) => Promise<void>;
    clearCache: () => Promise<number>;
    spotify: {
      play: (
        track: Track,
        positionMs?: number,
        deviceId?: string,
        volumePercent?: number,
        useDesktopApp?: boolean
      ) => Promise<SpotifyPlayResult>;
      pause: () => Promise<void>;
      resume: (deviceId?: string) => Promise<void>;
      seek: (positionMs: number) => Promise<void>;
      setVolume: (volumePercent: number) => Promise<void>;
      getState: () => Promise<SpotifyPlaybackState | null>;
      getTrack: (trackId: string) => Promise<Track | null>;
      getDevices: () => Promise<SpotifyDevice[]>;
      openClient: () => Promise<void>;
    };
    ytmusic: {
      play: (
        track: Track,
        positionMs?: number,
        volumePercent?: number,
        playbackRate?: number
      ) => Promise<YouTubeWebPlayResult>;
      pause: () => Promise<void>;
      resume: () => Promise<boolean>;
      seek: (positionMs: number) => Promise<void>;
      setVolume: (volumePercent: number) => Promise<void>;
      setRate: (rate: number) => Promise<void>;
      getState: () => Promise<YouTubeWebPlaybackState | null>;
      stop: () => Promise<void>;
    };
  };
  settings: {
    get: () => Promise<AppSettings>;
    update: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  };
  system: {
    getBootstrap: () => Promise<AppBootstrapPayload>;
    getMemoryUsage: () => Promise<SystemMemoryUsage>;
  };
  devices: {
    getInfo: () => Promise<DeviceControlLocalInfo>;
    regeneratePin: () => Promise<DeviceControlLocalInfo>;
    list: () => Promise<AsioRemoteDevice[]>;
    refresh: () => Promise<AsioRemoteDevice[]>;
    pair: (host: string, port: number, pin: string) => Promise<AsioRemoteDevice>;
    unpair: (deviceId: string) => Promise<AsioRemoteDevice[]>;
    sendCommand: (
      deviceId: string,
      command: RemoteCommandPayload
    ) => Promise<RemotePlaybackState | null>;
    reportState: (state: Partial<RemotePlaybackState>) => Promise<void>;
    syncLibrary: (deviceId: string) => Promise<{ favoriteCount: number; playlistCount: number }>;
    onDevicesUpdated: (cb: (devices: AsioRemoteDevice[]) => void) => () => void;
    onIncomingCommand: (
      cb: (command: RemoteCommandPayload, fromDeviceId?: string) => void
    ) => () => void;
  };
}

let initialBootstrapPromise: Promise<AppBootstrapPayload | null> | null =
  typeof ipcRenderer?.invoke === 'function'
    ? (ipcRenderer.invoke('app:bootstrap') as Promise<AppBootstrapPayload>).catch(() => null)
    : null;

const api: AsioBridge = {
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximize: () => ipcRenderer.invoke('window:maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    toggleMini: async () => {
      const mini = await ipcRenderer.invoke('window:toggleMini');
      // A hidden or covered window may not emit a resize event; update the layout anyway.
      setTimeout(() => window.dispatchEvent(new Event('resize')), 150);
      return mini;
    },
    toggleMobile: async () => {
      const on = await ipcRenderer.invoke('window:toggleMobile');
      // A hidden or covered window may not emit a resize event; update the layout anyway.
      setTimeout(() => window.dispatchEvent(new Event('resize')), 150);
      return on;
    },
    toggleDevTools: () => ipcRenderer.invoke('window:toggleDevTools'),
    onTrayMediaAction: (cb) => {
      const listener = (_event: unknown, action: 'toggle' | 'next' | 'prev') => cb(action);
      ipcRenderer.on('tray:media-action', listener);
      return () => ipcRenderer.removeListener('tray:media-action', listener);
    }
  },
  auth: {
    getSpotifyState: () => ipcRenderer.invoke('auth:spotify:state'),
    onSpotifyChanged: (cb) => {
      const listener = (_e: unknown, state: SpotifyAuthState) => cb(state);
      ipcRenderer.on('auth:spotify:changed', listener);
      return () => void ipcRenderer.removeListener('auth:spotify:changed', listener);
    },
    getSpotifyRedirectUri: () => ipcRenderer.invoke('auth:spotify:redirectUri'),
    setSpotifyClientId: (clientId) => ipcRenderer.invoke('auth:spotify:setClientId', clientId),
    connectSpotify: (clientId) => ipcRenderer.invoke('auth:spotify:connect', clientId),
    connectSpotifyWeb: () => ipcRenderer.invoke('auth:spotify:connectWeb'),
    refreshSpotifyProfile: () => ipcRenderer.invoke('auth:spotify:refreshProfile'),
    disconnectSpotify: () => ipcRenderer.invoke('auth:spotify:disconnect'),
    getAppleMusicState: () => ipcRenderer.invoke('auth:apple:state'),
    connectAppleMusic: (devToken, userToken, storefront) =>
      ipcRenderer.invoke('auth:apple:connect', devToken, userToken, storefront),
    connectAppleMusicWeb: (storefront) => ipcRenderer.invoke('auth:apple:connectWeb', storefront),
    disconnectAppleMusic: () => ipcRenderer.invoke('auth:apple:disconnect'),
    getYouTubeMusicState: () => ipcRenderer.invoke('auth:ytmusic:state'),
    connectYouTubeMusicWeb: (clientId, clientSecret) =>
      ipcRenderer.invoke('auth:ytmusic:connectWeb', clientId, clientSecret),
    disconnectYouTubeMusic: () => ipcRenderer.invoke('auth:ytmusic:disconnect')
  },
  shift: {
    previewUrl: (url) => ipcRenderer.invoke('shift:previewUrl', url),
    previewLibrary: (playlistId) => ipcRenderer.invoke('shift:previewLibrary', playlistId),
    match: (tracks, destination) => ipcRenderer.invoke('shift:match', tracks, destination),
    searchManual: (query, destination) => ipcRenderer.invoke('shift:searchManual', query, destination),
    execute: (req) => ipcRenderer.invoke('shift:execute', req)
  },
  search: {
    unified: (query, filter) => ipcRenderer.invoke('search:unified', query, filter)
  },
  catalog: {
    search: (query) => ipcRenderer.invoke('catalog:search', query),
    getSaved: () => ipcRenderer.invoke('catalog:saved'),
    getArtist: (artistId) => ipcRenderer.invoke('catalog:artist', artistId),
    getAlbum: (albumId) => ipcRenderer.invoke('catalog:album', albumId),
    findArtist: (name) => ipcRenderer.invoke('catalog:findArtist', name),
    findAlbum: (title, artistName) => ipcRenderer.invoke('catalog:findAlbum', title, artistName),
    setArtistFollowed: (artistId, follow) => ipcRenderer.invoke('catalog:followArtist', artistId, follow),
    setAlbumSaved: (albumId, saved) => ipcRenderer.invoke('catalog:saveAlbum', albumId, saved)
  },
  discover: {
    getFeed: (forceRefresh) => ipcRenderer.invoke('discover:feed', forceRefresh)
  },
  library: {
    getSnapshot: () => ipcRenderer.invoke('library:snapshot'),
    syncSpotifyPlaylists: () => ipcRenderer.invoke('library:syncSpotify'),
    syncAllPlatforms: () => ipcRenderer.invoke('library:syncAll'),
    retryFailedSync: () => ipcRenderer.invoke('library:retrySync'),
    setAutoSyncInterval: (minutes) => ipcRenderer.invoke('library:setAutoSyncInterval', minutes),
    onLibraryUpdated: (cb) => {
      const listener = (_event: unknown, snapshot: LibrarySnapshot) => cb(snapshot);
      ipcRenderer.on('library:updated', listener);
      return () => ipcRenderer.removeListener('library:updated', listener);
    },
    mergePlaylists: (title, sourcePlaylistIds) =>
      ipcRenderer.invoke('library:mergePlaylists', title, sourcePlaylistIds),
    pushPlaylistToConnected: (playlistId) => ipcRenderer.invoke('library:pushPlaylist', playlistId),
    toggleFavorite: (track) => ipcRenderer.invoke('library:toggleFavorite', track),
    recordPlay: (track) => ipcRenderer.invoke('library:recordPlay', track),
    createPlaylist: (title, description, target) =>
      ipcRenderer.invoke('library:createPlaylist', title, description, target),
    updatePlaylist: (playlistId, patch) => ipcRenderer.invoke('library:updatePlaylist', playlistId, patch),
    reorderPlaylist: (playlistId, canonicalIds) =>
      ipcRenderer.invoke('library:reorderPlaylist', playlistId, canonicalIds),
    importPlaylistUrl: (url) => ipcRenderer.invoke('library:importUrl', url),
    renamePlaylist: (playlistId, title) =>
      ipcRenderer.invoke('library:renamePlaylist', playlistId, title),
    deletePlaylist: (playlistId) => ipcRenderer.invoke('library:deletePlaylist', playlistId),
    addToPlaylist: (playlistId, track) =>
      ipcRenderer.invoke('library:addToPlaylist', playlistId, track),
    removeFromPlaylist: (playlistId, canonicalId) =>
      ipcRenderer.invoke('library:removeFromPlaylist', playlistId, canonicalId)
  },
  local: {
    pickFiles: () => ipcRenderer.invoke('local:pickFiles'),
    pickFolder: () => ipcRenderer.invoke('local:pickFolder'),
    importPaths: (paths) => ipcRenderer.invoke('local:importPaths', paths),
    rescanFolders: () => ipcRenderer.invoke('local:rescanFolders'),
    removeFolder: (folderPath) => ipcRenderer.invoke('local:removeFolder', folderPath),
    removeTrack: (canonicalId) => ipcRenderer.invoke('local:removeTrack', canonicalId),
    showInFolder: (filePath) => ipcRenderer.invoke('local:showInFolder', filePath),
    getPathForDroppedFile: (file) => {
      try {
        return webUtils.getPathForFile(file);
      } catch {
        return '';
      }
    }
  },
  playback: {
    prepareTrackUrl: (track, via) => ipcRenderer.invoke('playback:prepareTrackUrl', track, via),
    getStreamInfo: (track) => ipcRenderer.invoke('playback:getStreamInfo', track),
    setPreferredSource: (canonicalId, source) =>
      ipcRenderer.invoke('playback:setPreferredSource', canonicalId, source),
    bindLocalFile: (track) => ipcRenderer.invoke('playback:bindLocalFile', track),
    findAlternatives: (track) => ipcRenderer.invoke('playback:findAlternatives', track),
    overrideMapping: (spotifyId, ytVideoId, canonicalId) =>
      ipcRenderer.invoke('playback:overrideMapping', spotifyId, ytVideoId, canonicalId),
    clearCache: () => ipcRenderer.invoke('playback:clearCache'),
    spotify: {
      play: (track, positionMs, deviceId, volumePercent, useDesktopApp) =>
        ipcRenderer.invoke(
          'playback:spotify:play',
          track,
          positionMs,
          deviceId,
          volumePercent,
          useDesktopApp
        ),
      pause: () => ipcRenderer.invoke('playback:spotify:pause'),
      resume: (deviceId) => ipcRenderer.invoke('playback:spotify:resume', deviceId),
      seek: (positionMs) => ipcRenderer.invoke('playback:spotify:seek', positionMs),
      setVolume: (volumePercent) => ipcRenderer.invoke('playback:spotify:volume', volumePercent),
      getState: () => ipcRenderer.invoke('playback:spotify:state'),
      getTrack: (trackId) => ipcRenderer.invoke('playback:spotify:track', trackId),
      getDevices: () => ipcRenderer.invoke('playback:spotify:devices'),
      openClient: () => ipcRenderer.invoke('playback:spotify:openClient')
    },
    ytmusic: {
      play: (track, positionMs, volumePercent, playbackRate) =>
        ipcRenderer.invoke('playback:ytmusic:play', track, positionMs, volumePercent, playbackRate),
      pause: () => ipcRenderer.invoke('playback:ytmusic:pause'),
      resume: () => ipcRenderer.invoke('playback:ytmusic:resume'),
      seek: (positionMs) => ipcRenderer.invoke('playback:ytmusic:seek', positionMs),
      setVolume: (volumePercent) => ipcRenderer.invoke('playback:ytmusic:volume', volumePercent),
      setRate: (rate) => ipcRenderer.invoke('playback:ytmusic:rate', rate),
      getState: () => ipcRenderer.invoke('playback:ytmusic:state'),
      stop: () => ipcRenderer.invoke('playback:ytmusic:stop')
    }
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (patch) => ipcRenderer.invoke('settings:update', patch)
  },
  system: {
    getBootstrap: async () => {
      if (initialBootstrapPromise) {
        const first = await initialBootstrapPromise;
        initialBootstrapPromise = null;
        if (first) return first;
      }
      return ipcRenderer.invoke('app:bootstrap');
    },
    getMemoryUsage: () => ipcRenderer.invoke('system:memoryUsage')
  },
  devices: {
    getInfo: () => ipcRenderer.invoke('devices:info'),
    regeneratePin: () => ipcRenderer.invoke('devices:regeneratePin'),
    list: () => ipcRenderer.invoke('devices:list'),
    refresh: () => ipcRenderer.invoke('devices:refresh'),
    pair: (host, port, pin) => ipcRenderer.invoke('devices:pair', host, port, pin),
    unpair: (deviceId) => ipcRenderer.invoke('devices:unpair', deviceId),
    sendCommand: (deviceId, command) => ipcRenderer.invoke('devices:sendCommand', deviceId, command),
    reportState: (state) => ipcRenderer.invoke('devices:reportState', state),
    syncLibrary: (deviceId) => ipcRenderer.invoke('devices:syncLibrary', deviceId),
    onDevicesUpdated: (cb) => {
      const listener = (_event: unknown, devices: AsioRemoteDevice[]) => cb(devices);
      ipcRenderer.on('devices:updated', listener);
      return () => ipcRenderer.removeListener('devices:updated', listener);
    },
    onIncomingCommand: (cb) => {
      const listener = (
        _event: unknown,
        command: RemoteCommandPayload,
        fromDeviceId?: string
      ) => cb(command, fromDeviceId);
      ipcRenderer.on('devices:incoming-command', listener);
      return () => ipcRenderer.removeListener('devices:incoming-command', listener);
    }
  }
};

contextBridge.exposeInMainWorld('asio', api);
