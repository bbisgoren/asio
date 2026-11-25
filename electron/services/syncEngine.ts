import type {
  LibrarySnapshot,
  SyncJob,
  SyncJobType,
  SyncTarget,
  Track
} from '../types';
import type { AppleMusicService } from './appleMusic';
import type { SpotifyService } from './spotify';
import type { LocalDataStore } from './store';

/**
 * 2-Way Unified Sync Engine for Spotify + Apple Music.
 * - Pull: Imports & deduplicates liked songs and playlists from both connected platforms.
 * - Push: Persists an Outbox job and mirrors likes / playlist edits back to all connected targets.
 */
export class SyncEngine {
  private autoSyncTimer: ReturnType<typeof setInterval> | null = null;
  private isSyncInFlight = false;
  private onSnapshotUpdated?: (snapshot: LibrarySnapshot) => void;

  constructor(
    private readonly store: LocalDataStore,
    private readonly spotify: SpotifyService,
    private readonly appleMusic: AppleMusicService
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
    return targets;
  }

  /**
   * Pulls liked songs & playlists from both Spotify and Apple Music into the unified library.
   */
  async syncAllConnected(): Promise<LibrarySnapshot> {
    if (this.isSyncInFlight) {
      return this.store.getLibrarySnapshot();
    }
    this.isSyncInFlight = true;
    try {
      const tasks: Promise<unknown>[] = [];

      if (this.spotify.getAuthState().isConnected) {
        tasks.push(
          this.spotify.syncLikedSongs().catch(() => []),
          this.spotify.syncUserPlaylists().catch(() => [])
        );
      }

      if (this.appleMusic.getAuthState().isConnected) {
        tasks.push(
          this.appleMusic.syncLibrarySongs().catch(() => []),
          this.appleMusic.syncUserPlaylists().catch(() => [])
        );
      }

      await Promise.allSettled(tasks);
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
    playlistId?: string
  ): Promise<SyncJob | null> {
    const targets = this.getConnectedTargets();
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

  private async executeJob(job: SyncJob): Promise<SyncJob> {
    const synced = new Set<SyncTarget>(job.syncedTargets);
    const errors: string[] = [];
    const playlist = job.playlistId ? this.store.getPlaylist(job.playlistId) : undefined;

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
            const remoteId =
              playlist?.source === 'SPOTIFY'
                ? playlist.remoteId
                : playlist?.linkedRemoteIds?.spotify;
            if (remoteId) await this.spotify.addTrackToRemotePlaylist(remoteId, spId);
          } else if (job.type === 'REMOVE_FROM_PLAYLIST') {
            const remoteId =
              playlist?.source === 'SPOTIFY'
                ? playlist.remoteId
                : playlist?.linkedRemoteIds?.spotify;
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
            const remoteId =
              playlist?.source === 'APPLE_MUSIC'
                ? playlist.remoteId
                : playlist?.linkedRemoteIds?.appleMusic;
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
    return updated;
  }
}
