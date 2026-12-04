import type { DiscoverFeed, Track } from '../types/asio';

/** Shelves a service builds from listening history; matched by title because they carry no type. */
const HISTORY_SHELF = /listen again|recently played|tekrar dinle|son çalınan|yeniden dinle/i;

/** Alternates Spotify and YouTube Music recommendations, skipping history and unconnected services. */
export function mixRecommendations(
  feed: DiscoverFeed | null,
  history: Track[],
  connected: { SPOTIFY: boolean; YOUTUBE_MUSIC: boolean },
  limit = 12
): Track[] {
  const seen = new Set(history.map((track) => track.canonicalId));
  const queues = (['SPOTIFY', 'YOUTUBE_MUSIC'] as const)
    .filter((source) => connected[source])
    .map((source) =>
      (feed?.sections ?? [])
        // The service's own "recently played" shelf is history, not a recommendation.
        .filter((section) => section.source === source && section.id !== 'sp-discover-recent' && !HISTORY_SHELF.test(section.title))
        .flatMap((section) => section.tracks)
    );
  const mixed: Track[] = [];
  for (let i = 0; mixed.length < limit && queues.some((q) => i < q.length); i++) {
    for (const queue of queues) {
      const track = queue[i];
      if (track && !seen.has(track.canonicalId) && mixed.length < limit) {
        seen.add(track.canonicalId);
        mixed.push(track);
      }
    }
  }
  return mixed;
}

/** Alternates Spotify and YouTube-only matches so neither service fills the top of a list. */
export function interleaveSources(tracks: Track[]): Track[] {
  const spotify = tracks.filter((track) => track.spotifyId);
  const others = tracks.filter((track) => !track.spotifyId);
  const mixed: Track[] = [];
  for (let i = 0; i < Math.max(spotify.length, others.length); i++) {
    if (spotify[i]) mixed.push(spotify[i]);
    if (others[i]) mixed.push(others[i]);
  }
  return mixed;
}
