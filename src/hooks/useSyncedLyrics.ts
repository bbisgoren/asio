import { useEffect, useState } from 'react';
import {
  getTrackVisualMeta,
  parseLrc,
  type SyncedLyricLine
} from '../data/demoContent';
import { fetchLrclibLyrics } from '../lib/lrclib';
import { useAppStore } from '../store/useAppStore';
import type { Track } from '../types/asio';

interface CachedLyrics {
  lines: SyncedLyricLine[];
  isSynced: boolean;
}

const MAX_CACHE_SIZE = 50;
const lyricsCache = new Map<string, CachedLyrics>();

function setCachedLyrics(key: string, entry: CachedLyrics): void {
  if (lyricsCache.has(key)) {
    lyricsCache.delete(key);
  } else if (lyricsCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = lyricsCache.keys().next().value;
    if (oldestKey !== undefined) lyricsCache.delete(oldestKey);
  }
  lyricsCache.set(key, entry);
}

export function useSyncedLyrics(track: Track | null): {
  lines: SyncedLyricLine[];
  isSynced: boolean;
  isLoading: boolean;
} {
  const autoFetchLyrics = useAppStore((s) => s.settings.autoFetchLyrics);
  const demoMode = useAppStore((s) => s.settings.demoMode);
  const [lines, setLines] = useState<SyncedLyricLine[]>([]);
  const [isSynced, setIsSynced] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!track) {
      setLines([]);
      setIsSynced(false);
      setIsLoading(false);
      return;
    }

    // 1. Check built-in demo visuals first
    const localPreset = getTrackVisualMeta(track).syncedLyrics;
    if (localPreset.length > 0) {
      setLines(localPreset);
      setIsSynced(true);
      setIsLoading(false);
      return;
    }

    // 2. Check in-memory LRCLIB cache
    const cacheKey = `${track.canonicalId}:${track.durationMs}`;
    const cached = lyricsCache.get(cacheKey);
    if (cached) {
      setLines(cached.lines);
      setIsSynced(cached.isSynced);
      setIsLoading(false);
      return;
    }

    if (!autoFetchLyrics || demoMode) {
      setLines([]);
      setIsSynced(false);
      setIsLoading(false);
      return;
    }

    // 3. Fetch real time-synced LRC from LRCLIB (free public API)
    let cancelled = false;
    setLines([]);
    setIsSynced(false);
    setIsLoading(true);
    const artist = track.artists[0]?.name ?? '';

    fetchLrclibLyrics({ title: track.title, artist, durationMs: track.durationMs })
      .then((data) => {
        if (cancelled) return;
        let parsed: SyncedLyricLine[] = [];
        let synced = false;
        if (data?.syncedLyrics) {
          parsed = parseLrc(data.syncedLyrics);
          synced = parsed.length > 0;
        }
        if (!synced && data?.plainLyrics) {
          parsed = data.plainLyrics
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean)
            .map((text) => ({ timeMs: 0, text }));
        }
        setCachedLyrics(cacheKey, { lines: parsed, isSynced: synced });
        setLines(parsed);
        setIsSynced(synced);
      })
      .catch(() => {
        if (!cancelled) {
          setLines([]);
          setIsSynced(false);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [track, autoFetchLyrics, demoMode]);

  return { lines, isSynced, isLoading };
}
