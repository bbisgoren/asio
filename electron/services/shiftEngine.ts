import type {
  Playlist,
  ShiftDestination,
  ShiftExecuteRequest,
  ShiftExecuteResult,
  ShiftMatchItem,
  ShiftMatchStatus,
  ShiftSourcePreview,
  Track
} from '../types';
import { AppleMusicService, parseAppleMusicUrl } from './appleMusic';
import { normalizeArtist, normalizeTitle, scoreCandidate } from './matcher';
import { parseSpotifyUrl, SpotifyService } from './spotify';
import { LocalDataStore } from './store';
import { parseYouTubePlaylistUrl } from './urlParsers';
import { YouTubeMusicService } from './ytmusic';

const MATCH_CONCURRENCY = 4;

/**
 * SongShift-style cross-platform playlist transfer engine.
 * Supports Apple Music URL, Spotify URL, YouTube Music URL, and local/connected playlists as sources,
 * and ASIO Local (playable immediately via YT Music), Spotify, or Apple Music as destinations.
 */
export class ShiftEngine {
  constructor(
    private readonly store: LocalDataStore,
    private readonly spotify: SpotifyService,
    private readonly appleMusic: AppleMusicService,
    private readonly ytMusic: YouTubeMusicService
  ) {}

  async previewSourceFromUrl(rawUrl: string): Promise<ShiftSourcePreview> {
    const trimmed = rawUrl.trim();
    if (!trimmed) {
      throw new Error('Lütfen bir Spotify, YouTube Music veya Apple Music çalma listesi linki girin.');
    }

    if (parseAppleMusicUrl(trimmed)) {
      return this.appleMusic.fetchPublicPlaylistByUrl(trimmed);
    }

    if (parseSpotifyUrl(trimmed)) {
      return this.spotify.fetchPublicPlaylistByUrl(trimmed);
    }

    if (parseYouTubePlaylistUrl(trimmed)) {
      return this.ytMusic.fetchPublicPlaylistByUrl(trimmed);
    }

    throw new Error(
      'Desteklenmeyen link formatı. Spotify (open.spotify.com), YouTube Music (music.youtube.com/playlist?list=...) veya Apple Music (music.apple.com) linki yapıştırın.'
    );
  }

  previewSourceFromLibrary(playlistId: string): ShiftSourcePreview {
    const snapshot = this.store.getLibrarySnapshot();
    if (playlistId === 'liked') {
      return {
        sourcePlatform: 'LOCAL',
        title: 'Beğenilen Şarkılar',
        description: 'ASIO ortak beğenilen şarkılar listesi',
        artworkUrl: snapshot.favorites[0]?.artworkUrl,
        tracks: snapshot.favorites
      };
    }

    const pl = snapshot.playlists.find((p) => p.id === playlistId);
    if (!pl) {
      throw new Error('Seçilen çalma listesi bulunamadı.');
    }

    return {
      sourcePlatform: pl.source,
      title: pl.title,
      description: pl.description,
      artworkUrl: pl.artworkUrl ?? pl.tracks[0]?.artworkUrl,
      tracks: pl.tracks
    };
  }

  async matchTracks(
    tracks: Track[],
    destination: ShiftDestination
  ): Promise<ShiftMatchItem[]> {
    if (destination === 'SPOTIFY' && !this.spotify.getAuthState().isConnected) {
      throw new Error('Spotify hedefine aktarmak için önce Spotify hesabınızı bağlayın.');
    }
    if (destination === 'APPLE_MUSIC' && !this.appleMusic.getAuthState().isConnected) {
      throw new Error('Apple Music hedefine aktarmak için önce Apple Music hesabınızı bağlayın.');
    }
    if (destination === 'YOUTUBE_MUSIC' && !this.ytMusic.getAuthState().isConnected) {
      throw new Error('YouTube Music hedefine aktarmak için önce YouTube Music hesabınızı bağlayın.');
    }

    const results: ShiftMatchItem[] = new Array(tracks.length);
    let cursor = 0;

    const worker = async () => {
      while (cursor < tracks.length) {
        const idx = cursor++;
        const sourceTrack = tracks[idx];
        results[idx] = await this.matchSingleTrack(sourceTrack, idx, destination);
      }
    };

    const workers = Array.from(
      { length: Math.min(MATCH_CONCURRENCY, Math.max(1, tracks.length)) },
      () => worker()
    );
    await Promise.all(workers);

    return results;
  }

  private async matchSingleTrack(
    sourceTrack: Track,
    index: number,
    destination: ShiftDestination
  ): Promise<ShiftMatchItem> {
    const itemId = `shift-${index}-${sourceTrack.canonicalId}`;

    // Fast path: already has the target platform ID
    if ((destination === 'ASIO_LOCAL' || destination === 'YOUTUBE_MUSIC') && sourceTrack.ytVideoId) {
      return {
        id: itemId,
        sourceTrack,
        matchedTrack: sourceTrack,
        confidence: 1.0,
        status: 'matched',
        alternatives: [sourceTrack]
      };
    }
    if (destination === 'SPOTIFY' && sourceTrack.spotifyId) {
      return {
        id: itemId,
        sourceTrack,
        matchedTrack: sourceTrack,
        confidence: 1.0,
        status: 'matched',
        alternatives: [sourceTrack]
      };
    }
    if (destination === 'APPLE_MUSIC' && sourceTrack.appleId) {
      return {
        id: itemId,
        sourceTrack,
        matchedTrack: sourceTrack,
        confidence: 1.0,
        status: 'matched',
        alternatives: [sourceTrack]
      };
    }

    const query = `${normalizeArtist(sourceTrack.artists[0]?.name ?? '')} ${normalizeTitle(sourceTrack.title)}`.trim();
    let candidates: Track[] = [];

    try {
      if (destination === 'ASIO_LOCAL' || destination === 'YOUTUBE_MUSIC') {
        if (sourceTrack.isrc) {
          const isrcRes = await this.ytMusic.searchSongs(sourceTrack.isrc, 5).catch(() => []);
          candidates.push(...isrcRes);
        }
        const metaRes = await this.ytMusic.searchSongs(query || sourceTrack.title, 8).catch(() => []);
        candidates.push(...metaRes);
      } else if (destination === 'SPOTIFY') {
        if (sourceTrack.isrc) {
          const isrcRes = await this.spotify.searchTracks(`isrc:${sourceTrack.isrc}`, 3).catch(() => []);
          candidates.push(...isrcRes);
        }
        const metaRes = await this.spotify.searchTracks(query || sourceTrack.title, 8).catch(() => []);
        candidates.push(...metaRes);
      } else if (destination === 'APPLE_MUSIC') {
        if (sourceTrack.isrc) {
          const isrcRes = await this.appleMusic.lookupCatalogByIsrc(sourceTrack.isrc).catch(() => []);
          candidates.push(...isrcRes);
        }
        const metaRes = await this.appleMusic.searchCatalogSongs(query || sourceTrack.title, 8).catch(() => []);
        candidates.push(...metaRes);
      }
    } catch {
      candidates = [];
    }

    // Deduplicate candidates by target ID
    const uniqueCandidates = dedupeByTargetId(candidates, destination);

    const scored = uniqueCandidates
      .map((cand) => {
        const isrcExact =
          Boolean(sourceTrack.isrc && cand.isrc) &&
          sourceTrack.isrc!.toUpperCase() === cand.isrc!.toUpperCase();
        const score = isrcExact ? Math.max(0.96, scoreCandidate(sourceTrack, cand)) : scoreCandidate(sourceTrack, cand);
        return { track: cand, score };
      })
      .sort((a, b) => b.score - a.score);

    const best = scored[0];
    if (!best) {
      return {
        id: itemId,
        sourceTrack,
        matchedTrack: null,
        confidence: 0,
        status: 'unmatched',
        alternatives: []
      };
    }

    const status: ShiftMatchStatus =
      best.score >= 0.78 ? 'matched' : best.score >= 0.52 ? 'review' : 'unmatched';

    return {
      id: itemId,
      sourceTrack,
      matchedTrack: status === 'unmatched' ? null : mergeSourceAndTarget(sourceTrack, best.track),
      confidence: best.score,
      status,
      alternatives: scored.slice(0, 6).map((s) => mergeSourceAndTarget(sourceTrack, s.track))
    };
  }

  async searchManualMatch(query: string, destination: ShiftDestination): Promise<Track[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    if (destination === 'SPOTIFY') {
      return this.spotify.searchTracks(trimmed, 8);
    }
    if (destination === 'APPLE_MUSIC') {
      return this.appleMusic.searchCatalogSongs(trimmed, 8);
    }
    return this.ytMusic.searchSongs(trimmed, 8);
  }

  async executeShift(req: ShiftExecuteRequest): Promise<ShiftExecuteResult> {
    const approved = req.items.filter(
      (item) => item.status !== 'skipped' && Boolean(item.matchedTrack)
    );
    const skippedCount = req.items.length - approved.length;
    const mergedTracks = approved.map((item) =>
      mergeSourceAndTarget(item.sourceTrack, item.matchedTrack!)
    );

    if (mergedTracks.length === 0) {
      throw new Error('Aktarılacak eşleşmiş parça bulunmuyor.');
    }

    // Persist YT mappings for instant playback
    for (const t of mergedTracks) {
      if (t.ytVideoId) {
        const cacheKey = t.spotifyId ?? t.appleId ?? t.canonicalId;
        this.store.saveMapping({
          spotifyId: cacheKey,
          ytVideoId: t.ytVideoId,
          confidenceScore: 0.95,
          isManualOverride: false,
          updatedAt: Date.now()
        });
      }
    }

    if (req.destination === 'ASIO_LOCAL') {
      let targetPlaylist: Playlist | undefined;
      if (req.existingPlaylistId) {
        for (const t of mergedTracks) {
          targetPlaylist = this.store.addTrackToPlaylist(req.existingPlaylistId, t);
        }
      } else {
        targetPlaylist = this.store.createLocalPlaylist(
          req.title,
          req.description ?? 'ASIO Shift ile içe aktarıldı'
        );
        for (const t of mergedTracks) {
          targetPlaylist = this.store.addTrackToPlaylist(targetPlaylist.id, t) ?? targetPlaylist;
        }
        if (req.artworkUrl && targetPlaylist) {
          targetPlaylist.artworkUrl = req.artworkUrl;
          this.store.upsertPlaylists([targetPlaylist]);
        }
      }

      return {
        destination: 'ASIO_LOCAL',
        playlistId: targetPlaylist?.id,
        playlistTitle: targetPlaylist?.title ?? req.title,
        transferredCount: mergedTracks.length,
        skippedCount,
        failedCount: 0,
        snapshot: this.store.getLibrarySnapshot()
      };
    }

    if (req.destination === 'SPOTIFY') {
      const spotifyIds = mergedTracks
        .map((t) => t.spotifyId)
        .filter((id): id is string => Boolean(id));
      if (spotifyIds.length === 0) {
        throw new Error('Spotify ID içeren eşleşmiş parça bulunamadı.');
      }

      let remoteId: string;
      let finalTitle = req.title;
      if (req.existingPlaylistId) {
        const existing = this.store.getPlaylist(req.existingPlaylistId);
        remoteId = existing?.remoteId ?? existing?.linkedRemoteIds?.spotify ?? '';
        if (!remoteId) throw new Error('Seçilen Spotify listesinin uzak kimliği bulunamadı.');
        finalTitle = existing?.title ?? req.title;
      } else {
        const created = await this.spotify.createRemotePlaylist(
          req.title,
          req.description ?? 'ASIO Shift ile aktarıldı'
        );
        remoteId = created.id;
        finalTitle = created.title;
      }

      await this.spotify.addTracksToRemotePlaylistBatch(remoteId, spotifyIds);

      const newPlaylist: Playlist = {
        id: `sp:${remoteId}`,
        title: finalTitle,
        description: req.description ?? 'ASIO Shift ile aktarıldı',
        artworkUrl: req.artworkUrl ?? mergedTracks[0]?.artworkUrl,
        source: 'SPOTIFY',
        remoteId,
        trackCount: mergedTracks.length,
        tracks: mergedTracks,
        lastSyncedAt: Date.now()
      };
      this.store.upsertPlaylists([newPlaylist]);

      return {
        destination: 'SPOTIFY',
        playlistId: newPlaylist.id,
        playlistTitle: finalTitle,
        transferredCount: spotifyIds.length,
        skippedCount,
        failedCount: mergedTracks.length - spotifyIds.length,
        snapshot: this.store.getLibrarySnapshot()
      };
    }

    if (req.destination === 'YOUTUBE_MUSIC') {
      const videoIds = mergedTracks
        .map((t) => t.ytVideoId)
        .filter((id): id is string => Boolean(id));
      if (videoIds.length === 0) {
        throw new Error('YouTube Music ID içeren eşleşmiş parça bulunamadı.');
      }

      let remoteId: string;
      let finalTitle = req.title;
      if (req.existingPlaylistId) {
        const existing = this.store.getPlaylist(req.existingPlaylistId);
        remoteId = existing?.remoteId ?? existing?.linkedRemoteIds?.youtubeMusic ?? '';
        if (!remoteId) throw new Error('Seçilen YouTube Music listesinin uzak kimliği bulunamadı.');
        finalTitle = existing?.title ?? req.title;
        await this.ytMusic.addTracksToRemotePlaylistBatch(remoteId, videoIds);
      } else {
        const created = await this.ytMusic.createRemotePlaylist(
          req.title,
          req.description ?? 'ASIO ile aktarıldı',
          videoIds
        );
        remoteId = created.id;
        finalTitle = created.title;
      }

      const newPlaylist: Playlist = {
        id: `ytm:${remoteId}`,
        title: finalTitle,
        description: req.description ?? 'ASIO ile aktarıldı',
        artworkUrl: req.artworkUrl ?? mergedTracks[0]?.artworkUrl,
        source: 'YOUTUBE_MUSIC',
        remoteId,
        trackCount: mergedTracks.length,
        tracks: mergedTracks,
        lastSyncedAt: Date.now()
      };
      this.store.upsertPlaylists([newPlaylist]);

      return {
        destination: 'YOUTUBE_MUSIC',
        playlistId: newPlaylist.id,
        playlistTitle: finalTitle,
        transferredCount: videoIds.length,
        skippedCount,
        failedCount: mergedTracks.length - videoIds.length,
        snapshot: this.store.getLibrarySnapshot()
      };
    }

    // APPLE_MUSIC destination
    const appleIds = mergedTracks
      .map((t) => t.appleId)
      .filter((id): id is string => Boolean(id));
    if (appleIds.length === 0) {
      throw new Error('Apple Music ID içeren eşleşmiş parça bulunamadı.');
    }

    let remoteId: string;
    let finalTitle = req.title;
    if (req.existingPlaylistId) {
      const existing = this.store.getPlaylist(req.existingPlaylistId);
      remoteId = existing?.remoteId ?? existing?.linkedRemoteIds?.appleMusic ?? '';
      if (!remoteId) throw new Error('Seçilen Apple Music listesinin uzak kimliği bulunamadı.');
      finalTitle = existing?.title ?? req.title;
      await this.appleMusic.addTracksToPlaylistBatch(remoteId, appleIds);
    } else {
      const created = await this.appleMusic.createLibraryPlaylist(
        req.title,
        req.description ?? 'ASIO Shift ile aktarıldı',
        appleIds
      );
      remoteId = created.id;
      finalTitle = created.title;
    }

    const newPlaylist: Playlist = {
      id: `am:${remoteId}`,
      title: finalTitle,
      description: req.description ?? 'ASIO Shift ile aktarıldı',
      artworkUrl: req.artworkUrl ?? mergedTracks[0]?.artworkUrl,
      source: 'APPLE_MUSIC',
      remoteId,
      trackCount: mergedTracks.length,
      tracks: mergedTracks,
      lastSyncedAt: Date.now()
    };
    this.store.upsertPlaylists([newPlaylist]);

    return {
      destination: 'APPLE_MUSIC',
      playlistId: newPlaylist.id,
      playlistTitle: finalTitle,
      transferredCount: appleIds.length,
      skippedCount,
      failedCount: mergedTracks.length - appleIds.length,
      snapshot: this.store.getLibrarySnapshot()
    };
  }
}

function dedupeByTargetId(tracks: Track[], destination: ShiftDestination): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const t of tracks) {
    const key =
      destination === 'SPOTIFY'
        ? t.spotifyId ?? t.canonicalId
        : destination === 'APPLE_MUSIC'
          ? t.appleId ?? t.canonicalId
          : t.ytVideoId ?? t.canonicalId;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

function mergeSourceAndTarget(source: Track, target: Track): Track {
  return {
    canonicalId: source.isrc
      ? `isrc:${source.isrc.toUpperCase()}`
      : target.isrc
        ? `isrc:${target.isrc.toUpperCase()}`
        : target.canonicalId || source.canonicalId,
    title: source.title || target.title,
    artists: source.artists.length > 0 ? source.artists : target.artists,
    albumTitle: source.albumTitle ?? target.albumTitle,
    durationMs: source.durationMs || target.durationMs,
    artworkUrl: source.artworkUrl ?? target.artworkUrl,
    isrc: source.isrc ?? target.isrc,
    isExplicit: source.isExplicit ?? target.isExplicit,
    spotifyId: target.spotifyId ?? source.spotifyId,
    appleId: target.appleId ?? source.appleId,
    ytVideoId: target.ytVideoId ?? source.ytVideoId,
    isOfficialTopicChannel: source.isOfficialTopicChannel || target.isOfficialTopicChannel
  };
}
