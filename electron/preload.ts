import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppSettings,
  AppleMusicAuthState,
  LibrarySnapshot,
  Playlist,
  SearchFilter,
  ShiftDestination,
  ShiftExecuteRequest,
  ShiftExecuteResult,
  ShiftMatchItem,
  ShiftSourcePreview,
  SpotifyAuthState,
  Track
} from './types';

export interface AsioBridge {
  window: {
    minimize: () => Promise<void>;
    maximize: () => Promise<void>;
    close: () => Promise<void>;
    toggleDevTools: () => Promise<void>;
  };
  auth: {
    getSpotifyState: () => Promise<SpotifyAuthState>;
    getSpotifyRedirectUri: () => Promise<string>;
    setSpotifyClientId: (clientId: string) => Promise<SpotifyAuthState>;
    connectSpotify: (clientId?: string) => Promise<SpotifyAuthState>;
    disconnectSpotify: () => Promise<SpotifyAuthState>;
    getAppleMusicState: () => Promise<AppleMusicAuthState>;
    connectAppleMusic: (
      developerToken: string,
      musicUserToken: string,
      storefront?: string
    ) => Promise<AppleMusicAuthState>;
    connectAppleMusicWeb: (storefront?: string) => Promise<AppleMusicAuthState>;
    disconnectAppleMusic: () => Promise<AppleMusicAuthState>;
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
    toggleFavorite: (track: Track) => Promise<{ isFavorite: boolean; snapshot: LibrarySnapshot }>;
    recordPlay: (track: Track) => Promise<LibrarySnapshot>;
    createPlaylist: (title: string, description?: string) => Promise<LibrarySnapshot>;
    addToPlaylist: (playlistId: string, track: Track) => Promise<LibrarySnapshot>;
    removeFromPlaylist: (playlistId: string, canonicalId: string) => Promise<LibrarySnapshot>;
  };
  playback: {
    prepareTrackUrl: (track: Track) => Promise<string>;
    findAlternatives: (track: Track) => Promise<Track[]>;
    overrideMapping: (spotifyId: string, ytVideoId: string, canonicalId: string) => Promise<void>;
    clearCache: () => Promise<number>;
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
    toggleDevTools: () => ipcRenderer.invoke('window:toggleDevTools')
  },
  auth: {
    getSpotifyState: () => ipcRenderer.invoke('auth:spotify:state'),
    getSpotifyRedirectUri: () => ipcRenderer.invoke('auth:spotify:redirectUri'),
    setSpotifyClientId: (clientId) => ipcRenderer.invoke('auth:spotify:setClientId', clientId),
    connectSpotify: (clientId) => ipcRenderer.invoke('auth:spotify:connect', clientId),
    disconnectSpotify: () => ipcRenderer.invoke('auth:spotify:disconnect'),
    getAppleMusicState: () => ipcRenderer.invoke('auth:apple:state'),
    connectAppleMusic: (devToken, userToken, storefront) =>
      ipcRenderer.invoke('auth:apple:connect', devToken, userToken, storefront),
    connectAppleMusicWeb: (storefront) => ipcRenderer.invoke('auth:apple:connectWeb', storefront),
    disconnectAppleMusic: () => ipcRenderer.invoke('auth:apple:disconnect')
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
    toggleFavorite: (track) => ipcRenderer.invoke('library:toggleFavorite', track),
    recordPlay: (track) => ipcRenderer.invoke('library:recordPlay', track),
    createPlaylist: (title, description) =>
      ipcRenderer.invoke('library:createPlaylist', title, description),
    addToPlaylist: (playlistId, track) =>
      ipcRenderer.invoke('library:addToPlaylist', playlistId, track),
    removeFromPlaylist: (playlistId, canonicalId) =>
      ipcRenderer.invoke('library:removeFromPlaylist', playlistId, canonicalId)
  },
  playback: {
    prepareTrackUrl: (track) => ipcRenderer.invoke('playback:prepareTrackUrl', track),
    findAlternatives: (track) => ipcRenderer.invoke('playback:findAlternatives', track),
    overrideMapping: (spotifyId, ytVideoId, canonicalId) =>
      ipcRenderer.invoke('playback:overrideMapping', spotifyId, ytVideoId, canonicalId),
    clearCache: () => ipcRenderer.invoke('playback:clearCache')
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (patch) => ipcRenderer.invoke('settings:update', patch)
  }
};

contextBridge.exposeInMainWorld('asio', api);
