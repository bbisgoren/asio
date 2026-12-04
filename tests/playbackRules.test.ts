import { shuffleNext, shufflePrevious, type ShuffleState } from '../electron/playbackRules';
import assert from 'node:assert/strict';
import test from 'node:test';
import { effectiveTrackPin, resolveRequestedSource } from '../electron/playbackRules';
import {
  EMPTY_GUARD,
  evaluateEngineReport,
  evaluateSeek,
  PLAY_STATE_LOCK_MS,
  SEEK_LOCK_MS
} from '../src/lib/playbackGuard';

const AUTO = { autoSourceSelect: true, preferredPrimarySource: 'local' } as const;
const SPOTIFY = { autoSourceSelect: false, preferredPrimarySource: 'spotify' } as const;

test('Spotify mode is not hijacked by autoSourceSelect or a stale track preference', () => {
  const stale = { preferredSource: 'ytmusic' } as const;
  assert.equal(resolveRequestedSource(stale, SPOTIFY), 'spotify');
  assert.equal(
    resolveRequestedSource(stale, { autoSourceSelect: true, preferredPrimarySource: 'spotify' }),
    'spotify'
  );
  assert.equal(effectiveTrackPin(stale, SPOTIFY, false), undefined);
});

test('a manual global choice beats stored pins; session and auto mode pins apply', () => {
  const manualYt = { autoSourceSelect: false, preferredPrimarySource: 'ytmusic' } as const;
  assert.equal(resolveRequestedSource({ preferredSource: 'spotify' }, manualYt), 'ytmusic');
  assert.equal(resolveRequestedSource({ preferredSource: 'ytmusic' }, SPOTIFY, true), 'ytmusic');
  assert.equal(resolveRequestedSource({ preferredSource: 'local' }, AUTO), 'local');
  assert.equal(resolveRequestedSource({}, AUTO), 'auto');
  assert.equal(resolveRequestedSource(null, SPOTIFY), 'spotify');
});

test('seek guard rejects old positions until the target is reached or the lock expires', () => {
  const pending = { targetMs: 90_000, issuedAt: 1_000 };
  assert.equal(evaluateSeek(pending, 12_000, 1_500), 'stale');
  assert.equal(evaluateSeek(pending, 90_400, 1_500), 'settled');
  assert.equal(evaluateSeek(pending, 12_000, 1_000 + SEEK_LOCK_MS), 'expired');
  // Backward seek: an older (further ahead) position is also stale
  assert.equal(evaluateSeek({ targetMs: 5_000, issuedAt: 1_000 }, 90_000, 1_500), 'stale');
  assert.equal(evaluateSeek(null, 1, 1), 'none');
});

test('engine report keeps the guard while stale and clears it once settled', () => {
  const guard = { ...EMPTY_GUARD, seek: { targetMs: 0, issuedAt: 0 } };
  const stale = evaluateEngineReport(guard, { progressMs: 60_000, isPlaying: true }, 500);
  assert.equal(stale.stale, true);
  assert.equal(stale.guard, guard);

  const settled = evaluateEngineReport(guard, { progressMs: 300, isPlaying: true }, 900);
  assert.equal(settled.stale, false);
  assert.equal(settled.settledSeekMs, 0);
  assert.deepEqual(settled.guard, EMPTY_GUARD);
});

test('play state guard ignores a lagging report after pause, then trusts the engine', () => {
  const guard = { ...EMPTY_GUARD, play: { isPlaying: false, issuedAt: 0 } };
  const report = { progressMs: 10_000, isPlaying: true };
  assert.equal(evaluateEngineReport(guard, report, 400).stale, true);
  assert.equal(evaluateEngineReport(guard, report, PLAY_STATE_LOCK_MS).stale, false);
  assert.equal(
    evaluateEngineReport(guard, { ...report, isPlaying: false }, 400).settledPlaying,
    false
  );
});

test('shuffle visits every track once, honours upNext and goes back to what actually played', () => {
  const ids = ['a', 'b', 'c'];
  let state: ShuffleState = { history: [], upNext: ['c'] };
  const first = shuffleNext(ids, 0, state, false, () => 0);
  assert.equal(first.index, 2);
  const second = shuffleNext(ids, 2, first.state, false, () => 0);
  assert.equal(second.index, 1);
  const end = shuffleNext(ids, 1, second.state, false, () => 0);
  assert.equal(end.index, null);
  assert.equal(shufflePrevious(ids, second.state).index, 2);
  assert.equal(shuffleNext(ids, 1, second.state, true, () => 0).index, 0);
  state = { history: [], upNext: [] };
  assert.equal(shufflePrevious(ids, state).index, null);
});
