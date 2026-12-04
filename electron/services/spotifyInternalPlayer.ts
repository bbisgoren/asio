import { t } from '../i18n';
import * as electron from 'electron';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import type { BrowserLaunch, CdpSession, SpotifyEngineMemory } from './spotifyWebEngine';

/**
 * Sentinel used by the Spotify engine instead of a browser path: opens a hidden window
 * in ASIO's own Electron (with Castlabs Widevine, VMP-signed) instead of external Edge/Chrome.
 */
export const INTERNAL_PLAYER = 'asio:internal-player';

/** Spotify web player session cookies live in the same partition as the login window. */
const SPOTIFY_PARTITION = 'persist:asio-spotify';

/** Spotify treats the "Electron" user agent as an unsupported browser. */
const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36';

type WidevineComponents = {
  whenReady(): Promise<unknown>;
  status(): Record<string, { title?: string; status?: string; version?: string | null }>;
};

/** Only Castlabs Electron provides the `components` module; standard Electron and tests do not. */
function widevineComponents(): WidevineComponents | null {
  const components = (electron as unknown as { components?: WidevineComponents }).components;
  return components && typeof components.whenReady === 'function' ? components : null;
}

export function hasInternalWidevine(): boolean {
  return widevineComponents() !== null;
}

/**
 * Opens the hidden window and exposes Electron's built-in DevTools channel as a CDP session.
 * The rest of the engine (URL blocking, device registration, license tracking) works the same as the Edge path.
 * `child` is a lightweight stand-in for the engine's process lifecycle expectations:
 * it emits an `exit` event when the window closes; since it has no PID, no process tree is killed.
 */
export function launchInternalPlayer(): BrowserLaunch {
  const child = new EventEmitter() as EventEmitter & {
    pid: undefined;
    exitCode: number | null;
    signalCode: NodeJS.Signals | null;
    killed: boolean;
  };
  child.pid = undefined;
  child.exitCode = null;
  child.signalCode = null;
  child.killed = false;

  let win: electron.BrowserWindow | null = null;
  const markExited = () => {
    if (child.exitCode !== null) return;
    child.exitCode = 0;
    child.emit('exit', 0, null);
  };

  return {
    child: child as unknown as ChildProcess,
    connect: async (): Promise<CdpSession> => {
      const components = widevineComponents();
      if (!components) throw new Error(t('This Electron build does not include Widevine.'));
      await components.whenReady();

      win = new electron.BrowserWindow({
        show: false,
        width: 400,
        height: 300,
        webPreferences: {
          partition: SPOTIFY_PARTITION,
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          images: false,
          spellcheck: false,
          backgroundThrottling: false
        }
      });
      const current = win;
      current.webContents.setUserAgent(CHROME_UA);
      current.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      current.on('closed', markExited);
      current.webContents.on('render-process-gone', () => {
        if (!current.isDestroyed()) current.destroy();
        markExited();
      });

      const dbg = current.webContents.debugger;
      dbg.attach('1.3');
      await current.loadURL('about:blank');

      return {
        send: (method: string, params: Record<string, unknown> = {}) => {
          if (current.isDestroyed()) return Promise.reject(new Error(t('Spotify window is closed')));
          // Since this window is ASIO itself, a request to close the browser closes the window
          if (method === 'Browser.close') {
            current.destroy();
            return Promise.resolve({});
          }
          return dbg.sendCommand(method, params);
        },
        onEvent: (fn) => {
          const handler = (_event: unknown, method: string, params: Record<string, unknown>) =>
            fn(method, params ?? {});
          dbg.on('message', handler);
          return () => {
            dbg.off('message', handler);
          };
        },
        close: () => {
          if (current.isDestroyed()) return;
          try {
            dbg.detach();
          } catch {
            // already detached
          }
          current.destroy();
        }
      };
    },
    memory: (): SpotifyEngineMemory => {
      if (!win || win.isDestroyed()) return { mb: 0, processCount: 0 };
      const pid = win.webContents.getOSProcessId();
      const metric = electron.app.getAppMetrics().find((m) => m.pid === pid);
      const kb = metric?.memory.privateBytes ?? metric?.memory.workingSetSize ?? 0;
      return { mb: Math.round((kb / 1024) * 10) / 10, processCount: metric ? 1 : 0, includedInApp: true };
    }
  };
}
