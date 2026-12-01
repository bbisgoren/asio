import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isBlockedYouTubeAssetUrl,
  YTM_AUDIO_ONLY_SCRIPT,
  YouTubeMusicWebEngine
} from '../electron/services/ytMusicWebEngine';

test('isBlockedYouTubeAssetUrl blocks CSS, fonts, images, telemetry, and ad/tracking hosts while allowing audio/player APIs', () => {
  assert.equal(isBlockedYouTubeAssetUrl('https://music.youtube.com/s/player/main.css?v=1'), true);
  assert.equal(isBlockedYouTubeAssetUrl('https://fonts.gstatic.com/s/roboto.woff2'), true);
  assert.equal(isBlockedYouTubeAssetUrl('https://i.ytimg.com/vi/y035E2kzLYM/hqdefault.jpg'), true);
  assert.equal(isBlockedYouTubeAssetUrl('https://googleads.g.doubleclick.net/pagead/id'), true);
  assert.equal(isBlockedYouTubeAssetUrl('https://play.google.com/log?format=json'), true);
  assert.equal(isBlockedYouTubeAssetUrl('https://music.youtube.com/youtubei/v1/log_event?alt=json'), true);

  assert.equal(isBlockedYouTubeAssetUrl('https://music.youtube.com/watch?v=y035E2kzLYM'), false);
  assert.equal(isBlockedYouTubeAssetUrl('https://music.youtube.com/youtubei/v1/player'), false);
  assert.equal(isBlockedYouTubeAssetUrl('https://music.youtube.com/api/stats/playback'), false);
  assert.equal(isBlockedYouTubeAssetUrl('https://rr1---sn-4g5e6nze.googlevideo.com/videoplayback'), false);
});

test('YTM_AUDIO_ONLY_SCRIPT keeps player in layout while hiding visuals and includes ad mute + skip protection', () => {
  assert.match(YTM_AUDIO_ONLY_SCRIPT, /visibility:hidden!important/);
  assert.doesNotMatch(YTM_AUDIO_ONLY_SCRIPT, /html,body\{[^}]*display:none/);
  assert.match(YTM_AUDIO_ONLY_SCRIPT, /display:none!important/);
  assert.match(YTM_AUDIO_ONLY_SCRIPT, /#movie_player\.ad-showing/);
  assert.match(YTM_AUDIO_ONLY_SCRIPT, /\.ytp-skip-ad-button/);
  assert.match(YTM_AUDIO_ONLY_SCRIPT, /__asioTargetVolume/);
});

test('YouTubeMusicWebEngine safely handles idle/prewarm/stop/getStatus outside Electron', async () => {
  const engine = new YouTubeMusicWebEngine();
  engine.prewarm();
  assert.equal(engine.isRunning(), false);
  assert.equal(await engine.getStatus(), null);
  const emptyId = await engine.play('   ');
  assert.equal(emptyId.ok, false);
  assert.equal(emptyId.errorCode, 'TRACK_NOT_FOUND');
  engine.stop();
  engine.dispose();
  assert.equal(engine.isRunning(), false);
});
