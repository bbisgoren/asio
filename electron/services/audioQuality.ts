import type { AudioQuality, PreferredAudioCodec } from '../types';

export interface AudioFormatCandidate {
  url: string;
  mimeType: string;
  bitrate: number;
}

const QUALITY_TARGETS_BPS: Record<Exclude<AudioQuality, 'best'>, number> = {
  low: 64_000,
  medium: 128_000,
  high: 160_000
};

function isOpusMime(mimeType: string): boolean {
  const lower = mimeType.toLowerCase();
  return lower.includes('opus') || lower.includes('audio/webm');
}

function isAacMime(mimeType: string): boolean {
  const lower = mimeType.toLowerCase();
  return lower.includes('mp4a') || lower.includes('aac') || lower.includes('audio/mp4');
}

/**
 * Selects the best matching YouTube Music adaptive audio format based on
 * the user's audio quality and codec preferences.
 */
export function selectAudioFormat(
  formats: AudioFormatCandidate[],
  quality: AudioQuality = 'best',
  codec: PreferredAudioCodec = 'auto'
): AudioFormatCandidate | null {
  const valid = formats.filter(
    (f) => f.mimeType.startsWith('audio/') && typeof f.url === 'string' && f.url.length > 0
  );
  if (valid.length === 0) return null;

  let pool = valid;
  if (codec === 'opus') {
    const opusOnly = valid.filter((f) => isOpusMime(f.mimeType));
    if (opusOnly.length > 0) pool = opusOnly;
  } else if (codec === 'aac') {
    const aacOnly = valid.filter((f) => isAacMime(f.mimeType));
    if (aacOnly.length > 0) pool = aacOnly;
  }

  const sorted = [...pool].sort((a, b) => {
    if (quality === 'best') {
      if (codec === 'auto' && Math.abs(b.bitrate - a.bitrate) <= 20_000) {
        const aOpus = isOpusMime(a.mimeType) ? 1 : 0;
        const bOpus = isOpusMime(b.mimeType) ? 1 : 0;
        if (aOpus !== bOpus) return bOpus - aOpus;
      }
      return b.bitrate - a.bitrate;
    }

    const target = QUALITY_TARGETS_BPS[quality];
    const diffA = Math.abs(a.bitrate - target);
    const diffB = Math.abs(b.bitrate - target);
    if (Math.abs(diffA - diffB) > 10_000) {
      return diffA - diffB;
    }
    if (codec === 'auto') {
      const aOpus = isOpusMime(a.mimeType) ? 1 : 0;
      const bOpus = isOpusMime(b.mimeType) ? 1 : 0;
      if (aOpus !== bOpus) return bOpus - aOpus;
    }
    return diffA - diffB || b.bitrate - a.bitrate;
  });

  return sorted[0] ?? null;
}
