import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SpotifyService, type EmbeddedSpotifyEngine } from '../electron/services/spotify';
import {
  AUDIO_ONLY_DOM_SCRIPT,
  SpotifyWebEngine,
  type SpotifyWebEngineStartResult
} from '../electron/services/spotifyWebEngine';
import { LocalDataStore } from '../electron/services/store';
import type { Track } from '../electron/types';

const SAMPLE_TRACK: Track = {
  canonicalId: 'sp:track_1',
  title: 'Night Frequency',
  artists: [{ id: 'sp:a1', name: 'North Signal' }],
  durationMs: 204_000,
  spotifyId: 'track_1'
};

function fakeEngine(
  start: SpotifyWebEngineStartResult | null = null,
  log: string[] = []
): EmbeddedSpotifyEngine {
  let running = false;
  let deviceId: string | null = null;
  return {
    // When start is null, behave as if there is no embedded engine (tests the external Connect path)
    isAvailable: () => start !== null,
    isRunning: () => running,
    getDeviceId: () => deviceId,
    getLastError: () => (start && !start.ok ? start.detail : ''),
    ensureStarted: async () => {
      if (start?.ok) {
        running = true;
        deviceId = start.deviceId;
      }
      return start!;
    },
    touchActivity: () => void log.push('touch'),
    stop: () => {
      running = false;
      deviceId = null;
      log.push('stop');
    },
    resetCredentials: () => {
      running = false;
      deviceId = null;
      log.push('reset');
    }
  };
}

function premiumStore(dir: string): LocalDataStore {
  const store = new LocalDataStore(dir);
  store.updateSecrets({
    spotifyAccessToken: 'tok_prem',
    spotifyExpiresAt: Date.now() + 3600_000,
    spotifyProduct: 'premium'
  });
  return store;
}

test('SpotifyService plays through the embedded engine without a user id or external device', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-embedded-'));
  const log: string[] = [];
  const origFetch = globalThis.fetch;
  const apiCalls: Array<{ url: string; method: string; body?: string }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    apiCalls.push({
      url: String(input),
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? init.body : undefined
    });
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  try {
    const sp = new SpotifyService(
      premiumStore(dir),
      fakeEngine({ ok: true, deviceId: 'web_dev_123' }, log)
    );
    const res = await sp.playTrackForAsio(SAMPLE_TRACK, 1500, undefined, 40);
    assert.equal(res.ok, true);
    assert.equal(res.deviceId, 'asio-librespot');
    assert.equal(res.deviceName, 'ASIO (Built-in)');
    assert.ok(apiCalls.some((c) => c.url.includes('/me/player/play?device_id=web_dev_123')));
    assert.ok(apiCalls.some((c) => c.url.includes('/me/player/volume?volume_percent=40&device_id=web_dev_123')));
    assert.ok(log.includes('touch'));

    sp.releaseEmbeddedEngine();
    assert.equal(log.at(-1), 'stop');
    sp.disconnect();
    assert.ok(log.includes('reset'));
  } finally {
    globalThis.fetch = origFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SpotifyService reports TRACK_NOT_FOUND only when the search itself succeeds', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-lookup-'));
  const origFetch = globalThis.fetch;
  const unresolved: Track = { ...SAMPLE_TRACK, canonicalId: 'yt:only', spotifyId: undefined };
  let status = 500;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ tracks: { items: [] } }), {
      status,
      headers: { 'Content-Type': 'application/json' }
    })) as typeof fetch;
  try {
    const sp = new SpotifyService(premiumStore(dir), fakeEngine());
    const failed = await sp.playTrackForAsio(unresolved);
    assert.equal(failed.errorCode, 'PLAYBACK_FAILED');

    status = 200;
    const missing = await sp.playTrackForAsio(unresolved);
    assert.equal(missing.errorCode, 'TRACK_NOT_FOUND');
  } finally {
    globalThis.fetch = origFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SpotifyService never sends a superseded play command after volume preparation', { timeout: 5000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-order-'));
  const origFetch = globalThis.fetch;
  const played: string[] = [];
  let releaseFirstVolume = () => {};
  let markVolumeRequested = () => {};
  const volumeRequested = new Promise<void>((resolve) => (markVolumeRequested = resolve));
  let volumeCalls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/connect-state/v1/connect/volume/') && ++volumeCalls === 1) {
      // Request A's volume preparation waits until the test releases it
      await new Promise<void>((resolve) => {
        releaseFirstVolume = resolve;
        markVolumeRequested();
      });
    }
    if (url.includes('/connect-state/v1/player/command/')) {
      played.push(JSON.parse(String(init?.body)).command.context.uri);
    }
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  try {
    const store = premiumStore(dir);
    store.updateSecrets({
      spotifyAuthMethod: 'web',
      spotifyClientToken: 'client_tok',
      spotifyUserId: 'user_1',
      // In web session mode, the embedded engine requires sp_dc; there is no Electron cookie store in tests
      spotifySpDc: 'sp_dc_test_cookie'
    });
    const sp = new SpotifyService(store, fakeEngine({ ok: true, deviceId: 'web_dev' }));
    // Do not open a real Connect WebSocket
    const internals = sp as unknown as {
      ensureConnectObserver: () => Promise<{ spclient: string; cluster: null }>;
      waitUntilPlayingOn: () => Promise<boolean>;
    };
    internals.ensureConnectObserver = async () => ({ spclient: 'spclient.test', cluster: null });
    internals.waitUntilPlayingOn = async () => true;

    const first = sp.playTrackForAsio(SAMPLE_TRACK, 0, undefined, 40);
    // If A finishes before reaching the volume command, fail fast and report why
    const earlyResult = await Promise.race([volumeRequested.then(() => null), first]);
    assert.equal(earlyResult, null, `Request A finished before the volume command: ${JSON.stringify(earlyResult)}`);
    const second = await sp.playTrackForAsio(
      { ...SAMPLE_TRACK, canonicalId: 'sp:track_2', spotifyId: 'track_2' },
      0,
      undefined,
      40
    );
    releaseFirstVolume();

    assert.equal((await first).errorCode, 'SUPERSEDED');
    assert.equal(second.ok, true);
    assert.deepEqual(played, ['spotify:track:track_2']);
  } finally {
    globalThis.fetch = origFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SpotifyService surfaces the real engine failure instead of NO_ACTIVE_DEVICE', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-enginefail-'));
  try {
    const sp = new SpotifyService(
      premiumStore(dir),
      fakeEngine({ ok: false, reason: 'START_FAILED', detail: 'DevTools timeout' })
    );
    const res = await sp.playTrackForAsio(SAMPLE_TRACK);
    assert.equal(res.errorCode, 'ENGINE_FAILED');
    assert.match(res.message ?? '', /DevTools timeout/);
    assert.match(res.detail ?? '', /START_FAILED/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SpotifyService falls back to this computer’s Spotify app when embedded browser is missing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-binmissing-'));
  const origFetch = globalThis.fetch;
  const played: string[] = [];
  let launched = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/me/player/devices')) {
      // Only the phone is visible until the desktop app launches
      const devices = [{ id: 'phone', name: 'Phone', type: 'Smartphone', is_active: true }];
      if (launched) devices.push({ id: 'pc', name: 'PC', type: 'Computer', is_active: false });
      return new Response(JSON.stringify({ devices }), { status: 200 });
    }
    if (url.includes('/me/player/play')) played.push(url);
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  try {
    let engineAttempts = 0;
    const engine = fakeEngine({ ok: false, reason: 'BINARY_MISSING', detail: 'No Edge/Chrome' });
    const origEnsure = engine.ensureStarted;
    engine.ensureStarted = async (auth) => {
      engineAttempts++;
      return origEnsure(auth);
    };
    const sp = new SpotifyService(premiumStore(dir), engine, {
      launch: async () => (launched++, true),
      waitMs: 500,
      pollMs: 5
    });
    // Do not launch the Spotify app without the user choosing it
    const asked = await sp.playTrackForAsio(SAMPLE_TRACK);
    assert.equal(asked.errorCode, 'FALLBACK_CHOICE_REQUIRED');
    assert.equal(launched, 0);
    assert.equal(played.length, 0);

    const first = await sp.playTrackForAsio(SAMPLE_TRACK, 0, undefined, undefined, true);
    const second = await sp.playTrackForAsio(SAMPLE_TRACK, 0, undefined, undefined, true);
    assert.equal(first.ok, true);
    assert.equal(first.deviceId, 'pc');
    assert.equal(second.deviceId, 'pc');
    assert.equal(launched, 1);
    assert.equal(engineAttempts, 1);
    assert.ok(played.every((u) => u.includes('device_id=pc')));
  } finally {
    globalThis.fetch = origFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SpotifyWebEngine reports BINARY_MISSING when no Edge/Chrome executable is found', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-webengine-missing-'));
  try {
    const engine = new SpotifyWebEngine({
      profileDir: dir,
      resolveBrowser: () => null
    });
    assert.equal(engine.isAvailable(), false);
    const res = await engine.ensureStarted({ mode: 'web', spDc: 'cookie_val' });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.reason, 'BINARY_MISSING');
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AUDIO_ONLY_DOM_SCRIPT rewrites Spotify Connect device name to ASIO', async () => {
  const prevWin = (globalThis as { window?: unknown }).window;
  const prevDoc = (globalThis as { document?: unknown }).document;
  const sent: Array<{ url: string; body?: string }> = [];
  const fakeWindow = {
    fetch: async (url: string, init?: { body?: string }) => {
      sent.push({ url, body: init?.body });
      return new Response('{}', { status: 200 });
    }
  };
  const fakeDoc = {
    getElementById: () => ({ id: 'asio-audio-only-style' }),
    addEventListener: () => {}
  };
  (globalThis as { window?: unknown }).window = fakeWindow;
  (globalThis as { document?: unknown }).document = fakeDoc;
  try {
    new Function(AUDIO_ONLY_DOM_SCRIPT)();
    await fakeWindow.fetch('https://gew4-spclient.spotify.com/track-playback/v1/devices', {
      body: JSON.stringify({ device: { name: 'Web Player (Microsoft Edge)', device_id: 'abc' } })
    });
    assert.equal(sent.length, 1);
    const body = JSON.parse(sent[0].body!);
    assert.equal(body.device.name, 'ASIO');
  } finally {
    (globalThis as { window?: unknown }).window = prevWin;
    (globalThis as { document?: unknown }).document = prevDoc;
  }
});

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

test('SpotifyService asks for a fallback when there is no browser engine and no Spotify device', async () => {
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
    const sp = new SpotifyService(store, fakeEngine());
    const res = await sp.playTrackForAsio(SAMPLE_TRACK);
    assert.equal(res.ok, false);
    // Without a browser engine, ask the user to choose YouTube Music or the Spotify app instead of failing
    assert.equal(res.errorCode, 'FALLBACK_CHOICE_REQUIRED');
    assert.match(res.message ?? '', /Edge or Google Chrome/);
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
            { id: 'dev_phone', name: 'Phone', type: 'Smartphone', is_active: false },
            { id: 'dev_pc', name: 'Desktop PC', type: 'Computer', is_active: true }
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
    const sp = new SpotifyService(store, fakeEngine());
    const res = await sp.playTrackForAsio(SAMPLE_TRACK, 1500, undefined, 80);

    assert.equal(res.ok, true);
    assert.equal(res.deviceId, 'dev_pc');
    assert.equal(res.deviceName, 'Desktop PC');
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

test('SpotifyService PKCE refreshProfile handles Feb-2026 /v1/me without product field', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-pkce-me-'));
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        id: 'user_2026',
        display_name: 'Barış'
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  try {
    const store = new LocalDataStore(dir);
    store.updateSecrets({
      spotifyAccessToken: 'tok_pkce',
      spotifyExpiresAt: Date.now() + 3600_000,
      spotifyAuthMethod: 'pkce'
    });
    const sp = new SpotifyService(store);
    const auth = await sp.refreshProfile();
    assert.equal(auth.isConnected, true);
    assert.equal(auth.userId, 'user_2026');
    assert.equal(auth.isPremium, true);
  } finally {
    globalThis.fetch = origFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SpotifyService PKCE syncUserPlaylists and likeTrack use Feb-2026 /items and /me/library endpoints', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-feb26-'));
  const origFetch = globalThis.fetch;
  const calledUrls: string[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calledUrls.push(`${init?.method ?? 'GET'} ${url}`);

    if (url.includes('/me/playlists')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 'pl_1',
              name: 'Playlist 2026',
              snapshot_id: 'snap_1',
              items: { total: 1 }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('/playlists/pl_1/items')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              item: {
                id: 'tr_1',
                name: 'Stardust',
                duration_ms: 190_000,
                artists: [{ id: 'a1', name: 'Artist' }]
              }
            }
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
      spotifyAccessToken: 'tok_pkce',
      spotifyExpiresAt: Date.now() + 3600_000,
      spotifyAuthMethod: 'pkce',
      spotifyProduct: 'premium'
    });
    const sp = new SpotifyService(store);
    const pls = await sp.syncUserPlaylists();
    assert.equal(pls.length, 1);
    assert.equal(pls[0].tracks[0]?.title, 'Stardust');

    await sp.likeTrack('tr_1');
    assert.ok(calledUrls.some((u) => u.includes('PUT https://api.spotify.com/v1/me/library?uris=')));
  } finally {
    globalThis.fetch = origFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SpotifyService Web mode syncs liked songs, playlists, and searches via Pathfinder v2', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-web-pf-'));
  const origFetch = globalThis.fetch;
  const calledUrls: string[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calledUrls.push(url);
    assert.ok(!url.includes('api.spotify.com/v1'), `Unexpected v1 call in web mode: ${url}`);

    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
    if (body.operationName === 'fetchLibraryTracks') {
      return new Response(
        JSON.stringify({
          data: {
            me: {
              library: {
                tracks: {
                  totalCount: 1,
                  items: [
                    {
                      track: {
                        _uri: 'spotify:track:web_tr_1',
                        data: {
                          __typename: 'Track',
                          uri: 'spotify:track:web_tr_1',
                          name: 'Liked Track',
                          duration: { totalMilliseconds: 210_000 },
                          artists: { items: [{ uri: 'spotify:artist:a1', profile: { name: 'Artist A' } }] },
                          albumOfTrack: { name: 'Album', coverArt: { sources: [{ url: 'https://img/1.jpg', width: 300 }] } }
                        }
                      }
                    }
                  ]
                }
              }
            }
          }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (body.operationName === 'libraryV3') {
      return new Response(
        JSON.stringify({
          data: {
            me: {
              libraryV3: {
                items: [
                  {
                    item: {
                      __typename: 'PlaylistResponseWrapper',
                      _uri: 'spotify:playlist:web_pl_1',
                      data: {
                        __typename: 'Playlist',
                        uri: 'spotify:playlist:web_pl_1',
                        name: 'My Web Playlist',
                        revisionId: 'rev_1'
                      }
                    }
                  }
                ]
              }
            }
          }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (body.operationName === 'fetchPlaylist') {
      return new Response(
        JSON.stringify({
          data: {
            playlistV2: {
              name: 'My Web Playlist',
              content: {
                totalCount: 1,
                items: [
                  {
                    itemV2: {
                      __typename: 'TrackResponseWrapper',
                      data: {
                        __typename: 'Track',
                        uri: 'spotify:track:web_tr_2',
                        name: 'Playlist Track',
                        trackDuration: { totalMilliseconds: 185_000 },
                        artists: { items: [{ uri: 'spotify:artist:a2', profile: { name: 'Artist B' } }] }
                      }
                    }
                  }
                ]
              }
            }
          }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (body.operationName === 'searchTracks') {
      return new Response(
        JSON.stringify({
          data: {
            searchV2: {
              tracksV2: {
                items: [
                  {
                    item: {
                      data: {
                        __typename: 'Track',
                        uri: 'spotify:track:web_tr_3',
                        name: 'Search Result',
                        duration: { totalMilliseconds: 200_000 },
                        artists: { items: [{ uri: 'spotify:artist:a3', profile: { name: 'Artist C' } }] }
                      }
                    }
                  }
                ]
              }
            }
          }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ data: {} }), { status: 200 });
  }) as typeof fetch;

  try {
    const store = new LocalDataStore(dir);
    store.updateSecrets({
      spotifyAccessToken: 'tok_web',
      spotifyClientToken: 'ct_web',
      spotifyExpiresAt: Date.now() + 3600_000,
      spotifyAuthMethod: 'web',
      spotifyProduct: 'premium'
    });
    const sp = new SpotifyService(store);
    const liked = await sp.syncLikedSongs();
    const pls = await sp.syncUserPlaylists();
    const searched = await sp.searchTracks('search');

    assert.equal(liked.length, 1);
    assert.equal(liked[0].spotifyId, 'web_tr_1');
    assert.equal(pls.length, 1);
    assert.equal(pls[0].tracks[0]?.spotifyId, 'web_tr_2');
    assert.equal(searched.length, 1);
    assert.equal(searched[0].spotifyId, 'web_tr_3');
    assert.ok(calledUrls.every((u) => u.includes('api-partner.spotify.com/pathfinder/v2/query')));
  } finally {
    globalThis.fetch = origFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SpotifyService Web mode renames and deletes remote playlists via spclient', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-web-pl-mut-'));
  const origFetch = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body: unknown }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
    calls.push({ url, method: init?.method ?? 'GET', body });
    return new Response(JSON.stringify({ data: {} }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  }) as typeof fetch;

  try {
    const store = new LocalDataStore(dir);
    store.updateSecrets({
      spotifyUserId: 'user_1',
      spotifyAccessToken: 'tok_web',
      spotifyClientToken: 'ct_web',
      spotifyExpiresAt: Date.now() + 3600_000,
      spotifyAuthMethod: 'web',
      spotifyProduct: 'premium'
    });
    const sp = new SpotifyService(store);
    await sp.renameRemotePlaylist('pl_123', 'New Playlist Name');
    await sp.deleteRemotePlaylist('pl_123');

    const renameCall = calls.find((c) => c.url.includes('/playlist/v2/playlist/pl_123/changes'));
    assert.ok(renameCall);
    assert.equal(renameCall.method, 'POST');

    // Delete: REM operation removing the playlist from the rootlist
    const deleteCall = calls.find((c) => c.url.includes('/rootlist/changes'));
    assert.ok(deleteCall);
    const [op] = (deleteCall.body as { deltas: Array<{ ops: Array<{ kind: string; rem: { items: Array<{ uri: string }> } }> }> })
      .deltas[0].ops;
    assert.equal(op.kind, 'REM');
    assert.equal(op.rem.items[0].uri, 'spotify:playlist:pl_123');
  } finally {
    globalThis.fetch = origFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test('SpotifyService stops the engine and asks for a fallback when Spotify denies the audio license', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-license-'));
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(null, { status: 204 })) as typeof fetch;
  try {
    const log: string[] = [];
    let starts = 0;
    const engine = fakeEngine({ ok: true, deviceId: 'web_dev' }, log);
    const origStart = engine.ensureStarted;
    engine.ensureStarted = async (auth) => (starts++, origStart(auth));
    engine.getLicenseResultCount = () => 0;
    engine.waitForLicenseResult = async () => 'denied';
    const sp = new SpotifyService(premiumStore(dir), engine);

    const first = await sp.playTrackForAsio(SAMPLE_TRACK);
    assert.equal(first.errorCode, 'FALLBACK_CHOICE_REQUIRED');
    assert.match(first.message ?? '', /Edge or Google Chrome/);
    assert.ok(log.includes('stop'));

    // The rejected browser is not retried on the next track
    const second = await sp.playTrackForAsio({ ...SAMPLE_TRACK, canonicalId: 'sp:t2', spotifyId: 't2' });
    assert.equal(second.errorCode, 'FALLBACK_CHOICE_REQUIRED');
    assert.equal(starts, 1);
  } finally {
    globalThis.fetch = origFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SpotifyService reports a rejected session instead of showing it as connected', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sp-expired-'));
  const origFetch = globalThis.fetch;
  try {
    const store = new LocalDataStore(dir);
    store.updateSecrets({
      spotifyAccessToken: 'old',
      spotifyRefreshToken: 'revoked',
      spotifyClientId: 'cid',
      spotifyExpiresAt: Date.now() - 1000
    });
    const sp = new SpotifyService(store);
    let changes = 0;
    sp.onAuthChanged = () => void changes++;

    // Network errors do not drop the session
    globalThis.fetch = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    await sp.verifySession();
    assert.equal(sp.getAuthState().isConnected, true);

    // Server rejection drops the session
    globalThis.fetch = (async () => new Response('{"error":"invalid_grant"}', { status: 400 })) as typeof fetch;
    await sp.verifySession();
    assert.equal(sp.getAuthState().isConnected, false);
    assert.equal(sp.getAuthState().needsReconnect, true);
    assert.equal(changes, 1);

    // Disconnecting also clears the warning
    assert.equal(sp.disconnect().needsReconnect, false);
    sp.dispose();
  } finally {
    globalThis.fetch = origFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
