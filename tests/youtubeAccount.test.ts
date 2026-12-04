import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { GoogleYouTubeAccount, parseIsoDurationMs } from '../electron/services/googleYouTube';
import { LocalDataStore } from '../electron/services/store';
import { SyncEngine } from '../electron/services/syncEngine';
import {
  isInnerTubeLoggedOut,
  isMusicYouTubeCookieDomain,
  parseDiscoverShelves,
  sanitizeYouTubeAccountName,
  YouTubeMusicService
} from '../electron/services/ytmusic';
import type { SpotifyService } from '../electron/services/spotify';
import type { AppleMusicService } from '../electron/services/appleMusic';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

test('parseIsoDurationMs reads YouTube durations', () => {
  assert.equal(parseIsoDurationMs('PT4M7S'), 247_000);
  assert.equal(parseIsoDurationMs('PT1H2M'), 3_720_000);
  assert.equal(parseIsoDurationMs('invalid'), 0);
});

test('Google OAuth loopback uses read-only scope with PKCE and ignores wrong state', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-google-'));
  const realFetch = globalThis.fetch;
  const tokenBodies: URLSearchParams[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('http://127.0.0.1')) return realFetch(input, init);
    if (url.includes('oauth2.googleapis.com/token')) {
      tokenBodies.push(init?.body as URLSearchParams);
      return json({ access_token: 'at', refresh_token: 'rt', expires_in: 3600 });
    }
    return json({ items: [{ snippet: { title: 'My Channel' } }] });
  }) as typeof fetch;
  try {
    const store = new LocalDataStore(dir);
    let authUrl: URL | undefined;
    let wrongStateStatus = 0;
    const account = new GoogleYouTubeAccount(store, async (raw) => {
      authUrl = new URL(raw);
      const redirect = authUrl.searchParams.get('redirect_uri')!;
      wrongStateStatus = (await realFetch(`${redirect}/?code=bad&state=wrong`)).status;
      await realFetch(`${redirect}/?code=good&state=${authUrl.searchParams.get('state')}`);
    });
    await account.connect('abc.apps.googleusercontent.com', 'secret');

    assert.equal(authUrl!.hostname, 'accounts.google.com');
    assert.equal(
      authUrl!.searchParams.get('scope'),
      'https://www.googleapis.com/auth/youtube.readonly'
    );
    assert.equal(authUrl!.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(wrongStateStatus, 404);
    assert.equal(tokenBodies[0].get('code'), 'good');
    assert.ok(tokenBodies[0].get('code_verifier'));
    assert.equal(account.isConnected(), true);
    assert.equal(store.getSecrets().ytMusicAccountName, 'My Channel');
  } finally {
    globalThis.fetch = realFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('YouTube import keeps only music likes and never writes to YouTube or mirrors to Spotify', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-yt-sync-'));
  const realFetch = globalThis.fetch;
  const requests: string[] = [];
  const video = (id: string, categoryId: string) => ({
    id,
    snippet: { title: id, channelTitle: 'Artist - Topic', categoryId },
    contentDetails: { duration: 'PT3M' }
  });
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    requests.push(`${init?.method ?? 'GET'} ${url.hostname}${url.pathname}`);
    if (url.searchParams.get('myRating') === 'like') {
      return json({ items: [video('music', '10'), video('gaming', '20')] });
    }
    if (url.pathname.endsWith('/playlists')) {
      return json({ items: [{ id: 'PL1', snippet: { title: 'Road' } }] });
    }
    if (url.pathname.endsWith('/playlistItems')) {
      return json({ items: [{ snippet: { resourceId: { videoId: 'list1' } } }] });
    }
    return json({ items: [video('list1', '10')] });
  }) as typeof fetch;
  try {
    const store = new LocalDataStore(dir);
    store.updateSecrets({
      googleClientId: 'abc.apps.googleusercontent.com',
      googleClientSecret: 'secret',
      googleAccessToken: 'at',
      googleRefreshToken: 'rt',
      googleExpiresAt: Date.now() + 3_600_000
    });
    // Mirroring only triggers when favorites already exist and both accounts are connected
    store.mergeFavorites([{ canonicalId: 'sp:old', title: 'Old', artists: [], durationMs: 1 }]);
    store.updateSettings({ crossPlatformSync: true });

    const spotifyWrites: string[] = [];
    const spotify = {
      getAuthState: () => ({ isConnected: true }),
      syncLikedSongs: async () => [],
      syncUserPlaylists: async () => [],
      resolveSpotifyId: async () => 'x',
      likeTrack: async (id: string) => void spotifyWrites.push(id),
      createRemotePlaylist: async () => ({ id: 'r', title: 'r' })
    } as unknown as SpotifyService;
    const apple = { getAuthState: () => ({ isConnected: false }) } as unknown as AppleMusicService;
    const engine = new SyncEngine(store, spotify, apple, new YouTubeMusicService(store));

    const snapshot = await engine.syncAllConnected();
    const ids = snapshot.favorites.map((t) => t.canonicalId);
    assert.ok(ids.includes('yt:music'));
    assert.ok(!ids.includes('yt:gaming'));
    const list = snapshot.playlists.find((p) => p.id === 'ytm:PL1');
    assert.equal(list?.tracks[0]?.artists[0]?.name, 'Artist');
    assert.deepEqual(spotifyWrites, []);
    assert.deepEqual(engine.getWritableTargets(), ['SPOTIFY']);
    assert.ok(requests.every((r) => r.startsWith('GET www.googleapis.com/youtube/v3/')));
  } finally {
    globalThis.fetch = realFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('YouTubeMusicService recognizes web SAPISID session and parses discover shelves', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-yt-web-'));
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    json({
      contents: {
        singleColumnBrowseResultsRenderer: {
          tabs: [
            {
              tabRenderer: {
                content: {
                  sectionListRenderer: {
                    contents: [
                      {
                        musicCarouselShelfRenderer: {
                          header: {
                            musicCarouselShelfBasicHeaderRenderer: {
                              title: { runs: [{ text: 'Picks For You' }] }
                            }
                          },
                          contents: [
                            {
                              musicTwoRowItemRenderer: {
                                navigationEndpoint: { watchEndpoint: { videoId: 'y035E2kzLYM' } },
                                title: { runs: [{ text: 'Saki' }] },
                                subtitle: { runs: [{ text: 'Sıla' }] }
                              }
                            }
                          ]
                        }
                      }
                    ]
                  }
                }
              }
            }
          ]
        }
      }
    })) as typeof fetch;

  try {
    const store = new LocalDataStore(dir);
    const yt = new YouTubeMusicService(store);
    assert.equal(yt.getAuthState().isConnected, false);

    store.updateSecrets({
      ytMusicCookies: 'SAPISID=abc1234567890; SID=xyz',
      ytMusicSapisid: 'abc1234567890',
      ytMusicAccountName: 'Test YTM'
    });
    assert.equal(yt.getAuthState().isConnected, true);
    assert.equal(yt.getAuthState().accountName, 'Test YTM');

    const root = {
      musicCarouselShelfRenderer: {
        header: {
          musicCarouselShelfBasicHeaderRenderer: {
            title: { runs: [{ text: 'Weekly Picks' }] }
          }
        },
        contents: [
          {
            musicTwoRowItemRenderer: {
              navigationEndpoint: { watchEndpoint: { videoId: 'vid_1' } },
              title: { runs: [{ text: 'Track One' }] },
              subtitle: { runs: [{ text: 'Artist A' }] }
            }
          }
        ]
      }
    };
    const shelves = parseDiscoverShelves(root);
    assert.equal(shelves.length, 1);
    assert.equal(shelves[0].title, 'YouTube Music · Weekly Picks');
    assert.equal(shelves[0].tracks[0]?.ytVideoId, 'vid_1');

    const fetched = await yt.fetchDiscoverFeed();
    assert.equal(fetched.length, 1);
    assert.equal(fetched[0].tracks[0]?.ytVideoId, 'y035E2kzLYM');

    assert.equal(isMusicYouTubeCookieDomain('music.youtube.com'), true);
    assert.equal(isMusicYouTubeCookieDomain('.youtube.com'), true);
    assert.equal(isMusicYouTubeCookieDomain('accounts.google.com'), false);
  } finally {
    globalThis.fetch = realFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const tracking = (key: string, value: string) => ({
  responseContext: {
    serviceTrackingParams: [{ service: 'GFEEDBACK', params: [{ key, value }] }]
  }
});
const loggedIn = (value: string) => tracking('logged_in', value);

test('isInnerTubeLoggedOut and sanitizeYouTubeAccountName reject stale sessions and UI labels', () => {
  assert.equal(isInnerTubeLoggedOut(loggedIn('0')), true);
  assert.equal(isInnerTubeLoggedOut(loggedIn('1')), false);
  assert.equal(isInnerTubeLoggedOut({}), false);
  assert.equal(isInnerTubeLoggedOut(null), false);

  for (const label of ['Avatar menüsünü aç', 'Open avatar menu', 'Ayarlar', ' Settings ']) {
    assert.equal(sanitizeYouTubeAccountName(label), '');
  }
  assert.equal(sanitizeYouTubeAccountName(' Deniz Yılmaz '), 'Deniz Yılmaz');
});

test('web playlist sync accepts all VL lists, skips VLLM/VLSE, paginates and repairs the account name', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-yt-pages-'));
  const realFetch = globalThis.fetch;
  const browsed: string[] = [];
  const authorizations: string[] = [];
  const credentialModes: Array<RequestCredentials | undefined> = [];

  const song = (videoId: string) => ({
    musicResponsiveListItemRenderer: {
      playlistItemData: { videoId },
      flexColumns: [
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: videoId }] } } }
      ]
    }
  });
  const card = (browseId: string) => ({
    musicTwoRowItemRenderer: {
      navigationEndpoint: { browseEndpoint: { browseId } },
      title: { runs: [{ text: browseId }] }
    }
  });
  const nextItem = (token: string) => ({
    continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token } } }
  });

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const body = JSON.parse(String(init?.body)) as { browseId?: string };
    authorizations.push(new Headers(init?.headers).get('Authorization') ?? '');
    credentialModes.push(init?.credentials);
    if (url.pathname.endsWith('/account/account_menu')) {
      return json({
        activeAccountHeaderRenderer: { accountName: { runs: [{ text: 'Deniz' }] } }
      });
    }
    const token = url.searchParams.get('continuation');
    browsed.push(token ?? body.browseId ?? '');
    if (body.browseId === 'FEmusic_liked_playlists') {
      return json({
        gridRenderer: {
          items: ['VLLM', 'VLSE', 'VLRDCLAK_mix', 'VLOLAK_album', 'VLPL_long', 'UC_artist'].map(card)
        }
      });
    }
    // Legacy continuation token is inside the container; recommendation token outside it must not be followed
    if (body.browseId === 'VLPL_long') {
      return json({
        musicPlaylistShelfRenderer: {
          contents: [song('a')],
          continuations: [{ nextContinuationData: { continuation: 'page2' } }]
        },
        sectionListRenderer: {
          continuations: [{ nextContinuationData: { continuation: 'recommendations' } }]
        }
      });
    }
    if (token === 'page2') {
      return json({
        onResponseReceivedActions: [
          { appendContinuationItemsAction: { continuationItems: [song('b'), nextItem('page3')] } }
        ]
      });
    }
    if (token === 'page3') {
      return json({
        continuationContents: { musicPlaylistShelfContinuation: { contents: [song('c')] } }
      });
    }
    return json({ musicPlaylistShelfRenderer: { contents: [song(`single_${body.browseId}`)] } });
  }) as typeof fetch;

  try {
    const store = new LocalDataStore(dir);
    store.updateSecrets({
      ytMusicCookies:
        'SAPISID=aaa1234567890; __Secure-1PAPISID=bbb1234567890; __Secure-3PAPISID=ccc1234567890',
      ytMusicSapisid: 'aaa1234567890',
      ytMusicAccountName: 'Avatar menüsünü aç'
    });
    const yt = new YouTubeMusicService(store, undefined, () => null);
    const playlists = await yt.syncUserPlaylists();

    assert.deepEqual(
      playlists.map((p) => p.remoteId),
      ['RDCLAK_mix', 'OLAK_album', 'PL_long']
    );
    assert.deepEqual(
      playlists[2].tracks.map((t) => t.ytVideoId),
      ['a', 'b', 'c']
    );
    assert.ok(!browsed.includes('VLLM') && !browsed.includes('VLSE'));
    assert.ok(!browsed.includes('recommendations'));
    assert.equal(store.getSecrets().ytMusicAccountName, 'Deniz');
    assert.match(
      authorizations[0],
      /^SAPISIDHASH \d+_[0-9a-f]{40} SAPISID1PHASH \d+_[0-9a-f]{40} SAPISID3PHASH \d+_[0-9a-f]{40}$/
    );
    // A manually supplied Cookie header is only preserved by net.fetch with credentials: 'omit'
    assert.deepEqual([...new Set(credentialModes)], ['omit']);
  } finally {
    globalThis.fetch = realFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('logged_out responses refresh the web session once and retry the request', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-yt-refresh-'));
  const realFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = (async () => {
    requests++;
    return json(loggedIn('0'));
  }) as typeof fetch;
  try {
    const store = new LocalDataStore(dir);
    store.updateSecrets({
      ytMusicCookies: 'SAPISID=abc1234567890',
      ytMusicSapisid: 'abc1234567890'
    });
    const yt = new YouTubeMusicService(store, undefined, () => null);
    let refreshes = 0;
    yt.refreshWebSessionFromBrowserProfile = async () => {
      refreshes++;
      return true;
    };
    await yt.likeTrack('video');
    assert.equal(refreshes, 1);
    assert.equal(requests, 2);
  } finally {
    globalThis.fetch = realFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('searchSongs retries without the Songs filter and ignores Turkish type and play-count labels', async () => {
  const realFetch = globalThis.fetch;
  const sentParams: Array<string | undefined> = [];
  const column = (...texts: string[]) => ({
    musicResponsiveListItemFlexColumnRenderer: { text: { runs: texts.map((text) => ({ text })) } }
  });
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { params?: string };
    sentParams.push(body.params);
    if (body.params) return json({});
    return json({
      musicResponsiveListItemRenderer: {
        playlistItemData: { videoId: 'v1' },
        flexColumns: [
          column('Track'),
          column('Video', ' • ', 'Artist A', ' • ', '12 Mn görüntüleme', ' • ', '3:05')
        ]
      }
    });
  }) as typeof fetch;
  try {
    const yt = new YouTubeMusicService(undefined, undefined, () => null);
    const [track] = await yt.searchSongs('track');
    assert.equal(track.artists[0]?.name, 'Artist A');
    assert.equal(track.albumTitle, undefined);
    // Songs filter, videos filter, then the unfiltered fallback.
    assert.equal(sentParams.length, 3);
    assert.equal(sentParams[2], undefined);

    sentParams.length = 0;
    assert.deepEqual(await yt.searchSongs('TRABC2400001'), []);
    assert.equal(sentParams.length, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('isInnerTubeLoggedOut reads both logged_in and yt_li tracking keys', () => {
  for (const key of ['logged_in', 'yt_li']) {
    assert.equal(isInnerTubeLoggedOut(tracking(key, '0')), true, `${key}=0`);
    assert.equal(isInnerTubeLoggedOut(tracking(key, '1')), false, `${key}=1`);
  }
  assert.equal(isInnerTubeLoggedOut(tracking('other', '0')), false);
});

test('getAuthState hides stored UI button labels and keeps real account names', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-yt-name-'));
  try {
    const store = new LocalDataStore(dir);
    const yt = new YouTubeMusicService(store, undefined, () => null);
    assert.equal(yt.getAuthState().accountName, undefined);

    store.updateSecrets({ ytMusicAccountName: 'Avatar menüsünü aç' });
    assert.equal(yt.getAuthState().accountName, undefined);

    store.updateSecrets({ ytMusicAccountName: 'Deniz Yılmaz' });
    assert.equal(yt.getAuthState().accountName, 'Deniz Yılmaz');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('searchSongs treats Turkish listen counts as metadata, not artist or album', async () => {
  const realFetch = globalThis.fetch;
  const column = (...texts: string[]) => ({
    musicResponsiveListItemFlexColumnRenderer: { text: { runs: texts.map((text) => ({ text })) } }
  });
  try {
    for (const count of ['12 Mn dinleme', '12 B dinleme']) {
      // Test the counter in both the album slot and the artist slot
      for (const meta of [
        ['Artist A', count],
        [count, 'Artist A']
      ]) {
        globalThis.fetch = (async () =>
          json({
            musicResponsiveListItemRenderer: {
              playlistItemData: { videoId: 'v1' },
              flexColumns: [column('Track'), column(meta[0], ' • ', meta[1], ' • ', '3:05')]
            }
          })) as typeof fetch;
        const yt = new YouTubeMusicService(undefined, undefined, () => null);
        const [track] = await yt.searchSongs('track');
        assert.equal(track.artists[0]?.name, 'Artist A', meta.join(' • '));
        assert.equal(track.albumTitle, undefined, meta.join(' • '));
      }
    }
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('SyncEngine queues a fresh pass for a source connected while a sync is in flight', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-sync-queue-'));
  try {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let spotifyPulls = 0;
    let ytPulls = 0;
    let ytConnected = false;
    const spotify = {
      getAuthState: () => ({ isConnected: true }),
      syncLikedSongs: async () => {
        spotifyPulls++;
        await gate;
        return [];
      },
      syncUserPlaylists: async () => []
    } as unknown as SpotifyService;
    const apple = { getAuthState: () => ({ isConnected: false }) } as unknown as AppleMusicService;
    const yt = {
      getAuthState: () => ({ isConnected: ytConnected }),
      syncLikedSongs: async () => {
        ytPulls++;
        return [];
      },
      syncUserPlaylists: async () => []
    } as unknown as YouTubeMusicService;
    const engine = new SyncEngine(new LocalDataStore(dir), spotify, apple, yt);

    const first = engine.syncAllConnected();
    ytConnected = true;
    const second = engine.syncAllConnected();
    const third = engine.syncAllConnected();
    assert.equal(ytPulls, 0);
    release();
    await Promise.all([first, second, third]);

    assert.equal(ytPulls, 1);
    assert.equal(spotifyPulls, 2);

    await engine.syncAllConnected();
    assert.equal(spotifyPulls, 3);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('fetchTrackByVideoId parses InnerTube player metadata and falls back to YouTube oEmbed', async () => {
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      json({
        videoDetails: {
          videoId: 'fHI8X4OXluQ',
          title: 'Blinding Lights',
          author: 'The Weeknd - Topic',
          lengthSeconds: '200',
          thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/fHI8X4OXluQ/hqdefault.jpg', width: 480 }] }
        }
      })) as typeof fetch;

    const yt = new YouTubeMusicService(undefined, undefined, () => null);
    const track = await yt.fetchTrackByVideoId('fHI8X4OXluQ');
    assert.ok(track);
    assert.equal(track.canonicalId, 'yt:fHI8X4OXluQ');
    assert.equal(track.title, 'Blinding Lights');
    assert.equal(track.artists[0]?.name, 'The Weeknd');
    assert.equal(track.durationMs, 200_000);
    assert.equal(track.isOfficialTopicChannel, true);

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/youtubei/v1/player')) {
        return new Response('err', { status: 500 });
      }
      return json({
        title: 'Starboy',
        author_name: 'The Weeknd',
        thumbnail_url: 'https://i.ytimg.com/vi/34Na4j8AVgA/hqdefault.jpg'
      });
    }) as typeof fetch;

    const viaUrl = await yt.searchSongs('https://music.youtube.com/watch?v=34Na4j8AVgA&list=RDAMVM34Na4j8AVgA');
    assert.equal(viaUrl.length, 1);
    assert.equal(viaUrl[0]?.ytVideoId, '34Na4j8AVgA');
    assert.equal(viaUrl[0]?.title, 'Starboy');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('searchSongs extracts musicCardShelfRenderer Top Result and supplements sparse filtered results', async () => {
  const realFetch = globalThis.fetch;
  const column = (...texts: string[]) => ({
    musicResponsiveListItemFlexColumnRenderer: { text: { runs: texts.map((text) => ({ text })) } }
  });
  let call = 0;
  try {
    globalThis.fetch = (async () => {
      call++;
      if (call === 1) {
        return json({
          contents: [
            {
              musicCardShelfRenderer: {
                title: { runs: [{ text: 'Top Hit' }] },
                subtitle: { runs: [{ text: 'Şarkı' }, { text: ' • ' }, { text: 'Artist X' }, { text: ' • ' }, { text: '3:15' }] },
                onTap: { watchEndpoint: { videoId: 'top1' } }
              }
            },
            {
              musicResponsiveListItemRenderer: {
                playlistItemData: { videoId: 'top1' },
                flexColumns: [column('Top Hit'), column('Artist X', ' • ', '3:15')]
              }
            }
          ]
        });
      }
      return json({
        musicResponsiveListItemRenderer: {
          playlistItemData: { videoId: 'extra2' },
          flexColumns: [column('Extra Cover'), column('Artist Y', ' • ', '4:00')]
        }
      });
    }) as typeof fetch;

    const yt = new YouTubeMusicService(undefined, undefined, () => null);
    const results = await yt.searchSongs('top hit', 5);
    assert.equal(results.length, 2);
    assert.equal(results[0]?.ytVideoId, 'top1');
    assert.equal(results[0]?.title, 'Top Hit');
    assert.equal(results[0]?.artists[0]?.name, 'Artist X');
    assert.equal(results[1]?.ytVideoId, 'extra2');
    assert.equal(results[1]?.isOfficialTopicChannel, false);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('searchSongs also returns video results after the songs, without duplicates', async () => {
  const realFetch = globalThis.fetch;
  const row = (videoId: string) => ({
    musicResponsiveListItemRenderer: {
      playlistItemData: { videoId },
      flexColumns: [videoId, 'Artist • 3:05'].map((text) => ({
        musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text }] } }
      }))
    }
  });
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const params = (JSON.parse(String(init?.body)) as { params?: string }).params ?? '';
    const ids = params.startsWith('EgWKAQIQ') ? ['s1', 'v1'] : ['s1', 's2', 's3', 's4', 's5', 's6'];
    return json({ contents: ids.map(row) });
  }) as typeof fetch;
  try {
    const yt = new YouTubeMusicService(undefined, undefined, () => null);
    const found = await yt.searchSongs('track', 6);
    assert.deepEqual(found.map((t) => t.ytVideoId), ['s1', 's2', 's3', 's4', 's5', 'v1']);
  } finally {
    globalThis.fetch = realFetch;
  }
});
