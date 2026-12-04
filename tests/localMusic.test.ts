import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  extractLocalArtwork,
  formatLocalQualityLabel,
  parseFilenameMetadata,
  scanAudioFile,
  scanAudioFolder
} from '../electron/services/localMusic';

function buildMinimalWav(durationSec: number, sampleRate = 44_100): Buffer {
  const channels = 2;
  const bitsPerSample = 16;
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const dataSize = byteRate * durationSec;

  // INFO chunk with INAM ("Night Frequency") and IART ("North Signal")
  const makeSub = (id: string, val: string) => {
    const strBuf = Buffer.from(`${val}\0`, 'utf8');
    const pad = strBuf.length % 2 === 1 ? 1 : 0;
    const out = Buffer.alloc(8 + strBuf.length + pad);
    out.write(id, 0, 'ascii');
    out.writeUInt32LE(strBuf.length, 4);
    strBuf.copy(out, 8);
    return out;
  };
  const infoBody = Buffer.concat([
    Buffer.from('INFO', 'ascii'),
    makeSub('INAM', 'Night Frequency'),
    makeSub('IART', 'North Signal')
  ]);
  const listChunk = Buffer.alloc(8 + infoBody.length);
  listChunk.write('LIST', 0, 'ascii');
  listChunk.writeUInt32LE(infoBody.length, 4);
  infoBody.copy(listChunk, 8);

  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + listChunk.length + dataSize, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([
    header.subarray(0, 36),
    listChunk,
    header.subarray(36),
    Buffer.alloc(dataSize)
  ]);
}

function buildMinimalFlac(): Buffer {
  // STREAMINFO: 96kHz, 2ch, 24-bit, 960_000 samples (= 10 seconds)
  const streamInfo = Buffer.alloc(34);
  const sampleRate = 96_000;
  const channelsMinus1 = 1;
  const bpsMinus1 = 23; // 24-bit
  const totalSamples = 960_000;
  streamInfo[10] = (sampleRate >> 12) & 0xff;
  streamInfo[11] = (sampleRate >> 4) & 0xff;
  streamInfo[12] = ((sampleRate & 0x0f) << 4) | (channelsMinus1 << 1) | ((bpsMinus1 >> 4) & 0x01);
  streamInfo[13] = ((bpsMinus1 & 0x0f) << 4) | 0;
  streamInfo.writeUInt32BE(totalSamples, 14);

  const block0Hdr = Buffer.from([0x00, 0x00, 0x00, 34]);

  // VORBIS_COMMENT (last metadata block = 0x80 | 4)
  const vendor = Buffer.from('ASIO', 'utf8');
  const comments = ['TITLE=Northern Light', 'ARTIST=Atlas Ensemble', 'ALBUM=Studio', 'ISRC=TRDM02600005'].map(
    (s) => Buffer.from(s, 'utf8')
  );
  const commentParts: Buffer[] = [];
  const vLen = Buffer.alloc(4);
  vLen.writeUInt32LE(vendor.length, 0);
  const cCount = Buffer.alloc(4);
  cCount.writeUInt32LE(comments.length, 0);
  commentParts.push(vLen, vendor, cCount);
  for (const c of comments) {
    const l = Buffer.alloc(4);
    l.writeUInt32LE(c.length, 0);
    commentParts.push(l, c);
  }
  const commentBody = Buffer.concat(commentParts);
  const block4Hdr = Buffer.from([
    0x84,
    (commentBody.length >> 16) & 0xff,
    (commentBody.length >> 8) & 0xff,
    commentBody.length & 0xff
  ]);

  return Buffer.concat([Buffer.from('fLaC', 'ascii'), block0Hdr, streamInfo, block4Hdr, commentBody]);
}

function buildId3Mp3WithCover(): Buffer {
  const makeTextFrame = (id: string, text: string) => {
    const body = Buffer.concat([Buffer.from([0x03]), Buffer.from(text, 'utf8')]); // UTF-8
    const hdr = Buffer.alloc(10);
    hdr.write(id, 0, 'ascii');
    hdr.writeUInt32BE(body.length, 4);
    return Buffer.concat([hdr, body]);
  };

  const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const apicBody = Buffer.concat([
    Buffer.from([0x00]), // ISO-8859-1
    Buffer.from('image/jpeg\0', 'ascii'),
    Buffer.from([0x03]), // front cover
    Buffer.from([0x00]), // empty description
    fakeJpeg
  ]);
  const apicHdr = Buffer.alloc(10);
  apicHdr.write('APIC', 0, 'ascii');
  apicHdr.writeUInt32BE(apicBody.length, 4);

  const frames = Buffer.concat([
    makeTextFrame('TIT2', 'Last Tram'),
    makeTextFrame('TPE1', 'Southwind'),
    makeTextFrame('TALB', 'City Lights'),
    Buffer.concat([apicHdr, apicBody])
  ]);

  const id3 = Buffer.alloc(10);
  id3.write('ID3', 0, 'ascii');
  id3[3] = 3; // ID3v2.3
  const len = frames.length;
  id3[6] = (len >> 21) & 0x7f;
  id3[7] = (len >> 14) & 0x7f;
  id3[8] = (len >> 7) & 0x7f;
  id3[9] = len & 0x7f;

  // Append a valid MPEG1 Layer III 320kbps 44.1kHz frame header + padding
  const mpegFrame = Buffer.alloc(4000);
  mpegFrame[0] = 0xff;
  mpegFrame[1] = 0xfb; // MPEG1 Layer3
  mpegFrame[2] = 0xe0; // 320 kbps, 44.1 kHz

  return Buffer.concat([id3, frames, mpegFrame]);
}

test('parseFilenameMetadata strips track numbers and splits Artist - Title', () => {
  assert.deepEqual(parseFilenameMetadata('D:\\Music\\01 - North Signal - Night Frequency.flac'), {
    artist: 'North Signal',
    title: 'Night Frequency'
  });
  assert.deepEqual(parseFilenameMetadata('/music/04. Quiet Satellites.wav'), {
    title: 'Quiet Satellites'
  });
});

test('scanAudioFile parses WAV RIFF/INFO tags, sample rate, bit depth and duration', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-wav-'));
  try {
    const wavPath = path.join(dir, 'test.wav');
    fs.writeFileSync(wavPath, buildMinimalWav(2, 44_100));
    const track = scanAudioFile(wavPath);
    assert.ok(track);
    assert.equal(track.title, 'Night Frequency');
    assert.equal(track.artists[0]?.name, 'North Signal');
    assert.equal(track.durationMs, 2000);
    assert.equal(track.localSampleRate, 44_100);
    assert.equal(track.localBitDepth, 16);
    assert.equal(formatLocalQualityLabel(track), 'WAV 16/44.1 kHz');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('scanAudioFile parses FLAC STREAMINFO and Vorbis comments', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-flac-'));
  try {
    const flacPath = path.join(dir, '01 - Track.flac');
    fs.writeFileSync(flacPath, buildMinimalFlac());
    const track = scanAudioFile(flacPath);
    assert.ok(track);
    assert.equal(track.title, 'Northern Light');
    assert.equal(track.artists[0]?.name, 'Atlas Ensemble');
    assert.equal(track.albumTitle, 'Studio');
    assert.equal(track.isrc, 'TRDM02600005');
    assert.equal(track.durationMs, 10_000);
    assert.equal(track.localBitDepth, 24);
    assert.equal(track.localSampleRate, 96_000);
    assert.equal(formatLocalQualityLabel(track), 'FLAC 24/96 kHz');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('scanAudioFile and extractLocalArtwork read ID3v2 tags and APIC cover art', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asio-mp3-'));
  try {
    const sub = path.join(dir, 'Album');
    fs.mkdirSync(sub);
    const mp3Path = path.join(sub, 'song.mp3');
    fs.writeFileSync(mp3Path, buildId3Mp3WithCover());

    const folderTracks = scanAudioFolder(dir);
    assert.equal(folderTracks.length, 1);
    const track = folderTracks[0];
    assert.equal(track.title, 'Last Tram');
    assert.equal(track.artists[0]?.name, 'Southwind');
    assert.equal(track.albumTitle, 'City Lights');
    assert.equal(track.hasLocalArtwork, true);

    const art = extractLocalArtwork(mp3Path);
    assert.ok(art);
    assert.equal(art.mimeType, 'image/jpeg');
    assert.equal(art.data.length, 4);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
