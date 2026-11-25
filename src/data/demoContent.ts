import type { Track } from '../types/asio';

export interface SyncedLyricLine {
  timeMs: number;
  text: string;
}

export interface TrackVisualMeta {
  bgColor: string;
  artistBannerUrl: string;
  syncedLyrics: SyncedLyricLine[];
}

/**
 * Parses standard LRC format "[mm:ss.xx] Line text" into sorted SyncedLyricLine entries.
 */
export function parseLrc(lrc: string): SyncedLyricLine[] {
  const lines: SyncedLyricLine[] = [];
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)/;

  for (const rawLine of lrc.split(/\r?\n/)) {
    const match = regex.exec(rawLine.trim());
    if (!match) continue;
    const min = Number(match[1]);
    const sec = Number(match[2]);
    const fracRaw = match[3] ?? '0';
    const ms = Number(fracRaw.padEnd(3, '0').slice(0, 3));
    const text = match[4].trim();
    if (!text) continue;
    lines.push({ timeMs: min * 60_000 + sec * 1000 + ms, text });
  }

  return lines.sort((a, b) => a.timeMs - b.timeMs);
}

/**
 * Finds the index of the active lyric line for a given playback position in milliseconds.
 */
export function findActiveLyricIndex(lines: SyncedLyricLine[], currentTimeMs: number): number {
  if (lines.length === 0) return -1;
  let active = -1;
  for (let i = 0; i < lines.length; i++) {
    if (currentTimeMs >= lines[i].timeMs) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}

export const DEMO_TRACK_VISUALS: Record<string, TrackVisualMeta> = {
  'isrc:USUG11904206': {
    bgColor: '#230645',
    artistBannerUrl: 'https://picsum.photos/seed/asio-artist-weeknd/1600/900',
    syncedLyrics: [
      { timeMs: 0, text: 'I been tryna call' },
      { timeMs: 2500, text: "I been on my own for long enough" },
      { timeMs: 5500, text: 'Maybe you can show me how to love, maybe' },
      { timeMs: 9000, text: "I'm going through withdrawals" },
      { timeMs: 12000, text: "You don't even have to do too much" },
      { timeMs: 15000, text: 'You can turn me on with just a touch, baby' },
      { timeMs: 18500, text: 'I look around and Sin City is cold and empty' },
      { timeMs: 22000, text: 'No one is around to judge me' },
      { timeMs: 25500, text: "I said, ooh, I'm blinded by the lights" }
    ]
  },
  'isrc:GBUM71029604': {
    bgColor: '#1b2631',
    artistBannerUrl: 'https://picsum.photos/seed/asio-artist-am/1600/900',
    syncedLyrics: [
      { timeMs: 0, text: 'Have you got colour in your cheeks?' },
      { timeMs: 3500, text: "Do you ever get that fear that you can't shift the type" },
      { timeMs: 7500, text: 'That sticks around like summat in your teeth?' },
      { timeMs: 11500, text: 'Are there some aces up your sleeve?' },
      { timeMs: 15500, text: 'Have you no idea that you are in deep?' },
      { timeMs: 19500, text: "I've dreamt about you nearly every night this week" },
      { timeMs: 24000, text: 'Crawling back to you' }
    ]
  },
  'isrc:USRC17607839': {
    bgColor: '#281138',
    artistBannerUrl: 'https://picsum.photos/seed/asio-artist-m83/1600/900',
    syncedLyrics: [
      { timeMs: 0, text: 'Waiting in a car' },
      { timeMs: 3500, text: 'Waiting for a ride in the dark' },
      { timeMs: 7500, text: 'The night city grows' },
      { timeMs: 11000, text: 'Look and see her eyes, they glow' },
      { timeMs: 15500, text: 'Waiting in a car' },
      { timeMs: 19500, text: 'Waiting for a ride in the dark' },
      { timeMs: 24000, text: 'The city is my church' }
    ]
  },
  'sp:4PTG3Z6ehGkBFwjybzWkR8': {
    bgColor: '#300b23',
    artistBannerUrl: 'https://picsum.photos/seed/asio-artist-kavinsky/1600/900',
    syncedLyrics: [
      { timeMs: 0, text: "I'm giving you a nightcall to tell you how I feel" },
      { timeMs: 5000, text: "I want to drive you through the night, down the hills" },
      { timeMs: 10500, text: "I'm gonna tell you something you don't want to hear" },
      { timeMs: 16000, text: "I'm gonna show you where it's dark, but have no fear" },
      { timeMs: 22000, text: "There's something inside you, it's hard to explain" }
    ]
  },
  'isrc:TR0012024001': {
    bgColor: '#1f162c',
    artistBannerUrl: 'https://picsum.photos/seed/asio-artist-duman/1600/900',
    syncedLyrics: [
      { timeMs: 0, text: 'Ah-ah' },
      { timeMs: 2500, text: 'Ah-ah' },
      { timeMs: 5500, text: "Kaçıyorum senden, çünkü bunun bi' nedeni var" },
      { timeMs: 10500, text: 'Açıklama yok, kendine iyi bak (ah, ah-ah)' },
      { timeMs: 16000, text: 'Geceler uzun, yollar hep aynı yere çıkar' },
      { timeMs: 22000, text: 'Sorma neden, geriye tek bir melodi kalır' }
    ]
  }
};

export function getTrackVisualMeta(track: Track | null): TrackVisualMeta {
  if (!track) {
    return {
      bgColor: '#1a1228',
      artistBannerUrl: 'https://picsum.photos/seed/asio-default-artist/1600/900',
      syncedLyrics: []
    };
  }
  const preset = DEMO_TRACK_VISUALS[track.canonicalId];
  if (preset) return preset;

  // Deterministic deep rich backdrop color for any track
  const palette = ['#230645', '#172636', '#2b1228', '#112924', '#2a1a12', '#1c1b36'];
  let hash = 0;
  for (let i = 0; i < track.canonicalId.length; i++) {
    hash = (hash * 31 + track.canonicalId.charCodeAt(i)) | 0;
  }
  const bgColor = palette[Math.abs(hash) % palette.length];
  return {
    bgColor,
    artistBannerUrl: track.artworkUrl ?? 'https://picsum.photos/seed/asio-artist-fallback/1600/900',
    syncedLyrics: []
  };
}

export const HOME_MOOD_CHIPS = [
  { id: 'all', label: 'Tümü' },
  { id: 'energetic', label: 'Enerjik' },
  { id: 'night', label: 'Gece Sürüşü' },
  { id: 'focus', label: 'Odaklanma' },
  { id: 'acoustic', label: 'Akustik' }
] as const;

export type HomeMoodId = (typeof HOME_MOOD_CHIPS)[number]['id'];

export function filterTracksByMood(tracks: Track[], mood: HomeMoodId): Track[] {
  if (mood === 'all') return tracks;
  if (mood === 'energetic') {
    return tracks.filter((_, i) => i % 2 === 0);
  }
  if (mood === 'night') {
    return tracks.filter(
      (t) =>
        t.title.toLowerCase().includes('night') ||
        t.title.toLowerCase().includes('lights') ||
        t.title.toLowerCase().includes('midnight') ||
        t.title.toLowerCase().includes('resonance')
    );
  }
  if (mood === 'focus') {
    return tracks.filter((t) => Boolean(t.ytVideoId));
  }
  if (mood === 'acoustic') {
    return tracks.filter(
      (t) =>
        t.title.toLowerCase().includes('acoustic') ||
        t.title.toLowerCase().includes('wanna')
    );
  }
  return tracks;
}
