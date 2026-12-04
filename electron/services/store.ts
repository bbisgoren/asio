import { t } from '../i18n';
import { app, safeStorage } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type LanLibraryBundle,
  type LibrarySnapshot,
  type LocalFolder,
  type PairedDeviceRecord,
  type PlaybackSource,
  type Playlist,
  type PlaylistPatch,
  type SyncJob,
  type SyncTarget,
  type Track,
  type TrackMapping
} from '../types';
import { isSupportedAudioFile } from './localMusic';
import { normalizeArtist, normalizeTitle, scoreCandidate } from './matcher';

interface PersistedSecrets {
  spotifyClientId?: string;
  spotifyAccessToken?: string;
  spotifyRefreshToken?: string;
  spotifyExpiresAt?: number;
  spotifyUserId?: string;
  spotifyDisplayName?: string;
  spotifyAvatarUrl?: string;
  spotifyAuthMethod?: 'pkce' | 'web';
  spotifyProduct?: string;
  spotifyClientToken?: string;
  spotifyClientVersion?: string;
  spotifySpDc?: string;
  appleDeveloperToken?: string;
  appleMusicUserToken?: string;
  appleStorefront?: string;
  ytMusicCookies?: string;
  ytMusicSapisid?: string;
  ytMusicAccountName?: string;
  googleClientId?: string;
  googleClientSecret?: string;
  googleAccessToken?: string;
  googleRefreshToken?: string;
  googleExpiresAt?: number;
  deviceControlId?: string;
  deviceControlPin?: string;
  pairedDevices?: PairedDeviceRecord[];
}

interface PersistedLibrary {
  tracks: Record<string, Track>;
  mappings: Record<string, TrackMapping>;
  favoriteIds: string[];
  mirroredFavoriteIds: string[];
  recentIds: string[];
  localTrackIds: string[];
  localFolders: LocalFolder[];
  playlists: Playlist[];
  syncJobs: SyncJob[];
  lastSyncedAt: number | null;
  autoSyncIntervalMinutes: number;
  settings: AppSettings;
}

/** Encryption layer for the secrets file (can be mocked in tests). */
export interface SecretCodec {
  isAvailable(): boolean;
  encrypt(text: string): Buffer;
  decrypt(data: Buffer): string;
  /** Enabled only outside Electron (unit tests). */
  allowPlaintext: boolean;
}

const safeStorageCodec: SecretCodec = {
  isAvailable() {
    try {
      return typeof safeStorage?.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable();
    } catch {
      return false;
    }
  },
  encrypt: (text) => safeStorage.encryptString(text),
  decrypt: (data) => safeStorage.decryptString(data),
  allowPlaintext: !process.versions.electron
};

/**
 * Writes data to a temporary sibling file first, backs up any existing target to `.bak`,
 * and atomically renames into place so crashes or power loss never corrupt JSON/secrets.
 */
function writeFileAtomic(filePath: string, data: string | Buffer): void {
  const tmpPath = `${filePath}.tmp.${process.pid}`;
  const bakPath = `${filePath}.bak`;

  fs.writeFileSync(tmpPath, data);

  if (fs.existsSync(filePath)) {
    try {
      fs.copyFileSync(filePath, bakPath);
    } catch {
      // Non-fatal if backup copy fails
    }
  }

  try {
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Windows fallback if target is momentarily locked by antivirus/indexer
    fs.copyFileSync(tmpPath, filePath);
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
  }
}

/**
 * Never trust file paths on tracks received from a paired device:
 * accepting one could let the device read any file as a local track.
 */
export function stripLanTrackTransport(track: Track): Track {
  const { localPath: _path, remoteStreamUrl: _stream, availableLocalTrack: _local, ...metadata } =
    track as Track & { availableLocalTrack?: unknown };
  return metadata;
}

export function sanitizePeerTrack(track: Track): Track {
  const metadata = stripLanTrackTransport(track);
  const { remoteStreamUrl } = track;
  return isPeerStreamUrl(remoteStreamUrl) ? { ...metadata, remoteStreamUrl } : metadata;
}

/** A paired stream URL must be an ASIO stream endpoint over HTTP (`file:` and similar schemes are rejected). */
export function isPeerStreamUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' && url.pathname === '/api/stream';
  } catch {
    return false;
  }
}

/** Only a stream served by a currently paired device may be fetched; any other address is ignored. */
export function isPairedStreamUrl(
  value: unknown,
  paired: ReadonlyArray<{ host: string; port: number }>
): value is string {
  if (!isPeerStreamUrl(value)) return false;
  const url = new URL(value);
  return paired.some((p) => p.host === url.hostname && p.port === Number(url.port || 80));
}

/** IDs such as `__proto__` could create forged entries if written to the record dictionary. */
function isSafeRecordKey(key: unknown): key is string {
  return typeof key === 'string' && !(key in Object.prototype);
}

function hasSafeId(track: Track): boolean {
  return isSafeRecordKey(track?.canonicalId);
}

function isPathInsideFolder(filePath: string, folderPath: string): boolean {
  const rel = path.relative(folderPath, filePath);
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

export class LocalDataStore {
  private readonly dirPath: string;
  private readonly libraryPath: string;
  private readonly secretsPath: string;
  private library: PersistedLibrary;
  private secrets: PersistedSecrets;
  private readonly sessionPins = new Set<string>();

  constructor(
    customDirPath?: string,
    private readonly secretCodec: SecretCodec = safeStorageCodec
  ) {
    this.dirPath =
      customDirPath ??
      path.join(typeof app?.getPath === 'function' ? app.getPath('userData') : process.cwd(), 'asio-data');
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
    const rest = { ...this.secrets };
    delete rest.spotifyAccessToken;
    delete rest.spotifyRefreshToken;
    delete rest.spotifyExpiresAt;
    delete rest.spotifyUserId;
    delete rest.spotifyDisplayName;
    delete rest.spotifyAvatarUrl;
    delete rest.spotifyAuthMethod;
    delete rest.spotifyProduct;
    delete rest.spotifyClientToken;
    delete rest.spotifyClientVersion;
    delete rest.spotifySpDc;
    this.secrets = rest;
    this.saveSecrets();
  }

  clearAppleMusicTokens(): void {
    const rest = { ...this.secrets };
    delete rest.appleMusicUserToken;
    this.secrets = rest;
    this.saveSecrets();
  }

  clearYouTubeMusicTokens(): void {
    const rest = { ...this.secrets };
    delete rest.ytMusicCookies;
    delete rest.ytMusicSapisid;
    delete rest.ytMusicAccountName;
    delete rest.googleAccessToken;
    delete rest.googleRefreshToken;
    delete rest.googleExpiresAt;
    this.secrets = rest;
    this.saveSecrets();
  }

  // --- ASIO Device Control System ---

  getDeviceControlIdentity(): { deviceId: string; deviceName: string; pin: string } {
    let changed = false;
    let deviceId = this.secrets.deviceControlId;
    if (!deviceId) {
      deviceId = `pc_${crypto.randomUUID()}`;
      changed = true;
    }
    let pin = this.secrets.deviceControlPin;
    if (!pin || !/^\d{6}$/.test(pin)) {
      pin = String(crypto.randomInt(100_000, 1_000_000));
      changed = true;
    }
    if (changed) {
      this.secrets = { ...this.secrets, deviceControlId: deviceId, deviceControlPin: pin };
      this.saveSecrets();
    }
    return {
      deviceId,
      deviceName: os.hostname() || t('ASIO desktop'),
      pin
    };
  }

  regenerateDeviceControlPin(): string {
    const pin = String(crypto.randomInt(100_000, 1_000_000));
    this.secrets = { ...this.secrets, deviceControlPin: pin };
    this.saveSecrets();
    return pin;
  }

  getPairedDevices(): PairedDeviceRecord[] {
    return [...(this.secrets.pairedDevices ?? [])];
  }

  upsertPairedDevice(device: PairedDeviceRecord): void {
    const existing = this.secrets.pairedDevices ?? [];
    const next = [device, ...existing.filter((d) => d.deviceId !== device.deviceId)];
    this.secrets = { ...this.secrets, pairedDevices: next };
    this.saveSecrets();
  }

  removePairedDevice(deviceId: string): void {
    const existing = this.secrets.pairedDevices ?? [];
    const next = existing.filter((d) => d.deviceId !== deviceId);
    if (next.length !== existing.length) {
      this.secrets = { ...this.secrets, pairedDevices: next };
      this.saveSecrets();
    }
  }

  exportLanLibraryBundle(): LanLibraryBundle {
    const snap = this.getLibrarySnapshot();
    return {
      favorites: snap.favorites.map(stripLanTrackTransport),
      playlists: snap.playlists.map((pl) => ({
        ...pl,
        tracks: pl.tracks.map(stripLanTrackTransport)
      })),
      mappings: Object.values(this.library.mappings)
    };
  }

  mergeLanLibraryBundle(bundle: LanLibraryBundle): { favoriteCount: number; playlistCount: number } {
    if (Array.isArray(bundle.favorites) && bundle.favorites.length > 0) {
      this.mergeFavorites(bundle.favorites.filter(hasSafeId).map(sanitizePeerTrack));
    }
    if (Array.isArray(bundle.playlists) && bundle.playlists.length > 0) {
      const sanitized = bundle.playlists.map((pl) => ({
        ...pl,
        tracks: (pl.tracks ?? []).filter(hasSafeId).map(sanitizePeerTrack)
      }));
      this.upsertPlaylists(sanitized);
    }
    if (Array.isArray(bundle.mappings)) {
      for (const m of bundle.mappings) {
        if (isSafeRecordKey(m?.spotifyId) && m.ytVideoId) {
          const existing = this.library.mappings[m.spotifyId];
          if (!existing || (!existing.isManualOverride && m.updatedAt > existing.updatedAt)) {
            this.library.mappings[m.spotifyId] = m;
          }
        }
      }
      this.saveLibrary();
    }
    return {
      favoriteCount: this.library.favoriteIds.length,
      playlistCount: this.library.playlists.length
    };
  }

  private loadSecrets(): PersistedSecrets {
    for (const candidate of [this.secretsPath, `${this.secretsPath}.bak`]) {
      try {
        if (!fs.existsSync(candidate)) continue;
        const raw = fs.readFileSync(candidate);
        if (!this.secretCodec.isAvailable()) {
          return JSON.parse(raw.toString('utf8')) as PersistedSecrets;
        }
        let jsonStr: string;
        try {
          jsonStr = this.secretCodec.decrypt(raw);
        } catch {
          // Encrypt a file that an older version wrote in plaintext.
          const legacy = JSON.parse(raw.toString('utf8')) as PersistedSecrets;
          this.encryptLegacySecrets(legacy);
          return legacy;
        }
        return JSON.parse(jsonStr) as PersistedSecrets;
      } catch {
        // Try backup next
      }
    }
    return {};
  }

  /** Write encrypted content to `.bak` as well so the backup is not left in plaintext. */
  private encryptLegacySecrets(secrets: PersistedSecrets): void {
    try {
      const payload = this.secretCodec.encrypt(JSON.stringify(secrets));
      writeFileAtomic(this.secretsPath, payload);
      fs.writeFileSync(`${this.secretsPath}.bak`, payload);
    } catch {
      // Retry on the next save if the file is locked.
    }
  }

  private saveSecrets(): void {
    const jsonStr = JSON.stringify(this.secrets);
    if (this.secretCodec.isAvailable()) {
      writeFileAtomic(this.secretsPath, this.secretCodec.encrypt(jsonStr));
    } else if (this.secretCodec.allowPlaintext) {
      writeFileAtomic(this.secretsPath, Buffer.from(jsonStr, 'utf8'));
    }
    // Without encryption, keep secrets in memory only; never write them to disk in plaintext.
  }

  // --- Tracks & Mappings ---

  upsertTracks(tracks: Track[]): void {
    let changed = false;
    for (const track of tracks) {
      if (!hasSafeId(track)) continue;
      const existing = this.library.tracks[track.canonicalId];
      this.library.tracks[track.canonicalId] = existing
        ? {
            ...existing,
            ...track,
            spotifyId: track.spotifyId ?? existing.spotifyId,
            appleId: track.appleId ?? existing.appleId,
            ytVideoId: track.ytVideoId ?? existing.ytVideoId,
            artworkUrl: track.artworkUrl ?? existing.artworkUrl,
            isrc: track.isrc ?? existing.isrc,
            localPath: track.localPath ?? existing.localPath,
            localFormat: track.localFormat ?? existing.localFormat,
            localSampleRate: track.localSampleRate ?? existing.localSampleRate,
            localBitDepth: track.localBitDepth ?? existing.localBitDepth,
            localBitrateKbps: track.localBitrateKbps ?? existing.localBitrateKbps,
            localFileSize: track.localFileSize ?? existing.localFileSize,
            hasLocalArtwork: track.hasLocalArtwork ?? existing.hasLocalArtwork,
            preferredSource: track.preferredSource ?? existing.preferredSource
          }
        : track;
      changed = true;
    }
    if (changed) this.saveLibrary();
  }

  /** Tracks anywhere in the library, once each. */
  listAllTracks(): Track[] {
    return Object.values(this.library.tracks);
  }

  /** Swaps the stored artwork of the given tracks, including their copies inside playlists. */
  replaceArtwork(byCanonicalId: Map<string, string>): void {
    if (byCanonicalId.size === 0) return;
    let changed = false;
    const visit = (value: unknown): void => {
      if (!value || typeof value !== 'object') return;
      const record = value as { canonicalId?: unknown; artworkUrl?: string };
      const art = typeof record.canonicalId === 'string' ? byCanonicalId.get(record.canonicalId) : undefined;
      if (art && record.artworkUrl !== art) {
        record.artworkUrl = art;
        changed = true;
      }
      Object.values(value).forEach(visit);
    };
    visit(this.library);
    if (changed) this.saveLibrary();
  }

  getTrack(canonicalId: string): Track | undefined {
    return Object.hasOwn(this.library.tracks, canonicalId) ? this.library.tracks[canonicalId] : undefined;
  }

  setTrackPreferredSource(canonicalId: string, source: PlaybackSource | null): Track | undefined {
    const existing = this.library.tracks[canonicalId];
    if (!existing) return undefined;
    const next: Track = { ...existing };
    if (source) next.preferredSource = source;
    else delete next.preferredSource;
    this.library.tracks[canonicalId] = next;
    if (source) this.markSessionPin(canonicalId);
    else this.sessionPins.delete(canonicalId);
    this.saveLibrary();
    return next;
  }

  /** Explicit source selection for a song in this session. */
  markSessionPin(canonicalId: string): void {
    this.sessionPins.add(canonicalId);
  }

  isSessionPinned(canonicalId: string): boolean {
    return this.sessionPins.has(canonicalId);
  }

  getMapping(spotifyId: string): TrackMapping | undefined {
    return Object.hasOwn(this.library.mappings, spotifyId) ? this.library.mappings[spotifyId] : undefined;
  }

  saveMapping(mapping: TrackMapping): void {
    this.library.mappings[mapping.spotifyId] = mapping;
    this.saveLibrary();
  }

  // --- Local Music ("My Computer") ---

  addLocalFiles(tracks: Track[]): number {
    if (tracks.length === 0) return 0;
    this.upsertTracks(tracks);
    let added = 0;
    const existingSet = new Set(this.library.localTrackIds);
    for (const t of tracks) {
      if (!existingSet.has(t.canonicalId)) {
        this.library.localTrackIds.unshift(t.canonicalId);
        existingSet.add(t.canonicalId);
        added++;
      }
    }
    this.saveLibrary();
    return added;
  }

  addOrUpdateLocalFolder(folderPath: string, scannedTracks: Track[]): LocalFolder {
    const resolved = path.resolve(folderPath);
    const normCmp = process.platform === 'win32' ? resolved.toLowerCase() : resolved;

    // Remove previous localTrackIds from this folder that no longer exist in scan
    const scannedSet = new Set(scannedTracks.map((t) => t.canonicalId));
    this.library.localTrackIds = this.library.localTrackIds.filter((id) => {
      const existing = this.library.tracks[id];
      if (!existing?.localPath) return false;
      const inFolder = isPathInsideFolder(
        process.platform === 'win32' ? existing.localPath.toLowerCase() : existing.localPath,
        normCmp
      );
      return !inFolder || scannedSet.has(id);
    });

    this.upsertTracks(scannedTracks);
    const currentSet = new Set(this.library.localTrackIds);
    for (const t of scannedTracks) {
      if (!currentSet.has(t.canonicalId)) {
        this.library.localTrackIds.push(t.canonicalId);
        currentSet.add(t.canonicalId);
      }
    }

    const now = Date.now();
    const existingIdx = this.library.localFolders.findIndex((f) =>
      process.platform === 'win32'
        ? f.path.toLowerCase() === normCmp
        : f.path === normCmp
    );
    const folderEntry: LocalFolder = {
      path: resolved,
      trackCount: scannedTracks.length,
      addedAt: existingIdx >= 0 ? this.library.localFolders[existingIdx].addedAt : now,
      lastScannedAt: now
    };
    if (existingIdx >= 0) {
      this.library.localFolders[existingIdx] = folderEntry;
    } else {
      this.library.localFolders.push(folderEntry);
    }

    this.saveLibrary();
    return folderEntry;
  }

  removeLocalFolder(folderPath: string): void {
    const resolved = path.resolve(folderPath);
    const normCmp = process.platform === 'win32' ? resolved.toLowerCase() : resolved;

    this.library.localFolders = this.library.localFolders.filter((f) =>
      process.platform === 'win32' ? f.path.toLowerCase() !== normCmp : f.path !== normCmp
    );

    this.library.localTrackIds = this.library.localTrackIds.filter((id) => {
      const t = this.library.tracks[id];
      if (!t?.localPath) return false;
      const p = process.platform === 'win32' ? t.localPath.toLowerCase() : t.localPath;
      return !isPathInsideFolder(p, normCmp);
    });

    this.saveLibrary();
  }

  removeLocalTrack(canonicalId: string): void {
    this.library.localTrackIds = this.library.localTrackIds.filter((id) => id !== canonicalId);
    this.saveLibrary();
  }

  getLocalFolders(): LocalFolder[] {
    return [...this.library.localFolders];
  }

  getLocalTracks(): Track[] {
    return this.library.localTrackIds
      .map((id) => this.library.tracks[id])
      .filter((t): t is Track => Boolean(t?.localPath));
  }

  /**
   * File path that can be shared with a paired device on the network: audio files in the local library only.
   */
  getShareableLocalPath(canonicalId: string): string | undefined {
    if (!this.library.localTrackIds.includes(canonicalId)) return undefined;
    const filePath = this.library.tracks[canonicalId]?.localPath;
    if (!filePath || !isSupportedAudioFile(filePath) || !fs.existsSync(filePath)) return undefined;
    return filePath;
  }

  findMatchingLocalTrack(source: Track): Track | undefined {
    if (!this.getSettings().localFilesEnabled) return undefined;
    if (source.localPath && fs.existsSync(source.localPath)) return source;

    const localTracks = this.getLocalTracks();
    if (localTracks.length === 0) return undefined;

    if (source.isrc) {
      const isrcUpper = source.isrc.toUpperCase();
      const byIsrc = localTracks.find(
        (lt) => lt.isrc?.toUpperCase() === isrcUpper && lt.localPath && fs.existsSync(lt.localPath)
      );
      if (byIsrc) return byIsrc;
    }

    let best: { track: Track; score: number } | null = null;
    for (const cand of localTracks) {
      if (!cand.localPath || !fs.existsSync(cand.localPath)) continue;
      const score = scoreCandidate(source, cand);
      if (score >= 0.78 && (!best || score > best.score)) {
        best = { track: cand, score };
      }
    }
    return best?.track;
  }

  searchLocalTracks(query: string, limit = 30): Track[] {
    if (!this.getSettings().localFilesEnabled) return [];
    const normQ = normalizeTitle(query);
    if (!normQ) return [];

    const scored: Array<{ track: Track; score: number }> = [];
    for (const t of this.getLocalTracks()) {
      const titleNorm = normalizeTitle(t.title);
      const artistNorm = normalizeArtist(t.artists.map((a) => a.name).join(' '));
      const albumNorm = normalizeTitle(t.albumTitle ?? '');

      if (titleNorm === normQ) {
        scored.push({ track: t, score: 3 });
      } else if (titleNorm.includes(normQ) || artistNorm.includes(normQ)) {
        scored.push({ track: t, score: 2 });
      } else if (albumNorm.includes(normQ)) {
        scored.push({ track: t, score: 1 });
      }
    }

    return scored
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((s) => s.track);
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

  mergeFavorites(tracks: Track[]): Track[] {
    this.upsertTracks(tracks);
    const newlyAdded: Track[] = [];
    for (const t of tracks) {
      if (!this.library.favoriteIds.includes(t.canonicalId)) {
        this.library.favoriteIds.push(t.canonicalId);
        newlyAdded.push(t);
      }
      if (!this.library.mirroredFavoriteIds.includes(t.canonicalId)) {
        this.library.mirroredFavoriteIds.push(t.canonicalId);
      }
    }
    this.saveLibrary();
    return newlyAdded;
  }

  isFavoriteMirrored(canonicalId: string): boolean {
    return this.library.mirroredFavoriteIds.includes(canonicalId);
  }

  markFavoritesMirrored(canonicalIds: string[]): void {
    let changed = false;
    for (const id of canonicalIds) {
      if (!this.library.mirroredFavoriteIds.includes(id)) {
        this.library.mirroredFavoriteIds.push(id);
        changed = true;
      }
    }
    if (changed) this.saveLibrary();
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
        const { customArtworkUrl, color, pinned } = this.library.playlists[idx];
        this.library.playlists[idx] = { ...pl, customArtworkUrl, color, pinned };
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
      title: title.trim() || t('New playlist'),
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

  renamePlaylist(playlistId: string, newTitle: string): Playlist | undefined {
    const trimmed = newTitle.trim();
    if (!trimmed) return undefined;
    const pl = this.library.playlists.find((p) => p.id === playlistId);
    if (!pl) return undefined;
    pl.title = trimmed;
    pl.lastSyncedAt = Date.now();
    this.saveLibrary();
    return pl;
  }

  updatePlaylist(playlistId: string, patch: PlaylistPatch): Playlist | undefined {
    const pl = this.library.playlists.find((p) => p.id === playlistId);
    if (!pl) return undefined;
    if (typeof patch.title === 'string' && patch.title.trim()) pl.title = patch.title.trim().slice(0, 100);
    if (typeof patch.description === 'string') pl.description = patch.description.trim().slice(0, 300) || undefined;
    if ('color' in patch) pl.color = /^#[0-9a-f]{6}$/i.test(patch.color ?? '') ? patch.color : undefined;
    if ('customArtworkUrl' in patch) {
      const url = patch.customArtworkUrl ?? '';
      pl.customArtworkUrl = url.startsWith('data:image/') && url.length < 400_000 ? url : undefined;
    }
    if ('pinned' in patch) pl.pinned = Boolean(patch.pinned);
    this.saveLibrary();
    return pl;
  }

  /** Only the provided IDs are reordered; tracks not provided remain at the end. */
  reorderPlaylist(playlistId: string, canonicalIds: string[]): Playlist | undefined {
    const pl = this.library.playlists.find((p) => p.id === playlistId);
    if (!pl || pl.source !== 'LOCAL') return undefined;
    const rank = new Map(canonicalIds.map((id, i) => [id, i]));
    pl.tracks = [...pl.tracks].sort(
      (a, b) => (rank.get(a.canonicalId) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.canonicalId) ?? Number.MAX_SAFE_INTEGER)
    );
    this.saveLibrary();
    return pl;
  }

  deletePlaylist(playlistId: string): boolean {
    const before = this.library.playlists.length;
    this.library.playlists = this.library.playlists.filter((p) => p.id !== playlistId);
    if (this.library.playlists.length !== before) {
      this.saveLibrary();
      return true;
    }
    return false;
  }

  mergePlaylistsIntoUnified(title: string, sourcePlaylistIds: string[]): Playlist {
    const selected = this.library.playlists.filter((p) => sourcePlaylistIds.includes(p.id));
    const mergedMap = new Map<string, Track>();
    let spotifyLink: string | undefined;
    let appleLink: string | undefined;
    let youtubeLink: string | undefined;

    for (const pl of selected) {
      if (pl.source === 'SPOTIFY' && pl.remoteId && !spotifyLink) spotifyLink = pl.remoteId;
      if (pl.source === 'APPLE_MUSIC' && pl.remoteId && !appleLink) appleLink = pl.remoteId;
      if (pl.source === 'YOUTUBE_MUSIC' && pl.remoteId && !youtubeLink) youtubeLink = pl.remoteId;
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
      description: t('Merge of {0}', selected.map((p) => p.title).join(' + ')),
      artworkUrl: tracks[0]?.artworkUrl ?? selected[0]?.artworkUrl,
      source: 'LOCAL',
      linkedRemoteIds: {
        spotify: spotifyLink,
        appleMusic: appleLink,
        youtubeMusic: youtubeLink
      },
      trackCount: tracks.length,
      tracks,
      lastSyncedAt: Date.now()
    };

    this.library.playlists.unshift(unified);
    this.saveLibrary();
    return unified;
  }

  linkPlaylistRemoteId(playlistId: string, target: SyncTarget, remoteId: string): void {
    const pl = this.library.playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    pl.linkedRemoteIds = { ...(pl.linkedRemoteIds ?? {}) };
    if (target === 'SPOTIFY') pl.linkedRemoteIds.spotify = remoteId;
    else if (target === 'APPLE_MUSIC') pl.linkedRemoteIds.appleMusic = remoteId;
    else if (target === 'YOUTUBE_MUSIC') pl.linkedRemoteIds.youtubeMusic = remoteId;
    pl.lastSyncedAt = Date.now();
    this.saveLibrary();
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
    const normalized = [0, 2, 5, 15, 30, 60].includes(minutes) ? minutes : 15;
    this.library.autoSyncIntervalMinutes = normalized;
    this.saveLibrary();
    return normalized;
  }

  getSettings(): AppSettings {
    return { ...DEFAULT_APP_SETTINGS, ...this.library.settings };
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const prev = this.getSettings();
    const next: AppSettings = {
      ...DEFAULT_APP_SETTINGS,
      ...this.library.settings,
      ...patch
    };
    // Per-song selections in the session become invalid when the global source changes.
    if (
      prev.preferredPrimarySource !== next.preferredPrimarySource ||
      prev.autoSourceSelect !== next.autoSourceSelect
    ) {
      this.sessionPins.clear();
    }
    this.library.settings = next;
    this.saveLibrary();
    return { ...next };
  }

  getLibrarySnapshot(): LibrarySnapshot {
    const hydrate = (t: Track): Track => this.library.tracks[t.canonicalId] ?? t;

    const favorites = this.library.favoriteIds
      .map((id) => this.library.tracks[id])
      .filter((t): t is Track => Boolean(t));
    const recentTracks = this.library.recentIds
      .map((id) => this.library.tracks[id])
      .filter((t): t is Track => Boolean(t));
    const localTracks = this.getLocalTracks();
    const playlists = this.library.playlists.map((pl) => ({
      ...pl,
      tracks: pl.tracks.map(hydrate)
    }));
    const pendingCount = this.library.syncJobs.filter((j) => j.status === 'pending').length;
    const failedCount = this.library.syncJobs.filter((j) => j.status === 'failed').length;

    return {
      favorites,
      recentTracks,
      playlists,
      localTracks,
      localFolders: [...this.library.localFolders],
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
      mirroredFavoriteIds: [],
      recentIds: [],
      localTrackIds: [],
      localFolders: [],
      playlists: [],
      syncJobs: [],
      lastSyncedAt: null,
      autoSyncIntervalMinutes: 15,
      settings: { ...DEFAULT_APP_SETTINGS }
    });

    for (const candidate of [this.libraryPath, `${this.libraryPath}.bak`]) {
      try {
        if (!fs.existsSync(candidate)) continue;
        const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as Partial<PersistedLibrary>;
        return {
          tracks: parsed.tracks ?? {},
          mappings: parsed.mappings ?? {},
          favoriteIds: parsed.favoriteIds ?? [],
          mirroredFavoriteIds: parsed.mirroredFavoriteIds ?? [],
          recentIds: parsed.recentIds ?? [],
          localTrackIds: parsed.localTrackIds ?? [],
          localFolders: parsed.localFolders ?? [],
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
        // Try .bak fallback next
      }
    }

    return empty();
  }

  private saveLibrary(): void {
    writeFileAtomic(this.libraryPath, JSON.stringify(this.library, null, 2));
  }
}
