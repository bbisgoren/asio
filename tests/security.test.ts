import { parseBrowserCommand } from '../electron/services/browserDiscovery';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import WebSocket from 'ws';
import { DeviceControlService } from '../electron/services/deviceControl';
import { isLocalNetworkAddress } from '../electron/services/lanGuard';
import { parseAppleMusicUrl as parseAppleMusicApiUrl } from '../electron/services/appleMusic';
import { parseAppleMusicUrl } from '../electron/services/urlParsers';
import { isPairedStreamUrl, LocalDataStore, type SecretCodec } from '../electron/services/store';
import { isAllowedAppNavigation, isSafeExternalUrl } from '../electron/windowSecurity';

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'asio-security-'));

/** Mocks encryption: prefix + base64. */
function fakeCodec(available: boolean): SecretCodec {
  return {
    isAvailable: () => available,
    encrypt: (text) => Buffer.from(`enc:${Buffer.from(text).toString('base64')}`),
    decrypt: (data) => {
      const raw = data.toString('utf8');
      if (!raw.startsWith('enc:')) throw new Error('not encrypted');
      return Buffer.from(raw.slice(4), 'base64').toString('utf8');
    },
    allowPlaintext: false
  };
}

function withDir(run: (dir: string) => void): void {
  const dir = tempDir();
  try {
    run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('secrets are never written as plaintext when encryption is unavailable', () => {
  withDir((dir) => {
    const store = new LocalDataStore(dir, fakeCodec(false));
    store.updateSecrets({ spotifyRefreshToken: 'secret-token' });
    assert.equal(store.getSecrets().spotifyRefreshToken, 'secret-token');
    assert.equal(fs.existsSync(path.join(dir, 'secrets.bin')), false);
  });
});

test('an encrypted secrets file is left untouched without encryption', () => {
  withDir((dir) => {
    new LocalDataStore(dir, fakeCodec(true)).updateSecrets({ spotifyRefreshToken: 'secret-token' });
    const file = path.join(dir, 'secrets.bin');
    const before = fs.readFileSync(file);
    new LocalDataStore(dir, fakeCodec(false)).updateSecrets({ spotifyProduct: 'free' });
    assert.deepEqual(fs.readFileSync(file), before);
  });
});

test('legacy plaintext secrets are encrypted on load, including the backup', () => {
  withDir((dir) => {
    const file = path.join(dir, 'secrets.bin');
    fs.writeFileSync(file, JSON.stringify({ spotifyRefreshToken: 'secret-token' }));
    const store = new LocalDataStore(dir, fakeCodec(true));
    assert.equal(store.getSecrets().spotifyRefreshToken, 'secret-token');
    for (const candidate of [file, `${file}.bak`]) {
      const raw = fs.readFileSync(candidate, 'utf8');
      assert.ok(raw.startsWith('enc:'));
      assert.equal(raw.includes('secret-token'), false);
    }
  });
});

test('the main window only navigates within ASIO and only opens HTTPS externally', () => {
  const appUrls = ['file:///C:/ASIO/dist/index.html', 'http://localhost:5173'];
  assert.ok(isAllowedAppNavigation('file:///C:/ASIO/dist/index.html#settings', appUrls));
  assert.ok(isAllowedAppNavigation('http://localhost:5173/', appUrls));
  for (const url of [
    'file:///C:/Users/x/Downloads/evil.html',
    'file://server/C:/ASIO/dist/index.html',
    'https://example.com/',
    'http://localhost:5174/',
    'http://localhost.example.com:5173/',
    'invalid'
  ]) {
    assert.equal(isAllowedAppNavigation(url, appUrls), false, url);
  }
  assert.ok(isSafeExternalUrl('https://console.cloud.google.com/apis'));
  for (const url of ['http://example.com', 'file:///C:/x.exe', 'ms-settings:privacy', 'invalid']) {
    assert.equal(isSafeExternalUrl(url), false, url);
  }
});

test('only local network addresses count as LAN clients', () => {
  for (const ip of ['127.0.0.1', '::ffff:192.168.1.20', '10.1.2.3', '172.31.0.1', '100.100.1.1', 'fe80::1%12']) {
    assert.ok(isLocalNetworkAddress(ip), ip);
  }
  for (const ip of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '2001:4860::8888', '', 'localhost']) {
    assert.equal(isLocalNetworkAddress(ip), false, ip);
  }
});

type Internals = { httpPort: number; startHttpAndWsServer(): Promise<void> };

async function startService(dir: string) {
  const store = new LocalDataStore(dir);
  const service = new DeviceControlService(store);
  const internals = service as unknown as Internals;
  await internals.startHttpAndWsServer();
  return { store, service, port: internals.httpPort };
}

test('two ASIO services can still pair and exchange commands', async () => {
  const dirA = tempDir();
  const dirB = tempDir();
  const a = await startService(dirA);
  const b = await startService(dirB);
  try {
    const pin = b.store.getDeviceControlIdentity().pin;
    const device = await a.service.pairWithPeer('127.0.0.1', b.port, pin);
    assert.ok(device.isPaired);
    await a.service.sendCommand(device.deviceId, { action: 'PAUSE' });
    await a.service.syncLibraryWithPeer(device.deviceId);
  } finally {
    a.service.dispose();
    b.service.dispose();
    fs.rmSync(dirA, { recursive: true, force: true });
    fs.rmSync(dirB, { recursive: true, force: true });
  }
});

test('requests coming from web pages are rejected, HTTP and WebSocket', async () => {
  const dir = tempDir();
  const { store, service, port } = await startService(dir);
  try {
    const origin = 'https://example.com';
    // fetch can reuse a keep-alive connection from an earlier test on the same port; agent: false avoids this
    const pair = await new Promise<http.IncomingMessage>((resolve, reject) => {
      const req = http.request(
        { host: '127.0.0.1', port, path: '/api/pair', method: 'POST', agent: false, headers: { Origin: origin } },
        (res) => {
          res.resume();
          resolve(res);
        }
      );
      req.on('error', reject);
      req.end(JSON.stringify({ deviceId: 'web', reverseToken: 'x', pin: store.getDeviceControlIdentity().pin }));
    });
    assert.equal(pair.statusCode, 403);
    assert.equal(pair.headers['access-control-allow-origin'], undefined);
    assert.equal(store.getPairedDevices().length, 0);

    store.upsertPairedDevice({
      deviceId: 'p',
      deviceName: 'p',
      platform: 'android',
      host: '127.0.0.1',
      port: 1,
      incomingToken: 'token',
      outgoingToken: 'out',
      pairedAt: Date.now()
    });
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=token`, { origin });
    const opened = await new Promise<boolean>((resolve) => {
      ws.on('open', () => resolve(true));
      ws.on('error', () => resolve(false));
    });
    ws.terminate();
    assert.equal(opened, false);
  } finally {
    service.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the PIN limit also applies across different client addresses', async () => {
  const dir = tempDir();
  const { store, service, port } = await startService(dir);
  try {
    const pin = store.getDeviceControlIdentity().pin;
    const attempts = (service as unknown as { pairAttempts: Map<string, unknown> }).pairAttempts;
    const tryPin = (value: string) =>
      new Promise<number>((resolve, reject) => {
        const body = JSON.stringify({ deviceId: 'x', reverseToken: 'y', pin: value });
        const req = http.request(
          { host: '127.0.0.1', port, path: '/api/pair', method: 'POST', agent: false },
          (res) => {
            res.resume();
            resolve(res.statusCode ?? 0);
          }
        );
        req.on('error', reject);
        req.end(body);
      });
    const wrong = pin === '000000' ? '111111' : '000000';
    for (let i = 0; i < 20; i++) {
      attempts.clear(); // simulate each attempt coming from a new IP
      assert.equal(await tryPin(wrong), 403);
    }
    attempts.clear();
    assert.equal(await tryPin(pin), 429);
  } finally {
    service.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('default browser command is accepted only for automatable Chromium browsers', () => {
  const brave = String.raw`C:\Users\a\AppData\Local\BraveSoftware\Brave-Browser\Application\brave.exe`;
  assert.equal(parseBrowserCommand(`"${brave}" --single-argument %1`), brave);
  assert.equal(parseBrowserCommand(String.raw`C:\Apps\chrome.exe -- "%1"`), String.raw`C:\Apps\chrome.exe`);
  assert.equal(parseBrowserCommand(String.raw`"C:\Program Files\Mozilla Firefox\firefox.exe" -url "%1"`), null);
  assert.equal(parseBrowserCommand('rundll32 something'), null);
});

test('only streams from a paired device address are treated as peer streams', () => {
  const paired = [{ host: '192.168.1.20', port: 43825 }];
  assert.equal(isPairedStreamUrl('http://192.168.1.20:43825/api/stream?id=a&token=b', paired), true);
  for (const url of [
    'http://192.168.1.20:80/api/stream',
    'http://192.168.1.99:43825/api/stream',
    'http://example.com/api/stream',
    'http://127.0.0.1:43825/api/stream',
    'file:///api/stream',
    undefined
  ]) {
    assert.equal(isPairedStreamUrl(url, paired), false, String(url));
  }
});

test('Apple Music links must use the exact https host', () => {
  for (const parse of [parseAppleMusicUrl, parseAppleMusicApiUrl]) {
    assert.ok(parse('https://music.apple.com/us/playlist/x/pl.123'));
    for (const url of [
      'https://music.apple.com.example.com/us/playlist/x/pl.123',
      'https://evilmusic.apple.com.example.com/us/album/x/1',
      'http://music.apple.com/us/playlist/x/pl.123'
    ]) {
      assert.equal(parse(url), null, url);
    }
  }
});

test('a malformed request target gets an error response instead of an unhandled rejection', async () => {
  const dir = tempDir();
  const { service, port } = await startService(dir);
  try {
    const reply = await new Promise<string>((resolve, reject) => {
      const socket = net.connect(port, '127.0.0.1', () => socket.write('GET http://a:b/ HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'));
      let data = '';
      socket.setTimeout(3000, () => socket.destroy(new Error('no response')));
      socket.on('data', (chunk) => (data += chunk));
      socket.on('close', () => resolve(data));
      socket.on('error', reject);
    });
    assert.match(reply, /^HTTP\/1\.1 400/);
  } finally {
    service.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
