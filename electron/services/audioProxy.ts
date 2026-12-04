import { t } from '../i18n';
import fs from 'node:fs';
import http from 'node:http';
import { effectiveTrackPin, resolveRequestedSource } from '../playbackRules';
import type { LibrarySnapshot, PlaybackStreamInfo, ResolvedAudioStream, Track } from '../types';
import {
  extractLocalArtwork,
  formatLocalQualityLabel,
  getAudioMimeType,
  type ExtractedArtwork
} from './localMusic';
import type { MetadataMatchingEngine } from './matcher';
import { isPairedStreamUrl, isPeerStreamUrl, type LocalDataStore } from './store';
import { electronFetch } from './youtubePoToken';
import type { YouTubeMusicService } from './ytmusic';

const STREAM_CHUNK_BYTES = 512 * 1024;
const MAX_PROGRESSIVE_BUFFERS = 1;
const DEFAULT_STREAM_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';

interface ProgressiveBuffer {
  key: string;
  mimeType: string;
  bitrateBps: number;
  expectedTotal?: number;
  chunks: Buffer[];
  receivedBytes: number;
  done: boolean;
  error: Error | null;
  waiters: Set<() => void>;
  abort: () => Promise<void>;
}

type ResolvedTarget =
  | { kind: 'local'; localTrack: Track; filePath: string }
  | { kind: 'sabr'; buffer: ProgressiveBuffer; availableLocalTrack?: Track }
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
  private readonly sabrBuffers = new Map<string, ProgressiveBuffer>();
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

  /** via: forces the source for this request only; it does not save a per-song preference. */
  getStreamUrl(canonicalId: string, via?: 'ytmusic'): string {
    const suffix = via === 'ytmusic' ? '&via=ytmusic' : '';
    return `http://127.0.0.1:${this.port}/stream?id=${encodeURIComponent(canonicalId)}${suffix}`;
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
    const requested = resolveRequestedSource(
      stored,
      settings,
      this.store.isSessionPinned(stored.canonicalId)
    );
    const effectivePref = requested === 'auto' ? 'local' : requested;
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
    const buf = this.sabrBuffers.get(canonicalId);
    if (buf) {
      this.sabrBuffers.delete(canonicalId);
      void buf.abort().catch(() => {});
    }
  }

  clearCache(): number {
    const count = this.streamCache.size + this.sabrBuffers.size;
    this.streamCache.clear();
    for (const buf of this.sabrBuffers.values()) {
      void buf.abort().catch(() => {});
    }
    this.sabrBuffers.clear();
    this.streamInfoCache.clear();
    this.artworkCache.clear();
    return count;
  }

  close(): void {
    for (const buf of this.sabrBuffers.values()) {
      void buf.abort().catch(() => {});
    }
    this.sabrBuffers.clear();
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

      const via = url.searchParams.get('via') === 'ytmusic' ? 'ytmusic' : undefined;
      const target = await this.resolvePlaybackTarget(canonicalId, false, via);
      if (target.kind === 'local') {
        this.serveLocalFile(target.filePath, req, res);
        return;
      }
      if (target.kind === 'sabr') {
        await this.serveProgressiveBuffer(target.buffer, req, res);
        return;
      }

      let resolved = target.stream;
      await this.streamYoutubeInChunks(canonicalId, via, resolved, req, res);
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(err instanceof Error ? err.message : 'Stream proxy error');
      } else {
        res.end();
      }
    }
  }

  private async streamYoutubeInChunks(
    canonicalId: string,
    via: 'ytmusic' | undefined,
    initialStream: ResolvedAudioStream,
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): Promise<void> {
    let resolved = initialStream;
    let total = resolved.contentLength && resolved.contentLength > 0 ? resolved.contentLength : 0;

    const rangeMatch = /^bytes=(\d*)-(\d*)$/i.exec(req.headers.range ?? '');
    const reqStart = rangeMatch?.[1] ? Number.parseInt(rangeMatch[1], 10) : 0;
    let reqEnd = rangeMatch?.[2] ? Number.parseInt(rangeMatch[2], 10) : total > 0 ? total - 1 : 0;

    let closed = false;
    const abortCtrl = new AbortController();
    req.on('close', () => {
      closed = true;
      abortCtrl.abort();
    });

    const firstEnd = total > 0 ? Math.min(reqStart + STREAM_CHUNK_BYTES - 1, reqEnd) : reqStart + STREAM_CHUNK_BYTES - 1;
    let firstResp = await this.fetchUpstream(
      resolved.streamUrl,
      `bytes=${reqStart}-${firstEnd}`,
      resolved.userAgent,
      abortCtrl.signal
    );

    if (firstResp.status === 403 || firstResp.status === 410) {
      this.ytMusic.invalidateStreamSession?.();
      this.invalidate(canonicalId);
      const refreshed = await this.resolvePlaybackTarget(canonicalId, true, via);
      if (refreshed.kind === 'local') {
        this.serveLocalFile(refreshed.filePath, req, res);
        return;
      }
      if (refreshed.kind === 'sabr') {
        await this.serveProgressiveBuffer(refreshed.buffer, req, res);
        return;
      }
      resolved = refreshed.stream;
      total = resolved.contentLength && resolved.contentLength > 0 ? resolved.contentLength : total;
      reqEnd = rangeMatch?.[2] ? Number.parseInt(rangeMatch[2], 10) : total > 0 ? total - 1 : 0;
      const retryEnd = total > 0 ? Math.min(reqStart + STREAM_CHUNK_BYTES - 1, reqEnd) : reqStart + STREAM_CHUNK_BYTES - 1;
      firstResp = await this.fetchUpstream(
        resolved.streamUrl,
        `bytes=${reqStart}-${retryEnd}`,
        resolved.userAgent,
        abortCtrl.signal
      );
    }

    if (!firstResp.ok && firstResp.status !== 206) {
      res.writeHead(firstResp.status);
      res.end(`Upstream error ${firstResp.status}`);
      return;
    }

    if (total <= 0) {
      const cr = firstResp.headers.get('content-range');
      const crMatch = /\/(\d+)$/.exec(cr ?? '');
      if (crMatch) {
        total = Number.parseInt(crMatch[1], 10);
      }
    }
    if (total <= 0) {
      const buf = Buffer.from(await firstResp.arrayBuffer());
      res.writeHead(200, {
        'Content-Type': firstResp.headers.get('content-type') ?? resolved.mimeType,
        'Content-Length': String(buf.length),
        'Accept-Ranges': 'bytes',
      });
      res.end(buf);
      return;
    }

    const finalEnd = Math.min(reqEnd > 0 ? reqEnd : total - 1, total - 1);
    if (reqStart >= total || reqStart > finalEnd) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      res.end();
      return;
    }

    res.writeHead(206, {
      'Content-Type': firstResp.headers.get('content-type') ?? resolved.mimeType,
      'Content-Range': `bytes ${reqStart}-${finalEnd}/${total}`,
      'Content-Length': String(finalEnd - reqStart + 1),
      'Accept-Ranges': 'bytes',
    });

    const firstBuf = Buffer.from(await firstResp.arrayBuffer());
    if (closed || res.writableEnded) return;
    res.write(firstBuf);

    let offset = reqStart + firstBuf.length;
    while (offset <= finalEnd && !closed && !res.writableEnded) {
      const chunkEnd = Math.min(offset + STREAM_CHUNK_BYTES - 1, finalEnd);
      const chunkResp = await this.fetchUpstream(
        resolved.streamUrl,
        `bytes=${offset}-${chunkEnd}`,
        resolved.userAgent,
        abortCtrl.signal
      );
      if (!chunkResp.ok && chunkResp.status !== 206) {
        throw new Error(`Upstream chunk error ${chunkResp.status}`);
      }
      const chunkBuf = Buffer.from(await chunkResp.arrayBuffer());
      if (closed || res.writableEnded || chunkBuf.length === 0) break;
      res.write(chunkBuf);
      offset += chunkBuf.length;
    }
    if (!res.writableEnded) res.end();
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
      if (this.artworkCache.size >= 15) {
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
        });
        const fileStream = fs.createReadStream(filePath, { start, end });
        fileStream.on('error', () => res.destroy());
        req.on('close', () => fileStream.destroy());
        fileStream.pipe(res);
        return;
      }
    }

    res.writeHead(200, {
      'Accept-Ranges': 'bytes',
      'Content-Length': String(total),
      'Content-Type': mimeType,
    });
    const fileStream = fs.createReadStream(filePath);
    fileStream.on('error', () => res.destroy());
    req.on('close', () => fileStream.destroy());
    fileStream.pipe(res);
  }

  private async resolvePlaybackTarget(
    canonicalId: string,
    forceRefresh: boolean,
    via?: 'ytmusic'
  ): Promise<ResolvedTarget> {
    const track = this.store.getTrack(canonicalId);
    if (!track) {
      throw new Error(t('Track not found in the local cache: {0}', canonicalId));
    }

    const settings = this.store.getSettings();
    const localMatch = this.store.findMatchingLocalTrack(track);
    const enrichedLocal = localMatch ? this.enrichTrack(localMatch) : undefined;
    const explicit =
      via ?? effectiveTrackPin(track, settings, this.store.isSessionPinned(canonicalId));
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
      const existingSabr = !forceRefresh ? this.sabrBuffers.get(canonicalId) : undefined;
      if (existingSabr && !existingSabr.error) {
        this.touchSabrBuffer(canonicalId, existingSabr);
        return { kind: 'sabr', buffer: existingSabr, availableLocalTrack: enrichedLocal };
      }

      if (typeof this.ytMusic.openAudioSabrStream === 'function') {
        const videoId = await this.matcher.resolveVideoId(track);
        const { audioQuality, preferredAudioCodec } = this.store.getSettings();
        const sabr = await this.ytMusic
          .openAudioSabrStream(videoId, audioQuality, preferredAudioCodec)
          .catch(() => null);
        if (sabr) {
          const buffer = this.startProgressiveBuffer(canonicalId, sabr);
          const codecLabel = sabr.mimeType.includes('mp4') ? 'AAC' : 'Opus';
          const kbps = Math.max(32, Math.round(sabr.bitrateBps / 1000));
          this.streamInfoCache.set(canonicalId, {
            canonicalId,
            activeSource: 'ytmusic',
            formatLabel: `${codecLabel} · ${kbps} kbps`,
            bitrateKbps: kbps,
            mimeType: sabr.mimeType,
            availableLocalTrack: enrichedLocal
          });
          return { kind: 'sabr', buffer, availableLocalTrack: enrichedLocal };
        }
      }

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
      // Addresses saved by older versions follow the same rule.
      if (isPairedStreamUrl(track.remoteStreamUrl, this.store.getPairedDevices())) {
        this.streamInfoCache.set(canonicalId, {
          canonicalId,
          activeSource: 'remote',
          formatLabel: track.localFormat ?? t('LAN stream'),
          bitrateKbps: track.localBitrateKbps,
          mimeType: 'audio/mpeg',
          availableLocalTrack: enrichedLocal
        });
        return {
          kind: 'ytmusic',
          stream: {
            videoId: track.ytVideoId ?? track.canonicalId,
            streamUrl: track.remoteStreamUrl,
            mimeType: 'audio/mpeg',
            bitrateBps: (track.localBitrateKbps ?? 320) * 1000,
            expiresAtMs: Date.now() + 3_600_000
          },
          availableLocalTrack: enrichedLocal
        };
      }
      if (explicit === 'local' && !settings.autoSourceSelect) {
        throw new Error(t('No local file was found for this song.'));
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

  private touchSabrBuffer(key: string, buf: ProgressiveBuffer): void {
    this.sabrBuffers.delete(key);
    this.sabrBuffers.set(key, buf);
  }

  private startProgressiveBuffer(
    key: string,
    sabr: {
      mimeType: string;
      bitrateBps: number;
      contentLength?: number;
      audioStream: ReadableStream<ArrayBufferView<ArrayBufferLike>>;
      abort: () => Promise<void>;
    }
  ): ProgressiveBuffer {
    const old = this.sabrBuffers.get(key);
    if (old) {
      this.sabrBuffers.delete(key);
      void old.abort().catch(() => {});
    }
    while (this.sabrBuffers.size >= MAX_PROGRESSIVE_BUFFERS) {
      const oldestKey = this.sabrBuffers.keys().next().value;
      if (!oldestKey) break;
      const oldest = this.sabrBuffers.get(oldestKey);
      this.sabrBuffers.delete(oldestKey);
      if (oldest) void oldest.abort().catch(() => {});
    }

    const buf: ProgressiveBuffer = {
      key,
      mimeType: sabr.mimeType,
      bitrateBps: sabr.bitrateBps,
      expectedTotal: sabr.contentLength && sabr.contentLength > 0 ? sabr.contentLength : undefined,
      chunks: [],
      receivedBytes: 0,
      done: false,
      error: null,
      waiters: new Set(),
      abort: sabr.abort
    };
    this.sabrBuffers.set(key, buf);

    const notify = () => {
      for (const w of buf.waiters) w();
      buf.waiters.clear();
    };

    const reader = sabr.audioStream.getReader();
    void (async () => {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            buf.done = true;
            notify();
            break;
          }
          if (value && value.byteLength > 0) {
            const nodeBuf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
            buf.chunks.push(nodeBuf);
            buf.receivedBytes += nodeBuf.length;
            notify();
          }
        }
      } catch (err) {
        buf.error = err instanceof Error ? err : new Error(String(err));
        buf.done = true;
        notify();
      }
    })();

    return buf;
  }

  private waitForBufferProgress(buf: ProgressiveBuffer): Promise<void> {
    if (buf.done || buf.error) return Promise.resolve();
    return new Promise((resolve) => {
      const wake = () => {
        buf.waiters.delete(wake);
        resolve();
      };
      buf.waiters.add(wake);
    });
  }

  private sliceBuffer(buf: ProgressiveBuffer, start: number, maxLen: number): Buffer {
    let cursor = 0;
    const parts: Buffer[] = [];
    let remaining = maxLen;
    for (const chunk of buf.chunks) {
      const chunkEnd = cursor + chunk.length;
      if (chunkEnd > start && remaining > 0) {
        const localStart = Math.max(0, start - cursor);
        const take = Math.min(chunk.length - localStart, remaining);
        parts.push(chunk.subarray(localStart, localStart + take));
        remaining -= take;
      }
      cursor = chunkEnd;
      if (remaining <= 0) break;
    }
    return parts.length === 1 ? parts[0] : Buffer.concat(parts);
  }

  private async serveProgressiveBuffer(
    buf: ProgressiveBuffer,
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): Promise<void> {
    let closed = false;
    req.on('close', () => {
      closed = true;
    });

    const rangeMatch = /^bytes=(\d*)-(\d*)$/i.exec(req.headers.range ?? '');
    const reqStart = rangeMatch?.[1] ? Number.parseInt(rangeMatch[1], 10) : 0;

    // Start streaming as soon as the first chunk arrives, without waiting for the full song (~100–300 ms).
    if (!buf.done && reqStart === 0) {
      while (buf.receivedBytes === 0 && !buf.done && !closed) {
        await this.waitForBufferProgress(buf);
      }
      if (closed) return;
      if (buf.error && buf.receivedBytes === 0) {
        res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(buf.error.message);
        return;
      }

      if (!buf.done) {
        res.writeHead(200, {
          'Content-Type': buf.mimeType,
          'Accept-Ranges': 'bytes',
        });

        let offset = 0;
        while (!closed && !res.writableEnded) {
          if (buf.receivedBytes > offset) {
            const avail = buf.receivedBytes - offset;
            const slice = this.sliceBuffer(buf, offset, avail);
            if (slice.length > 0) {
              res.write(slice);
              offset += slice.length;
              continue;
            }
          }
          if (buf.done) break;
          await this.waitForBufferProgress(buf);
        }
        if (!res.writableEnded) res.end();
        return;
      }
    }

    // Cached or seek (Range > 0) requests return 206 with the exact total size.
    while (!buf.done && !closed) {
      await this.waitForBufferProgress(buf);
    }
    if (closed) return;
    if (buf.error && buf.receivedBytes === 0) {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(buf.error.message);
      return;
    }

    const total = buf.receivedBytes;
    const reqEnd = rangeMatch?.[2] ? Number.parseInt(rangeMatch[2], 10) : total - 1;
    const finalEnd = Math.min(reqEnd >= reqStart ? reqEnd : total - 1, total - 1);

    if (total <= 0 || reqStart >= total || reqStart > finalEnd) {
      res.writeHead(416, { 'Content-Range': `bytes */${Math.max(0, total)}` });
      res.end();
      return;
    }

    res.writeHead(req.headers.range ? 206 : 200, {
      ...(req.headers.range ? { 'Content-Range': `bytes ${reqStart}-${finalEnd}/${total}` } : {}),
      'Content-Length': String(finalEnd - reqStart + 1),
      'Accept-Ranges': 'bytes',
      'Content-Type': buf.mimeType,
    });

    let offset = reqStart;
    while (offset <= finalEnd && !closed && !res.writableEnded) {
      if (buf.receivedBytes > offset) {
        const avail = Math.min(buf.receivedBytes - offset, finalEnd - offset + 1);
        const slice = this.sliceBuffer(buf, offset, avail);
        if (slice.length > 0) {
          res.write(slice);
          offset += slice.length;
          continue;
        }
      }
      if (buf.done) break;
      await this.waitForBufferProgress(buf);
    }
    if (!res.writableEnded) res.end();
  }

  private fetchUpstream(
    streamUrl: string,
    range?: string,
    userAgent = DEFAULT_STREAM_UA,
    signal?: AbortSignal
  ): Promise<Response> {
    const headers: Record<string, string> = {
      'User-Agent': userAgent
    };
    if (range) headers['Range'] = range;
    // A peer must not redirect the request elsewhere or receive this app's cookies
    const peerOnly = isPeerStreamUrl(streamUrl) ? ({ redirect: 'error', credentials: 'omit' } as const) : {};
    return electronFetch(streamUrl, { headers, signal, ...peerOnly });
  }
}
