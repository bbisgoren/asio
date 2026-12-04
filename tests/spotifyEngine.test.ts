import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SpotifyService, type EmbeddedSpotifyEngine } from '../electron/services/spotify';
import { startSdkPlayerServer } from '../electron/services/spotifySdkServer';
import {
  buildEngineMemoryScript,
  SpotifyWebEngine,
  type SpotifyWebEngineAuth,
  type SpotifyWebEngineOptions
} from '../electron/services/spotifyWebEngine';
import { LocalDataStore } from '../electron/services/store';

const FULL_DEVICE = 'a'.repeat(40);
const SDK_DEVICE = 'sdk_device';

const WEB: SpotifyWebEngineAuth = {
  mode: 'web',
  spDc: 'cookie_value'
};

type Listener = (method: string, params: Record<string, unknown>) => void;

/** `sdk`: lines logged to the console when the SDK page opens. */
function fakeBrowser(sdk: string[]) {
  const calls: string[] = [];
  const urls: string[] = [];
  const listeners = new Set<Listener>();
  const args: string[][] = [];
  const emit = (method: string, params: Record<string, unknown>) => {
    for (const listener of [...listeners]) listener(method, params);
  };
  const consoleLine = (text: string) =>
    emit('Runtime.consoleAPICalled', { args: [{ value: text }] });
  const launchBrowser: SpotifyWebEngineOptions['launchBrowser'] = (_path, launchArgs) => {
    args.push(launchArgs);
    return {
      child: Object.assign(new EventEmitter(), {
        killed: false,
        exitCode: null,
        signalCode: null
      }) as unknown as ChildProcess,
      connect: async () => ({
        send: async (method: string, params: Record<string, unknown> = {}) => {
          if (method === 'Page.navigate') {
            const url = String(params.url);
            const local = url.startsWith('http://127.0.0.1:');
            urls.push(url);
            calls.push(local ? 'navigate:sdk' : 'navigate:full');
            setImmediate(() => {
              if (local) sdk.forEach(consoleLine);
              else {
                emit('Network.requestWillBeSent', {
                  request: { url: `https://x.spotify.com/track-playback/v1/devices/${FULL_DEVICE}` }
                });
              }
            });
          } else if (method === 'Network.setCookie') {
            calls.push('cookie');
          }
          return {};
        },
        onEvent: (listener: Listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        close: () => {}
      })
    };
  };
  return { calls, urls, args, listeners, consoleLine, launchBrowser };
}

async function withEngine(
  sdk: string[],
  run: (engine: SpotifyWebEngine, browser: ReturnType<typeof fakeBrowser>) => Promise<void>
): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-engine-'));
  const browser = fakeBrowser(sdk);
  const engine = new SpotifyWebEngine({
    profileDir: dir,
    resolveBrowser: () => 'fake-edge',
    launchBrowser: browser.launchBrowser
  });
  try {
    await run(engine, browser);
  } finally {
    engine.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('Web mode opens the full player directly, never the SDK or a token request', async () => {
  // Even though the SDK page would emit 'ready', it is never opened in web mode
  await withEngine([`ASIO_SDK_READY:${SDK_DEVICE}`], async (engine, browser) => {
    let tokenRequests = 0;
    // An extra token provider must not be called either
    const auth = { ...WEB, getAccessToken: async () => (tokenRequests++, 'web_token') };
    const result = await engine.ensureStarted(auth);
    assert.equal(result.ok && result.deviceId, FULL_DEVICE);
    assert.deepEqual(browser.calls, ['cookie', 'navigate:full']);
    assert.deepEqual(browser.urls, ['https://open.spotify.com/']);
    assert.equal(tokenRequests, 0);
    for (const flag of [
      '--renderer-process-limit=1',
      '--disk-cache-size=1',
      '--media-cache-size=1',
      '--disable-crash-reporter'
    ]) {
      assert.ok(browser.args[0]?.includes(flag), flag);
    }
    engine.stop();
    assert.equal(browser.listeners.size, 0);
  });
});

test('SpotifyService web auth gives the engine only the cookie, without a token preflight', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-webauth-'));
  try {
    const store = new LocalDataStore(dir);
    store.updateSecrets({
      spotifyAccessToken: 'tok',
      spotifyExpiresAt: Date.now() + 3600_000,
      spotifyAuthMethod: 'web',
      spotifyProduct: 'premium',
      spotifySpDc: 'sp_dc_test_cookie'
    });
    const service = new SpotifyService(store);
    let tokenReads = 0;
    const internals = service as unknown as {
      getValidAccessToken: () => Promise<string | null>;
      buildEmbeddedAuth: () => Promise<SpotifyWebEngineAuth | null>;
    };
    internals.getValidAccessToken = async () => (tokenReads++, 'tok');

    assert.deepEqual(await internals.buildEmbeddedAuth(), {
      mode: 'web',
      spDc: 'sp_dc_test_cookie'
    });
    assert.equal(tokenReads, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('PKCE keeps the SDK path and never uses the cookie', async () => {
  await withEngine(
    ['ASIO_SDK_ERR:playback_error', `ASIO_SDK_READY:${SDK_DEVICE}`],
    async (engine, browser) => {
      const result = await engine.ensureStarted({ mode: 'pkce', getAccessToken: async () => 't' });
      assert.equal(result.ok && result.deviceId, SDK_DEVICE);
      browser.consoleLine('ASIO_SDK_ERR:playback_error');
      assert.equal(engine.isRunning(), true);
      assert.deepEqual(browser.calls, ['navigate:sdk']);
      engine.stop();
      assert.equal(browser.listeners.size, 0);
      await assert.rejects(fetch(browser.urls[0]!));
    }
  );
});

test('PKCE SDK startup error fails without opening the full player', async () => {
  await withEngine(['ASIO_SDK_ERR:authentication_error'], async (engine, browser) => {
    const result = await engine.ensureStarted({ mode: 'pkce', getAccessToken: async () => 't' });
    assert.equal(!result.ok && result.reason, 'START_FAILED');
    assert.deepEqual(browser.calls, ['navigate:sdk']);
    assert.equal(browser.listeners.size, 0);
  });
});

test('stop() cancels a pending PKCE start and releases its listeners', async () => {
  await withEngine([], async (engine, browser) => {
    const pending = engine.ensureStarted({ mode: 'pkce', getAccessToken: async () => 't' });
    await new Promise((resolve) => setTimeout(resolve, 30));
    engine.stop();
    const result = await pending;
    assert.equal(!result.ok && result.reason, 'CANCELLED');
    assert.equal(browser.listeners.size, 0);
  });
});

test('SDK token endpoint only answers the nonce page from the same loopback origin', async () => {
  const server = await startSdkPlayerServer(async () => 'secret_token');
  const url = new URL(server.url);
  const request = (requestPath: string, headers: Record<string, string> = {}, method = 'GET') =>
    new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>(
      (resolve, reject) => {
        const req = http.request(
          { host: '127.0.0.1', port: url.port, path: requestPath, method, headers, agent: false },
          (res) => {
            let body = '';
            res.on('data', (chunk) => (body += chunk));
            res.on('end', () =>
              resolve({ status: res.statusCode ?? 0, headers: res.headers, body })
            );
          }
        );
        req.on('error', reject);
        req.end();
      }
    );
  const tokenPath = `${url.pathname}token`;
  const same = { 'sec-fetch-site': 'same-origin' };
  try {
    assert.ok(url.pathname.length > 40);
    const ok = await request(tokenPath, same);
    assert.equal(ok.status, 200);
    assert.equal(ok.body, 'secret_token');
    assert.equal(ok.headers['cache-control'], 'no-store');
    assert.equal(ok.headers['access-control-allow-origin'], undefined);

    const page = await request(url.pathname, { 'sec-fetch-site': 'none' });
    assert.equal(page.status, 200);
    assert.match(page.body, /sdk\.scdn\.co\/spotify-player\.js/);
    assert.doesNotMatch(page.body, /secret_token|sp_dc|\bmessage\b/);

    const rejected: Array<[string, Record<string, string>, string?]> = [
      ['/', same],
      ['/token', same],
      [`${tokenPath}?x=1`, same],
      [`${url.pathname}other`, same],
      [tokenPath, {}],
      [tokenPath, { 'sec-fetch-site': 'cross-site' }],
      [tokenPath, { 'sec-fetch-site': 'none' }],
      [tokenPath, { ...same, origin: 'https://evil.example' }],
      [tokenPath, { ...same, host: `localhost:${url.port}` }],
      [url.pathname, { 'sec-fetch-site': 'cross-site' }],
      [tokenPath, same, 'POST'],
      [tokenPath, same, 'OPTIONS']
    ];
    for (const [requestPath, headers, method] of rejected) {
      const res = await request(requestPath, headers, method);
      assert.ok(res.status >= 400, `${method ?? 'GET'} ${JSON.stringify(headers)}`);
      assert.doesNotMatch(res.body, /secret_token/);
    }
  } finally {
    server.close();
  }
  await assert.rejects(request(tokenPath, same));
});

test('Seek and mute during the first start are applied to that load', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-intent-'));
  const origFetch = globalThis.fetch;
  const requests: URL[] = [];
  const bodies: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    requests.push(url);
    if (url.pathname.endsWith('/me/player/play')) bodies.push(String(init?.body ?? ''));
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  try {
    const store = new LocalDataStore(dir);
    store.updateSecrets({
      spotifyAccessToken: 'tok',
      spotifyExpiresAt: Date.now() + 3600_000,
      spotifyProduct: 'premium'
    });
    let deviceId: string | null = null;
    let markStarting!: () => void;
    const starting = new Promise<void>((resolve) => (markStarting = resolve));
    let finishStart!: () => void;
    const startup = new Promise<void>((resolve) => (finishStart = resolve));
    const engine: EmbeddedSpotifyEngine = {
      isAvailable: () => true,
      isRunning: () => deviceId !== null,
      getDeviceId: () => deviceId,
      getLastError: () => '',
      ensureStarted: async () => {
        markStarting();
        await startup;
        deviceId = SDK_DEVICE;
        return { ok: true, deviceId };
      },
      touchActivity: () => {},
      stop: () => {
        deviceId = null;
      },
      resetCredentials: () => {}
    };
    const service = new SpotifyService(store, engine);
    const track = { canonicalId: 'sp:t', title: 'T', artists: [], durationMs: 9000, spotifyId: 't' };

    const first = service.playTrackForAsio(track, 0, undefined, 80);
    await starting;
    await service.seekPlayback(4200);
    await service.setPlaybackVolume(0);
    finishStart();

    assert.equal((await first).ok, true);
    assert.deepEqual(bodies.map((b) => JSON.parse(b).position_ms), [4200]);
    const volumes = requests.filter((u) => u.pathname.endsWith('/volume'));
    assert.deepEqual(volumes.map((u) => u.searchParams.get('volume_percent')), ['0']);
  } finally {
    globalThis.fetch = origFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Mute during the first start survives pause and resume', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-mute-'));
  const origFetch = globalThis.fetch;
  const requests: URL[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    requests.push(new URL(String(input)));
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  try {
    const store = new LocalDataStore(dir);
    store.updateSecrets({
      spotifyAccessToken: 'tok',
      spotifyExpiresAt: Date.now() + 3600_000,
      spotifyProduct: 'premium'
    });
    let deviceId: string | null = null;
    let markStarting!: () => void;
    const starting = new Promise<void>((resolve) => (markStarting = resolve));
    let finishStart!: () => void;
    const startup = new Promise<void>((resolve) => (finishStart = resolve));
    const engine: EmbeddedSpotifyEngine = {
      isAvailable: () => true,
      isRunning: () => deviceId !== null,
      getDeviceId: () => deviceId,
      getLastError: () => '',
      ensureStarted: async () => {
        markStarting();
        await startup;
        deviceId = SDK_DEVICE;
        return { ok: true, deviceId };
      },
      touchActivity: () => {},
      stop: () => {
        deviceId = null;
      },
      resetCredentials: () => {}
    };
    const service = new SpotifyService(store, engine);
    const track = { canonicalId: 'sp:t', title: 'T', artists: [], durationMs: 9000, spotifyId: 't' };

    const first = service.playTrackForAsio(track, 0, undefined, 80);
    await starting;
    await service.setPlaybackVolume(0);
    await service.pausePlayback();
    const resumed = service.resumePlayback();
    finishStart();
    await resumed;

    assert.equal((await first).errorCode, 'SUPERSEDED');
    const volumes = requests.filter((u) => u.pathname.endsWith('/volume'));
    assert.deepEqual(volumes.map((u) => u.searchParams.get('volume_percent')), ['0']);
  } finally {
    globalThis.fetch = origFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Engine memory script measures private bytes of the owned process tree only', () => {
  const script = buildEngineMemoryScript(4321);
  assert.match(script, /PrivateMemorySize64/);
  assert.doesNotMatch(script, /WorkingSet/);
  assert.match(script, /\$_\.ProcessId -eq 4321/);
  assert.match(script, /ParentProcessId/);
});

test('A launch that reports its own memory is measured without a process tree', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-internal-'));
  const browser = fakeBrowser([]);
  const engine = new SpotifyWebEngine({
    profileDir: dir,
    resolveBrowser: () => 'fake-edge',
    launchBrowser: (...args) => ({ ...browser.launchBrowser(...args), memory: () => ({ mb: 123.4, processCount: 1 }) })
  });
  try {
    const result = await engine.ensureStarted(WEB);
    assert.equal(result.ok, true);
    assert.deepEqual(await engine.getMemoryUsageMb(), { mb: 123.4, processCount: 1 });
    engine.stop();
    assert.deepEqual(await engine.getMemoryUsageMb(), { mb: 0, processCount: 0 });
  } finally {
    engine.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
