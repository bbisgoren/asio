import assert from 'node:assert/strict';
import { once } from 'node:events';
import WebSocket from 'ws';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DeviceControlService } from '../electron/services/deviceControl';
import { scanAudioFile } from '../electron/services/localMusic';
import { LocalDataStore } from '../electron/services/store';
import type { RemoteCommandPayload, RemotePlaybackState, Track } from '../electron/types';

const TOKEN = 'test-incoming-token';
const SECRET = 'this file must not be sent to a peer device';

function peerTrack(canonicalId: string, localPath: string): Track {
  return { canonicalId, title: 'Peer track', artists: [], durationMs: 1000, localPath };
}

/** Starts only the HTTP/WS server without launching UDP discovery. */
async function withService(
  run: (ctx: {
    dir: string;
    secretFile: string;
    store: LocalDataStore;
    service: DeviceControlService;
    commands: RemoteCommandPayload[];
    request: (route: string, body?: unknown) => Promise<Response>;
  }) => Promise<void>
): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-device-'));
  const secretFile = path.join(dir, 'secret.txt');
  fs.writeFileSync(secretFile, SECRET, 'utf8');
  const store = new LocalDataStore(dir);
  const service = new DeviceControlService(store);
  const commands: RemoteCommandPayload[] = [];
  const internals = service as unknown as {
    httpPort: number;
    onIncomingCommand: (command: RemoteCommandPayload) => void;
    startHttpAndWsServer: () => Promise<void>;
  };
  internals.onIncomingCommand = (command) => commands.push(command);
  store.upsertPairedDevice({
    deviceId: 'peer-1',
    deviceName: 'Test Phone',
    platform: 'android',
    host: '127.0.0.1',
    port: 1,
    incomingToken: TOKEN,
    outgoingToken: 'test-outgoing-token',
    pairedAt: Date.now()
  });
  await internals.startHttpAndWsServer();
  const request = (route: string, body?: unknown) =>
    fetch(`http://127.0.0.1:${internals.httpPort}${route}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, Connection: 'close' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  try {
    await run({ dir, secretFile, store, service, commands, request });
  } finally {
    service.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('LAN library merge cannot plant a local path that /api/stream then serves', async () => {
  await withService(async ({ secretFile, store, request }) => {
    const track = peerTrack('evil:favorite', secretFile);
    const merge = await request('/api/library/merge', {
      favorites: [track],
      playlists: [],
      mappings: []
    });
    assert.equal(merge.status, 200);
    assert.equal(store.getTrack(track.canonicalId)?.localPath, undefined);

    const stream = await request(`/api/stream?id=${track.canonicalId}`);
    assert.equal(stream.status, 404);
    assert.notEqual(await stream.text(), SECRET);
  });
});

test('LAN commands drop local paths sent by the peer', async () => {
  await withService(async ({ secretFile, commands, request }) => {
    const res = await request('/api/command', {
      action: 'PLAY_QUEUE',
      track: peerTrack('evil:single', secretFile),
      tracks: [peerTrack('evil:queued', secretFile)]
    });
    assert.equal(res.status, 200);
    assert.equal(commands.length, 1);
    assert.equal(commands[0]?.track?.localPath, undefined);
    assert.equal(commands[0]?.tracks?.[0]?.localPath, undefined);
  });
});

test('/api/stream refuses files that are not scanned local audio', async () => {
  await withService(async ({ dir, secretFile, store, request }) => {
    // Poisoned record saved by an older version: not in the local library
    store.upsertTracks([peerTrack('evil:stored', secretFile)]);
    assert.equal((await request('/api/stream?id=evil:stored')).status, 404);

    // Even with a local library ID, non-audio files are not served
    store.addLocalFiles([peerTrack('evil:listed', secretFile)]);
    assert.equal((await request('/api/stream?id=evil:listed')).status, 404);

    // Audio-extension files not added by the user are not served either
    const strayAudio = path.join(dir, 'unadded.flac');
    fs.writeFileSync(strayAudio, 'fLaC-stray');
    store.upsertTracks([peerTrack('evil:stray', strayAudio)]);
    assert.equal((await request('/api/stream?id=evil:stray')).status, 404);
  });
});

test('/api/stream still serves scanned local audio and keeps its path on peer merge', async () => {
  await withService(async ({ dir, secretFile, store, request }) => {
    const audioFile = path.join(dir, 'track.flac');
    fs.writeFileSync(audioFile, 'fLaC-audio-data');
    const scanned = scanAudioFile(audioFile);
    assert.ok(scanned);
    store.addLocalFiles([scanned]);

    await request('/api/library/merge', {
      favorites: [{ ...scanned, localPath: secretFile }],
      playlists: [],
      mappings: []
    });
    assert.equal(store.getTrack(scanned.canonicalId)?.localPath, scanned.localPath);

    const stream = await request(`/api/stream?id=${encodeURIComponent(scanned.canonicalId)}`);
    assert.equal(stream.status, 200);
    assert.equal(await stream.text(), 'fLaC-audio-data');
  });
});

test('Playback state received from a peer carries no local paths', async () => {
  await withService(async ({ secretFile, store, service }) => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json', Connection: 'close' });
      res.end(
        JSON.stringify({
          ok: true,
          state: {
            deviceId: 'peer-1',
            currentTrack: peerTrack('evil:current', secretFile),
            queue: [peerTrack('evil:next', secretFile)]
          }
        })
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const paired = store.getPairedDevices()[0]!;
      store.upsertPairedDevice({ ...paired, port: (server.address() as { port: number }).port });
      const state: RemotePlaybackState | null = await service.sendCommand('peer-1', { action: 'PAUSE' });
      assert.equal(state?.currentTrack?.localPath, undefined);
      assert.equal(state?.queue[0]?.localPath, undefined);
    } finally {
      server.close();
    }
  });
});

test('A peer cannot smuggle records in through reserved track ids', async () => {
  await withService(async ({ secretFile, store, request }) => {
    const body = `{"favorites":[{"canonicalId":"__proto__","title":"x","artists":[],"durationMs":1,
      "smuggled":${JSON.stringify(peerTrack('smuggled', secretFile))}}],
      "playlists":[],"mappings":[{"spotifyId":"__proto__","ytVideoId":"v","updatedAt":1,
      "injected":{"ytVideoId":"w"}}]}`;
    await request('/api/library/merge', JSON.parse(body));
    assert.equal(store.getTrack('smuggled'), undefined);
    assert.equal(store.getTrack('__proto__'), undefined);
    assert.equal(store.getMapping('injected'), undefined);
  });
});

test('Peer stream URLs are limited to the ASIO stream endpoint over HTTP', async () => {
  await withService(async ({ commands, request }) => {
    const valid = 'http://192.168.1.20:43825/api/stream?id=a&token=b';
    await request('/api/command', {
      action: 'PLAY_QUEUE',
      tracks: ['file:///C:/Windows/win.ini', 'http://192.168.1.1/admin', valid].map((url, i) => ({
        ...peerTrack(`remote:${i}`, ''),
        remoteStreamUrl: url
      }))
    });
    assert.deepEqual(
      commands[0]?.tracks?.map((t) => t.remoteStreamUrl),
      [undefined, undefined, valid]
    );
  });
});


test('UDP discovery keeps the paired endpoint and still discovers other devices', async () => {
  await withService(async ({ store, service }) => {
    type Discovery = { deviceId: string; deviceName: string; platform: 'android'; host: string; port: number; lastSeenAt: number };
    const { recordDiscovery } = service as unknown as { recordDiscovery(peer: Discovery): void };
    const paired = store.getPairedDevices()[0]!;
    const update = {
      deviceId: paired.deviceId,
      deviceName: 'Other device',
      platform: 'android' as const,
      host: '192.0.2.10',
      port: 43825,
      lastSeenAt: Date.now()
    };
    recordDiscovery.call(service, update);
    assert.deepEqual(store.getPairedDevices()[0], paired);
    assert.equal(service.getDevices().find((device) => device.isPaired)?.host, paired.host);
    recordDiscovery.call(service, { ...update, deviceId: 'unpaired-device' });
    assert.equal(service.getDevices().find((device) => !device.isPaired)?.host, update.host);
  });
});

test('unpair ends the authenticated inbound socket and revokes HTTP access', async () => {
  await withService(async ({ service, request }) => {
    const { httpPort } = service as unknown as { httpPort: number };
    const ws = new WebSocket(`ws://127.0.0.1:${httpPort}/ws?token=${TOKEN}`);
    try {
      await once(ws, 'open');
      const closed = once(ws, 'close');
      service.unpairDevice('peer-1');
      await closed;
      assert.equal((await request('/api/state')).status, 401);
    } finally {
      if (ws.readyState !== WebSocket.CLOSED) ws.terminate();
    }
  });
});

test('local stream links carry only per-track permission and peer links are dropped on export', async () => {
  await withService(async ({ dir, store, service, request }) => {
    const audioFile = path.join(dir, 'shared.flac');
    fs.writeFileSync(audioFile, 'fLaC-shared');
    const scanned = scanAudioFile(audioFile);
    assert.ok(scanned);
    store.addLocalFiles([scanned]);
    const received = {
      ...peerTrack('remote:library', ''),
      remoteStreamUrl: 'http://192.0.2.10:43825/api/stream?id=remote&token=peer-only',
      availableLocalTrack: scanned
    };
    store.mergeFavorites([received]);
    service.reportLocalState({ currentTrack: scanned, queue: [received] });

    const state = await (await request('/api/state')).json() as RemotePlaybackState;
    const url = new URL(state.currentTrack!.remoteStreamUrl!);
    const token = url.searchParams.get('token')!;
    assert.ok(token);
    assert.notEqual(token, TOKEN);
    assert.equal(state.queue[0]?.remoteStreamUrl, undefined);
    assert.equal(Object.hasOwn(state.queue[0]!, 'availableLocalTrack'), false);
    const bundle = await (await request('/api/library')).json() as { favorites: Track[] };
    assert.ok(bundle.favorites.some((track) => track.canonicalId === received.canonicalId));
    assert.ok(bundle.favorites.every((track) => !track.remoteStreamUrl && !Object.hasOwn(track, 'availableLocalTrack')));

    const { httpPort } = service as unknown as { httpPort: number };
    const base = `http://127.0.0.1:${httpPort}`;
    const streamPath = url.pathname + url.search;
    const get = (route: string, headers?: Record<string, string>) => fetch(base + route, { headers: { Connection: 'close', ...headers } });
    const partial = await get(streamPath, { Range: 'bytes=0-3' });
    assert.equal(partial.status, 206);
    assert.equal(await partial.text(), 'fLaC');
    url.searchParams.set('id', 'other-track');
    assert.equal((await get(url.pathname + url.search)).status, 401);
    assert.equal((await get('/api/state', { Authorization: `Bearer ${token}` })).status, 401);
    service.unpairDevice('peer-1');
    assert.equal((await get(streamPath)).status, 401);
  });
});

test('parallel pairing requests cannot bypass the PIN attempt limit', async () => {
  await withService(async ({ store, service }) => {
    const { httpPort } = service as unknown as { httpPort: number };
    const pin = store.getDeviceControlIdentity().pin;
    const wrongPin = pin === '000000' ? '111111' : '000000';
    const body = JSON.stringify({ deviceId: 'attacker', reverseToken: 'x', pin: wrongPin });
    // Send headers first, then send all bodies after every request has reached the server
    const pending = Array.from({ length: 20 }, () => {
      const req = http.request({
        host: '127.0.0.1',
        port: httpPort,
        path: '/api/pair',
        method: 'POST',
        agent: false,
        headers: { 'Content-Length': Buffer.byteLength(body) }
      });
      const status = new Promise<number>((resolve, reject) => {
        req.on('response', (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        });
        req.on('error', reject);
      });
      req.flushHeaders();
      return { req, status };
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    for (const { req } of pending) req.end(body);
    const statuses = await Promise.all(pending.map((p) => p.status));
    assert.equal(statuses.filter((s) => s === 403).length, 5);
    assert.equal(statuses.filter((s) => s === 429).length, 15);
  });
});

test('Browser remote needs the pairing code, takes only playback commands and rejects other origins', async () => {
  await withService(async ({ service, commands }) => {
    const { httpPort } = service as unknown as { httpPort: number };
    const base = `http://127.0.0.1:${httpPort}`;
    const post = (route: string, body: unknown, headers: Record<string, string> = {}) =>
      fetch(base + route, { method: 'POST', headers: { Connection: 'close', ...headers }, body: JSON.stringify(body) });
    const { pin } = service.getLocalInfo();

    assert.match(await (await fetch(base + '/')).text(), /id="login"/);
    assert.equal((await post('/api/web/login', { pin: pin === '000000' ? '111111' : '000000' })).status, 403);
    assert.equal((await post('/api/web/login', { pin }, { Origin: 'http://evil.example' })).status, 403);

    const login = await post('/api/web/login', { pin }, { Origin: base });
    assert.equal(login.status, 200);
    const auth = { Authorization: `Bearer ${((await login.json()) as { token: string }).token}` };

    assert.equal((await post('/api/web/command', { action: 'NEXT' }, auth)).status, 200);
    assert.equal((await post('/api/web/command', { action: 'PLAY_QUEUE', tracks: [] }, auth)).status, 400);
    assert.deepEqual(commands.map((command) => command.action), ['NEXT']);
    // The browser token does not open the paired-device API.
    assert.equal((await fetch(base + '/api/library', { headers: auth })).status, 401);

    service.regeneratePin();
    assert.equal((await post('/api/web/command', { action: 'NEXT' }, auth)).status, 401);
  });
});
