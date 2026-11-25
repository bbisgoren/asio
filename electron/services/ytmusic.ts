import type { AudioQuality, PreferredAudioCodec, ResolvedAudioStream, Track } from '../types';
import { selectAudioFormat } from './audioQuality';

interface ClientProfile {
  clientName: string;
  clientVersion: string;
  userAgent: string;
  headerId: string;
  extraClient?: Record<string, unknown>;
}

const WEB_REMIX_PROFILE: ClientProfile = {
  clientName: 'WEB_REMIX',
  clientVersion: '1.20250101.01.00',
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  headerId: '67'
};

const PLAYER_PROFILES: ClientProfile[] = [
  {
    clientName: 'IOS',
    clientVersion: '20.10.4',
    userAgent: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
    headerId: '5',
    extraClient: {
      deviceMake: 'Apple',
      deviceModel: 'iPhone16,2',
      osName: 'iPhone',
      osVersion: '18.3.2.22D82'
    }
  },
  {
    clientName: 'ANDROID_VR',
    clientVersion: '1.60.19',
    userAgent:
      'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    headerId: '28',
    extraClient: {
      deviceMake: 'Oculus',
      deviceModel: 'Quest 3',
      osName: 'Android',
      osVersion: '12L',
      androidSdkVersion: 32
    }
  },
  {
    clientName: 'IOS_MUSIC',
    clientVersion: '7.29.1',
    userAgent: 'com.google.ios.youtubemusic/7.29.1 (iPhone16,2; U; CPU iOS 18_1 like Mac OS X)',
    headerId: '26'
  }
];

export class YouTubeMusicService {
  async searchSongs(query: string, limit = 20): Promise<Track[]> {
    const payload = {
      context: {
        client: {
          clientName: WEB_REMIX_PROFILE.clientName,
          clientVersion: WEB_REMIX_PROFILE.clientVersion,
          hl: 'en',
          gl: 'US'
        }
      },
      query,
      // "Songs" filter parameter on YouTube Music
      params: 'EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D'
    };

    const root = await this.postInnerTube(
      'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
      payload,
      WEB_REMIX_PROFILE
    );

    return parseSearchTracks(root).slice(0, limit);
  }

  async resolveAudioStream(
    videoId: string,
    quality: AudioQuality = 'best',
    codec: PreferredAudioCodec = 'auto'
  ): Promise<ResolvedAudioStream> {
    let lastErr: unknown;

    for (const profile of PLAYER_PROFILES) {
      try {
        const payload = {
          context: {
            client: {
              clientName: profile.clientName,
              clientVersion: profile.clientVersion,
              hl: 'en',
              gl: 'US',
              ...(profile.extraClient ?? {})
            }
          },
          videoId,
          contentCheckOk: true,
          racyCheckOk: true
        };

        const root = await this.postInnerTube(
          'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
          payload,
          profile
        );

        const stream = extractBestAudioFormat(videoId, root, quality, codec);
        if (stream) return stream;
      } catch (err) {
        lastErr = err;
      }
    }

    throw new Error(
      `YouTube Music ses akışı çözümlenemedi (${videoId}): ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`
    );
  }

  private async postInnerTube(
    url: string,
    payload: Record<string, unknown>,
    profile: ClientProfile
  ): Promise<Record<string, unknown>> {
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': profile.userAgent,
        'X-YouTube-Client-Name': profile.headerId,
        'X-YouTube-Client-Version': profile.clientVersion,
        Origin: 'https://music.youtube.com',
        Referer: 'https://music.youtube.com/'
      },
      body: JSON.stringify(payload)
    });

    if (!resp.ok) {
      throw new Error(`InnerTube HTTP ${resp.status}`);
    }
    return (await resp.json()) as Record<string, unknown>;
  }
}

function extractBestAudioFormat(
  videoId: string,
  root: Record<string, unknown>,
  quality: AudioQuality,
  codec: PreferredAudioCodec
): ResolvedAudioStream | null {
  const streamingData = root.streamingData as Record<string, unknown> | undefined;
  if (!streamingData) return null;

  const expiresInSec = Number(streamingData.expiresInSeconds ?? 21_600);
  const formats = (streamingData.adaptiveFormats as Array<Record<string, unknown>> | undefined) ?? [];

  const candidates = formats
    .filter((f) => typeof f.url === 'string' && f.url.length > 0)
    .map((f) => ({
      url: String(f.url),
      mimeType: String(f.mimeType ?? ''),
      bitrate: Number(f.bitrate ?? 128_000)
    }));

  const best = selectAudioFormat(candidates, quality, codec);
  if (!best) return null;

  return {
    videoId,
    streamUrl: best.url,
    mimeType: best.mimeType.split(';')[0] || 'audio/webm',
    bitrateBps: best.bitrate,
    expiresAtMs: Date.now() + expiresInSec * 1000
  };
}

function parseSearchTracks(root: unknown): Track[] {
  const renderers: Array<Record<string, unknown>> = [];
  collectObjectsByKey(root, 'musicResponsiveListItemRenderer', renderers);

  const seen = new Set<string>();
  const tracks: Track[] = [];

  for (const item of renderers) {
    const videoId = findFirstStringByKey(item, 'videoId');
    if (!videoId || seen.has(videoId)) continue;

    const flexColumns = item.flexColumns as Array<Record<string, unknown>> | undefined;
    if (!flexColumns || flexColumns.length === 0) continue;

    const title = extractRunsText(flexColumns[0]);
    if (!title) continue;

    const subtitleRuns = extractRunsList(flexColumns[1]);
    const durationMs =
      subtitleRuns
        .map(parseDurationMs)
        .filter((d): d is number => d !== null)
        .pop() ?? 0;

    const metaParts = subtitleRuns.filter(
      (r) =>
        r !== '•' &&
        r !== ' • ' &&
        r.toLowerCase() !== 'song' &&
        parseDurationMs(r) === null &&
        !r.toLowerCase().includes('plays')
    );

    const primaryArtist = metaParts[0] ?? 'Bilinmeyen Sanatçı';
    const albumTitle = metaParts[1];

    const thumbList = (
      ((item.thumbnail as Record<string, unknown> | undefined)
        ?.musicThumbnailRenderer as Record<string, unknown> | undefined)
        ?.thumbnail as Record<string, unknown> | undefined
    )?.thumbnails as Array<{ url?: string; width?: number }> | undefined;

    const bestThumb = [...(thumbList ?? [])]
      .sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]
      ?.url?.replace(/=w\d+-h\d+/, '=w512-h512');

    seen.add(videoId);
    tracks.push({
      canonicalId: `yt:${videoId}`,
      title,
      artists: [{ id: `yt_artist:${primaryArtist}`, name: primaryArtist }],
      albumTitle,
      durationMs,
      artworkUrl: bestThumb,
      ytVideoId: videoId,
      isOfficialTopicChannel: true
    });
  }

  return tracks;
}

function extractRunsText(flexColumn: Record<string, unknown> | undefined): string {
  return extractRunsList(flexColumn).join('').trim();
}

function extractRunsList(flexColumn: Record<string, unknown> | undefined): string[] {
  const runs = (
    (flexColumn?.musicResponsiveListItemFlexColumnRenderer as Record<string, unknown> | undefined)
      ?.text as Record<string, unknown> | undefined
  )?.runs as Array<{ text?: string }> | undefined;

  return (runs ?? []).map((r) => (r.text ?? '').trim()).filter(Boolean);
}

function parseDurationMs(text: string): number | null {
  const parts = text.split(':');
  if (parts.length < 2 || parts.length > 3) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;
  const sec =
    nums.length === 2 ? nums[0] * 60 + nums[1] : nums[0] * 3600 + nums[1] * 60 + nums[2];
  return sec * 1000;
}

function collectObjectsByKey(
  node: unknown,
  key: string,
  out: Array<Record<string, unknown>>
): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectObjectsByKey(item, key, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  for (const [k, v] of Object.entries(obj)) {
    if (k === key && v && typeof v === 'object' && !Array.isArray(v)) {
      out.push(v as Record<string, unknown>);
    } else {
      collectObjectsByKey(v, key, out);
    }
  }
}

function findFirstStringByKey(node: unknown, key: string): string | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findFirstStringByKey(item, key);
      if (found) return found;
    }
    return null;
  }
  const obj = node as Record<string, unknown>;
  if (typeof obj[key] === 'string' && obj[key]) return obj[key] as string;
  for (const v of Object.values(obj)) {
    const found = findFirstStringByKey(v, key);
    if (found) return found;
  }
  return null;
}
