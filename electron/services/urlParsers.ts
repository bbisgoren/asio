export function parseAppleMusicUrl(
  rawUrl: string
): { storefront: string; kind: 'playlist' | 'album'; id: string } | null {
  try {
    const u = new URL(rawUrl.trim());
    if (!u.hostname.includes('music.apple.com')) return null;
    const parts = u.pathname.split('/').filter(Boolean);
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

export function parseSpotifyUrl(rawUrl: string): { kind: 'playlist' | 'album'; id: string } | null {
  try {
    const u = new URL(rawUrl.trim());
    if (!u.hostname.includes('spotify.com')) return null;
    const parts = u.pathname.split('/').filter(Boolean);
    const kindIdx = parts.findIndex((p) => p === 'playlist' || p === 'album');
    if (kindIdx < 0 || !parts[kindIdx + 1]) return null;
    return {
      kind: parts[kindIdx] as 'playlist' | 'album',
      id: parts[kindIdx + 1]
    };
  } catch {
    return null;
  }
}
