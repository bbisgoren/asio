export function parseAppleMusicUrl(
  rawUrl: string
): { storefront: string; kind: 'playlist' | 'album'; id: string } | null {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'https:' || u.hostname !== 'music.apple.com') return null;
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

const YOUTUBE_HOST_PREFIX_RE = /^(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)(?:\/|$)/i;

function normalizeHttpUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed) && YOUTUBE_HOST_PREFIX_RE.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export function parseYouTubePlaylistUrl(rawUrl: string): { playlistId: string } | null {
  try {
    const u = new URL(normalizeHttpUrl(rawUrl));
    const host = u.hostname.toLowerCase();
    if (!host.includes('youtube.com') && !host.includes('youtu.be')) return null;
    const list = u.searchParams.get('list')?.trim();
    if (!list) return null;
    const playlistId = list.startsWith('VL') && list.length > 4 ? list.slice(2) : list;
    return playlistId ? { playlistId } : null;
  } catch {
    return null;
  }
}

export function parseYouTubeVideoUrl(rawUrl: string): string | null {
  try {
    const u = new URL(normalizeHttpUrl(rawUrl));
    const host = u.hostname.toLowerCase();
    if (host === 'youtu.be' || host.endsWith('.youtu.be')) {
      const id = u.pathname.split('/').filter(Boolean)[0];
      return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (!host.includes('youtube.com')) return null;
    const v = u.searchParams.get('v')?.trim();
    if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
    const parts = u.pathname.split('/').filter(Boolean);
    if (
      (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') &&
      parts[1] &&
      /^[A-Za-z0-9_-]{11}$/.test(parts[1])
    ) {
      return parts[1];
    }
    return null;
  } catch {
    return null;
  }
}
