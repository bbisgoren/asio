import fs from 'node:fs';
import http from 'node:http';
import { Readable } from 'node:stream';
import type { LibrarySnapshot, PlaybackStreamInfo, ResolvedAudioStream, Track } from '../types';
import {
  extractLocalArtwork,
  formatLocalQualityLabel,
  getAudioMimeType,
  type ExtractedArtwork
} from './localMusic';
import type { MetadataMatchingEngine } from './matcher';
import type { LocalDataStore } from './store';
import type { YouTubeMusicService } from './ytmusic';

type ResolvedTarget =
  | { kind: 'local'; localTrack: Track; filePath: string }
  | { kind: 'ytmusic'; stream: ResolvedAudioStream; availableLocalTrack?: Track };

/**
 * Localhost HTTP audio & artwork proxy that resolves ASIO tracks into either local lossless/audio
 * files or fresh YouTube Music streams, supports HTTP Range requests (seeking/scrubbing),
 * and auto-refreshes expired YT stream URLs on HTTP 403/410.
 */
export class LocalAudioProxy {
  private server: http.Server | null = null;
  private port = 0;
  private readonly streamCache = new Map<string, ResolvedAudioStream>();
  private readonly streamInfoCache = new Map<string, PlaybackStreamInfo>();
  private readonly artworkCache = new Map<string, ExtractedArtwork | null>();

  constructor(
    private readonly store: LocalDataStore,
    private readonly matcher: MetadataMatchingEngine,
    private readonly ytMusic: YouTubeMusicService
  ) {}

  async start(): Promise<number> {
    if (this.server && this.port) return this.port;

    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        void this.handleRequest(req, res);
      });
      server.on('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          this.port = addr.port;
          this.server = server;
          resolve(this.port);
        } else {
          reject(new Error('Failed to bind local audio proxy port'));
        }
      });
    });
  }

  getPort(): number {
    return this.port;
  }

  getStreamUrl(canonicalId: string): string {
    return `http://127.0.0.1:${this.port}/stream?id=${encodeURIComponent(canonicalId)}`;
  }

  getArtworkUrl(canonicalId: string): string {
    return `http://127.0.0.1:${this.port}/artwork?id=${encodeURIComponent(canonicalId)}`;
  }

  enrichTrack<T extends Track>(track: T): T {
    if (!track.artworkUrl && track.hasLocalArtwork && track.localPath && this.port > 0) {
      return { ...track, artworkUrl: this.getArtworkUrl(track.canonicalId) };
    }
    return track;
  }

  enrichSnapshot(snapshot: LibrarySnapshot): LibrarySnapshot {
    if (this.port <= 0) return snapshot;
    return {
      ...snapshot,
      favorites: snapshot.favorites.map((t) => this.enrichTrack(t)),
      recentTracks: snapshot.recentTracks.map((t) => this.enrichTrack(t)),
      localTracks: snapshot.localTracks.map((t) => this.enrichTrack(t)),
      playlists: snapshot.playlists.map((pl) => {
        const tracks = pl.tracks.map((t) => this.enrichTrack(t));
        return {
          ...pl,
          artworkUrl: pl.artworkUrl ?? tracks[0]?.artworkUrl,
          tracks
        };
      })
    };
  }

  getStreamInfo(trackInput: Track): PlaybackStreamInfo {
    const stored = this.store.getTrack(trackInput.canonicalId) ?? trackInput;
    const localMatch = this.store.findMatchingLocalTrack(stored);
    const enrichedLocal = localMatch ? this.enrichTrack(localMatch) : undefined;

    const existing = this.streamInfoCache.get(stored.canonicalId);
    if (existing) {
      return {
        ...existing,
        availableLocalTrack: enrichedLocal
      };
    }

    const settings = this.store.getSettings();
    const effectivePref =
      stored.preferredSource ??
      (settings.autoSourceSelect ? 'local' : settings.preferredPrimarySource);
    if (effectivePref === 'spotify') {
      return {
        canonicalId: stored.canonicalId,
        activeSource: 'spotify',
        formatLabel: 'Spotify Premium',
        availableLocalTrack: enrichedLocal
      };
    }
    if (effectivePref === 'local' && enrichedLocal?.localPath) {
      return {
        canonicalId: stored.canonicalId,
        activeSource: 'local',
        formatLabel: formatLocalQualityLabel(enrichedLocal),
        bitrateKbps: enrichedLocal.localBitrateKbps,
        mimeType: getAudioMimeType(enrichedLocal.localPath),
        localPath: enrichedLocal.localPath,
        availableLocalTrack: enrichedLocal
      };
    }

    const codec = settings.preferredAudioCodec === 'aac' ? 'AAC' : 'Opus';
    const qualityKbps =
      settings.audioQuality === 'low'
        ? 64
        : settings.audioQuality === 'medium'
          ? 128
          : 160;
    return {
      canonicalId: stored.canonicalId,
      activeSource: 'ytmusic',
      formatLabel: `${codec} · ${qualityKbps} kbps`,
      bitrateKbps: qualityKbps,
      availableLocalTrack: enrichedLocal
    };
  }

  invalidate(canonicalId: string): void {
    this.streamCache.delete(canonicalId);
    this.streamInfoCache.delete(canonicalId);
  }

  clearCache(): number {
    const count = this.streamCache.size;
    this.streamCache.clear();
    this.streamInfoCache.clear();
    this.artworkCache.clear();
    return count;
  }

  close(): void {
    this.server?.close();
    this.server = null;
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    try {
      const url = new URL(req.url ?? '/', `http://127.0.0.1:${this.port}`);
      const canonicalId = url.searchParams.get('id');

      if (url.pathname === '/artwork') {
        if (!canonicalId) {
          res.writeHead(400);
          res.end();
          return;
        }
        this.serveArtwork(canonicalId, res);
        return;
      }

      if (url.pathname !== '/stream') {
        res.writeHead(404);
        res.end();
        return;
      }

      if (!canonicalId) {
        res.writeHead(400);
        res.end('Missing track id');
        return;
      }

      const target = await this.resolvePlaybackTarget(canonicalId, false);
      if (target.kind === 'local') {
        this.serveLocalFile(target.filePath, req, res);
        return;
      }

      let resolved = target.stream;
      let upstream = await this.fetchUpstream(resolved.streamUrl, req.headers.range);

      // Auto-refresh expired/forbidden YT stream URL once
      if (upstream.status === 403 || upstream.status === 410) {
        const refreshed = await this.resolvePlaybackTarget(canonicalId, true);
        if (refreshed.kind === 'local') {
          this.serveLocalFile(refreshed.filePath, req, res);
          return;
        }
        resolved = refreshed.stream;
        upstream = await this.fetchUpstream(resolved.streamUrl, req.headers.range);
      }

      if (!upstream.ok && upstream.status !== 206) {
        res.writeHead(upstream.status);
        res.end(`Upstream error ${upstream.status}`);
        return;
      }

      const headers: Record<string, string> = {
        'Content-Type': upstream.headers.get('content-type') ?? resolved.mimeType,
        'Accept-Ranges': 'bytes',
        'Access-Control-Allow-Origin': '*'
      };
      const contentLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');
      if (contentLength) headers['Content-Length'] = contentLength;
      if (contentRange) headers['Content-Range'] = contentRange;

      res.writeHead(upstream.status, headers);

      if (!upstream.body) {
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(
        upstream.body as unknown as import('node:stream/web').ReadableStream
      );
      req.on('close', () => nodeStream.destroy());
      nodeStream.pipe(res);
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(err instanceof Error ? err.message : 'Stream proxy error');
      }
    }
  }

  private serveArtwork(canonicalId: string, res: http.ServerResponse): void {
    const track = this.store.getTrack(canonicalId);
    if (!track?.localPath) {
      res.writeHead(404);
      res.end();
      return;
    }

    let art = this.artworkCache.get(canonicalId);
    if (art === undefined) {
      art = extractLocalArtwork(track.localPath);
      if (this.artworkCache.size >= 40) {
        const oldestKey = this.artworkCache.keys().next().value;
        if (oldestKey) this.artworkCache.delete(oldestKey);
      }
      this.artworkCache.set(canonicalId, art);
    }

    if (!art) {
      res.writeHead(404);
      res.end();
      return;
    }

    res.writeHead(200, {
      'Content-Type': art.mimeType,
      'Content-Length': String(art.data.length),
      'Cache-Control': 'public, max-age=3600',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(art.data);
  }

  private serveLocalFile(
    filePath: string,
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): void {
    if (!fs.existsSync(filePath)) {
      res.writeHead(404);
      res.end('Local file not found');
      return;
    }

    const stat = fs.statSync(filePath);
    const total = stat.size;
    const mimeType = getAudioMimeType(filePath);
    const rangeHeader = req.headers.range;

    if (rangeHeader) {
      const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
      if (match) {
        const start = match[1] ? Number.parseInt(match[1], 10) : 0;
        const end = match[2] ? Math.min(Number.parseInt(match[2], 10), total - 1) : total - 1;
        if (start >= total || start > end || start < 0) {
          res.writeHead(416, { 'Content-Range': `bytes */${total}` });
          res.end();
          return;
        }
        const chunkSize = end - start + 1;
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(chunkSize),
          'Content-Type': mimeType,
          'Access-Control-Allow-Origin': '*'
        });
        const fileStream = fs.createReadStream(filePath, { start, end });
        req.on('close', () => fileStream.destroy());
        fileStream.pipe(res);
        return;
      }
    }

    res.writeHead(200, {
      'Accept-Ranges': 'bytes',
      'Content-Length': String(total),
      'Content-Type': mimeType,
      'Access-Control-Allow-Origin': '*'
    });
    const fileStream = fs.createReadStream(filePath);
    req.on('close', () => fileStream.destroy());
    fileStream.pipe(res);
  }

  private async resolvePlaybackTarget(
    canonicalId: string,
    forceRefresh: boolean
  ): Promise<ResolvedTarget> {
    const track = this.store.getTrack(canonicalId);
    if (!track) {
      throw new Error(`Parça yerel önbellekte bulunamadı: ${canonicalId}`);
    }

    const settings = this.store.getSettings();
    const localMatch = this.store.findMatchingLocalTrack(track);
    const enrichedLocal = localMatch ? this.enrichTrack(localMatch) : undefined;
    const explicit = track.preferredSource;
    const allowFallback = !explicit && settings.autoSourceSelect;
    const primary = explicit ?? settings.preferredPrimarySource;

    const useLocalTarget = (): ResolvedTarget | null => {
      if (!enrichedLocal?.localPath || !fs.existsSync(enrichedLocal.localPath)) return null;
      this.streamInfoCache.set(canonicalId, {
        canonicalId,
        activeSource: 'local',
        formatLabel: formatLocalQualityLabel(enrichedLocal),
        bitrateKbps: enrichedLocal.localBitrateKbps,
        mimeType: getAudioMimeType(enrichedLocal.localPath),
        localPath: enrichedLocal.localPath,
        availableLocalTrack: enrichedLocal
      });
      return { kind: 'local', localTrack: enrichedLocal, filePath: enrichedLocal.localPath };
    };

    const useYtTarget = async (): Promise<ResolvedTarget> => {
      const stream = await this.getOrResolveYtStream(track, forceRefresh);
      const codecLabel = stream.mimeType.includes('mp4') ? 'AAC' : 'Opus';
      const kbps = Math.max(32, Math.round(stream.bitrateBps / 1000));
      this.streamInfoCache.set(canonicalId, {
        canonicalId,
        activeSource: 'ytmusic',
        formatLabel: `${codecLabel} · ${kbps} kbps`,
        bitrateKbps: kbps,
        mimeType: stream.mimeType,
        availableLocalTrack: enrichedLocal
      });
      return { kind: 'ytmusic', stream, availableLocalTrack: enrichedLocal };
    };

    if (primary === 'local') {
      const localTarget = useLocalTarget();
      if (localTarget) return localTarget;
      if (explicit === 'local' && !settings.autoSourceSelect) {
        throw new Error('Bu şarkı için yerel dosya bulunamadı.');
      }
      return useYtTarget();
    }

    // primary === 'ytmusic'
    try {
      return await useYtTarget();
    } catch (err) {
      if (allowFallback || settings.autoSourceSelect) {
        const localFallback = useLocalTarget();
        if (localFallback) return localFallback;
      }
      throw err;
    }
  }

  private async getOrResolveYtStream(
    track: Track,
    forceRefresh: boolean
  ): Promise<ResolvedAudioStream> {
    if (!forceRefresh) {
      const cached = this.streamCache.get(track.canonicalId);
      if (cached && Date.now() < cached.expiresAtMs - 5 * 60 * 1000) {
        return cached;
      }
    }

    const videoId = await this.matcher.resolveVideoId(track);
    const { audioQuality, preferredAudioCodec } = this.store.getSettings();
    const stream = await this.ytMusic.resolveAudioStream(
      videoId,
      audioQuality,
      preferredAudioCodec
    );
    this.streamCache.set(track.canonicalId, stream);
    return stream;
  }

  private fetchUpstream(streamUrl: string, range?: string): Promise<Response> {
    const headers: Record<string, string> = {
      'User-Agent': 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)'
    };
    if (range) headers['Range'] = range;
    return fetch(streamUrl, { headers });
  }
}
