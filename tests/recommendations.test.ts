import assert from 'node:assert/strict';
import test from 'node:test';
import { interleaveSources, mixRecommendations } from '../src/lib/recommendations';
import type { DiscoverFeed, Track } from '../src/types/asio';

const track = (id: string): Track => ({ canonicalId: id, title: id, artists: [], durationMs: 1 });
const feed: DiscoverFeed = {
  updatedAt: 0,
  sections: [
    { id: 'sp', title: '', source: 'SPOTIFY', tracks: [track('s1'), track('old'), track('s2')] },
    { id: 'sp-discover-recent', title: '', source: 'SPOTIFY', tracks: [track('r1')] },
    { id: 'yt', title: '', source: 'YOUTUBE_MUSIC', tracks: [track('y1'), track('s1'), track('y2')] }
  ]
};

test('For you alternates connected services and leaves history out', () => {
  const ids = (spotify: boolean, youtube: boolean) =>
    mixRecommendations(feed, [track('old')], { SPOTIFY: spotify, YOUTUBE_MUSIC: youtube }).map((t) => t.canonicalId);
  assert.deepEqual(ids(true, true), ['s1', 'y1', 's2', 'y2']);
  assert.deepEqual(ids(false, true), ['y1', 's1', 'y2']);
  assert.deepEqual(ids(false, false), []);
});

test('Category results alternate between services and keep every track', () => {
  const found = [{ ...track('a'), spotifyId: 'a' }, { ...track('b'), spotifyId: 'b' }, { ...track('c'), spotifyId: 'c' }, track('y')];
  assert.deepEqual(interleaveSources(found).map((t) => t.canonicalId), ['a', 'y', 'b', 'c']);
});
