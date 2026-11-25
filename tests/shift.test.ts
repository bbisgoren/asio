import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAppleMusicUrl, parseSpotifyUrl } from '../electron/services/urlParsers';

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
