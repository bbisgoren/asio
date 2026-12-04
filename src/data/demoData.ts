import type { AsioBridge } from '../../electron/preload';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type AppleMusicAuthState,
  type AsioRemoteDevice,
  type DeviceControlLocalInfo,
  type DiscoverFeed,
  type LibrarySnapshot,
  type PlaybackSource,
  type PlaybackStreamInfo,
  type Playlist,
  type RemoteCommandPayload,
  type RemotePlaybackState,
  type SearchFilter,
  type SpotifyAuthState,
  type SyncJob,
  type SyncJobType,
  type SyncTarget,
  type Track,
  type YouTubeMusicAuthState
} from '../types/asio';
import { createArtworkDataUri } from './demoContent';

export const DEMO_TRACKS: Track[] = [
  {
    canonicalId: 'demo:neon-horizon',
    title: 'Night Frequency',
    artists: [{ id: 'demo_artist:1', name: 'North Signal' }],
    albumTitle: 'Amber Horizon',
    durationMs: 204_000,
    artworkUrl: createArtworkDataUri('Night Frequency', '#2a0e4a', '#0f172a', '#ff7a59'),
    isrc: 'TRDM02600001',
    spotifyId: 'sp_demo_1',
    appleId: 'am_demo_1',
    ytVideoId: 'yt_demo_1',
    isOfficialTopicChannel: true
  },
  {
    canonicalId: 'demo:velvet-rain',
    title: 'Far from Shore',
    artists: [{ id: 'demo_artist:2', name: 'Blue Wave' }],
    albumTitle: 'North Wind',
    durationMs: 248_000,
    artworkUrl: createArtworkDataUri('Far from Shore', '#0f293a', '#090d16', '#38bdf8'),
    isrc: 'TRDM02600002',
    spotifyId: 'sp_demo_2',
    appleId: 'am_demo_2',
    ytVideoId: 'yt_demo_2',
    isOfficialTopicChannel: true
  },
  {
    canonicalId: 'demo:solar-echo',
    title: 'Quiet Satellites',
    artists: [{ id: 'demo_artist:3', name: 'Aether' }],
    albumTitle: 'Silver Tide',
    durationMs: 236_000,
    artworkUrl: createArtworkDataUri('Quiet Satellites', '#2c123d', '#111118', '#c084fc'),
    isrc: 'USDM02600003',
    spotifyId: 'sp_demo_3',
    appleId: 'am_demo_3',
    ytVideoId: 'yt_demo_3',
    isOfficialTopicChannel: true
  },
  {
    canonicalId: 'demo:midnight-tram',
    title: 'Last Tram',
    artists: [{ id: 'demo_artist:4', name: 'Southwind' }],
    albumTitle: 'City Lights',
    durationMs: 219_000,
    artworkUrl: createArtworkDataUri('Last Tram', '#381024', '#0b0b0f', '#fb7185'),
    spotifyId: 'sp_demo_4',
    ytVideoId: 'yt_demo_4',
    isOfficialTopicChannel: true
  },
  {
    canonicalId: 'demo:local-aurora',
    title: 'Northern Light (Studio Session)',
    artists: [{ id: 'demo_artist:5', name: 'Atlas Ensemble' }],
    albumTitle: 'Timber Hall Sessions',
    durationMs: 262_000,
    artworkUrl: createArtworkDataUri('Northern Light', '#0d2e26', '#0a0f12', '#34d399'),
    isrc: 'TRDM02600005',
    ytVideoId: 'yt_demo_5',
    localPath: 'D:\\Music\\Atlas Ensemble\\01 - Northern Light.flac',
    localFormat: 'FLAC',
    localSampleRate: 96_000,
    localBitDepth: 24,
    localBitrateKbps: 2850,
    localFileSize: 93_400_000,
    isOfficialTopicChannel: true
  },
  {
    canonicalId: 'demo:local-amber',
    title: 'Morning Coffee (Acoustic)',
    artists: [{ id: 'demo_artist:6', name: 'September Trio' }],
    albumTitle: 'Balcony Recordings',
    durationMs: 194_000,
    artworkUrl: createArtworkDataUri('Morning Coffee', '#362110', '#0c0a09', '#fbbf24'),
    localPath: 'D:\\Music\\September Trio\\Morning Coffee.mp3',
    localFormat: 'MP3',
    localSampleRate: 44_100,
    localBitrateKbps: 320,
    localFileSize: 7_760_000,
    isOfficialTopicChannel: false
  }
];

export const DEMO_PLAYLISTS: Playlist[] = [
  {
    id: 'sp:demo-night-drive',
    title: 'Night Drive',
    description: 'Synthwave and late-night grooves — Spotify playlist',
    artworkUrl: DEMO_TRACKS[0].artworkUrl,
    source: 'SPOTIFY',
    remoteId: 'demo-night-drive',
    trackCount: 4,
    tracks: [DEMO_TRACKS[0], DEMO_TRACKS[2], DEMO_TRACKS[3], DEMO_TRACKS[4]],
    lastSyncedAt: Date.now()
  },
  {
    id: 'am:demo-apple-chill',
    title: 'Calm Evenings',
    description: 'Playlist synced from Apple Music library',
    artworkUrl: DEMO_TRACKS[1].artworkUrl,
    source: 'APPLE_MUSIC',
    remoteId: 'p.demo-apple-chill',
    trackCount: 3,
    tracks: [DEMO_TRACKS[1], DEMO_TRACKS[4], DEMO_TRACKS[5]],
    lastSyncedAt: Date.now()
  },
  {
    id: 'local:demo-unified',
    title: 'Combined Mix',
    description: 'Combined Spotify and Apple Music playlists',
    artworkUrl: DEMO_TRACKS[2].artworkUrl,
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
  const localTracks = DEMO_TRACKS.filter((t) => Boolean(t.localPath));
  return {
    favorites: [DEMO_TRACKS[0], DEMO_TRACKS[1], DEMO_TRACKS[4]],
    recentTracks: DEMO_TRACKS.slice(0, 5),
    playlists: structuredClone(DEMO_PLAYLISTS),
    localTracks: structuredClone(localTracks),
    localFolders: [
      {
        path: 'D:\\Music',
        trackCount: localTracks.length,
        addedAt: Date.now() - 86_400_000,
        lastScannedAt: Date.now() - 120_000
      }
    ],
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
          trackTitle: DEMO_TRACKS[0].title,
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

/** Developer-configurable demo bridge behavior. */
export interface DemoSimulation {
  latencyMs: number;
  failPlayback: boolean;
  failSync: boolean;
}
let demoSimulation: DemoSimulation = { latencyMs: 0, failPlayback: false, failSync: false };

export function setDemoSimulation(sim: DemoSimulation): void {
  demoSimulation = { ...sim };
}

/** Resets the demo library to its initial state (in-memory demo data). */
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
  let demoMini = false;
  let demoSettings: AppSettings = { ...readStoredBrowserSettings(), demoMode: true };
  const browserBlobUrls = new Map<string, string>();

  let spAuth: SpotifyAuthState = {
    isConnected: true,
    clientId: 'demo-client-id',
    displayName: 'Demo User',
    userId: 'asio_demo',
    product: 'premium',
    isPremium: true
  };
  let amAuth: AppleMusicAuthState = {
    isConnected: true,
    storefront: 'tr',
    hasDeveloperToken: true
  };
  let ytAuth: YouTubeMusicAuthState = {
    isConnected: true,
    accountName: 'YouTube Music (Demo)'
  };

  const allKnownTracks = (): Track[] => {
    const map = new Map<string, Track>();
    for (const t of [
      ...DEMO_TRACKS,
      ...snapshot.localTracks,
      ...snapshot.favorites,
      ...snapshot.recentTracks,
      ...snapshot.playlists.flatMap((p) => p.tracks)
    ]) {
      map.set(t.canonicalId, t);
    }
    return Array.from(map.values());
  };

  const recordSyncJob = (type: SyncJobType, track: Track, playlistId?: string) => {
    const targets: SyncTarget[] = [];
    if (spAuth.isConnected) targets.push('SPOTIFY');
    if (amAuth.isConnected) targets.push('APPLE_MUSIC');
    if (ytAuth.isConnected) targets.push('YOUTUBE_MUSIC');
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
      error: failed ? 'Simulated sync error (developer setting)' : undefined,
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
      toggleMini: async () => (realElectronBridge ? realElectronBridge.window.toggleMini() : (demoMini = !demoMini)),
      toggleMobile: async () => (await realElectronBridge?.window.toggleMobile()) ?? false,
      toggleDevTools: async () => {
        await realElectronBridge?.window.toggleDevTools();
      },
      onTrayMediaAction: () => () => {}
    },
    auth: {
      getSpotifyState: async () => ({ ...spAuth }),
      onSpotifyChanged: () => () => {},
      getSpotifyRedirectUri: async () => 'http://127.0.0.1:43821/callback',
      setSpotifyClientId: async (clientId) => {
        spAuth = { ...spAuth, clientId };
        return { ...spAuth };
      },
      connectSpotify: async (clientId) => {
        spAuth = {
          isConnected: true,
          clientId: clientId || spAuth.clientId || 'demo-client-id',
          displayName: 'Demo User',
          userId: 'asio_demo',
          product: 'premium',
          isPremium: true
        };
        return { ...spAuth };
      },
      connectSpotifyWeb: async () => {
        spAuth = {
          isConnected: true,
          clientId: spAuth.clientId || 'demo-client-id',
          displayName: 'Demo User',
          userId: 'asio_demo',
          product: 'premium',
          isPremium: true
        };
        return { ...spAuth };
      },
      refreshSpotifyProfile: async () => ({ ...spAuth }),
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
      },
      getYouTubeMusicState: async () => ({ ...ytAuth }),
      connectYouTubeMusicWeb: async () => {
        ytAuth = { isConnected: true, accountName: 'YouTube Music (Demo)' };
        return { ...ytAuth };
      },
      disconnectYouTubeMusic: async () => {
        ytAuth = { isConnected: false };
        return { ...ytAuth };
      }
    },
    shift: {
      previewUrl: async (url: string) => ({
        sourcePlatform: url.includes('spotify') ? 'SPOTIFY' : 'APPLE_MUSIC',
        title: url.includes('spotify') ? 'Spotify Shared Playlist' : 'Apple Music Shared Playlist',
        description: 'URL preview in demo mode',
        artworkUrl: DEMO_TRACKS[0].artworkUrl,
        sourceUrl: url,
        tracks: DEMO_TRACKS.slice(0, 4)
      }),
      previewLibrary: async (playlistId: string) => {
        if (playlistId === 'liked') {
          return {
            sourcePlatform: 'LOCAL',
            title: 'Liked Songs',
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
        return allKnownTracks().filter(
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
          description: req.description ?? 'Transferred with Transfer playlists',
          artworkUrl: req.artworkUrl ?? approved[0]?.artworkUrl,
          source:
            req.destination === 'SPOTIFY'
              ? 'SPOTIFY'
              : req.destination === 'YOUTUBE_MUSIC'
                ? 'YOUTUBE_MUSIC'
                : req.destination === 'APPLE_MUSIC'
                  ? 'APPLE_MUSIC'
                  : 'LOCAL',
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
        return allKnownTracks().filter((t) => {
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
    catalog: (() => {
      // Demo catalog: derived from artists and albums in demo tracks
      const albumId = (title: string) => `demo_album:${title.toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}]+/gu, '-')}`;
      const albumsOf = (tracks: Track[]) => {
        const seen = new Map<string, { id: string; title: string; artistNames: string; year: number; type: string; artworkUrl?: string }>();
        for (const t of tracks) {
          if (!t.albumTitle || seen.has(t.albumTitle)) continue;
          seen.set(t.albumTitle, {
            id: albumId(t.albumTitle),
            title: t.albumTitle,
            artistNames: t.artists.map((x) => x.name).join(', '),
            year: 2025,
            type: 'ALBUM',
            artworkUrl: t.artworkUrl
          });
        }
        return [...seen.values()];
      };
      const artistsOf = (tracks: Track[]) => {
        const seen = new Map<string, { id: string; name: string; imageUrl?: string }>();
        for (const t of tracks) for (const a of t.artists) if (!seen.has(a.id)) seen.set(a.id, { id: a.id, name: a.name, imageUrl: t.artworkUrl });
        return [...seen.values()];
      };
      const followed = new Set<string>();
      const saved = new Set<string>();
      return {
        getSaved: async () => {
          await simulateLatency();
          const all = allKnownTracks();
          return {
            albums: albumsOf(all).filter((a) => saved.has(a.id)),
            artists: artistsOf(all).filter((a) => followed.has(a.id))
          };
        },
        search: async (query: string) => {
          await simulateLatency();
          const q = query.trim().toLocaleLowerCase('tr');
          const hits = q ? allKnownTracks().filter((t) => t.title.toLocaleLowerCase('tr').includes(q) || t.artists.some((a) => a.name.toLocaleLowerCase('tr').includes(q)) || (t.albumTitle?.toLocaleLowerCase('tr').includes(q) ?? false)) : [];
          return {
            albums: albumsOf(hits),
            artists: artistsOf(hits),
            playlists: snapshot.playlists.filter((p) => p.title.toLocaleLowerCase('tr').includes(q)).slice(0, 4).map((p) => ({ id: p.id, title: p.title, ownerName: 'Demo', artworkUrl: p.tracks[0]?.artworkUrl }))
          };
        },
        getArtist: async (artistId: string) => {
          await simulateLatency();
          const tracks = allKnownTracks().filter((t) => t.artists.some((a) => a.id === artistId));
          const name = tracks[0]?.artists.find((a) => a.id === artistId)?.name;
          if (!name) throw new Error('Artist not found.');
          const others = artistsOf(allKnownTracks()).filter((a) => a.id !== artistId).slice(0, 4);
          return { id: artistId, name, imageUrl: tracks[0]?.artworkUrl, followers: 12840, monthlyListeners: 48210, isFollowing: followed.has(artistId), topTracks: tracks, albums: albumsOf(tracks), singles: [], related: others };
        },
        getAlbum: async (id: string) => {
          await simulateLatency();
          const tracks = allKnownTracks().filter((t) => t.albumTitle && albumId(t.albumTitle) === id);
          if (tracks.length === 0) throw new Error('Album not found.');
          return { id, title: tracks[0].albumTitle!, artists: tracks[0].artists, artworkUrl: tracks[0].artworkUrl, year: 2025, label: 'ASIO Demo', type: 'ALBUM', isSaved: saved.has(id), tracks };
        },
        findArtist: async (name: string) => artistsOf(allKnownTracks()).find((a) => a.name.toLocaleLowerCase('tr') === name.trim().toLocaleLowerCase('tr'))?.id ?? null,
        findAlbum: async (title: string) => albumsOf(allKnownTracks()).find((a) => a.title === title.trim())?.id ?? null,
        setArtistFollowed: async (id: string, follow: boolean) => void (follow ? followed.add(id) : followed.delete(id)),
        setAlbumSaved: async (id: string, isSaved: boolean) => void (isSaved ? saved.add(id) : saved.delete(id))
      };
    })(),
    discover: {
      getFeed: async (): Promise<DiscoverFeed> => {
        await simulateLatency();
        const all = allKnownTracks();
        return {
          sections: [
            {
              id: 'demo-sp-discover',
              title: 'Spotify · Made for you',
              subtitle: 'Based on your connected Spotify account',
              source: 'SPOTIFY' as const,
              tracks: all.filter((t) => Boolean(t.spotifyId)).slice(0, 6)
            },
            {
              id: 'demo-yt-discover',
              title: 'YouTube Music · Synced Mix',
              subtitle: 'Based on your connected YouTube Music account',
              source: 'YOUTUBE_MUSIC' as const,
              tracks: all.filter((t) => Boolean(t.ytVideoId)).slice(0, 6)
            }
          ].filter(
            (s) =>
              s.tracks.length > 0 &&
              (s.source === 'SPOTIFY' ? spAuth.isConnected : ytAuth.isConnected)
          ),
          updatedAt: Date.now()
        };
      }
    },
    library: {
      getSnapshot: async () => structuredClone(snapshot),
      syncSpotifyPlaylists: async () => snapshot.playlists.filter((p) => p.source === 'SPOTIFY'),
      syncAllPlatforms: async () => {
        await simulateLatency();
        if (demoSimulation.failSync) {
          throw new Error('Simulated sync error (developer setting).');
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
          title: title.trim() || 'Merged playlist',
          description: `Merged from ${selected.map((p) => p.title).join(' + ')}`,
          artworkUrl: tracks[0]?.artworkUrl ?? selected[0]?.artworkUrl,
          source: 'LOCAL',
          linkedRemoteIds: {
            spotify: selected.find((p) => p.source === 'SPOTIFY')?.remoteId,
            appleMusic: selected.find((p) => p.source === 'APPLE_MUSIC')?.remoteId,
            youtubeMusic: selected.find((p) => p.source === 'YOUTUBE_MUSIC')?.remoteId
          },
          trackCount: tracks.length,
          tracks,
          lastSyncedAt: Date.now()
        };
        snapshot = { ...snapshot, playlists: [unified, ...snapshot.playlists] };
        return structuredClone(snapshot);
      },
      pushPlaylistToConnected: async (playlistId) => {
        snapshot = {
          ...snapshot,
          playlists: snapshot.playlists.map((pl) =>
            pl.id === playlistId
              ? {
                  ...pl,
                  linkedRemoteIds: {
                    spotify: spAuth.isConnected ? pl.linkedRemoteIds?.spotify ?? `sp_${pl.id}` : pl.linkedRemoteIds?.spotify,
                    appleMusic: amAuth.isConnected ? pl.linkedRemoteIds?.appleMusic ?? `am_${pl.id}` : pl.linkedRemoteIds?.appleMusic,
                    youtubeMusic: ytAuth.isConnected ? pl.linkedRemoteIds?.youtubeMusic ?? `VL_${pl.id}` : pl.linkedRemoteIds?.youtubeMusic
                  },
                  lastSyncedAt: Date.now()
                }
              : pl
          )
        };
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
      importPlaylistUrl: async (url) => {
        const isSp = url.includes('spotify');
        const isYt = url.includes('youtube') || url.includes('youtu.be');
        const pl: Playlist = {
          id: `local:import-${Date.now()}`,
          title: isSp ? 'Spotify Playlist' : isYt ? 'YouTube Playlist' : 'Apple Music Playlist',
          description: 'Added from link',
          artworkUrl: DEMO_TRACKS[0].artworkUrl,
          source: 'LOCAL',
          trackCount: 4,
          tracks: DEMO_TRACKS.slice(0, 4),
          lastSyncedAt: Date.now()
        };
        snapshot = { ...snapshot, playlists: [pl, ...snapshot.playlists] };
        return { playlist: pl, snapshot: structuredClone(snapshot) };
      },
      updatePlaylist: async (playlistId, patch) => {
        snapshot = {
          ...snapshot,
          playlists: snapshot.playlists.map((pl) => (pl.id === playlistId ? { ...pl, ...patch } : pl))
        };
        return structuredClone(snapshot);
      },
      reorderPlaylist: async (playlistId, ids) => {
        snapshot = {
          ...snapshot,
          playlists: snapshot.playlists.map((pl) =>
            pl.id === playlistId
              ? { ...pl, tracks: [...pl.tracks].sort((a, b) => ids.indexOf(a.canonicalId) - ids.indexOf(b.canonicalId)) }
              : pl
          )
        };
        return structuredClone(snapshot);
      },
      renamePlaylist: async (playlistId, title) => {
        const trimmed = title.trim();
        if (trimmed) {
          snapshot = {
            ...snapshot,
            playlists: snapshot.playlists.map((pl) =>
              pl.id === playlistId ? { ...pl, title: trimmed } : pl
            )
          };
        }
        return structuredClone(snapshot);
      },
      deletePlaylist: async (playlistId) => {
        snapshot = {
          ...snapshot,
          playlists: snapshot.playlists.filter((pl) => pl.id !== playlistId)
        };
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
    local: {
      pickFiles: async () => {
        if (typeof document === 'undefined') {
          return { addedCount: 0, snapshot: structuredClone(snapshot) };
        }
        const files = await new Promise<File[]>((resolve) => {
          const input = document.createElement('input');
          input.type = 'file';
          input.multiple = true;
          input.accept = '.mp3,.flac,.m4a,.wav,.ogg,.opus,.aac,audio/*';
          input.onchange = () => resolve(Array.from(input.files ?? []));
          input.oncancel = () => resolve([]);
          input.click();
        });
        if (files.length === 0) return { addedCount: 0, snapshot: structuredClone(snapshot) };
        const added: Track[] = files.map((file, idx) => {
          const ext = file.name.includes('.') ? file.name.split('.').pop()!.toUpperCase() : 'MP3';
          const base = file.name.replace(/\.[^.]+$/, '');
          const parts = base.split(/\s+-\s+/);
          const artist = parts.length >= 2 ? parts[0] : 'My Computer';
          const title = parts.length >= 2 ? parts.slice(1).join(' - ') : base;
          const id = `local:browser-${Date.now()}-${idx}`;
          browserBlobUrls.set(id, URL.createObjectURL(file));
          return {
            canonicalId: id,
            title,
            artists: [{ id: `local_artist:${artist}`, name: artist }],
            albumTitle: 'My Computer',
            durationMs: 180_000,
            artworkUrl: createArtworkDataUri(title, '#142822', '#0b0e12', '#34d399'),
            localPath: `My Computer\\${file.name}`,
            localFormat: ext,
            localFileSize: file.size
          };
        });
        snapshot = {
          ...snapshot,
          localTracks: [...added, ...snapshot.localTracks]
        };
        return { addedCount: added.length, snapshot: structuredClone(snapshot) };
      },
      pickFolder: async () => {
        const sampleTrack: Track = {
          canonicalId: `demo:local-folder-${Date.now()}`,
          title: 'Night Walk (Lossless)',
          artists: [{ id: 'demo_artist:7', name: 'Pera Quartet' }],
          albumTitle: 'Concert Recordings',
          durationMs: 215_000,
          artworkUrl: createArtworkDataUri('Night Walk', '#1b2838', '#09090b', '#60a5fa'),
          localPath: 'D:\\Archive\\Pera Quartet - Night Walk.flac',
          localFormat: 'FLAC',
          localSampleRate: 48_000,
          localBitDepth: 24,
          localBitrateKbps: 1620,
          localFileSize: 43_500_000
        };
        const folderPath = 'D:\\Archive';
        if (!snapshot.localFolders.some((f) => f.path === folderPath)) {
          snapshot = {
            ...snapshot,
            localTracks: [sampleTrack, ...snapshot.localTracks],
            localFolders: [
              ...snapshot.localFolders,
              { path: folderPath, trackCount: 1, addedAt: Date.now(), lastScannedAt: Date.now() }
            ]
          };
          return { addedCount: 1, snapshot: structuredClone(snapshot) };
        }
        return { addedCount: 0, snapshot: structuredClone(snapshot) };
      },
      importPaths: async () => ({ addedCount: 0, snapshot: structuredClone(snapshot) }),
      rescanFolders: async () => ({
        totalCount: snapshot.localTracks.length,
        snapshot: structuredClone(snapshot)
      }),
      removeFolder: async (folderPath) => {
        snapshot = {
          ...snapshot,
          localFolders: snapshot.localFolders.filter((f) => f.path !== folderPath),
          localTracks: snapshot.localTracks.filter((t) => !t.localPath?.startsWith(folderPath))
        };
        return structuredClone(snapshot);
      },
      removeTrack: async (canonicalId) => {
        snapshot = {
          ...snapshot,
          localTracks: snapshot.localTracks.filter((t) => t.canonicalId !== canonicalId)
        };
        return structuredClone(snapshot);
      },
      showInFolder: async () => {},
      getPathForDroppedFile: () => ''
    },
    playback: {
      prepareTrackUrl: async (track) => {
        await simulateLatency();
        if (demoSimulation.failPlayback) {
          throw new Error('Simulated playback error (developer setting).');
        }
        return browserBlobUrls.get(track.canonicalId) ?? demoAudioUrl;
      },
      getStreamInfo: async (track): Promise<PlaybackStreamInfo> => {
        const localMatch = snapshot.localTracks.find(
          (lt) => lt.canonicalId === track.canonicalId || (track.isrc && lt.isrc === track.isrc)
        );
        const useLocal =
          track.preferredSource === 'local' ||
          (!track.preferredSource && Boolean(localMatch) && demoSettings.preferredPrimarySource === 'local');
        if (useLocal && localMatch) {
          return {
            canonicalId: track.canonicalId,
            activeSource: 'local',
            formatLabel: `${localMatch.localFormat ?? 'FLAC'}${localMatch.localBitDepth ? ` ${localMatch.localBitDepth}/${(localMatch.localSampleRate ?? 48000) / 1000} kHz` : ''}`,
            bitrateKbps: localMatch.localBitrateKbps,
            localPath: localMatch.localPath,
            availableLocalTrack: localMatch
          };
        }
        const useSpotify =
          track.preferredSource === 'spotify' ||
          (!track.preferredSource &&
            !demoSettings.autoSourceSelect &&
            demoSettings.preferredPrimarySource === 'spotify');
        if (useSpotify) {
          return {
            canonicalId: track.canonicalId,
            activeSource: 'spotify',
            formatLabel: 'Spotify Premium (Demo)',
            deviceName: 'Demo Computer',
            availableLocalTrack: localMatch
          };
        }
        return {
          canonicalId: track.canonicalId,
          activeSource: 'demo',
          formatLabel: 'Demo · Silent WAV',
          availableLocalTrack: localMatch
        };
      },
      setPreferredSource: async (canonicalId: string, source: PlaybackSource | null) => {
        const patchTrack = (t: Track): Track => {
          if (t.canonicalId !== canonicalId) return t;
          const copy = { ...t };
          if (source) copy.preferredSource = source;
          else delete copy.preferredSource;
          return copy;
        };
        snapshot = {
          ...snapshot,
          localTracks: snapshot.localTracks.map(patchTrack),
          favorites: snapshot.favorites.map(patchTrack),
          recentTracks: snapshot.recentTracks.map(patchTrack),
          playlists: snapshot.playlists.map((pl) => ({ ...pl, tracks: pl.tracks.map(patchTrack) }))
        };
        const found = allKnownTracks().find((t) => t.canonicalId === canonicalId);
        return { track: found, snapshot: structuredClone(snapshot) };
      },
      bindLocalFile: async (track) => {
        const merged: Track = {
          ...track,
          localPath: `My Computer\\${track.title}.flac`,
          localFormat: 'FLAC',
          localSampleRate: 48_000,
          localBitDepth: 24,
          preferredSource: 'local'
        };
        snapshot = {
          ...snapshot,
          localTracks: [merged, ...snapshot.localTracks.filter((t) => t.canonicalId !== merged.canonicalId)]
        };
        return { track: merged, snapshot: structuredClone(snapshot) };
      },
      findAlternatives: async (track) => [
        {
          ...track,
          canonicalId: `yt:alt1-${track.canonicalId}`,
          title: `${track.title} (Studio Version)`,
          ytVideoId: 'alt_official_1'
        },
        {
          ...track,
          canonicalId: `yt:alt2-${track.canonicalId}`,
          title: `${track.title} (Live Recording)`,
          durationMs: track.durationMs + 14_000,
          ytVideoId: 'alt_live_2'
        }
      ],
      overrideMapping: async () => {},
      clearCache: async () => 0,
      spotify: {
        play: async (track) => ({
          ok: true,
          deviceId: 'demo-pc',
          deviceName: 'Demo Computer',
          spotifyId: track.spotifyId ?? 'sp_demo_1'
        }),
        pause: async () => {},
        resume: async () => {},
        seek: async () => {},
        setVolume: async () => {},
        getState: async () => null,
        getTrack: async (trackId: string) => allKnownTracks().find((t) => t.spotifyId === trackId) ?? null,
        getDevices: async () => [
          { id: 'demo-pc', name: 'Demo Computer', type: 'Computer', isActive: true, volumePercent: 85 }
        ],
        openClient: async () => {}
      },
      ytmusic: {
        play: async () => ({ ok: false }),
        pause: async () => {},
        resume: async () => true,
        seek: async () => {},
        setVolume: async () => {},
        setRate: async () => {},
        getState: async () => null,
        stop: async () => {}
      }
    },
    settings: {
      get: async () => ({ ...demoSettings, demoMode: true }),
      update: async (patch) => {
        demoSettings = { ...demoSettings, ...patch };
        writeStoredBrowserSettings(demoSettings);
        return { ...demoSettings };
      }
    },
    system: {
      getBootstrap: async () => ({
        settings: { ...demoSettings, demoMode: true },
        spotifyAuth: { ...spAuth },
        appleAuth: { ...amAuth },
        ytMusicAuth: { ...ytAuth },
        library: structuredClone(snapshot)
      }),
      getMemoryUsage: async () => ({
        asioMb: 0,
        spotifyEngineMb: 0,
        spotifyProcessCount: 0,
        totalMb: 0
      })
    },
    devices: {
      getInfo: async (): Promise<DeviceControlLocalInfo> => ({
        deviceId: 'demo-pc-1',
        deviceName: 'ASIO Desktop (Demo)',
        platform: 'desktop',
        port: 43825,
        pin: '482910',
        addresses: ['192.168.1.42']
      }),
      regeneratePin: async (): Promise<DeviceControlLocalInfo> => ({
        deviceId: 'demo-pc-1',
        deviceName: 'ASIO Desktop (Demo)',
        platform: 'desktop',
        port: 43825,
        pin: String(Math.floor(100_000 + Math.random() * 900_000)),
        addresses: ['192.168.1.42']
      }),
      list: async (): Promise<AsioRemoteDevice[]> => [
        {
          deviceId: 'demo-android-1',
          deviceName: 'Xiaomi 14 · ASIO Android (Demo)',
          platform: 'android',
          host: '192.168.1.104',
          port: 43825,
          isPaired: true,
          isOnline: true,
          lastSeenAt: Date.now(),
          playbackState: {
            deviceId: 'demo-android-1',
            deviceName: 'Xiaomi 14 · ASIO Android (Demo)',
            platform: 'android',
            currentTrack: DEMO_TRACKS[0] ?? null,
            queue: DEMO_TRACKS.slice(0, 4),
            currentIndex: 0,
            isPlaying: false,
            isBuffering: false,
            currentTimeMs: 32_000,
            durationMs: DEMO_TRACKS[0]?.durationMs ?? 180_000,
            volume: 0.8,
            isMuted: false,
            isShuffled: false,
            repeatMode: 'off',
            activeSource: 'ytmusic',
            updatedAt: Date.now()
          }
        }
      ],
      refresh: async () => [],
      pair: async (host, port, _pin): Promise<AsioRemoteDevice> => ({
        deviceId: `demo-${host}`,
        deviceName: `Android (${host})`,
        platform: 'android',
        host,
        port,
        isPaired: true,
        isOnline: true,
        lastSeenAt: Date.now(),
        playbackState: null
      }),
      unpair: async () => [],
      sendCommand: async (
        _deviceId: string,
        _command: RemoteCommandPayload
      ): Promise<RemotePlaybackState | null> => null,
      reportState: async () => {},
      syncLibrary: async () => ({
        favoriteCount: snapshot.favorites.length,
        playlistCount: snapshot.playlists.length
      }),
      onDevicesUpdated: () => () => {},
      onIncomingCommand: () => () => {}
    }
  };

  return mockBridge;
}
