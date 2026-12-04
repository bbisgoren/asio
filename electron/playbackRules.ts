import type { AppSettings, PlaybackSource, Track } from './types';

/**
 * Source selection rules shared by the UI and Electron.
 *
 * 1. An explicit selection for a song in this session (file attachment, YouTube version) takes precedence.
 * 2. If the global selection was made manually (Spotify or autoplay off), it takes precedence;
 *    an old per-song preference cannot change the user's source.
 * 3. A saved per-song preference applies only in automatic mode.
 */
type SourceSettings = Pick<AppSettings, 'autoSourceSelect' | 'preferredPrimarySource'>;

export function isAutoSourceMode(settings: SourceSettings): boolean {
  // "Try another source if unavailable" does not switch the source to automatic when Spotify is selected.
  return settings.autoSourceSelect && settings.preferredPrimarySource !== 'spotify';
}

/** A per-song preference that can override the global selection (undefined if absent). */
export function effectiveTrackPin(
  track: Pick<Track, 'preferredSource'>,
  settings: SourceSettings,
  pinnedThisSession: boolean
): PlaybackSource | undefined {
  return pinnedThisSession || isAutoSourceMode(settings) ? track.preferredSource : undefined;
}

export function resolveRequestedSource(
  track: Pick<Track, 'preferredSource'> | null,
  settings: SourceSettings,
  pinnedThisSession = false
): PlaybackSource | 'auto' {
  const pin = track ? effectiveTrackPin(track, settings, pinnedThisSession) : undefined;
  if (pin) return pin;
  return isAutoSourceMode(settings) ? 'auto' : settings.preferredPrimarySource;
}

export interface ShuffleState {
  /** Tracks played and left behind in this round (most recently played at the end). */
  history: string[];
  /** Tracks queued with "Play next" (the first item is next). */
  upNext: string[];
}

/** Index of the next track in shuffle mode; null if the round is over and repeat is off. */
export function shuffleNext(
  ids: string[],
  currentIndex: number,
  state: ShuffleState,
  repeatAll: boolean,
  random: () => number = Math.random
): { index: number | null; state: ShuffleState } {
  const current = ids[currentIndex];
  let history = current === undefined ? state.history : [...state.history, current];
  const upNext = [...state.upNext];
  while (upNext.length > 0) {
    const index = ids.indexOf(upNext.shift()!);
    if (index >= 0) return { index, state: { history, upNext } };
  }
  const others = ids.map((_, i) => i).filter((i) => i !== currentIndex);
  let candidates = others.filter((i) => !history.includes(ids[i]));
  if (candidates.length === 0) {
    if (!repeatAll) return { index: null, state: { history: state.history, upNext } };
    history = current === undefined ? [] : [current];
    candidates = others.length > 0 ? others : [currentIndex];
  }
  return { index: candidates[Math.floor(random() * candidates.length)], state: { history, upNext } };
}

/** "Previous" in shuffle mode: index of the last track played, or null if unavailable. */
export function shufflePrevious(
  ids: string[],
  state: ShuffleState
): { index: number | null; state: ShuffleState } {
  const history = [...state.history];
  while (history.length > 0) {
    const index = ids.indexOf(history.pop()!);
    if (index >= 0) return { index, state: { ...state, history } };
  }
  return { index: null, state: { ...state, history } };
}
