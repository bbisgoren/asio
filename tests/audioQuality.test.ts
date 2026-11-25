import assert from 'node:assert/strict';
import test from 'node:test';
import { selectAudioFormat, type AudioFormatCandidate } from '../electron/services/audioQuality';

const SAMPLE_FORMATS: AudioFormatCandidate[] = [
  { url: 'https://cdn/opus-50', mimeType: 'audio/webm; codecs="opus"', bitrate: 52_000 },
  { url: 'https://cdn/opus-70', mimeType: 'audio/webm; codecs="opus"', bitrate: 72_000 },
  { url: 'https://cdn/opus-150', mimeType: 'audio/webm; codecs="opus"', bitrate: 152_000 },
  { url: 'https://cdn/aac-48', mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 48_000 },
  { url: 'https://cdn/aac-128', mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 130_000 },
  { url: 'https://cdn/aac-256', mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 256_000 }
];

test('selectAudioFormat picks highest bitrate for best quality', () => {
  const best = selectAudioFormat(SAMPLE_FORMATS, 'best', 'auto');
  assert.equal(best?.url, 'https://cdn/aac-256');
});

test('selectAudioFormat respects opus and aac codec preferences', () => {
  const opusBest = selectAudioFormat(SAMPLE_FORMATS, 'best', 'opus');
  assert.equal(opusBest?.url, 'https://cdn/opus-150');

  const aacLow = selectAudioFormat(SAMPLE_FORMATS, 'low', 'aac');
  assert.equal(aacLow?.url, 'https://cdn/aac-48');
});

test('selectAudioFormat selects low, medium, and high targets accurately', () => {
  const low = selectAudioFormat(SAMPLE_FORMATS, 'low', 'opus');
  assert.equal(low?.url, 'https://cdn/opus-70');

  const medium = selectAudioFormat(SAMPLE_FORMATS, 'medium', 'auto');
  assert.equal(medium?.url, 'https://cdn/aac-128');

  const high = selectAudioFormat(SAMPLE_FORMATS, 'high', 'auto');
  assert.equal(high?.url, 'https://cdn/opus-150');
});
