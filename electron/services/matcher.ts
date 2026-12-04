import { t } from '../i18n';
import type { Track, TrackMapping } from '../types';
import type { LocalDataStore } from './store';
import type { YouTubeMusicService } from './ytmusic';

const NOISE_PAREN_RE =
  /\s*[(\[]([^)\]]*(remaster|deluxe|anniversary|mono|stereo|album version|radio edit|explicit|clean|official\s*(music\s*)?video|official\s*audio|lyric\s*video|hd|4k)[^)\]]*)[)\]]/gi;
const FEAT_RE = /\s*[(\[]?(feat\.?|ft\.?|featuring)\s+[^)\]]+[)\]]?/gi;
const REMASTER_SUFFIX_RE =
  /\s*-\s*(\d{4}\s*)?(remaster(ed)?|single version|radio edit|album version).*$/gi;

const VARIANT_KEYWORDS = [
  'live',
  'acoustic',
  'remix',
  'slowed',
  'reverb',
  'sped up',
  'karaoke',
  'cover',
  'instrumental',
  'tribute',
  'nightcore'
];

export function normalizeTitle(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(NOISE_PAREN_RE, '')
    .replace(FEAT_RE, '')
    .replace(REMASTER_SUFFIX_RE, '');
  return foldAndClean(cleaned);
}

export function normalizeArtist(raw: string): string {
  const cleaned = raw.replace(/\s*-\s*topic$/i, '').replace(/vevo$/i, '');
  return foldAndClean(cleaned);
}

export function extractVariantKeywords(raw: string): Set<string> {
  const lower = raw.toLowerCase();
  return new Set(VARIANT_KEYWORDS.filter((kw) => lower.includes(kw)));
}

export function buildDeduplicationKey(
  title: string,
  primaryArtist: string,
  durationMs: number
): string {
  const bucket = Math.floor(durationMs / 3000);
  return `${normalizeTitle(title)}::${normalizeArtist(primaryArtist)}::${bucket}`;
}

function foldAndClean(input: string): string {
  return input
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function jaroWinkler(s1: string, s2: string): number {
  if (s1 === s2) return 1.0;
  if (!s1.length || !s2.length) return 0.0;

  const matchDistance = Math.max(Math.floor(Math.max(s1.length, s2.length) / 2) - 1, 0);
  const s1Matches = new Array<boolean>(s1.length).fill(false);
  const s2Matches = new Array<boolean>(s2.length).fill(false);

  let matches = 0;
  for (let i = 0; i < s1.length; i++) {
    const start = Math.max(0, i - matchDistance);
    const end = Math.min(i + matchDistance + 1, s2.length);
    for (let j = start; j < end; j++) {
      if (s2Matches[j] || s1[i] !== s2[j]) continue;
      s1Matches[i] = true;
      s2Matches[j] = true;
      matches++;
      break;
    }
  }
  if (matches === 0) return 0.0;

  let transpositions = 0;
  let k = 0;
  for (let i = 0; i < s1.length; i++) {
    if (!s1Matches[i]) continue;
    while (!s2Matches[k]) k++;
    if (s1[i] !== s2[k]) transpositions++;
    k++;
  }

  const jaro = (matches / s1.length + matches / s2.length + (matches - transpositions / 2) / matches) / 3;
  let prefix = 0;
  const maxPrefix = Math.min(4, s1.length, s2.length);
  for (let i = 0; i < maxPrefix; i++) {
    if (s1[i] === s2[i]) prefix++;
    else break;
  }

  return jaro + prefix * 0.1 * (1 - jaro);
}

export function scoreCandidate(source: Track, candidate: Track): number {
  const titleScore = jaroWinkler(normalizeTitle(source.title), normalizeTitle(candidate.title));

  const srcArtist = normalizeArtist(source.artists[0]?.name ?? '');
  const candArtist = normalizeArtist(candidate.artists[0]?.name ?? '');
  let artistScore = 0.5;
  if (srcArtist && candArtist) {
    artistScore =
      candArtist.includes(srcArtist) || srcArtist.includes(candArtist)
        ? 1.0
        : jaroWinkler(srcArtist, candArtist);
  }

  let durationScore = 0.5;
  if (source.durationMs > 0 && candidate.durationMs > 0) {
    const deltaSec = Math.abs(source.durationMs - candidate.durationMs) / 1000;
    if (deltaSec <= 3) durationScore = 1.0;
    else if (deltaSec <= 10) durationScore = 1.0 - ((deltaSec - 3) / 7) * 0.5;
    else if (deltaSec <= 25) durationScore = 0.25;
    else durationScore = 0.0;
  }

  const channelScore = candidate.isOfficialTopicChannel ? 1.0 : 0.5;

  const srcVariants = extractVariantKeywords(source.title);
  const candVariants = extractVariantKeywords(candidate.title);
  let unwantedVariant = false;
  for (const v of candVariants) {
    if (!srcVariants.has(v)) {
      unwantedVariant = true;
      break;
    }
  }
  const penalty = unwantedVariant ? 0.25 : 0.0;

  const raw =
    titleScore * 0.35 +
    artistScore * 0.3 +
    durationScore * 0.25 +
    channelScore * 0.1 -
    penalty;
  return Math.max(0, Math.min(1, raw));
}

export function deduplicateTracks(spotifyTracks: Track[], ytTracks: Track[]): Track[] {
  const merged = new Map<string, Track>();

  const keyFor = (t: Track): string =>
    t.isrc
      ? `isrc:${t.isrc.toUpperCase()}`
      : `meta:${buildDeduplicationKey(t.title, t.artists[0]?.name ?? '', t.durationMs)}`;

  for (const sp of spotifyTracks) {
    merged.set(keyFor(sp), sp);
  }

  for (const yt of ytTracks) {
    const ytTitle = normalizeTitle(yt.title);
    const ytArtist = normalizeArtist(yt.artists[0]?.name ?? '');
    let matchedKey: string | undefined;

    for (const [k, existing] of merged.entries()) {
      if (yt.isrc && k === `isrc:${yt.isrc.toUpperCase()}`) {
        matchedKey = k;
        break;
      }
      const sameTitle = normalizeTitle(existing.title) === ytTitle;
      const sameArtist = normalizeArtist(existing.artists[0]?.name ?? '') === ytArtist;
      const durationClose =
        existing.durationMs === 0 ||
        yt.durationMs === 0 ||
        Math.abs(existing.durationMs - yt.durationMs) <= 4000;
      if (sameTitle && sameArtist && durationClose) {
        matchedKey = k;
        break;
      }
    }

    if (matchedKey) {
      const existing = merged.get(matchedKey)!;
      merged.set(matchedKey, {
        ...existing,
        ytVideoId: existing.ytVideoId ?? yt.ytVideoId,
        artworkUrl: existing.artworkUrl ?? yt.artworkUrl,
        isOfficialTopicChannel: existing.isOfficialTopicChannel || yt.isOfficialTopicChannel
      });
    } else {
      merged.set(keyFor(yt), yt);
    }
  }

  return Array.from(merged.values());
}

export class MetadataMatchingEngine {
  constructor(
    private readonly ytMusic: YouTubeMusicService,
    private readonly store: LocalDataStore
  ) {}

  async resolveVideoId(track: Track): Promise<string> {
    const cacheKey = track.spotifyId ?? track.appleId ?? track.canonicalId;

    // 1. Local mapping cache hit (manual overrides always win)
    const cached = this.store.getMapping(cacheKey);
    if (cached?.isManualOverride) return cached.ytVideoId;
    if (track.ytVideoId) return track.ytVideoId;
    if (cached) return cached.ytVideoId;

    // 2. Stage 1: ISRC search
    if (track.isrc) {
      const isrcCandidates = await this.ytMusic.searchSongs(track.isrc, 5).catch(() => []);
      const bestIsrc = this.pickBest(track, isrcCandidates);
      if (bestIsrc && bestIsrc.score >= 0.65 && bestIsrc.track.ytVideoId) {
        const mapping: TrackMapping = {
          spotifyId: cacheKey,
          ytVideoId: bestIsrc.track.ytVideoId,
          confidenceScore: Math.max(bestIsrc.score, 0.9),
          isManualOverride: false,
          updatedAt: Date.now()
        };
        this.store.saveMapping(mapping);
        return mapping.ytVideoId;
      }
    }

    // 3. Stage 2: Normalized metadata search + confidence scoring
    const query = `${normalizeArtist(track.artists[0]?.name ?? '')} ${normalizeTitle(track.title)}`.trim();
    const candidates = await this.ytMusic.searchSongs(query, 10);
    const best = this.pickBest(track, candidates);
    if (!best || !best.track.ytVideoId || best.score < 0.65) {
      throw new Error(t('No reliable YouTube Music match found for "{0}".', track.title));
    }

    const mapping: TrackMapping = {
      spotifyId: cacheKey,
      ytVideoId: best.track.ytVideoId,
      confidenceScore: best.score,
      isManualOverride: false,
      updatedAt: Date.now()
    };
    this.store.saveMapping(mapping);
    return mapping.ytVideoId;
  }

  async findAlternatives(track: Track): Promise<Track[]> {
    const query = `${normalizeArtist(track.artists[0]?.name ?? '')} ${normalizeTitle(track.title)}`.trim();
    const candidates = await this.ytMusic.searchSongs(query, 8);
    return candidates.sort((a, b) => scoreCandidate(track, b) - scoreCandidate(track, a));
  }

  overrideMapping(spotifyId: string, ytVideoId: string): TrackMapping {
    const mapping: TrackMapping = {
      spotifyId,
      ytVideoId,
      confidenceScore: 1.0,
      isManualOverride: true,
      updatedAt: Date.now()
    };
    this.store.saveMapping(mapping);
    return mapping;
  }

  private pickBest(source: Track, candidates: Track[]): { track: Track; score: number } | null {
    let best: { track: Track; score: number } | null = null;
    for (const c of candidates) {
      if (!c.ytVideoId) continue;
      const score = scoreCandidate(source, c);
      if (!best || score > best.score) {
        best = { track: c, score };
      }
    }
    return best;
  }
}

/**
 * Selects the result that is actually the same song, or null if none matches.
 * The title and artist must match separately; duration and artist similarity alone must not select another song.
 */
export function pickSameSong(source: Track, candidates: Track[]): Track | null {
  const words = (value: string) => ` ${value} `;
  const sourceTitle = normalizeTitle(source.title);
  const sourceArtists = source.artists.map((a) => normalizeArtist(a.name)).filter(Boolean);
  const similar = (a: string, b: string) => jaroWinkler(a, b) >= 0.88;
  let best: { track: Track; score: number } | null = null;
  for (const candidate of candidates) {
    const title = normalizeTitle(candidate.title);
    const artists = candidate.artists.map((a) => normalizeArtist(a.name)).filter(Boolean);
    const sameIsrc = Boolean(source.isrc && candidate.isrc?.toUpperCase() === source.isrc.toUpperCase());
    // Also accept whole-word containment for "Artist - Song" video/file names.
    const titleOk =
      Boolean(title) && (similar(sourceTitle, title) || words(sourceTitle).includes(words(title)));
    const artistOk =
      sourceArtists.length === 0 ||
      artists.some(
        (c) =>
          words(sourceTitle).includes(words(c)) ||
          sourceArtists.some(
            (s) => similar(s, c) || words(s).includes(words(c)) || words(c).includes(words(s))
          )
      );
    if (!sameIsrc && !(titleOk && artistOk)) continue;
    const score = sameIsrc ? 2 : scoreCandidate(source, candidate);
    if (!best || score > best.score) best = { track: candidate, score };
  }
  return best?.track ?? null;
}
