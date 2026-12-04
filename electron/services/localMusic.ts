import { t } from '../i18n';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Track } from '../types';

export const SUPPORTED_AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.flac',
  '.m4a',
  '.mp4',
  '.aac',
  '.wav',
  '.ogg',
  '.opus',
  '.webm'
]);

const MIME_BY_EXT: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.webm': 'audio/webm'
};

export interface ExtractedArtwork {
  mimeType: string;
  data: Buffer;
}

interface ParsedAudioMeta {
  title?: string;
  artist?: string;
  album?: string;
  isrc?: string;
  durationMs?: number;
  sampleRate?: number;
  bitDepth?: number;
  bitrateKbps?: number;
  hasArtwork?: boolean;
}

export function getAudioMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

export function isSupportedAudioFile(filePath: string): boolean {
  return SUPPORTED_AUDIO_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

export function canonicalIdForLocalPath(filePath: string): string {
  const normalized = process.platform === 'win32' ? filePath.toLowerCase() : filePath;
  const hash = crypto.createHash('sha1').update(normalized).digest('hex').slice(0, 16);
  return `local:${hash}`;
}

export function formatLocalQualityLabel(track: Track): string {
  const fmt = (track.localFormat ?? path.extname(track.localPath ?? '').slice(1)).toUpperCase() || 'SES';
  if ((fmt === 'FLAC' || fmt === 'WAV') && track.localBitDepth && track.localSampleRate) {
    const khz = Number((track.localSampleRate / 1000).toFixed(1));
    return `${fmt} ${track.localBitDepth}/${khz} kHz`;
  }
  if (track.localBitrateKbps && track.localBitrateKbps > 0) {
    return `${fmt} · ${track.localBitrateKbps} kbps`;
  }
  return fmt;
}

export function parseFilenameMetadata(filePath: string): { title: string; artist?: string } {
  const fileName = filePath.split(/[/\\]/).pop() ?? filePath;
  const base = path.basename(fileName, path.extname(fileName)).trim();
  // Strip leading track numbers like "01 - ", "01. ", "1_ "
  const withoutTrackNo = base.replace(/^\d{1,3}\s*[-._)]\s*/, '').trim();
  const dashParts = withoutTrackNo.split(/\s+[-–—]\s+/);
  if (dashParts.length >= 2) {
    const artist = dashParts[0].trim();
    const title = dashParts.slice(1).join(' - ').trim();
    if (artist && title) return { artist, title };
  }
  return { title: withoutTrackNo || base || t('Unknown song') };
}

export function scanAudioFile(filePath: string): Track | null {
  try {
    const resolved = path.resolve(filePath);
    if (!isSupportedAudioFile(resolved) || !fs.existsSync(resolved)) return null;
    const stat = fs.statSync(resolved);
    if (!stat.isFile() || stat.size === 0) return null;

    const ext = path.extname(resolved).toLowerCase();
    const format = ext.slice(1).toUpperCase();
    const fallback = parseFilenameMetadata(resolved);
    const parsed = readAudioMetadataSafe(resolved, ext, stat.size);

    const title = (parsed.title?.trim() || fallback.title).trim();
    const artistName = (parsed.artist?.trim() || fallback.artist || t('Unknown artist')).trim();
    const artists = artistName
      .split(/\s*(?:;|\/|, feat\.?|\bfeat\.?|\bft\.?)\s*/i)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((name) => ({ id: `local_artist:${name.toLowerCase()}`, name }));

    const durationMs = parsed.durationMs && parsed.durationMs > 0 ? Math.round(parsed.durationMs) : 0;
    const bitrateKbps =
      parsed.bitrateKbps && parsed.bitrateKbps > 0
        ? Math.round(parsed.bitrateKbps)
        : durationMs > 0
          ? Math.round((stat.size * 8) / durationMs)
          : undefined;

    return {
      canonicalId: canonicalIdForLocalPath(resolved),
      title,
      artists: artists.length > 0 ? artists : [{ id: 'local_artist:unknown', name: t('Unknown artist') }],
      albumTitle: parsed.album?.trim() || path.basename(path.dirname(resolved)),
      durationMs,
      isrc: parsed.isrc?.trim() || undefined,
      localPath: resolved,
      localFormat: format,
      localSampleRate: parsed.sampleRate,
      localBitDepth: parsed.bitDepth,
      localBitrateKbps: bitrateKbps,
      localFileSize: stat.size,
      hasLocalArtwork: Boolean(parsed.hasArtwork)
    };
  } catch {
    return null;
  }
}

export function scanAudioFolder(folderPath: string, maxFiles = 5000): Track[] {
  const tracks: Track[] = [];
  const root = path.resolve(folderPath);
  if (!fs.existsSync(root)) return tracks;

  const stack: string[] = [root];
  while (stack.length > 0 && tracks.length < maxFiles) {
    const current = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }

    // Sort deterministically
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile() && isSupportedAudioFile(full)) {
        const track = scanAudioFile(full);
        if (track) {
          tracks.push(track);
          if (tracks.length >= maxFiles) break;
        }
      }
    }
  }
  return tracks;
}

export function extractLocalArtwork(filePath: string): ExtractedArtwork | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.mp3') return extractMp3Artwork(filePath);
    if (ext === '.flac') return extractFlacArtwork(filePath);
    if (ext === '.m4a' || ext === '.mp4') return extractMp4Artwork(filePath);
    return null;
  } catch {
    return null;
  }
}

// ============================================================================
// Binary Header Parsers (Zero External Dependencies)
// ============================================================================

function readChunk(fd: number, offset: number, length: number): Buffer {
  const buf = Buffer.allocUnsafe(length);
  const bytesRead = fs.readSync(fd, buf, 0, length, offset);
  return bytesRead < length ? buf.subarray(0, bytesRead) : buf;
}

function readAudioMetadataSafe(filePath: string, ext: string, fileSize: number): ParsedAudioMeta {
  const fd = fs.openSync(filePath, 'r');
  try {
    if (ext === '.flac') return parseFlac(fd, fileSize);
    if (ext === '.wav') return parseWav(fd, fileSize);
    if (ext === '.mp3') return parseMp3(fd, fileSize);
    if (ext === '.m4a' || ext === '.mp4') return parseMp4(fd, fileSize);
    if (ext === '.ogg' || ext === '.opus') return parseOgg(fd, fileSize);
    return {};
  } catch {
    return {};
  } finally {
    fs.closeSync(fd);
  }
}

// --- FLAC ---

function parseFlac(fd: number, fileSize: number): ParsedAudioMeta {
  const magic = readChunk(fd, 0, 4);
  if (magic.toString('ascii') !== 'fLaC') return {};

  const meta: ParsedAudioMeta = {};
  let pos = 4;
  let isLast = false;

  while (!isLast && pos + 4 <= fileSize) {
    const hdr = readChunk(fd, pos, 4);
    if (hdr.length < 4) break;
    isLast = (hdr[0] & 0x80) !== 0;
    const blockType = hdr[0] & 0x7f;
    const blockLen = (hdr[1] << 16) | (hdr[2] << 8) | hdr[3];
    pos += 4;

    if (blockType === 0 && blockLen >= 34) {
      // STREAMINFO
      const info = readChunk(fd, pos, 34);
      if (info.length >= 34) {
        const sampleRate = (info[10] << 12) | (info[11] << 4) | (info[12] >> 4);
        const bitDepth = (((info[12] & 0x01) << 4) | (info[13] >> 4)) + 1;
        const totalSamplesHi = info[13] & 0x0f;
        const totalSamplesLo = info.readUInt32BE(14);
        const totalSamples = totalSamplesHi * 0x1_0000_0000 + totalSamplesLo;
        if (sampleRate > 0) {
          meta.sampleRate = sampleRate;
          meta.bitDepth = bitDepth;
          if (totalSamples > 0) {
            meta.durationMs = (totalSamples / sampleRate) * 1000;
            meta.bitrateKbps = Math.round((fileSize * 8) / meta.durationMs);
          }
        }
      }
    } else if (blockType === 4 && blockLen > 0 && blockLen <= 512_000) {
      // VORBIS_COMMENT
      const block = readChunk(fd, pos, blockLen);
      applyVorbisComments(block, meta);
    } else if (blockType === 6 && blockLen > 32) {
      meta.hasArtwork = true;
    }

    pos += blockLen;
  }

  return meta;
}

function extractFlacArtwork(filePath: string): ExtractedArtwork | null {
  const fd = fs.openSync(filePath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    if (readChunk(fd, 0, 4).toString('ascii') !== 'fLaC') return null;
    let pos = 4;
    let isLast = false;
    while (!isLast && pos + 4 <= stat.size) {
      const hdr = readChunk(fd, pos, 4);
      if (hdr.length < 4) break;
      isLast = (hdr[0] & 0x80) !== 0;
      const blockType = hdr[0] & 0x7f;
      const blockLen = (hdr[1] << 16) | (hdr[2] << 8) | hdr[3];
      pos += 4;
      if (blockType === 6 && blockLen > 32 && blockLen <= 8_000_000) {
        const pic = readChunk(fd, pos, blockLen);
        let p = 4; // skip picture type
        if (p + 4 > pic.length) return null;
        const mimeLen = pic.readUInt32BE(p);
        p += 4;
        const mimeType = pic.subarray(p, p + mimeLen).toString('ascii') || 'image/jpeg';
        p += mimeLen;
        if (p + 4 > pic.length) return null;
        const descLen = pic.readUInt32BE(p);
        p += 4 + descLen + 16; // skip width, height, depth, colors
        if (p + 4 > pic.length) return null;
        const dataLen = pic.readUInt32BE(p);
        p += 4;
        if (dataLen > 0 && p + dataLen <= pic.length) {
          return { mimeType, data: Buffer.from(pic.subarray(p, p + dataLen)) };
        }
      }
      pos += blockLen;
    }
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

function applyVorbisComments(buf: Buffer, meta: ParsedAudioMeta): void {
  if (buf.length < 8) return;
  let offset = 0;
  const vendorLen = buf.readUInt32LE(offset);
  offset += 4 + vendorLen;
  if (offset + 4 > buf.length) return;
  const count = Math.min(buf.readUInt32LE(offset), 200);
  offset += 4;

  for (let i = 0; i < count && offset + 4 <= buf.length; i++) {
    const len = buf.readUInt32LE(offset);
    offset += 4;
    if (offset + len > buf.length) break;
    const entry = buf.subarray(offset, offset + len).toString('utf8');
    offset += len;
    const eq = entry.indexOf('=');
    if (eq <= 0) continue;
    const key = entry.slice(0, eq).toUpperCase();
    const val = entry.slice(eq + 1).trim();
    if (!val) continue;
    if (key === 'TITLE' && !meta.title) meta.title = val;
    else if ((key === 'ARTIST' || key === 'ALBUMARTIST') && !meta.artist) meta.artist = val;
    else if (key === 'ALBUM' && !meta.album) meta.album = val;
    else if (key === 'ISRC' && !meta.isrc) meta.isrc = val;
  }
}

// --- WAV ---

function parseWav(fd: number, fileSize: number): ParsedAudioMeta {
  const hdr = readChunk(fd, 0, 12);
  if (hdr.length < 12 || hdr.subarray(0, 4).toString('ascii') !== 'RIFF' || hdr.subarray(8, 12).toString('ascii') !== 'WAVE') {
    return {};
  }

  const meta: ParsedAudioMeta = {};
  let byteRate = 0;
  let dataSize = 0;
  let pos = 12;

  while (pos + 8 <= fileSize) {
    const ch = readChunk(fd, pos, 8);
    if (ch.length < 8) break;
    const id = ch.subarray(0, 4).toString('ascii');
    const size = ch.readUInt32LE(4);
    pos += 8;

    if (id === 'fmt ' && size >= 16) {
      const fmt = readChunk(fd, pos, Math.min(size, 40));
      if (fmt.length >= 16) {
        meta.sampleRate = fmt.readUInt32LE(4);
        byteRate = fmt.readUInt32LE(8);
        meta.bitDepth = fmt.readUInt16LE(14);
        if (byteRate > 0) meta.bitrateKbps = Math.round((byteRate * 8) / 1000);
      }
    } else if (id === 'data') {
      dataSize = size;
    } else if (id === 'LIST' && size > 4 && size <= 65_536) {
      const listBuf = readChunk(fd, pos, size);
      if (listBuf.subarray(0, 4).toString('ascii') === 'INFO') {
        let lp = 4;
        while (lp + 8 <= listBuf.length) {
          const subId = listBuf.subarray(lp, lp + 4).toString('ascii');
          const subLen = listBuf.readUInt32LE(lp + 4);
          lp += 8;
          if (lp + subLen > listBuf.length) break;
          const val = listBuf
            .subarray(lp, lp + subLen)
            .toString('utf8')
            .replace(/\0+$/g, '')
            .trim();
          if (subId === 'INAM' && val) meta.title = val;
          else if (subId === 'IART' && val) meta.artist = val;
          else if (subId === 'IPRD' && val) meta.album = val;
          lp += subLen + (subLen % 2);
        }
      }
    }

    pos += size + (size % 2);
  }

  if (byteRate > 0 && dataSize > 0) {
    meta.durationMs = (dataSize / byteRate) * 1000;
  }
  return meta;
}

// --- MP3 (ID3v2 + ID3v1 + MPEG Frame / Xing) ---

const MPEG_BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const MPEG_BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const MPEG_SAMPLE_RATES: Record<number, number[]> = {
  3: [44100, 48000, 32000], // MPEG 1
  2: [22050, 24000, 16000], // MPEG 2
  0: [11025, 12000, 8000] // MPEG 2.5
};

function synchsafeToInt(b: Buffer, offset: number): number {
  return ((b[offset] & 0x7f) << 21) | ((b[offset + 1] & 0x7f) << 14) | ((b[offset + 2] & 0x7f) << 7) | (b[offset + 3] & 0x7f);
}

function decodeId3Text(buf: Buffer): string {
  if (buf.length === 0) return '';
  const enc = buf[0];
  const body = buf.subarray(1);
  let str = '';
  if (enc === 0) {
    str = body.toString('latin1');
  } else if (enc === 1) {
    if (body.length >= 2 && body[0] === 0xfe && body[1] === 0xff) {
      const swapped = Buffer.from(body.subarray(2));
      for (let i = 0; i + 1 < swapped.length; i += 2) {
        const tmp = swapped[i];
        swapped[i] = swapped[i + 1];
        swapped[i + 1] = tmp;
      }
      str = swapped.toString('utf16le');
    } else {
      const start = body.length >= 2 && body[0] === 0xff && body[1] === 0xfe ? 2 : 0;
      str = body.subarray(start).toString('utf16le');
    }
  } else if (enc === 2) {
    const swapped = Buffer.from(body);
    for (let i = 0; i + 1 < swapped.length; i += 2) {
      const tmp = swapped[i];
      swapped[i] = swapped[i + 1];
      swapped[i + 1] = tmp;
    }
    str = swapped.toString('utf16le');
  } else {
    str = body.toString('utf8');
  }
  return str.replace(/\0/g, ' ').trim();
}

function parseMp3(fd: number, fileSize: number): ParsedAudioMeta {
  const meta: ParsedAudioMeta = {};
  let audioOffset = 0;

  const head = readChunk(fd, 0, 10);
  if (head.length === 10 && head.subarray(0, 3).toString('ascii') === 'ID3') {
    const versionMajor = head[3];
    const tagSize = synchsafeToInt(head, 6);
    audioOffset = 10 + tagSize;

    // Read up to 2 MB of ID3 tag (enough for text frames + detecting APIC)
    const readLen = Math.min(tagSize, 2 * 1024 * 1024, Math.max(0, fileSize - 10));
    const tagBuf = readChunk(fd, 10, readLen);
    let p = 0;
    const headerLen = versionMajor === 2 ? 6 : 10;

    while (p + headerLen <= tagBuf.length) {
      if (tagBuf[p] === 0) break;
      const frameId = tagBuf.subarray(p, p + (versionMajor === 2 ? 3 : 4)).toString('ascii');
      const frameSize =
        versionMajor === 2
          ? (tagBuf[p + 3] << 16) | (tagBuf[p + 4] << 8) | tagBuf[p + 5]
          : versionMajor === 4
            ? synchsafeToInt(tagBuf, p + 4)
            : tagBuf.readUInt32BE(p + 4);

      if (frameSize <= 0) break;
      const contentStart = p + headerLen;
      const contentEnd = contentStart + frameSize;

      if (frameId === 'APIC' || frameId === 'PIC') {
        meta.hasArtwork = true;
      } else if (contentEnd <= tagBuf.length) {
        const payload = tagBuf.subarray(contentStart, contentEnd);
        if (frameId === 'TIT2' || frameId === 'TT2') meta.title = decodeId3Text(payload);
        else if (frameId === 'TPE1' || frameId === 'TP1') meta.artist = decodeId3Text(payload);
        else if (frameId === 'TALB' || frameId === 'TAL') meta.album = decodeId3Text(payload);
        else if (frameId === 'TSRC') meta.isrc = decodeId3Text(payload);
        else if (frameId === 'TLEN') {
          const ms = Number(decodeId3Text(payload));
          if (Number.isFinite(ms) && ms > 0) meta.durationMs = ms;
        }
      }
      p = contentEnd;
    }
  }

  // ID3v1 fallback at EOF
  if ((!meta.title || !meta.artist) && fileSize > 128) {
    const tail = readChunk(fd, fileSize - 128, 128);
    if (tail.length === 128 && tail.subarray(0, 3).toString('ascii') === 'TAG') {
      const clean = (b: Buffer) => b.toString('latin1').replace(/\0+$/g, '').trim();
      meta.title ||= clean(tail.subarray(3, 33));
      meta.artist ||= clean(tail.subarray(33, 63));
      meta.album ||= clean(tail.subarray(63, 93));
    }
  }

  // Parse MPEG frame for bitrate, sample rate & duration
  if (audioOffset < fileSize) {
    const scanBuf = readChunk(fd, audioOffset, Math.min(16_384, fileSize - audioOffset));
    for (let i = 0; i + 4 < scanBuf.length; i++) {
      if (scanBuf[i] !== 0xff || (scanBuf[i + 1] & 0xe0) !== 0xe0) continue;
      const versionBits = (scanBuf[i + 1] >> 3) & 0x03;
      const layerBits = (scanBuf[i + 1] >> 1) & 0x03;
      const bitrateIdx = (scanBuf[i + 2] >> 4) & 0x0f;
      const srIdx = (scanBuf[i + 2] >> 2) & 0x03;
      if (versionBits === 1 || layerBits !== 1 || bitrateIdx === 0 || bitrateIdx === 15 || srIdx === 3) {
        continue;
      }
      const sampleRate = MPEG_SAMPLE_RATES[versionBits]?.[srIdx];
      const bitrateKbps = versionBits === 3 ? MPEG_BITRATES_V1_L3[bitrateIdx] : MPEG_BITRATES_V2_L3[bitrateIdx];
      if (!sampleRate || !bitrateKbps) continue;

      meta.sampleRate = sampleRate;
      meta.bitrateKbps = bitrateKbps;
      const samplesPerFrame = versionBits === 3 ? 1152 : 576;

      // Check for Xing / Info VBR header inside first frame
      const frameWindow = scanBuf.subarray(i, Math.min(scanBuf.length, i + 200));
      const xingIdx = frameWindow.indexOf('Xing') >= 0 ? frameWindow.indexOf('Xing') : frameWindow.indexOf('Info');
      if (xingIdx >= 0 && xingIdx + 12 <= frameWindow.length) {
        const flags = frameWindow.readUInt32BE(xingIdx + 4);
        if ((flags & 0x01) !== 0) {
          const totalFrames = frameWindow.readUInt32BE(xingIdx + 8);
          if (totalFrames > 0) {
            meta.durationMs = ((totalFrames * samplesPerFrame) / sampleRate) * 1000;
            const audioBytes = Math.max(1, fileSize - audioOffset);
            meta.bitrateKbps = Math.round((audioBytes * 8) / meta.durationMs);
          }
        }
      }

      if (!meta.durationMs) {
        const audioBytes = Math.max(1, fileSize - audioOffset);
        meta.durationMs = (audioBytes * 8) / bitrateKbps;
      }
      break;
    }
  }

  return meta;
}

function extractMp3Artwork(filePath: string): ExtractedArtwork | null {
  const fd = fs.openSync(filePath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    const head = readChunk(fd, 0, 10);
    if (head.length < 10 || head.subarray(0, 3).toString('ascii') !== 'ID3') return null;
    const versionMajor = head[3];
    const tagSize = synchsafeToInt(head, 6);
    const readLen = Math.min(tagSize, 10 * 1024 * 1024, Math.max(0, stat.size - 10));
    const tagBuf = readChunk(fd, 10, readLen);

    let p = 0;
    const headerLen = versionMajor === 2 ? 6 : 10;
    while (p + headerLen <= tagBuf.length) {
      if (tagBuf[p] === 0) break;
      const frameId = tagBuf.subarray(p, p + (versionMajor === 2 ? 3 : 4)).toString('ascii');
      const frameSize =
        versionMajor === 2
          ? (tagBuf[p + 3] << 16) | (tagBuf[p + 4] << 8) | tagBuf[p + 5]
          : versionMajor === 4
            ? synchsafeToInt(tagBuf, p + 4)
            : tagBuf.readUInt32BE(p + 4);
      if (frameSize <= 0) break;
      const start = p + headerLen;
      const end = start + frameSize;
      if (frameId === 'APIC' && end <= tagBuf.length) {
        const apic = tagBuf.subarray(start, end);
        const enc = apic[0];
        let q = 1;
        while (q < apic.length && apic[q] !== 0) q++;
        const mimeType = apic.subarray(1, q).toString('ascii') || 'image/jpeg';
        q += 2; // null + picture type byte
        // Skip description null-terminated string
        if (enc === 1 || enc === 2) {
          while (q + 1 < apic.length && !(apic[q] === 0 && apic[q + 1] === 0)) q += 2;
          q += 2;
        } else {
          while (q < apic.length && apic[q] !== 0) q++;
          q += 1;
        }
        if (q < apic.length) {
          return { mimeType, data: Buffer.from(apic.subarray(q)) };
        }
      }
      p = end;
    }
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

// --- M4A / MP4 ---

function parseMp4(fd: number, fileSize: number): ParsedAudioMeta {
  const meta: ParsedAudioMeta = {};
  walkMp4Boxes(fd, 0, fileSize, meta, false);
  if (meta.durationMs && meta.durationMs > 0) {
    meta.bitrateKbps = Math.round((fileSize * 8) / meta.durationMs);
  }
  return meta;
}

function walkMp4Boxes(
  fd: number,
  start: number,
  end: number,
  meta: ParsedAudioMeta,
  collectCover: boolean
): ExtractedArtwork | null {
  const containers = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'udta', 'ilst']);
  let pos = start;

  while (pos + 8 <= end) {
    const hdr = readChunk(fd, pos, 16);
    if (hdr.length < 8) break;
    let boxSize = hdr.readUInt32BE(0);
    const type = hdr.subarray(4, 8).toString('latin1');
    let headerSize = 8;

    if (boxSize === 1 && hdr.length >= 16) {
      boxSize = Number(hdr.readBigUInt64BE(8));
      headerSize = 16;
    } else if (boxSize === 0) {
      boxSize = end - pos;
    }

    if (boxSize < headerSize || pos + boxSize > end) break;
    const bodyStart = pos + headerSize;
    const bodyEnd = pos + boxSize;

    if (type === 'mvhd' && bodyEnd - bodyStart >= 20) {
      const mvhd = readChunk(fd, bodyStart, Math.min(32, bodyEnd - bodyStart));
      const ver = mvhd[0];
      if (ver === 1 && mvhd.length >= 28) {
        const timescale = mvhd.readUInt32BE(20);
        const dur = Number(mvhd.readBigUInt64BE(24));
        if (timescale > 0) meta.durationMs = (dur / timescale) * 1000;
      } else if (ver === 0 && mvhd.length >= 20) {
        const timescale = mvhd.readUInt32BE(12);
        const dur = mvhd.readUInt32BE(16);
        if (timescale > 0) meta.durationMs = (dur / timescale) * 1000;
      }
    } else if (type === 'meta' && bodyEnd - bodyStart > 4) {
      const found = walkMp4Boxes(fd, bodyStart + 4, bodyEnd, meta, collectCover);
      if (found) return found;
    } else if (containers.has(type)) {
      const found = walkMp4Boxes(fd, bodyStart, bodyEnd, meta, collectCover);
      if (found) return found;
    } else if (type === '\xa9nam' || type === '\xa9ART' || type === 'aART' || type === '\xa9alb') {
      const val = readMp4DataAtomString(fd, bodyStart, bodyEnd);
      if (val) {
        if (type === '\xa9nam' && !meta.title) meta.title = val;
        else if ((type === '\xa9ART' || type === 'aART') && !meta.artist) meta.artist = val;
        else if (type === '\xa9alb' && !meta.album) meta.album = val;
      }
    } else if (type === 'covr') {
      meta.hasArtwork = true;
      if (collectCover) {
        const art = readMp4CoverAtom(fd, bodyStart, bodyEnd);
        if (art) return art;
      }
    }

    pos = bodyEnd;
  }
  return null;
}

function readMp4DataAtomString(fd: number, start: number, end: number): string | null {
  if (end - start < 16 || end - start > 65_536) return null;
  const buf = readChunk(fd, start, end - start);
  const dataLen = buf.readUInt32BE(0);
  if (buf.subarray(4, 8).toString('ascii') !== 'data' || dataLen > buf.length) return null;
  return buf.subarray(16, dataLen).toString('utf8').trim() || null;
}

function readMp4CoverAtom(fd: number, start: number, end: number): ExtractedArtwork | null {
  const len = end - start;
  if (len < 16 || len > 10 * 1024 * 1024) return null;
  const buf = readChunk(fd, start, len);
  const dataLen = buf.readUInt32BE(0);
  if (buf.subarray(4, 8).toString('ascii') !== 'data' || dataLen > buf.length) return null;
  const flags = buf.readUInt32BE(8) & 0xffffff;
  const mimeType = flags === 14 ? 'image/png' : 'image/jpeg';
  return { mimeType, data: Buffer.from(buf.subarray(16, dataLen)) };
}

function extractMp4Artwork(filePath: string): ExtractedArtwork | null {
  const fd = fs.openSync(filePath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    return walkMp4Boxes(fd, 0, stat.size, {}, true);
  } finally {
    fs.closeSync(fd);
  }
}

// --- OGG / Opus ---

function parseOgg(fd: number, fileSize: number): ParsedAudioMeta {
  const meta: ParsedAudioMeta = {};
  const head = readChunk(fd, 0, Math.min(65_536, fileSize));
  if (head.length < 28 || head.subarray(0, 4).toString('ascii') !== 'OggS') return meta;

  let sampleRate = 48_000;
  const opusHeadIdx = head.indexOf('OpusHead');
  if (opusHeadIdx >= 0 && opusHeadIdx + 16 <= head.length) {
    sampleRate = 48_000; // Opus granule position is always at 48 kHz
    meta.sampleRate = head.readUInt32LE(opusHeadIdx + 12) || 48_000;
  } else {
    const vorbisIdx = head.indexOf(Buffer.from([0x01, 0x76, 0x6f, 0x72, 0x62, 0x69, 0x73]));
    if (vorbisIdx >= 0 && vorbisIdx + 16 <= head.length) {
      sampleRate = head.readUInt32LE(vorbisIdx + 11) || 44_100;
      meta.sampleRate = sampleRate;
    }
  }

  const opusTagsIdx = head.indexOf('OpusTags');
  if (opusTagsIdx >= 0) {
    applyVorbisComments(head.subarray(opusTagsIdx + 8), meta);
  } else {
    const vorbisCommentIdx = head.indexOf(Buffer.from([0x03, 0x76, 0x6f, 0x72, 0x62, 0x69, 0x73]));
    if (vorbisCommentIdx >= 0) {
      applyVorbisComments(head.subarray(vorbisCommentIdx + 7), meta);
    }
  }

  // Find last OggS page granule position for total duration
  const tailSize = Math.min(16_384, fileSize);
  const tail = readChunk(fd, fileSize - tailSize, tailSize);
  for (let i = tail.length - 14; i >= 0; i--) {
    if (tail[i] === 0x4f && tail[i + 1] === 0x67 && tail[i + 2] === 0x67 && tail[i + 3] === 0x53) {
      const granule = Number(tail.readBigInt64LE(i + 6));
      if (granule > 0 && sampleRate > 0) {
        meta.durationMs = (granule / sampleRate) * 1000;
        meta.bitrateKbps = Math.round((fileSize * 8) / meta.durationMs);
        break;
      }
    }
  }

  return meta;
}
