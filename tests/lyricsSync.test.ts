import { estimateTimeMs, MAX_DRIFT_MS } from '../src/lib/lyricTime';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  connectProgressMs,
  offsetFromDateHeader,
  offsetFromServerTimestamp
} from '../electron/services/spotifyClock';
import { findActiveLyricIndex, parseLrc } from '../src/data/demoContent';
import { fetchLrclibLyrics } from '../src/lib/lrclib';

const SERVER_NOW = Date.UTC(2026, 11, 1, 9, 0, 0);
const SKEW_MS = 2_570; // local clock is ahead of server

test('Spotify Connect position is not pushed ahead by a fast local clock', () => {
  const state = {
    timestamp: String(SERVER_NOW),
    position_as_of_timestamp: '10000',
    duration: '200000',
    is_playing: true
  };
  const localNow = SERVER_NOW + 5_000 + SKEW_MS;
  const offset = offsetFromServerTimestamp(String(SERVER_NOW), SERVER_NOW + SKEW_MS)!;
  assert.equal(offset, -SKEW_MS);
  assert.equal(connectProgressMs(state, localNow + offset), 15_000);

  // Without correction, the next line is selected too early
  const lines = parseLrc('[00:10.00] one\n[00:17.00] two');
  assert.equal(findActiveLyricIndex(lines, connectProgressMs(state, localNow)), 1);
  assert.equal(findActiveLyricIndex(lines, connectProgressMs(state, localNow + offset)), 0);
});

test('Spotify Connect position holds while paused and stays within the track', () => {
  const state = {
    timestamp: SERVER_NOW,
    position_as_of_timestamp: 10_000,
    duration: 12_000,
    is_playing: true
  };
  assert.equal(connectProgressMs({ ...state, is_paused: true }, SERVER_NOW + 5_000), 10_000);
  assert.equal(connectProgressMs(state, SERVER_NOW + 5_000), 12_000);
  assert.equal(connectProgressMs(state, SERVER_NOW - 5_000), 10_000);
});

test('clock offset samples ignore missing data and Date header rounding noise', () => {
  assert.equal(offsetFromServerTimestamp(undefined, SERVER_NOW), null);
  assert.equal(offsetFromDateHeader(null, SERVER_NOW, SERVER_NOW), null);
  const header = new Date(SERVER_NOW).toUTCString();
  assert.equal(offsetFromDateHeader(header, SERVER_NOW + 200, SERVER_NOW + 300), 0);
  assert.equal(offsetFromDateHeader(header, SERVER_NOW + 3_400, SERVER_NOW + 3_600), -3_000);
});

test('parseLrc applies the offset tag and expands repeated timestamps', () => {
  assert.deepEqual(parseLrc('[offset:-500]\n[00:10.00] a'), [{ timeMs: 10_500, text: 'a' }]);
  assert.deepEqual(parseLrc('[offset:+500]\n[00:10.00] a'), [{ timeMs: 9_500, text: 'a' }]);
  assert.deepEqual(parseLrc('[00:05.00][01:05.00] chorus\n[00:30.00] verse'), [
    { timeMs: 5_000, text: 'chorus' },
    { timeMs: 30_000, text: 'verse' },
    { timeMs: 65_000, text: 'chorus' }
  ]);
});

function fakeFetch(routes: { get?: unknown; search?: unknown }, seen: string[]) {
  return async (url: string) => {
    seen.push(url);
    const body = url.includes('/api/get?') ? routes.get : routes.search;
    return { ok: body !== undefined, json: async () => body };
  };
}

const QUERY = { title: 'Song', artist: 'Band', durationMs: 357_000 };

test('LRCLIB request carries the track duration', async () => {
  const seen: string[] = [];
  const get = { syncedLyrics: '[00:58.00] x' };
  const result = await fetchLrclibLyrics(QUERY, fakeFetch({ get }, seen));
  assert.equal(result?.syncedLyrics, get.syncedLyrics);
  assert.equal(seen.length, 1);
  assert.equal(new URL(seen[0]).searchParams.get('duration'), '357');
});

test('LRCLIB fallback picks the synced version closest in duration', async () => {
  const search = [
    { duration: 312, syncedLyrics: '[00:12.00] short edit' },
    { duration: 357, plainLyrics: 'plain only' },
    { duration: 361, syncedLyrics: '[00:59.00] album' }
  ];
  const result = await fetchLrclibLyrics(QUERY, fakeFetch({ search }, []));
  assert.equal(result?.syncedLyrics, '[00:59.00] album');
});

test('LRCLIB does not use synced timings from a clearly different length', async () => {
  const search = [{ duration: 312, syncedLyrics: '[00:12.00] short edit' }];
  const result = await fetchLrclibLyrics(QUERY, fakeFetch({ search }, []));
  assert.equal(result, null);
});

test('estimateTimeMs fills the gap between engine reports without running away', () => {
  assert.equal(estimateTimeMs(10_000, 0), 10_150);
  assert.equal(estimateTimeMs(10_000, 600), 10_750);
  assert.equal(estimateTimeMs(10_000, 60_000), 10_000 + MAX_DRIFT_MS + 150);
});
