import { useEffect, useRef, useState } from 'react';
import { estimateTimeMs } from '../lib/lyricTime';
import { useAppStore } from '../store/useAppStore';

const TICK_MS = 100;

/**
 * Spotify and YouTube Music report position once per second; to keep lyric highlights responsive,
 * the position between reports is estimated. The timer runs only while playing and `enabled`.
 */
export function useLiveTimeMs(enabled: boolean): number {
  const reportedMs = useAppStore((s) => s.currentTimeMs);
  const isPlaying = useAppStore((s) => s.isPlaying && !s.isBuffering);
  const reportedAt = useRef({ ms: reportedMs, at: performance.now() });
  if (reportedAt.current.ms !== reportedMs) {
    reportedAt.current = { ms: reportedMs, at: performance.now() };
  }
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!enabled || !isPlaying) return;
    // Avoid jumping forward from an old timestamp when resuming from pause
    reportedAt.current = { ms: reportedAt.current.ms, at: performance.now() };
    const timer = setInterval(() => setTick((n) => n + 1), TICK_MS);
    return () => clearInterval(timer);
  }, [enabled, isPlaying]);

  if (!enabled || !isPlaying) return reportedMs;
  return estimateTimeMs(reportedMs, performance.now() - reportedAt.current.at);
}
