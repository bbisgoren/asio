import { pickSameSong } from '../electron/services/matcher';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deduplicateTracks,
  jaroWinkler,
  normalizeTitle,
  scoreCandidate
} from '../electron/services/matcher';
import type { Track } from '../electron/types';

test('normalizeTitle strips remaster and feat noise while preserving live/remix', () => {
  assert.equal(normalizeTitle('Bohemian Rhapsody - Remastered 2011'), 'bohemian rhapsody');
  assert.equal(normalizeTitle('Starboy (feat. Daft Punk) [Official Audio]'), 'starboy');
  assert.equal(normalizeTitle('Hotel California (Live)'), 'hotel california live');
});

test('jaroWinkler returns 1.0 for exact match and high similarity for close titles', () => {
  assert.equal(jaroWinkler('blinding lights', 'blinding lights'), 1.0);
  assert.ok(jaroWinkler('blinding lights', 'blinding light') > 0.95);
});

test('scoreCandidate strongly prefers official studio track over acoustic cover', () => {
  const source: Track = {
    canonicalId: 'sp:123',
    title: 'Bohemian Rhapsody - Remastered 2011',
    artists: [{ id: 'sp:q', name: 'Queen' }],
    durationMs: 354_000,
    spotifyId: '123'
  };

  const official: Track = {
    canonicalId: 'yt:off',
    title: 'Bohemian Rhapsody',
    artists: [{ id: 'yt:q', name: 'Queen - Topic' }],
    durationMs: 355_000,
    ytVideoId: 'off',
    isOfficialTopicChannel: true
  };

  const cover: Track = {
    canonicalId: 'yt:cov',
    title: 'Bohemian Rhapsody (Acoustic Cover)',
    artists: [{ id: 'yt:c', name: 'Random Guitarist' }],
    durationMs: 310_000,
    ytVideoId: 'cov',
    isOfficialTopicChannel: false
  };

  const officialScore = scoreCandidate(source, official);
  const coverScore = scoreCandidate(source, cover);
  assert.ok(officialScore > 0.9, `Expected officialScore > 0.9, got ${officialScore}`);
  assert.ok(officialScore > coverScore + 0.35, `Expected official (${officialScore}) >> cover (${coverScore})`);
});

test('deduplicateTracks merges Spotify metadata with YouTube Music videoId', () => {
  const sp: Track = {
    canonicalId: 'isrc:GBUM71029604',
    title: 'Do I Wanna Know? (Album Version)',
    artists: [{ id: 'sp:am', name: 'Arctic Monkeys' }],
    albumTitle: 'AM',
    durationMs: 272_000,
    artworkUrl: 'https://spotify.img/am.jpg',
    isrc: 'GBUM71029604',
    spotifyId: 'sp_am_1'
  };
  const yt: Track = {
    canonicalId: 'yt:bpOSxM0rNPM',
    title: 'Do I Wanna Know?',
    artists: [{ id: 'yt:am', name: 'Arctic Monkeys' }],
    durationMs: 273_000,
    ytVideoId: 'bpOSxM0rNPM',
    isOfficialTopicChannel: true
  };

  const merged = deduplicateTracks([sp], [yt]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].spotifyId, 'sp_am_1');
  assert.equal(merged[0].ytVideoId, 'bpOSxM0rNPM');
  assert.equal(merged[0].artworkUrl, 'https://spotify.img/am.jpg');
});

test('pickSameSong rejects a different song by the same artist', () => {
  const make = (title: string, artist: string, durationMs = 200_000) => ({
    canonicalId: title, title, artists: [{ id: artist, name: artist }], durationMs
  });
  const wanted = make('Yediverenim', 'Funda Arar');
  assert.equal(pickSameSong(wanted, [make('Yak Gel', 'Funda Arar')]), null);
  assert.equal(pickSameSong(wanted, [make('Yediverenim', 'Başka Biri')]), null);
  assert.equal(
    pickSameSong(wanted, [make('Yak Gel', 'Funda Arar'), make('Yediverenim', 'Funda Arar')])?.title,
    'Yediverenim'
  );
  const video = make('Funda Arar - Yediverenim (Official Video)', 'Funda Arar');
  assert.equal(pickSameSong(video, [make('Yediverenim', 'Funda Arar')])?.title, 'Yediverenim');
});
