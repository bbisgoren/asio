import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseAppleMusicUrl,
  parseSpotifyUrl,
  parseYouTubePlaylistUrl,
  parseYouTubeVideoUrl
} from '../electron/services/urlParsers';

test('parseAppleMusicUrl parses playlist and album URLs across storefronts', () => {
  const pl = parseAppleMusicUrl(
    'https://music.apple.com/tr/playlist/top-100-global/pl.d25f5d1181894928af76c85c967f8f31'
  );
  assert.deepEqual(pl, {
    storefront: 'tr',
    kind: 'playlist',
    id: 'pl.d25f5d1181894928af76c85c967f8f31'
  });

  const album = parseAppleMusicUrl('https://music.apple.com/us/album/after-hours/1499378108');
  assert.deepEqual(album, {
    storefront: 'us',
    kind: 'album',
    id: '1499378108'
  });

  assert.equal(parseAppleMusicUrl('https://open.spotify.com/playlist/123'), null);
  assert.equal(parseAppleMusicUrl('not-a-url'), null);
});

test('parseSpotifyUrl parses playlist and album URLs with query params', () => {
  const pl = parseSpotifyUrl(
    'https://open.spotify.com/playlist/37i9dQZEVXbMDoHDwVN2tF?si=abc123'
  );
  assert.deepEqual(pl, {
    kind: 'playlist',
    id: '37i9dQZEVXbMDoHDwVN2tF'
  });

  const album = parseSpotifyUrl('https://open.spotify.com/intl-tr/album/4yP0hdKOZPNshxUOjY0cZj');
  assert.deepEqual(album, {
    kind: 'album',
    id: '4yP0hdKOZPNshxUOjY0cZj'
  });

  assert.equal(parseSpotifyUrl('https://music.apple.com/tr/playlist/foo/pl.123'), null);
});

test('parseYouTubePlaylistUrl and parseYouTubeVideoUrl parse YouTube and YouTube Music URLs', () => {
  assert.deepEqual(
    parseYouTubePlaylistUrl('https://music.youtube.com/playlist?list=RDCLAK5uy_kmPRjHDECIcuVwnKsx2Ng7fyNgFKWNJFs'),
    { playlistId: 'RDCLAK5uy_kmPRjHDECIcuVwnKsx2Ng7fyNgFKWNJFs' }
  );
  assert.deepEqual(
    parseYouTubePlaylistUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=VLPL1234567890'),
    { playlistId: 'PL1234567890' }
  );
  assert.equal(parseYouTubePlaylistUrl('https://open.spotify.com/playlist/123'), null);

  assert.equal(parseYouTubeVideoUrl('https://music.youtube.com/watch?v=fHI8X4OXluQ&si=xyz'), 'fHI8X4OXluQ');
  assert.equal(parseYouTubeVideoUrl('https://youtu.be/bpOSxM0rNPM?t=12'), 'bpOSxM0rNPM');
  assert.equal(parseYouTubeVideoUrl('https://www.youtube.com/shorts/dX3k_QDnzHE'), 'dX3k_QDnzHE');
  assert.equal(parseYouTubeVideoUrl('https://www.youtube.com/live/dX3k_QDnzHE'), 'dX3k_QDnzHE');
  assert.equal(parseYouTubeVideoUrl('music.youtube.com/watch?v=fHI8X4OXluQ'), 'fHI8X4OXluQ');
  assert.equal(parseYouTubeVideoUrl('youtu.be/bpOSxM0rNPM'), 'bpOSxM0rNPM');
  assert.deepEqual(
    parseYouTubePlaylistUrl('music.youtube.com/playlist?list=PL1234567890'),
    { playlistId: 'PL1234567890' }
  );
  assert.equal(parseYouTubeVideoUrl('not-a-youtube-url'), null);
});
