import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  AppSettings,
  AppleMusicAuthState,
  LibrarySnapshot,
  PlaybackSource,
  PlaybackStreamInfo,
  Playlist,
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
  Track,
  YouTubeMusicAuthState
} from './types';

export interface AsioBridge {
  window: {
    minimize: () => Promise<void>;
    maximize: () => Promise<void>;
    close: () => Promise<void>;
    toggleDevTools: () => Promise<void>;
    onTrayMediaAction: (cb: (action: 'toggle' | 'next' | 'prev') => void) => () => void;
  };
  auth: {
    getSpotifyState: () => Promise<SpotifyAuthState>;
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
    connectYouTubeMusicWeb: () => Promise<YouTubeMusicAuthState>;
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
    createPlaylist: (title: string, description?: string) => Promise<LibrarySnapshot>;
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
    prepareTrackUrl: (track: Track) => Promise<string>;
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
        volumePercent?: number
      ) => Promise<SpotifyPlayResult>;
      pause: () => Promise<void>;
      resume: (deviceId?: string) => Promise<void>;
      seek: (positionMs: number) => Promise<void>;
      setVolume: (volumePercent: number) => Promise<void>;
      getState: () => Promise<SpotifyPlaybackState | null>;
      getDevices: () => Promise<SpotifyDevice[]>;
      openClient: () => Promise<void>;
    };
  };
  settings: {
    get: () => Promise<AppSettings>;
    update: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  };
}

const api: AsioBridge = {
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximize: () => ipcRenderer.invoke('window:maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    toggleDevTools: () => ipcRenderer.invoke('window:toggleDevTools'),
    onTrayMediaAction: (cb) => {
      const listener = (_event: unknown, action: 'toggle' | 'next' | 'prev') => cb(action);
      ipcRenderer.on('tray:media-action', listener);
      return () => ipcRenderer.removeListener('tray:media-action', listener);
    }
  },
  auth: {
    getSpotifyState: () => ipcRenderer.invoke('auth:spotify:state'),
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
    connectYouTubeMusicWeb: () => ipcRenderer.invoke('auth:ytmusic:connectWeb'),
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
    createPlaylist: (title, description) =>
      ipcRenderer.invoke('library:createPlaylist', title, description),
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
    prepareTrackUrl: (track) => ipcRenderer.invoke('playback:prepareTrackUrl', track),
    getStreamInfo: (track) => ipcRenderer.invoke('playback:getStreamInfo', track),
    setPreferredSource: (canonicalId, source) =>
      ipcRenderer.invoke('playback:setPreferredSource', canonicalId, source),
    bindLocalFile: (track) => ipcRenderer.invoke('playback:bindLocalFile', track),
    findAlternatives: (track) => ipcRenderer.invoke('playback:findAlternatives', track),
    overrideMapping: (spotifyId, ytVideoId, canonicalId) =>
      ipcRenderer.invoke('playback:overrideMapping', spotifyId, ytVideoId, canonicalId),
    clearCache: () => ipcRenderer.invoke('playback:clearCache'),
    spotify: {
      play: (track, positionMs, deviceId, volumePercent) =>
        ipcRenderer.invoke('playback:spotify:play', track, positionMs, deviceId, volumePercent),
      pause: () => ipcRenderer.invoke('playback:spotify:pause'),
      resume: (deviceId) => ipcRenderer.invoke('playback:spotify:resume', deviceId),
      seek: (positionMs) => ipcRenderer.invoke('playback:spotify:seek', positionMs),
      setVolume: (volumePercent) => ipcRenderer.invoke('playback:spotify:volume', volumePercent),
      getState: () => ipcRenderer.invoke('playback:spotify:state'),
      getDevices: () => ipcRenderer.invoke('playback:spotify:devices'),
      openClient: () => ipcRenderer.invoke('playback:spotify:openClient')
    }
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (patch) => ipcRenderer.invoke('settings:update', patch)
  }
};

contextBridge.exposeInMainWorld('asio', api);
