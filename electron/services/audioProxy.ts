import http from 'node:http';
import { Readable } from 'node:stream';
import type { ResolvedAudioStream } from '../types';
import type { LocalDataStore } from './store';
import type { MetadataMatchingEngine } from './matcher';
import type { YouTubeMusicService } from './ytmusic';

/**
 * Localhost HTTP audio proxy that resolves ASIO tracks lazily into fresh YouTube Music
 * audio streams, supports HTTP Range requests (seeking/scrubbing), and auto-refreshes
 * expired stream URLs on HTTP 403/410.
 */
export class LocalAudioProxy {
  private server: http.Server | null = null;
  private port = 0;
  private readonly streamCache = new Map<string, ResolvedAudioStream>();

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

  getStreamUrl(canonicalId: string): string {
    return `http://127.0.0.1:${this.port}/stream?id=${encodeURIComponent(canonicalId)}`;
  }

  invalidate(canonicalId: string): void {
    this.streamCache.delete(canonicalId);
  }

  clearCache(): number {
    const count = this.streamCache.size;
    this.streamCache.clear();
    return count;
  }

  close(): void {
    this.server?.close();
    this.server = null;
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    try {
      const url = new URL(req.url ?? '/', `http://127.0.0.1:${this.port}`);
      if (url.pathname !== '/stream') {
        res.writeHead(404);
        res.end();
        return;
      }

      const canonicalId = url.searchParams.get('id');
      if (!canonicalId) {
        res.writeHead(400);
        res.end('Missing track id');
        return;
      }

      let resolved = await this.getOrResolveStream(canonicalId, false);
      let upstream = await this.fetchUpstream(resolved.streamUrl, req.headers.range);

      // Auto-refresh expired/forbidden stream URL once
      if (upstream.status === 403 || upstream.status === 410) {
        resolved = await this.getOrResolveStream(canonicalId, true);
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

      const nodeStream = Readable.fromWeb(upstream.body as unknown as import('node:stream/web').ReadableStream);
      req.on('close', () => nodeStream.destroy());
      nodeStream.pipe(res);
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(err instanceof Error ? err.message : 'Stream proxy error');
      }
    }
  }

  private async getOrResolveStream(
    canonicalId: string,
    forceRefresh: boolean
  ): Promise<ResolvedAudioStream> {
    if (!forceRefresh) {
      const cached = this.streamCache.get(canonicalId);
      if (cached && Date.now() < cached.expiresAtMs - 5 * 60 * 1000) {
        return cached;
      }
    }

    const track = this.store.getTrack(canonicalId);
    if (!track) {
      throw new Error(`Parça yerel önbellekte bulunamadı: ${canonicalId}`);
    }

    const videoId = await this.matcher.resolveVideoId(track);
    const { audioQuality, preferredAudioCodec } = this.store.getSettings();
    const stream = await this.ytMusic.resolveAudioStream(
      videoId,
      audioQuality,
      preferredAudioCodec
    );
    this.streamCache.set(canonicalId, stream);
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
