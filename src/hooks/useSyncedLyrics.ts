import { useEffect, useState } from 'react';
import {
  getTrackVisualMeta,
  parseLrc,
  type SyncedLyricLine
} from '../data/demoContent';
import { useAppStore } from '../store/useAppStore';
import type { Track } from '../types/asio';

const lyricsCache = new Map<string, SyncedLyricLine[]>();

export function useSyncedLyrics(track: Track | null): {
  lines: SyncedLyricLine[];
  isLoading: boolean;
} {
  const autoFetchLyrics = useAppStore((s) => s.settings.autoFetchLyrics);
  const demoMode = useAppStore((s) => s.settings.demoMode);
  const [lines, setLines] = useState<SyncedLyricLine[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!track) {
      setLines([]);
      setIsLoading(false);
      return;
    }

    // 1. Check built-in demo visuals first
    const localPreset = getTrackVisualMeta(track).syncedLyrics;
    if (localPreset.length > 0) {
      setLines(localPreset);
      setIsLoading(false);
      return;
    }

    // 2. Check in-memory LRCLIB cache
    const cached = lyricsCache.get(track.canonicalId);
    if (cached) {
      setLines(cached);
      setIsLoading(false);
      return;
    }

    if (!autoFetchLyrics || demoMode) {
      setLines([]);
      setIsLoading(false);
      return;
    }

    // 3. Fetch real time-synced LRC from LRCLIB (free public API)
    let cancelled = false;
    setIsLoading(true);
    const artist = track.artists[0]?.name ?? '';
    const params = new URLSearchParams({
      track_name: track.title,
      artist_name: artist
    });

    fetch(`https://lrclib.net/api/get?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { syncedLyrics?: string; plainLyrics?: string } | null) => {
        if (cancelled) return;
        let parsed: SyncedLyricLine[] = [];
        if (data?.syncedLyrics) {
          parsed = parseLrc(data.syncedLyrics);
        } else if (data?.plainLyrics) {
          // Fallback: distribute plain lines evenly across track duration
          const rawLines = data.plainLyrics
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);
          const total = track.durationMs > 0 ? track.durationMs : rawLines.length * 3500;
          const step = rawLines.length > 0 ? Math.floor(total / rawLines.length) : 3500;
          parsed = rawLines.map((text, idx) => ({ timeMs: idx * step, text }));
        }
        lyricsCache.set(track.canonicalId, parsed);
        setLines(parsed);
      })
      .catch(() => {
        if (!cancelled) setLines([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [track, autoFetchLyrics]);

  return { lines, isLoading };
}
