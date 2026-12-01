/**
 * Seek veya oynat/duraklat komutundan sonra motor bir süre eski durumu bildirebilir.
 * Bu kurallar, motor hedefe ulaşana ya da süre dolana kadar eski raporları yok sayar.
 */
export const SEEK_LOCK_MS = 2000;
export const PLAY_STATE_LOCK_MS = 2000;
export const SEEK_TOLERANCE_MS = 1500;

export interface PendingSeek {
  targetMs: number;
  issuedAt: number;
}

export interface PendingPlayState {
  isPlaying: boolean;
  issuedAt: number;
}

export interface PlaybackGuard {
  seek: PendingSeek | null;
  play: PendingPlayState | null;
}

export const EMPTY_GUARD: PlaybackGuard = { seek: null, play: null };

export type SeekVerdict = 'none' | 'settled' | 'stale' | 'expired';

export function evaluateSeek(
  pending: PendingSeek | null,
  reportedMs: number,
  now: number
): SeekVerdict {
  if (!pending) return 'none';
  const elapsed = Math.max(0, now - pending.issuedAt);
  // Üst sınır, hedeften sonra çalınan süreyi (en fazla 1.5x hız) da kapsar
  const reached =
    reportedMs >= pending.targetMs - SEEK_TOLERANCE_MS &&
    reportedMs <= pending.targetMs + elapsed * 1.5 + SEEK_TOLERANCE_MS;
  if (reached) return 'settled';
  return elapsed >= SEEK_LOCK_MS ? 'expired' : 'stale';
}

export interface ReportVerdict {
  /** true ise rapor eskidir; tamamı yok sayılmalı. */
  stale: boolean;
  guard: PlaybackGuard;
  /** Bu raporla doğrulanan seek hedefi. */
  settledSeekMs: number | null;
  /** Bu raporla doğrulanan oynat/duraklat durumu. */
  settledPlaying: boolean | null;
}

export function evaluateEngineReport(
  guard: PlaybackGuard,
  report: { progressMs: number; isPlaying: boolean },
  now: number
): ReportVerdict {
  const seek = evaluateSeek(guard.seek, report.progressMs, now);
  const playStale =
    guard.play !== null &&
    report.isPlaying !== guard.play.isPlaying &&
    now - guard.play.issuedAt < PLAY_STATE_LOCK_MS;

  if (seek === 'stale' || playStale) {
    return { stale: true, guard, settledSeekMs: null, settledPlaying: null };
  }
  return {
    stale: false,
    guard: EMPTY_GUARD,
    settledSeekMs: seek === 'settled' ? guard.seek!.targetMs : null,
    settledPlaying:
      guard.play && report.isPlaying === guard.play.isPlaying ? guard.play.isPlaying : null
  };
}
