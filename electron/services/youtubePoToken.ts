import { t } from '../i18n';
import { app, BrowserWindow, net } from 'electron';
import type { Innertube } from 'youtubei.js';
import { loadYtSabrRuntime } from './ytSabrLoader';

export function electronFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (typeof net?.fetch === 'function') {
    return net.fetch(input as string | Request, init as Parameters<typeof net.fetch>[1]);
  }
  return globalThis.fetch(input, init);
}

export interface YouTubePoTokenBundle {
  visitorData: string;
  poToken: string;
  sessionPoToken: string;
  userAgent: string;
}

const DEFAULT_WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';
const WAA_API_KEY = 'AIzaSyDyT5W0Jh49F30Pqqtyfdf7pDLFKLJoAnw';
const WAA_GENERATE_IT_URL = 'https://jnn-pa.googleapis.com/$rpc/google.internal.waa.v1.Waa/GenerateIT';
const REQUEST_KEY = 'O43z0dpjhgX20SCx4KAo';
const MINTER_TTL_MS = 3 * 60 * 60_000;
const WINDOW_IDLE_MS = 10 * 60_000;

/**
 * Provider that solves YouTube BotGuard verification in real Chromium (a hidden Electron BrowserWindow)
 * and generates `visitorData` + `poToken`.
 */
export class YouTubePoTokenProvider {
  private innertubePromise: Promise<Innertube> | null = null;
  private minterWin: BrowserWindow | null = null;
  private minterReadyAt = 0;
  private minterExpiresAt = 0;
  private visitorData = '';
  private sessionPoToken = '';
  private initPromise: Promise<void> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  async getInnertube(): Promise<Innertube> {
    if (!this.innertubePromise) {
      this.innertubePromise = (async () => {
        const { Innertube } = await loadYtSabrRuntime();
        return Innertube.create({
          retrieve_player: true,
          generate_session_locally: false,
          fetch: electronFetch
        });
      })().catch((err) => {
        this.innertubePromise = null;
        throw err;
      });
    }
    return this.innertubePromise;
  }

  invalidate(): void {
    this.minterExpiresAt = 0;
    this.sessionPoToken = '';
    this.visitorData = '';
    this.innertubePromise = null;
    this.closeMinterWindow();
  }

  dispose(): void {
    this.invalidate();
  }

  private clearIdleTimer(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private scheduleIdleClose(): void {
    this.clearIdleTimer();
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      this.closeMinterWindow();
    }, WINDOW_IDLE_MS);
    this.idleTimer.unref?.();
  }

  private closeMinterWindow(): void {
    this.clearIdleTimer();
    this.minterReadyAt = 0;
    if (this.minterWin && !this.minterWin.isDestroyed()) {
      this.minterWin.destroy();
    }
    this.minterWin = null;
  }

  private canUseBrowserWindow(): boolean {
    try {
      return typeof BrowserWindow === 'function' && Boolean(app?.isReady?.());
    } catch {
      return false;
    }
  }

  async getTokenBundle(videoId: string): Promise<YouTubePoTokenBundle | null> {
    if (!this.canUseBrowserWindow()) return null;

    this.clearIdleTimer();
    try {
      await this.ensureMinterReady();
      if (!this.minterWin || this.minterWin.isDestroyed()) return null;

      const poToken = await this.mintTokenInWindow(videoId);
      if (!poToken) return null;

      this.scheduleIdleClose();
      return {
        visitorData: this.visitorData,
        poToken,
        sessionPoToken: this.sessionPoToken || poToken,
        userAgent: DEFAULT_WEB_UA
      };
    } catch {
      this.closeMinterWindow();
      return null;
    }
  }

  async mintRawPoToken(contentBinding: string): Promise<Uint8Array | null> {
    const bundle = await this.getTokenBundle(contentBinding);
    if (!bundle?.poToken) return null;
    const b64 = bundle.poToken.replace(/-/g, '+').replace(/_/g, '/');
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }

  private async ensureMinterReady(): Promise<void> {
    if (
      this.minterWin &&
      !this.minterWin.isDestroyed() &&
      this.minterReadyAt > 0 &&
      Date.now() < this.minterExpiresAt
    ) {
      return;
    }
    if (this.initPromise) return this.initPromise;

    this.initPromise = this.initializeMinter().finally(() => {
      this.initPromise = null;
    });
    return this.initPromise;
  }

  private async initializeMinter(): Promise<void> {
    this.closeMinterWindow();

    const innertube = await this.getInnertube();
    const visitorData = innertube.session.context.client.visitorData ?? '';
    const challengeRes = await innertube.getAttestationChallenge('ENGAGEMENT_TYPE_UNBOUND');
    const bg = challengeRes.bg_challenge;
    if (!bg) throw new Error(t('Could not retrieve the BotGuard challenge.'));

    const bgAny = bg as {
      interpreter_javascript?: { private_do_not_access_or_else_safe_script_wrapped_value?: string };
    };
    let interpreterJs =
      bgAny.interpreter_javascript?.private_do_not_access_or_else_safe_script_wrapped_value ?? '';
    if (!interpreterJs) {
      const rawUrl =
        bg.interpreter_url?.private_do_not_access_or_else_trusted_resource_url_wrapped_value;
      if (!rawUrl) throw new Error(t('BotGuard interpreter URL not found.'));
      const fullUrl = rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl;
      const resp = await electronFetch(fullUrl, { headers: { 'User-Agent': DEFAULT_WEB_UA } });
      if (!resp.ok) throw new Error(`BotGuard script HTTP ${resp.status}`);
      interpreterJs = await resp.text();
    }

    const win = new BrowserWindow({
      width: 320,
      height: 240,
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false
      }
    });
    this.minterWin = win;

    await win.loadURL('https://www.youtube.com/robots.txt', { userAgent: DEFAULT_WEB_UA });
    if (win.isDestroyed()) throw new Error(t('The BotGuard window was closed.'));

    const bgResponse = (await win.webContents.executeJavaScript(`(async () => {
      try {
        const js = ${JSON.stringify(interpreterJs)};
        const globalName = ${JSON.stringify(bg.global_name)};
        const program = ${JSON.stringify(bg.program)};

        const s = document.createElement('script');
        s.textContent = js;
        document.head.appendChild(s);

        const vm = window[globalName];
        if (!vm || typeof vm.a !== 'function') {
          return { ok: false, error: 'VM_MISSING' };
        }

        let resolveVmFns;
        const vmFnsPromise = new Promise((resolve, reject) => {
          const t = setTimeout(() => reject(new Error('VM_SETUP_TIMEOUT')), 10000);
          resolveVmFns = (fns) => { clearTimeout(t); resolve(fns); };
        });

        await vm.a(
          program,
          (asyncSnapshotFunction, shutdownFunction, passEventFunction, checkCameraFunction) => {
            resolveVmFns({ asyncSnapshotFunction, shutdownFunction, passEventFunction, checkCameraFunction });
          },
          true,
          undefined,
          () => {},
          [[], []],
          undefined,
          false,
          undefined
        );

        const vmFns = await vmFnsPromise;
        if (typeof vmFns.asyncSnapshotFunction !== 'function') {
          return { ok: false, error: 'SNAPSHOT_FN_MISSING' };
        }

        const webPoSignalOutput = [];
        window.__asioWebPoSignalOutput = webPoSignalOutput;
        const botguardResponse = await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('BG_SNAPSHOT_TIMEOUT')), 10000);
          vmFns.asyncSnapshotFunction((res) => {
            clearTimeout(timer);
            resolve(res);
          }, [undefined, undefined, webPoSignalOutput, undefined]);
        });

        return { ok: true, botguardResponse };
      } catch (e) {
        return { ok: false, error: String(e) };
      }
    })()`)) as { ok: boolean; botguardResponse?: string; error?: string };

    if (!bgResponse?.ok || !bgResponse.botguardResponse) {
      throw new Error(t('Could not retrieve the BotGuard response: {0}', bgResponse?.error ?? t('unknown error')));
    }

    const itResp = await electronFetch(WAA_GENERATE_IT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json+protobuf',
        'x-goog-api-key': WAA_API_KEY,
        'x-user-agent': 'grpc-web-javascript/0.1'
      },
      body: JSON.stringify([REQUEST_KEY, bgResponse.botguardResponse])
    });
    if (!itResp.ok) {
      throw new Error(`WAA HTTP ${itResp.status}`);
    }
    const itJson = (await itResp.json()) as [string?, number?];
    const integrityToken = itJson?.[0];
    const ttlSecs = Number(itJson?.[1] || 10800);
    if (!integrityToken) {
      throw new Error(t('WAA did not return an integrityToken.'));
    }

    const setupResult = (await win.webContents.executeJavaScript(`(async () => {
      try {
        const integrityToken = ${JSON.stringify(integrityToken)};
        const webPoSignalOutput = window.__asioWebPoSignalOutput;
        if (!webPoSignalOutput || typeof webPoSignalOutput[0] !== 'function') {
          return { ok: false, error: 'SIGNAL_OUTPUT_MISSING' };
        }
        const bin = atob(integrityToken.replace(/-/g, '+').replace(/_/g, '/'));
        const itBytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) itBytes[i] = bin.charCodeAt(i);

        const mintCallback = await webPoSignalOutput[0](itBytes);
        if (typeof mintCallback !== 'function') {
          return { ok: false, error: 'MINTER_FN_MISSING' };
        }

        window.__asioMintPo = async (binding) => {
          const encoded = new TextEncoder().encode(binding);
          const raw = await mintCallback(encoded);
          if (!(raw instanceof Uint8Array)) return '';
          let str = '';
          for (let i = 0; i < raw.length; i++) str += String.fromCharCode(raw[i]);
          return btoa(str).replace(/\\+/g, '-').replace(/\\//g, '_');
        };

        return { ok: true };
      } catch (e) {
        return { ok: false, error: String(e) };
      }
    })()`)) as { ok: boolean; error?: string };

    if (!setupResult?.ok) {
      throw new Error(t('Could not set up the BotGuard minter: {0}', setupResult?.error ?? t('unknown error')));
    }

    this.visitorData = visitorData;
    this.minterReadyAt = Date.now();
    const ttlMs = Math.min(MINTER_TTL_MS, Math.max(60_000, ttlSecs * 1000));
    this.minterExpiresAt = Date.now() + ttlMs;
    if (visitorData) {
      this.sessionPoToken = await this.mintTokenInWindow(visitorData).catch(() => '');
    }
  }

  private async mintTokenInWindow(contentBinding: string): Promise<string> {
    if (!this.minterWin || this.minterWin.isDestroyed()) return '';
    const token = (await this.minterWin.webContents.executeJavaScript(
      `window.__asioMintPo ? window.__asioMintPo(${JSON.stringify(contentBinding)}) : ''`
    )) as string;
    return typeof token === 'string' ? token : '';
  }
}
