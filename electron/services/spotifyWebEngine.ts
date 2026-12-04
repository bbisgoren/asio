import { audioOutputScript } from '../audioOutput';
import { t } from '../i18n';
import { app } from 'electron';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  type CdpClient,
  type CdpTarget,
  connectCdpSocket,
  killPidTree,
  resolveChromiumBrowser,
  waitForDevToolsEndpoint
} from './browserDiscovery';
import {
  SDK_ERROR_PREFIX,
  SDK_PAGE_ERRORS,
  SDK_READY_PREFIX,
  startSdkPlayerServer,
  type SdkPageError,
  type SdkPlayerServer
} from './spotifySdkServer';
import { hasInternalWidevine, INTERNAL_PLAYER, launchInternalPlayer } from './spotifyInternalPlayer';

export type SpotifyWebEngineAuth =
  | { mode: 'web'; spDc: string }
  | { mode: 'pkce'; getAccessToken: () => Promise<string | null> };

export type SpotifyWebEngineStartResult =
  | { ok: true; deviceId: string }
  | {
      ok: false;
      reason: 'BINARY_MISSING' | 'AUTH_MISSING' | 'START_FAILED' | 'CANCELLED';
      detail: string;
    };

export type CdpSession = Pick<CdpClient, 'send' | 'onEvent' | 'close'>;

export interface BrowserLaunch {
  child: ChildProcess;
  connect(): Promise<CdpSession>;
  /** Memory measurement for the in-app player, whose process tree cannot be measured externally. */
  memory?: () => SpotifyEngineMemory;
}

export interface SpotifyWebEngineOptions {
  profileDir?: string;
  resolveBrowser?: () => string | null;
  idleShutdownMs?: number;
  launchBrowser?: (browserPath: string, args: string[], profileDir: string) => BrowserLaunch;
}

export const DEFAULT_IDLE_SHUTDOWN_MS = 90_000;
export const STARTUP_TIMEOUT_MS = 25_000;
const BROWSER_EXIT_TIMEOUT_MS = 3000;

export interface SpotifyEngineMemory {
  /** Total private memory (PrivateMemorySize64) on Windows, in MB. */
  mb: number;
  processCount: number;
  /** For the in-app player, this memory is already included in ASIO's process measurements. */
  includedInApp?: boolean;
}

/**
 * Measures private memory only for processes in the tree rooted at the process ASIO spawned.
 * The CreationDate check prevents reused PIDs from entering the tree.
 */
export function buildEngineMemoryScript(rootPid: number): string {
  const root = Math.trunc(rootPid);
  return `
    $all = @(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate)
    $tree = @($all | Where-Object { $_.ProcessId -eq ${root} })
    $ids = @()
    for ($i = 0; $i -lt $tree.Count; $i++) {
      $parent = $tree[$i]
      $ids += [int]$parent.ProcessId
      $tree += @($all | Where-Object { $_.ParentProcessId -eq $parent.ProcessId -and $_.CreationDate -ge $parent.CreationDate -and $ids -notcontains [int]$_.ProcessId })
    }
    $procs = @()
    if ($ids.Count -gt 0) { $procs = @(Get-Process -Id $ids -ErrorAction SilentlyContinue) }
    $sumBytes = ($procs | Measure-Object -Property PrivateMemorySize64 -Sum).Sum
    if (-not $sumBytes) { $sumBytes = 0 }
    [PSCustomObject]@{ processCount = $procs.Count; mb = [math]::Round($sumBytes / 1MB, 1) } | ConvertTo-Json -Compress
  `;
}

export const BLOCKED_NON_AUDIO_URLS = [
  '*.css',
  '*.css?*',
  '*.woff',
  '*.woff2',
  '*.ttf',
  '*.otf',
  '*.eot',
  '*.jpg',
  '*.jpeg',
  '*.png',
  '*.webp',
  '*.gif',
  '*.svg',
  '*.ico',
  'https://i.scdn.co/*',
  'https://mosaic.scdn.co/*',
  'https://image-cdn-ak.spotifycdn.com/*',
  'https://image-cdn-fa.spotifycdn.com/*',
  'https://lineup-images.scdn.co/*',
  'https://seeded-session-images.scdn.co/*',
  'https://t.scdn.co/*',
  'https://charts-images.scdn.co/*',
  'https://*.spotify.com/color-lyrics/*',
  'https://*.spotify.com/timesynced-text-distribution/*',
  'https://*.spotify.com/gabo-receiver-service/*',
  'https://*.spotify.com/gander/*',
  'https://*.spotify.com/pendragon/*',
  'https://*.spotify.com/ads/*',
  'https://www.googletagmanager.com/*',
  'https://www.google-analytics.com/*',
  'https://www.gstatic.com/recaptcha/*',
  'https://open.spotifycdn.com/cdn/build/web-player/pip-mini-player*'
];

export const AUDIO_ONLY_DOM_SCRIPT = `(() => {
  try {
    const inject = () => {
      if (document.getElementById('asio-audio-only-style')) return;
      const st = document.createElement('style');
      st.id = 'asio-audio-only-style';
      st.textContent = 'html,body{display:none!important;visibility:hidden!important}*{animation:none!important;transition:none!important}';
      (document.head || document.documentElement)?.appendChild(st);
    };
    inject();
    document.addEventListener('DOMContentLoaded', inject, { once: true });

    if (!window.__asioFetchPatched && typeof window.fetch === 'function') {
      window.__asioFetchPatched = true;
      const origFetch = window.fetch.bind(window);
      const DEVICE_RE = /\\/track-playback\\/v1\\/devices|\\/connect-state\\/v1\\/devices\\//i;
      window.fetch = (input, init) => {
        try {
          const url = typeof input === 'string' ? input : input?.url || '';
          if (DEVICE_RE.test(url) && typeof init?.body === 'string') {
            const parsed = JSON.parse(init.body);
            let changed = false;
            if (parsed?.device && typeof parsed.device.name === 'string') {
              parsed.device.name = 'ASIO';
              changed = true;
            }
            if (parsed?.device?.device_info && typeof parsed.device.device_info.name === 'string') {
              parsed.device.device_info.name = 'ASIO';
              changed = true;
            }
            if (parsed?.device_info && typeof parsed.device_info.name === 'string') {
              parsed.device_info.name = 'ASIO';
              changed = true;
            }
            if (changed) {
              return origFetch(input, { ...init, body: JSON.stringify(parsed) });
            }
          }
        } catch {}
        return origFetch(input, init);
      };
    }
  } catch {}
})();`;

/** Plays Spotify inside ASIO if Castlabs Electron is available; otherwise looks for Edge/Chrome. */
function defaultResolveBrowser(): string | null {
  return hasInternalWidevine() ? INTERNAL_PLAYER : resolveChromiumBrowser('edge-first');
}

function defaultLaunchBrowser(
  browserPath: string,
  args: string[],
  profileDir: string
): BrowserLaunch {
  if (browserPath === INTERNAL_PLAYER) return launchInternalPlayer();
  const child = spawn(browserPath, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  return {
    child,
    connect: async () => {
      const { port } = await waitForDevToolsEndpoint(child, profileDir, STARTUP_TIMEOUT_MS);
      const targetsResp = await fetch(`http://127.0.0.1:${port}/json/list`, {
        signal: AbortSignal.timeout(5000)
      });
      if (!targetsResp.ok) throw new Error(t('CDP target list HTTP {0}', targetsResp.status));
      const targets = (await targetsResp.json()) as CdpTarget[];
      const pageTarget =
        targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl) ??
        targets.find((t) => Boolean(t.webSocketDebuggerUrl));
      if (!pageTarget?.webSocketDebuggerUrl) throw new Error(t('CDP page target not found.'));
      return connectCdpSocket(pageTarget.webSocketDebuggerUrl);
    }
  };
}

function hasExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

function consoleText(params: Record<string, unknown>): string {
  const args = (params.args as Array<{ value?: unknown }> | undefined) ?? [];
  return args.map((a) => String(a.value ?? '')).join(' ');
}

class SdkStartError extends Error {
  constructor(reason: SdkPageError | 'ready_timeout') {
    super(t('Could not start Spotify Web Playback SDK ({0}).', reason));
  }
}

/**
 * Engine that plays Spotify Premium tracks directly inside ASIO via a hidden (--headless=new)
 * Edge/Chrome Widevine session without launching external Spotify.exe.
 * Shuts itself down after being idle to consume 0 MB of memory.
 */
export class SpotifyWebEngine {
  private readonly profileDir: string;
  private readonly resolveBrowser: () => string | null;
  private readonly idleShutdownMs: number;

  private readonly launchBrowser: NonNullable<SpotifyWebEngineOptions['launchBrowser']>;
  private proc: ChildProcess | null = null;
  private cdp: CdpSession | null = null;
  private audioOutput = '';
  private sdkServer: SdkPlayerServer | null = null;
  /** Do not launch a new browser with the same profile until the closing browser releases it. */
  private browserExit: Promise<void> | null = null;
  /** Do not launch a new browser if a profile wipe requested on disconnect has not succeeded yet. */
  private profileWipePending = false;
  private activePath: 'sdk-pkce' | 'full' | null = null;
  private launchMemory: (() => SpotifyEngineMemory) | null = null;
  private internalPlayer = false;
  private deviceId: string | null = null;
  private lastError = '';
  /** Track license (POST + authorization) responses; certificate requests and preflight checks are excluded. */
  private licenseResults: Array<'ok' | 'denied'> = [];
  private stopLicenseWatch: (() => void) | null = null;
  private generation = 0;
  private startPromise: Promise<SpotifyWebEngineStartResult> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  /** In-flight device registration waits; timers and listeners are released immediately on stop. */
  private readonly pendingWaits = new Set<() => void>();
  private memoryQuery: { promise: Promise<SpotifyEngineMemory>; cancel: () => void } | null = null;

  constructor(options: SpotifyWebEngineOptions = {}) {
    this.profileDir =
      options.profileDir ??
      path.join(
        typeof app?.getPath === 'function' ? app.getPath('userData') : os.tmpdir(),
        'asio-spotify-webengine'
      );
    this.resolveBrowser = options.resolveBrowser ?? defaultResolveBrowser;
    this.idleShutdownMs = options.idleShutdownMs ?? DEFAULT_IDLE_SHUTDOWN_MS;
    this.launchBrowser = options.launchBrowser ?? defaultLaunchBrowser;
  }

  isAvailable(): boolean {
    return this.resolveBrowser() !== null;
  }

  isRunning(): boolean {
    const child = this.proc;
    return Boolean(child && !child.killed && !hasExited(child) && this.deviceId);
  }

  getDeviceId(): string | null {
    return this.deviceId;
  }

  getLicenseResultCount(): number {
    return this.licenseResults.length;
  }

  /**
   * Waits for the first track license result after `afterCount`. If Spotify denies the license
   * (HTTP 4xx), the web player skips the track and plays its own recommendations; this detects that.
   */
  async waitForLicenseResult(afterCount: number, timeoutMs: number): Promise<'ok' | 'denied' | 'unknown'> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const result = this.licenseResults[afterCount];
      if (result) return result;
      await new Promise((r) => setTimeout(r, 100));
    }
    return 'unknown';
  }

  private watchPlaybackLicenses(cdp: CdpSession): void {
    this.licenseResults = [];
    const pending = new Set<string>();
    this.stopLicenseWatch?.();
    this.stopLicenseWatch = cdp.onEvent((method, params) => {
      const requestId = String(params.requestId ?? '');
      if (method === 'Network.requestWillBeSent') {
        const req = params.request as { url?: string; method?: string; headers?: Record<string, string> } | undefined;
        const hasAuth = Object.keys(req?.headers ?? {}).some((h) => h.toLowerCase() === 'authorization');
        if (req?.method === 'POST' && hasAuth && req.url?.includes('/widevine-license/')) pending.add(requestId);
      } else if (method === 'Network.responseReceived' && pending.has(requestId)) {
        pending.delete(requestId);
        const status = Number((params.response as { status?: number } | undefined)?.status ?? 0);
        this.licenseResults.push(status >= 400 && status < 500 ? 'denied' : 'ok');
        if (status >= 400) console.warn(`[spotify-engine] Widevine license denied (HTTP ${status})`);
      }
    });
  }

  getLastError(): string {
    return this.lastError;
  }

  touchActivity(): void {
    if (!this.proc) return;
    this.clearIdleTimer();
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      this.stop();
    }, this.idleShutdownMs);
    this.idleTimer.unref?.();
  }

  private clearIdleTimer(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  getMemoryUsageMb(): Promise<SpotifyEngineMemory> {
    const empty: SpotifyEngineMemory = { mb: 0, processCount: 0 };
    if (this.launchMemory) return Promise.resolve(this.isRunning() ? this.launchMemory() : empty);
    const rootPid = this.proc?.pid;
    if (!this.isRunning() || !rootPid || process.platform !== 'win32') {
      return Promise.resolve(empty);
    }
    // Concurrent panel queries share a single PowerShell process
    if (this.memoryQuery) return this.memoryQuery.promise;

    let cancel = () => {};
    const promise = new Promise<SpotifyEngineMemory>((resolve) => {
      const child = execFile(
        'powershell',
        ['-NoProfile', '-NonInteractive', '-Command', buildEngineMemoryScript(rootPid)],
        { windowsHide: true, timeout: 4000 },
        (err, stdout) => {
          if (this.memoryQuery?.promise === promise) this.memoryQuery = null;
          if (err || !stdout) {
            resolve(empty);
            return;
          }
          try {
            const parsed = JSON.parse(stdout.trim()) as { mb?: number; processCount?: number };
            resolve({
              mb: Number(parsed.mb ?? 0),
              processCount: Number(parsed.processCount ?? 0)
            });
          } catch {
            resolve(empty);
          }
        }
      );
      cancel = () => {
        child.kill();
        resolve(empty);
      };
    });
    this.memoryQuery = { promise, cancel: () => cancel() };
    return promise;
  }

  setAudioOutput(label: string): void {
    this.audioOutput = label;
    void this.cdp?.send('Runtime.evaluate', { expression: audioOutputScript(label) }).catch(() => {});
  }

  async ensureStarted(auth: SpotifyWebEngineAuth): Promise<SpotifyWebEngineStartResult> {
    if (this.isRunning() && this.deviceId) {
      this.touchActivity();
      return { ok: true, deviceId: this.deviceId };
    }

    if (this.startPromise) {
      return this.startPromise;
    }

    const gen = this.generation;
    const promise = this.startInternal(auth, gen).finally(() => {
      // Finishing an older start does not clear the promise of a newer one
      if (this.startPromise === promise) this.startPromise = null;
    });
    this.startPromise = promise;
    return promise;
  }

  private async startInternal(
    auth: SpotifyWebEngineAuth,
    gen: number
  ): Promise<SpotifyWebEngineStartResult> {
    const browserPath = this.resolveBrowser();
    if (!browserPath) {
      this.lastError = t('Could not find Microsoft Edge or Google Chrome with Widevine support.');
      return { ok: false, reason: 'BINARY_MISSING', detail: this.lastError };
    }

    if (auth.mode === 'web' && !auth.spDc) {
      this.lastError = t('Spotify web session cookie (sp_dc) not found.');
      return { ok: false, reason: 'AUTH_MISSING', detail: this.lastError };
    }

    this.cleanupHandles();

    // stop() already closes this attempt's resources; do not call shared cleanup here,
    // or a stale attempt could kill a newer start's process.
    const cancelled: SpotifyWebEngineStartResult = {
      ok: false,
      reason: 'CANCELLED',
      detail: t('Startup canceled.')
    };
    if (this.profileWipePending && !this.browserExit) this.queueProfileWipe();
    if (this.browserExit) {
      await this.browserExit;
      if (gen !== this.generation) return cancelled;
    }
    if (this.profileWipePending) {
      this.lastError = t('Could not delete the previous Spotify session profile.');
      return { ok: false, reason: 'START_FAILED', detail: this.lastError };
    }
    fs.mkdirSync(this.profileDir, { recursive: true });

    const args = [
      '--headless=new',
      '--autoplay-policy=no-user-gesture-required',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-sync',
      '--disable-background-networking',
      '--disable-gpu',
      '--disable-gpu-compositing',
      '--disable-software-rasterizer',
      '--window-size=1,1',
      '--blink-settings=imagesEnabled=false',
      '--disable-dev-shm-usage',
      '--disable-default-apps',
      '--disable-notifications',
      '--disable-component-extensions-with-background-pages',
      '--js-flags=--max-old-space-size=96',
      // Only affects this process in ASIO's dedicated profile
      '--renderer-process-limit=1',
      '--disk-cache-size=1',
      '--media-cache-size=1',
      '--disable-crash-reporter',
      '--disable-features=Translate,msEdgeSidebarV2,OptimizationHints,MediaRouter,CalculateNativeWinOcclusion',
      `--user-data-dir=${this.profileDir}`,
      '--remote-debugging-port=0',
      'about:blank'
    ];

    let launch: BrowserLaunch;
    try {
      launch = this.launchBrowser(browserPath, args, this.profileDir);
      this.proc = launch.child;
      this.launchMemory = launch.memory ?? null;
      this.internalPlayer = browserPath === INTERNAL_PLAYER;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      return { ok: false, reason: 'START_FAILED', detail: this.lastError };
    }

    const { child } = launch;
    const exitedError = t('Spotify browser process exited unexpectedly.');
    const assertOwned = () => {
      if (this.proc !== child) throw new Error(exitedError);
    };
    child.once('exit', () => this.handleUnexpectedExit(child));

    try {
      const cdp = await launch.connect();

      if (gen !== this.generation) {
        cdp.close();
        return cancelled;
      }
      if (this.proc !== child) {
        cdp.close();
        throw new Error(exitedError);
      }

      this.cdp = cdp;
      this.watchPlaybackLicenses(cdp);
      await cdp.send('Page.enable');
      // Runs on every page the player loads, before its own scripts.
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: audioOutputScript(this.audioOutput) }).catch(() => {});
      await cdp.send('Network.enable');
      await cdp.send('Runtime.enable');
      if (gen !== this.generation) return cancelled;

      let deviceId: string;
      if (auth.mode === 'pkce') {
        deviceId = await this.startPkcePlayer(cdp, auth.getAccessToken, gen);
        if (gen !== this.generation) return cancelled;
        this.activePath = 'sdk-pkce';
      } else {
        deviceId = await this.startWebPlayer(cdp, auth.spDc, gen);
        if (gen !== this.generation) return cancelled;
        this.activePath = 'full';
      }
      this.setAudioOutput(this.audioOutput);

      assertOwned();
      this.deviceId = deviceId;
      this.lastError = '';
      this.touchActivity();
      return { ok: true, deviceId };
    } catch (err) {
      if (gen !== this.generation) return cancelled;
      this.lastError =
        this.proc !== child ? exitedError : err instanceof Error ? err.message : String(err);
      this.cleanupHandles();
      return { ok: false, reason: 'START_FAILED', detail: this.lastError };
    }
  }

  getPathDiagnostic(): string {
    if (!this.deviceId) return '';
    const host = this.internalPlayer ? t('Built-in') : 'Edge/Chrome';
    return `${this.activePath === 'sdk-pkce' ? 'Web Playback SDK (PKCE)' : t('Full web player')} · ${host}`;
  }

  /** Time-bounded wait that can be canceled immediately by stop(). */
  private cancellableWait<T>(
    timeoutMs: number,
    timeoutError: () => Error,
    setup: (done: (err: Error | null, value?: T) => void) => void
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const done = (err: Error | null, value?: T) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.pendingWaits.delete(abort);
        if (err) reject(err);
        else resolve(value as T);
      };
      const abort = () => done(new Error(t('Canceled.')));
      this.pendingWaits.add(abort);
      const timer = setTimeout(() => done(timeoutError()), timeoutMs);
      setup(done);
    });
  }

  private navigationWait(
    cdp: CdpSession,
    url: string,
    timeoutMs: number
  ): { promise: Promise<void>; cancel: () => void } {
    let cancel = () => {};
    const promise = this.cancellableWait<void>(
      timeoutMs,
      () => new Error(t('Spotify page navigation timed out.')),
      (done) => {
        cancel = () => done(new Error(t('Canceled.')));
        cdp.send('Page.navigate', { url }).then(
          () => done(null),
          (err: Error) => done(err)
        );
      }
    );
    return { promise, cancel: () => cancel() };
  }

  private async startWebPlayer(cdp: CdpSession, spDc: string, gen: number): Promise<string> {
    if (gen !== this.generation) throw new Error(t('Canceled.'));
    await cdp.send('Network.setBlockedURLs', { urls: BLOCKED_NON_AUDIO_URLS }).catch(() => {});
    await cdp
      .send('Page.addScriptToEvaluateOnNewDocument', { source: AUDIO_ONLY_DOM_SCRIPT })
      .catch(() => {});
    if (gen !== this.generation) throw new Error(t('Canceled.'));
    await cdp.send('Network.setCookie', {
      name: 'sp_dc',
      value: spDc,
      domain: '.spotify.com',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'None'
    });

    if (gen !== this.generation) throw new Error(t('Canceled.'));
    let cancelDeviceWait = () => {};
    const deviceIdPromise = new Promise<string>((resolve, reject) => {
      let settled = false;
      let bodyTimer: ReturnType<typeof setTimeout> | undefined;
      const done = (err: Error | null, id?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearTimeout(bodyTimer);
        unsub();
        this.pendingWaits.delete(abort);
        if (err) reject(err);
        else resolve(id!);
      };
      const abort = () => done(new Error(t('Canceled.')));
      cancelDeviceWait = abort;
      this.pendingWaits.add(abort);

      const timer = setTimeout(
        () => done(new Error(t('Spotify Web Player device registration timed out.'))),
        STARTUP_TIMEOUT_MS
      );

      const unsub = cdp.onEvent((method, params) => {
        if (gen !== this.generation) {
          done(new Error(t('Canceled.')));
          return;
        }
        if (method === 'Network.requestWillBeSent') {
          const req = params.request as { url?: string; postData?: string } | undefined;
          const url = req?.url ?? '';
          const mUrl =
            url.match(/\/track-playback\/v1\/devices\/([a-f0-9]{32,64})/i) ??
            url.match(/\/connect-state\/v1\/devices\/(?!hobs_)([a-f0-9]{32,64})/i);
          if (mUrl?.[1]) {
            done(null, mUrl[1]);
            return;
          }
          if (url.includes('/track-playback/v1/devices') && req?.postData) {
            const mBody = req.postData.match(/"device_id"\s*:\s*"([a-f0-9]{32,64})"/i);
            if (mBody?.[1]) {
              clearTimeout(bodyTimer);
              bodyTimer = setTimeout(() => done(null, mBody[1]), 600);
            }
          }
        }
      });
    });
    const navigation = this.navigationWait(cdp, 'https://open.spotify.com/', STARTUP_TIMEOUT_MS);
    let deviceId: string;
    try {
      [deviceId] = await Promise.all([deviceIdPromise, navigation.promise]);
    } catch (err) {
      // Only release waits belonging to this attempt
      cancelDeviceWait();
      navigation.cancel();
      throw err;
    }
    void cdp.send('HeapProfiler.enable').then(() => cdp.send('HeapProfiler.collectGarbage')).catch(() => {});
    return deviceId;
  }

  /** Opens the SDK page and waits for 'ready'; the token server stays open until the engine stops. */
  private async startPkcePlayer(
    cdp: CdpSession,
    getAccessToken: () => Promise<string | null>,
    gen: number
  ): Promise<string> {
    const server = await startSdkPlayerServer(getAccessToken);
    if (gen !== this.generation) {
      server.close();
      throw new Error(t('Canceled.'));
    }
    this.sdkServer = server;

    let cancelReady = () => {};
    let unsubscribe = () => {};
    const readyPromise = this.cancellableWait<string>(
      STARTUP_TIMEOUT_MS,
      () => new SdkStartError('ready_timeout'),
      (done) => {
        cancelReady = () => done(new Error(t('Canceled.')));
        unsubscribe = cdp.onEvent((method, params) => {
          if (gen !== this.generation) return;
          if (method !== 'Runtime.consoleAPICalled') return;
          const text = consoleText(params);
          if (text.startsWith(SDK_READY_PREFIX)) {
            const id = text.slice(SDK_READY_PREFIX.length).trim();
            if (id) done(null, id);
            return;
          }
          if (!text.startsWith(SDK_ERROR_PREFIX)) return;
          const raw = text.slice(SDK_ERROR_PREFIX.length).trim();
          const code = SDK_PAGE_ERRORS.find((c) => c === raw);
          // Playback/token events do not fail startup
          if (
            !code ||
            code === 'playback_error' ||
            code === 'autoplay_failed' ||
            code === 'token_unavailable'
          ) {
            return;
          }
          done(new SdkStartError(code));
        });
      }
    );

    const navigation = this.navigationWait(cdp, server.url, STARTUP_TIMEOUT_MS);
    try {
      const [deviceId] = await Promise.all([readyPromise, navigation.promise]);
      return deviceId;
    } catch (err) {
      cancelReady();
      navigation.cancel();
      // stop() already released stale attempt resources; leave the newer one untouched
      if (gen === this.generation && this.sdkServer === server) this.closeSdk();
      throw err;
    } finally {
      unsubscribe();
    }
  }

  private closeSdk(): void {
    this.sdkServer?.close();
    this.sdkServer = null;
  }

  private cleanupHandles(): void {
    this.clearIdleTimer();
    this.launchMemory = null;
    this.stopLicenseWatch?.();
    this.stopLicenseWatch = null;
    this.deviceId = null;
    this.closeSdk();

    if (this.cdp) {
      void this.cdp.send('Browser.close').catch(() => {});
      this.cdp.close();
      this.cdp = null;
    }

    if (this.proc) {
      const child = this.proc;
      this.proc = null;
      // An already-exited root process's PID may have been reused by another process
      if (child.pid && !hasExited(child)) {
        this.trackBrowserExit(child);
        killPidTree(child.pid);
      }
    }
  }

  /** Our own shutdowns clear `proc` first; an old process exiting will not affect a new one. */
  private handleUnexpectedExit(child: ChildProcess): void {
    if (this.proc !== child) return;
    this.lastError = t('Spotify browser process exited unexpectedly.');
    for (const abort of [...this.pendingWaits]) abort();
    this.cleanupHandles();
  }

  private trackBrowserExit(child: ChildProcess): void {
    const exit = new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        child.off('exit', finish);
        if (this.browserExit === exit) this.browserExit = null;
        resolve();
      };
      const timer = setTimeout(finish, BROWSER_EXIT_TIMEOUT_MS);
      timer.unref?.();
      child.once('exit', finish);
    });
    this.browserExit = exit;
  }

  stop(): void {
    this.generation++;
    this.startPromise = null;
    for (const abort of [...this.pendingWaits]) abort();
    this.memoryQuery?.cancel();
    this.memoryQuery = null;
    this.cleanupHandles();
  }

  resetCredentials(): void {
    this.stop();
    this.profileWipePending = true;
    if (this.browserExit) {
      this.queueProfileWipe();
      return;
    }
    try {
      fs.rmSync(this.profileDir, { recursive: true, force: true });
      this.profileWipePending = false;
    } catch {
      this.queueProfileWipe();
    }
  }

  /** Deletes the profile after browser exit; new starts wait until `browserExit` settles. */
  private queueProfileWipe(): void {
    const wipe: Promise<void> = (this.browserExit ?? Promise.resolve()).then(async () => {
      try {
        // On Windows, child processes may hold file locks briefly after exit
        await fs.promises.rm(this.profileDir, {
          recursive: true,
          force: true,
          maxRetries: 10,
          retryDelay: 100
        });
        this.profileWipePending = false;
      } catch {
        // Pending flag remains set; the next start will retry
      }
      if (this.browserExit === wipe) this.browserExit = null;
    });
    this.browserExit = wipe;
  }
}
