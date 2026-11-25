import type {
  LibrarySnapshot,
  Playlist,
  SyncJob,
  SyncJobType,
  SyncTarget,
  Track
} from '../types';
import type { AppleMusicService } from './appleMusic';
import type { SpotifyService } from './spotify';
import type { LocalDataStore } from './store';
import type { YouTubeMusicService } from './ytmusic';

/**
 * 2-Way Unified Sync Engine for Spotify, Apple Music & YouTube Music.
 * - Pull: Imports & deduplicates liked songs and playlists from all connected platforms,
 *   using delta checks (snapshot_id) and optionally mirroring new favorites across platforms.
 * - Push: Persists an Outbox job and mirrors likes / playlist edits back to all connected targets.
 */
export class SyncEngine {
  private autoSyncTimer: ReturnType<typeof setInterval> | null = null;
  private isSyncInFlight = false;
  private onSnapshotUpdated?: (snapshot: LibrarySnapshot) => void;

  constructor(
    private readonly store: LocalDataStore,
    private readonly spotify: SpotifyService,
    private readonly appleMusic: AppleMusicService,
    private readonly ytMusic?: YouTubeMusicService
  ) {}

  startAutoSync(onSnapshotUpdated?: (snapshot: LibrarySnapshot) => void): void {
    if (onSnapshotUpdated) {
      this.onSnapshotUpdated = onSnapshotUpdated;
    }
    this.stopAutoSync();
    const minutes = this.store.getAutoSyncIntervalMinutes();
    if (minutes <= 0) return;

    this.autoSyncTimer = setInterval(() => {
      if (this.getConnectedTargets().length === 0 || this.isSyncInFlight) return;
      void this.syncAllConnected()
        .then((snap) => this.onSnapshotUpdated?.(snap))
        .catch(() => {});
    }, minutes * 60_000);
  }

  setAutoSyncInterval(minutes: number): LibrarySnapshot {
    this.store.setAutoSyncIntervalMinutes(minutes);
    this.startAutoSync();
    return this.store.getLibrarySnapshot();
  }

  stopAutoSync(): void {
    if (this.autoSyncTimer) {
      clearInterval(this.autoSyncTimer);
      this.autoSyncTimer = null;
    }
  }

  getConnectedTargets(): SyncTarget[] {
    const targets: SyncTarget[] = [];
    if (this.spotify.getAuthState().isConnected) targets.push('SPOTIFY');
    if (this.appleMusic.getAuthState().isConnected) targets.push('APPLE_MUSIC');
    if (this.ytMusic?.getAuthState().isConnected) targets.push('YOUTUBE_MUSIC');
    return targets;
  }

  triggerSmartSyncIfStale(minAgeMs = 120_000): void {
    if (this.isSyncInFlight) return;
    if (this.store.getAutoSyncIntervalMinutes() <= 0) return;
    if (this.getConnectedTargets().length === 0) return;

    const lastSyncedAt = this.store.getLibrarySnapshot().syncStatus.lastSyncedAt;
    if (lastSyncedAt && Date.now() - lastSyncedAt < minAgeMs) return;

    void this.syncAllConnected()
      .then((snap) => this.onSnapshotUpdated?.(snap))
      .catch(() => {});
  }

  /**
   * Pulls liked songs & playlists from Spotify, Apple Music, and YouTube Music,
   * then optionally mirrors newly discovered likes across the other connected platforms.
   */
  async syncAllConnected(): Promise<LibrarySnapshot> {
    if (this.isSyncInFlight) {
      return this.store.getLibrarySnapshot();
    }
    this.isSyncInFlight = true;
    try {
      const connectedBefore = this.getConnectedTargets();
      const hadFavoritesBefore = this.store.getLibrarySnapshot().favorites.length > 0;
      const pulledByPlatform: Array<{ source: SyncTarget; tracks: Track[] }> = [];
      const tasks: Promise<unknown>[] = [];

      if (this.spotify.getAuthState().isConnected) {
        tasks.push(
          this.spotify
            .syncLikedSongs()
            .then((tracks) => pulledByPlatform.push({ source: 'SPOTIFY', tracks }))
            .catch(() => []),
          this.spotify.syncUserPlaylists().catch(() => [])
        );
      }

      if (this.appleMusic.getAuthState().isConnected) {
        tasks.push(
          this.appleMusic
            .syncLibrarySongs()
            .then((tracks) => pulledByPlatform.push({ source: 'APPLE_MUSIC', tracks }))
            .catch(() => []),
          this.appleMusic.syncUserPlaylists().catch(() => [])
        );
      }

      if (this.ytMusic?.getAuthState().isConnected) {
        tasks.push(
          this.ytMusic
            .syncLikedSongs()
            .then((tracks) => pulledByPlatform.push({ source: 'YOUTUBE_MUSIC', tracks }))
            .catch(() => []),
          this.ytMusic.syncUserPlaylists().catch(() => [])
        );
      }

      await Promise.allSettled(tasks);

      // Cross-platform favorite mirroring for tracks newly liked on one connected account
      if (hadFavoritesBefore && this.store.getSettings().crossPlatformSync && connectedBefore.length > 1) {
        for (const group of pulledByPlatform) {
          const otherTargets = connectedBefore.filter((t) => t !== group.source);
          if (otherTargets.length === 0) continue;
          for (const track of group.tracks) {
            if (this.store.isFavoriteMirrored(track.canonicalId)) continue;
            this.store.markFavoritesMirrored([track.canonicalId]);
            await this.enqueueAndSync('LIKE', track, undefined, otherTargets).catch(() => null);
          }
        }
      } else {
        this.store.markFavoritesMirrored(
          pulledByPlatform.flatMap((g) => g.tracks.map((t) => t.canonicalId))
        );
      }

      this.store.markFullSyncCompleted();
      await this.retryFailedJobs();
      const snapshot = this.store.getLibrarySnapshot();
      this.onSnapshotUpdated?.(snapshot);
      return snapshot;
    } finally {
      this.isSyncInFlight = false;
    }
  }

  /**
   * Enqueues and immediately processes a 2-way write operation across connected platforms.
   */
  async enqueueAndSync(
    type: SyncJobType,
    track: Track,
    playlistId?: string,
    explicitTargets?: SyncTarget[]
  ): Promise<SyncJob | null> {
    let targets = explicitTargets ?? this.getConnectedTargets();

    // If modifying a specific playlist without crossPlatformSync, only push to its owning/linked platforms
    if (!explicitTargets && playlistId && (type === 'ADD_TO_PLAYLIST' || type === 'REMOVE_FROM_PLAYLIST')) {
      const pl = this.store.getPlaylist(playlistId);
      if (pl && !this.store.getSettings().crossPlatformSync) {
        targets = targets.filter((t) => {
          if (t === 'SPOTIFY') return pl.source === 'SPOTIFY' || Boolean(pl.linkedRemoteIds?.spotify);
          if (t === 'APPLE_MUSIC') return pl.source === 'APPLE_MUSIC' || Boolean(pl.linkedRemoteIds?.appleMusic);
          if (t === 'YOUTUBE_MUSIC') return pl.source === 'YOUTUBE_MUSIC' || Boolean(pl.linkedRemoteIds?.youtubeMusic);
          return false;
        });
      }
    }

    if (targets.length === 0) return null;

    const job: SyncJob = {
      id: `sync:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`,
      type,
      trackTitle: track.title,
      track,
      playlistId,
      targets,
      syncedTargets: [],
      status: 'pending',
      createdAt: Date.now()
    };

    this.store.upsertSyncJob(job);
    return this.executeJob(job);
  }

  async retryFailedJobs(): Promise<LibrarySnapshot> {
    const pending = this.store.getPendingOrFailedSyncJobs();
    for (const job of pending) {
      await this.executeJob(job);
    }
    return this.store.getLibrarySnapshot();
  }

  /**
   * Creates or updates remote copies of a local/unified playlist on all connected platforms.
   */
  async pushLocalPlaylistToConnected(playlistId: string): Promise<LibrarySnapshot> {
    const pl = this.store.getPlaylist(playlistId);
    if (!pl) throw new Error('Çalma listesi bulunamadı.');

    const targets = this.getConnectedTargets();
    if (targets.length === 0) {
      throw new Error('Eşitlenecek bağlı bir hesap bulunmuyor.');
    }

    for (const target of targets) {
      if (target === 'SPOTIFY' && pl.source !== 'SPOTIFY') {
        const spIds: string[] = [];
        for (const t of pl.tracks) {
          const spId = await this.spotify.resolveSpotifyId(t).catch(() => null);
          if (spId) {
            spIds.push(spId);
            this.store.upsertTracks([{ ...t, spotifyId: spId }]);
          }
        }
        let remoteId = pl.linkedRemoteIds?.spotify;
        if (!remoteId) {
          const created = await this.spotify.createRemotePlaylist(pl.title, pl.description);
          remoteId = created.id;
          this.store.linkPlaylistRemoteId(pl.id, 'SPOTIFY', remoteId);
        }
        if (spIds.length > 0) {
          await this.spotify.addTracksToRemotePlaylistBatch(remoteId, spIds);
        }
      }

      if (target === 'YOUTUBE_MUSIC' && pl.source !== 'YOUTUBE_MUSIC' && this.ytMusic) {
        const ytIds: string[] = [];
        for (const t of pl.tracks) {
          const ytId = await this.ytMusic.resolveVideoId(t).catch(() => null);
          if (ytId) {
            ytIds.push(ytId);
            this.store.upsertTracks([{ ...t, ytVideoId: ytId }]);
          }
        }
        const remoteId = pl.linkedRemoteIds?.youtubeMusic;
        if (!remoteId) {
          const created = await this.ytMusic.createRemotePlaylist(pl.title, pl.description, ytIds);
          this.store.linkPlaylistRemoteId(pl.id, 'YOUTUBE_MUSIC', created.id);
        } else if (ytIds.length > 0) {
          await this.ytMusic.addTracksToRemotePlaylistBatch(remoteId, ytIds);
        }
      }

      if (target === 'APPLE_MUSIC' && pl.source !== 'APPLE_MUSIC') {
        const amIds: string[] = [];
        for (const t of pl.tracks) {
          const amId = await this.appleMusic.resolveCatalogId(t).catch(() => null);
          if (amId) {
            amIds.push(amId);
            this.store.upsertTracks([{ ...t, appleId: amId }]);
          }
        }
        const remoteId = pl.linkedRemoteIds?.appleMusic;
        if (!remoteId) {
          const created = await this.appleMusic.createLibraryPlaylist(pl.title, pl.description, amIds);
          this.store.linkPlaylistRemoteId(pl.id, 'APPLE_MUSIC', created.id);
        } else if (amIds.length > 0) {
          await this.appleMusic.addTracksToPlaylistBatch(remoteId, amIds);
        }
      }
    }

    const snap = this.store.getLibrarySnapshot();
    this.onSnapshotUpdated?.(snap);
    return snap;
  }

  private async resolveRemotePlaylistId(
    playlist: Playlist | undefined,
    target: SyncTarget,
    createIfMissing: boolean
  ): Promise<string | undefined> {
    if (!playlist) return undefined;
    if (playlist.source === target) return playlist.remoteId;

    const existingLinked =
      target === 'SPOTIFY'
        ? playlist.linkedRemoteIds?.spotify
        : target === 'APPLE_MUSIC'
          ? playlist.linkedRemoteIds?.appleMusic
          : playlist.linkedRemoteIds?.youtubeMusic;
    if (existingLinked) return existingLinked;

    if (!createIfMissing || !this.store.getSettings().crossPlatformSync) {
      return undefined;
    }

    if (target === 'SPOTIFY') {
      const created = await this.spotify.createRemotePlaylist(playlist.title, playlist.description);
      this.store.linkPlaylistRemoteId(playlist.id, 'SPOTIFY', created.id);
      return created.id;
    }
    if (target === 'APPLE_MUSIC') {
      const created = await this.appleMusic.createLibraryPlaylist(playlist.title, playlist.description);
      this.store.linkPlaylistRemoteId(playlist.id, 'APPLE_MUSIC', created.id);
      return created.id;
    }
    if (target === 'YOUTUBE_MUSIC' && this.ytMusic) {
      const created = await this.ytMusic.createRemotePlaylist(playlist.title, playlist.description);
      this.store.linkPlaylistRemoteId(playlist.id, 'YOUTUBE_MUSIC', created.id);
      return created.id;
    }
    return undefined;
  }

  private async executeJob(job: SyncJob): Promise<SyncJob> {
    const synced = new Set<SyncTarget>(job.syncedTargets);
    const errors: string[] = [];
    const playlist = job.playlistId ? this.store.getPlaylist(job.playlistId) : undefined;
    const canAutoCreate =
      job.type === 'ADD_TO_PLAYLIST' && playlist?.source === 'LOCAL';

    for (const target of job.targets) {
      if (synced.has(target)) continue;

      try {
        if (target === 'SPOTIFY' && this.spotify.getAuthState().isConnected) {
          const spId = await this.spotify.resolveSpotifyId(job.track);
          if (!spId) throw new Error('Spotify eşleşmesi bulunamadı');
          this.store.upsertTracks([{ ...job.track, spotifyId: spId }]);

          if (job.type === 'LIKE') {
            await this.spotify.likeTrack(spId);
          } else if (job.type === 'UNLIKE') {
            await this.spotify.unlikeTrack(spId);
          } else if (job.type === 'ADD_TO_PLAYLIST') {
            const remoteId = await this.resolveRemotePlaylistId(playlist, 'SPOTIFY', canAutoCreate);
            if (remoteId) await this.spotify.addTrackToRemotePlaylist(remoteId, spId);
          } else if (job.type === 'REMOVE_FROM_PLAYLIST') {
            const remoteId = await this.resolveRemotePlaylistId(playlist, 'SPOTIFY', false);
            if (remoteId) await this.spotify.removeTrackFromRemotePlaylist(remoteId, spId);
          }
          synced.add('SPOTIFY');
        }

        if (target === 'APPLE_MUSIC' && this.appleMusic.getAuthState().isConnected) {
          const appleId = await this.appleMusic.resolveCatalogId(job.track);
          if (!appleId) throw new Error('Apple Music eşleşmesi bulunamadı');
          this.store.upsertTracks([{ ...job.track, appleId }]);

          if (job.type === 'LIKE') {
            await this.appleMusic.likeTrack(appleId);
          } else if (job.type === 'UNLIKE') {
            await this.appleMusic.unlikeTrack(appleId);
          } else if (job.type === 'ADD_TO_PLAYLIST') {
            const remoteId = await this.resolveRemotePlaylistId(playlist, 'APPLE_MUSIC', canAutoCreate);
            if (remoteId) await this.appleMusic.addTrackToPlaylist(remoteId, appleId);
          }
          synced.add('APPLE_MUSIC');
        }

        if (target === 'YOUTUBE_MUSIC' && this.ytMusic?.getAuthState().isConnected) {
          const videoId = await this.ytMusic.resolveVideoId(job.track);
          if (!videoId) throw new Error('YouTube Music eşleşmesi bulunamadı');
          this.store.upsertTracks([{ ...job.track, ytVideoId: videoId }]);

          if (job.type === 'LIKE') {
            await this.ytMusic.likeTrack(videoId);
          } else if (job.type === 'UNLIKE') {
            await this.ytMusic.unlikeTrack(videoId);
          } else if (job.type === 'ADD_TO_PLAYLIST') {
            const remoteId = await this.resolveRemotePlaylistId(playlist, 'YOUTUBE_MUSIC', canAutoCreate);
            if (remoteId) await this.ytMusic.addTrackToRemotePlaylist(remoteId, videoId);
          } else if (job.type === 'REMOVE_FROM_PLAYLIST') {
            const remoteId = await this.resolveRemotePlaylistId(playlist, 'YOUTUBE_MUSIC', false);
            if (remoteId) await this.ytMusic.removeTrackFromRemotePlaylist(remoteId, videoId);
          }
          synced.add('YOUTUBE_MUSIC');
        }
      } catch (err) {
        errors.push(`${target}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    const updated: SyncJob = {
      ...job,
      syncedTargets: Array.from(synced),
      status: errors.length === 0 ? 'synced' : 'failed',
      error: errors.length > 0 ? errors.join(' | ') : undefined
    };

    this.store.upsertSyncJob(updated);
    return updated;
  }
}
