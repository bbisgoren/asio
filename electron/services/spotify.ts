import crypto from 'node:crypto';
import http from 'node:http';
import { BrowserWindow, session, shell } from 'electron';
import type {
  Playlist,
  ShiftSourcePreview,
  SpotifyAuthState,
  SpotifyDevice,
  SpotifyPlaybackState,
  SpotifyPlayResult,
  Track
} from '../types';
import type { LocalDataStore } from './store';

const WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SPOTIFY_WEB_PARTITION = 'persist:asio-spotify';

const CALLBACK_PORT = 43821;
const REDIRECT_URI = `http://127.0.0.1:${CALLBACK_PORT}/callback`;
const SCOPES = [
  'streaming',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-library-read',
  'user-library-modify',
  'playlist-read-private',
  'playlist-read-collaborative',
  'playlist-modify-public',
  'playlist-modify-private',
  'user-read-recently-played',
  'user-top-read'
].join(' ');

function base64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export class SpotifyService {
  private refreshPromise: Promise<string | null> | null = null;
  private callbackServer: http.Server | null = null;

  constructor(private readonly store: LocalDataStore) {}

  getAuthState(): SpotifyAuthState {
    const s = this.store.getSecrets();
    return {
      isConnected: Boolean(s.spotifyAccessToken),
      clientId: s.spotifyClientId ?? '',
      displayName: s.spotifyDisplayName,
      userId: s.spotifyUserId,
      avatarUrl: s.spotifyAvatarUrl,
      product: s.spotifyProduct,
      isPremium: s.spotifyProduct === 'premium'
    };
  }

  setClientId(clientId: string): SpotifyAuthState {
    this.store.updateSecrets({ spotifyClientId: clientId.trim() });
    return this.getAuthState();
  }

  disconnect(): SpotifyAuthState {
    this.store.clearSpotifyTokens();
    try {
      const ses = session.fromPartition(SPOTIFY_WEB_PARTITION);
      void ses.clearStorageData({ storages: ['cookies', 'localstorage'] }).catch(() => {});
    } catch {
      // Ignore outside Electron runtime
    }
    return this.getAuthState();
  }

  /**
   * Opens an embedded Spotify login window so end-users can sign in with 1 click
   * without creating a Spotify Developer Client ID.
   */
  async connectWithWebLogin(): Promise<SpotifyAuthState> {
    const ses = session.fromPartition(SPOTIFY_WEB_PARTITION);
    try {
      ses.setUserAgent(WEB_UA);
    } catch {
      // ignore outside Electron
    }

    return new Promise<SpotifyAuthState>((resolve, reject) => {
      let settled = false;
      let checking = false;
      let navigatingOpen = false;
      let capturedToken: string | null = null;

      const loginWin = new BrowserWindow({
        width: 520,
        height: 720,
        title: 'Spotify ile Giriş Yap — ASIO',
        backgroundColor: '#121212',
        autoHideMenuBar: true,
        webPreferences: {
          partition: SPOTIFY_WEB_PARTITION,
          contextIsolation: true,
          nodeIntegration: false
        }
      });

      const finish = (err: Error | null, state?: SpotifyAuthState) => {
        if (settled) return;
        settled = true;
        clearInterval(pollTimer);
        try {
          ses.webRequest.onBeforeSendHeaders(null);
        } catch {
          // ignore
        }
        if (!loginWin.isDestroyed()) {
          loginWin.close();
        }
        if (err) reject(err);
        else resolve(state!);
      };

      ses.webRequest.onBeforeSendHeaders(
        {
          urls: [
            'https://api.spotify.com/*',
            'https://api-partner.spotify.com/*',
            'https://spclient.wg.spotify.com/*'
          ]
        },
        (details, callback) => {
          const authHeader =
            details.requestHeaders['Authorization'] ?? details.requestHeaders['authorization'];
          if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
            const token = authHeader.slice('Bearer '.length).trim();
            if (token.length > 20) {
              capturedToken = token;
            }
          }
          callback({ requestHeaders: details.requestHeaders });
        }
      );

      const verifyAndComplete = async () => {
        if (settled || checking) return;
        checking = true;
        try {
          const cookies = await ses.cookies.get({ name: 'sp_dc' });
          const hasSessionCookie = cookies.some((c) => c.value && c.value.length > 10);
          if (!hasSessionCookie) return;

          const currentUrl = !loginWin.isDestroyed() ? loginWin.webContents.getURL() : '';
          if (currentUrl && !currentUrl.includes('open.spotify.com')) {
            if (!navigatingOpen && !loginWin.webContents.isLoading()) {
              navigatingOpen = true;
              void loginWin.loadURL('https://open.spotify.com/', { userAgent: WEB_UA }).finally(() => {
                navigatingOpen = false;
              });
            }
            return;
          }

          if (!capturedToken && !loginWin.isDestroyed() && currentUrl.includes('open.spotify.com')) {
            try {
              const extracted = await loginWin.webContents.executeJavaScript(
                "(() => { try { const el = document.getElementById('session'); if (el) { const d = JSON.parse(el.textContent || '{}'); if (d.accessToken) return d.accessToken; } return null; } catch { return null; } })()"
              );
              if (typeof extracted === 'string' && extracted.length > 20) {
                capturedToken = extracted;
              }
            } catch {
              // ignore DOM read failures during load
            }
          }

          if (!capturedToken) return;

          const token = capturedToken;
          const resp = await fetch('https://api.spotify.com/v1/me', {
            headers: { Authorization: `Bearer ${token}`, 'User-Agent': WEB_UA }
          });

          if (resp.status === 401) {
            capturedToken = null;
            return;
          }

          if (resp.ok) {
            const me = (await resp.json()) as {
              id?: string;
              display_name?: string;
              product?: string;
              images?: Array<{ url: string }>;
            };
            if (me?.id) {
              this.store.updateSecrets({
                spotifyAccessToken: token,
                spotifyExpiresAt: Date.now() + 50 * 60_000,
                spotifyUserId: me.id,
                spotifyDisplayName: me.display_name ?? me.id,
                spotifyAvatarUrl: me.images?.[0]?.url,
                spotifyAuthMethod: 'web',
                spotifyProduct: me.product ?? 'free'
              });
              finish(null, this.getAuthState());
              return;
            }
          }

          if (token.length > 40) {
            this.store.updateSecrets({
              spotifyAccessToken: token,
              spotifyExpiresAt: Date.now() + 50 * 60_000,
              spotifyDisplayName: 'Spotify Hesabı',
              spotifyAuthMethod: 'web'
            });
            finish(null, this.getAuthState());
          }
        } catch {
          // Keep polling until login completes
        } finally {
          checking = false;
        }
      };

      const pollTimer = setInterval(() => {
        void verifyAndComplete();
      }, 1000);

      loginWin.on('closed', () => {
        if (!settled) {
          finish(new Error('Spotify giriş penceresi kapatıldı.'));
        }
      });

      void loginWin.loadURL(
        'https://accounts.spotify.com/login?continue=https%3A%2F%2Fopen.spotify.com%2F',
        { userAgent: WEB_UA }
      );
    });
  }

  getRedirectUri(): string {
    return REDIRECT_URI;
  }

  /**
   * Starts a temporary localhost HTTP callback server and launches the system browser
   * for Spotify OAuth 2.0 PKCE authentication.
   */
  async connectWithPkce(clientIdInput?: string): Promise<SpotifyAuthState> {
    if (clientIdInput?.trim()) {
      this.store.updateSecrets({ spotifyClientId: clientIdInput.trim() });
    }
    const clientId = this.store.getSecrets().spotifyClientId;
    if (!clientId) {
      throw new Error('Lütfen önce Spotify Client ID değerini girin.');
    }

    const codeVerifier = base64Url(crypto.randomBytes(64));
    const codeChallenge = base64Url(crypto.createHash('sha256').update(codeVerifier).digest());
    const state = base64Url(crypto.randomBytes(16));

    const authUrl = new URL('https://accounts.spotify.com/authorize');
    authUrl.searchParams.set('client_id', clientId);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('redirect_uri', REDIRECT_URI);
    authUrl.searchParams.set('code_challenge_method', 'S256');
    authUrl.searchParams.set('code_challenge', codeChallenge);
    authUrl.searchParams.set('state', state);
    authUrl.searchParams.set('scope', SCOPES);

    const code = await this.waitForCallback(authUrl.toString(), state);
    await this.exchangeCode(clientId, code, codeVerifier);
    await this.fetchAndSaveProfile();
    return this.getAuthState();
  }

  private waitForCallback(authUrl: string, expectedState: string): Promise<string> {
    this.callbackServer?.close();

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        server.close();
        reject(new Error('Spotify giriş zaman aşımına uğradı.'));
      }, 180_000);

      const server = http.createServer((req, res) => {
        const url = new URL(req.url ?? '/', `http://127.0.0.1:${CALLBACK_PORT}`);
        if (url.pathname !== '/callback') {
          res.writeHead(404);
          res.end();
          return;
        }

        const error = url.searchParams.get('error');
        const code = url.searchParams.get('code');
        const state = url.searchParams.get('state');

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`
          <html><body style="background:#000;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">
            <div style="text-align:center">
              <h2 style="color:#1DB954">ASIO — Spotify Bağlandı</h2>
              <p style="color:#a1a1aa">Bu pencereyi kapatıp ASIO uygulamasına dönebilirsiniz.</p>
            </div>
          </body></html>
        `);

        clearTimeout(timeout);
        server.close();
        this.callbackServer = null;

        if (error) {
          reject(new Error(`Spotify reddetti: ${error}`));
        } else if (!code || state !== expectedState) {
          reject(new Error('Geçersiz OAuth yanıtı veya state uyuşmazlığı.'));
        } else {
          resolve(code);
        }
      });

      this.callbackServer = server;
      server.listen(CALLBACK_PORT, '127.0.0.1', () => {
        void shell.openExternal(authUrl);
      });
      server.on('error', (err) => {
        clearTimeout(timeout);
        reject(err);
      });
    });
  }

  private async exchangeCode(clientId: string, code: string, codeVerifier: string): Promise<void> {
    const body = new URLSearchParams({
      client_id: clientId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: codeVerifier
    });

    const resp = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    });

    if (!resp.ok) {
      throw new Error(`Token değişimi başarısız (HTTP ${resp.status})`);
    }
    const data = (await resp.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in: number;
    };

    this.store.updateSecrets({
      spotifyAccessToken: data.access_token,
      spotifyRefreshToken: data.refresh_token ?? this.store.getSecrets().spotifyRefreshToken,
      spotifyExpiresAt: Date.now() + data.expires_in * 1000,
      spotifyAuthMethod: 'pkce'
    });
  }

  private async getValidAccessToken(): Promise<string | null> {
    const s = this.store.getSecrets();
    if (!s.spotifyAccessToken) return null;
    if (s.spotifyExpiresAt && Date.now() < s.spotifyExpiresAt - 60_000) {
      return s.spotifyAccessToken;
    }
    return this.refreshAccessToken();
  }

  private async refreshWebSessionToken(): Promise<string | null> {
    try {
      const ses = session.fromPartition(SPOTIFY_WEB_PARTITION);
      ses.setUserAgent(WEB_UA);
      const cookies = await ses.cookies.get({ name: 'sp_dc' });
      if (!cookies.some((c) => c.value && c.value.length > 10)) return null;

      return await new Promise<string | null>((resolve) => {
        let settled = false;
        const win = new BrowserWindow({
          width: 400,
          height: 400,
          show: false,
          webPreferences: {
            partition: SPOTIFY_WEB_PARTITION,
            contextIsolation: true,
            nodeIntegration: false
          }
        });

        const done = (token: string | null) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          try {
            ses.webRequest.onBeforeSendHeaders(null);
          } catch {
            // ignore
          }
          if (!win.isDestroyed()) win.destroy();
          resolve(token);
        };

        const timeout = setTimeout(() => done(null), 15_000);

        ses.webRequest.onBeforeSendHeaders(
          {
            urls: [
              'https://api.spotify.com/*',
              'https://api-partner.spotify.com/*',
              'https://spclient.wg.spotify.com/*'
            ]
          },
          (details, callback) => {
            const authHeader =
              details.requestHeaders['Authorization'] ?? details.requestHeaders['authorization'];
            if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
              const token = authHeader.slice('Bearer '.length).trim();
              if (token.length > 20) {
                this.store.updateSecrets({
                  spotifyAccessToken: token,
                  spotifyExpiresAt: Date.now() + 50 * 60_000,
                  spotifyAuthMethod: 'web'
                });
                done(token);
              }
            }
            callback({ requestHeaders: details.requestHeaders });
          }
        );

        win.webContents.on('did-finish-load', () => {
          if (settled || win.isDestroyed()) return;
          void win.webContents
            .executeJavaScript(
              "(() => { try { const el = document.getElementById('session'); if (el) { const d = JSON.parse(el.textContent || '{}'); if (d.accessToken) return d.accessToken; } return null; } catch { return null; } })()"
            )
            .then((extracted) => {
              if (!settled && typeof extracted === 'string' && extracted.length > 20) {
                this.store.updateSecrets({
                  spotifyAccessToken: extracted,
                  spotifyExpiresAt: Date.now() + 50 * 60_000,
                  spotifyAuthMethod: 'web'
                });
                done(extracted);
              }
            })
            .catch(() => {});
        });

        win.on('closed', () => done(null));
        void win.loadURL('https://open.spotify.com/', { userAgent: WEB_UA }).catch(() => done(null));
      });
    } catch {
      return null;
    }
  }

  private async refreshAccessToken(): Promise<string | null> {
    if (this.refreshPromise) return this.refreshPromise;

    this.refreshPromise = (async () => {
      try {
        const s = this.store.getSecrets();
        if (s.spotifyRefreshToken && s.spotifyClientId) {
          const body = new URLSearchParams({
            client_id: s.spotifyClientId,
            grant_type: 'refresh_token',
            refresh_token: s.spotifyRefreshToken
          });

          const resp = await fetch('https://accounts.spotify.com/api/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body
          });
          if (!resp.ok) return null;

          const data = (await resp.json()) as {
            access_token: string;
            refresh_token?: string;
            expires_in: number;
          };
          this.store.updateSecrets({
            spotifyAccessToken: data.access_token,
            spotifyRefreshToken: data.refresh_token ?? s.spotifyRefreshToken,
            spotifyExpiresAt: Date.now() + data.expires_in * 1000
          });
          return data.access_token;
        }

        if (s.spotifyAuthMethod === 'web') {
          return await this.refreshWebSessionToken();
        }
        return null;
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  private async apiRequest<T>(
    endpoint: string,
    init: RequestInit = {},
    attempt = 0
  ): Promise<T | null> {
    const token = await this.getValidAccessToken();
    if (!token) throw new Error('Spotify hesabı bağlı değil.');

    const resp = await fetch(`https://api.spotify.com/v1${endpoint}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers ?? {})
      }
    });

    if (resp.status === 401 && attempt === 0) {
      const refreshed = await this.refreshAccessToken();
      if (refreshed) return this.apiRequest<T>(endpoint, init, 1);
    }

    if (resp.status === 429 && attempt < 3) {
      const retryAfter = Number(resp.headers.get('Retry-After') ?? '1');
      await new Promise((r) => setTimeout(r, Math.min(retryAfter * 1000, 10_000)));
      return this.apiRequest<T>(endpoint, init, attempt + 1);
    }

    if (resp.status === 204) return null;

    if (!resp.ok) {
      let reason = '';
      try {
        const errText = await resp.text();
        const parsed = JSON.parse(errText) as { error?: { reason?: string; message?: string } };
        reason = parsed.error?.reason ?? parsed.error?.message ?? '';
      } catch {
        // ignore body parse errors
      }
      throw new Error(
        `Spotify API hatası: HTTP ${resp.status}${reason ? ` (${reason})` : ''}`
      );
    }
    const text = await resp.text();
    return text ? (JSON.parse(text) as T) : null;
  }

  private async apiGet<T>(endpoint: string): Promise<T> {
    const res = await this.apiRequest<T>(endpoint);
    if (res === null) throw new Error('Spotify API boş yanıt döndürdü.');
    return res;
  }

  async syncLikedSongs(): Promise<Track[]> {
    const data = await this.apiGet<{ items?: Array<{ track?: SpotifyTrackRaw | null }> }>(
      '/me/tracks?limit=50'
    );
    const tracks = (data.items ?? [])
      .map((i) => i.track)
      .filter((t): t is SpotifyTrackRaw => Boolean(t && t.id && t.name))
      .map(mapSpotifyTrack);
    this.store.mergeFavorites(tracks);
    return tracks;
  }

  async resolveSpotifyId(track: Track): Promise<string | null> {
    if (track.spotifyId) return track.spotifyId;
    if (track.isrc) {
      const byIsrc = await this.searchTracks(`isrc:${track.isrc}`, 3).catch(() => []);
      if (byIsrc[0]?.spotifyId) return byIsrc[0].spotifyId;
    }
    const q = `${track.title} ${track.artists[0]?.name ?? ''}`.trim();
    const res = await this.searchTracks(q, 3).catch(() => []);
    return res[0]?.spotifyId ?? null;
  }

  async likeTrack(spotifyId: string): Promise<void> {
    await this.apiRequest(`/me/tracks?ids=${encodeURIComponent(spotifyId)}`, {
      method: 'PUT',
      body: JSON.stringify({ ids: [spotifyId] })
    });
  }

  async unlikeTrack(spotifyId: string): Promise<void> {
    await this.apiRequest(`/me/tracks?ids=${encodeURIComponent(spotifyId)}`, {
      method: 'DELETE',
      body: JSON.stringify({ ids: [spotifyId] })
    });
  }

  async addTrackToRemotePlaylist(remotePlaylistId: string, spotifyId: string): Promise<void> {
    await this.addTracksToRemotePlaylistBatch(remotePlaylistId, [spotifyId]);
  }

  async addTracksToRemotePlaylistBatch(
    remotePlaylistId: string,
    spotifyIds: string[]
  ): Promise<void> {
    for (let i = 0; i < spotifyIds.length; i += 100) {
      const chunk = spotifyIds.slice(i, i + 100);
      await this.apiRequest(`/playlists/${encodeURIComponent(remotePlaylistId)}/tracks`, {
        method: 'POST',
        body: JSON.stringify({ uris: chunk.map((id) => `spotify:track:${id}`) })
      });
    }
  }

  async createRemotePlaylist(
    title: string,
    description?: string
  ): Promise<{ id: string; title: string }> {
    const body = JSON.stringify({
      name: title.trim() || 'ASIO Listesi',
      description: description ?? 'ASIO ile oluşturuldu',
      public: false
    });

    let created = await this.apiRequest<{ id: string; name: string }>('/me/playlists', {
      method: 'POST',
      body
    }).catch(() => null);

    if (!created?.id) {
      const userId = this.store.getSecrets().spotifyUserId;
      if (userId) {
        created = await this.apiRequest<{ id: string; name: string }>(
          `/users/${encodeURIComponent(userId)}/playlists`,
          { method: 'POST', body }
        );
      }
    }

    if (!created?.id) {
      throw new Error('Spotify çalma listesi oluşturulamadı.');
    }
    return { id: created.id, title: created.name || title };
  }

  async fetchPublicPlaylistByUrl(rawUrl: string): Promise<ShiftSourcePreview> {
    const parsed = parseSpotifyUrl(rawUrl);
    if (!parsed) {
      throw new Error(
        'Geçerli bir Spotify çalma listesi veya albüm linki girin (ör. https://open.spotify.com/playlist/...)'
      );
    }

    // 1. If connected, use official Spotify Web API for full metadata + ISRC
    if (this.getAuthState().isConnected) {
      try {
        if (parsed.kind === 'playlist') {
          const pl = await this.apiGet<{
            name?: string;
            description?: string;
            images?: Array<{ url: string }>;
            tracks?: { items?: Array<{ track?: SpotifyTrackRaw | null }> };
          }>(`/playlists/${encodeURIComponent(parsed.id)}`);
          const tracks = (pl.tracks?.items ?? [])
            .map((i) => i.track)
            .filter((t): t is SpotifyTrackRaw => Boolean(t && t.id && t.name))
            .map(mapSpotifyTrack);
          if (tracks.length > 0) {
            return {
              sourcePlatform: 'SPOTIFY',
              title: pl.name ?? 'Spotify Listesi',
              description: pl.description,
              artworkUrl: pl.images?.[0]?.url,
              sourceUrl: rawUrl.trim(),
              tracks
            };
          }
        } else {
          const alb = await this.apiGet<{
            name?: string;
            images?: Array<{ url: string }>;
            tracks?: { items?: SpotifyTrackRaw[] };
          }>(`/albums/${encodeURIComponent(parsed.id)}`);
          const tracks = (alb.tracks?.items ?? []).map((t) =>
            mapSpotifyTrack({
              ...t,
              album: { name: alb.name, images: alb.images }
            })
          );
          if (tracks.length > 0) {
            return {
              sourcePlatform: 'SPOTIFY',
              title: alb.name ?? 'Spotify Albümü',
              artworkUrl: alb.images?.[0]?.url,
              sourceUrl: rawUrl.trim(),
              tracks
            };
          }
        }
      } catch {
        // Fall back to embed parser
      }
    }

    // 2. Free public embed page parser (no Spotify login required)
    const embedUrl = `https://open.spotify.com/embed/${parsed.kind}/${encodeURIComponent(parsed.id)}`;
    const resp = await fetch(embedUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
      }
    });
    if (!resp.ok) {
      throw new Error(`Spotify sayfasına erişilemedi (HTTP ${resp.status}).`);
    }
    const html = await resp.text();
    const nextDataMatch = html.match(
      /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/
    );
    if (!nextDataMatch?.[1]) {
      throw new Error('Spotify herkese açık liste verisi okunamadı.');
    }

    const nextData = JSON.parse(nextDataMatch[1]) as {
      props?: {
        pageProps?: {
          state?: {
            data?: {
              entity?: {
                name?: string;
                subtitle?: string;
                coverArt?: { sources?: Array<{ url?: string }> };
                trackList?: Array<{
                  uri?: string;
                  title?: string;
                  subtitle?: string;
                  duration?: number;
                  isExplicit?: boolean;
                }>;
              };
            };
          };
        };
      };
    };

    const entity = nextData.props?.pageProps?.state?.data?.entity;
    const rawTracks = entity?.trackList ?? [];
    if (rawTracks.length === 0) {
      throw new Error('Bu Spotify linkinde parça bulunamadı.');
    }

    const artworkUrl = entity?.coverArt?.sources?.[0]?.url;
    const tracks: Track[] = rawTracks.map((t, idx) => {
      const spId = t.uri?.split(':').pop();
      const artistNames = (t.subtitle ?? 'Bilinmeyen Sanatçı')
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean);
      return {
        canonicalId: spId ? `sp:${spId}` : `sp:embed-${Date.now()}-${idx}`,
        title: t.title ?? 'Bilinmeyen Parça',
        artists: artistNames.map((name) => ({ id: `sp:${name}`, name })),
        durationMs: t.duration ?? 0,
        artworkUrl,
        isExplicit: Boolean(t.isExplicit),
        spotifyId: spId
      };
    });

    return {
      sourcePlatform: 'SPOTIFY',
      title: entity?.name ?? 'Spotify Listesi',
      description: entity?.subtitle,
      artworkUrl,
      sourceUrl: rawUrl.trim(),
      tracks
    };
  }

  async removeTrackFromRemotePlaylist(remotePlaylistId: string, spotifyId: string): Promise<void> {
    await this.apiRequest(`/playlists/${encodeURIComponent(remotePlaylistId)}/tracks`, {
      method: 'DELETE',
      body: JSON.stringify({ tracks: [{ uri: `spotify:track:${spotifyId}` }] })
    });
  }

  private async fetchAndSaveProfile(): Promise<void> {
    const me = await this.apiGet<{
      id: string;
      display_name?: string;
      product?: string;
      images?: Array<{ url: string }>;
    }>('/me');
    this.store.updateSecrets({
      spotifyUserId: me.id,
      spotifyDisplayName: me.display_name ?? me.id,
      spotifyAvatarUrl: me.images?.[0]?.url,
      spotifyProduct: me.product ?? 'free'
    });
  }

  async refreshProfile(): Promise<SpotifyAuthState> {
    if (this.getAuthState().isConnected) {
      await this.fetchAndSaveProfile();
    }
    return this.getAuthState();
  }

  async ensurePremiumStatus(): Promise<boolean> {
    if (!this.getAuthState().isConnected) return false;
    if (this.store.getSecrets().spotifyProduct === undefined) {
      await this.refreshProfile().catch(() => null);
    }
    return this.store.getSecrets().spotifyProduct === 'premium';
  }

  async getDevices(): Promise<SpotifyDevice[]> {
    const data = await this.apiGet<{
      devices?: Array<{
        id?: string | null;
        name?: string;
        type?: string;
        is_active?: boolean;
        is_restricted?: boolean;
        volume_percent?: number | null;
      }>;
    }>('/me/player/devices');

    return (data.devices ?? [])
      .filter((d): d is NonNullable<typeof d> & { id: string } => Boolean(d.id) && !d.is_restricted)
      .map((d) => ({
        id: d.id,
        name: d.name ?? 'Spotify Cihazı',
        type: d.type ?? 'Computer',
        isActive: Boolean(d.is_active),
        volumePercent: d.volume_percent ?? null
      }));
  }

  async playTrackForAsio(
    track: Track,
    positionMs = 0,
    preferredDeviceId?: string,
    volumePercent?: number
  ): Promise<SpotifyPlayResult> {
    if (!this.getAuthState().isConnected) {
      return {
        ok: false,
        errorCode: 'NOT_CONNECTED',
        message: 'Spotify hesabı bağlı değil. Ayarlar › Bağlantılar üzerinden bağlan.'
      };
    }

    const isPremium = await this.ensurePremiumStatus();
    if (!isPremium) {
      return {
        ok: false,
        errorCode: 'PREMIUM_REQUIRED',
        message: 'Spotify üzerinden dinlemek için Spotify Premium hesabı zorunludur.'
      };
    }

    const spotifyId = track.spotifyId ?? (await this.resolveSpotifyId(track));
    if (!spotifyId) {
      return {
        ok: false,
        errorCode: 'TRACK_NOT_FOUND',
        message: 'Bu şarkı Spotify kataloğunda bulunamadı.'
      };
    }

    let devices: SpotifyDevice[] = [];
    try {
      devices = await this.getDevices();
    } catch {
      devices = [];
    }

    const chosen =
      (preferredDeviceId ? devices.find((d) => d.id === preferredDeviceId) : undefined) ??
      devices.find((d) => d.isActive) ??
      devices.find((d) => d.type === 'Computer') ??
      devices[0];

    if (!chosen) {
      return {
        ok: false,
        errorCode: 'NO_ACTIVE_DEVICE',
        message: "Aktif Spotify cihazı bulunamadı. Spotify'ı açıp tekrar dene."
      };
    }

    try {
      await this.apiRequest(`/me/player/play?device_id=${encodeURIComponent(chosen.id)}`, {
        method: 'PUT',
        body: JSON.stringify({
          uris: [`spotify:track:${spotifyId}`],
          position_ms: Math.max(0, Math.round(positionMs))
        })
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('HTTP 403') || msg.includes('PREMIUM_REQUIRED')) {
        this.store.updateSecrets({ spotifyProduct: 'free' });
        return {
          ok: false,
          errorCode: 'PREMIUM_REQUIRED',
          message: 'Spotify üzerinden dinlemek için Spotify Premium hesabı zorunludur.'
        };
      }
      if (msg.includes('HTTP 404') || msg.includes('NO_ACTIVE_DEVICE')) {
        return {
          ok: false,
          errorCode: 'NO_ACTIVE_DEVICE',
          message: "Aktif Spotify cihazı bulunamadı. Spotify'ı açıp tekrar dene."
        };
      }
      return {
        ok: false,
        errorCode: 'PLAYBACK_FAILED',
        message: 'Spotify oynatma başlatılamadı. Spotify uygulamasının açık olduğundan emin ol.'
      };
    }

    if (typeof volumePercent === 'number') {
      void this.setPlaybackVolume(volumePercent).catch(() => {});
    }

    return {
      ok: true,
      deviceId: chosen.id,
      deviceName: chosen.name,
      spotifyId
    };
  }

  async pausePlayback(): Promise<void> {
    await this.apiRequest('/me/player/pause', { method: 'PUT' }).catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('HTTP 403') || msg.includes('HTTP 404')) return;
      throw err;
    });
  }

  async resumePlayback(deviceId?: string): Promise<void> {
    const qs = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
    await this.apiRequest(`/me/player/play${qs}`, { method: 'PUT' });
  }

  async seekPlayback(positionMs: number): Promise<void> {
    const pos = Math.max(0, Math.round(positionMs));
    await this.apiRequest(`/me/player/seek?position_ms=${pos}`, { method: 'PUT' });
  }

  async setPlaybackVolume(volumePercent: number): Promise<void> {
    const vol = Math.max(0, Math.min(100, Math.round(volumePercent)));
    await this.apiRequest(`/me/player/volume?volume_percent=${vol}`, { method: 'PUT' });
  }

  async getPlaybackState(): Promise<SpotifyPlaybackState | null> {
    const data = await this.apiRequest<{
      is_playing?: boolean;
      progress_ms?: number | null;
      item?: { id?: string; duration_ms?: number } | null;
      device?: { id?: string | null; name?: string } | null;
    }>('/me/player');
    if (!data) return null;
    return {
      isPlaying: Boolean(data.is_playing),
      progressMs: data.progress_ms ?? 0,
      durationMs: data.item?.duration_ms ?? 0,
      trackId: data.item?.id,
      deviceId: data.device?.id ?? undefined,
      deviceName: data.device?.name
    };
  }

  async openSpotifyClient(): Promise<void> {
    try {
      await shell.openExternal('spotify:');
    } catch {
      await shell.openExternal('https://open.spotify.com/');
    }
  }

  async searchTracks(query: string, limit = 20): Promise<Track[]> {
    const encoded = encodeURIComponent(query);
    const data = await this.apiGet<{ tracks?: { items?: SpotifyTrackRaw[] } }>(
      `/search?q=${encoded}&type=track&limit=${limit}`
    );
    return (data.tracks?.items ?? []).map(mapSpotifyTrack);
  }

  async syncUserPlaylists(): Promise<Playlist[]> {
    const listResp = await this.apiGet<{
      items?: Array<{
        id: string;
        name: string;
        description?: string;
        snapshot_id?: string;
        images?: Array<{ url: string }>;
        tracks?: { total?: number };
      }>;
    }>('/me/playlists?limit=30');

    const playlists: Playlist[] = [];
    for (const item of listResp.items ?? []) {
      const existing = this.store.getPlaylist(`sp:${item.id}`);
      if (
        existing &&
        item.snapshot_id &&
        existing.syncToken === item.snapshot_id &&
        existing.tracks.length > 0
      ) {
        playlists.push({
          ...existing,
          title: item.name,
          description: item.description,
          artworkUrl: item.images?.[0]?.url ?? existing.artworkUrl,
          trackCount: item.tracks?.total ?? existing.trackCount,
          lastSyncedAt: Date.now()
        });
        continue;
      }

      const tracksResp = await this.apiGet<{
        items?: Array<{ track?: SpotifyTrackRaw | null }>;
      }>(`/playlists/${item.id}/tracks?limit=50`);

      const tracks = (tracksResp.items ?? [])
        .map((i) => i.track)
        .filter((t): t is SpotifyTrackRaw => Boolean(t && t.id && t.name))
        .map(mapSpotifyTrack);

      playlists.push({
        id: `sp:${item.id}`,
        title: item.name,
        description: item.description,
        artworkUrl: item.images?.[0]?.url,
        source: 'SPOTIFY',
        remoteId: item.id,
        trackCount: item.tracks?.total ?? tracks.length,
        syncToken: item.snapshot_id,
        tracks,
        lastSyncedAt: Date.now()
      });
    }

    this.store.upsertPlaylists(playlists);
    return playlists;
  }
}

interface SpotifyTrackRaw {
  id: string;
  name: string;
  duration_ms?: number;
  explicit?: boolean;
  artists?: Array<{ id: string; name: string }>;
  album?: { name?: string; images?: Array<{ url: string; width?: number }> };
  external_ids?: { isrc?: string };
}

function mapSpotifyTrack(raw: SpotifyTrackRaw): Track {
  const isrc = raw.external_ids?.isrc?.toUpperCase();
  const bestImage = [...(raw.album?.images ?? [])].sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.url;
  return {
    canonicalId: isrc ? `isrc:${isrc}` : `sp:${raw.id}`,
    title: raw.name,
    artists: (raw.artists ?? []).map((a) => ({ id: `sp:${a.id}`, name: a.name })),
    albumTitle: raw.album?.name,
    durationMs: raw.duration_ms ?? 0,
    artworkUrl: bestImage,
    isrc,
    isExplicit: raw.explicit ?? false,
    spotifyId: raw.id
  };
}

export function parseSpotifyUrl(rawUrl: string): { kind: 'playlist' | 'album'; id: string } | null {
  try {
    const u = new URL(rawUrl.trim());
    if (!u.hostname.includes('spotify.com')) return null;
    const parts = u.pathname.split('/').filter(Boolean);
    const kindIdx = parts.findIndex((p) => p === 'playlist' || p === 'album');
    if (kindIdx < 0 || !parts[kindIdx + 1]) return null;
    return {
      kind: parts[kindIdx] as 'playlist' | 'album',
      id: parts[kindIdx + 1]
    };
  } catch {
    return null;
  }
}
