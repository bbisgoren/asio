import { t } from '../i18n';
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
  private inFlightPromise: Promise<LibrarySnapshot> | null = null;
  private pendingResync = false;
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
      if (this.getConnectedTargets().length === 0 || this.inFlightPromise) return;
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

  /** Writable targets. YouTube connections are read-only. */
  getWritableTargets(): SyncTarget[] {
    return this.getConnectedTargets().filter((t) => t !== 'YOUTUBE_MUSIC');
  }

  triggerSmartSyncIfStale(minAgeMs = 120_000): void {
    if (this.inFlightPromise) return;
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
  syncAllConnected(): Promise<LibrarySnapshot> {
    if (this.inFlightPromise) {
      // The running pass may not have seen the newly connected account; run another pass when it finishes.
      this.pendingResync = true;
      return this.inFlightPromise;
    }
    this.inFlightPromise = this.runSyncUntilSettled();
    return this.inFlightPromise;
  }

  /** All calls made during a pass are combined into one additional pass. */
  private async runSyncUntilSettled(): Promise<LibrarySnapshot> {
    try {
      for (;;) {
        this.pendingResync = false;
        try {
          const snapshot = await this.runSyncPass();
          if (!this.pendingResync) return snapshot;
        } catch (err) {
          if (!this.pendingResync) throw err;
        }
      }
    } finally {
      this.inFlightPromise = null;
    }
  }

  private async runSyncPass(): Promise<LibrarySnapshot> {
    const connectedBefore = this.getConnectedTargets();
    const hadFavoritesBefore = this.store.getLibrarySnapshot().favorites.length > 0;
    const pulledByPlatform: Array<{ source: SyncTarget; tracks: Track[] }> = [];
    const errors: string[] = [];
    const tasks: Promise<unknown>[] = [];

    const runPull = <T>(label: string, fn: () => Promise<T>, onOk?: (val: T) => void) =>
      fn()
        .then((val) => {
          onOk?.(val);
          return val;
        })
        .catch((err) => {
          errors.push(`${label}: ${err instanceof Error ? err.message : String(err)}`);
          return null;
        });

    if (this.spotify.getAuthState().isConnected) {
      tasks.push(
        runPull(
          t('Spotify liked songs'),
          () => this.spotify.syncLikedSongs(),
          (tracks) => pulledByPlatform.push({ source: 'SPOTIFY', tracks })
        ),
        runPull(t('Spotify playlists'), () => this.spotify.syncUserPlaylists())
      );
    }

    if (this.appleMusic.getAuthState().isConnected) {
      tasks.push(
        runPull(
          t('Apple Music songs'),
          () => this.appleMusic.syncLibrarySongs(),
          (tracks) => pulledByPlatform.push({ source: 'APPLE_MUSIC', tracks })
        ),
        runPull(t('Apple Music playlists'), () => this.appleMusic.syncUserPlaylists())
      );
    }

    if (this.ytMusic?.getAuthState().isConnected) {
      tasks.push(
        runPull(
          t('YouTube Music liked songs'),
          () => this.ytMusic!.syncLikedSongs(),
          (tracks) => pulledByPlatform.push({ source: 'YOUTUBE_MUSIC', tracks })
        ),
        runPull(t('YouTube Music playlists'), () => this.ytMusic!.syncUserPlaylists())
      );
    }

    await Promise.allSettled(tasks);

    if (tasks.length > 0 && errors.length === tasks.length) {
      throw new Error(errors.join(' | '));
    }

    // Cross-platform favorite mirroring for tracks newly liked on one connected account
    if (hadFavoritesBefore && this.store.getSettings().crossPlatformSync && connectedBefore.length > 1) {
      for (const group of pulledByPlatform) {
        // Likes from YouTube are not copied to other accounts; they are imported only.
        if (group.source === 'YOUTUBE_MUSIC') {
          this.store.markFavoritesMirrored(group.tracks.map((t) => t.canonicalId));
          continue;
        }
        const otherTargets = connectedBefore.filter(
          (t) => t !== group.source && t !== 'YOUTUBE_MUSIC'
        );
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
    let targets = (explicitTargets ?? this.getWritableTargets()).filter(
      (t) => t !== 'YOUTUBE_MUSIC'
    );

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

  async syncCreatePlaylist(playlist: Playlist, only?: SyncTarget): Promise<void> {
    const targets = this.getWritableTargets().filter((t) => !only || t === only);
    if (targets.length === 0) return;

    const multiTargetSync = this.store.getSettings().crossPlatformSync;
    const activeTargets = multiTargetSync ? targets : targets.slice(0, 1);

    for (const target of activeTargets) {
      try {
        if (target === 'SPOTIFY') {
          const created = await this.spotify.createRemotePlaylist(
            playlist.title,
            playlist.description
          );
          this.store.linkPlaylistRemoteId(playlist.id, 'SPOTIFY', created.id);
        } else if (target === 'APPLE_MUSIC') {
          const created = await this.appleMusic.createLibraryPlaylist(
            playlist.title,
            playlist.description,
            []
          );
          this.store.linkPlaylistRemoteId(playlist.id, 'APPLE_MUSIC', created.id);
        }
      } catch (err) {
        // Keep the local playlist and log the reason to the console.
        console.warn(`Could not create playlist in the ${target} account:`, err instanceof Error ? err.message : err);
      }
    }
    this.onSnapshotUpdated?.(this.store.getLibrarySnapshot());
  }

  async syncRenamePlaylist(playlist: Playlist, newTitle: string): Promise<void> {
    if (this.spotify.getAuthState().isConnected) {
      const remoteId =
        playlist.source === 'SPOTIFY' ? playlist.remoteId : playlist.linkedRemoteIds?.spotify;
      if (remoteId) {
        await this.spotify.renameRemotePlaylist(remoteId, newTitle).catch(() => null);
      }
    }
    this.onSnapshotUpdated?.(this.store.getLibrarySnapshot());
  }

  async syncDeletePlaylist(playlist: Playlist): Promise<void> {
    if (this.spotify.getAuthState().isConnected) {
      const remoteId =
        playlist.source === 'SPOTIFY' ? playlist.remoteId : playlist.linkedRemoteIds?.spotify;
      if (remoteId) {
        await this.spotify.deleteRemotePlaylist(remoteId).catch(() => null);
      }
    }
  }

  /**
   * Creates or updates remote copies of a local/unified playlist on all connected platforms.
   */
  async pushLocalPlaylistToConnected(playlistId: string): Promise<LibrarySnapshot> {
    const pl = this.store.getPlaylist(playlistId);
    if (!pl) throw new Error(t('Playlist not found.'));

    const targets = this.getWritableTargets();
    if (targets.length === 0) {
      throw new Error(t('No connected accounts to sync.'));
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
      if (target === 'YOUTUBE_MUSIC') {
        synced.add(target);
        continue;
      }

      try {
        if (target === 'SPOTIFY' && this.spotify.getAuthState().isConnected) {
          const spId = await this.spotify.resolveSpotifyId(job.track);
          if (!spId) throw new Error(t('Spotify match not found'));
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
          if (!appleId) throw new Error(t('Apple Music match not found'));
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
    this.onSnapshotUpdated?.(this.store.getLibrarySnapshot());
    return updated;
  }
}
