import type { AsioBridge } from '../../electron/preload';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type AppleMusicAuthState,
  type LibrarySnapshot,
  type Playlist,
  type SearchFilter,
  type SpotifyAuthState,
  type SyncJob,
  type SyncJobType,
  type SyncTarget,
  type Track
} from '../types/asio';

export const DEMO_TRACKS: Track[] = [
  {
    canonicalId: 'isrc:USUG11904206',
    title: 'Blinding Lights',
    artists: [{ id: 'sp:1', name: 'The Weeknd' }],
    albumTitle: 'After Hours',
    durationMs: 200_040,
    artworkUrl: 'https://picsum.photos/seed/asio-weeknd/400/400',
    isrc: 'USUG11904206',
    spotifyId: '0VjIjW4GlUZAMYd2vXMi3b',
    appleId: '1488408568',
    ytVideoId: 'fHI8X4OXluQ',
    isOfficialTopicChannel: true
  },
  {
    canonicalId: 'isrc:GBUM71029604',
    title: 'Do I Wanna Know?',
    artists: [{ id: 'sp:2', name: 'Arctic Monkeys' }],
    albumTitle: 'AM',
    durationMs: 272_394,
    artworkUrl: 'https://picsum.photos/seed/asio-am/400/400',
    isrc: 'GBUM71029604',
    spotifyId: '5FVd6KXrgO9B3JPmC8OPst',
    appleId: '663097964',
    ytVideoId: 'bpOSxM0rNPM',
    isOfficialTopicChannel: true
  },
  {
    canonicalId: 'isrc:USRC17607839',
    title: 'Midnight City',
    artists: [{ id: 'sp:3', name: 'M83' }],
    albumTitle: "Hurry Up, We're Dreaming",
    durationMs: 243_960,
    artworkUrl: 'https://picsum.photos/seed/asio-m83/400/400',
    isrc: 'USRC17607839',
    spotifyId: '1eyzqe2QqGZUmfcPZtrIyt',
    appleId: '470109544',
    ytVideoId: 'dX3k_QDnzHE',
    isOfficialTopicChannel: true
  },
  {
    canonicalId: 'sp:4PTG3Z6ehGkBFwjybzWkR8',
    title: 'Nightcall',
    artists: [{ id: 'sp:4', name: 'Kavinsky' }],
    albumTitle: 'OutRun',
    durationMs: 258_413,
    artworkUrl: 'https://picsum.photos/seed/asio-kavinsky/400/400',
    spotifyId: '0U0ldCRmgCqhVvD6ksG63j',
    isOfficialTopicChannel: false
  },
  {
    canonicalId: 'yt:5qap5aO4i9A',
    title: 'Resonance',
    artists: [{ id: 'yt:5', name: 'HOME' }],
    albumTitle: 'Odyssey',
    durationMs: 212_000,
    artworkUrl: 'https://picsum.photos/seed/asio-home/400/400',
    appleId: '1122334455',
    ytVideoId: '8GW6sLrK40k',
    isOfficialTopicChannel: true
  },
  {
    canonicalId: 'isrc:TR0012024001',
    title: 'Geceler (Acoustic Session)',
    artists: [{ id: 'sp:6', name: 'Duman' }],
    albumTitle: 'Kufi',
    durationMs: 234_500,
    artworkUrl: 'https://picsum.photos/seed/asio-duman/400/400',
    isrc: 'TR0012024001',
    spotifyId: 'sp_duman_1',
    appleId: 'am_duman_1',
    ytVideoId: 'yt_duman_1',
    isOfficialTopicChannel: true
  }
];

export const DEMO_PLAYLISTS: Playlist[] = [
  {
    id: 'sp:demo-night-drive',
    title: 'Gece Sürüşü // OLED',
    description: 'Synthwave, dark pop ve gece enerjisi — Spotify senkronize',
    artworkUrl: 'https://picsum.photos/seed/asio-pl-night/400/400',
    source: 'SPOTIFY',
    remoteId: 'demo-night-drive',
    trackCount: 4,
    tracks: [DEMO_TRACKS[0], DEMO_TRACKS[2], DEMO_TRACKS[3], DEMO_TRACKS[4]],
    lastSyncedAt: Date.now()
  },
  {
    id: 'am:demo-apple-chill',
    title: 'Apple Music — Gece Modu',
    description: 'Apple Music kütüphanesinden senkronize liste',
    artworkUrl: 'https://picsum.photos/seed/asio-pl-apple/400/400',
    source: 'APPLE_MUSIC',
    remoteId: 'p.demo-apple-chill',
    trackCount: 3,
    tracks: [DEMO_TRACKS[1], DEMO_TRACKS[4], DEMO_TRACKS[5]],
    lastSyncedAt: Date.now()
  },
  {
    id: 'local:demo-unified',
    title: 'Spotify + Apple Ortak',
    description: 'İki platformdan tek listede birleştirilen favoriler',
    artworkUrl: 'https://picsum.photos/seed/asio-pl-mix/400/400',
    source: 'LOCAL',
    linkedRemoteIds: {
      spotify: 'demo-night-drive',
      appleMusic: 'p.demo-apple-chill'
    },
    trackCount: 5,
    tracks: [DEMO_TRACKS[1], DEMO_TRACKS[0], DEMO_TRACKS[4], DEMO_TRACKS[5], DEMO_TRACKS[2]],
    lastSyncedAt: Date.now()
  }
];

export function createDemoSnapshot(): LibrarySnapshot {
  return {
    favorites: [DEMO_TRACKS[0], DEMO_TRACKS[1], DEMO_TRACKS[4]],
    recentTracks: DEMO_TRACKS.slice(0, 5),
    playlists: DEMO_PLAYLISTS,
    mappingCount: 14,
    syncStatus: {
      pendingCount: 0,
      failedCount: 0,
      lastSyncedAt: Date.now() - 45_000,
      autoSyncIntervalMinutes: 15,
      recentJobs: [
        {
          id: 'sync:demo-1',
          type: 'LIKE',
          trackTitle: 'Blinding Lights',
          track: DEMO_TRACKS[0],
          targets: ['SPOTIFY', 'APPLE_MUSIC'],
          syncedTargets: ['SPOTIFY', 'APPLE_MUSIC'],
          status: 'synced',
          createdAt: Date.now() - 120_000
        }
      ]
    }
  };
}

const DEMO_SETTINGS_STORAGE_KEY = 'asio:settings:v1';

let realElectronBridge: AsioBridge | null = null;
let demoBridgeInstance: AsioBridge | null = null;
let demoModeActive = false;

/** Geliştiricinin ayarlayabildiği demo köprüsü davranışı. */
export interface DemoSimulation {
  latencyMs: number;
  failPlayback: boolean;
  failSync: boolean;
}
let demoSimulation: DemoSimulation = { latencyMs: 0, failPlayback: false, failSync: false };

export function setDemoSimulation(sim: DemoSimulation): void {
  demoSimulation = { ...sim };
}

/** Demo kütüphanesini ilk haline döndürür (bellek içi demo verisi). */
export function resetDemoBridge(): void {
  demoBridgeInstance = createDemoBridge();
  if (!realElectronBridge && typeof window !== 'undefined') {
    window.asio = demoBridgeInstance;
  }
}

const simulateLatency = (): Promise<void> =>
  demoSimulation.latencyMs > 0
    ? new Promise((resolve) => setTimeout(resolve, demoSimulation.latencyMs))
    : Promise.resolve();

function readStoredBrowserSettings(): AppSettings {
  try {
    const raw = window.localStorage.getItem(DEMO_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APP_SETTINGS, demoMode: !realElectronBridge };
    return { ...DEFAULT_APP_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
  } catch {
    return { ...DEFAULT_APP_SETTINGS, demoMode: !realElectronBridge };
  }
}

function writeStoredBrowserSettings(settings: AppSettings): void {
  try {
    window.localStorage.setItem(DEMO_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function isElectronRuntime(): boolean {
  return realElectronBridge !== null;
}

export function getRealElectronBridge(): AsioBridge | null {
  return realElectronBridge;
}

export function setDemoModeActive(enabled: boolean): void {
  demoModeActive = realElectronBridge ? enabled : true;
}

export function getAsioBridge(): AsioBridge {
  if (!demoModeActive && realElectronBridge) {
    return realElectronBridge;
  }
  if (!demoBridgeInstance) {
    demoBridgeInstance = createDemoBridge();
  }
  return demoBridgeInstance;
}

export function installBrowserDemoBridgeIfNeeded(): void {
  if (typeof window === 'undefined') return;
  if (window.asio) {
    realElectronBridge = window.asio;
    return;
  }

  demoModeActive = true;
  demoBridgeInstance = createDemoBridge();
  window.asio = demoBridgeInstance;
}

function createDemoBridge(): AsioBridge {
  let snapshot: LibrarySnapshot = createDemoSnapshot();
  let demoSettings: AppSettings = { ...readStoredBrowserSettings(), demoMode: true };
  let spAuth: SpotifyAuthState = {
    isConnected: true,
    clientId: 'demo-client-id',
    displayName: 'Barış (Demo)',
    userId: 'baris_demo'
  };
  let amAuth: AppleMusicAuthState = {
    isConnected: true,
    storefront: 'tr',
    hasDeveloperToken: true
  };

  const recordSyncJob = (type: SyncJobType, track: Track, playlistId?: string) => {
    const targets: SyncTarget[] = [];
    if (spAuth.isConnected) targets.push('SPOTIFY');
    if (amAuth.isConnected) targets.push('APPLE_MUSIC');
    if (targets.length === 0) return;

    const failed = demoSimulation.failSync;
    const job: SyncJob = {
      id: `sync:${Date.now()}`,
      type,
      trackTitle: track.title,
      track,
      playlistId,
      targets,
      syncedTargets: failed ? [] : [...targets],
      status: failed ? 'failed' : 'synced',
      error: failed ? 'Simüle edilmiş senkronizasyon hatası (geliştirici ayarı)' : undefined,
      createdAt: Date.now()
    };

    const recentJobs = [job, ...snapshot.syncStatus.recentJobs].slice(0, 12);
    snapshot = {
      ...snapshot,
      syncStatus: {
        ...snapshot.syncStatus,
        pendingCount: 0,
        failedCount: recentJobs.filter((j) => j.status === 'failed').length,
        lastSyncedAt: failed ? snapshot.syncStatus.lastSyncedAt : Date.now(),
        recentJobs
      }
    };
  };

  const createDemoAudioBlobUrl = (seconds = 30): string => {
    const sampleRate = 8000;
    const numSamples = sampleRate * seconds;
    const buffer = new ArrayBuffer(44 + numSamples);
    const view = new DataView(buffer);
    const writeStr = (offset: number, s: string) => {
      for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + numSamples, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate, true);
    view.setUint16(32, 1, true);
    view.setUint16(34, 8, true);
    writeStr(36, 'data');
    view.setUint32(40, numSamples, true);
    new Uint8Array(buffer, 44).fill(128);
    return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
  };
  const demoAudioUrl = createDemoAudioBlobUrl(30);

  const mockBridge: AsioBridge = {
    window: {
      minimize: async () => {
        await realElectronBridge?.window.minimize();
      },
      maximize: async () => {
        await realElectronBridge?.window.maximize();
      },
      close: async () => {
        await realElectronBridge?.window.close();
      },
      toggleDevTools: async () => {
        await realElectronBridge?.window.toggleDevTools();
      }
    },
    auth: {
      getSpotifyState: async () => ({ ...spAuth }),
      getSpotifyRedirectUri: async () => 'http://127.0.0.1:43821/callback',
      setSpotifyClientId: async (clientId) => {
        spAuth = { ...spAuth, clientId };
        return { ...spAuth };
      },
      connectSpotify: async (clientId) => {
        spAuth = {
          isConnected: true,
          clientId: clientId || spAuth.clientId || 'demo-client-id',
          displayName: 'Barış (Demo)',
          userId: 'baris_demo'
        };
        return { ...spAuth };
      },
      disconnectSpotify: async () => {
        spAuth = { isConnected: false, clientId: spAuth.clientId };
        return { ...spAuth };
      },
      getAppleMusicState: async () => ({ ...amAuth }),
      connectAppleMusic: async (_dev, _user, storefront = 'tr') => {
        amAuth = { isConnected: true, storefront, hasDeveloperToken: true };
        return { ...amAuth };
      },
      connectAppleMusicWeb: async (storefront = 'tr') => {
        amAuth = { isConnected: true, storefront, hasDeveloperToken: true };
        return { ...amAuth };
      },
      disconnectAppleMusic: async () => {
        amAuth = { isConnected: false, storefront: amAuth.storefront, hasDeveloperToken: true };
        return { ...amAuth };
      }
    },
    shift: {
      previewUrl: async (url: string) => ({
        sourcePlatform: url.includes('spotify') ? 'SPOTIFY' : 'APPLE_MUSIC',
        title: url.includes('spotify') ? 'Spotify Paylaşılan Liste' : 'Apple Music Paylaşılan Liste',
        description: 'Demo modunda URL önizlemesi',
        artworkUrl: DEMO_TRACKS[0].artworkUrl,
        sourceUrl: url,
        tracks: DEMO_TRACKS.slice(0, 4)
      }),
      previewLibrary: async (playlistId: string) => {
        if (playlistId === 'liked') {
          return {
            sourcePlatform: 'LOCAL',
            title: 'Beğenilen Şarkılar',
            artworkUrl: snapshot.favorites[0]?.artworkUrl,
            tracks: snapshot.favorites
          };
        }
        const pl = snapshot.playlists.find((p) => p.id === playlistId) ?? snapshot.playlists[0];
        return {
          sourcePlatform: pl.source,
          title: pl.title,
          description: pl.description,
          artworkUrl: pl.artworkUrl,
          tracks: pl.tracks
        };
      },
      match: async (tracks) => {
        await simulateLatency();
        return tracks.map((t, idx) => ({
          id: `demo-shift-${idx}`,
          sourceTrack: t,
          matchedTrack: idx === 3 ? null : t,
          confidence: idx === 3 ? 0.3 : idx === 2 ? 0.68 : 0.96,
          status: idx === 3 ? 'unmatched' : idx === 2 ? 'review' : 'matched',
          alternatives: DEMO_TRACKS.slice(0, 3)
        }));
      },
      searchManual: async (query) => {
        const q = query.trim().toLowerCase();
        return DEMO_TRACKS.filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            t.artists.some((a) => a.name.toLowerCase().includes(q))
        );
      },
      execute: async (req) => {
        const approved = req.items
          .filter((i) => i.status !== 'skipped' && i.matchedTrack)
          .map((i) => i.matchedTrack!);
        const created: Playlist = {
          id: `local:shift-${Date.now()}`,
          title: req.title,
          description: req.description ?? 'ASIO Shift ile aktarıldı',
          artworkUrl: req.artworkUrl ?? approved[0]?.artworkUrl,
          source: req.destination === 'SPOTIFY' ? 'SPOTIFY' : req.destination === 'APPLE_MUSIC' ? 'APPLE_MUSIC' : 'LOCAL',
          trackCount: approved.length,
          tracks: approved,
          lastSyncedAt: Date.now()
        };
        snapshot = { ...snapshot, playlists: [created, ...snapshot.playlists] };
        return {
          destination: req.destination,
          playlistId: created.id,
          playlistTitle: created.title,
          transferredCount: approved.length,
          skippedCount: req.items.length - approved.length,
          failedCount: 0,
          snapshot: structuredClone(snapshot)
        };
      }
    },
    search: {
      unified: async (query: string, filter: SearchFilter) => {
        await simulateLatency();
        const q = query.trim().toLowerCase();
        return DEMO_TRACKS.filter((t) => {
          const matchesText =
            t.title.toLowerCase().includes(q) ||
            t.artists.some((a) => a.name.toLowerCase().includes(q)) ||
            (t.albumTitle?.toLowerCase().includes(q) ?? false);
          if (!matchesText) return false;
          if (filter === 'SPOTIFY') return Boolean(t.spotifyId);
          if (filter === 'YOUTUBE_MUSIC') return Boolean(t.ytVideoId);
          return true;
        });
      }
    },
    library: {
      getSnapshot: async () => structuredClone(snapshot),
      syncSpotifyPlaylists: async () => snapshot.playlists.filter((p) => p.source === 'SPOTIFY'),
      syncAllPlatforms: async () => {
        await simulateLatency();
        if (demoSimulation.failSync) {
          throw new Error('Simüle edilmiş senkronizasyon hatası (geliştirici ayarı).');
        }
        snapshot = {
          ...snapshot,
          syncStatus: { ...snapshot.syncStatus, lastSyncedAt: Date.now() }
        };
        return structuredClone(snapshot);
      },
      retryFailedSync: async () => {
        await simulateLatency();
        if (!demoSimulation.failSync) {
          const recentJobs = snapshot.syncStatus.recentJobs.map((j) =>
            j.status === 'failed'
              ? { ...j, status: 'synced' as const, syncedTargets: [...j.targets], error: undefined }
              : j
          );
          snapshot = {
            ...snapshot,
            syncStatus: {
              ...snapshot.syncStatus,
              failedCount: 0,
              lastSyncedAt: Date.now(),
              recentJobs
            }
          };
        }
        return structuredClone(snapshot);
      },
      setAutoSyncInterval: async (minutes) => {
        snapshot = {
          ...snapshot,
          syncStatus: { ...snapshot.syncStatus, autoSyncIntervalMinutes: minutes }
        };
        return structuredClone(snapshot);
      },
      onLibraryUpdated: () => () => {},
      mergePlaylists: async (title, sourcePlaylistIds) => {
        const selected = snapshot.playlists.filter((p) => sourcePlaylistIds.includes(p.id));
        const mergedMap = new Map<string, Track>();
        for (const pl of selected) {
          for (const t of pl.tracks) {
            if (!mergedMap.has(t.canonicalId)) mergedMap.set(t.canonicalId, t);
          }
        }
        const tracks = Array.from(mergedMap.values());
        const unified: Playlist = {
          id: `local:merged-${Date.now()}`,
          title: title.trim() || 'Ortak Liste',
          description: `${selected.map((p) => p.title).join(' + ')} birleşimi`,
          artworkUrl: tracks[0]?.artworkUrl ?? selected[0]?.artworkUrl,
          source: 'LOCAL',
          linkedRemoteIds: {
            spotify: selected.find((p) => p.source === 'SPOTIFY')?.remoteId,
            appleMusic: selected.find((p) => p.source === 'APPLE_MUSIC')?.remoteId
          },
          trackCount: tracks.length,
          tracks,
          lastSyncedAt: Date.now()
        };
        snapshot = { ...snapshot, playlists: [unified, ...snapshot.playlists] };
        return structuredClone(snapshot);
      },
      toggleFavorite: async (track) => {
        await simulateLatency();
        const exists = snapshot.favorites.some((f) => f.canonicalId === track.canonicalId);
        snapshot = {
          ...snapshot,
          favorites: exists
            ? snapshot.favorites.filter((f) => f.canonicalId !== track.canonicalId)
            : [track, ...snapshot.favorites]
        };
        recordSyncJob(exists ? 'UNLIKE' : 'LIKE', track);
        return { isFavorite: !exists, snapshot: structuredClone(snapshot) };
      },
      recordPlay: async (track) => {
        snapshot = {
          ...snapshot,
          recentTracks: [
            track,
            ...snapshot.recentTracks.filter((r) => r.canonicalId !== track.canonicalId)
          ].slice(0, 20)
        };
        return structuredClone(snapshot);
      },
      createPlaylist: async (title, description) => {
        const pl: Playlist = {
          id: `local:${Date.now()}`,
          title,
          description,
          source: 'LOCAL',
          trackCount: 0,
          tracks: [],
          lastSyncedAt: Date.now()
        };
        snapshot = { ...snapshot, playlists: [pl, ...snapshot.playlists] };
        return structuredClone(snapshot);
      },
      addToPlaylist: async (playlistId, track) => {
        snapshot = {
          ...snapshot,
          playlists: snapshot.playlists.map((pl) => {
            if (pl.id !== playlistId) return pl;
            if (pl.tracks.some((t) => t.canonicalId === track.canonicalId)) return pl;
            const nextTracks = [...pl.tracks, track];
            return {
              ...pl,
              tracks: nextTracks,
              trackCount: nextTracks.length,
              artworkUrl: pl.artworkUrl ?? track.artworkUrl
            };
          })
        };
        recordSyncJob('ADD_TO_PLAYLIST', track, playlistId);
        return structuredClone(snapshot);
      },
      removeFromPlaylist: async (playlistId, canonicalId) => {
        const removed = snapshot.playlists
          .find((p) => p.id === playlistId)
          ?.tracks.find((t) => t.canonicalId === canonicalId);
        snapshot = {
          ...snapshot,
          playlists: snapshot.playlists.map((pl) => {
            if (pl.id !== playlistId) return pl;
            const nextTracks = pl.tracks.filter((t) => t.canonicalId !== canonicalId);
            return { ...pl, tracks: nextTracks, trackCount: nextTracks.length };
          })
        };
        if (removed) recordSyncJob('REMOVE_FROM_PLAYLIST', removed, playlistId);
        return structuredClone(snapshot);
      }
    },
    playback: {
      prepareTrackUrl: async () => {
        await simulateLatency();
        if (demoSimulation.failPlayback) {
          throw new Error('Simüle edilmiş oynatma hatası (geliştirici ayarı).');
        }
        return demoAudioUrl;
      },
      findAlternatives: async (track) => [
        {
          ...track,
          canonicalId: `yt:alt1-${track.canonicalId}`,
          title: `${track.title} (Official Audio)`,
          ytVideoId: 'alt_official_1'
        },
        {
          ...track,
          canonicalId: `yt:alt2-${track.canonicalId}`,
          title: `${track.title} (Live Session)`,
          durationMs: track.durationMs + 14_000,
          ytVideoId: 'alt_live_2'
        }
      ],
      overrideMapping: async () => {},
      clearCache: async () => 0
    },
    settings: {
      get: async () => ({ ...demoSettings, demoMode: true }),
      update: async (patch) => {
        demoSettings = { ...demoSettings, ...patch };
        writeStoredBrowserSettings(demoSettings);
        return { ...demoSettings };
      }
    }
  };

  return mockBridge;
}
