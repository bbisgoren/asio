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
 * Generates an offline-ready SVG gradient artwork or wide banner as a data URI.
 * Eliminates external `picsum.photos` network dependency in Demo Mode and fallbacks.
 */
export function createArtworkDataUri(
  label: string,
  c1: string,
  c2: string,
  accent: string,
  wide = false
): string {
  const w = wide ? 1600 : 480;
  const h = wide ? 900 : 480;
  const safe = label
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>
      <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="100%" stop-color="${c2}"/>
      </linearGradient>
      <radialGradient id="r" cx="72%" cy="28%" r="60%">
        <stop offset="0%" stop-color="${accent}" stop-opacity="0.55"/>
        <stop offset="100%" stop-color="${c2}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${w}" height="${h}" fill="url(#g)"/>
    <rect width="${w}" height="${h}" fill="url(#r)"/>
    <circle cx="${Math.round(w * 0.24)}" cy="${Math.round(h * 0.78)}" r="${Math.round(h * 0.42)}" fill="#ffffff" fill-opacity="0.05"/>
    ${
      wide
        ? ''
        : `<text x="40" y="428" fill="#ffffff" fill-opacity="0.86" font-family="Inter,Segoe UI,sans-serif" font-size="30" font-weight="700" letter-spacing="-0.03em">${safe}</text>`
    }
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * Parses standard LRC format "[mm:ss.xx] Line text" into sorted SyncedLyricLine entries.
 */
export function parseLrc(lrc: string): SyncedLyricLine[] {
  const lines: SyncedLyricLine[] = [];
  const stamp = /^\s*\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/;
  // LRC standard: positive offset shows lyrics earlier
  const offsetMs = Number(/^\s*\[offset:\s*([+-]?\d+)\s*\]/im.exec(lrc)?.[1] ?? 0);

  for (const rawLine of lrc.split(/\r?\n/)) {
    // A single line can carry multiple timestamps (repeated chorus)
    let rest = rawLine.trim();
    const times: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = stamp.exec(rest))) {
      const ms = Number((match[3] ?? '0').padEnd(3, '0'));
      times.push(Number(match[1]) * 60_000 + Number(match[2]) * 1000 + ms);
      rest = rest.slice(match[0].length);
    }
    const text = rest.trim();
    if (!text) continue;
    for (const time of times) lines.push({ timeMs: Math.max(0, time - offsetMs), text });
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

/**
 * Royalty-free original sample lyrics used exclusively in Demo Mode.
 * Live playback fetches real synchronized lyrics on demand from LRCLIB.
 */
export const DEMO_TRACK_VISUALS: Record<string, TrackVisualMeta> = {
  'demo:neon-horizon': {
    bgColor: '#230645',
    artistBannerUrl: createArtworkDataUri('North Signal', '#1c0b3b', '#09090b', '#ff7a59', true),
    syncedLyrics: [
      { timeMs: 0, text: 'Lights streaming through the night refract across the glass' },
      { timeMs: 3500, text: 'A familiar frequency arrives from distant stations' },
      { timeMs: 7500, text: 'As the hum of the city slowly fades behind' },
      { timeMs: 11500, text: 'A new rhythm begins at every intersection' },
      { timeMs: 16000, text: 'An amber glow along the horizon line' },
      { timeMs: 20500, text: 'A quiet journey lasting until dawn' },
      { timeMs: 25000, text: 'The final chord blending with the wind' }
    ]
  },
  'demo:velvet-rain': {
    bgColor: '#1b2631',
    artistBannerUrl: createArtworkDataUri('Blue Wave', '#0f2027', '#131822', '#38bdf8', true),
    syncedLyrics: [
      { timeMs: 0, text: 'The sky reflected on wet sidewalks after rain' },
      { timeMs: 4000, text: 'Our footsteps meet in the very same tempo' },
      { timeMs: 8500, text: 'Unspoken sentences melt into the music' },
      { timeMs: 13500, text: 'A cool breeze stretching from one shore to the next' },
      { timeMs: 18500, text: 'Time slows down, only the melody remains' },
      { timeMs: 23500, text: 'A clear voice hidden behind the clouds' }
    ]
  },
  'demo:solar-echo': {
    bgColor: '#281138',
    artistBannerUrl: createArtworkDataUri('Aether', '#2b1038', '#0d0d12', '#c084fc', true),
    syncedLyrics: [
      { timeMs: 0, text: 'Drifting past the quiet satellites' },
      { timeMs: 4000, text: 'Silver waves across an open sky' },
      { timeMs: 8500, text: 'Every signal turns into a chord' },
      { timeMs: 13000, text: 'Holding steady through the midnight tide' },
      { timeMs: 18000, text: 'Echoes fading into warm horizon light' },
      { timeMs: 23000, text: 'Carry on until the morning shines' }
    ]
  },
  'demo:midnight-tram': {
    bgColor: '#300b23',
    artistBannerUrl: createArtworkDataUri('Southwind', '#331024', '#09090b', '#fb7185', true),
    syncedLyrics: [
      { timeMs: 0, text: 'As the last tram passes down the empty street' },
      { timeMs: 4500, text: 'The hum of the rails whispers an old song' },
      { timeMs: 9500, text: 'A yellow streetlight waiting at the corner' },
      { timeMs: 15000, text: 'A warm bassline begins in my headphones' },
      { timeMs: 21000, text: 'Keeping pace with my footsteps heading home' }
    ]
  },
  'demo:local-aurora': {
    bgColor: '#112924',
    artistBannerUrl: createArtworkDataUri('Atlas Ensemble', '#0d2922', '#09090b', '#34d399', true),
    syncedLyrics: [
      { timeMs: 0, text: 'The first piano note echoing through the timber hall' },
      { timeMs: 5000, text: 'A breath of space tucked inside lossless tones' },
      { timeMs: 10500, text: 'Silence deepens as the strings begin to rise' },
      { timeMs: 16500, text: 'Every detail present right inside the room' },
      { timeMs: 22500, text: 'A warm harmony lingering on the final bar' }
    ]
  }
};

export function getTrackVisualMeta(track: Track | null): TrackVisualMeta {
  if (!track) {
    return {
      bgColor: '#1a1228',
      artistBannerUrl: createArtworkDataUri('ASIO', '#1a1228', '#09090b', '#ff7a59', true),
      syncedLyrics: []
    };
  }
  const preset = DEMO_TRACK_VISUALS[track.canonicalId];
  if (preset) return preset;

  const palette: Array<[string, string]> = [
    ['#230645', '#ff7a59'],
    ['#172636', '#38bdf8'],
    ['#2b1228', '#f472b6'],
    ['#112924', '#34d399'],
    ['#2a1a12', '#fb923c'],
    ['#1c1b36', '#a78bfa']
  ];
  let hash = 0;
  for (let i = 0; i < track.canonicalId.length; i++) {
    hash = (hash * 31 + track.canonicalId.charCodeAt(i)) | 0;
  }
  const [bgColor, accent] = palette[Math.abs(hash) % palette.length];
  const artistName = track.artists[0]?.name ?? track.title;
  return {
    bgColor,
    artistBannerUrl:
      track.artworkUrl ?? createArtworkDataUri(artistName, bgColor, '#09090b', accent, true),
    syncedLyrics: []
  };
}
