import { t } from '../i18n';
import { execFile, execFileSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import NodeWebSocket from 'ws';

export type BrowserOrder = 'edge-first' | 'chrome-first';

export interface CdpTarget {
  type?: string;
  url?: string;
  webSocketDebuggerUrl?: string;
}

export interface CdpCookie {
  name: string;
  value: string;
  domain: string;
  path?: string;
  expires?: number;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: string;
}

/**
 * Finds the installed Chromium browser (`ASIO_CHROME_PATH` takes precedence).
 * Uses `edge-first` for Spotify Widevine and `chrome-first` for Google sign-in.
 * Brave is considered only for Google sign-in because it lacks Spotify's required Widevine component.
 */
export function resolveChromiumBrowser(order: BrowserOrder = 'edge-first'): string | null {
  const fromEnv = process.env.ASIO_CHROME_PATH?.trim();
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;

  // Open Google sign-in in the user's default browser.
  if (order === 'chrome-first') {
    const preferred = defaultChromiumBrowser();
    if (preferred) return preferred;
  }

  const localAppData = process.env.LOCALAPPDATA ?? '';
  const edgeCandidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    ...(localAppData
      ? [path.join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe')]
      : [])
  ];
  const chromeCandidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    ...(localAppData
      ? [path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe')]
      : [])
  ];

  const braveCandidates = [
    'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
    'C:\\Program Files (x86)\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
    ...(localAppData
      ? [path.join(localAppData, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')]
      : [])
  ];

  const ordered =
    order === 'chrome-first'
      ? [...chromeCandidates, ...edgeCandidates, ...braveCandidates]
      : [...edgeCandidates, ...chromeCandidates];

  for (const candidate of ordered) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

/** Browser executables ASIO can control for sign-in (CDP-supported). */
const AUTOMATABLE_BROWSERS = new Set(['chrome.exe', 'msedge.exe', 'brave.exe', 'vivaldi.exe', 'chromium.exe']);

/** Extracts the executable path from the registered open command (`"C:\...\brave.exe" --single-argument %1`). */
export function parseBrowserCommand(command: string): string | null {
  const match = /^\s*(?:"([^"]+\.exe)"|(.+?\.exe))/i.exec(command);
  const exe = match?.[1] ?? match?.[2];
  if (!exe) return null;
  return AUTOMATABLE_BROWSERS.has(path.win32.basename(exe).toLowerCase()) ? exe : null;
}

function readRegistryValue(key: string, name: string | null): string | null {
  try {
    const out = execFileSync('reg', ['query', key, ...(name === null ? ['/ve'] : ['/v', name])], {
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000
    });
    return /REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m.exec(out)?.[1] ?? null;
  } catch {
    return null;
  }
}

/** The Windows default browser, or null if it is not Chromium-based (for example, Firefox). */
export function defaultChromiumBrowser(): string | null {
  if (process.platform !== 'win32') return null;
  const progId = readRegistryValue(
    'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice',
    'ProgId'
  );
  if (!progId || !/^[\w.-]+$/.test(progId)) return null;
  const command = readRegistryValue(`HKCR\\${progId}\\shell\\open\\command`, null);
  const exe = command ? parseBrowserCommand(command) : null;
  return exe && fs.existsSync(exe) ? exe : null;
}

export function killPidTree(pid: number): void {
  if (process.platform === 'win32') {
    try {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {});
    } catch {
      // ignore
    }
    return;
  }
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // ignore
  }
}

export function waitForDevToolsEndpoint(
  child: ChildProcess,
  profileDir: string,
  timeoutMs = 20_000
): Promise<{ port: number; wsUrl: string }> {
  const activePortFile = path.join(profileDir, 'DevToolsActivePort');
  try {
    if (fs.existsSync(activePortFile)) fs.unlinkSync(activePortFile);
  } catch {
    // ignore
  }

  let stderrTail = '';
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      clearInterval(portPoller);
      child.stderr?.off('data', onData);
      child.off('error', onErr);
      child.off('exit', onExit);
      // Chrome and Edge freeze on Windows if an unread stderr pipe fills up.
      child.stderr?.resume();
    };
    const done = (err: Error | null, info?: { port: number; wsUrl: string }) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (err) reject(err);
      else resolve(info!);
    };

    const timer = setTimeout(
      () => done(new Error(t('Browser DevTools timed out ({0})', stderrTail.slice(-240)))),
      timeoutMs
    );

    const onData = (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString('utf8')).slice(-4096);
      const m = stderrTail.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m?.[1]) {
        try {
          const parsed = new URL(m[1]);
          const port = Number(parsed.port);
          if (port > 0) done(null, { port, wsUrl: m[1] });
        } catch {
          // ignore malformed ws url
        }
      }
    };
    const onErr = (err: Error) => done(err);
    const onExit = (code: number | null) => {
      done(new Error(t('Browser exited early (code {0}): {1}', code ?? 'null', stderrTail.slice(-240))));
    };

    const portPoller = setInterval(() => {
      try {
        if (!fs.existsSync(activePortFile)) return;
        const lines = fs.readFileSync(activePortFile, 'utf8').trim().split(/\r?\n/);
        const port = Number(lines[0]);
        const wsPath = lines[1]?.trim();
        if (port > 0 && wsPath) {
          done(null, { port, wsUrl: `ws://127.0.0.1:${port}${wsPath}` });
        }
      } catch {
        // retry until ready
      }
    }, 100);

    child.stderr?.on('data', onData);
    child.once('error', onErr);
    child.once('exit', onExit);
  });
}

export async function connectCdpSocket(wsUrl: string, timeoutMs = 10_000): Promise<CdpClient> {
  const ws = await new Promise<NodeWebSocket>((resolve, reject) => {
    const socket = new NodeWebSocket(wsUrl);
    const timer = setTimeout(() => {
      try {
        socket.close();
      } catch {
        // ignore
      }
      reject(new Error(t('CDP WebSocket connection timed out.')));
    }, timeoutMs);
    socket.once('open', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
  return new CdpClient(ws);
}

export class CdpClient {
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (val: unknown) => void; reject: (err: Error) => void }
  >();
  private readonly listeners = new Set<(method: string, params: Record<string, unknown>) => void>();

  constructor(private readonly ws: NodeWebSocket) {
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as {
          id?: number;
          result?: unknown;
          error?: { message?: string };
          method?: string;
          params?: Record<string, unknown>;
        };
        if (typeof msg.id === 'number') {
          const entry = this.pending.get(msg.id);
          if (entry) {
            this.pending.delete(msg.id);
            if (msg.error) entry.reject(new Error(msg.error.message ?? 'CDP error'));
            else entry.resolve(msg.result);
          }
        } else if (msg.method) {
          for (const fn of this.listeners) fn(msg.method, msg.params ?? {});
        }
      } catch {
        // ignore malformed CDP message
      }
    });

    ws.on('close', () => {
      for (const entry of this.pending.values()) {
        entry.reject(new Error(t('CDP connection closed.')));
      }
      this.pending.clear();
    });
  }

  onEvent(fn: (method: string, params: Record<string, unknown>) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    if (this.ws.readyState !== NodeWebSocket.OPEN) {
      return Promise.reject(new Error(t('CDP socket is not open.')));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }), (err) => {
        if (err) {
          this.pending.delete(id);
          reject(err);
        }
      });
    });
  }

  close(): void {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}
