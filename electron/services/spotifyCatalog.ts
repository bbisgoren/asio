import type {
  AlbumPageData,
  ArtistPageData,
  ArtistSummary,
  CatalogAlbumSummary,
  CatalogArtistSummary,
  CatalogPlaylistSummary,
  CatalogSearchResult,
  Track
} from '../types';

/**
 * Spotify web oynatıcısının pathfinder yanıtlarını (sanatçı, albüm, katalog araması)
 * ASIO tiplerine çevirir. Spotify alanları zaman zaman değiştirdiği için her alan isteğe bağlı
 * okunur; eksik kayıtlar atlanır, sayfa bütünüyle bozulmaz.
 */

/** Spotify kimlikleri 22 karakterlik base62 dizgisidir. */
export function isSpotifyId(value: string | undefined): value is string {
  return typeof value === 'string' && /^[0-9A-Za-z]{22}$/.test(value);
}

/** `sp:<id>` biçimindeki ASIO sanatçı kimliğinden Spotify kimliğini çıkarır. */
export function spotifyIdFromAsioId(asioId: string | undefined): string | null {
  const id = asioId?.startsWith('sp:') ? asioId.slice(3) : undefined;
  return isSpotifyId(id) ? id : null;
}

function idFromUri(uri: unknown, kind: string): string | null {
  if (typeof uri !== 'string') return null;
  const prefix = `spotify:${kind}:`;
  const id = uri.startsWith(prefix) ? uri.slice(prefix.length) : null;
  return isSpotifyId(id ?? undefined) ? id : null;
}

type Source = { url?: string; width?: number | null; maxWidth?: number | null };

/** En büyük görsel (liste kapakları 300 px, sanatçı görselleri 640 px gelir). */
function bestImage(sources: unknown): string | undefined {
  if (!Array.isArray(sources)) return undefined;
  const sorted = [...(sources as Source[])]
    .filter((s) => typeof s?.url === 'string')
    .sort((a, b) => (b.width ?? b.maxWidth ?? 0) - (a.width ?? a.maxWidth ?? 0));
  return sorted[0]?.url;
}

type Raw = Record<string, any>;

function mapArtists(items: unknown): ArtistSummary[] {
  const list = Array.isArray(items) ? (items as Raw[]) : [];
  const artists = list
    .map((a) => {
      const name = a?.profile?.name ?? a?.name;
      if (typeof name !== 'string' || !name) return null;
      const id = idFromUri(a?.uri, 'artist');
      return { id: id ? `sp:${id}` : `sp:${name}`, name };
    })
    .filter((a): a is ArtistSummary => a !== null);
  return artists.length > 0 ? artists : [{ id: 'sp:unknown', name: 'Bilinmeyen Sanatçı' }];
}

/** Pathfinder parça verisini Track'e çevirir; albüm bilgisi parça içinde yoksa `album` kullanılır. */
export function mapCatalogTrack(
  raw: Raw | undefined,
  album?: { id?: string; title?: string; artworkUrl?: string }
): Track | null {
  const id = idFromUri(raw?.uri, 'track') ?? (isSpotifyId(raw?.id) ? raw!.id : null);
  if (!id || typeof raw?.name !== 'string') return null;
  const albumId = idFromUri(raw.albumOfTrack?.uri, 'album') ?? album?.id;
  return {
    canonicalId: `sp:${id}`,
    title: raw.name,
    artists: mapArtists(raw.artists?.items),
    albumTitle: raw.albumOfTrack?.name ?? album?.title,
    durationMs: Number(raw.duration?.totalMilliseconds ?? raw.trackDuration?.totalMilliseconds ?? 0),
    artworkUrl: bestImage(raw.albumOfTrack?.coverArt?.sources) ?? album?.artworkUrl,
    isExplicit: raw.contentRating?.label === 'EXPLICIT',
    spotifyId: id,
    ...(albumId ? { spotifyAlbumId: albumId } : {})
  };
}

function mapAlbumSummary(raw: Raw | undefined): CatalogAlbumSummary | null {
  const id = idFromUri(raw?.uri, 'album') ?? (isSpotifyId(raw?.id) ? raw!.id : null);
  if (!id || typeof raw?.name !== 'string') return null;
  const artistNames = Array.isArray(raw.artists?.items)
    ? (raw.artists.items as Raw[])
        .map((a) => a?.profile?.name)
        .filter(Boolean)
        .join(', ')
    : undefined;
  const year = Number(raw.date?.year ?? String(raw.date?.isoString ?? '').slice(0, 4));
  return {
    id,
    title: raw.name,
    ...(artistNames ? { artistNames } : {}),
    ...(Number.isFinite(year) && year > 0 ? { year } : {}),
    ...(typeof raw.type === 'string' ? { type: raw.type } : {}),
    artworkUrl: bestImage(raw.coverArt?.sources)
  };
}

function mapArtistSummary(raw: Raw | undefined): CatalogArtistSummary | null {
  const id = idFromUri(raw?.uri, 'artist') ?? (isSpotifyId(raw?.id) ? raw!.id : null);
  const name = raw?.profile?.name;
  if (!id || typeof name !== 'string') return null;
  return { id, name, imageUrl: bestImage(raw?.visuals?.avatarImage?.sources) };
}

function mapPlaylistSummary(raw: Raw | undefined): CatalogPlaylistSummary | null {
  const id = idFromUri(raw?.uri, 'playlist');
  if (!id || typeof raw?.name !== 'string') return null;
  const images = Array.isArray(raw.images?.items) ? (raw.images.items as Raw[]) : [];
  return {
    id,
    title: raw.name,
    ownerName: raw.ownerV2?.data?.name ?? raw.owner?.name,
    artworkUrl: bestImage(images[0]?.sources)
  };
}

function compact<T>(values: Array<T | null>): T[] {
  return values.filter((v): v is T => v !== null);
}

/** Sanatçı diskografisinde her öğe `releases.items[0]` içinde gelir. */
function releases(group: Raw | undefined): CatalogAlbumSummary[] {
  const items = Array.isArray(group?.items) ? (group!.items as Raw[]) : [];
  return compact(items.map((item) => mapAlbumSummary(item?.releases?.items?.[0] ?? item)));
}

export function parseArtistOverview(response: unknown, artistId: string): ArtistPageData | null {
  const artist = (response as Raw)?.data?.artistUnion as Raw | undefined;
  const name = artist?.profile?.name;
  if (!artist || typeof name !== 'string') return null;
  const discography = artist.discography as Raw | undefined;
  const topItems = Array.isArray(discography?.topTracks?.items) ? (discography!.topTracks.items as Raw[]) : [];
  const albums = releases(discography?.albums);
  return {
    id: artistId,
    name,
    imageUrl: bestImage(artist.visuals?.avatarImage?.sources),
    ...(typeof artist.stats?.followers === 'number' ? { followers: artist.stats.followers } : {}),
    ...(typeof artist.stats?.monthlyListeners === 'number'
      ? { monthlyListeners: artist.stats.monthlyListeners }
      : {}),
    isFollowing: artist.saved === true,
    topTracks: compact(topItems.map((item) => mapCatalogTrack(item?.track))),
    // Albüm listesi boşsa popüler çıkışlar gösterilir
    albums: albums.length > 0 ? albums : releases(discography?.popularReleasesAlbums),
    singles: releases(discography?.singles),
    related: compact(
      ((artist.relatedContent?.relatedArtists?.items as Raw[] | undefined) ?? []).map(mapArtistSummary)
    )
  };
}

export function parseAlbum(response: unknown, albumId: string): AlbumPageData | null {
  const album = (response as Raw)?.data?.albumUnion as Raw | undefined;
  if (!album || typeof album.name !== 'string') return null;
  const artworkUrl = bestImage(album.coverArt?.sources);
  const year = Number(album.date?.year ?? String(album.date?.isoString ?? '').slice(0, 4));
  const items = Array.isArray(album.tracksV2?.items) ? (album.tracksV2.items as Raw[]) : [];
  return {
    id: albumId,
    title: album.name,
    artists: mapArtists(album.artists?.items),
    artworkUrl,
    ...(Number.isFinite(year) && year > 0 ? { year } : {}),
    ...(typeof album.label === 'string' ? { label: album.label } : {}),
    ...(typeof album.type === 'string' ? { type: album.type } : {}),
    isSaved: album.saved === true,
    tracks: compact(
      items.map((item) => mapCatalogTrack(item?.track, { id: albumId, title: album.name, artworkUrl }))
    )
  };
}

/** Tek parça yanıtı: sanatçılar `firstArtist` + `otherArtists` içinde gelir. */
export function parseTrackUnion(response: unknown): Track | null {
  const raw = (response as Raw)?.data?.trackUnion as Raw | undefined;
  if (!raw) return null;
  const artists = [...(raw.firstArtist?.items ?? []), ...(raw.otherArtists?.items ?? [])];
  return mapCatalogTrack({ ...raw, artists: { items: artists.length ? artists : raw.artists?.items } });
}

/** Katalog aramasında öğeler `items[].data` (bazı sürümlerde `items[].item.data`) içinde gelir. */
function searchItems(group: Raw | undefined): Raw[] {
  const items = Array.isArray(group?.items) ? (group!.items as Raw[]) : [];
  return items.map((item) => item?.data ?? item?.item?.data ?? item).filter(Boolean);
}

/** `libraryV3` yanıtından kaydedilen albümler ve takip edilen sanatçılar. */
export function parseSavedLibrary(response: unknown): {
  albums: CatalogAlbumSummary[];
  artists: CatalogArtistSummary[];
} {
  const items = (response as Raw)?.data?.me?.libraryV3?.items;
  const entries = (Array.isArray(items) ? (items as Raw[]) : []).map((entry) => {
    const wrapper = entry?.item;
    return { ...(wrapper?.data ?? {}), uri: wrapper?._uri ?? wrapper?.data?.uri } as Raw;
  });
  return {
    albums: compact(entries.filter((e) => e.__typename === 'Album').map(mapAlbumSummary)),
    artists: compact(entries.filter((e) => e.__typename === 'Artist').map(mapArtistSummary))
  };
}

export function parseCatalogSearch(response: unknown): CatalogSearchResult {
  const search = (response as Raw)?.data?.searchV2 as Raw | undefined;
  return {
    albums: compact(searchItems(search?.albumsV2 ?? search?.albums).map(mapAlbumSummary)),
    artists: compact(searchItems(search?.artists).map(mapArtistSummary)),
    playlists: compact(searchItems(search?.playlists).map(mapPlaylistSummary))
  };
}
