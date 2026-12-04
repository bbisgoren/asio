import { t } from '../i18n';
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

/** Converts an ISO 8601 duration (PT1H2M3S) to milliseconds. */
export function parseIsoDurationMs(value = ''): number {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value);
  if (!m) return 0;
  const [d, h, min, s] = m.slice(1).map((v) => Number(v ?? 0));
  return (((d * 24 + h) * 60 + min) * 60 + s) * 1000;
}

export function mapVideo(video: VideoResource): Track {
  const sn = video.snippet ?? {};
  const channel = sn.channelTitle ?? t('Unknown artist');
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
 * Official OAuth flow for Google desktop apps: the user signs in in their own
 * browser and the response returns to 127.0.0.1 (PKCE). ASIO never sees the password
 * or cookies; it only receives read access to YouTube.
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
    if (!this.store) throw new Error(t('Data store is unavailable.'));
    const saved = this.store.getSecrets();
    const clientId = clientIdInput?.trim() || saved.googleClientId;
    const clientSecret = clientSecretInput?.trim() || saved.googleClientSecret;
    if (!clientId || !clientSecret) {
      throw new Error(t('Google OAuth client ID and client secret are required.'));
    }
    if (!clientId.endsWith('.apps.googleusercontent.com')) {
      throw new Error(t('The client ID must end with ".apps.googleusercontent.com".'));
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
      throw new Error(t('Google did not return a refresh token.'));
    }
    if (token.scope && !token.scope.split(' ').includes(YOUTUBE_READONLY_SCOPE)) {
      throw new Error(t('YouTube read access was not granted. Reconnect and check the permission box.'));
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
        let url: URL;
        try {
          url = new URL(req.url ?? '/', redirectUri || 'http://127.0.0.1');
        } catch {
          res.writeHead(400, { Connection: 'close' });
          res.end();
          return;
        }
        // Ignore requests with a mismatched state (such as favicons or other processes).
        if (url.searchParams.get('state') !== expectedState) {
          res.writeHead(404, { Connection: 'close' });
          res.end();
          return;
        }
        const code = url.searchParams.get('code');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
        res.end(
          t('<!doctype html><meta charset="utf-8"><body style="background:#000;color:#fff;font-family:sans-serif;text-align:center;padding-top:30vh"><h2>ASIO</h2><p>{0} You can close this tab and return to ASIO.</p>', code ? t('Access granted.') : t('Access denied.'))
        );
        finish();
        if (code) resolve({ code, redirectUri });
        else reject(new Error(`Google izni verilmedi: ${url.searchParams.get('error') ?? '?'}`));
      });
      const timer = setTimeout(() => {
        finish();
        reject(new Error(t('Google sign-in timed out.')));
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
        t('Google token error: {0} {1}', data.error ?? `HTTP ${resp.status}`, data.error_description ? ` (${data.error_description})` : '')
      );
    }
    return data;
  }

  private async getAccessToken(forceRefresh = false): Promise<string> {
    const s = this.store?.getSecrets();
    if (!s?.googleRefreshToken || !s.googleClientId || !s.googleClientSecret) {
      throw new Error(t('YouTube account is not connected.'));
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
      if (!token.access_token) throw new Error(t('Google did not return an access token.'));
      this.store!.updateSecrets({
        googleAccessToken: token.access_token,
        googleExpiresAt: Date.now() + (token.expires_in ?? 3600) * 1000
      });
      return token.access_token;
    } catch (err) {
      // If access was revoked or expired, show the account as disconnected.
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

  /** Only videos in the "Music" category from liked videos. */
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
      // Duration and channel name are available only in videos.list; deleted or private videos are omitted.
      const tracks: Track[] = [];
      for (let i = 0; i < ids.length; i += 50) {
        const page = await this.api<ApiPage<VideoResource>>('videos', {
          part: 'snippet,contentDetails',
          id: ids.slice(i, i + 50).join(',')
        });
        tracks.push(...(page.items ?? []).map(mapVideo));
      }
      if (tracks.length === 0) continue;
      const title = list.snippet?.title ?? t('YouTube Playlist');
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
