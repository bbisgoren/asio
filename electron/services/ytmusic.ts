import crypto from 'node:crypto';
import { BrowserWindow, session } from 'electron';
import type {
  AudioQuality,
  Playlist,
  PreferredAudioCodec,
  ResolvedAudioStream,
  ShiftSourcePreview,
  Track,
  YouTubeMusicAuthState
} from '../types';
import { selectAudioFormat } from './audioQuality';
import type { LocalDataStore } from './store';
import { parseYouTubePlaylistUrl } from './urlParsers';

const YT_MUSIC_PARTITION = 'persist:asio-ytmusic';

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
  constructor(private readonly store?: LocalDataStore) {}

  getAuthState(): YouTubeMusicAuthState {
    const s = this.store?.getSecrets();
    return {
      isConnected: Boolean(s?.ytMusicCookies && s?.ytMusicSapisid),
      accountName: s?.ytMusicAccountName
    };
  }

  disconnect(): YouTubeMusicAuthState {
    this.store?.clearYouTubeMusicTokens();
    try {
      const ses = session.fromPartition(YT_MUSIC_PARTITION);
      void ses.clearStorageData({ storages: ['cookies', 'localstorage'] }).catch(() => {});
    } catch {
      // Ignore outside Electron runtime
    }
    return this.getAuthState();
  }

  async connectWithWebLogin(): Promise<YouTubeMusicAuthState> {
    const ses = session.fromPartition(YT_MUSIC_PARTITION);
    try {
      ses.setUserAgent(WEB_REMIX_PROFILE.userAgent);
    } catch {
      // ignore
    }

    return new Promise<YouTubeMusicAuthState>((resolve, reject) => {
      let settled = false;
      let checking = false;

      const loginWin = new BrowserWindow({
        width: 520,
        height: 720,
        title: 'YouTube Music ile Giriş Yap — ASIO',
        backgroundColor: '#121212',
        autoHideMenuBar: true,
        webPreferences: {
          partition: YT_MUSIC_PARTITION,
          contextIsolation: true,
          nodeIntegration: false
        }
      });

      const finish = (err: Error | null, state?: YouTubeMusicAuthState) => {
        if (settled) return;
        settled = true;
        clearInterval(pollTimer);
        if (!loginWin.isDestroyed()) loginWin.close();
        if (err) reject(err);
        else resolve(state!);
      };

      const checkCookies = async () => {
        if (settled || checking) return;
        checking = true;
        try {
          const currentUrl = !loginWin.isDestroyed() ? loginWin.webContents.getURL() : '';
          if (!currentUrl.includes('music.youtube.com')) return;

          const cookies = await ses.cookies.get({ url: 'https://music.youtube.com' });
          const sapisid =
            cookies.find((c) => c.name === 'SAPISID')?.value ??
            cookies.find((c) => c.name === '__Secure-3PAPISID')?.value;
          if (!sapisid) return;

          const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
          this.store?.updateSecrets({
            ytMusicCookies: cookieHeader,
            ytMusicSapisid: sapisid,
            ytMusicAccountName: 'YouTube Music'
          });
          finish(null, this.getAuthState());
        } catch {
          // keep polling
        } finally {
          checking = false;
        }
      };

      const pollTimer = setInterval(() => {
        void checkCookies();
      }, 1000);

      loginWin.on('closed', () => {
        if (!settled) finish(new Error('YouTube Music giriş penceresi kapatıldı.'));
      });

      void loginWin.loadURL(
        'https://accounts.google.com/ServiceLogin?ltmpl=music&service=youtube&continue=https%3A%2F%2Fmusic.youtube.com%2F',
        { userAgent: WEB_REMIX_PROFILE.userAgent }
      );
    });
  }

  private buildAuthHeaders(): Record<string, string> {
    const s = this.store?.getSecrets();
    if (!s?.ytMusicSapisid || !s?.ytMusicCookies) return {};
    const ts = Math.floor(Date.now() / 1000);
    const hash = crypto
      .createHash('sha1')
      .update(`${ts} ${s.ytMusicSapisid} https://music.youtube.com`)
      .digest('hex');
    return {
      Authorization: `SAPISIDHASH ${ts}_${hash}`,
      Cookie: s.ytMusicCookies,
      'X-Goog-AuthUser': '0',
      'X-Origin': 'https://music.youtube.com'
    };
  }

  private webRemixContext() {
    return {
      client: {
        clientName: WEB_REMIX_PROFILE.clientName,
        clientVersion: WEB_REMIX_PROFILE.clientVersion,
        hl: 'tr',
        gl: 'TR'
      }
    };
  }

  async resolveVideoId(track: Track): Promise<string | null> {
    if (track.ytVideoId) return track.ytVideoId;
    if (track.isrc) {
      const byIsrc = await this.searchSongs(track.isrc, 5).catch(() => []);
      if (byIsrc[0]?.ytVideoId) return byIsrc[0].ytVideoId;
    }
    const q = `${track.artists[0]?.name ?? ''} ${track.title}`.trim();
    if (!q) return null;
    const found = await this.searchSongs(q, 5).catch(() => []);
    return found[0]?.ytVideoId ?? null;
  }

  async likeTrack(videoId: string): Promise<void> {
    await this.postInnerTube(
      'https://music.youtube.com/youtubei/v1/like/like?prettyPrint=false',
      {
        context: this.webRemixContext(),
        target: { videoId }
      },
      WEB_REMIX_PROFILE,
      true
    );
  }

  async unlikeTrack(videoId: string): Promise<void> {
    await this.postInnerTube(
      'https://music.youtube.com/youtubei/v1/like/removelike?prettyPrint=false',
      {
        context: this.webRemixContext(),
        target: { videoId }
      },
      WEB_REMIX_PROFILE,
      true
    );
  }

  async createRemotePlaylist(
    title: string,
    description?: string,
    videoIds: string[] = []
  ): Promise<{ id: string; title: string }> {
    const cleanTitle = title.trim() || 'ASIO Listesi';
    const resp = await this.postInnerTube(
      'https://music.youtube.com/youtubei/v1/playlist/create?prettyPrint=false',
      {
        context: this.webRemixContext(),
        title: cleanTitle,
        description: description ?? '',
        privacyStatus: 'PRIVATE',
        videoIds: videoIds.slice(0, 100)
      },
      WEB_REMIX_PROFILE,
      true
    );

    const rawId = findFirstStringByKey(resp, 'playlistId');
    if (!rawId) {
      throw new Error('YouTube Music çalma listesi oluşturulamadı.');
    }

    if (videoIds.length > 100) {
      await this.addTracksToRemotePlaylistBatch(rawId, videoIds.slice(100));
    }

    const browseId = rawId.startsWith('VL') ? rawId : `VL${rawId}`;
    return { id: browseId, title: cleanTitle };
  }

  async addTrackToRemotePlaylist(remotePlaylistId: string, videoId: string): Promise<void> {
    await this.addTracksToRemotePlaylistBatch(remotePlaylistId, [videoId]);
  }

  async addTracksToRemotePlaylistBatch(
    remotePlaylistId: string,
    videoIds: string[]
  ): Promise<void> {
    const cleanId = remotePlaylistId.replace(/^VL/, '');
    for (let i = 0; i < videoIds.length; i += 50) {
      const chunk = videoIds.slice(i, i + 50);
      await this.postInnerTube(
        'https://music.youtube.com/youtubei/v1/browse/edit_playlist?prettyPrint=false',
        {
          context: this.webRemixContext(),
          playlistId: cleanId,
          actions: chunk.map((id) => ({
            action: 'ACTION_ADD_VIDEO',
            addedVideoId: id,
            dedupeOption: 'DEDUPE_OPTION_SKIP'
          }))
        },
        WEB_REMIX_PROFILE,
        true
      );
    }
  }

  async removeTrackFromRemotePlaylist(remotePlaylistId: string, videoId: string): Promise<void> {
    const browseId = remotePlaylistId.startsWith('VL')
      ? remotePlaylistId
      : `VL${remotePlaylistId}`;
    const cleanId = remotePlaylistId.replace(/^VL/, '');

    let setVideoId: string | null = null;
    try {
      const root = await this.postInnerTube(
        'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
        {
          context: this.webRemixContext(),
          browseId
        },
        WEB_REMIX_PROFILE,
        true
      );
      const items: Array<Record<string, unknown>> = [];
      collectObjectsByKey(root, 'musicResponsiveListItemRenderer', items);
      collectObjectsByKey(root, 'playlistVideoRenderer', items);
      const matched = items.find((item) => findFirstStringByKey(item, 'videoId') === videoId);
      if (matched) {
        setVideoId = findFirstStringByKey(matched, 'setVideoId');
      }
    } catch {
      // Proceed with videoId removal attempt
    }

    await this.postInnerTube(
      'https://music.youtube.com/youtubei/v1/browse/edit_playlist?prettyPrint=false',
      {
        context: this.webRemixContext(),
        playlistId: cleanId,
        actions: [
          {
            action: 'ACTION_REMOVE_VIDEO',
            removedVideoId: videoId,
            ...(setVideoId ? { setVideoId } : {})
          }
        ]
      },
      WEB_REMIX_PROFILE,
      true
    );
  }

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

  async fetchPublicPlaylistByUrl(rawUrl: string): Promise<ShiftSourcePreview> {
    const parsed = parseYouTubePlaylistUrl(rawUrl);
    if (!parsed) {
      throw new Error(
        'Geçerli bir YouTube veya YouTube Music çalma listesi linki girin (ör. https://music.youtube.com/playlist?list=...)'
      );
    }

    const browseId = parsed.playlistId.startsWith('VL') ? parsed.playlistId : `VL${parsed.playlistId}`;
    const root = await this.postInnerTube(
      'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
      {
        context: {
          client: {
            clientName: WEB_REMIX_PROFILE.clientName,
            clientVersion: WEB_REMIX_PROFILE.clientVersion,
            hl: 'tr',
            gl: 'TR'
          }
        },
        browseId
      },
      WEB_REMIX_PROFILE,
      true
    );

    const tracks = parseBrowseTracks(root);
    if (tracks.length === 0) {
      throw new Error('Bu YouTube çalma listesinde parça bulunamadı veya liste gizli.');
    }

    const title = extractPlaylistTitle(root) ?? 'YouTube Music Listesi';
    return {
      sourcePlatform: 'YOUTUBE_MUSIC',
      title,
      artworkUrl: tracks[0]?.artworkUrl,
      sourceUrl: rawUrl.trim(),
      tracks
    };
  }

  async syncLikedSongs(): Promise<Track[]> {
    if (!this.getAuthState().isConnected) return [];
    const root = await this.postInnerTube(
      'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
      {
        context: {
          client: {
            clientName: WEB_REMIX_PROFILE.clientName,
            clientVersion: WEB_REMIX_PROFILE.clientVersion,
            hl: 'tr',
            gl: 'TR'
          }
        },
        browseId: 'FEmusic_liked_videos'
      },
      WEB_REMIX_PROFILE,
      true
    );

    const tracks = parseBrowseTracks(root);
    if (tracks.length > 0) {
      this.store?.mergeFavorites(tracks);
    }
    return tracks;
  }

  async syncUserPlaylists(): Promise<Playlist[]> {
    if (!this.getAuthState().isConnected) return [];
    const root = await this.postInnerTube(
      'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
      {
        context: {
          client: {
            clientName: WEB_REMIX_PROFILE.clientName,
            clientVersion: WEB_REMIX_PROFILE.clientVersion,
            hl: 'tr',
            gl: 'TR'
          }
        },
        browseId: 'FEmusic_liked_playlists'
      },
      WEB_REMIX_PROFILE,
      true
    );

    const cards: Array<Record<string, unknown>> = [];
    collectObjectsByKey(root, 'musicTwoRowItemRenderer', cards);

    const seenBrowse = new Set<string>();
    const playlists: Playlist[] = [];

    for (const card of cards) {
      const browseId = findFirstStringByKey(card.navigationEndpoint, 'browseId');
      if (!browseId || !browseId.startsWith('VL') || browseId === 'VLLM' || seenBrowse.has(browseId)) {
        continue;
      }
      seenBrowse.add(browseId);

      const title =
        ((card.title as Record<string, unknown> | undefined)?.runs as Array<{ text?: string }> | undefined)
          ?.map((r) => r.text ?? '')
          .join('')
          .trim() || 'YouTube Music Listesi';

      try {
        const plRoot = await this.postInnerTube(
          'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
          {
            context: {
              client: {
                clientName: WEB_REMIX_PROFILE.clientName,
                clientVersion: WEB_REMIX_PROFILE.clientVersion,
                hl: 'tr',
                gl: 'TR'
              }
            },
            browseId
          },
          WEB_REMIX_PROFILE,
          true
        );
        const tracks = parseBrowseTracks(plRoot);
        if (tracks.length === 0) continue;
        playlists.push({
          id: `ytm:${browseId}`,
          title,
          artworkUrl: tracks[0]?.artworkUrl,
          source: 'YOUTUBE_MUSIC',
          remoteId: browseId,
          trackCount: tracks.length,
          tracks,
          lastSyncedAt: Date.now()
        });
      } catch {
        // skip inaccessible playlist
      }
      if (playlists.length >= 15) break;
    }

    if (playlists.length > 0) {
      this.store?.upsertPlaylists(playlists);
    }
    return playlists;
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
    profile: ClientProfile,
    useAuth = false
  ): Promise<Record<string, unknown>> {
    const authHeaders = useAuth ? this.buildAuthHeaders() : {};
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': profile.userAgent,
        'X-YouTube-Client-Name': profile.headerId,
        'X-YouTube-Client-Version': profile.clientVersion,
        Origin: 'https://music.youtube.com',
        Referer: 'https://music.youtube.com/',
        ...authHeaders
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

function extractPlaylistTitle(root: unknown): string | null {
  for (const key of ['musicResponsiveHeaderRenderer', 'musicDetailHeaderRenderer']) {
    const headers: Array<Record<string, unknown>> = [];
    collectObjectsByKey(root, key, headers);
    for (const h of headers) {
      const runs = (h.title as Record<string, unknown> | undefined)?.runs as
        | Array<{ text?: string }>
        | undefined;
      const text = (runs ?? [])
        .map((r) => r.text ?? '')
        .join('')
        .trim();
      if (text) return text;
    }
  }
  return null;
}

function parseBrowseTracks(root: unknown): Track[] {
  const fromResponsive = parseSearchTracks(root);
  if (fromResponsive.length > 0) return fromResponsive;

  const videoRenderers: Array<Record<string, unknown>> = [];
  collectObjectsByKey(root, 'playlistVideoRenderer', videoRenderers);
  const seen = new Set<string>();
  const tracks: Track[] = [];

  for (const item of videoRenderers) {
    const videoId = typeof item.videoId === 'string' ? item.videoId : null;
    if (!videoId || seen.has(videoId)) continue;
    const titleRuns = (item.title as Record<string, unknown> | undefined)?.runs as
      | Array<{ text?: string }>
      | undefined;
    const title = (titleRuns ?? [])
      .map((r) => r.text ?? '')
      .join('')
      .trim();
    if (!title) continue;

    const artistRuns = (item.shortBylineText as Record<string, unknown> | undefined)?.runs as
      | Array<{ text?: string }>
      | undefined;
    const primaryArtist = artistRuns?.[0]?.text?.trim() || 'YouTube';
    const lengthSec = Number(item.lengthSeconds ?? 0);
    const thumbList = (item.thumbnail as Record<string, unknown> | undefined)?.thumbnails as
      | Array<{ url?: string; width?: number }>
      | undefined;
    const artworkUrl = [...(thumbList ?? [])].sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.url;

    seen.add(videoId);
    tracks.push({
      canonicalId: `yt:${videoId}`,
      title,
      artists: [{ id: `yt_artist:${primaryArtist}`, name: primaryArtist }],
      durationMs: Number.isFinite(lengthSec) && lengthSec > 0 ? lengthSec * 1000 : 0,
      artworkUrl,
      ytVideoId: videoId,
      isOfficialTopicChannel: false
    });
  }
  return tracks;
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
