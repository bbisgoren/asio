export interface LrclibLyrics {
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

type FetchLike = (url: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/** Versions differing by more than this duration will not have matching timestamps. */
export const LYRICS_DURATION_TOLERANCE_SEC = 5;

/**
 * Requests an exact match with duration first. If synced lyrics are missing,
 * picks the synced search result whose duration is closest.
 */
export async function fetchLrclibLyrics(
  query: { title: string; artist: string; durationMs: number },
  fetchFn: FetchLike = (url) => fetch(url)
): Promise<LrclibLyrics | null> {
  const params = new URLSearchParams({ track_name: query.title, artist_name: query.artist });
  const request = async (path: string, search: URLSearchParams): Promise<unknown> => {
    const res = await fetchFn(`https://lrclib.net/api/${path}?${search.toString()}`);
    return res.ok ? res.json() : null;
  };

  const durationSec = Math.round(query.durationMs / 1000);
  if (durationSec <= 0) return (await request('get', params)) as LrclibLyrics | null;

  const exactParams = new URLSearchParams(params);
  exactParams.set('duration', String(durationSec));
  const exact = (await request('get', exactParams)) as LrclibLyrics | null;
  if (exact?.syncedLyrics) return exact;

  const results = await request('search', params);
  const distance = (item: LrclibLyrics) => Math.abs((item.duration ?? 0) - durationSec);
  const closest = (Array.isArray(results) ? (results as LrclibLyrics[]) : [])
    .filter((item) => item.syncedLyrics && distance(item) <= LYRICS_DURATION_TOLERANCE_SEC)
    .sort((a, b) => distance(a) - distance(b))[0];
  return closest ?? exact;
}
