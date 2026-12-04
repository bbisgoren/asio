/**
 * Spotify Connect `player_state.timestamp` sunucu saatine göredir. Bilgisayar saati
 * kayıksa `Date.now() - timestamp` farkı doğrudan şarkı konumuna eklenir; bu yüzden
 * konum, sunucu saatine çevrilmiş "şimdi" ile hesaplanır.
 */
export interface ConnectPlayerPosition {
  timestamp?: string | number;
  position_as_of_timestamp?: string | number;
  position?: string | number;
  duration?: string | number;
  is_playing?: boolean;
  is_paused?: boolean;
}

/** `Date` başlığı saniye hassasiyetlidir; bundan küçük farklar ölçüm gürültüsü sayılır. */
const DATE_HEADER_NOISE_MS = 750;

/** Yeni gelen küme mesajındaki sunucu anından saat farkı (sunucu - yerel). */
export function offsetFromServerTimestamp(
  serverTimestampMs: string | number | undefined,
  receivedAt: number
): number | null {
  const server = Number(serverTimestampMs ?? 0);
  return Number.isFinite(server) && server > 0 ? server - receivedAt : null;
}

/** HTTP `Date` başlığından yaklaşık saat farkı (sunucu - yerel). */
export function offsetFromDateHeader(
  header: string | null | undefined,
  sentAt: number,
  receivedAt: number
): number | null {
  const parsed = header ? Date.parse(header) : NaN;
  if (!Number.isFinite(parsed)) return null;
  // Başlık saniyeye aşağı yuvarlanır; yarım saniye eklemek beklenen hatayı ortalar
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
