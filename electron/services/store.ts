import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type LibrarySnapshot,
  type Playlist,
  type SyncJob,
  type Track,
  type TrackMapping
} from '../types';

interface PersistedSecrets {
  spotifyClientId?: string;
  spotifyAccessToken?: string;
  spotifyRefreshToken?: string;
  spotifyExpiresAt?: number;
  spotifyUserId?: string;
  spotifyDisplayName?: string;
  spotifyAvatarUrl?: string;
  appleDeveloperToken?: string;
  appleMusicUserToken?: string;
  appleStorefront?: string;
}

interface PersistedLibrary {
  tracks: Record<string, Track>;
  mappings: Record<string, TrackMapping>;
  favoriteIds: string[];
  recentIds: string[];
  playlists: Playlist[];
  syncJobs: SyncJob[];
  lastSyncedAt: number | null;
  autoSyncIntervalMinutes: number;
  settings: AppSettings;
}

export class LocalDataStore {
  private readonly dirPath: string;
  private readonly libraryPath: string;
  private readonly secretsPath: string;
  private library: PersistedLibrary;
  private secrets: PersistedSecrets;

  constructor() {
    this.dirPath = path.join(app.getPath('userData'), 'asio-data');
    this.libraryPath = path.join(this.dirPath, 'library.json');
    this.secretsPath = path.join(this.dirPath, 'secrets.bin');

    fs.mkdirSync(this.dirPath, { recursive: true });
    this.library = this.loadLibrary();
    this.secrets = this.loadSecrets();
  }

  // --- Secrets (Windows DPAPI via Electron safeStorage) ---

  getSecrets(): PersistedSecrets {
    return { ...this.secrets };
  }

  updateSecrets(patch: Partial<PersistedSecrets>): void {
    this.secrets = { ...this.secrets, ...patch };
    this.saveSecrets();
  }

  clearSpotifyTokens(): void {
    const { spotifyClientId, appleDeveloperToken, appleMusicUserToken, appleStorefront } =
      this.secrets;
    this.secrets = {
      spotifyClientId,
      appleDeveloperToken,
      appleMusicUserToken,
      appleStorefront
    };
    this.saveSecrets();
  }

  clearAppleMusicTokens(): void {
    const rest = { ...this.secrets };
    delete rest.appleMusicUserToken;
    this.secrets = rest;
    this.saveSecrets();
  }

  private loadSecrets(): PersistedSecrets {
    try {
      if (!fs.existsSync(this.secretsPath)) return {};
      const raw = fs.readFileSync(this.secretsPath);
      const jsonStr = safeStorage.isEncryptionAvailable()
        ? safeStorage.decryptString(raw)
        : raw.toString('utf8');
      return JSON.parse(jsonStr) as PersistedSecrets;
    } catch {
      return {};
    }
  }

  private saveSecrets(): void {
    const jsonStr = JSON.stringify(this.secrets);
    const payload = safeStorage.isEncryptionAvailable()
      ? safeStorage.encryptString(jsonStr)
      : Buffer.from(jsonStr, 'utf8');
    fs.writeFileSync(this.secretsPath, payload);
  }

  // --- Tracks & Mappings ---

  upsertTracks(tracks: Track[]): void {
    let changed = false;
    for (const track of tracks) {
      const existing = this.library.tracks[track.canonicalId];
      this.library.tracks[track.canonicalId] = existing
        ? {
            ...existing,
            ...track,
            spotifyId: track.spotifyId ?? existing.spotifyId,
            appleId: track.appleId ?? existing.appleId,
            ytVideoId: track.ytVideoId ?? existing.ytVideoId,
            artworkUrl: track.artworkUrl ?? existing.artworkUrl,
            isrc: track.isrc ?? existing.isrc
          }
        : track;
      changed = true;
    }
    if (changed) this.saveLibrary();
  }

  getTrack(canonicalId: string): Track | undefined {
    return this.library.tracks[canonicalId];
  }

  getMapping(spotifyId: string): TrackMapping | undefined {
    return this.library.mappings[spotifyId];
  }

  saveMapping(mapping: TrackMapping): void {
    this.library.mappings[mapping.spotifyId] = mapping;
    this.saveLibrary();
  }

  // --- Favorites & History ---

  toggleFavorite(track: Track): boolean {
    this.upsertTracks([track]);
    const idx = this.library.favoriteIds.indexOf(track.canonicalId);
    let isFav: boolean;
    if (idx >= 0) {
      this.library.favoriteIds.splice(idx, 1);
      isFav = false;
    } else {
      this.library.favoriteIds.unshift(track.canonicalId);
      isFav = true;
    }
    this.saveLibrary();
    return isFav;
  }

  mergeFavorites(tracks: Track[]): void {
    this.upsertTracks(tracks);
    for (const t of tracks) {
      if (!this.library.favoriteIds.includes(t.canonicalId)) {
        this.library.favoriteIds.push(t.canonicalId);
      }
    }
    this.saveLibrary();
  }

  recordPlay(track: Track): void {
    this.upsertTracks([track]);
    this.library.recentIds = [
      track.canonicalId,
      ...this.library.recentIds.filter((id) => id !== track.canonicalId)
    ].slice(0, 40);
    this.saveLibrary();
  }

  // --- Playlists ---

  upsertPlaylists(playlists: Playlist[]): void {
    for (const pl of playlists) {
      this.upsertTracks(pl.tracks);
      const idx = this.library.playlists.findIndex((p) => p.id === pl.id);
      if (idx >= 0) {
        this.library.playlists[idx] = pl;
      } else {
        this.library.playlists.push(pl);
      }
    }
    this.saveLibrary();
  }

  getPlaylist(playlistId: string): Playlist | undefined {
    return this.library.playlists.find((p) => p.id === playlistId);
  }

  createLocalPlaylist(title: string, description?: string): Playlist {
    const playlist: Playlist = {
      id: `local:${Date.now()}`,
      title: title.trim() || 'Yeni Çalma Listesi',
      description: description?.trim(),
      source: 'LOCAL',
      trackCount: 0,
      tracks: [],
      lastSyncedAt: Date.now()
    };
    this.library.playlists.unshift(playlist);
    this.saveLibrary();
    return playlist;
  }

  mergePlaylistsIntoUnified(title: string, sourcePlaylistIds: string[]): Playlist {
    const selected = this.library.playlists.filter((p) => sourcePlaylistIds.includes(p.id));
    const mergedMap = new Map<string, Track>();
    let spotifyLink: string | undefined;
    let appleLink: string | undefined;

    for (const pl of selected) {
      if (pl.source === 'SPOTIFY' && pl.remoteId && !spotifyLink) spotifyLink = pl.remoteId;
      if (pl.source === 'APPLE_MUSIC' && pl.remoteId && !appleLink) appleLink = pl.remoteId;
      for (const t of pl.tracks) {
        const existing = mergedMap.get(t.canonicalId);
        mergedMap.set(
          t.canonicalId,
          existing
            ? {
                ...existing,
                spotifyId: existing.spotifyId ?? t.spotifyId,
                appleId: existing.appleId ?? t.appleId,
                ytVideoId: existing.ytVideoId ?? t.ytVideoId
              }
            : t
        );
      }
    }

    const tracks = Array.from(mergedMap.values());
    this.upsertTracks(tracks);

    const unified: Playlist = {
      id: `local:merged-${Date.now()}`,
      title: title.trim() || 'Ortak Liste',
      description: `${selected.map((p) => p.title).join(' + ')} birleşimi`,
      artworkUrl: tracks[0]?.artworkUrl ?? selected[0]?.artworkUrl,
      source: 'LOCAL',
      linkedRemoteIds: {
        spotify: spotifyLink,
        appleMusic: appleLink
      },
      trackCount: tracks.length,
      tracks,
      lastSyncedAt: Date.now()
    };

    this.library.playlists.unshift(unified);
    this.saveLibrary();
    return unified;
  }

  addTrackToPlaylist(playlistId: string, track: Track): Playlist | undefined {
    this.upsertTracks([track]);
    const pl = this.library.playlists.find((p) => p.id === playlistId);
    if (!pl) return undefined;
    if (!pl.tracks.some((t) => t.canonicalId === track.canonicalId)) {
      pl.tracks.push(track);
      pl.trackCount = pl.tracks.length;
      if (!pl.artworkUrl && track.artworkUrl) {
        pl.artworkUrl = track.artworkUrl;
      }
      pl.lastSyncedAt = Date.now();
      this.saveLibrary();
    }
    return pl;
  }

  removeTrackFromPlaylist(playlistId: string, canonicalId: string): Playlist | undefined {
    const pl = this.library.playlists.find((p) => p.id === playlistId);
    if (!pl) return undefined;
    pl.tracks = pl.tracks.filter((t) => t.canonicalId !== canonicalId);
    pl.trackCount = pl.tracks.length;
    pl.lastSyncedAt = Date.now();
    this.saveLibrary();
    return pl;
  }

  // --- Sync Outbox Persistence ---

  upsertSyncJob(job: SyncJob): void {
    const idx = this.library.syncJobs.findIndex((j) => j.id === job.id);
    if (idx >= 0) {
      this.library.syncJobs[idx] = job;
    } else {
      this.library.syncJobs.unshift(job);
      this.library.syncJobs = this.library.syncJobs.slice(0, 50);
    }
    if (job.status === 'synced') {
      this.library.lastSyncedAt = Date.now();
    }
    this.saveLibrary();
  }

  getPendingOrFailedSyncJobs(): SyncJob[] {
    return this.library.syncJobs.filter((j) => j.status === 'pending' || j.status === 'failed');
  }

  markFullSyncCompleted(): void {
    this.library.lastSyncedAt = Date.now();
    this.saveLibrary();
  }

  getAutoSyncIntervalMinutes(): number {
    return this.library.autoSyncIntervalMinutes;
  }

  setAutoSyncIntervalMinutes(minutes: number): number {
    const normalized = [0, 5, 15, 30, 60].includes(minutes) ? minutes : 15;
    this.library.autoSyncIntervalMinutes = normalized;
    this.saveLibrary();
    return normalized;
  }

  getSettings(): AppSettings {
    return { ...DEFAULT_APP_SETTINGS, ...this.library.settings };
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const next: AppSettings = {
      ...DEFAULT_APP_SETTINGS,
      ...this.library.settings,
      ...patch
    };
    this.library.settings = next;
    this.saveLibrary();
    return { ...next };
  }

  getLibrarySnapshot(): LibrarySnapshot {
    const favorites = this.library.favoriteIds
      .map((id) => this.library.tracks[id])
      .filter((t): t is Track => Boolean(t));
    const recentTracks = this.library.recentIds
      .map((id) => this.library.tracks[id])
      .filter((t): t is Track => Boolean(t));
    const pendingCount = this.library.syncJobs.filter((j) => j.status === 'pending').length;
    const failedCount = this.library.syncJobs.filter((j) => j.status === 'failed').length;

    return {
      favorites,
      recentTracks,
      playlists: this.library.playlists,
      mappingCount: Object.keys(this.library.mappings).length,
      syncStatus: {
        pendingCount,
        failedCount,
        lastSyncedAt: this.library.lastSyncedAt,
        autoSyncIntervalMinutes: this.library.autoSyncIntervalMinutes,
        recentJobs: this.library.syncJobs.slice(0, 12)
      }
    };
  }

  private loadLibrary(): PersistedLibrary {
    const empty = (): PersistedLibrary => ({
      tracks: {},
      mappings: {},
      favoriteIds: [],
      recentIds: [],
      playlists: [],
      syncJobs: [],
      lastSyncedAt: null,
      autoSyncIntervalMinutes: 15,
      settings: { ...DEFAULT_APP_SETTINGS }
    });

    try {
      if (!fs.existsSync(this.libraryPath)) {
        return empty();
      }
      const parsed = JSON.parse(fs.readFileSync(this.libraryPath, 'utf8')) as Partial<PersistedLibrary>;
      return {
        tracks: parsed.tracks ?? {},
        mappings: parsed.mappings ?? {},
        favoriteIds: parsed.favoriteIds ?? [],
        recentIds: parsed.recentIds ?? [],
        playlists: parsed.playlists ?? [],
        syncJobs: parsed.syncJobs ?? [],
        lastSyncedAt: parsed.lastSyncedAt ?? null,
        autoSyncIntervalMinutes:
          typeof parsed.autoSyncIntervalMinutes === 'number' ? parsed.autoSyncIntervalMinutes : 15,
        settings: {
          ...DEFAULT_APP_SETTINGS,
          ...(parsed.settings ?? {})
        }
      };
    } catch {
      return empty();
    }
  }

  private saveLibrary(): void {
    fs.writeFileSync(this.libraryPath, JSON.stringify(this.library, null, 2), 'utf8');
  }
}
