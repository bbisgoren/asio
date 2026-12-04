import { t } from '../i18n';
import crypto from 'node:crypto';
import http from 'node:http';
import os from 'node:os';
import { BrowserWindow, session, shell } from 'electron';
import NodeWebSocket from 'ws';
import type {
  AlbumPageData,
  CatalogAlbumSummary,
  CatalogArtistSummary,
  ArtistPageData,
  CatalogSearchResult,
  DiscoverSection,
  Playlist,
  ShiftSourcePreview,
  SpotifyAuthState,
  SpotifyDevice,
  SpotifyPlaybackState,
  SpotifyPlayResult,
  Track
} from '../types';
import type { LocalDataStore } from './store';
import { normalizeArtist, normalizeTitle, pickSameSong } from './matcher';
import {
  isSpotifyId,
  parseAlbum,
  parseArtistOverview,
  parseCatalogSearch,
  parseSavedLibrary,
  parseTrackUnion
} from './spotifyCatalog';
import {
  SpotifyWebEngine,
  type SpotifyEngineMemory,
  type SpotifyWebEngineAuth,
  type SpotifyWebEngineStartResult
} from './spotifyWebEngine';
import {
  connectProgressMs,
  offsetFromDateHeader,
  offsetFromServerTimestamp
} from './spotifyClock';

/** Surface of the embedded engine used by SpotifyService (tests can inject a mock engine). */
export type EmbeddedSpotifyEngine = Pick<
  SpotifyWebEngine,
  | 'isAvailable'
  | 'isRunning'
  | 'getDeviceId'
  | 'getLastError'
  | 'ensureStarted'
  | 'touchActivity'
  | 'stop'
  | 'resetCredentials'
> &
  Partial<
    Pick<
      SpotifyWebEngine,
      'setAudioOutput' | 'getMemoryUsageMb' | 'getPathDiagnostic' | 'getLicenseResultCount' | 'waitForLicenseResult'
    >
  >;

const LICENSE_DENIED = 'LICENSE_DENIED';
const LICENSE_WAIT_MS = 4000;

const EMBEDDED_NOT_PLAYING = 'Built-in Spotify player did not start playing.';

/**
 * Electron 34's main process runs on Node 20 without global WebSocket, whereas newer Node
 * used in tests provides it. Use `ws` so the same code works in both environments.
 */
const SpotifySocket = (globalThis.WebSocket ?? NodeWebSocket) as unknown as typeof WebSocket;

const WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36';
const SPOTIFY_WEB_PARTITION = 'persist:asio-spotify';
const SPOTIFY_WEB_CLIENT_ID = 'd8a5ed958d274c2e8ee717e6a4b0971d';
const DEFAULT_WEB_CLIENT_VERSION = '1.3.12.2180.gd4a54e99cadd';

const PF_HASH = {
  profileAttributes: '08ffb4730af3746e04a8301396f20875dbbce10c75243803091a9274eacc8ac0',
  fetchLibraryTracks: '087278b20b743578a6262c2b0b4bcd20d879c503cc359a2285baf083ef944240',
  libraryV3: '390c78e5b951029bad359785e69b07b536a509c581cbcd0aded5e5067f187455',
  fetchPlaylist: '21ea11a6ac75a5f3e01fd365d29c18e0a4a8b7dc09f89bbb5d73910190c6acaf',
  searchTracks: 'b02683192a98dde7966b5e6655a79eeb62713eab703eda9902c932818dd52751',
  addToLibrary: '896ebcb47815681340860d121cb5d494e157e2a78d3950385cd54e0393c67148',
  removeFromLibrary: '896ebcb47815681340860d121cb5d494e157e2a78d3950385cd54e0393c67148',
  addToPlaylist: 'b907ad6b088d5bf7680fa81198996d58398c2d55dfcdf59fcc959e0be98a418a',
  removeFromPlaylist: 'b907ad6b088d5bf7680fa81198996d58398c2d55dfcdf59fcc959e0be98a418a',
  // Captured from the open.spotify.com web player bundle on 2026-12-03
  queryArtistOverview: 'eafb1620d783ece118e72fbfede2b0064483e029d3c1aafafa1c2de0e25a89e7',
  getTrack: 'e7b1bf4e95cb3d733d48b442f93006e9712fd504e8b88d7a82e6e3bac9306a6b',
  getAlbum: '0b6ce3511e1b02e4a40fa95440f992acbe85080eb308af9194322d708fc1914f',
  searchDesktop: 'dd4baf2c2759133c5422531bda654eadd8363589991778e0496abb8b9d9a40bc'
} as const;

const ALBUM_PAGE_SIZE = 50;
const WEB_LOGIN_REQUIRED =
  'This feature requires signing in to Spotify via web login. Reconnect in Settings › Connections.';

interface AppServerConfig {
  isAnonymous?: boolean;
  isPremium?: boolean;
  clientVersion?: string;
}

interface ConnectDeviceRaw {
  device_id?: string;
  name?: string;
  device_type?: string;
  volume?: number;
  can_play?: boolean;
  capabilities?: {
    disable_volume?: boolean;
    is_controllable?: boolean;
  };
}

interface ConnectCluster {
  timestamp?: string | number;
  server_timestamp_ms?: string | number;
  active_device_id?: string;
  devices?: Record<string, ConnectDeviceRaw>;
  player_state?: {
    timestamp?: string | number;
    position_as_of_timestamp?: string | number;
    position?: string | number;
    duration?: string | number;
    is_playing?: boolean;
    is_paused?: boolean;
    track?: { uri?: string };
  };
}

const CALLBACK_PORT = 43821;
const REDIRECT_URI = `http://127.0.0.1:${CALLBACK_PORT}/callback`;
const SCOPES = [
  'streaming',
  'user-read-email',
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

export interface SpotifyDesktopLauncher {
  /** Attempts to launch the official Spotify desktop app */
  launch(): Promise<boolean>;
  waitMs: number;
  pollMs: number;
}

const defaultDesktopLauncher: SpotifyDesktopLauncher = {
  launch: async () => {
    try {
      await shell.openExternal('spotify:', { activate: false });
      return true;
    } catch {
      return false;
    }
  },
  waitMs: 25_000,
  pollMs: 1000
};

/** Spotify on this computer: first matching the hostname, otherwise the only computer device. */
export function pickThisComputer(
  devices: SpotifyDevice[],
  hostname = os.hostname()
): SpotifyDevice | undefined {
  const computers = devices.filter((d) => d.type === 'Computer');
  return (
    computers.find((d) => d.name.toLowerCase() === hostname.toLowerCase()) ??
    (computers.length === 1 ? computers[0] : computers.find((d) => d.isActive))
  );
}

function browserRefusalMessage(refusal: string): string {
  if (refusal === LICENSE_DENIED) {
    return t('Spotify did not grant an audio license to the browser component on this computer. Microsoft Edge or Google Chrome must be installed to play inside ASIO.');
  }
  if (
    refusal.startsWith('BINARY_MISSING') ||
    refusal.includes('Edge or Google Chrome') ||
    refusal.includes('Edge veya Google Chrome')
  ) {
    return t('Microsoft Edge or Google Chrome is required to play Spotify inside ASIO.');
  }
  return t('Spotify does not allow playing this song inside ASIO.');
}

function supersededPlayResult(): SpotifyPlayResult {
  return { ok: false, errorCode: 'SUPERSEDED' };
}

function embeddedFailureResult(
  failure: Extract<SpotifyWebEngineStartResult, { ok: false }>
): SpotifyPlayResult {
  if (failure.reason === 'CANCELLED') return supersededPlayResult();
  const detail = `${failure.reason}: ${failure.detail}`;
  if (failure.reason === 'AUTH_MISSING') {
    return {
      ok: false,
      errorCode: 'ENGINE_AUTH_REQUIRED',
      message: t('Could not refresh your Spotify session. Sign in again in Settings › Connections.'),
      detail
    };
  }
  return {
    ok: false,
    errorCode: 'ENGINE_FAILED',
    message: t('Could not start the built-in Spotify player: {0}', failure.detail.slice(0, 160)),
    detail
  };
}

function base64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export class SpotifyService {
  private refreshPromise: Promise<string | null> | null = null;
  private callbackServer: http.Server | null = null;
  private cachedEndpoints: { dealer: string; spclient: string } | null = null;
  private dealerWs: WebSocket | null = null;
  private dealerConnectionId: string | null = null;
  private dealerReadyPromise: Promise<void> | null = null;
  private readonly observerId = crypto.randomBytes(20).toString('hex');
  private lastCluster: ConnectCluster | null = null;
  /** Spotify server clock minus local clock (ms). */
  private serverClockOffsetMs = 0;
  /** If a cluster message carried a server timestamp, the second-precision `Date` header is not used. */
  private hasPreciseClockOffset = false;
  private readonly clusterWaiters = new Set<() => void>();
  private lastTargetDeviceId: string | null = null;
  private activePlaybackMode: 'embedded' | 'connect' = 'connect';
  /**
   * Most recently requested embedded track; seeks during loading are also recorded here.
   * An engine shut down while idle resumes from this state. `deviceId` is the device the track is loaded on.
   */
  private lastEmbedded: { spotifyId: string; positionMs: number; deviceId: string | null } | null =
    null;
  private lastEmbeddedVolume: number | null = null;
  /** Target volume for an in-flight embedded request; changes during loading are also applied. */
  private requestedEmbeddedVolume: number | undefined;
  /** Incremented on disconnect to invalidate in-flight token requests. */
  private authEpoch = 0;
  /** Rejected access token; the warning clears automatically once a new login writes a different token. */
  private rejectedToken: string | null = null;
  /** Invoked when auth state changes without a UI request. */
  onAuthChanged?: () => void;
  private embeddedPlaysInFlight = 0;
  /** New play/pause requests arriving while the engine is starting supersede older ones. */
  private playSeq = 0;

  /**
   * If Widevine-capable Edge/Chrome is unavailable or the embedded player cannot be used,
   * playback is routed to the official Spotify app.
   */
  private embeddedRefusal = '';

  constructor(
    private readonly store: LocalDataStore,
    private readonly embedded: EmbeddedSpotifyEngine = new SpotifyWebEngine(),
    private readonly desktop: SpotifyDesktopLauncher = defaultDesktopLauncher
  ) {}

  dispose(): void {
    this.closeDealerSocket();
    this.releaseEmbeddedEngine();
  }

  setAudioOutput(label: string): void {
    this.embedded.setAudioOutput?.(label);
  }

  /** Completely shuts down the embedded engine when switching to another audio source (0 MB idle). */
  releaseEmbeddedEngine(): void {
    this.playSeq++;
    this.embedded.stop();
    this.lastEmbedded = null;
    this.lastEmbeddedVolume = null;
    this.activePlaybackMode = 'connect';
  }

  /** Pre-warms only the lightweight Connect WebSocket connection (<1 MB) before first playback. */
  prewarmConnectObserver(): void {
    if (this.isWebAuth() && this.getAuthState().isConnected) {
      void this.ensureConnectObserver().catch(() => {});
    }
  }

  getEmbeddedMemoryUsage(): Promise<SpotifyEngineMemory> {
    return this.embedded.getMemoryUsageMb?.() ?? Promise.resolve({ mb: 0, processCount: 0 });
  }

  /** Credential-free diagnostic text describing the active player path. */
  getEmbeddedEnginePath(): string {
    return this.embedded.getPathDiagnostic?.() ?? '';
  }

  private async resolveSpDcCookie(epoch: number): Promise<string | null> {
    const cached = this.store.getSecrets().spotifySpDc;
    if (cached && cached.length > 10) return cached;
    try {
      const ses = session.fromPartition(SPOTIFY_WEB_PARTITION);
      const cookies = await ses.cookies.get({ name: 'sp_dc' });
      // If disconnected while reading, do not write the old cookie back to the store
      if (epoch !== this.authEpoch) return null;
      const spDc = cookies.find((c) => c.value && c.value.length > 10)?.value;
      if (spDc) {
        this.store.updateSecrets({ spotifySpDc: spDc });
        return spDc;
      }
    } catch {
      // Ignore outside Electron runtime
    }
    return null;
  }

  private async buildEmbeddedAuth(): Promise<SpotifyWebEngineAuth | null> {
    const epoch = this.authEpoch;
    if (this.isWebAuth()) {
      const spDc = await this.resolveSpDcCookie(epoch);
      if (!spDc || epoch !== this.authEpoch) return null;
      return { mode: 'web', spDc };
    }
    const getAccessToken = async () => {
      if (epoch !== this.authEpoch) return null;
      const token = await this.getValidAccessToken();
      return epoch === this.authEpoch ? token : null;
    };
    return { mode: 'pkce', getAccessToken };
  }

  private isWebAuth(): boolean {
    return this.store.getSecrets().spotifyAuthMethod === 'web';
  }

  getAuthState(): SpotifyAuthState {
    const s = this.store.getSecrets();
    const needsReconnect = Boolean(s.spotifyAccessToken) && s.spotifyAccessToken === this.rejectedToken;
    const isConnected = Boolean(s.spotifyAccessToken) && !needsReconnect;
    return {
      isConnected,
      needsReconnect,
      clientId: s.spotifyClientId ?? '',
      displayName: s.spotifyDisplayName,
      userId: s.spotifyUserId,
      avatarUrl: s.spotifyAvatarUrl,
      product: s.spotifyProduct,
      isPremium: isConnected && s.spotifyProduct === 'premium'
    };
  }

  /** Attempts to refresh an expired session on startup; updates state if rejected. */
  async verifySession(): Promise<void> {
    await this.getValidAccessToken().catch(() => null);
  }

  private markSessionRejected(epoch: number): void {
    const token = this.store.getSecrets().spotifyAccessToken;
    if (epoch !== this.authEpoch || !token || token === this.rejectedToken) return;
    this.rejectedToken = token;
    this.onAuthChanged?.();
  }

  setClientId(clientId: string): SpotifyAuthState {
    this.store.updateSecrets({ spotifyClientId: clientId.trim() });
    return this.getAuthState();
  }

  private closeDealerSocket(): void {
    if (this.dealerWs) {
      try {
        this.dealerWs.close();
      } catch {
        // ignore
      }
      this.dealerWs = null;
    }
    this.dealerConnectionId = null;
    this.dealerReadyPromise = null;
    this.lastCluster = null;
    this.lastTargetDeviceId = null;
  }

  disconnect(): SpotifyAuthState {
    this.authEpoch++;
    this.refreshPromise = null;
    this.closeDealerSocket();
    this.releaseEmbeddedEngine();
    this.embeddedRefusal = '';
    this.embedded.resetCredentials();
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
      let reloadedAfterAuth = false;
      let capturedToken: string | null = null;
      let capturedClientToken: string | null = null;

      const loginWin = new BrowserWindow({
        width: 520,
        height: 720,
        title: t('Sign in with Spotify — ASIO'),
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
          const ctHeader =
            details.requestHeaders['client-token'] ?? details.requestHeaders['Client-Token'];
          if (typeof ctHeader === 'string' && ctHeader.length > 20) {
            capturedClientToken = ctHeader.trim();
          }
          callback({ requestHeaders: details.requestHeaders });
        }
      );

      const verifyAndComplete = async () => {
        if (settled || checking) return;
        checking = true;
        try {
          const cookies = await ses.cookies.get({ name: 'sp_dc' });
          const spDc = cookies.find((c) => c.value && c.value.length > 10)?.value;
          if (!spDc) return;

          const currentUrl = !loginWin.isDestroyed() ? loginWin.webContents.getURL() : '';
          if (currentUrl && !currentUrl.includes('open.spotify.com')) {
            if (!navigatingOpen && !loginWin.webContents.isLoading()) {
              navigatingOpen = true;
              capturedToken = null;
              capturedClientToken = null;
              void loginWin.loadURL('https://open.spotify.com/', { userAgent: WEB_UA }).finally(() => {
                navigatingOpen = false;
              });
            }
            return;
          }

          if (loginWin.isDestroyed() || loginWin.webContents.isLoading()) return;

          const cfg = (await loginWin.webContents
            .executeJavaScript(
              `(() => { try { const el = document.getElementById('appServerConfig'); if (el && el.textContent) return JSON.parse(atob(el.textContent.trim())); } catch {} return null; })()`
            )
            .catch(() => null)) as AppServerConfig | null;

          if (!cfg || cfg.isAnonymous !== false) {
            if (!reloadedAfterAuth) {
              reloadedAfterAuth = true;
              capturedToken = null;
              capturedClientToken = null;
              void loginWin.loadURL('https://open.spotify.com/', { userAgent: WEB_UA });
            }
            return;
          }

          if (!capturedToken) return;

          const token = capturedToken;
          const clientVersion = cfg.clientVersion || DEFAULT_WEB_CLIENT_VERSION;
          this.store.updateSecrets({
            spotifyAccessToken: token,
            spotifyExpiresAt: Date.now() + 50 * 60_000,
            spotifyAuthMethod: 'web',
            spotifyProduct: cfg.isPremium ? 'premium' : 'free',
            spotifyClientVersion: clientVersion,
            spotifySpDc: spDc,
            ...(capturedClientToken ? { spotifyClientToken: capturedClientToken } : {})
          });

          if (!capturedClientToken) {
            await this.ensureClientToken(clientVersion).catch(() => null);
          }
          await this.fetchWebProfile().catch(() => null);

          finish(null, this.getAuthState());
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
          finish(new Error(t('Spotify login window was closed.')));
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
      throw new Error(t('Please enter your Spotify Client ID first.'));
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
        reject(new Error(t('Spotify login timed out.')));
      }, 180_000);

      const server = http.createServer((req, res) => {
        let url: URL | null = null;
        try {
          url = new URL(req.url ?? '/', `http://127.0.0.1:${CALLBACK_PORT}`);
        } catch {
          // Malformed request target
        }
        if (!url || url.pathname !== '/callback') {
          res.writeHead(404);
          res.end();
          return;
        }

        const error = url.searchParams.get('error');
        const code = url.searchParams.get('code');
        const state = url.searchParams.get('state');

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(t('\n          <html><body style="background:#000;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">\n            <div style="text-align:center">\n              <h2 style="color:#1DB954">ASIO — Spotify connected</h2>\n              <p style="color:#a1a1aa">You can close this window and return to ASIO.</p>\n            </div>\n          </body></html>\n        '));

        clearTimeout(timeout);
        server.close();
        this.callbackServer = null;

        if (error) {
          reject(new Error(t('Spotify rejected login: {0}', error)));
        } else if (!code || state !== expectedState) {
          reject(new Error(t('Invalid OAuth response or state mismatch.')));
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
      throw new Error(t('Token exchange failed (HTTP {0})', resp.status));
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
    // Do not retry a rejected session on every request
    if (s.spotifyAccessToken === this.rejectedToken) return null;
    if (s.spotifyExpiresAt && Date.now() < s.spotifyExpiresAt - 60_000) {
      return s.spotifyAccessToken;
    }
    return this.refreshAccessToken();
  }

  private async refreshWebSessionToken(): Promise<string | null> {
    const epoch = this.authEpoch;
    try {
      const ses = session.fromPartition(SPOTIFY_WEB_PARTITION);
      ses.setUserAgent(WEB_UA);
      const cookies = await ses.cookies.get({ name: 'sp_dc' });
      let spDc = cookies.find((c) => c.value && c.value.length > 10)?.value;
      if (!spDc) {
        // If the cookie store was cleared, restore from the encrypted store copy
        spDc = this.store.getSecrets().spotifySpDc;
        if (!spDc) {
          this.markSessionRejected(epoch);
          return null;
        }
        await ses.cookies.set({
          url: 'https://open.spotify.com',
          domain: '.spotify.com',
          name: 'sp_dc',
          value: spDc,
          secure: true,
          httpOnly: true,
          expirationDate: Math.floor(Date.now() / 1000) + 365 * 86_400
        });
        if (epoch !== this.authEpoch) return null;
      }
      const sessionCookie = spDc;

      return await new Promise<string | null>((resolve) => {
        let settled = false;
        let capturedToken: string | null = null;
        let capturedClientToken: string | null = null;
        let serverCfg: AppServerConfig | null = null;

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

        const tryCommit = () => {
          if (epoch !== this.authEpoch) return;
          if (settled || !capturedToken || !serverCfg || serverCfg.isAnonymous !== false) return;
          this.store.updateSecrets({
            spotifyAccessToken: capturedToken,
            spotifyExpiresAt: Date.now() + 50 * 60_000,
            spotifyAuthMethod: 'web',
            spotifyProduct: serverCfg.isPremium ? 'premium' : 'free',
            spotifyClientVersion: serverCfg.clientVersion || DEFAULT_WEB_CLIENT_VERSION,
            spotifySpDc: sessionCookie,
            ...(capturedClientToken ? { spotifyClientToken: capturedClientToken } : {})
          });
          done(capturedToken);
        };

        const timeout = setTimeout(() => {
          if (epoch === this.authEpoch && capturedToken && serverCfg?.isAnonymous !== true) {
            this.store.updateSecrets({
              spotifyAccessToken: capturedToken,
              spotifyExpiresAt: Date.now() + 50 * 60_000,
              spotifyAuthMethod: 'web',
              ...(capturedClientToken ? { spotifyClientToken: capturedClientToken } : {})
            });
            done(capturedToken);
            return;
          }
          // Only mark rejected if the page explicitly reports anonymous; timeouts or network errors do not drop the session
          if (serverCfg?.isAnonymous === true) this.markSessionRejected(epoch);
          done(null);
        }, 15_000);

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
            const ctHeader =
              details.requestHeaders['client-token'] ?? details.requestHeaders['Client-Token'];
            if (typeof ctHeader === 'string' && ctHeader.length > 20) {
              capturedClientToken = ctHeader.trim();
            }
            tryCommit();
            callback({ requestHeaders: details.requestHeaders });
          }
        );

        win.webContents.on('did-finish-load', () => {
          if (settled || win.isDestroyed()) return;
          void win.webContents
            .executeJavaScript(
              `(() => { try { const el = document.getElementById('appServerConfig'); if (el && el.textContent) return JSON.parse(atob(el.textContent.trim())); } catch {} return null; })()`
            )
            .then((cfg) => {
              if (!settled && cfg && typeof cfg === 'object') {
                serverCfg = cfg as AppServerConfig;
                tryCommit();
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

    const epoch = this.authEpoch;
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
          if (!resp.ok) {
            if (resp.status === 400 || resp.status === 401) this.markSessionRejected(epoch);
            return null;
          }

          const data = (await resp.json()) as {
            access_token: string;
            refresh_token?: string;
            expires_in: number;
          };
          if (epoch !== this.authEpoch) return null;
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
    attempt = 0,
    isCancelled?: () => boolean
  ): Promise<T | null> {
    const token = await this.getValidAccessToken();
    if (!token) throw new Error(t('Spotify account is not connected.'));
    // Do not send commands that were superseded while waiting for a token or retry
    if (isCancelled?.()) throw new Error('SUPERSEDED');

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
      if (refreshed) return this.apiRequest<T>(endpoint, init, 1, isCancelled);
    }

    if (resp.status === 429 && attempt < 3) {
      const retryAfter = Number(resp.headers.get('Retry-After') ?? '1');
      await new Promise((r) => setTimeout(r, Math.min(retryAfter * 1000, 10_000)));
      return this.apiRequest<T>(endpoint, init, attempt + 1, isCancelled);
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
        t('Spotify API error: HTTP {0}{1}', resp.status, reason ? ` (${reason})` : '')
      );
    }
    const text = await resp.text();
    return text ? (JSON.parse(text) as T) : null;
  }

  private async ensureClientToken(clientVersion?: string): Promise<string | null> {
    const s = this.store.getSecrets();
    if (s.spotifyClientToken) return s.spotifyClientToken;
    const version = clientVersion || s.spotifyClientVersion || DEFAULT_WEB_CLIENT_VERSION;
    try {
      const resp = await fetch('https://clienttoken.spotify.com/v1/clienttoken', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': WEB_UA
        },
        body: JSON.stringify({
          client_data: {
            client_version: version,
            client_id: SPOTIFY_WEB_CLIENT_ID,
            js_sdk_data: {
              device_brand: 'unknown',
              device_model: 'unknown',
              os: 'windows',
              os_version: 'NT 10.0',
              device_id: this.observerId,
              device_type: 'computer'
            }
          }
        })
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as { granted_token?: { token?: string } };
      const ct = data.granted_token?.token;
      if (ct) {
        this.store.updateSecrets({ spotifyClientToken: ct, spotifyClientVersion: version });
        return ct;
      }
    } catch {
      // ignore
    }
    return null;
  }

  private async pathfinderQuery<T>(
    operationName: string,
    sha256Hash: string,
    variables: Record<string, unknown>,
    attempt = 0
  ): Promise<T> {
    const token = await this.getValidAccessToken();
    if (!token) throw new Error(t('Spotify account is not connected.'));
    let clientToken = await this.ensureClientToken();
    const version = this.store.getSecrets().spotifyClientVersion || DEFAULT_WEB_CLIENT_VERSION;

    const resp = await fetch('https://api-partner.spotify.com/pathfinder/v2/query', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(clientToken ? { 'client-token': clientToken } : {}),
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'app-platform': 'WebPlayer',
        'spotify-app-version': version,
        Origin: 'https://open.spotify.com',
        Referer: 'https://open.spotify.com/',
        'User-Agent': WEB_UA
      },
      body: JSON.stringify({
        variables,
        operationName,
        extensions: {
          persistedQuery: {
            version: 1,
            sha256Hash
          }
        }
      })
    });

    if ((resp.status === 401 || resp.status === 403) && attempt === 0) {
      this.store.updateSecrets({ spotifyClientToken: undefined });
      const refreshed = await this.refreshAccessToken();
      if (refreshed) {
        clientToken = await this.ensureClientToken();
        if (clientToken || refreshed) {
          return this.pathfinderQuery<T>(operationName, sha256Hash, variables, 1);
        }
      }
    }

    if (!resp.ok) {
      throw new Error(t('Spotify Pathfinder error: HTTP {0}', resp.status));
    }
    const json = (await resp.json()) as T & { errors?: Array<{ message?: string }> };
    if (Array.isArray(json.errors) && json.errors.length > 0 && !('data' in (json as object))) {
      throw new Error(json.errors[0]?.message || t('Spotify Pathfinder error'));
    }
    return json;
  }

  private async spclientRequest<T>(
    urlOrPath: string,
    init: RequestInit = {},
    attempt = 0,
    isCancelled?: () => boolean
  ): Promise<T | null> {
    const token = await this.getValidAccessToken();
    if (!token) throw new Error(t('Spotify account is not connected.'));
    const clientToken = await this.ensureClientToken();
    if (isCancelled?.()) throw new Error('SUPERSEDED');
    const version = this.store.getSecrets().spotifyClientVersion || DEFAULT_WEB_CLIENT_VERSION;
    const url = urlOrPath.startsWith('http')
      ? urlOrPath
      : `https://spclient.wg.spotify.com${urlOrPath}`;

    const sentAt = Date.now();
    const resp = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(clientToken ? { 'client-token': clientToken } : {}),
        'app-platform': 'WebPlayer',
        'spotify-app-version': version,
        Origin: 'https://open.spotify.com',
        Referer: 'https://open.spotify.com/',
        'User-Agent': WEB_UA,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers ?? {})
      }
    });

    if (!this.hasPreciseClockOffset) {
      const offset = offsetFromDateHeader(resp.headers?.get('date'), sentAt, Date.now());
      if (offset !== null) this.serverClockOffsetMs = offset;
    }

    if ((resp.status === 401 || resp.status === 403) && attempt === 0 && !url.includes('/connect-state/')) {
      this.store.updateSecrets({ spotifyClientToken: undefined });
      const refreshed = await this.refreshAccessToken();
      if (refreshed) return this.spclientRequest<T>(urlOrPath, init, 1, isCancelled);
    }

    if (resp.status === 204) return null;
    if (!resp.ok) {
      throw new Error(t('Spotify spclient error: HTTP {0}', resp.status));
    }
    const text = await resp.text();
    return text ? (JSON.parse(text) as T) : null;
  }

  private async fetchWebProfile(): Promise<void> {
    const res = await this.pathfinderQuery<{
      data?: {
        me?: {
          profile?: {
            uri?: string;
            username?: string;
            name?: string;
            avatar?: { sources?: Array<{ url?: string }> };
          };
        };
      };
    }>('profileAttributes', PF_HASH.profileAttributes, {});

    const profile = res.data?.me?.profile;
    if (!profile) return;
    const userId = profile.username || profile.uri?.split(':').pop();
    this.store.updateSecrets({
      ...(userId ? { spotifyUserId: userId } : {}),
      spotifyDisplayName: profile.name || userId || t('Spotify account'),
      ...(profile.avatar?.sources?.[0]?.url ? { spotifyAvatarUrl: profile.avatar.sources[0].url } : {})
    });
  }

  private async apiGet<T>(endpoint: string): Promise<T> {
    const res = await this.apiRequest<T>(endpoint);
    if (res === null) throw new Error(t('Spotify API returned an empty response.'));
    return res;
  }

  async syncLikedSongs(): Promise<Track[]> {
    if (this.isWebAuth()) {
      const tracks: Track[] = [];
      for (const offset of [0, 50]) {
        const res = await this.pathfinderQuery<{
          data?: {
            me?: {
              library?: {
                tracks?: {
                  totalCount?: number;
                  items?: Array<{
                    track?: { _uri?: string; data?: PathfinderTrackData };
                  }>;
                };
              };
            };
          };
        }>('fetchLibraryTracks', PF_HASH.fetchLibraryTracks, { offset, limit: 50 });

        const page = res.data?.me?.library?.tracks;
        const pageTracks = (page?.items ?? [])
          .filter((i) => i.track?.data?.__typename === 'Track')
          .map((i) => mapPathfinderTrack(i.track?._uri, i.track!.data!))
          .filter((t): t is Track => Boolean(t));
        tracks.push(...pageTracks);

        if (!page?.totalCount || tracks.length >= page.totalCount || pageTracks.length < 50) {
          break;
        }
      }
      this.store.mergeFavorites(tracks);
      return tracks;
    }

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
    return this.lookupSpotifyId(track).catch(() => null);
  }

  /**
   * Returns null only if all searches succeeded with no matches.
   * Throws if search fails so transient errors are not treated as "not in catalog".
   */
  private async lookupSpotifyId(track: Track): Promise<string | null> {
    if (track.spotifyId) return track.spotifyId;
    const queries = [
      ...(track.isrc ? [`isrc:${track.isrc}`] : []),
      `${track.title} ${track.artists[0]?.name ?? ''}`.trim()
    ];
    let failure: unknown = null;
    for (const query of queries) {
      try {
        const found = pickSameSong(track, await this.searchTracks(query, 5))?.spotifyId;
        if (found) return found;
      } catch (err) {
        failure = err;
      }
    }
    if (failure) throw failure;
    return null;
  }

  async likeTrack(spotifyId: string): Promise<void> {
    if (this.isWebAuth()) {
      await this.pathfinderQuery('addToLibrary', PF_HASH.addToLibrary, {
        libraryItemUris: [`spotify:track:${spotifyId}`],
        interactionId: null
      });
      return;
    }
    const uri = `spotify:track:${spotifyId}`;
    try {
      await this.apiRequest(`/me/library?uris=${encodeURIComponent(uri)}`, { method: 'PUT' });
    } catch {
      await this.apiRequest(`/me/tracks?ids=${encodeURIComponent(spotifyId)}`, {
        method: 'PUT',
        body: JSON.stringify({ ids: [spotifyId] })
      });
    }
  }

  async unlikeTrack(spotifyId: string): Promise<void> {
    if (this.isWebAuth()) {
      await this.pathfinderQuery('removeFromLibrary', PF_HASH.removeFromLibrary, {
        libraryItemUris: [`spotify:track:${spotifyId}`]
      });
      return;
    }
    const uri = `spotify:track:${spotifyId}`;
    try {
      await this.apiRequest(`/me/library?uris=${encodeURIComponent(uri)}`, { method: 'DELETE' });
    } catch {
      await this.apiRequest(`/me/tracks?ids=${encodeURIComponent(spotifyId)}`, {
        method: 'DELETE',
        body: JSON.stringify({ ids: [spotifyId] })
      });
    }
  }

  async addTrackToRemotePlaylist(remotePlaylistId: string, spotifyId: string): Promise<void> {
    await this.addTracksToRemotePlaylistBatch(remotePlaylistId, [spotifyId]);
  }

  async addTracksToRemotePlaylistBatch(
    remotePlaylistId: string,
    spotifyIds: string[]
  ): Promise<void> {
    if (this.isWebAuth()) {
      const playlistUri = `spotify:playlist:${remotePlaylistId}`;
      for (let i = 0; i < spotifyIds.length; i += 100) {
        const chunk = spotifyIds.slice(i, i + 100);
        await this.pathfinderQuery('addToPlaylist', PF_HASH.addToPlaylist, {
          playlistUri,
          playlistItemUris: chunk.map((id) => `spotify:track:${id}`),
          newPosition: { moveType: 'BOTTOM_OF_PLAYLIST', fromUid: null },
          interactionId: null
        });
      }
      return;
    }

    for (let i = 0; i < spotifyIds.length; i += 100) {
      const chunk = spotifyIds.slice(i, i + 100);
      const body = JSON.stringify({ uris: chunk.map((id) => `spotify:track:${id}`) });
      try {
        await this.apiRequest(`/playlists/${encodeURIComponent(remotePlaylistId)}/items`, {
          method: 'POST',
          body
        });
      } catch {
        await this.apiRequest(`/playlists/${encodeURIComponent(remotePlaylistId)}/tracks`, {
          method: 'POST',
          body
        });
      }
    }
  }

  async createRemotePlaylist(
    title: string,
    description?: string
  ): Promise<{ id: string; title: string }> {
    const cleanTitle = title.trim() || t('ASIO playlist');
    const cleanDesc = description ?? t('Created with ASIO');

    if (this.isWebAuth()) {
      const created = await this.spclientRequest<{ uri?: string }>('/playlist/v2/playlist', {
        method: 'POST',
        // Without `Accept`, the response is protobuf; including `info` in the body returns HTTP 400 (2026-12-03)
        headers: { Accept: 'application/json' },
        body: JSON.stringify({
          ops: [
            {
              kind: 'UPDATE_LIST_ATTRIBUTES',
              updateListAttributes: {
                newAttributes: {
                  values: {
                    name: cleanTitle,
                    description: cleanDesc,
                    formatAttributes: [],
                    pictureSize: []
                  },
                  noValue: []
                }
              }
            }
          ]
        })
      });
      const uri = created?.uri;
      const id = uri?.split(':').pop();
      if (!id) {
        throw new Error(t('Could not create Spotify playlist.'));
      }
      const userId = this.store.getSecrets().spotifyUserId;
      if (userId) {
        await this.spclientRequest(
          `/playlist/v2/user/${encodeURIComponent(userId)}/rootlist/changes`,
          {
            method: 'POST',
            headers: { Accept: 'application/json' },
            body: JSON.stringify({
              deltas: [
                {
                  ops: [{ kind: 'ADD', add: { fromIndex: 0, items: [{ uri }] } }],
                  info: { source: { client: 'WEBPLAYER' } }
                }
              ],
              wantResultingRevisions: false,
              wantSyncResult: false,
              nonces: []
            })
          }
        );
      }
      return { id, title: cleanTitle };
    }

    const body = JSON.stringify({
      name: cleanTitle,
      description: cleanDesc,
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
      throw new Error(t('Could not create Spotify playlist.'));
    }
    return { id: created.id, title: created.name || title };
  }

  async renameRemotePlaylist(remotePlaylistId: string, newTitle: string): Promise<void> {
    const cleanTitle = newTitle.trim();
    if (!cleanTitle) return;

    if (this.isWebAuth()) {
      await this.spclientRequest(
        `/playlist/v2/playlist/${encodeURIComponent(remotePlaylistId)}/changes`,
        {
          method: 'POST',
          body: JSON.stringify({
            deltas: [
              {
                ops: [
                  {
                    kind: 'UPDATE_LIST_ATTRIBUTES',
                    updateListAttributes: {
                      newAttributes: {
                        values: {
                          name: cleanTitle,
                          formatAttributes: [],
                          pictureSize: []
                        },
                        noValue: []
                      }
                    }
                  }
                ],
                info: { source: { client: 'WEBPLAYER' } }
              }
            ],
            wantResultingRevisions: false,
            wantSyncResult: false,
            nonces: []
          })
        }
      );
      return;
    }

    await this.apiRequest(`/playlists/${encodeURIComponent(remotePlaylistId)}`, {
      method: 'PUT',
      body: JSON.stringify({ name: cleanTitle })
    });
  }

  async deleteRemotePlaylist(remotePlaylistId: string): Promise<void> {
    if (this.isWebAuth()) {
      const userId = this.store.getSecrets().spotifyUserId;
      if (!userId) throw new Error(t('Spotify user ID is missing.'));
      // Web player approach: remove the playlist from rootlist. `removeFromLibrary`
      // returned success without actually removing the playlist (2026-12-03).
      await this.spclientRequest(`/playlist/v2/user/${encodeURIComponent(userId)}/rootlist/changes`, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: JSON.stringify({
          deltas: [
            {
              ops: [
                {
                  kind: 'REM',
                  rem: { itemsAsKey: true, items: [{ uri: `spotify:playlist:${remotePlaylistId}` }] }
                }
              ],
              info: { source: { client: 'WEBPLAYER' } }
            }
          ],
          wantResultingRevisions: false,
          wantSyncResult: false,
          nonces: []
        })
      });
      return;
    }

    const uri = `spotify:playlist:${remotePlaylistId}`;
    try {
      await this.apiRequest(`/me/library?uris=${encodeURIComponent(uri)}`, {
        method: 'DELETE'
      });
    } catch {
      await this.apiRequest(`/playlists/${encodeURIComponent(remotePlaylistId)}/followers`, {
        method: 'DELETE'
      });
    }
  }

  async fetchPublicPlaylistByUrl(rawUrl: string): Promise<ShiftSourcePreview> {
    const parsed = parseSpotifyUrl(rawUrl);
    if (!parsed) {
      throw new Error(
        t('Enter a valid Spotify playlist or album link (e.g., https://open.spotify.com/playlist/...)')
      );
    }

    // 1. If connected, use Pathfinder (Web) or official Spotify Web API (PKCE)
    if (this.getAuthState().isConnected) {
      try {
        if (this.isWebAuth() && parsed.kind === 'playlist') {
          const pl = await this.fetchPlaylistByPathfinder(parsed.id);
          if (pl.tracks.length > 0) {
            return {
              sourcePlatform: 'SPOTIFY',
              title: pl.title,
              description: pl.description,
              artworkUrl: pl.artworkUrl,
              sourceUrl: rawUrl.trim(),
              tracks: pl.tracks
            };
          }
        } else if (parsed.kind === 'playlist') {
          const pl = await this.apiGet<{
            name?: string;
            description?: string;
            images?: Array<{ url: string }>;
            items?: { items?: Array<{ item?: SpotifyTrackRaw | null; track?: SpotifyTrackRaw | null }> };
            tracks?: { items?: Array<{ item?: SpotifyTrackRaw | null; track?: SpotifyTrackRaw | null }> };
          }>(`/playlists/${encodeURIComponent(parsed.id)}`);
          const rawItems = pl.items?.items ?? pl.tracks?.items ?? [];
          const tracks = rawItems
            .map((i) => i.item ?? i.track)
            .filter((t): t is SpotifyTrackRaw => Boolean(t && t.id && t.name))
            .map(mapSpotifyTrack);
          if (tracks.length > 0) {
            return {
              sourcePlatform: 'SPOTIFY',
              title: pl.name ?? t('Spotify playlist'),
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
              title: alb.name ?? t('Spotify album'),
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
      throw new Error(t('Could not reach Spotify page (HTTP {0}).', resp.status));
    }
    const html = await resp.text();
    const nextDataMatch = html.match(
      /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/
    );
    if (!nextDataMatch?.[1]) {
      throw new Error(t('Could not read public Spotify playlist data.'));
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
      throw new Error(t('No tracks found in this Spotify link.'));
    }

    const artworkUrl = entity?.coverArt?.sources?.[0]?.url;
    const tracks: Track[] = rawTracks.map((raw, idx) => {
      const spId = raw.uri?.split(':').pop();
      const artistNames = (raw.subtitle ?? t('Unknown artist'))
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean);
      return {
        canonicalId: spId ? `sp:${spId}` : `sp:embed-${Date.now()}-${idx}`,
        title: raw.title ?? t('Unknown track'),
        artists: artistNames.map((name) => ({ id: `sp:${name}`, name })),
        durationMs: raw.duration ?? 0,
        artworkUrl,
        isExplicit: Boolean(raw.isExplicit),
        spotifyId: spId
      };
    });

    return {
      sourcePlatform: 'SPOTIFY',
      title: entity?.name ?? t('Spotify playlist'),
      description: entity?.subtitle,
      artworkUrl,
      sourceUrl: rawUrl.trim(),
      tracks
    };
  }

  async removeTrackFromRemotePlaylist(remotePlaylistId: string, spotifyId: string): Promise<void> {
    if (this.isWebAuth()) {
      const playlistUri = `spotify:playlist:${remotePlaylistId}`;
      const res = await this.pathfinderQuery<{
        data?: {
          playlistV2?: {
            content?: {
              items?: Array<{
                uid?: string;
                itemV2?: { data?: { uri?: string } };
              }>;
            };
          };
        };
      }>('fetchPlaylist', PF_HASH.fetchPlaylist, {
        uri: playlistUri,
        offset: 0,
        limit: 100,
        enableWatchFeedEntrypoint: false
      });
      const targetUri = `spotify:track:${spotifyId}`;
      const uids = (res.data?.playlistV2?.content?.items ?? [])
        .filter((i) => i.itemV2?.data?.uri === targetUri && i.uid)
        .map((i) => i.uid!);
      if (uids.length > 0) {
        await this.pathfinderQuery('removeFromPlaylist', PF_HASH.removeFromPlaylist, {
          playlistUri,
          uids
        });
      }
      return;
    }

    const uri = `spotify:track:${spotifyId}`;
    try {
      await this.apiRequest(`/playlists/${encodeURIComponent(remotePlaylistId)}/items`, {
        method: 'DELETE',
        body: JSON.stringify({ items: [{ uri }] })
      });
    } catch {
      await this.apiRequest(`/playlists/${encodeURIComponent(remotePlaylistId)}/tracks`, {
        method: 'DELETE',
        body: JSON.stringify({ tracks: [{ uri }] })
      });
    }
  }

  private async fetchAndSaveProfile(): Promise<void> {
    const me = await this.apiGet<{
      id: string;
      display_name?: string;
      product?: string;
      images?: Array<{ url: string }>;
    }>('/me');
    const existingProduct = this.store.getSecrets().spotifyProduct;
    const resolvedProduct =
      me.product === 'free' || me.product === 'open'
        ? 'free'
        : me.product === 'premium'
          ? 'premium'
          : existingProduct === 'free'
            ? 'free'
            : 'premium';
    this.store.updateSecrets({
      spotifyUserId: me.id,
      spotifyDisplayName: me.display_name ?? me.id,
      spotifyAvatarUrl: me.images?.[0]?.url,
      spotifyProduct: resolvedProduct
    });
  }

  async refreshProfile(): Promise<SpotifyAuthState> {
    if (this.getAuthState().isConnected) {
      if (this.isWebAuth()) {
        await this.refreshWebSessionToken().catch(() => null);
        await this.fetchWebProfile().catch(() => null);
      } else {
        await this.fetchAndSaveProfile();
      }
    }
    return this.getAuthState();
  }

  async ensurePremiumStatus(): Promise<boolean> {
    if (!this.getAuthState().isConnected) return false;
    const s = this.store.getSecrets();
    if (
      s.spotifyProduct === undefined ||
      (this.isWebAuth() && (!s.spotifyClientToken || !s.spotifyUserId))
    ) {
      await this.refreshProfile().catch(() => null);
    }
    return this.store.getSecrets().spotifyProduct === 'premium';
  }

  private async resolveEndpoints(): Promise<{ dealer: string; spclient: string }> {
    if (this.cachedEndpoints) return this.cachedEndpoints;
    try {
      const resp = await fetch('https://apresolve.spotify.com/?type=dealer&type=spclient', {
        headers: { 'User-Agent': WEB_UA }
      });
      if (resp.ok) {
        const data = (await resp.json()) as { dealer?: string[]; spclient?: string[] };
        const dealer = data.dealer?.[0]?.replace(/:443$/, '');
        const spclient = data.spclient?.[0]?.replace(/:443$/, '');
        if (dealer && spclient) {
          this.cachedEndpoints = { dealer, spclient };
          return this.cachedEndpoints;
        }
      }
    } catch {
      // fall back to default hosts
    }
    this.cachedEndpoints = { dealer: 'dealer.spotify.com', spclient: 'spclient.wg.spotify.com' };
    return this.cachedEndpoints;
  }

  private storeCluster(cluster: ConnectCluster): void {
    this.lastCluster = cluster;
    const offset = offsetFromServerTimestamp(cluster.server_timestamp_ms, Date.now());
    if (offset === null) return;
    this.serverClockOffsetMs = offset;
    this.hasPreciseClockOffset = true;
  }

  private async ensureConnectObserver(attempt = 0): Promise<{
    spclient: string;
    cluster: ConnectCluster | null;
  }> {
    const endpoints = await this.resolveEndpoints();
    if (this.dealerWs && this.dealerWs.readyState === SpotifySocket.OPEN && this.dealerConnectionId && this.lastCluster) {
      return { spclient: endpoints.spclient, cluster: this.lastCluster };
    }
    if (this.dealerReadyPromise) {
      await this.dealerReadyPromise.catch(() => null);
      if (this.lastCluster) {
        return { spclient: endpoints.spclient, cluster: this.lastCluster };
      }
    }

    const token = await this.getValidAccessToken();
    if (!token) throw new Error(t('Spotify account is not connected.'));

    this.dealerReadyPromise = new Promise<void>((resolve, reject) => {
      let settled = false;
      const done = (err?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) reject(err);
        else resolve();
      };
      const timer = setTimeout(() => done(new Error(t('Spotify Connect timed out'))), 10_000);

      try {
        const ws = new SpotifySocket(`wss://${endpoints.dealer}/?access_token=${encodeURIComponent(token)}`);
        this.dealerWs = ws;
        const keepAlive = setInterval(() => {
          if (ws.readyState === SpotifySocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }));
        }, 30_000);
        ws.addEventListener('close', () => clearInterval(keepAlive));

        ws.addEventListener('message', (event) => {
          try {
            const msg = JSON.parse(String(event.data)) as {
              uri?: string;
              headers?: Record<string, string>;
              payloads?: Array<{ cluster?: ConnectCluster }>;
            };
            const connId =
              msg.headers?.['Spotify-Connection-Id'] ?? msg.headers?.['spotify-connection-id'];
            if (connId && !this.dealerConnectionId) {
              this.dealerConnectionId = connId;
              void this.spclientRequest<ConnectCluster>(
                `https://${endpoints.spclient}/connect-state/v1/devices/hobs_${this.observerId}`,
                {
                  method: 'PUT',
                  headers: {
                    Accept: 'application/json',
                    'X-Spotify-Connection-Id': connId
                  },
                  body: JSON.stringify({
                    member_type: 'CONNECT_STATE',
                    device: {
                      device_info: {
                        capabilities: {
                          can_be_player: false,
                          hidden: true,
                          needs_full_player_state: true
                        }
                      }
                    }
                  })
                }
              )
                .then((cluster) => {
                  if (cluster) this.storeCluster(cluster);
                  done();
                })
                .catch((err) => done(err instanceof Error ? err : new Error(String(err))));
            }

            if (msg.uri?.includes('connect-state/v1/cluster') && msg.payloads?.[0]?.cluster) {
              this.storeCluster(msg.payloads[0].cluster);
              for (const wake of this.clusterWaiters) wake();
              this.clusterWaiters.clear();
            }
          } catch {
            // ignore non-JSON ping/pong frames
          }
        });

        ws.addEventListener('close', () => {
          this.dealerWs = null;
          this.dealerConnectionId = null;
          this.dealerReadyPromise = null;
          done(new Error(t('Spotify Connect connection closed')));
        });

        ws.addEventListener('error', () => {
          done(new Error(t('Spotify Connect connection error')));
        });
      } catch (err) {
        done(err instanceof Error ? err : new Error(String(err)));
      }
    }).finally(() => {
      this.dealerReadyPromise = null;
    });

    try {
      await this.dealerReadyPromise;
    } catch (err) {
      if (attempt === 0) {
        const refreshed = await this.refreshAccessToken().catch(() => null);
        if (refreshed) {
          return this.ensureConnectObserver(1);
        }
      }
      throw err;
    }
    return { spclient: endpoints.spclient, cluster: this.lastCluster };
  }

  private mapConnectDevices(cluster: ConnectCluster | null): SpotifyDevice[] {
    const devices = cluster?.devices ?? {};
    const activeId = cluster?.active_device_id;
    const embeddedId = this.embedded.getDeviceId();
    return Object.values(devices)
      // Do not duplicate the embedded engine's real Spotify Connect registration in the external device list
      .filter(
        (d) =>
          Boolean(d.device_id) &&
          !d.device_id!.startsWith('hobs_') &&
          (!embeddedId || d.device_id !== embeddedId) &&
          d.can_play !== false
      )
      .map((d) => {
        const rawType = (d.device_type ?? 'Computer').toLowerCase();
        const type = rawType.charAt(0).toUpperCase() + rawType.slice(1);
        return {
          id: d.device_id!,
          name: d.name ?? t('Spotify device'),
          type,
          isActive: d.device_id === activeId,
          volumePercent: d.capabilities?.disable_volume
            ? null
            : Math.round(((d.volume ?? 0) / 65535) * 100)
        };
      });
  }

  private resolveWebTargetDeviceId(): string | null {
    // Selected target takes priority: a refused embedded engine may still appear "active" briefly
    return (
      this.lastTargetDeviceId ??
      this.lastCluster?.active_device_id ??
      this.mapConnectDevices(this.lastCluster)[0]?.id ??
      null
    );
  }

  async getDevices(): Promise<SpotifyDevice[]> {
    let devices: SpotifyDevice[] = [];
    const embeddedId = this.embedded.getDeviceId();
    if (this.isWebAuth()) {
      const { cluster } = await this.ensureConnectObserver().catch(() => ({ cluster: null }));
      devices = this.mapConnectDevices(cluster);
    } else {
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

      devices = (data.devices ?? [])
        .filter(
          (d): d is NonNullable<typeof d> & { id: string } =>
            Boolean(d.id) && !d.is_restricted && (!embeddedId || d.id !== embeddedId)
        )
        .map((d) => ({
          id: d.id,
          name: d.name ?? t('Spotify device'),
          type: d.type ?? 'Computer',
          isActive: Boolean(d.is_active),
          volumePercent: d.volume_percent ?? null
        }));
    }

    if (this.embedded.isAvailable()) {
      const hasEmbedded = devices.some((d) => d.id === 'asio-librespot');
      if (!hasEmbedded) {
        devices.unshift({
          id: 'asio-librespot',
          name: t('ASIO (Built-in)'),
          type: 'Computer',
          isActive: this.activePlaybackMode === 'embedded' && this.embedded.isRunning(),
          volumePercent: null
        });
      }
    }

    return devices;
  }

  async playTrackForAsio(
    track: Track,
    positionMs = 0,
    preferredDeviceId?: string,
    volumePercent?: number,
    useDesktopApp = false
  ): Promise<SpotifyPlayResult> {
    const seq = ++this.playSeq;
    if (!this.getAuthState().isConnected) {
      return {
        ok: false,
        errorCode: 'NOT_CONNECTED',
        message: t('Spotify account is not connected. Connect in Settings › Connections.')
      };
    }

    const isPremium = await this.ensurePremiumStatus();
    if (!isPremium) {
      return {
        ok: false,
        errorCode: 'PREMIUM_REQUIRED',
        message: t('A Spotify Premium account is required to listen through Spotify.')
      };
    }

    let spotifyId: string | null;
    try {
      spotifyId = await this.lookupSpotifyId(track);
    } catch (err) {
      if (seq !== this.playSeq) return supersededPlayResult();
      return {
        ok: false,
        errorCode: 'PLAYBACK_FAILED',
        message: t('Spotify search failed. Check your connection and try again.'),
        detail: err instanceof Error ? err.message : String(err)
      };
    }
    if (seq !== this.playSeq) return supersededPlayResult();
    if (!spotifyId) {
      return {
        ok: false,
        errorCode: 'TRACK_NOT_FOUND',
        message: t('This song was not found in the Spotify catalog.')
      };
    }

    if (seq !== this.playSeq) return supersededPlayResult();

    const externalChoice =
      preferredDeviceId && preferredDeviceId !== 'asio-librespot' ? preferredDeviceId : undefined;
    if (!externalChoice && this.embedded.isAvailable() && !this.embeddedRefusal) {
      const embedded = await this.playEmbedded(seq, spotifyId, positionMs, volumePercent);
      // Only fall back to the Spotify app when the browser engine is missing; return other errors as-is
      if ((embedded.errorCode as string | undefined) !== 'BINARY_MISSING') return embedded;
      this.embeddedRefusal = embedded.detail ?? 'BINARY_MISSING';
      this.activePlaybackMode = 'connect';
      if (seq !== this.playSeq) return supersededPlayResult();
    }

    // Never launch the Spotify app without the user choosing it
    if (!externalChoice && this.embeddedRefusal && !useDesktopApp) {
      this.embedded.stop();
      return {
        ok: false,
        errorCode: 'FALLBACK_CHOICE_REQUIRED',
        message: browserRefusalMessage(this.embeddedRefusal),
        spotifyId,
        detail: this.embeddedRefusal
      };
    }

    this.embedded.stop();
    this.activePlaybackMode = 'connect';

    const listExternal = async () =>
      (await this.getDevices().catch((): SpotifyDevice[] => [])).filter(
        (d) => d.id !== 'asio-librespot'
      );
    let externalDevices = await listExternal();
    let chosen = externalDevices.find((d) => d.id === externalChoice);

    if (!chosen && this.embeddedRefusal) {
      // Never send audio automatically to a phone or TV: pick the app on this computer
      chosen = pickThisComputer(externalDevices);
      if (!chosen && (await this.desktop.launch())) {
        const deadline = Date.now() + this.desktop.waitMs;
        while (!chosen && Date.now() < deadline && seq === this.playSeq) {
          await new Promise((r) => setTimeout(r, this.desktop.pollMs));
          externalDevices = await listExternal();
          chosen = pickThisComputer(externalDevices);
        }
      }
    } else if (!chosen) {
      chosen =
        externalDevices.find((d) => d.isActive) ??
        externalDevices.find((d) => d.type === 'Computer') ??
        externalDevices[0];
    }
    if (seq !== this.playSeq) return supersededPlayResult();

    if (!chosen && !externalChoice && !this.embeddedRefusal && !this.embedded.isAvailable()) {
      // No browser engine and no open Spotify device: ask user to choose YouTube Music / Spotify app
      this.embeddedRefusal = 'BINARY_MISSING';
      return {
        ok: false,
        errorCode: 'FALLBACK_CHOICE_REQUIRED',
        message: browserRefusalMessage(this.embeddedRefusal),
        spotifyId,
        detail: this.embeddedRefusal
      };
    }

    if (!chosen) {
      return {
        ok: false,
        errorCode: 'NO_ACTIVE_DEVICE',
        message: this.embeddedRefusal
          ? t('Spotify app was not found on this computer. Open Spotify, sign in, and try again.')
          : this.embedded.isAvailable()
            ? t('No active Spotify device found. Open Spotify and try again.')
            : t('Microsoft Edge or Google Chrome is required to play Spotify inside ASIO.'),
        ...(this.embeddedRefusal ? { detail: this.embeddedRefusal } : {})
      };
    }
    this.lastTargetDeviceId = chosen.id;
    const isSuperseded = () => seq !== this.playSeq;

    try {
      if (this.isWebAuth()) {
        const { spclient } = await this.ensureConnectObserver();
        if (isSuperseded()) return supersededPlayResult();
        this.lastTargetDeviceId = chosen.id;
        const version = this.store.getSecrets().spotifyClientVersion || DEFAULT_WEB_CLIENT_VERSION;
        const trackUri = `spotify:track:${spotifyId}`;
        if (typeof volumePercent === 'number') {
          await this.setPlaybackVolumeForConnect(chosen.id, volumePercent).catch(() => {});
          if (isSuperseded()) return supersededPlayResult();
        }
        const sendPlay = () => this.spclientRequest(
          `https://${spclient}/connect-state/v1/player/command/from/${this.observerId}/to/${encodeURIComponent(chosen.id)}`,
          {
            method: 'POST',
            body: JSON.stringify({
              command: {
                endpoint: 'play',
                context: {
                  uri: trackUri,
                  url: `context://${trackUri}`,
                  metadata: {}
                },
                play_origin: {
                  feature_identifier: 'harmony',
                  feature_version: version
                },
                options: {
                  license: 'premium',
                  skip_to: { track_uri: trackUri },
                  seek_to: Math.max(0, Math.round(positionMs)),
                    player_options_override: {}
                }
              }
            })
          },
          0,
          isSuperseded
        );
        await sendPlay();
        if (this.embeddedRefusal && !(await this.waitUntilPlayingOn(chosen.id, seq))) {
          if (seq !== this.playSeq) return supersededPlayResult();
          await sendPlay();
          if (!(await this.waitUntilPlayingOn(chosen.id, seq))) {
            if (seq !== this.playSeq) return supersededPlayResult();
            throw new Error(t('Spotify app did not start playing.'));
          }
        }
        // Volume sent earlier can be lost when playback transfers from another device
        if (isSuperseded()) return supersededPlayResult();
        if (this.embeddedRefusal && typeof volumePercent === 'number') {
          await this.setPlaybackVolumeForConnect(chosen.id, volumePercent).catch(() => {});
        }
      } else {
        await this.apiRequest(
          `/me/player/play?device_id=${encodeURIComponent(chosen.id)}`,
          {
            method: 'PUT',
            body: JSON.stringify({
              uris: [`spotify:track:${spotifyId}`],
              position_ms: Math.max(0, Math.round(positionMs))
            })
          },
          0,
          isSuperseded
        );
      }
      if (isSuperseded()) return supersededPlayResult();
    } catch (err) {
      if (isSuperseded()) return supersededPlayResult();
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('PREMIUM_REQUIRED')) {
        this.store.updateSecrets({ spotifyProduct: 'free' });
        return {
          ok: false,
          errorCode: 'PREMIUM_REQUIRED',
          message: t('A Spotify Premium account is required to listen through Spotify.')
        };
      }
      if (msg.includes('HTTP 404') || msg.includes('NO_ACTIVE_DEVICE')) {
        return {
          ok: false,
          errorCode: 'NO_ACTIVE_DEVICE',
          message: t('No active Spotify device found. Open Spotify and try again.')
        };
      }
      return {
        ok: false,
        errorCode: 'PLAYBACK_FAILED',
        message: t('Could not start Spotify playback. Make sure the Spotify app is open.'),
        detail: msg
      };
    }

    if (typeof volumePercent === 'number' && !this.isWebAuth()) {
      void this.setPlaybackVolume(volumePercent).catch(() => {});
    }

    return {
      ok: true,
      deviceId: chosen.id,
      deviceName: chosen.name,
      spotifyId
    };
  }

  private async playEmbedded(
    seq: number,
    spotifyId: string,
    positionMs: number,
    volumePercent?: number
  ): Promise<SpotifyPlayResult> {
    this.embeddedPlaysInFlight++;
    // Pause/seek/volume commands during loading apply to this request
    this.activePlaybackMode = 'embedded';
    const intent = { spotifyId, positionMs, deviceId: null as string | null };
    this.lastEmbedded = intent;
    this.requestedEmbeddedVolume = volumePercent;
    try {
      const result = await this.loadEmbedded(seq, intent);
      return seq === this.playSeq ? result : supersededPlayResult();
    } finally {
      this.embeddedPlaysInFlight--;
    }
  }

  /**
   * Preserves the latest target volume (including 0) when restarting the same track;
   * a command issued before initial startup finishes may not be in `lastEmbeddedVolume` yet.
   */
  private restartVolume(): number | undefined {
    return this.requestedEmbeddedVolume ?? this.lastEmbeddedVolume ?? undefined;
  }

  private async loadEmbedded(
    seq: number,
    intent: { spotifyId: string; positionMs: number; deviceId: string | null }
  ): Promise<SpotifyPlayResult> {
    const { spotifyId } = intent;
    const wasRunning = this.embedded.isRunning() && Boolean(this.embedded.getDeviceId());
    let remoteDeviceId = wasRunning ? this.embedded.getDeviceId()! : '';

    if (!wasRunning) {
      const auth = await this.buildEmbeddedAuth();
      if (seq !== this.playSeq) return supersededPlayResult();
      if (!auth) {
        return {
          ok: false,
          errorCode: 'ENGINE_AUTH_REQUIRED',
          message: t('Spotify session not found. Sign in again in Settings › Connections.'),
          detail: 'AUTH_MISSING: sp_dc cookie missing'
        };
      }

      const started = await this.embedded.ensureStarted(auth).catch(
        (err): SpotifyWebEngineStartResult => ({
          ok: false,
          reason: 'START_FAILED',
          detail: err instanceof Error ? err.message : String(err)
        })
      );
      if (seq !== this.playSeq) return supersededPlayResult();
      if (!started.ok) {
        if (started.reason === 'BINARY_MISSING') {
          return {
            ok: false,
            errorCode: 'BINARY_MISSING' as unknown as SpotifyPlayResult['errorCode'],
            detail: started.detail
          };
        }
        return embeddedFailureResult(started);
      }
      remoteDeviceId = started.deviceId;
    }

    this.lastTargetDeviceId = remoteDeviceId;
    const volumePercent = this.requestedEmbeddedVolume;
    const shouldSetVolume =
      typeof volumePercent === 'number' && (!wasRunning || volumePercent !== this.lastEmbeddedVolume);
    /** If volume changed during setup (e.g., mute lock), do not write back the old value. */
    const latestVolume = () => this.requestedEmbeddedVolume ?? volumePercent!;

    const isSuperseded = () => seq !== this.playSeq;

    const licenseMark = this.embedded.getLicenseResultCount?.() ?? 0;
    try {
      if (this.isWebAuth()) {
        const { spclient } = await this.ensureConnectObserver();
        if (isSuperseded()) return supersededPlayResult();
        this.lastTargetDeviceId = remoteDeviceId;
        const version = this.store.getSecrets().spotifyClientVersion || DEFAULT_WEB_CLIENT_VERSION;
        const trackUri = `spotify:track:${spotifyId}`;
        if (!wasRunning && shouldSetVolume) {
          await this.setPlaybackVolumeForConnect(remoteDeviceId, latestVolume()).catch(() => {});
          // If a newer request arrived while setting volume, do not send the old track
          if (isSuperseded()) return supersededPlayResult();
        }
        const sendPlay = () =>
          this.spclientRequest(
            `https://${spclient}/connect-state/v1/player/command/from/${this.observerId}/to/${encodeURIComponent(remoteDeviceId)}`,
            {
              method: 'POST',
              body: JSON.stringify({
                command: {
                  endpoint: 'play',
                  context: {
                    uri: trackUri,
                    url: `context://${trackUri}`,
                    metadata: {}
                  },
                  play_origin: {
                    feature_identifier: 'harmony',
                    feature_version: version
                  },
                  options: {
                    license: 'premium',
                    skip_to: { track_uri: trackUri },
                    seek_to: Math.max(0, Math.round(intent.positionMs)),
                    player_options_override: {}
                  }
                }
              })
            },
            0,
            isSuperseded
          );

        if (wasRunning) {
          await Promise.all([
            sendPlay(),
            shouldSetVolume
              ? this.setPlaybackVolumeForConnect(remoteDeviceId, latestVolume()).catch(() => {})
              : Promise.resolve()
          ]);
        } else {
          await sendPlay();
          if (!(await this.waitUntilPlayingOn(remoteDeviceId, seq, spotifyId))) {
            if (seq !== this.playSeq) return supersededPlayResult();
            await sendPlay();
            if (!(await this.waitUntilPlayingOn(remoteDeviceId, seq))) {
              if (seq !== this.playSeq) return supersededPlayResult();
              throw new Error(t(EMBEDDED_NOT_PLAYING));
            }
          }
          if (isSuperseded()) return supersededPlayResult();
          if (shouldSetVolume) {
            await this.setPlaybackVolumeForConnect(remoteDeviceId, latestVolume()).catch(() => {});
          }
        }
      } else {
        const vol = shouldSetVolume ? Math.max(0, Math.min(100, Math.round(latestVolume()))) : 0;
        await Promise.all([
          this.apiRequest(
            `/me/player/play?device_id=${encodeURIComponent(remoteDeviceId)}`,
            {
              method: 'PUT',
              body: JSON.stringify({
                uris: [`spotify:track:${spotifyId}`],
                position_ms: Math.max(0, Math.round(intent.positionMs))
              })
            },
            0,
            isSuperseded
          ),
          shouldSetVolume
            ? this.apiRequest(
                `/me/player/volume?volume_percent=${vol}&device_id=${encodeURIComponent(remoteDeviceId)}`,
                { method: 'PUT' }
              ).catch(() => {})
            : Promise.resolve()
        ]);
      }
      if (seq !== this.playSeq) return supersededPlayResult();
      // If the license is denied, Spotify skips the track and plays its own recommendations: stop engine immediately
      const license = this.embedded.waitForLicenseResult
        ? await this.embedded.waitForLicenseResult(licenseMark, LICENSE_WAIT_MS)
        : 'unknown';
      if (seq !== this.playSeq) return supersededPlayResult();
      if (license === 'denied') {
        this.embedded.stop();
        this.embeddedRefusal = LICENSE_DENIED;
        this.activePlaybackMode = 'connect';
        return {
          ok: false,
          errorCode: 'FALLBACK_CHOICE_REQUIRED',
          message: browserRefusalMessage(LICENSE_DENIED),
          spotifyId,
          detail: LICENSE_DENIED
        };
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      if (seq !== this.playSeq) return supersededPlayResult();
      if (/PREMIUM_REQUIRED|premium/i.test(detail)) {
        this.store.updateSecrets({ spotifyProduct: 'free' });
        return {
          ok: false,
          errorCode: 'PREMIUM_REQUIRED',
          message: t('A Spotify Premium account is required to listen through Spotify.'),
          detail
        };
      }
      return {
        ok: false,
        errorCode: 'PLAYBACK_FAILED',
        message: t('Built-in Spotify player could not start the song. Try again.'),
        detail
      };
    }

    if (typeof volumePercent === 'number') {
      this.lastEmbeddedVolume = latestVolume();
    }
    this.activePlaybackMode = 'embedded';
    intent.deviceId = remoteDeviceId;
    this.embedded.touchActivity();
    return {
      ok: true,
      deviceId: 'asio-librespot',
      deviceName: t('ASIO (Built-in)'),
      spotifyId
    };
  }

  private async setPlaybackVolumeForConnect(deviceId: string, volumePercent: number) {
    const { spclient } = await this.ensureConnectObserver();
    const vol = Math.max(0, Math.min(100, Math.round(volumePercent)));
    await this.spclientRequest(
      `https://${spclient}/connect-state/v1/connect/volume/from/${this.observerId}/to/${encodeURIComponent(deviceId)}`,
      { method: 'PUT', body: JSON.stringify({ volume: Math.round((vol / 100) * 65535) }) }
    );
  }

  /** Waits until Spotify's reported state shows the target device is actually playing. */
  private async waitUntilPlayingOn(
    deviceId: string,
    seq: number,
    spotifyId?: string
  ): Promise<boolean> {
    const deadline = Date.now() + Math.min(3500, Math.max(1200, this.desktop.pollMs * 6));
    while (Date.now() < deadline && seq === this.playSeq) {
      const state = this.lastCluster?.player_state;
      if (
        this.lastCluster?.active_device_id === deviceId &&
        state?.is_playing &&
        !state.is_paused &&
        (!spotifyId || !state.track?.uri || state.track.uri.endsWith(`:${spotifyId}`))
      ) {
        return true;
      }
      const stepMs = Math.min(250, Math.max(50, Math.round(this.desktop.pollMs / 4)));
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          this.clusterWaiters.delete(wake);
          resolve();
        }, stepMs);
        const wake = () => {
          clearTimeout(timer);
          this.clusterWaiters.delete(wake);
          resolve();
        };
        this.clusterWaiters.add(wake);
      });
    }
    return false;
  }

  async pausePlayback(): Promise<void> {
    this.playSeq++;
    // 403/404: already paused or no device. Other errors are surfaced to the UI.
    const ignoreAlreadyStopped = (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('HTTP 403') || msg.includes('HTTP 404')) return;
      throw err;
    };
    if (this.activePlaybackMode === 'embedded') {
      const targetId = this.embedded.getDeviceId();
      if (!this.embedded.isRunning() || !targetId) return;
      this.embedded.touchActivity();
      if (this.isWebAuth()) {
        const { spclient } = await this.ensureConnectObserver();
        await this.spclientRequest(
          `https://${spclient}/connect-state/v1/player/command/from/${this.observerId}/to/${encodeURIComponent(targetId)}`,
          {
            method: 'POST',
            body: JSON.stringify({ command: { endpoint: 'pause' } })
          }
        ).catch(ignoreAlreadyStopped);
        return;
      }
      await this.apiRequest(`/me/player/pause?device_id=${encodeURIComponent(targetId)}`, {
        method: 'PUT'
      }).catch(ignoreAlreadyStopped);
      return;
    }
    if (this.isWebAuth()) {
      const { spclient } = await this.ensureConnectObserver();
      const targetId = this.resolveWebTargetDeviceId();
      if (!targetId) return;
      await this.spclientRequest(
        `https://${spclient}/connect-state/v1/player/command/from/${this.observerId}/to/${encodeURIComponent(targetId)}`,
        {
          method: 'POST',
          body: JSON.stringify({ command: { endpoint: 'pause' } })
        }
      ).catch(ignoreAlreadyStopped);
      return;
    }

    await this.apiRequest('/me/player/pause', { method: 'PUT' }).catch(ignoreAlreadyStopped);
  }

  async resumePlayback(deviceId?: string): Promise<void> {
    if (this.activePlaybackMode === 'embedded') {
      const targetId = this.embedded.getDeviceId();
      // Do not send "resume" to a fresh (empty) device or an unloaded track
      if (this.embedded.isRunning() && targetId && this.lastEmbedded?.deviceId === targetId) {
        this.embedded.touchActivity();
        if (this.isWebAuth()) {
          const { spclient } = await this.ensureConnectObserver();
          await this.spclientRequest(
            `https://${spclient}/connect-state/v1/player/command/from/${this.observerId}/to/${encodeURIComponent(targetId)}`,
            {
              method: 'POST',
              body: JSON.stringify({ command: { endpoint: 'resume' } })
            }
          );
          return;
        }
        await this.apiRequest(`/me/player/play?device_id=${encodeURIComponent(targetId)}`, {
          method: 'PUT'
        });
        return;
      }
      const last = this.lastEmbedded;
      if (!last) return;
      const result = await this.playEmbedded(
        ++this.playSeq,
        last.spotifyId,
        last.positionMs,
        this.restartVolume()
      );
      if (!result.ok && result.errorCode !== 'SUPERSEDED') {
        throw new Error(result.detail || result.message);
      }
      return;
    }
    if (this.isWebAuth()) {
      const { spclient } = await this.ensureConnectObserver();
      const targetId = deviceId ?? this.resolveWebTargetDeviceId();
      if (!targetId) return;
      await this.spclientRequest(
        `https://${spclient}/connect-state/v1/player/command/from/${this.observerId}/to/${encodeURIComponent(targetId)}`,
        {
          method: 'POST',
          body: JSON.stringify({ command: { endpoint: 'resume' } })
        }
      );
      return;
    }

    const qs = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
    await this.apiRequest(`/me/player/play${qs}`, { method: 'PUT' });
  }

  async seekPlayback(positionMs: number): Promise<void> {
    const pos = Math.max(0, Math.round(positionMs));
    if (this.activePlaybackMode === 'embedded') {
      if (this.lastEmbedded) this.lastEmbedded.positionMs = pos;
      const targetId = this.embedded.getDeviceId();
      if (!this.embedded.isRunning() || !targetId) return;
      this.embedded.touchActivity();
      if (this.isWebAuth()) {
        const { spclient } = await this.ensureConnectObserver();
        await this.spclientRequest(
          `https://${spclient}/connect-state/v1/player/command/from/${this.observerId}/to/${encodeURIComponent(targetId)}`,
          {
            method: 'POST',
            body: JSON.stringify({ command: { endpoint: 'seek_to', value: pos } })
          }
        );
        return;
      }
      await this.apiRequest(
        `/me/player/seek?position_ms=${pos}&device_id=${encodeURIComponent(targetId)}`,
        { method: 'PUT' }
      );
      return;
    }
    if (this.isWebAuth()) {
      const { spclient } = await this.ensureConnectObserver();
      const targetId = this.resolveWebTargetDeviceId();
      if (!targetId) return;
      await this.spclientRequest(
        `https://${spclient}/connect-state/v1/player/command/from/${this.observerId}/to/${encodeURIComponent(targetId)}`,
        {
          method: 'POST',
          body: JSON.stringify({ command: { endpoint: 'seek_to', value: pos } })
        }
      );
      return;
    }

    await this.apiRequest(`/me/player/seek?position_ms=${pos}`, { method: 'PUT' });
  }

  async setPlaybackVolume(volumePercent: number): Promise<void> {
    const vol = Math.max(0, Math.min(100, Math.round(volumePercent)));
    if (this.activePlaybackMode === 'embedded') {
      this.requestedEmbeddedVolume = vol;
      const targetId = this.embedded.getDeviceId();
      if (!this.embedded.isRunning() || !targetId) {
        if (this.lastEmbeddedVolume !== null) this.lastEmbeddedVolume = vol;
        return;
      }
      this.lastEmbeddedVolume = vol;
      this.embedded.touchActivity();
      if (this.isWebAuth()) {
        await this.setPlaybackVolumeForConnect(targetId, vol);
        return;
      }
      await this.apiRequest(
        `/me/player/volume?volume_percent=${vol}&device_id=${encodeURIComponent(targetId)}`,
        { method: 'PUT' }
      );
      return;
    }
    if (this.isWebAuth()) {
      const { spclient } = await this.ensureConnectObserver();
      const targetId = this.resolveWebTargetDeviceId();
      if (!targetId) return;
      const connectVol = Math.round((vol / 100) * 65535);
      await this.spclientRequest(
        `https://${spclient}/connect-state/v1/connect/volume/from/${this.observerId}/to/${encodeURIComponent(targetId)}`,
        {
          method: 'PUT',
          body: JSON.stringify({ volume: connectVol })
        }
      );
      return;
    }

    await this.apiRequest(`/me/player/volume?volume_percent=${vol}`, { method: 'PUT' });
  }

  async getPlaybackState(): Promise<SpotifyPlaybackState | null> {
    if (this.activePlaybackMode === 'embedded') {
      if (!this.embedded.isRunning()) return null;
      const embeddedId = this.embedded.getDeviceId();
      if (!embeddedId) return null;

      let state: SpotifyPlaybackState | null = null;
      if (this.isWebAuth()) {
        await this.ensureConnectObserver().catch(() => null);
        const ps = this.lastCluster?.player_state;
        const activeId = this.lastCluster?.active_device_id;
        if (ps && activeId === embeddedId) {
          const isPlaying = Boolean(ps.is_playing && !ps.is_paused);
          const dur = Number(ps.duration ?? 0);
          const progressMs = connectProgressMs(ps, Date.now() + this.serverClockOffsetMs);
          state = {
            isPlaying,
            progressMs,
            durationMs: dur,
            trackId: ps.track?.uri?.split(':').pop(),
            deviceId: 'asio-librespot',
            deviceName: t('ASIO (Built-in)')
          };
        }
      } else {
        const data = await this.apiRequest<{
          is_playing?: boolean;
          progress_ms?: number | null;
          item?: { id?: string; duration_ms?: number } | null;
          device?: { id?: string | null; name?: string } | null;
        }>('/me/player');
        if (data && data.device?.id === embeddedId) {
          state = {
            isPlaying: Boolean(data.is_playing),
            progressMs: data.progress_ms ?? 0,
            durationMs: data.item?.duration_ms ?? 0,
            trackId: data.item?.id,
            deviceId: 'asio-librespot',
            deviceName: t('ASIO (Built-in)')
          };
        }
      }

      if (
        this.embeddedPlaysInFlight === 0 &&
        state?.trackId &&
        this.lastEmbedded?.spotifyId === state.trackId
      ) {
        this.lastEmbedded.positionMs = state.progressMs;
      }
      if (state?.isPlaying) this.embedded.touchActivity();
      return state;
    }
    if (this.isWebAuth()) {
      await this.ensureConnectObserver().catch(() => null);
      const ps = this.lastCluster?.player_state;
      if (!ps) return null;
      const activeNow = this.lastCluster?.active_device_id;
      if (this.lastTargetDeviceId && activeNow && activeNow !== this.lastTargetDeviceId) {
        return null;
      }
      const isPlaying = Boolean(ps.is_playing && !ps.is_paused);
      const dur = Number(ps.duration ?? 0);
      const progressMs = connectProgressMs(ps, Date.now() + this.serverClockOffsetMs);
      const activeId = this.lastCluster?.active_device_id;
      const activeDev = activeId ? this.lastCluster?.devices?.[activeId] : undefined;
      return {
        isPlaying,
        progressMs,
        durationMs: dur,
        trackId: ps.track?.uri?.split(':').pop(),
        deviceId: activeId,
        deviceName: activeDev?.name
      };
    }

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

  // --- Catalog: artist, album, full search (web login only) ---

  private requireWebAuth(): void {
    if (!this.getAuthState().isConnected) throw new Error(t('Spotify account is not connected.'));
    if (!this.isWebAuth()) throw new Error(t(WEB_LOGIN_REQUIRED));
  }

  async getArtistPage(artistId: string): Promise<ArtistPageData> {
    if (!isSpotifyId(artistId)) throw new Error(t('Invalid Spotify artist ID.'));
    this.requireWebAuth();
    const res = await this.pathfinderQuery('queryArtistOverview', PF_HASH.queryArtistOverview, {
      uri: `spotify:artist:${artistId}`,
      locale: '',
      includePrerelease: true
    });
    const page = parseArtistOverview(res, artistId);
    if (!page) throw new Error(t('Could not load artist information.'));
    return page;
  }

  async getAlbumPage(albumId: string): Promise<AlbumPageData> {
    if (!isSpotifyId(albumId)) throw new Error(t('Invalid Spotify album ID.'));
    this.requireWebAuth();
    const fetchPage = (offset: number) =>
      this.pathfinderQuery<{ data?: { albumUnion?: { tracksV2?: { totalCount?: number } } } }>(
        'getAlbum',
        PF_HASH.getAlbum,
        { uri: `spotify:album:${albumId}`, locale: '', offset, limit: ALBUM_PAGE_SIZE }
      );
    const first = await fetchPage(0);
    const page = parseAlbum(first, albumId);
    if (!page) throw new Error(t('Could not load album information.'));
    const total = Number(first.data?.albumUnion?.tracksV2?.totalCount ?? page.tracks.length);
    // Long albums (compilations) are paginated
    for (let offset = ALBUM_PAGE_SIZE; offset < total && offset < 1000; offset += ALBUM_PAGE_SIZE) {
      const more = parseAlbum(await fetchPage(offset), albumId);
      if (!more || more.tracks.length === 0) break;
      page.tracks.push(...more.tracks);
    }
    return page;
  }

  async searchCatalog(query: string, limit = 10): Promise<CatalogSearchResult> {
    const searchTerm = query.trim();
    if (!searchTerm) return { albums: [], artists: [], playlists: [] };
    this.requireWebAuth();
    const res = await this.pathfinderQuery('searchDesktop', PF_HASH.searchDesktop, {
      searchTerm,
      offset: 0,
      limit,
      numberOfTopResults: 5,
      includeAudiobooks: false,
      includeArtistHasConcertsField: false,
      includePreReleases: false,
      includeLocalConcertsField: false,
      includeAuthors: false
    });
    return parseCatalogSearch(res);
  }

  /** Finds an artist without a known ID (YouTube, local file) by name; requires an exact name match. */
  async findArtistId(name: string): Promise<string | null> {
    const wanted = normalizeArtist(name);
    if (!wanted) return null;
    const { artists } = await this.searchCatalog(name, 5);
    return artists.find((a) => normalizeArtist(a.name) === wanted)?.id ?? null;
  }

  async findAlbumId(title: string, artistName: string): Promise<string | null> {
    const wantedTitle = normalizeTitle(title);
    const wantedArtist = normalizeArtist(artistName);
    if (!wantedTitle) return null;
    const { albums } = await this.searchCatalog(`${title} ${artistName}`.trim(), 10);
    const sameTitle = albums.filter((a) => normalizeTitle(a.title) === wantedTitle);
    return (
      sameTitle.find((a) => normalizeArtist(a.artistNames ?? '').includes(wantedArtist))?.id ??
      (wantedArtist ? null : sameTitle[0]?.id ?? null)
    );
  }

  private async setLibraryItem(uri: string, saved: boolean): Promise<void> {
    this.requireWebAuth();
    if (saved) {
      await this.pathfinderQuery('addToLibrary', PF_HASH.addToLibrary, {
        libraryItemUris: [uri],
        interactionId: null
      });
    } else {
      await this.pathfinderQuery('removeFromLibrary', PF_HASH.removeFromLibrary, {
        libraryItemUris: [uri]
      });
    }
  }

  /** Saved albums and followed artists in library (web login only). */
  async getSavedLibrary(): Promise<{ albums: CatalogAlbumSummary[]; artists: CatalogArtistSummary[] }> {
    this.requireWebAuth();
    const query = (filter: 'Albums' | 'Artists') =>
      this.pathfinderQuery('libraryV3', PF_HASH.libraryV3, {
        filters: [filter],
        order: null,
        textFilter: '',
        features: ['LIKED_SONGS', 'YOUR_EPISODES_V2', 'PRERELEASES', 'EVENTS'],
        limit: 100,
        offset: 0,
        flatten: true,
        expandedFolders: [],
        folderUri: null,
        includeFoldersWhenFlattening: false
      });
    const [albums, artists] = await Promise.all([query('Albums'), query('Artists')]);
    return { albums: parseSavedLibrary(albums).albums, artists: parseSavedLibrary(artists).artists };
  }

  async setArtistFollowed(artistId: string, follow: boolean): Promise<void> {
    if (!isSpotifyId(artistId)) throw new Error(t('Invalid Spotify artist ID.'));
    await this.setLibraryItem(`spotify:artist:${artistId}`, follow);
  }

  async setAlbumSaved(albumId: string, saved: boolean): Promise<void> {
    if (!isSpotifyId(albumId)) throw new Error(t('Invalid Spotify album ID.'));
    await this.setLibraryItem(`spotify:album:${albumId}`, saved);
  }

  /** Fetches metadata for a track started on another device (uses official API without web login). */
  async getTrack(trackId: string): Promise<Track | null> {
    if (!isSpotifyId(trackId)) return null;
    if (this.lastEmbedded && this.lastCluster?.player_state?.track?.uri?.endsWith(`:${trackId}`)) {
      this.lastEmbedded.spotifyId = trackId;
    }
    if (!this.isWebAuth()) {
      return mapSpotifyTrack(await this.apiGet<SpotifyTrackRaw>(`/tracks/${trackId}`));
    }
    const res = await this.pathfinderQuery('getTrack', PF_HASH.getTrack, {
      uri: `spotify:track:${trackId}`
    });
    return parseTrackUnion(res);
  }

  async searchTracks(query: string, limit = 20): Promise<Track[]> {
    if (this.isWebAuth()) {
      const res = await this.pathfinderQuery<{
        data?: {
          searchV2?: {
            tracksV2?: {
              items?: Array<{ item?: { data?: PathfinderTrackData } }>;
            };
          };
        };
      }>('searchTracks', PF_HASH.searchTracks, {
        searchTerm: query,
        offset: 0,
        limit,
        numberOfTopResults: 5,
        includeAudiobooks: false
      });
      return (res.data?.searchV2?.tracksV2?.items ?? [])
        .map((entry) => entry.item?.data)
        .filter((d): d is PathfinderTrackData => Boolean(d && d.__typename === 'Track'))
        .map((d) => mapPathfinderTrack(d.uri, d))
        .filter((t): t is Track => Boolean(t));
    }

    const encoded = encodeURIComponent(query);
    const data = await this.apiGet<{ tracks?: { items?: SpotifyTrackRaw[] } }>(
      `/search?q=${encoded}&type=track&limit=${limit}`
    );
    return (data.tracks?.items ?? []).map(mapSpotifyTrack);
  }

  private async fetchPlaylistByPathfinder(playlistId: string): Promise<{
    title: string;
    description?: string;
    artworkUrl?: string;
    revisionId?: string;
    totalCount?: number;
    tracks: Track[];
  }> {
    const res = await this.pathfinderQuery<{
      data?: {
        playlistV2?: {
          name?: string;
          description?: string;
          revisionId?: string;
          images?: { items?: Array<{ sources?: Array<{ url?: string }> }> };
          content?: {
            totalCount?: number;
            items?: Array<{
              itemV2?: { __typename?: string; data?: PathfinderTrackData };
            }>;
          };
        };
      };
    }>('fetchPlaylist', PF_HASH.fetchPlaylist, {
      uri: `spotify:playlist:${playlistId}`,
      offset: 0,
      limit: 100,
      enableWatchFeedEntrypoint: false
    });

    const pl = res.data?.playlistV2;
    const tracks = (pl?.content?.items ?? [])
      .map((i) => i.itemV2?.data)
      .filter((d): d is PathfinderTrackData => Boolean(d && d.__typename === 'Track'))
      .map((d) => mapPathfinderTrack(d.uri, d))
      .filter((t): t is Track => Boolean(t));

    return {
      title: pl?.name ?? t('Spotify playlist'),
      description: pl?.description,
      artworkUrl: pl?.images?.items?.[0]?.sources?.[0]?.url,
      revisionId: pl?.revisionId,
      totalCount: pl?.content?.totalCount,
      tracks
    };
  }

  async fetchDiscoverFeed(): Promise<DiscoverSection[]> {
    if (!this.getAuthState().isConnected) return [];

    if (!this.isWebAuth()) {
      const sections: DiscoverSection[] = [];
      const [topRes, recentRes] = await Promise.allSettled([
        this.apiGet<{ items?: SpotifyTrackRaw[] }>('/me/top/tracks?limit=12&time_range=short_term'),
        this.apiGet<{ items?: Array<{ track?: SpotifyTrackRaw }> }>(
          '/me/player/recently-played?limit=12'
        )
      ]);
      if (topRes.status === 'fulfilled') {
        const tracks = (topRes.value.items ?? []).filter((t) => t?.id).map(mapSpotifyTrack);
        if (tracks.length > 0) {
          sections.push({
            id: 'sp-discover-top',
            title: t('Spotify · Your top tracks'),
            source: 'SPOTIFY',
            tracks
          });
        }
      }
      if (recentRes.status === 'fulfilled') {
        const dedup = new Map<string, Track>();
        for (const item of recentRes.value.items ?? []) {
          if (item.track?.id) {
            const mapped = mapSpotifyTrack(item.track);
            if (!dedup.has(mapped.canonicalId)) dedup.set(mapped.canonicalId, mapped);
          }
        }
        const tracks = Array.from(dedup.values()).slice(0, 12);
        if (tracks.length > 0) {
          sections.push({
            id: 'sp-discover-recent',
            title: t('Spotify · Recently played'),
            source: 'SPOTIFY',
            tracks
          });
        }
      }
      return sections;
    }

    const sections: DiscoverSection[] = [];
    const snap = this.store.getLibrarySnapshot();
    const mixRegex =
      /haftal[ıi]k ke[şs]if|discover weekly|daily mix|günlük mix|yeni m[üu]zik radar|release radar|tekrar tekrar|on repeat|radar/i;
    const discoverPlaylists = snap.playlists
      .filter((p) => p.source === 'SPOTIFY' && p.tracks.length > 0 && mixRegex.test(p.title))
      .slice(0, 2);

    for (const pl of discoverPlaylists) {
      sections.push({
        id: `sp-mix-${pl.remoteId ?? pl.id}`,
        title: `Spotify · ${pl.title}`,
        subtitle: pl.description,
        source: 'SPOTIFY',
        tracks: pl.tracks.slice(0, 12)
      });
    }

    const seedTracks = [
      ...snap.favorites,
      ...snap.recentTracks,
      ...snap.playlists.filter((p) => p.source === 'SPOTIFY').flatMap((p) => p.tracks)
    ];
    const seedArtists: string[] = [];
    const seenArtists = new Set<string>();
    const recentIds = new Set(snap.recentTracks.slice(0, 8).map((t) => t.canonicalId));
    for (const t of seedTracks) {
      const name = t.artists[0]?.name?.trim();
      if (
        name &&
        name !== 'Unknown artist' &&
        // Placeholder saved by earlier Turkish builds
        name !== 'Bilinmeyen Sanatçı' &&
        name !== 'Bilinmeyen Sanatçı' &&
        !seenArtists.has(name.toLowerCase())
      ) {
        seenArtists.add(name.toLowerCase());
        seedArtists.push(name);
      }
      if (seedArtists.length >= 3) break;
    }

    if (seedArtists.length > 0) {
      const searchResults = await Promise.allSettled(
        seedArtists.map((artist) => this.searchTracks(artist, 8))
      );
      const dedup = new Map<string, Track>();
      for (const res of searchResults) {
        if (res.status !== 'fulfilled') continue;
        for (const t of res.value) {
          if (!recentIds.has(t.canonicalId) && !dedup.has(t.canonicalId)) {
            dedup.set(t.canonicalId, t);
          }
        }
      }
      const tracks = Array.from(dedup.values()).slice(0, 12);
      if (tracks.length > 0) {
        sections.push({
          id: 'sp-discover-personal',
          title: t('Spotify · Discover for you'),
          subtitle: t('Based on {0}', seedArtists.join(', ')),
          source: 'SPOTIFY',
          tracks
        });
      }
    }

    return sections;
  }

  async syncUserPlaylists(): Promise<Playlist[]> {
    if (this.isWebAuth()) {
      const libRes = await this.pathfinderQuery<{
        data?: {
          me?: {
            libraryV3?: {
              items?: Array<{
                item?: {
                  __typename?: string;
                  _uri?: string;
                  data?: {
                    __typename?: string;
                    uri?: string;
                    name?: string;
                    description?: string;
                    revisionId?: string;
                    images?: { items?: Array<{ sources?: Array<{ url?: string }> }> };
                  };
                };
              }>;
            };
          };
        };
      }>('libraryV3', PF_HASH.libraryV3, {
        filters: ['Playlists'],
        order: null,
        textFilter: '',
        features: ['LIKED_SONGS', 'YOUR_EPISODES_V2', 'PRERELEASES', 'EVENTS'],
        limit: 50,
        offset: 0,
        flatten: true,
        expandedFolders: [],
        folderUri: null,
        includeFoldersWhenFlattening: false
      });

      const playlists: Playlist[] = [];
      for (const entry of libRes.data?.me?.libraryV3?.items ?? []) {
        const wrapper = entry.item;
        const uri = wrapper?._uri ?? wrapper?.data?.uri ?? '';
        if (wrapper?.__typename !== 'PlaylistResponseWrapper' || !uri.startsWith('spotify:playlist:')) {
          continue;
        }
        const data = wrapper.data;
        if (!data || data.__typename !== 'Playlist') continue;
        const id = uri.split(':').pop();
        if (!id) continue;

        const existing = this.store.getPlaylist(`sp:${id}`);
        if (
          existing &&
          data.revisionId &&
          existing.syncToken === data.revisionId &&
          existing.tracks.length > 0
        ) {
          playlists.push({
            ...existing,
            title: data.name ?? existing.title,
            description: data.description ?? existing.description,
            artworkUrl: data.images?.items?.[0]?.sources?.[0]?.url ?? existing.artworkUrl,
            lastSyncedAt: Date.now()
          });
          continue;
        }

        const fetched = await this.fetchPlaylistByPathfinder(id).catch(() => null);
        const tracks = fetched?.tracks ?? existing?.tracks ?? [];
        playlists.push({
          id: `sp:${id}`,
          title: data.name ?? fetched?.title ?? t('Spotify playlist'),
          description: data.description ?? fetched?.description,
          artworkUrl:
            data.images?.items?.[0]?.sources?.[0]?.url ?? fetched?.artworkUrl ?? existing?.artworkUrl,
          source: 'SPOTIFY',
          remoteId: id,
          canAddTracks: existing?.canAddTracks,
          trackCount: fetched?.totalCount ?? tracks.length,
          syncToken: data.revisionId ?? fetched?.revisionId,
          tracks,
          lastSyncedAt: Date.now()
        });
      }

      this.store.upsertPlaylists(playlists);
      return playlists;
    }

    const listResp = await this.apiGet<{
      items?: Array<{
        id: string;
        name: string;
        description?: string;
        snapshot_id?: string;
        owner?: { id?: string };
        collaborative?: boolean;
        images?: Array<{ url: string }>;
        items?: { total?: number };
        tracks?: { total?: number };
      }>;
    }>('/me/playlists?limit=30');

    const playlists: Playlist[] = [];
    const userId = this.store.getSecrets().spotifyUserId;
    for (const item of listResp.items ?? []) {
      const remoteTotal = item.items?.total ?? item.tracks?.total;
      const existing = this.store.getPlaylist(`sp:${item.id}`);
      let canAddTracks = existing?.canAddTracks;
      if (userId && item.owner?.id) {
        if (item.owner.id === userId) canAddTracks = true;
        else if (item.collaborative === false) canAddTracks = false;
        else if (item.collaborative === true) canAddTracks = undefined;
      }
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
          canAddTracks,
          trackCount: remoteTotal ?? existing.trackCount,
          lastSyncedAt: Date.now()
        });
        continue;
      }

      type PlaylistItemsResp = {
        items?: Array<{ item?: SpotifyTrackRaw | null; track?: SpotifyTrackRaw | null }>;
      };
      const tracksResp = await this.apiGet<PlaylistItemsResp>(`/playlists/${item.id}/items?limit=50`).catch(
        () => this.apiGet<PlaylistItemsResp>(`/playlists/${item.id}/tracks?limit=50`)
      );

      const tracks = (tracksResp.items ?? [])
        .map((i) => i.item ?? i.track)
        .filter((t): t is SpotifyTrackRaw => Boolean(t && t.id && t.name))
        .map(mapSpotifyTrack);

      playlists.push({
        id: `sp:${item.id}`,
        title: item.name,
        description: item.description,
        artworkUrl: item.images?.[0]?.url,
        source: 'SPOTIFY',
        remoteId: item.id,
        canAddTracks,
        trackCount: remoteTotal ?? tracks.length,
        syncToken: item.snapshot_id,
        tracks,
        lastSyncedAt: Date.now()
      });
    }

    this.store.upsertPlaylists(playlists);
    return playlists;
  }
}

interface PathfinderTrackData {
  __typename?: string;
  uri?: string;
  name?: string;
  duration?: { totalMilliseconds?: number };
  trackDuration?: { totalMilliseconds?: number };
  contentRating?: { label?: string };
  artists?: {
    items?: Array<{
      uri?: string;
      name?: string;
      profile?: { name?: string };
    }>;
  };
  albumOfTrack?: {
    uri?: string;
    name?: string;
    coverArt?: {
      sources?: Array<{ url?: string; width?: number; maxWidth?: number }>;
    };
  };
}

function mapPathfinderTrack(rawUri: string | undefined, data: PathfinderTrackData): Track | null {
  const uri = data.uri || rawUri || '';
  const id = uri.startsWith('spotify:track:') ? uri.slice('spotify:track:'.length) : uri.split(':').pop();
  if (!id || !data.name) return null;

  const sources = [...(data.albumOfTrack?.coverArt?.sources ?? [])].sort(
    (a, b) => (b.width ?? b.maxWidth ?? 0) - (a.width ?? a.maxWidth ?? 0)
  );
  const artists = (data.artists?.items ?? []).map((a) => ({
    id: `sp:${(a.uri || '').split(':').pop() || a.profile?.name || a.name || 'artist'}`,
    name: a.profile?.name ?? a.name ?? t('Unknown artist')
  }));

  return {
    canonicalId: `sp:${id}`,
    title: data.name,
    artists: artists.length > 0 ? artists : [{ id: 'sp:unknown', name: t('Unknown artist') }],
    albumTitle: data.albumOfTrack?.name,
    durationMs: data.duration?.totalMilliseconds ?? data.trackDuration?.totalMilliseconds ?? 0,
    artworkUrl: sources[0]?.url,
    isExplicit: data.contentRating?.label === 'EXPLICIT',
    spotifyId: id,
    ...(data.albumOfTrack?.uri?.startsWith('spotify:album:')
      ? { spotifyAlbumId: data.albumOfTrack.uri.slice('spotify:album:'.length) }
      : {})
  };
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
