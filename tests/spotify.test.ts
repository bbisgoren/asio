import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SpotifyService } from '../electron/services/spotify';
import { LocalDataStore } from '../electron/services/store';
import type { Track } from '../electron/types';

const SAMPLE_TRACK: Track = {
  canonicalId: 'sp:track_1',
  title: 'Gece Frekansı',
  artists: [{ id: 'sp:a1', name: 'Kuzey Sinyali' }],
  durationMs: 204_000,
  spotifyId: 'track_1'
};

test('SpotifyService getAuthState reflects Premium status accurately', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-auth-'));
  try {
    const store = new LocalDataStore(dir);
    const sp = new SpotifyService(store);

    assert.equal(sp.getAuthState().isConnected, false);
    assert.equal(sp.getAuthState().isPremium, false);

    store.updateSecrets({
      spotifyAccessToken: 'tok_free',
      spotifyExpiresAt: Date.now() + 3600_000,
      spotifyProduct: 'free'
    });
    assert.equal(sp.getAuthState().isConnected, true);
    assert.equal(sp.getAuthState().isPremium, false);

    store.updateSecrets({ spotifyProduct: 'premium' });
    assert.equal(sp.getAuthState().isPremium, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SpotifyService playTrackForAsio rejects disconnected accounts', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-noconn-'));
  try {
    const store = new LocalDataStore(dir);
    const sp = new SpotifyService(store);
    const res = await sp.playTrackForAsio(SAMPLE_TRACK);
    assert.equal(res.ok, false);
    assert.equal(res.errorCode, 'NOT_CONNECTED');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SpotifyService playTrackForAsio enforces Spotify Premium and skips /me/player/play for Free users', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-free-'));
  const origFetch = globalThis.fetch;
  let playCalled = false;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (String(input).includes('/me/player/play')) playCalled = true;
    return new Response('{}', { status: 200 });
  }) as typeof fetch;

  try {
    const store = new LocalDataStore(dir);
    store.updateSecrets({
      spotifyAccessToken: 'tok_free',
      spotifyExpiresAt: Date.now() + 3600_000,
      spotifyProduct: 'free'
    });
    const sp = new SpotifyService(store);
    const res = await sp.playTrackForAsio(SAMPLE_TRACK);
    assert.equal(res.ok, false);
    assert.equal(res.errorCode, 'PREMIUM_REQUIRED');
    assert.equal(playCalled, false);
  } finally {
    globalThis.fetch = origFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SpotifyService playTrackForAsio reports NO_ACTIVE_DEVICE when Premium user has no devices', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-nodev-'));
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ devices: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    })) as typeof fetch;

  try {
    const store = new LocalDataStore(dir);
    store.updateSecrets({
      spotifyAccessToken: 'tok_prem',
      spotifyExpiresAt: Date.now() + 3600_000,
      spotifyProduct: 'premium'
    });
    const sp = new SpotifyService(store);
    const res = await sp.playTrackForAsio(SAMPLE_TRACK);
    assert.equal(res.ok, false);
    assert.equal(res.errorCode, 'NO_ACTIVE_DEVICE');
  } finally {
    globalThis.fetch = origFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SpotifyService playTrackForAsio selects active/computer device and starts playback', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-play-'));
  const origFetch = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body?: string }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined });

    if (url.endsWith('/me/player/devices')) {
      return new Response(
        JSON.stringify({
          devices: [
            { id: 'dev_phone', name: 'Telefon', type: 'Smartphone', is_active: false },
            { id: 'dev_pc', name: 'Masaüstü PC', type: 'Computer', is_active: true }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(null, { status: 204 });
  }) as typeof fetch;

  try {
    const store = new LocalDataStore(dir);
    store.updateSecrets({
      spotifyAccessToken: 'tok_prem',
      spotifyExpiresAt: Date.now() + 3600_000,
      spotifyProduct: 'premium'
    });
    const sp = new SpotifyService(store);
    const res = await sp.playTrackForAsio(SAMPLE_TRACK, 1500, undefined, 80);

    assert.equal(res.ok, true);
    assert.equal(res.deviceId, 'dev_pc');
    assert.equal(res.deviceName, 'Masaüstü PC');
    assert.equal(res.spotifyId, 'track_1');

    const playCall = calls.find((c) => c.url.includes('/me/player/play'));
    assert.ok(playCall);
    assert.equal(playCall.method, 'PUT');
    assert.ok(playCall.url.includes('device_id=dev_pc'));
    assert.deepEqual(JSON.parse(playCall.body ?? '{}'), {
      uris: ['spotify:track:track_1'],
      position_ms: 1500
    });
  } finally {
    globalThis.fetch = origFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
