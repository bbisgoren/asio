import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, session } from 'electron';
import {
  type CdpClient,
  type CdpCookie,
  type CdpTarget,
  connectCdpSocket,
  killPidTree,
  resolveChromiumBrowser,
  waitForDevToolsEndpoint
} from './browserDiscovery';
import { GoogleYouTubeAccount } from './googleYouTube';
import { electronFetch, YouTubePoTokenProvider } from './youtubePoToken';
import { loadYtSabrRuntime } from './ytSabrLoader';
import type {
  AudioQuality,
  DiscoverSection,
  Playlist,
  PreferredAudioCodec,
  ResolvedAudioStream,
  ShiftSourcePreview,
  Track,
  YouTubeMusicAuthState
} from '../types';
import { selectAudioFormat } from './audioQuality';
import type { LocalDataStore } from './store';
import { parseYouTubePlaylistUrl, parseYouTubeVideoUrl } from './urlParsers';

const YT_MUSIC_PARTITION = 'persist:asio-ytmusic';
const DEFAULT_ACCOUNT_NAME = 'YouTube Music';
const SONGS_SEARCH_PARAMS = 'EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D';
const ISRC_PATTERN = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/i;

const SESSION_REFRESH_COOLDOWN_MS = 60_000;
const SESSION_REFRESH_SETTLE_MS = 2_500;
const SESSION_REFRESH_POLL_MS = 500;
const SESSION_REFRESH_PAGE_TIMEOUT_MS = 12_000;
const SESSION_REFRESH_HARD_TIMEOUT_MS = 35_000;

const MAX_WEB_PLAYLISTS = 50;
const PLAYLIST_FETCH_CONCURRENCY = 4;
/** Beğenilenler (syncLikedSongs çeker) ve "Daha sonra izlenecek bölümler" */
const SKIPPED_PLAYLIST_IDS = new Set(['VLLM', 'VLSE']);

/** Sayfalanan içeriği taşıyan InnerTube kapları (öncelik sırasıyla). */
const TRACK_CONTAINER_KEYS = [
  'musicPlaylistShelfRenderer',
  'musicPlaylistShelfContinuation',
  'musicShelfContinuation',
  'appendContinuationItemsAction',
  'musicShelfRenderer'
];
const LIBRARY_CONTAINER_KEYS = ['gridRenderer', 'gridContinuation', 'appendContinuationItemsAction'];

const UI_LABELS_NOT_ACCOUNT_NAMES = new Set(
  [
    'Avatar menüsünü aç',
    'Open avatar menu',
    'Avatar resmi',
    'Avatar image',
    'Hesap menüsü',
    'Account menu',
    'Ayarlar',
    'Settings'
  ].map((label) => label.toLocaleLowerCase('tr'))
);

interface ClientProfile {
  clientName: string;
  clientVersion: string;
  userAgent: string;
  headerId: string;
  extraClient?: Record<string, unknown>;
}

const WEB_REMIX_PROFILE: ClientProfile = {
  clientName: 'WEB_REMIX',
  clientVersion: '1.20250101.01.00',
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  headerId: '67'
};

const PLAYER_PROFILES: ClientProfile[] = [
  {
    clientName: 'IOS',
    clientVersion: '20.10.4',
    userAgent: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
    headerId: '5',
    extraClient: {
      deviceMake: 'Apple',
      deviceModel: 'iPhone16,2',
      osName: 'iPhone',
      osVersion: '18.3.2.22D82'
    }
  },
  {
    clientName: 'ANDROID_VR',
    clientVersion: '1.60.19',
    userAgent:
      'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    headerId: '28',
    extraClient: {
      deviceMake: 'Oculus',
      deviceModel: 'Quest 3',
      osName: 'Android',
      osVersion: '12L',
      androidSdkVersion: 32
    }
  },
  {
    clientName: 'IOS_MUSIC',
    clientVersion: '7.29.1',
    userAgent: 'com.google.ios.youtubemusic/7.29.1 (iPhone16,2; U; CPU iOS 18_1 like Mac OS X)',
    headerId: '26'
  }
];

export function isMusicYouTubeCookieDomain(domain: string): boolean {
  const clean = domain.toLowerCase();
  return (
    clean === 'music.youtube.com' ||
    clean === '.music.youtube.com' ||
    clean === '.youtube.com' ||
    clean === 'youtube.com'
  );
}

/** HTTP 200 dönse bile döndürülmüş (eskimiş) Google çerezleri `logged_in: "0"` üretir. */
export function isInnerTubeLoggedOut(root: unknown): boolean {
  const tracking = (root as { responseContext?: { serviceTrackingParams?: unknown } } | null)
    ?.responseContext?.serviceTrackingParams;
  if (!Array.isArray(tracking)) return false;
  return (tracking as Array<{ params?: Array<{ key?: string; value?: string }> }>).some((service) =>
    service?.params?.some((p) => (p.key === 'logged_in' || p.key === 'yt_li') && p.value === '0')
  );
}

/** Arayüz düğmesi etiketlerini eler; geçerli bir hesap adı yoksa boş metin döner. */
export function sanitizeYouTubeAccountName(raw: string): string {
  const name = raw.trim();
  return UI_LABELS_NOT_ACCOUNT_NAMES.has(name.toLocaleLowerCase('tr')) ? '' : name;
}

function extractWebSessionCookies(
  allCookies: CdpCookie[]
): { cookieHeader: string; sapisid: string } | null {
  const ytCookies = allCookies.filter((c) => isMusicYouTubeCookieDomain(c.domain || ''));
  const sapisid = ytCookies.find(
    (c) => (c.name === 'SAPISID' || c.name === '__Secure-3PAPISID') && c.value.length > 10
  )?.value;
  if (!sapisid) return null;
  return { cookieHeader: ytCookies.map((c) => `${c.name}=${c.value}`).join('; '), sapisid };
}

function readCookieValue(cookieHeader: string, name: string): string | undefined {
  const prefix = `${name}=`;
  return cookieHeader
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
}

function toElectronSameSite(value?: string): Electron.CookiesSetDetails['sameSite'] {
  if (value === 'None') return 'no_restriction';
  if (value === 'Lax') return 'lax';
  if (value === 'Strict') return 'strict';
  return undefined;
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function hasExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<void> {
  if (hasExited(child)) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      child.off('exit', done);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    child.once('exit', done);
  });
}

/** Önce nazikçe kapatır (dönen çerezler profile yazılsın), kapanmazsa süreci sonlandırır. */
async function closeHeadlessBrowser(child: ChildProcess, cdp: CdpClient | null): Promise<void> {
  if (cdp) {
    void cdp.send('Browser.close').catch(() => {});
    await waitForExit(child, 3_000);
    cdp.close();
  }
  if (child.pid && !hasExited(child)) {
    killPidTree(child.pid);
    await waitForExit(child, 2_000);
  }
}

export class YouTubeMusicService {
  private refreshSessionPromise: Promise<boolean> | null = null;
  private lastSessionRefreshAt = 0;
  private abortSessionRefresh: (() => void) | null = null;

  private readonly account: GoogleYouTubeAccount;
  private readonly poTokens = new YouTubePoTokenProvider();
  private readonly resolveBrowser: () => string | null;
  private activeLoginCleanup: (() => void) | null = null;

  constructor(
    private readonly store?: LocalDataStore,
    account?: GoogleYouTubeAccount,
    resolveBrowser: () => string | null = () => resolveChromiumBrowser('chrome-first')
  ) {
    this.account = account ?? new GoogleYouTubeAccount(store);
    this.resolveBrowser = resolveBrowser;
  }

  private getLoginProfileDir(): string {
    return path.join(
      typeof app?.getPath === 'function' ? app.getPath('userData') : os.tmpdir(),
      'asio-ytmusic-login'
    );
  }

  invalidateStreamSession(): void {
    this.poTokens.invalidate();
  }

  dispose(): void {
    this.abortSessionRefresh?.();
    this.activeLoginCleanup?.();
    this.activeLoginCleanup = null;
    this.poTokens.dispose();
  }

  private hasWebSession(): boolean {
    const s = this.store?.getSecrets();
    return Boolean(s?.ytMusicSapisid && s?.ytMusicCookies);
  }

  getAuthState(): YouTubeMusicAuthState {
    return {
      isConnected: this.hasWebSession() || this.account.isConnected(),
      hasClient: this.account.hasClient(),
      accountName:
        sanitizeYouTubeAccountName(this.store?.getSecrets().ytMusicAccountName ?? '') || undefined
    };
  }

  /** Profil klasörünü kilitleyen ve eski oturumu geri yazabilecek yenilemeyi durdurur. */
  private async cancelSessionRefresh(): Promise<void> {
    this.abortSessionRefresh?.();
    await this.refreshSessionPromise;
    this.lastSessionRefreshAt = 0;
  }

  /**
   * Google, `__Secure-1PSIDTS` / `SIDCC` çerezlerini sık döndürür. Giriş profilini
   * görünmez tarayıcıda açıp güncel çerezleri alır.
   */
  refreshWebSessionFromBrowserProfile(): Promise<boolean> {
    if (this.refreshSessionPromise) return this.refreshSessionPromise;
    if (
      this.activeLoginCleanup ||
      Date.now() - this.lastSessionRefreshAt < SESSION_REFRESH_COOLDOWN_MS
    ) {
      return Promise.resolve(false);
    }
    this.lastSessionRefreshAt = Date.now();
    this.refreshSessionPromise = this.runHeadlessSessionRefresh()
      .catch(() => false)
      .finally(() => {
        this.refreshSessionPromise = null;
      });
    return this.refreshSessionPromise;
  }

  private async runHeadlessSessionRefresh(): Promise<boolean> {
    const profileDir = this.getLoginProfileDir();
    const browserPath = this.resolveBrowser();
    if (!browserPath || !fs.existsSync(profileDir)) return false;

    const child = spawn(
      browserPath,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        `--user-data-dir=${profileDir}`,
        '--remote-debugging-port=0',
        'https://music.youtube.com/'
      ],
      { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true }
    );
    child.on('error', () => {});

    let aborted = false;
    const abort = () => {
      aborted = true;
      if (child.pid && !hasExited(child)) killPidTree(child.pid);
    };
    this.abortSessionRefresh = abort;
    const hardTimeout = setTimeout(abort, SESSION_REFRESH_HARD_TIMEOUT_MS);
    let cdp: CdpClient | null = null;

    try {
      const { port } = await waitForDevToolsEndpoint(child, profileDir, 15_000);
      const startedAt = Date.now();

      while (!aborted && Date.now() - startedAt < SESSION_REFRESH_PAGE_TIMEOUT_MS) {
        await delay(SESSION_REFRESH_POLL_MS);
        if (!cdp) {
          const listResp = await fetch(`http://127.0.0.1:${port}/json/list`, {
            signal: AbortSignal.timeout(3_000)
          });
          const targets = (await listResp.json()) as CdpTarget[];
          const wsUrl = targets.find(
            (t) => t.type === 'page' && t.url?.includes('music.youtube.com')
          )?.webSocketDebuggerUrl;
          if (!wsUrl) continue;
          cdp = await connectCdpSocket(wsUrl, 5_000);
        }

        const stateRes = (await cdp.send('Runtime.evaluate', {
          returnByValue: true,
          expression: `({
            ready: document.readyState === 'complete',
            signedOut: Boolean(document.querySelector('a.sign-in-link[href*="ServiceLogin"]'))
          })`
        })) as { result?: { value?: { ready?: boolean; signedOut?: boolean } } };
        const dom = stateRes?.result?.value;
        if (!dom?.ready || Date.now() - startedAt < SESSION_REFRESH_SETTLE_MS) continue;
        if (dom.signedOut) return false;

        const cookieRes = (await cdp.send('Network.getAllCookies')) as { cookies?: CdpCookie[] };
        const allCookies = cookieRes?.cookies ?? [];
        const webSession = extractWebSessionCookies(allCookies);
        if (!webSession) continue;

        await this.importCookiesIntoElectronSession(allCookies);
        if (aborted) return false;
        this.store?.updateSecrets({
          ytMusicCookies: webSession.cookieHeader,
          ytMusicSapisid: webSession.sapisid
        });
        return true;
      }
      return false;
    } finally {
      clearTimeout(hardTimeout);
      await closeHeadlessBrowser(child, cdp);
      this.abortSessionRefresh = null;
    }
  }

  async disconnect(): Promise<YouTubeMusicAuthState> {
    this.activeLoginCleanup?.();
    this.activeLoginCleanup = null;
    await this.account.revoke();
    // Token silmeden hemen önce: araya giren bir yenileme oturumu geri yazamasın
    await this.cancelSessionRefresh();
    this.store?.clearYouTubeMusicTokens();
    try {
      // Eski gömülü pencere girişinden ve tarayıcı profilinden kalan çerezler silinir
      const ses = session.fromPartition(YT_MUSIC_PARTITION);
      void ses.clearStorageData({ storages: ['cookies', 'localstorage'] }).catch(() => {});
    } catch {
      // Ignore outside Electron runtime
    }
    try {
      fs.rmSync(this.getLoginProfileDir(), { recursive: true, force: true });
    } catch {
      // Ignore locked temp profile files
    }
    return this.getAuthState();
  }

  private async importCookiesIntoElectronSession(cookies: CdpCookie[]): Promise<void> {
    try {
      // İstek filtresine dokunulmaz: yenileme, oynatıcı çalışırken de yapılabilir
      const ses = session.fromPartition(YT_MUSIC_PARTITION);
      for (const c of cookies) {
        if (!c.name || !c.domain) continue;
        const d = c.domain.toLowerCase();
        if (!d.includes('youtube.com') && !d.includes('google.com')) continue;
        const cleanHost = d.replace(/^\./, '');
        const sameSite = toElectronSameSite(c.sameSite);
        const scheme = c.secure || sameSite === 'no_restriction' ? 'https' : 'http';
        const cookieUrl = `${scheme}://${cleanHost}${c.path || '/'}`;
        const details: Electron.CookiesSetDetails = {
          url: cookieUrl,
          name: c.name,
          value: c.value,
          path: c.path || '/',
          secure: Boolean(c.secure),
          httpOnly: Boolean(c.httpOnly),
          ...(sameSite ? { sameSite } : {})
        };
        if (!c.name.startsWith('__Host-') && d.startsWith('.')) {
          details.domain = c.domain;
        }
        if (typeof c.expires === 'number' && c.expires > 0) {
          details.expirationDate = c.expires;
        }
        await ses.cookies.set(details).catch(() => {});
      }
    } catch {
      // Ignore outside Electron runtime
    }
  }

  /**
   * Google gömülü WebView/Electron pencerelerini "Bu tarayıcı güvenli olmayabilir"
   * hatasıyla reddettiği için sistemdeki gerçek Chrome/Edge penceresiyle oturum açar,
   * ardından çerezleri ASIO'nun dahili oynatıcı oturumuna aktarır.
   */
  private async connectWithBrowserWindowLogin(browserPath: string): Promise<YouTubeMusicAuthState> {
    const profileDir = this.getLoginProfileDir();
    fs.mkdirSync(profileDir, { recursive: true });
    const loginUrl =
      'https://accounts.google.com/ServiceLogin?service=youtube&passive=true&continue=https%3A%2F%2Fmusic.youtube.com%2F';

    const child = spawn(
      browserPath,
      [
        `--app=${loginUrl}`,
        '--window-size=540,740',
        '--disable-blink-features=AutomationControlled',
        '--no-first-run',
        '--no-default-browser-check',
        `--user-data-dir=${profileDir}`,
        '--remote-debugging-port=0'
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] }
    );

    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let settled = false;
    let checking = false;

    const closeBrowser = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (child.pid && !child.killed) {
        killPidTree(child.pid);
      }
    };

    return new Promise<YouTubeMusicAuthState>((resolve, reject) => {
      const finish = (err: Error | null, state?: YouTubeMusicAuthState) => {
        if (settled) return;
        settled = true;
        this.activeLoginCleanup = null;
        closeBrowser();
        if (err) reject(err);
        else resolve(state!);
      };

      this.activeLoginCleanup = () => finish(new Error('YouTube Music giriş penceresi kapatıldı.'));

      child.once('error', (err) => finish(err));
      child.once('exit', () => {
        if (!settled) {
          finish(new Error('YouTube Music giriş penceresi kapatıldı.'));
        }
      });

      void waitForDevToolsEndpoint(child, profileDir, 20_000)
        .then(({ port }) => {
          if (settled) return;
          const verify = async () => {
            if (settled || checking) return;
            checking = true;
            try {
              const listResp = await fetch(`http://127.0.0.1:${port}/json/list`);
              if (!listResp.ok) return;
              const targets = (await listResp.json()) as CdpTarget[];
              const page = targets.find(
                (t) =>
                  t.type === 'page' &&
                  typeof t.url === 'string' &&
                  t.url.includes('music.youtube.com') &&
                  Boolean(t.webSocketDebuggerUrl)
              );
              if (!page?.webSocketDebuggerUrl) return;

              const cdp = await connectCdpSocket(page.webSocketDebuggerUrl, 5000);
              try {
                const stateRes = (await cdp.send('Runtime.evaluate', {
                  returnByValue: true,
                  expression: `(() => {
                    const ready = document.readyState !== 'loading';
                    const signedOut = Boolean(document.querySelector('a.sign-in-link[href*="ServiceLogin"]'));
                    const btn = document.querySelector('ytmusic-settings-button button[aria-label], yt-img-shadow#img img[alt]');
                    const name = (btn?.getAttribute?.('aria-label') || btn?.getAttribute?.('alt') || '').trim();
                    return { ready, signedOut, name };
                  })()`
                })) as { result?: { value?: { ready?: boolean; signedOut?: boolean; name?: string } } };

                const dom = stateRes?.result?.value;
                if (!dom?.ready || dom.signedOut) return;

                const cookieRes = (await cdp.send('Network.getAllCookies')) as {
                  cookies?: CdpCookie[];
                };
                const allCookies = cookieRes?.cookies ?? [];
                const webSession = extractWebSessionCookies(allCookies);
                if (!webSession) return;

                await this.importCookiesIntoElectronSession(allCookies);
                this.store?.updateSecrets({
                  ytMusicCookies: webSession.cookieHeader,
                  ytMusicSapisid: webSession.sapisid,
                  ytMusicAccountName:
                    sanitizeYouTubeAccountName(dom.name ?? '') || DEFAULT_ACCOUNT_NAME
                });
                void cdp.send('Browser.close').catch(() => {});
                finish(null, this.getAuthState());
              } finally {
                cdp.close();
              }
            } catch {
              // Kullanıcı girişi tamamlayana kadar yoklamaya devam et
            } finally {
              checking = false;
            }
          };

          pollTimer = setInterval(() => {
            void verify();
          }, 800);
        })
        .catch((err) => {
          finish(err instanceof Error ? err : new Error(String(err)));
        });
    });
  }

  /** Spotify ile aynı tek tıkla YouTube Music Web girişi. */
  async connectWithWebLogin(): Promise<YouTubeMusicAuthState> {
    await this.cancelSessionRefresh();
    await this.openWebLogin();
    await this.repairAccountName();
    return this.getAuthState();
  }

  /** Eksik ya da arayüz etiketi olarak kaydedilmiş hesap adını `account_menu` ile düzeltir. */
  private async repairAccountName(): Promise<void> {
    if (!this.hasWebSession()) return;
    const stored = this.store?.getSecrets().ytMusicAccountName ?? '';
    const current = sanitizeYouTubeAccountName(stored);
    if (current && current !== DEFAULT_ACCOUNT_NAME) return;

    const root = await this.postInnerTube(
      'https://music.youtube.com/youtubei/v1/account/account_menu?prettyPrint=false',
      { context: this.webRemixContext() },
      WEB_REMIX_PROFILE,
      true
    ).catch(() => null);
    const name = sanitizeYouTubeAccountName(parseAccountMenuName(root));

    // İstek sürerken bağlantı kesilmiş olabilir
    if (!this.hasWebSession()) return;
    this.store?.updateSecrets({ ytMusicAccountName: name || DEFAULT_ACCOUNT_NAME });
  }

  private async openWebLogin(): Promise<YouTubeMusicAuthState> {
    this.activeLoginCleanup?.();
    this.activeLoginCleanup = null;

    try {
      const ses = session.fromPartition(YT_MUSIC_PARTITION);
      ses.webRequest.onBeforeRequest(null);
      ses.setUserAgent(WEB_REMIX_PROFILE.userAgent);
    } catch {
      // ignore outside Electron
    }

    const browserPath = this.resolveBrowser();
    if (browserPath) {
      return this.connectWithBrowserWindowLogin(browserPath);
    }

    const ses = session.fromPartition(YT_MUSIC_PARTITION);
    return new Promise<YouTubeMusicAuthState>((resolve, reject) => {
      let settled = false;
      let checking = false;

      const loginWin = new BrowserWindow({
        width: 520,
        height: 720,
        title: 'YouTube Music ile Giriş Yap — ASIO',
        backgroundColor: '#121212',
        autoHideMenuBar: true,
        webPreferences: {
          partition: YT_MUSIC_PARTITION,
          contextIsolation: true,
          nodeIntegration: false
        }
      });

      const finish = (err: Error | null, state?: YouTubeMusicAuthState) => {
        if (settled) return;
        settled = true;
        clearInterval(pollTimer);
        if (!loginWin.isDestroyed()) {
          loginWin.close();
        }
        if (err) reject(err);
        else resolve(state!);
      };

      const verifyAndComplete = async () => {
        if (settled || checking || loginWin.isDestroyed() || loginWin.webContents.isLoading()) return;
        checking = true;
        try {
          const currentUrl = loginWin.webContents.getURL();
          if (!currentUrl.includes('music.youtube.com')) return;

          const cookies = await ses.cookies.get({ url: 'https://music.youtube.com' });
          const sapisid = cookies.find(
            (c) => (c.name === 'SAPISID' || c.name === '__Secure-3PAPISID') && c.value.length > 10
          )?.value;
          if (!sapisid) return;

          const loggedOutLink = await loginWin.webContents
            .executeJavaScript(`Boolean(document.querySelector('a.sign-in-link[href*="ServiceLogin"]'))`)
            .catch(() => false);
          if (loggedOutLink) return;

          const accountName = (await loginWin.webContents
            .executeJavaScript(
              `(() => {
                const btn = document.querySelector('ytmusic-settings-button button[aria-label], yt-img-shadow#img img[alt]');
                const raw = btn?.getAttribute?.('aria-label') || btn?.getAttribute?.('alt') || '';
                return raw.trim() || '';
              })()`
            )
            .catch(() => '')) as string;

          const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
          this.store?.updateSecrets({
            ytMusicCookies: cookieHeader,
            ytMusicSapisid: sapisid,
            ytMusicAccountName: sanitizeYouTubeAccountName(accountName) || DEFAULT_ACCOUNT_NAME
          });
          finish(null, this.getAuthState());
        } catch {
          // Oturum tamamlanana kadar kontrol et
        } finally {
          checking = false;
        }
      };

      const pollTimer = setInterval(() => {
        void verifyAndComplete();
      }, 1000);

      loginWin.on('closed', () => {
        if (!settled) {
          finish(new Error('YouTube Music giriş penceresi kapatıldı.'));
        }
      });

      void loginWin.loadURL(
        'https://accounts.google.com/ServiceLogin?service=youtube&passive=true&continue=https%3A%2F%2Fmusic.youtube.com%2F',
        { userAgent: WEB_REMIX_PROFILE.userAgent }
      );
    });
  }

  /** İstemci bilgisi verilmişse resmi Google OAuth'u, aksi halde tek tıkla Web girişini açar. */
  async connectWithGoogle(clientId?: string, clientSecret?: string): Promise<YouTubeMusicAuthState> {
    if (clientId?.trim() && clientSecret?.trim()) {
      await this.account.connect(clientId, clientSecret);
      return this.getAuthState();
    }
    return this.connectWithWebLogin();
  }

  private buildAuthHeaders(): Record<string, string> {
    const s = this.store?.getSecrets();
    if (!s?.ytMusicSapisid || !s?.ytMusicCookies) return {};
    const ts = Math.floor(Date.now() / 1000);
    const authorization = [
      ['SAPISIDHASH', readCookieValue(s.ytMusicCookies, 'SAPISID') || s.ytMusicSapisid],
      ['SAPISID1PHASH', readCookieValue(s.ytMusicCookies, '__Secure-1PAPISID')],
      ['SAPISID3PHASH', readCookieValue(s.ytMusicCookies, '__Secure-3PAPISID')]
    ]
      .flatMap(([scheme, sapisid]) => {
        if (!sapisid) return [];
        const hash = crypto
          .createHash('sha1')
          .update(`${ts} ${sapisid} https://music.youtube.com`)
          .digest('hex');
        return [`${scheme} ${ts}_${hash}`];
      })
      .join(' ');
    return {
      Authorization: authorization,
      Cookie: s.ytMusicCookies,
      'X-Goog-AuthUser': '0',
      'X-Origin': 'https://music.youtube.com'
    };
  }

  private webRemixContext() {
    return {
      client: {
        clientName: WEB_REMIX_PROFILE.clientName,
        clientVersion: WEB_REMIX_PROFILE.clientVersion,
        hl: 'tr',
        gl: 'TR'
      }
    };
  }

  async resolveVideoId(track: Track): Promise<string | null> {
    if (track.ytVideoId) return track.ytVideoId;
    if (track.isrc) {
      const byIsrc = await this.searchSongs(track.isrc, 5).catch(() => []);
      if (byIsrc[0]?.ytVideoId) return byIsrc[0].ytVideoId;
    }
    const q = `${track.artists[0]?.name ?? ''} ${track.title}`.trim();
    if (!q) return null;
    const found = await this.searchSongs(q, 5).catch(() => []);
    return found[0]?.ytVideoId ?? null;
  }

  async likeTrack(videoId: string): Promise<void> {
    await this.postInnerTube(
      'https://music.youtube.com/youtubei/v1/like/like?prettyPrint=false',
      {
        context: this.webRemixContext(),
        target: { videoId }
      },
      WEB_REMIX_PROFILE,
      true
    );
  }

  async unlikeTrack(videoId: string): Promise<void> {
    await this.postInnerTube(
      'https://music.youtube.com/youtubei/v1/like/removelike?prettyPrint=false',
      {
        context: this.webRemixContext(),
        target: { videoId }
      },
      WEB_REMIX_PROFILE,
      true
    );
  }

  async createRemotePlaylist(
    title: string,
    description?: string,
    videoIds: string[] = []
  ): Promise<{ id: string; title: string }> {
    const cleanTitle = title.trim() || 'ASIO Listesi';
    const resp = await this.postInnerTube(
      'https://music.youtube.com/youtubei/v1/playlist/create?prettyPrint=false',
      {
        context: this.webRemixContext(),
        title: cleanTitle,
        description: description ?? '',
        privacyStatus: 'PRIVATE',
        videoIds: videoIds.slice(0, 100)
      },
      WEB_REMIX_PROFILE,
      true
    );

    const rawId = findFirstStringByKey(resp, 'playlistId');
    if (!rawId) {
      throw new Error('YouTube Music çalma listesi oluşturulamadı.');
    }

    if (videoIds.length > 100) {
      await this.addTracksToRemotePlaylistBatch(rawId, videoIds.slice(100));
    }

    const browseId = rawId.startsWith('VL') ? rawId : `VL${rawId}`;
    return { id: browseId, title: cleanTitle };
  }

  async addTrackToRemotePlaylist(remotePlaylistId: string, videoId: string): Promise<void> {
    await this.addTracksToRemotePlaylistBatch(remotePlaylistId, [videoId]);
  }

  async addTracksToRemotePlaylistBatch(
    remotePlaylistId: string,
    videoIds: string[]
  ): Promise<void> {
    const cleanId = remotePlaylistId.replace(/^VL/, '');
    for (let i = 0; i < videoIds.length; i += 50) {
      const chunk = videoIds.slice(i, i + 50);
      await this.postInnerTube(
        'https://music.youtube.com/youtubei/v1/browse/edit_playlist?prettyPrint=false',
        {
          context: this.webRemixContext(),
          playlistId: cleanId,
          actions: chunk.map((id) => ({
            action: 'ACTION_ADD_VIDEO',
            addedVideoId: id,
            dedupeOption: 'DEDUPE_OPTION_SKIP'
          }))
        },
        WEB_REMIX_PROFILE,
        true
      );
    }
  }

  async removeTrackFromRemotePlaylist(remotePlaylistId: string, videoId: string): Promise<void> {
    const browseId = remotePlaylistId.startsWith('VL')
      ? remotePlaylistId
      : `VL${remotePlaylistId}`;
    const cleanId = remotePlaylistId.replace(/^VL/, '');

    let setVideoId: string | null = null;
    try {
      const root = await this.postInnerTube(
        'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
        {
          context: this.webRemixContext(),
          browseId
        },
        WEB_REMIX_PROFILE,
        true
      );
      const items: Array<Record<string, unknown>> = [];
      collectObjectsByKey(root, 'musicResponsiveListItemRenderer', items);
      collectObjectsByKey(root, 'playlistVideoRenderer', items);
      const matched = items.find((item) => findFirstStringByKey(item, 'videoId') === videoId);
      if (matched) {
        setVideoId = findFirstStringByKey(matched, 'setVideoId');
      }
    } catch {
      // Proceed with videoId removal attempt
    }

    await this.postInnerTube(
      'https://music.youtube.com/youtubei/v1/browse/edit_playlist?prettyPrint=false',
      {
        context: this.webRemixContext(),
        playlistId: cleanId,
        actions: [
          {
            action: 'ACTION_REMOVE_VIDEO',
            removedVideoId: videoId,
            ...(setVideoId ? { setVideoId } : {})
          }
        ]
      },
      WEB_REMIX_PROFILE,
      true
    );
  }

  async fetchTrackByVideoId(videoId: string): Promise<Track | null> {
    const cleanId = videoId.trim();
    if (!cleanId) return null;

    try {
      const root = await this.postInnerTube(
        'https://music.youtube.com/youtubei/v1/player?prettyPrint=false',
        { context: this.webRemixContext(), videoId: cleanId },
        WEB_REMIX_PROFILE,
        false
      );
      const vd = root.videoDetails as
        | {
            title?: string;
            author?: string;
            lengthSeconds?: string | number;
            thumbnail?: { thumbnails?: Array<{ url?: string; width?: number }> };
          }
        | undefined;
      const title = vd?.title?.trim();
      if (title) {
        const rawAuthor = String(vd?.author ?? '').trim();
        const isTopic = /\s*-\s*topic$/i.test(rawAuthor);
        const artist = rawAuthor.replace(/\s*-\s*topic$/i, '').trim() || 'YouTube Music';
        const lengthSec = Number(vd?.lengthSeconds ?? 0);
        const durationMs = Number.isFinite(lengthSec) && lengthSec > 0 ? lengthSec * 1000 : 0;
        const thumbs = vd?.thumbnail?.thumbnails ?? [];
        const artworkUrl = [...thumbs]
          .sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]
          ?.url?.replace(/=w\d+-h\d+/, '=w512-h512');
        return {
          canonicalId: `yt:${cleanId}`,
          title,
          artists: [{ id: `yt_artist:${artist}`, name: artist }],
          durationMs,
          artworkUrl,
          ytVideoId: cleanId,
          isOfficialTopicChannel: isTopic
        };
      }
    } catch {
      // Fallback to oEmbed below
    }

    try {
      const resp = await electronFetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${cleanId}`)}&format=json`
      );
      if (resp.ok) {
        const data = (await resp.json()) as {
          title?: string;
          author_name?: string;
          thumbnail_url?: string;
        };
        const title = data.title?.trim();
        if (title) {
          const rawAuthor = String(data.author_name ?? '').trim();
          const isTopic = /\s*-\s*topic$/i.test(rawAuthor);
          const artist = rawAuthor.replace(/\s*-\s*topic$/i, '').trim() || 'YouTube Music';
          return {
            canonicalId: `yt:${cleanId}`,
            title,
            artists: [{ id: `yt_artist:${artist}`, name: artist }],
            durationMs: 0,
            artworkUrl: data.thumbnail_url,
            ytVideoId: cleanId,
            isOfficialTopicChannel: isTopic
          };
        }
      }
    } catch {
      // Ignore oEmbed failure
    }

    return null;
  }

  async searchSongs(query: string, limit = 20): Promise<Track[]> {
    const trimmed = query.trim();
    const directVideoId = parseYouTubeVideoUrl(trimmed);
    if (directVideoId) {
      const track = await this.fetchTrackByVideoId(directVideoId);
      return track ? [track] : [];
    }

    const search = async (params?: string) =>
      parseSearchTracks(
        await this.postInnerTube(
          'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
          { context: this.webRemixContext(), query: trimmed, ...(params ? { params } : {}) },
          WEB_REMIX_PROFILE
        )
      );

    const songs = await search(SONGS_SEARCH_PARAMS);
    // ISRC araması filtresiz tekrarlanmaz: çağıranlar ilk sonucu kesin eşleşme sayar
    if (ISRC_PATTERN.test(trimmed)) return songs.slice(0, limit);
    if (songs.length >= Math.min(limit, 5)) return songs.slice(0, limit);

    const unfiltered = await search().catch(() => []);
    if (unfiltered.length === 0) return songs.slice(0, limit);

    const seenIds = new Set(songs.map((s) => s.ytVideoId).filter(Boolean));
    const extra = unfiltered
      .filter((t) => !t.ytVideoId || !seenIds.has(t.ytVideoId))
      .map((t) => ({ ...t, isOfficialTopicChannel: false }));
    return [...songs, ...extra].slice(0, limit);
  }

  async fetchPublicPlaylistByUrl(rawUrl: string): Promise<ShiftSourcePreview> {
    const parsed = parseYouTubePlaylistUrl(rawUrl);
    if (!parsed) {
      throw new Error(
        'Geçerli bir YouTube veya YouTube Music çalma listesi linki girin (ör. https://music.youtube.com/playlist?list=...)'
      );
    }

    const browseId = parsed.playlistId.startsWith('VL') ? parsed.playlistId : `VL${parsed.playlistId}`;
    const root = await this.postInnerTube(
      'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
      {
        context: {
          client: {
            clientName: WEB_REMIX_PROFILE.clientName,
            clientVersion: WEB_REMIX_PROFILE.clientVersion,
            hl: 'tr',
            gl: 'TR'
          }
        },
        browseId
      },
      WEB_REMIX_PROFILE,
      true
    );

    const tracks = parseBrowseTracks(root);
    if (tracks.length === 0) {
      throw new Error('Bu YouTube çalma listesinde parça bulunamadı veya liste gizli.');
    }

    const title = extractPlaylistTitle(root) ?? 'YouTube Music Listesi';
    return {
      sourcePlatform: 'YOUTUBE_MUSIC',
      title,
      artworkUrl: tracks[0]?.artworkUrl,
      sourceUrl: rawUrl.trim(),
      tracks
    };
  }

  async syncLikedSongs(): Promise<Track[]> {
    if (!this.getAuthState().isConnected) return [];
    let tracks: Track[] = [];
    if (this.account.isConnected()) {
      tracks = await this.account.fetchLikedMusic();
    } else if (this.hasWebSession()) {
      tracks = await this.fetchBrowseAllTracks('FEmusic_liked_videos');
    }
    if (tracks.length > 0) {
      this.store?.mergeFavorites(tracks);
    }
    return tracks;
  }

  async syncUserPlaylists(): Promise<Playlist[]> {
    if (!this.getAuthState().isConnected) return [];
    let playlists: Playlist[] = [];
    if (this.account.isConnected()) {
      playlists = await this.account.fetchPlaylists();
    } else if (this.hasWebSession()) {
      await this.repairAccountName();
      playlists = await this.fetchWebPlaylists();
    }
    if (playlists.length > 0) {
      this.store?.upsertPlaylists(playlists);
    }
    return playlists;
  }

  /** Bir browse sayfasını ve `continuation` token'larıyla gelen devam sayfalarını çeker. */
  private async fetchBrowsePages(
    browseId: string,
    containerKeys: string[],
    maxPages: number
  ): Promise<BrowsePage[]> {
    const endpoint = 'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false';
    const pages: BrowsePage[] = [];
    const seenTokens = new Set<string>();
    let token: string | null = null;

    do {
      const root: Record<string, unknown> = await this.postInnerTube(
        token ? `${endpoint}&continuation=${encodeURIComponent(token)}` : endpoint,
        // Yeni biçimdeki `continuationCommand` token'ı gövdede beklenir
        { context: this.webRemixContext(), ...(token ? { continuation: token } : { browseId }) },
        WEB_REMIX_PROFILE,
        true
      );
      const containers = findPageContainers(root, containerKeys);
      pages.push({ root, containers });

      if (token) seenTokens.add(token);
      token = findContinuationToken(containers);
    } while (token && !seenTokens.has(token) && pages.length < maxPages);

    return pages;
  }

  private async fetchBrowseAllTracks(browseId: string, maxPages = 5): Promise<Track[]> {
    const pages = await this.fetchBrowsePages(browseId, TRACK_CONTAINER_KEYS, maxPages);
    const byId = new Map<string, Track>();
    for (const { root, containers } of pages) {
      // Yalnızca liste kabı okunur: aynı sayfadaki öneriler listeye karışmaz
      for (const track of parseBrowseTracks(containers.length > 0 ? containers : root)) {
        if (!byId.has(track.canonicalId)) byId.set(track.canonicalId, track);
      }
    }
    return Array.from(byId.values());
  }

  private async fetchWebPlaylists(): Promise<Playlist[]> {
    const libraryPages = await this.fetchBrowsePages(
      'FEmusic_liked_playlists',
      LIBRARY_CONTAINER_KEYS,
      5
    );
    const items: Array<Record<string, unknown>> = [];
    collectObjectsByKey(
      libraryPages.map((p) => p.root),
      'musicTwoRowItemRenderer',
      items
    );

    const candidates = new Map<string, Record<string, unknown>>();
    for (const item of items) {
      const browseId = findFirstStringByKey(item.navigationEndpoint, 'browseId');
      if (!browseId || (!browseId.startsWith('VL') && !browseId.startsWith('PL'))) continue;
      const normalizedBrowseId = browseId.startsWith('VL') ? browseId : `VL${browseId}`;
      if (SKIPPED_PLAYLIST_IDS.has(normalizedBrowseId)) continue;
      if (!candidates.has(normalizedBrowseId)) candidates.set(normalizedBrowseId, item);
      if (candidates.size >= MAX_WEB_PLAYLISTS) break;
    }

    const failures: unknown[] = [];
    const results = await mapWithConcurrency(
      Array.from(candidates),
      PLAYLIST_FETCH_CONCURRENCY,
      async ([normalizedBrowseId, item]): Promise<Playlist | null> => {
        const remoteId = normalizedBrowseId.replace(/^VL/, '');

        const title =
          ((item.title as Record<string, unknown> | undefined)?.runs as
            | Array<{ text?: string }>
            | undefined)
            ?.map((r) => r.text ?? '')
            .join('')
            .trim() || 'YouTube Music Listesi';
        const thumbs = (
          (item.thumbnailRenderer as Record<string, unknown> | undefined)?.musicThumbnailRenderer as
            | Record<string, unknown>
            | undefined
        )?.thumbnail as { thumbnails?: Array<{ url?: string; width?: number }> } | undefined;
        const artworkUrl = [...(thumbs?.thumbnails ?? [])].sort(
          (a, b) => (b.width ?? 0) - (a.width ?? 0)
        )[0]?.url;

        let tracks: Track[];
        try {
          tracks = await this.fetchBrowseAllTracks(normalizedBrowseId);
        } catch (err) {
          // Boş ya da yarım liste, kayıtlı tam listenin üzerine yazılmasın
          failures.push(err);
          return null;
        }

        return {
          id: `ytm:${remoteId}`,
          title,
          artworkUrl: artworkUrl ?? tracks[0]?.artworkUrl,
          source: 'YOUTUBE_MUSIC',
          remoteId,
          trackCount: tracks.length,
          tracks,
          lastSyncedAt: Date.now()
        };
      }
    );

    const playlists = results.filter((p): p is Playlist => p !== null);
    if (playlists.length === 0 && failures.length > 0) throw failures[0];
    return playlists;
  }

  async fetchDiscoverFeed(): Promise<DiscoverSection[]> {
    const useAuth = this.hasWebSession();
    const homeRoot = await this.postInnerTube(
      'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
      { context: this.webRemixContext(), browseId: 'FEmusic_home' },
      WEB_REMIX_PROFILE,
      useAuth
    ).catch(() => null);

    let sections = homeRoot ? parseDiscoverShelves(homeRoot) : [];
    if (sections.length === 0) {
      const exploreRoot = await this.postInnerTube(
        'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
        { context: this.webRemixContext(), browseId: 'FEmusic_explore' },
        WEB_REMIX_PROFILE,
        useAuth
      ).catch(() => null);
      if (exploreRoot) {
        sections = parseDiscoverShelves(exploreRoot);
      }
    }
    return sections.slice(0, 3);
  }

  async openAudioSabrStream(
    videoId: string,
    quality: AudioQuality = 'best',
    codec: PreferredAudioCodec = 'auto'
  ): Promise<{
    videoId: string;
    mimeType: string;
    bitrateBps: number;
    contentLength?: number;
    audioStream: ReadableStream<ArrayBufferView<ArrayBufferLike>>;
    abort: () => Promise<void>;
  } | null> {
    const tokenBundle = await this.poTokens.getTokenBundle(videoId).catch(() => null);
    if (!tokenBundle) return null;

    const innertube = await this.poTokens.getInnertube();
    if (tokenBundle.visitorData) {
      innertube.session.context.client.visitorData = tokenBundle.visitorData;
    }

    const info = await innertube.getBasicInfo(videoId, {
      client: 'WEB',
      po_token: tokenBundle.poToken
    });
    const rawSabrUrl = info.streaming_data?.server_abr_streaming_url;
    const ustreamerConfig =
      info.player_config?.media_common_config?.media_ustreamer_request_config
        ?.video_playback_ustreamer_config;
    if (!rawSabrUrl || !ustreamerConfig || !innertube.session.player) {
      return null;
    }

    const serverAbrStreamingUrl = await innertube.session.player.decipher(rawSabrUrl);
    const { Constants, SabrStream, buildSabrFormat, EnabledTrackTypes } = await loadYtSabrRuntime();
    const sabrFormats = (info.streaming_data?.adaptive_formats ?? []).map(buildSabrFormat);
    const audioCandidates = sabrFormats
      .filter((f) => f.mimeType?.startsWith('audio/'))
      .map((f) => ({
        url: String(f.itag),
        mimeType: f.mimeType ?? '',
        bitrate: Number(f.bitrate ?? 128_000),
        itag: f.itag,
        contentLength: f.contentLength ? Number(f.contentLength) : undefined
      }));

    const picked = selectAudioFormat(audioCandidates, quality, codec);
    const pickedItag = picked ? Number(picked.url) : undefined;
    const clientNameId = Number(
      Constants.CLIENT_NAME_IDS[
        innertube.session.context.client.clientName as keyof typeof Constants.CLIENT_NAME_IDS
      ] ?? 1
    );

    const sabr = new SabrStream({
      videoId,
      serverAbrStreamingUrl,
      videoPlaybackUstreamerConfig: ustreamerConfig,
      poToken: tokenBundle.poToken,
      clientInfo: {
        clientName: clientNameId,
        clientVersion: innertube.session.context.client.clientVersion
      },
      formats: sabrFormats,
      callbacks: {
        onMintPoToken: async () => (await this.poTokens.mintRawPoToken(videoId)) ?? new Uint8Array(),
        onReloadPlayerResponse: async () => {
          const freshToken = await this.poTokens.getTokenBundle(videoId).catch(() => null);
          const refreshed = await innertube.getBasicInfo(videoId, {
            client: 'WEB',
            po_token: freshToken?.poToken
          });
          const nextRawUrl = refreshed.streaming_data?.server_abr_streaming_url ?? rawSabrUrl;
          const nextConfig =
            refreshed.player_config?.media_common_config?.media_ustreamer_request_config
              ?.video_playback_ustreamer_config ?? ustreamerConfig;
          return {
            serverAbrStreamingUrl: await innertube.session.player!.decipher(nextRawUrl),
            videoPlaybackUstreamerConfig: nextConfig
          };
        }
      }
    });

    const { audioStream, selectedFormats } = sabr.start({
      audioFormat: pickedItag,
      enabledTrackTypes: EnabledTrackTypes.AUDIO_ONLY,
      isPostLiveDvr: false
    });

    const chosen = selectedFormats.audioFormat;
    return {
      videoId,
      mimeType: (chosen.mimeType ?? 'audio/webm').split(';')[0] || 'audio/webm',
      bitrateBps: Number(chosen.bitrate ?? 128_000),
      contentLength: chosen.contentLength ? Number(chosen.contentLength) : undefined,
      audioStream,
      abort: async () => {
        await sabr.abort().catch(() => {});
      }
    };
  }

  async resolveAudioStream(
    videoId: string,
    quality: AudioQuality = 'best',
    codec: PreferredAudioCodec = 'auto'
  ): Promise<ResolvedAudioStream> {
    let lastErr: unknown;

    // 1. Öncelikli yol: Gerçek Chromium BotGuard poToken + youtubei.js decipher (WEB / MWEB)
    const tokenBundle = await this.poTokens.getTokenBundle(videoId).catch(() => null);
    if (tokenBundle) {
      try {
        const innertube = await this.poTokens.getInnertube();
        if (tokenBundle.visitorData) {
          innertube.session.context.client.visitorData = tokenBundle.visitorData;
        }

        for (const client of ['WEB', 'MWEB', 'IOS'] as const) {
          try {
            const info = await innertube.getBasicInfo(videoId, {
              client,
              po_token: client === 'IOS' ? tokenBundle.sessionPoToken : tokenBundle.poToken
            });
            const adaptive = info.streaming_data?.adaptive_formats ?? [];
            const candidates: Array<{
              url: string;
              mimeType: string;
              bitrate: number;
              contentLength?: number;
            }> = [];

            for (const fmt of adaptive) {
              if (!fmt.mime_type?.startsWith('audio/')) continue;
              let url = await fmt.decipher(innertube.session.player).catch(() => fmt.url ?? '');
              if (!url) continue;
              const u = new URL(url);
              const pot = client === 'IOS' ? tokenBundle.sessionPoToken : tokenBundle.poToken;
              if (pot && !u.searchParams.has('pot')) {
                u.searchParams.set('pot', pot);
              }
              candidates.push({
                url: u.toString(),
                mimeType: fmt.mime_type,
                bitrate: Number(fmt.bitrate ?? 128_000),
                contentLength: fmt.content_length ? Number(fmt.content_length) : undefined
              });
            }

            const best = selectAudioFormat(candidates, quality, codec);
            if (best) {
              const matched = candidates.find((c) => c.url === best.url);
              const expiresInSec = Number(info.streaming_data?.expires ? 18_000 : 21_600);
              return {
                videoId,
                streamUrl: best.url,
                mimeType: best.mimeType.split(';')[0] || 'audio/webm',
                bitrateBps: best.bitrate,
                contentLength: matched?.contentLength,
                userAgent: client === 'IOS' ? PLAYER_PROFILES[0].userAgent : tokenBundle.userAgent,
                expiresAtMs: Date.now() + expiresInSec * 1000
              };
            }
          } catch (err) {
            lastErr = err;
          }
        }
      } catch (err) {
        lastErr = err;
      }
    }

    // 2. Yedek yol: Doğrudan InnerTube profilleri
    for (const profile of PLAYER_PROFILES) {
      try {
        const payload: Record<string, unknown> = {
          context: {
            client: {
              clientName: profile.clientName,
              clientVersion: profile.clientVersion,
              hl: 'en',
              gl: 'US',
              ...(tokenBundle?.visitorData ? { visitorData: tokenBundle.visitorData } : {}),
              ...(profile.extraClient ?? {})
            }
          },
          ...(tokenBundle?.sessionPoToken
            ? { serviceIntegrityDimensions: { poToken: tokenBundle.sessionPoToken } }
            : {}),
          videoId,
          contentCheckOk: true,
          racyCheckOk: true
        };

        const root = await this.postInnerTube(
          'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
          payload,
          profile
        );

        const stream = extractBestAudioFormat(
          videoId,
          root,
          quality,
          codec,
          profile.userAgent,
          tokenBundle?.sessionPoToken
        );
        if (stream) return stream;
      } catch (err) {
        lastErr = err;
      }
    }

    throw new Error(
      `YouTube Music ses akışı çözümlenemedi (${videoId}): ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`
    );
  }

  private async postInnerTube(
    url: string,
    payload: Record<string, unknown>,
    profile: ClientProfile,
    useAuth = false,
    allowRefresh = true
  ): Promise<Record<string, unknown>> {
    const authHeaders = useAuth ? this.buildAuthHeaders() : {};
    const canRefresh = useAuth && allowRefresh && this.hasWebSession();
    const retry = () => this.postInnerTube(url, payload, profile, useAuth, false);
    const isWebRemix = profile.clientName === 'WEB_REMIX';
    const resp = await electronFetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': profile.userAgent,
        'X-YouTube-Client-Name': profile.headerId,
        'X-YouTube-Client-Version': profile.clientVersion,
        ...(isWebRemix
          ? { Origin: 'https://music.youtube.com', Referer: 'https://music.youtube.com/' }
          : {}),
        ...authHeaders
      },
      body: JSON.stringify(payload),
      // Aksi halde net.fetch, defaultSession çerez kavanozuyla elle verilen Cookie başlığını ezer
      credentials: 'omit'
    });

    if (!resp.ok) {
      const isAuthError = resp.status === 401 || resp.status === 403;
      if (canRefresh && isAuthError && (await this.recoverWebSession(authHeaders.Cookie))) {
        return retry();
      }
      throw new Error(`InnerTube HTTP ${resp.status}`);
    }
    const json = (await resp.json()) as Record<string, unknown>;
    if (canRefresh && isInnerTubeLoggedOut(json) && (await this.recoverWebSession(authHeaders.Cookie))) {
      return retry();
    }
    return json;
  }

  /** Paralel bir istek çerezleri çoktan yenilediyse yeni tarayıcı açmadan tekrar denenir. */
  private async recoverWebSession(sentCookies?: string): Promise<boolean> {
    const currentCookies = this.store?.getSecrets().ytMusicCookies;
    if (currentCookies && currentCookies !== sentCookies) return true;
    return this.refreshWebSessionFromBrowserProfile();
  }
}

interface BrowsePage {
  root: Record<string, unknown>;
  containers: Array<Record<string, unknown>>;
}

function findPageContainers(root: unknown, keys: string[]): Array<Record<string, unknown>> {
  for (const key of keys) {
    const found: Array<Record<string, unknown>> = [];
    collectObjectsByKey(root, key, found);
    if (found.length > 0) return found;
  }
  return [];
}

/** Eski (`nextContinuationData`) ve yeni (`continuationCommand`) token biçimlerini okur. */
function findContinuationToken(containers: Array<Record<string, unknown>>): string | null {
  for (const container of containers) {
    const legacy = findFirstStringByKey(container.continuations, 'continuation');
    if (legacy) return legacy;

    const renderers: Array<Record<string, unknown>> = [];
    collectObjectsByKey(
      container.contents ?? container.items ?? container.continuationItems,
      'continuationItemRenderer',
      renderers
    );
    const commands: Array<Record<string, unknown>> = [];
    collectObjectsByKey(renderers, 'continuationCommand', commands);
    const token = findFirstStringByKey(commands, 'token');
    if (token) return token;
  }
  return null;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function parseAccountMenuName(root: unknown): string {
  const headers: Array<Record<string, unknown>> = [];
  collectObjectsByKey(root, 'activeAccountHeaderRenderer', headers);
  const accountName = headers[0]?.accountName as
    | { runs?: Array<{ text?: string }>; simpleText?: string }
    | undefined;
  return accountName?.runs?.map((r) => r.text ?? '').join('') || accountName?.simpleText || '';
}

function extractBestAudioFormat(
  videoId: string,
  root: Record<string, unknown>,
  quality: AudioQuality,
  codec: PreferredAudioCodec,
  userAgent: string,
  poToken?: string
): ResolvedAudioStream | null {
  const streamingData = root.streamingData as Record<string, unknown> | undefined;
  if (!streamingData) return null;

  const expiresInSec = Number(streamingData.expiresInSeconds ?? 21_600);
  const formats = (streamingData.adaptiveFormats as Array<Record<string, unknown>> | undefined) ?? [];

  const candidates = formats
    .filter((f) => typeof f.url === 'string' && f.url.length > 0)
    .map((f) => {
      const u = new URL(String(f.url));
      if (poToken && !u.searchParams.has('pot')) u.searchParams.set('pot', poToken);
      return {
        url: u.toString(),
        mimeType: String(f.mimeType ?? ''),
        bitrate: Number(f.bitrate ?? 128_000),
        contentLength: f.contentLength ? Number(f.contentLength) : undefined
      };
    });

  const best = selectAudioFormat(candidates, quality, codec);
  if (!best) return null;
  const matched = candidates.find((c) => c.url === best.url);

  return {
    videoId,
    streamUrl: best.url,
    mimeType: best.mimeType.split(';')[0] || 'audio/webm',
    bitrateBps: best.bitrate,
    contentLength: matched?.contentLength,
    userAgent,
    expiresAtMs: Date.now() + expiresInSec * 1000
  };
}

function extractPlaylistTitle(root: unknown): string | null {
  for (const key of ['musicResponsiveHeaderRenderer', 'musicDetailHeaderRenderer']) {
    const headers: Array<Record<string, unknown>> = [];
    collectObjectsByKey(root, key, headers);
    for (const h of headers) {
      const runs = (h.title as Record<string, unknown> | undefined)?.runs as
        | Array<{ text?: string }>
        | undefined;
      const text = (runs ?? [])
        .map((r) => r.text ?? '')
        .join('')
        .trim();
      if (text) return text;
    }
  }
  return null;
}

function parseBrowseTracks(root: unknown): Track[] {
  const fromResponsive = parseSearchTracks(root);
  if (fromResponsive.length > 0) return fromResponsive;

  const videoRenderers: Array<Record<string, unknown>> = [];
  collectObjectsByKey(root, 'playlistVideoRenderer', videoRenderers);
  const seen = new Set<string>();
  const tracks: Track[] = [];

  for (const item of videoRenderers) {
    const videoId = typeof item.videoId === 'string' ? item.videoId : null;
    if (!videoId || seen.has(videoId)) continue;
    const titleRuns = (item.title as Record<string, unknown> | undefined)?.runs as
      | Array<{ text?: string }>
      | undefined;
    const title = (titleRuns ?? [])
      .map((r) => r.text ?? '')
      .join('')
      .trim();
    if (!title) continue;

    const artistRuns = (item.shortBylineText as Record<string, unknown> | undefined)?.runs as
      | Array<{ text?: string }>
      | undefined;
    const primaryArtist = artistRuns?.[0]?.text?.trim() || 'YouTube';
    const lengthSec = Number(item.lengthSeconds ?? 0);
    const thumbList = (item.thumbnail as Record<string, unknown> | undefined)?.thumbnails as
      | Array<{ url?: string; width?: number }>
      | undefined;
    const artworkUrl = [...(thumbList ?? [])].sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.url;

    seen.add(videoId);
    tracks.push({
      canonicalId: `yt:${videoId}`,
      title,
      artists: [{ id: `yt_artist:${primaryArtist}`, name: primaryArtist }],
      durationMs: Number.isFinite(lengthSec) && lengthSec > 0 ? lengthSec * 1000 : 0,
      artworkUrl,
      ytVideoId: videoId,
      isOfficialTopicChannel: false
    });
  }
  return tracks;
}

const RESULT_TYPE_LABELS = new Set(['song', 'şarkı', 'video']);
/** "1.2M plays", "12 B görüntüleme" gibi sayaçlar sanatçı ya da albüm adı değildir. */
const PLAY_COUNT_PATTERN =
  /^\d[\d.,]*\s*(?:\p{L}{1,3}\.?\s+)?(?:plays|views|oynatma|çalma|dinlenme|dinleme|görüntüleme|izlenme)$/iu;

function parseSubtitleMetadata(subtitleRuns: string[]): {
  primaryArtist: string;
  albumTitle?: string;
  durationMs: number;
} {
  const durationMs =
    subtitleRuns
      .map(parseDurationMs)
      .filter((d): d is number => d !== null)
      .pop() ?? 0;

  const metaParts = subtitleRuns.filter(
    (r) =>
      r !== '•' &&
      r !== ' • ' &&
      !RESULT_TYPE_LABELS.has(r.toLocaleLowerCase('tr')) &&
      parseDurationMs(r) === null &&
      !PLAY_COUNT_PATTERN.test(r)
  );

  return {
    primaryArtist: metaParts[0] ?? 'Bilinmeyen Sanatçı',
    albumTitle: metaParts[1],
    durationMs
  };
}

function parseSearchTracks(root: unknown): Track[] {
  const seen = new Set<string>();
  const tracks: Track[] = [];

  const cardShelves: Array<Record<string, unknown>> = [];
  collectObjectsByKey(root, 'musicCardShelfRenderer', cardShelves);
  for (const card of cardShelves) {
    const videoId =
      findFirstStringByKey(card.onTap, 'videoId') ??
      findFirstStringByKey(card.buttons, 'videoId');
    if (!videoId || seen.has(videoId)) continue;

    const title = (
      (card.title as Record<string, unknown> | undefined)?.runs as
        | Array<{ text?: string }>
        | undefined
    )
      ?.map((r) => r.text ?? '')
      .join('')
      .trim();
    if (!title) continue;

    const subtitleRuns = (
      ((card.subtitle as Record<string, unknown> | undefined)?.runs as
        | Array<{ text?: string }>
        | undefined) ?? []
    )
      .map((r) => (r.text ?? '').trim())
      .filter(Boolean);
    const { primaryArtist, albumTitle, durationMs } = parseSubtitleMetadata(subtitleRuns);

    const cardThumbs = (
      ((card.thumbnail as Record<string, unknown> | undefined)
        ?.musicThumbnailRenderer as Record<string, unknown> | undefined)
        ?.thumbnail as Record<string, unknown> | undefined
    )?.thumbnails as Array<{ url?: string; width?: number }> | undefined;
    const cardArtwork = [...(cardThumbs ?? [])]
      .sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]
      ?.url?.replace(/=w\d+-h\d+/, '=w512-h512');

    seen.add(videoId);
    tracks.push({
      canonicalId: `yt:${videoId}`,
      title,
      artists: [{ id: `yt_artist:${primaryArtist}`, name: primaryArtist }],
      albumTitle,
      durationMs,
      artworkUrl: cardArtwork,
      ytVideoId: videoId,
      isOfficialTopicChannel: true
    });
  }

  const renderers: Array<Record<string, unknown>> = [];
  collectObjectsByKey(root, 'musicResponsiveListItemRenderer', renderers);

  for (const item of renderers) {
    const videoId = findFirstStringByKey(item, 'videoId');
    if (!videoId || seen.has(videoId)) continue;

    const flexColumns = item.flexColumns as Array<Record<string, unknown>> | undefined;
    if (!flexColumns || flexColumns.length === 0) continue;

    const title = extractRunsText(flexColumns[0]);
    if (!title) continue;

    const subtitleRuns = extractRunsList(flexColumns[1]);
    const { primaryArtist, albumTitle, durationMs } = parseSubtitleMetadata(subtitleRuns);

    const thumbList = (
      ((item.thumbnail as Record<string, unknown> | undefined)
        ?.musicThumbnailRenderer as Record<string, unknown> | undefined)
        ?.thumbnail as Record<string, unknown> | undefined
    )?.thumbnails as Array<{ url?: string; width?: number }> | undefined;

    const bestThumb = [...(thumbList ?? [])]
      .sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]
      ?.url?.replace(/=w\d+-h\d+/, '=w512-h512');

    seen.add(videoId);
    tracks.push({
      canonicalId: `yt:${videoId}`,
      title,
      artists: [{ id: `yt_artist:${primaryArtist}`, name: primaryArtist }],
      albumTitle,
      durationMs,
      artworkUrl: bestThumb,
      ytVideoId: videoId,
      isOfficialTopicChannel: true
    });
  }

  return tracks;
}

function extractRunsText(flexColumn: Record<string, unknown> | undefined): string {
  return extractRunsList(flexColumn).join('').trim();
}

function extractRunsList(flexColumn: Record<string, unknown> | undefined): string[] {
  const runs = (
    (flexColumn?.musicResponsiveListItemFlexColumnRenderer as Record<string, unknown> | undefined)
      ?.text as Record<string, unknown> | undefined
  )?.runs as Array<{ text?: string }> | undefined;

  return (runs ?? []).map((r) => (r.text ?? '').trim()).filter(Boolean);
}

function parseDurationMs(text: string): number | null {
  const parts = text.split(':');
  if (parts.length < 2 || parts.length > 3) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;
  const sec =
    nums.length === 2 ? nums[0] * 60 + nums[1] : nums[0] * 3600 + nums[1] * 60 + nums[2];
  return sec * 1000;
}

function collectObjectsByKey(
  node: unknown,
  key: string,
  out: Array<Record<string, unknown>>
): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectObjectsByKey(item, key, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  for (const [k, v] of Object.entries(obj)) {
    if (k === key && v && typeof v === 'object' && !Array.isArray(v)) {
      out.push(v as Record<string, unknown>);
    } else {
      collectObjectsByKey(v, key, out);
    }
  }
}

export function parseDiscoverShelves(root: unknown): DiscoverSection[] {
  const carousels: Array<Record<string, unknown>> = [];
  collectObjectsByKey(root, 'musicCarouselShelfRenderer', carousels);

  const sections: DiscoverSection[] = [];
  const seenTitles = new Set<string>();

  for (let i = 0; i < carousels.length; i++) {
    const shelf = carousels[i];
    const headerTitle = (
      (
        (shelf.header as Record<string, unknown> | undefined)
          ?.musicCarouselShelfBasicHeaderRenderer as Record<string, unknown> | undefined
      )?.title as Record<string, unknown> | undefined
    )?.runs as Array<{ text?: string }> | undefined;
    const rawTitle = (headerTitle ?? [])
      .map((r) => r.text ?? '')
      .join('')
      .trim();
    const title = rawTitle || 'YouTube Music Keşfet';
    if (seenTitles.has(title)) continue;

    const songsFromResponsive = parseSearchTracks(shelf);
    const twoRowItems: Array<Record<string, unknown>> = [];
    collectObjectsByKey(shelf, 'musicTwoRowItemRenderer', twoRowItems);
    const songsFromTwoRow: Track[] = [];
    for (const item of twoRowItems) {
      const videoId = findFirstStringByKey(item.navigationEndpoint, 'videoId');
      if (!videoId) continue;
      const t = (
        (item.title as Record<string, unknown> | undefined)?.runs as Array<{ text?: string }> | undefined
      )
        ?.map((r) => r.text ?? '')
        .join('')
        .trim();
      if (!t) continue;
      const sub = (
        (item.subtitle as Record<string, unknown> | undefined)?.runs as
          | Array<{ text?: string }>
          | undefined
      )
        ?.map((r) => r.text ?? '')
        .filter((part) => part && part !== ' • ' && part !== '•');
      const thumbs = (
        (item.thumbnailRenderer as Record<string, unknown> | undefined)?.musicThumbnailRenderer as
          | Record<string, unknown>
          | undefined
      )?.thumbnail as { thumbnails?: Array<{ url?: string; width?: number }> } | undefined;
      const art = [...(thumbs?.thumbnails ?? [])]
        .sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]
        ?.url?.replace(/=w\d+-h\d+/, '=w512-h512');
      const artist = sub?.[0]?.trim() || 'YouTube Music';
      songsFromTwoRow.push({
        canonicalId: `yt:${videoId}`,
        title: t,
        artists: [{ id: `yt_artist:${artist}`, name: artist }],
        durationMs: 0,
        artworkUrl: art,
        ytVideoId: videoId,
        isOfficialTopicChannel: true
      });
    }

    const dedup = new Map<string, Track>();
    for (const track of [...songsFromResponsive, ...songsFromTwoRow]) {
      if (track.ytVideoId && !dedup.has(track.ytVideoId)) {
        dedup.set(track.ytVideoId, track);
      }
    }
    const tracks = Array.from(dedup.values()).slice(0, 12);
    if (tracks.length === 0) continue;

    seenTitles.add(title);
    sections.push({
      id: `ytm-discover-${i}`,
      title: `YouTube Music · ${title}`,
      source: 'YOUTUBE_MUSIC',
      tracks
    });
    if (sections.length >= 3) break;
  }

  return sections;
}

function findFirstStringByKey(node: unknown, key: string): string | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findFirstStringByKey(item, key);
      if (found) return found;
    }
    return null;
  }
  const obj = node as Record<string, unknown>;
  if (typeof obj[key] === 'string' && obj[key]) return obj[key] as string;
  for (const v of Object.values(obj)) {
    const found = findFirstStringByKey(v, key);
    if (found) return found;
  }
  return null;
}
