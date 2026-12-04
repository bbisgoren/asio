import { t } from '../i18n';
import { BrowserWindow, session } from 'electron';
import type {
  AppleMusicAuthState,
  Playlist,
  ShiftSourcePreview,
  Track
} from '../types';
import type { LocalDataStore } from './store';

const APPLE_API_BASE = 'https://api.music.apple.com/v1';
const WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

interface AppleSongRaw {
  id: string;
  attributes?: {
    name?: string;
    artistName?: string;
    albumName?: string;
    durationInMillis?: number;
    isrc?: string;
    contentRating?: string;
    artwork?: { url?: string };
    playParams?: { catalogId?: string };
  };
}

interface ApplePlaylistCatalogResponse {
  data?: Array<{
    id: string;
    attributes?: {
      name?: string;
      description?: { standard?: string; short?: string };
      artwork?: { url?: string };
    };
    relationships?: {
      tracks?: {
        data?: AppleSongRaw[];
        next?: string;
      };
    };
  }>;
}

/**
 * Apple Music API v1 service supporting:
 * 1. Free 1-click embedded music.apple.com Web Login (no $99 Developer account needed)
 * 2. Free public Apple Music playlist/album URL import (no login or token needed)
 * 3. Manual Developer Token + Music User Token fallback
 * 4. 2-way library/favorites/playlist sync & Shift destination writes
 */
export class AppleMusicService {
  private cachedPublicDevToken: { token: string; fetchedAt: number } | null = null;

  constructor(private readonly store: LocalDataStore) {}

  getAuthState(): AppleMusicAuthState {
    const s = this.store.getSecrets();
    return {
      isConnected: Boolean(s.appleDeveloperToken && s.appleMusicUserToken),
      storefront: s.appleStorefront ?? 'tr',
      hasDeveloperToken: Boolean(s.appleDeveloperToken)
    };
  }

  connect(developerToken: string, musicUserToken: string, storefront = 'tr'): AppleMusicAuthState {
    if (!developerToken.trim() || !musicUserToken.trim()) {
      throw new Error(t('Developer Token and Music User Token are required.'));
    }
    this.store.updateSecrets({
      appleDeveloperToken: developerToken.trim(),
      appleMusicUserToken: musicUserToken.trim(),
      appleStorefront: storefront.trim().toLowerCase() || 'tr'
    });
    return this.getAuthState();
  }

  disconnect(): AppleMusicAuthState {
    this.store.clearAppleMusicTokens();
    return this.getAuthState();
  }

  /**
   * Extracts Apple Music web player's public MusicKit JWT from music.apple.com.
   * Requires no Apple Developer membership and works for public catalog reads.
   */
  async getPublicWebDeveloperToken(): Promise<string> {
    if (
      this.cachedPublicDevToken &&
      Date.now() - this.cachedPublicDevToken.fetchedAt < 6 * 60 * 60 * 1000
    ) {
      return this.cachedPublicDevToken.token;
    }

    const htmlResp = await fetch('https://music.apple.com/tr/browse', {
      headers: { 'User-Agent': WEB_UA, 'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8' }
    });
    if (!htmlResp.ok) {
      throw new Error(t('Could not access the Apple Music webpage (HTTP {0}).', htmlResp.status));
    }
    const html = await htmlResp.text();

    // Look for main JS bundle (e.g. /assets/index~xxxx.js or /assets/index-xxxx.js)
    const scriptMatches = Array.from(
      html.matchAll(/<script[^>]+src="(\/assets\/[^"]+\.js)"/gi)
    ).map((m) => m[1]);

    // Prioritize index bundle first
    scriptMatches.sort((a, b) => {
      const aIdx = /index/i.test(a) ? 0 : 1;
      const bIdx = /index/i.test(b) ? 0 : 1;
      return aIdx - bIdx;
    });

    for (const relPath of scriptMatches.slice(0, 6)) {
      const jsResp = await fetch(`https://music.apple.com${relPath}`, {
        headers: { 'User-Agent': WEB_UA }
      }).catch(() => null);
      if (!jsResp?.ok) continue;
      const jsText = await jsResp.text();
      const jwtMatches =
        jsText.match(/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g) ?? [];
      for (const candidate of jwtMatches) {
        try {
          const headerJson = Buffer.from(candidate.split('.')[0], 'base64url').toString('utf8');
          if (headerJson.includes('"ES256"')) {
            this.cachedPublicDevToken = { token: candidate, fetchedAt: Date.now() };
            return candidate;
          }
        } catch {
          // ignore malformed token
        }
      }
    }

    throw new Error(t('Could not retrieve the Apple Music public web token.'));
  }

  /**
   * Opens an embedded Electron BrowserWindow to music.apple.com so the user can sign in
   * with their Apple ID without needing a $99 Apple Developer account.
   */
  async connectWithWebLogin(storefront = 'tr'): Promise<AppleMusicAuthState> {
    const partition = 'persist:asio-apple-music';
    const ses = session.fromPartition(partition);

    return new Promise<AppleMusicAuthState>((resolve, reject) => {
      let settled = false;
      let capturedDevToken: string | null = null;

      const loginWin = new BrowserWindow({
        width: 520,
        height: 700,
        title: t('Sign in to Apple Music — ASIO'),
        backgroundColor: '#121212',
        autoHideMenuBar: true,
        webPreferences: {
          partition,
          contextIsolation: true,
          nodeIntegration: false
        }
      });

      const finish = (err: Error | null, state?: AppleMusicAuthState) => {
        if (settled) return;
        settled = true;
        clearInterval(pollTimer);
        ses.webRequest.onBeforeSendHeaders(null);
        if (!loginWin.isDestroyed()) {
          loginWin.close();
        }
        if (err) reject(err);
        else resolve(state!);
      };

      // Sniff Authorization Bearer token sent by Apple Music web player
      ses.webRequest.onBeforeSendHeaders(
        { urls: ['https://*.music.apple.com/*'] },
        (details, callback) => {
          const authHeader =
            details.requestHeaders['Authorization'] ?? details.requestHeaders['authorization'];
          if (typeof authHeader === 'string' && authHeader.startsWith('Bearer eyJ')) {
            capturedDevToken = authHeader.slice('Bearer '.length).trim();
          }
          callback({ requestHeaders: details.requestHeaders });
        }
      );

      const checkCookies = async () => {
        if (settled) return;
        try {
          const cookies = await ses.cookies.get({ name: 'media-user-token' });
          const userToken = cookies.find((c) => c.value && c.value.length > 20)?.value;
          if (!userToken) return;

          const devToken = capturedDevToken ?? (await this.getPublicWebDeveloperToken());
          const state = this.connect(devToken, userToken, storefront);
          finish(null, state);
        } catch {
          // Keep polling until user finishes signing in
        }
      };

      const pollTimer = setInterval(() => {
        void checkCookies();
      }, 1200);

      loginWin.on('closed', () => {
        if (!settled) {
          finish(new Error(t('The Apple Music sign-in window was closed.')));
        }
      });

      void loginWin.loadURL(`https://music.apple.com/${storefront}/login`);
    });
  }

  private async request<T>(
    endpoint: string,
    init: RequestInit = {},
    attempt = 0,
    options?: { allowPublicToken?: boolean }
  ): Promise<T | null> {
    const s = this.store.getSecrets();
    let devToken = s.appleDeveloperToken;
    const userToken = s.appleMusicUserToken;

    if (!devToken && options?.allowPublicToken) {
      devToken = await this.getPublicWebDeveloperToken();
    }

    if (!devToken) {
      throw new Error(t('Apple Music developer token not found.'));
    }
    if (!options?.allowPublicToken && !userToken) {
      throw new Error(t('Apple Music account is not connected.'));
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${devToken}`,
      Origin: 'https://music.apple.com',
      Referer: 'https://music.apple.com/',
      'User-Agent': WEB_UA
    };
    if (userToken) {
      headers['Music-User-Token'] = userToken;
    }
    if (init.body) {
      headers['Content-Type'] = 'application/json';
    }

    const url = endpoint.startsWith('http')
      ? endpoint
      : endpoint.startsWith('/v1/')
        ? `https://api.music.apple.com${endpoint}`
        : `${APPLE_API_BASE}${endpoint}`;

    const resp = await fetch(url, {
      ...init,
      headers: {
        ...headers,
        ...(init.headers as Record<string, string> | undefined)
      }
    });

    if (resp.status === 429 && attempt < 3) {
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      return this.request<T>(endpoint, init, attempt + 1, options);
    }

    if (resp.status === 204 || resp.status === 202) {
      return null;
    }

    if (!resp.ok) {
      throw new Error(t('Apple Music API error: HTTP {0}', resp.status));
    }

    const text = await resp.text();
    return text ? (JSON.parse(text) as T) : null;
  }

  /**
   * Imports a public Apple Music playlist or album from its URL completely free
   * (no Apple Music login or paid developer account required).
   */
  async fetchPublicPlaylistByUrl(rawUrl: string): Promise<ShiftSourcePreview> {
    const parsed = parseAppleMusicUrl(rawUrl);
    if (!parsed) {
      throw new Error(
        t('Enter a valid Apple Music playlist or album link (for example, https://music.apple.com/tr/playlist/...)')
      );
    }

    const { storefront, kind, id } = parsed;
    const resource = kind === 'album' ? 'albums' : 'playlists';

    try {
      const resp = await this.request<ApplePlaylistCatalogResponse>(
        `/catalog/${storefront}/${resource}/${encodeURIComponent(id)}?include=tracks`,
        {},
        0,
        { allowPublicToken: true }
      );

      const item = resp?.data?.[0];
      if (item) {
        const tracks: Track[] = [];
        const initialTracks = item.relationships?.tracks?.data ?? [];
        for (const raw of initialTracks) {
          tracks.push(mapAppleSong(raw));
        }

        // Follow pagination up to 200 tracks
        let nextUrl = item.relationships?.tracks?.next;
        while (nextUrl && tracks.length < 200) {
          const nextResp = await this.request<{ data?: AppleSongRaw[]; next?: string }>(
            nextUrl,
            {},
            0,
            { allowPublicToken: true }
          ).catch(() => null);
          if (!nextResp?.data?.length) break;
          for (const raw of nextResp.data) {
            tracks.push(mapAppleSong(raw));
          }
          nextUrl = nextResp.next;
        }

        if (tracks.length > 0) {
          return {
            sourcePlatform: 'APPLE_MUSIC',
            title: item.attributes?.name ?? t('Apple Music Playlist'),
            description:
              item.attributes?.description?.standard ?? item.attributes?.description?.short,
            artworkUrl: formatAppleArtwork(item.attributes?.artwork?.url),
            sourceUrl: rawUrl.trim(),
            tracks
          };
        }
      }
    } catch {
      // Fall through to HTML parser fallback
    }

    // Fallback: parse serialized JSON or JSON-LD directly from the web page
    return this.fetchPublicPlaylistFromHtmlFallback(rawUrl.trim());
  }

  private async fetchPublicPlaylistFromHtmlFallback(url: string): Promise<ShiftSourcePreview> {
    const resp = await fetch(url, {
      headers: { 'User-Agent': WEB_UA, 'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8' }
    });
    if (!resp.ok) {
      throw new Error(t('Could not open the Apple Music page (HTTP {0}).', resp.status));
    }
    const html = await resp.text();

    // Try JSON-LD music playlist schema
    const ldMatches = Array.from(
      html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)
    );
    for (const m of ldMatches) {
      try {
        const data = JSON.parse(m[1]) as {
          '@type'?: string;
          name?: string;
          description?: string;
          image?: string;
          track?: Array<{
            name?: string;
            duration?: string;
            byArtist?: { name?: string } | Array<{ name?: string }>;
            inAlbum?: { name?: string };
          }>;
        };
        if (Array.isArray(data.track) && data.track.length > 0) {
          const tracks: Track[] = data.track.map((raw, idx) => {
            const artistName = Array.isArray(raw.byArtist)
              ? raw.byArtist[0]?.name ?? t('Unknown artist')
              : raw.byArtist?.name ?? t('Unknown artist');
            return {
              canonicalId: `am:url-${Date.now()}-${idx}`,
              title: raw.name ?? t('Unknown track'),
              artists: [{ id: `am:${artistName}`, name: artistName }],
              albumTitle: raw.inAlbum?.name,
              durationMs: parseIso8601Duration(raw.duration),
              artworkUrl: data.image
            };
          });
          return {
            sourcePlatform: 'APPLE_MUSIC',
            title: data.name ?? t('Apple Music Playlist'),
            description: data.description,
            artworkUrl: data.image,
            sourceUrl: url,
            tracks
          };
        }
      } catch {
        // continue checking other scripts
      }
    }

    throw new Error(
      t('Could not read the track list from this Apple Music link. Make sure the playlist is public.')
    );
  }

  async searchCatalogSongs(query: string, limit = 8): Promise<Track[]> {
    const storefront = this.store.getSecrets().appleStorefront ?? 'tr';
    const resp = await this.request<{
      results?: { songs?: { data?: AppleSongRaw[] } };
    }>(
      `/catalog/${storefront}/search?term=${encodeURIComponent(query)}&types=songs&limit=${limit}`,
      {},
      0,
      { allowPublicToken: true }
    );
    return (resp?.results?.songs?.data ?? []).map(mapAppleSong);
  }

  async lookupCatalogByIsrc(isrc: string): Promise<Track[]> {
    const storefront = this.store.getSecrets().appleStorefront ?? 'tr';
    const resp = await this.request<{ data?: AppleSongRaw[] }>(
      `/catalog/${storefront}/songs?filter[isrc]=${encodeURIComponent(isrc)}`,
      {},
      0,
      { allowPublicToken: true }
    );
    return (resp?.data ?? []).map(mapAppleSong);
  }

  async syncLibrarySongs(): Promise<Track[]> {
    const data = await this.request<{ data?: AppleSongRaw[] }>('/me/library/songs?limit=50');
    const tracks = (data?.data ?? []).map(mapAppleSong);
    this.store.mergeFavorites(tracks);
    return tracks;
  }

  async syncUserPlaylists(): Promise<Playlist[]> {
    const listResp = await this.request<{
      data?: Array<{
        id: string;
        attributes?: {
          name?: string;
          description?: { standard?: string };
          artwork?: { url?: string };
          canEdit?: boolean;
        };
      }>;
    }>('/me/library/playlists?limit=30');

    const playlists: Playlist[] = [];
    for (const item of listResp?.data ?? []) {
      const tracksResp = await this.request<{ data?: AppleSongRaw[] }>(
        `/me/library/playlists/${item.id}/tracks?limit=100`
      ).catch(() => null);

      const tracks = (tracksResp?.data ?? []).map(mapAppleSong);
      playlists.push({
        id: `am:${item.id}`,
        title: item.attributes?.name ?? t('Apple Music Playlist'),
        description: item.attributes?.description?.standard,
        artworkUrl: formatAppleArtwork(item.attributes?.artwork?.url),
        source: 'APPLE_MUSIC',
        remoteId: item.id,
        canAddTracks: item.attributes?.canEdit ?? this.store.getPlaylist(`am:${item.id}`)?.canAddTracks,
        trackCount: tracks.length,
        tracks,
        lastSyncedAt: Date.now()
      });
    }

    this.store.upsertPlaylists(playlists);
    return playlists;
  }

  async createLibraryPlaylist(
    title: string,
    description?: string,
    catalogSongIds: string[] = []
  ): Promise<{ id: string; title: string }> {
    const payload: Record<string, unknown> = {
      attributes: {
        name: title.trim() || t('ASIO Shift Playlist'),
        description: description ?? t('Transferred with ASIO Shift')
      }
    };
    if (catalogSongIds.length > 0) {
      payload.relationships = {
        tracks: {
          data: catalogSongIds.slice(0, 100).map((id) => ({ id, type: 'songs' }))
        }
      };
    }

    const resp = await this.request<{ data?: Array<{ id: string }> }>('/me/library/playlists', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    const newId = resp?.data?.[0]?.id;
    if (!newId) {
      throw new Error(t('Could not create the Apple Music playlist.'));
    }

    // Add remaining tracks in chunks of 100 if more than 100
    for (let i = 100; i < catalogSongIds.length; i += 100) {
      const chunk = catalogSongIds.slice(i, i + 100);
      await this.addTracksToPlaylistBatch(newId, chunk);
    }

    return { id: newId, title };
  }

  async addTracksToPlaylistBatch(remotePlaylistId: string, appleCatalogIds: string[]): Promise<void> {
    for (let i = 0; i < appleCatalogIds.length; i += 100) {
      const chunk = appleCatalogIds.slice(i, i + 100);
      await this.request(`/me/library/playlists/${encodeURIComponent(remotePlaylistId)}/tracks`, {
        method: 'POST',
        body: JSON.stringify({
          data: chunk.map((id) => ({ id, type: 'songs' }))
        })
      });
    }
  }

  async resolveCatalogId(track: Track): Promise<string | null> {
    if (track.appleId) return track.appleId;

    // 1. Exact ISRC catalog lookup
    if (track.isrc) {
      const byIsrc = await this.lookupCatalogByIsrc(track.isrc).catch(() => []);
      if (byIsrc[0]?.appleId) return byIsrc[0].appleId;
    }

    // 2. Catalog search fallback
    const term = `${track.artists[0]?.name ?? ''} ${track.title}`.trim();
    const found = await this.searchCatalogSongs(term, 3).catch(() => []);
    return found[0]?.appleId ?? null;
  }

  async likeTrack(appleCatalogId: string): Promise<void> {
    await this.request(`/me/library?ids[songs]=${encodeURIComponent(appleCatalogId)}`, {
      method: 'POST'
    });
    await this.request(`/me/ratings/songs/${encodeURIComponent(appleCatalogId)}`, {
      method: 'PUT',
      body: JSON.stringify({ type: 'rating', attributes: { value: 1 } })
    }).catch(() => {});
  }

  async unlikeTrack(appleCatalogId: string): Promise<void> {
    await this.request(`/me/ratings/songs/${encodeURIComponent(appleCatalogId)}`, {
      method: 'DELETE'
    });
  }

  async addTrackToPlaylist(remotePlaylistId: string, appleCatalogId: string): Promise<void> {
    await this.addTracksToPlaylistBatch(remotePlaylistId, [appleCatalogId]);
  }
}

export function parseAppleMusicUrl(
  rawUrl: string
): { storefront: string; kind: 'playlist' | 'album'; id: string } | null {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'https:' || u.hostname !== 'music.apple.com') return null;
    const parts = u.pathname.split('/').filter(Boolean);
    // Expected: /{storefront}/playlist/{slug}/{id} or /{storefront}/album/{slug}/{id}
    if (parts.length < 3) return null;
    const storefront = parts[0].length === 2 ? parts[0].toLowerCase() : 'tr';
    const kindIdx = parts.findIndex((p) => p === 'playlist' || p === 'album');
    if (kindIdx < 0) return null;
    const kind = parts[kindIdx] as 'playlist' | 'album';
    const id = parts[parts.length - 1];
    if (!id) return null;
    return { storefront, kind, id };
  } catch {
    return null;
  }
}

function parseIso8601Duration(iso?: string): number {
  if (!iso) return 0;
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/i);
  if (!m) return 0;
  const h = Number(m[1] ?? 0);
  const min = Number(m[2] ?? 0);
  const s = Number(m[3] ?? 0);
  return (h * 3600 + min * 60 + s) * 1000;
}

function formatAppleArtwork(url?: string): string | undefined {
  if (!url) return undefined;
  return url.replace('{w}', '500').replace('{h}', '500');
}

function mapAppleSong(raw: AppleSongRaw): Track {
  const attr = raw.attributes ?? {};
  const isrc = attr.isrc?.toUpperCase();
  const catalogId = attr.playParams?.catalogId ?? raw.id;
  return {
    canonicalId: isrc ? `isrc:${isrc}` : `am:${catalogId}`,
    title: attr.name ?? t('Unknown track'),
    artists: [
      { id: `am:${attr.artistName ?? 'unknown'}`, name: attr.artistName ?? t('Unknown artist') }
    ],
    albumTitle: attr.albumName,
    durationMs: attr.durationInMillis ?? 0,
    artworkUrl: formatAppleArtwork(attr.artwork?.url),
    isrc,
    isExplicit: attr.contentRating === 'explicit',
    appleId: catalogId
  };
}
