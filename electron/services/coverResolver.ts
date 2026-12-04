import type { Track } from '../types';
import { normalizeArtist, normalizeTitle } from './matcher';

/** A YouTube video frame (16:9), used when a song has no album art of its own. */
export function isVideoArt(url: string | undefined): boolean {
  return Boolean(url?.startsWith('https://i.ytimg.com/vi/'));
}

/** Video titles carry channel names and "(Official Video)" noise that spoil a song search. */
export function songQuery(track: Track): string {
  const title = track.title
    .split('|')[0]
    .replace(/[([{][^)\]}]*[)\]}]/g, ' ')
    .replace(/\b(official|music|video|klip|clip|lyrics?|audio)\b/giu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return title.includes(' - ') ? title : `${track.artists[0]?.name ?? ''} ${title}`.trim();
}

const contains = (haystack: string, needle: string) => needle.length > 1 && ` ${haystack} `.includes(` ${needle} `);

/** Only a candidate whose title and artist both appear in the video's title or channel is trusted. */
export function pickAlbumArt(video: Track, candidates: Track[]): string | undefined {
  const haystack = normalizeArtist(`${video.title} ${video.artists.map((a) => a.name).join(' ')}`);
  return candidates.find(
    (c) =>
      c.artworkUrl &&
      !isVideoArt(c.artworkUrl) &&
      contains(haystack, normalizeTitle(c.title)) &&
      contains(haystack, normalizeArtist(c.artists[0]?.name ?? ''))
  )?.artworkUrl;
}

export class CoverResolver {
  /** canonicalId -> album art, or null when nothing trustworthy was found. */
  private readonly found = new Map<string, string | null>();

  constructor(private readonly searchSongs: (query: string) => Promise<Track[]>) {}

  private async resolve(track: Track): Promise<void> {
    if (this.found.has(track.canonicalId)) return;
    try {
      this.found.set(track.canonicalId, pickAlbumArt(track, await this.searchSongs(songQuery(track))) ?? null);
    } catch {
      // Offline or rate limited: try again the next time the song is shown.
    }
  }

  private apply(track: Track): Track {
    const art = isVideoArt(track.artworkUrl) ? this.found.get(track.canonicalId) : undefined;
    return art ? { ...track, artworkUrl: art } : track;
  }

  /** Replaces video frames with album art; lookups still running after `waitMs` count next time. */
  async withAlbumArt(tracks: Track[], waitMs = 3000): Promise<Track[]> {
    const pending = tracks.filter((t) => isVideoArt(t.artworkUrl) && !this.found.has(t.canonicalId));
    let next = 0;
    const worker = async () => {
      while (next < pending.length) await this.resolve(pending[next++]);
    };
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      Promise.all([worker(), worker(), worker(), worker()]),
      new Promise<void>((done) => {
        timer = setTimeout(done, waitMs);
      })
    ]);
    clearTimeout(timer);
    return tracks.map((t) => this.apply(t));
  }
}
