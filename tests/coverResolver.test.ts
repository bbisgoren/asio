import assert from 'node:assert/strict';
import test from 'node:test';
import { CoverResolver, pickAlbumArt, songQuery } from '../electron/services/coverResolver';
import type { Track } from '../electron/types';

const track = (title: string, artist: string, artworkUrl: string): Track => ({
  canonicalId: title,
  title,
  artists: [{ id: artist, name: artist }],
  durationMs: 1,
  artworkUrl
});
const video = track('Simge - Yalnızca Sitem (Official Video) | Kral Müzik', 'Kral Müzik', 'https://i.ytimg.com/vi/x/hq720.jpg');

test('Album art is taken only from a song that matches the video title and artist', () => {
  assert.equal(songQuery(video), 'Simge - Yalnızca Sitem');
  const wrongArtist = track('Yalnızca Sitem', 'Sezen Aksu', 'https://yt3.googleusercontent.com/wrong');
  const wrongTitle = track('Öpücem', 'Simge', 'https://yt3.googleusercontent.com/other');
  const right = track('Yalnızca Sitem', 'Simge', 'https://yt3.googleusercontent.com/right');
  assert.equal(pickAlbumArt(video, [wrongArtist, wrongTitle]), undefined);
  assert.equal(pickAlbumArt(video, [wrongArtist, right]), right.artworkUrl);
});

test('Resolver replaces video frames, leaves album art alone and searches once per song', async () => {
  let searches = 0;
  const resolver = new CoverResolver(async () => {
    searches++;
    return [track('Yalnızca Sitem', 'Simge', 'https://yt3.googleusercontent.com/right')];
  });
  const album = track('Other', 'A', 'https://i.scdn.co/image/a');
  const first = await resolver.withAlbumArt([video, album]);
  await resolver.withAlbumArt([video]);
  assert.deepEqual(first.map((t) => t.artworkUrl), ['https://yt3.googleusercontent.com/right', album.artworkUrl]);
  assert.equal(searches, 1);
});
