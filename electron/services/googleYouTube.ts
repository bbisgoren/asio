import crypto from 'node:crypto';
import http from 'node:http';
import { shell } from 'electron';
import type { Playlist, Track } from '../types';
import type { LocalDataStore } from './store';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const API_BASE = 'https://www.googleapis.com/youtube/v3';
export const YOUTUBE_READONLY_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';

const LOGIN_TIMEOUT_MS = 3 * 60_000;
const MAX_PLAYLISTS = 50;
const MAX_ITEMS_PER_LIST = 500;
const MUSIC_CATEGORY_ID = '10';

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface ApiPage<T> {
  items?: T[];
  nextPageToken?: string;
}

interface Snippet {
  title?: string;
  channelTitle?: string;
  videoOwnerChannelTitle?: string;
  categoryId?: string;
  thumbnails?: Record<string, { url?: string } | undefined>;
  resourceId?: { videoId?: string };
}

export interface VideoResource {
  id: string;
  snippet?: Snippet;
  contentDetails?: { duration?: string };
}

const base64Url = (buf: Buffer) => buf.toString('base64url');

/** ISO 8601 süresi (PT1H2M3S) -> milisaniye */
export function parseIsoDurationMs(value = ''): number {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value);
  if (!m) return 0;
  const [d, h, min, s] = m.slice(1).map((v) => Number(v ?? 0));
  return (((d * 24 + h) * 60 + min) * 60 + s) * 1000;
}

export function mapVideo(video: VideoResource): Track {
  const sn = video.snippet ?? {};
  const channel = sn.channelTitle ?? 'Bilinmeyen Sanatçı';
  const artist = channel.replace(/\s+-\s+Topic$/, '');
  const thumbs = sn.thumbnails ?? {};
  return {
    canonicalId: `yt:${video.id}`,
    title: sn.title ?? 'YouTube videosu',
    artists: [{ id: `yt_artist:${artist}`, name: artist }],
    durationMs: parseIsoDurationMs(video.contentDetails?.duration),
    artworkUrl: (thumbs.medium ?? thumbs.high ?? thumbs.default)?.url,
    ytVideoId: video.id,
    isOfficialTopicChannel: artist !== channel
  };
}

/**
 * Google'ın masaüstü uygulamaları için resmi OAuth akışı: giriş kullanıcının kendi
 * tarayıcısında yapılır, yanıt 127.0.0.1'e döner (PKCE). ASIO parolayı veya çerezleri
 * görmez; yalnızca YouTube okuma izni alır.
 */
export class GoogleYouTubeAccount {
  private server: http.Server | null = null;

  constructor(
    private readonly store: LocalDataStore | undefined,
    private readonly openExternal: (url: string) => Promise<unknown> = (url) =>
      shell.openExternal(url)
  ) {}

  hasClient(): boolean {
    const s = this.store?.getSecrets();
    return Boolean(s?.googleClientId && s?.googleClientSecret);
  }

  isConnected(): boolean {
    return Boolean(this.store?.getSecrets().googleRefreshToken);
  }

  async connect(clientIdInput?: string, clientSecretInput?: string): Promise<void> {
    if (!this.store) throw new Error('Veri deposu yok.');
    const saved = this.store.getSecrets();
    const clientId = clientIdInput?.trim() || saved.googleClientId;
    const clientSecret = clientSecretInput?.trim() || saved.googleClientSecret;
    if (!clientId || !clientSecret) {
      throw new Error('Google OAuth istemci kimliği ve istemci gizli anahtarı gerekli.');
    }
    if (!clientId.endsWith('.apps.googleusercontent.com')) {
      throw new Error('İstemci kimliği ".apps.googleusercontent.com" ile bitmeli.');
    }

    const verifier = base64Url(crypto.randomBytes(64));
    const state = base64Url(crypto.randomBytes(24));
    const { code, redirectUri } = await this.waitForCode(state, (redirect) => {
      const url = new URL(AUTH_URL);
      url.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirect,
        response_type: 'code',
        scope: YOUTUBE_READONLY_SCOPE,
        code_challenge: base64Url(crypto.createHash('sha256').update(verifier).digest()),
        code_challenge_method: 'S256',
        state,
        access_type: 'offline',
        prompt: 'consent'
      }).toString();
      return url.toString();
    });

    const token = await this.requestToken({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      code_verifier: verifier,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri
    });
    if (!token.access_token || !token.refresh_token) {
      throw new Error('Google kalıcı erişim anahtarı döndürmedi.');
    }
    if (token.scope && !token.scope.split(' ').includes(YOUTUBE_READONLY_SCOPE)) {
      throw new Error('YouTube okuma izni verilmedi. Tekrar bağlanıp izin kutusunu işaretle.');
    }

    this.store.updateSecrets({
      googleClientId: clientId,
      googleClientSecret: clientSecret,
      googleAccessToken: token.access_token,
      googleRefreshToken: token.refresh_token,
      googleExpiresAt: Date.now() + (token.expires_in ?? 3600) * 1000
    });

    const name = await this.fetchChannelName().catch(() => undefined);
    this.store.updateSecrets({ ytMusicAccountName: name ?? 'YouTube' });
  }

  async revoke(): Promise<void> {
    const token = this.store?.getSecrets().googleRefreshToken;
    if (!token) return;
    await fetch(REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token })
    }).catch(() => {});
  }

  private waitForCode(
    expectedState: string,
    buildAuthUrl: (redirectUri: string) => string
  ): Promise<{ code: string; redirectUri: string }> {
    this.server?.close();
    return new Promise((resolve, reject) => {
      let redirectUri = '';
      const server = http.createServer((req, res) => {
        const url = new URL(req.url ?? '/', redirectUri || 'http://127.0.0.1');
        // state eşleşmeyen istekler (favicon, başka süreçler) akışı etkilemez
        if (url.searchParams.get('state') !== expectedState) {
          res.writeHead(404, { Connection: 'close' });
          res.end();
          return;
        }
        const code = url.searchParams.get('code');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
        res.end(
          `<!doctype html><meta charset="utf-8"><body style="background:#000;color:#fff;font-family:sans-serif;text-align:center;padding-top:30vh"><h2>ASIO</h2><p>${
            code ? 'İzin alındı.' : 'İzin verilmedi.'
          } Bu sekmeyi kapatıp ASIO'ya dönebilirsin.</p>`
        );
        finish();
        if (code) resolve({ code, redirectUri });
        else reject(new Error(`Google izni verilmedi: ${url.searchParams.get('error') ?? '?'}`));
      });
      const timer = setTimeout(() => {
        finish();
        reject(new Error('Google girişi zaman aşımına uğradı.'));
      }, LOGIN_TIMEOUT_MS);
      const finish = () => {
        clearTimeout(timer);
        server.close();
        if (this.server === server) this.server = null;
      };
      server.on('error', (err) => {
        finish();
        reject(err);
      });
      this.server = server;
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        redirectUri = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
        void this.openExternal(buildAuthUrl(redirectUri)).catch((err) => {
          finish();
          reject(err);
        });
      });
    });
  }

  private async requestToken(params: Record<string, string>): Promise<TokenResponse> {
    const resp = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params)
    });
    const data = (await resp.json().catch(() => ({}))) as TokenResponse;
    if (!resp.ok) {
      throw new Error(
        `Google token hatası: ${data.error ?? `HTTP ${resp.status}`}${
          data.error_description ? ` (${data.error_description})` : ''
        }`
      );
    }
    return data;
  }

  private async getAccessToken(forceRefresh = false): Promise<string> {
    const s = this.store?.getSecrets();
    if (!s?.googleRefreshToken || !s.googleClientId || !s.googleClientSecret) {
      throw new Error('YouTube hesabı bağlı değil.');
    }
    if (!forceRefresh && s.googleAccessToken && Date.now() < (s.googleExpiresAt ?? 0) - 60_000) {
      return s.googleAccessToken;
    }
    try {
      const token = await this.requestToken({
        client_id: s.googleClientId,
        client_secret: s.googleClientSecret,
        refresh_token: s.googleRefreshToken,
        grant_type: 'refresh_token'
      });
      if (!token.access_token) throw new Error('Google erişim anahtarı döndürmedi.');
      this.store!.updateSecrets({
        googleAccessToken: token.access_token,
        googleExpiresAt: Date.now() + (token.expires_in ?? 3600) * 1000
      });
      return token.access_token;
    } catch (err) {
      // İzin iptal edilmiş veya süresi dolmuş: bağlantı kesik gösterilir
      if (err instanceof Error && err.message.includes('invalid_grant')) {
        this.store!.clearYouTubeMusicTokens();
      }
      throw err;
    }
  }

  private async api<T>(
    resource: string,
    query: Record<string, string>,
    retried = false
  ): Promise<T> {
    const token = await this.getAccessToken(retried);
    const resp = await fetch(`${API_BASE}/${resource}?${new URLSearchParams(query)}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (resp.status === 401 && !retried) return this.api<T>(resource, query, true);
    if (!resp.ok) {
      const body = (await resp.json().catch(() => ({}))) as {
        error?: { message?: string; errors?: Array<{ reason?: string }> };
      };
      throw new Error(
        `YouTube Data API HTTP ${resp.status}: ${
          body.error?.errors?.[0]?.reason ?? body.error?.message ?? ''
        }`
      );
    }
    return (await resp.json()) as T;
  }

  private async listAll<T>(
    resource: string,
    query: Record<string, string>,
    limit: number
  ): Promise<T[]> {
    const out: T[] = [];
    let pageToken = '';
    do {
      const page = await this.api<ApiPage<T>>(resource, {
        ...query,
        maxResults: '50',
        ...(pageToken ? { pageToken } : {})
      });
      out.push(...(page.items ?? []));
      pageToken = page.nextPageToken ?? '';
    } while (pageToken && out.length < limit);
    return out.slice(0, limit);
  }

  private async fetchChannelName(): Promise<string | undefined> {
    const res = await this.api<ApiPage<{ snippet?: Snippet }>>('channels', {
      part: 'snippet',
      mine: 'true'
    });
    return res.items?.[0]?.snippet?.title;
  }

  /** Beğenilen videolardan yalnızca "Müzik" kategorisindekiler. */
  async fetchLikedMusic(): Promise<Track[]> {
    const videos = await this.listAll<VideoResource>(
      'videos',
      { part: 'snippet,contentDetails', myRating: 'like' },
      MAX_ITEMS_PER_LIST
    );
    return videos.filter((v) => v.snippet?.categoryId === MUSIC_CATEGORY_ID).map(mapVideo);
  }

  async fetchPlaylists(): Promise<Playlist[]> {
    const lists = await this.listAll<{ id: string; snippet?: Snippet }>(
      'playlists',
      { part: 'snippet', mine: 'true' },
      MAX_PLAYLISTS
    );
    const result: Playlist[] = [];
    for (const list of lists) {
      const items = await this.listAll<{ snippet?: Snippet }>(
        'playlistItems',
        { part: 'snippet', playlistId: list.id },
        MAX_ITEMS_PER_LIST
      );
      const ids = items.map((i) => i.snippet?.resourceId?.videoId).filter((v): v is string => !!v);
      // Süre ve kanal adı yalnızca videos.list'te var; silinmiş/gizli videolar dönmez
      const tracks: Track[] = [];
      for (let i = 0; i < ids.length; i += 50) {
        const page = await this.api<ApiPage<VideoResource>>('videos', {
          part: 'snippet,contentDetails',
          id: ids.slice(i, i + 50).join(',')
        });
        tracks.push(...(page.items ?? []).map(mapVideo));
      }
      if (tracks.length === 0) continue;
      const title = list.snippet?.title ?? 'YouTube Listesi';
      result.push({
        id: `ytm:${list.id}`,
        title,
        artworkUrl: tracks[0]?.artworkUrl,
        source: 'YOUTUBE_MUSIC',
        remoteId: list.id,
        trackCount: tracks.length,
        tracks,
        lastSyncedAt: Date.now()
      });
    }
    return result;
  }
}
