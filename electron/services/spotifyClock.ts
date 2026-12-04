/**
 * Spotify Connect `player_state.timestamp` uses server time. If the local clock is
 * skewed, the `Date.now() - timestamp` delta is added directly to the track position,
 * so position is calculated using "now" converted to server time.
 */
export interface ConnectPlayerPosition {
  timestamp?: string | number;
  position_as_of_timestamp?: string | number;
  position?: string | number;
  duration?: string | number;
  is_playing?: boolean;
  is_paused?: boolean;
}

/** The `Date` header has second-level precision; smaller differences are treated as measurement noise. */
const DATE_HEADER_NOISE_MS = 750;

/** Clock offset (server - local) from the server timestamp in an incoming cluster message. */
export function offsetFromServerTimestamp(
  serverTimestampMs: string | number | undefined,
  receivedAt: number
): number | null {
  const server = Number(serverTimestampMs ?? 0);
  return Number.isFinite(server) && server > 0 ? server - receivedAt : null;
}

/** Approximate clock offset (server - local) from an HTTP `Date` header. */
export function offsetFromDateHeader(
  header: string | null | undefined,
  sentAt: number,
  receivedAt: number
): number | null {
  const parsed = header ? Date.parse(header) : NaN;
  if (!Number.isFinite(parsed)) return null;
  // The header is rounded down to the second; adding half a second centers the expected error
  const offset = Math.round(parsed + 500 - (sentAt + receivedAt) / 2);
  return Math.abs(offset) < DATE_HEADER_NOISE_MS ? 0 : offset;
}

export function connectProgressMs(state: ConnectPlayerPosition, serverNow: number): number {
  const base = Number(state.position_as_of_timestamp ?? state.position ?? 0);
  const ts = Number(state.timestamp ?? 0);
  const duration = Number(state.duration ?? 0);
  const playing = Boolean(state.is_playing && !state.is_paused);
  const progress = base + (playing && ts > 0 ? Math.max(0, serverNow - ts) : 0);
  return duration > 0 ? Math.min(duration, progress) : progress;
}
