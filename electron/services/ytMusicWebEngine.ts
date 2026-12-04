import { audioOutputScript } from '../audioOutput';
import { t } from '../i18n';
import { app, BrowserWindow, session } from 'electron';
import type { YouTubeWebPlaybackState, YouTubeWebPlayResult } from '../types';

const YTM_PARTITION = 'persist:asio-ytmusic';
const DEFAULT_IDLE_SHUTDOWN_MS = 90_000;
const READY_TIMEOUT_MS = 7_000;

export const BLOCKED_YTM_PATTERNS = [
  '.css',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.svg',
  '.ico',
  'i.ytimg.com/',
  'yt3.ggpht.com/',
  'lh3.googleusercontent.com/',
  'doubleclick.net/',
  'googlesyndication.com/',
  'googleadservices.com/',
  'googletagmanager.com/',
  'google-analytics.com/',
  'play.google.com/log',
  '/youtubei/v1/log_event'
];

export function isBlockedYouTubeAssetUrl(rawUrl: string): boolean {
  const lower = rawUrl.toLowerCase();
  const pathPart = lower.split('?')[0];
  for (const p of BLOCKED_YTM_PATTERNS) {
    if (p.startsWith('.')) {
      if (pathPart.endsWith(p)) return true;
    } else if (lower.includes(p)) {
      return true;
    }
  }
  return false;
}

/**
 * Disables page layout and painting while keeping the audio stream active.
 * For accounts without YouTube Premium, automatically mutes ads,
 * clicks the Skip button, and restores the target volume when the ad ends.
 */
export const YTM_AUDIO_ONLY_SCRIPT = `(() => {
  try {
    if (window.__asioYtmInjected) return;
    window.__asioYtmInjected = true;
    window.__asioTargetVolume = typeof window.__asioTargetVolume === 'number' ? window.__asioTargetVolume : 0.85;
    window.__asioTargetRate = typeof window.__asioTargetRate === 'number' ? window.__asioTargetRate : 1;

    const injectStyle = () => {
      if (document.getElementById('asio-ytm-audio-only')) return;
      const st = document.createElement('style');
      st.id = 'asio-ytm-audio-only';
      st.textContent =
        'html,body{visibility:hidden!important;pointer-events:none!important}ytmusic-nav-bar,ytmusic-browse-response,ytmusic-guide-renderer,ytmusic-player-queue,ytmusic-tabbed-search-results-renderer,img,svg{display:none!important}*{animation:none!important;transition:none!important}';
      (document.head || document.documentElement)?.appendChild(st);
    };
    injectStyle();
    document.addEventListener('DOMContentLoaded', injectStyle, { once: true });

    let wasAd = false;
    setInterval(() => {
      const video = document.querySelector('video');
      if (!video) return;
      const adShowing = Boolean(
        document.querySelector('#movie_player.ad-showing, #movie_player.ad-interrupting')
      );
      if (adShowing) {
        wasAd = true;
        if (!video.muted) video.muted = true;
        const skipBtn = document.querySelector(
          '.ytp-skip-ad-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button'
        );
        if (skipBtn && typeof skipBtn.click === 'function') skipBtn.click();
      } else if (wasAd) {
        wasAd = false;
        const target = Math.max(0, Math.min(1, Number(window.__asioTargetVolume ?? 0.85)));
        video.volume = target;
        video.muted = target === 0;
        video.playbackRate = Number(window.__asioTargetRate ?? 1) || 1;
      }
    }, 350);
  } catch {}
})();`;

/**
 * Playback engine that plays YouTube Music tracks directly in a hidden, low-memory
 * Electron BrowserWindow (`persist:asio-ytmusic`) inside ASIO.
 * Destroys itself after 90 seconds of inactivity to use no memory.
 */
export class YouTubeMusicWebEngine {
  private win: BrowserWindow | null = null;
  private filterBound = false;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private playSeq = 0;
  private currentVideoId: string | null = null;
  private targetVolume = 0.85;
  private targetRate = 1;

  isRunning(): boolean {
    return Boolean(this.win && !this.win.isDestroyed());
  }

  prewarm(): void {
    if (this.isRunning()) return;
    try {
      if (typeof BrowserWindow !== 'function' || !app?.isReady?.()) return;
    } catch {
      return;
    }
    const win = this.ensureWindow();
    this.touchActivity();
    void win.loadURL('https://music.youtube.com/').catch(() => {});
  }

  private clearIdleTimer(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  touchActivity(): void {
    if (!this.isRunning()) return;
    this.clearIdleTimer();
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      this.stop();
    }, DEFAULT_IDLE_SHUTDOWN_MS);
    this.idleTimer.unref?.();
  }

  private ensureSessionFilter(): void {
    if (this.filterBound) return;
    this.filterBound = true;
    try {
      const ses = session.fromPartition(YTM_PARTITION);
      ses.webRequest.onBeforeRequest((details, callback) => {
        if (this.isRunning() && details.url.startsWith('http') && isBlockedYouTubeAssetUrl(details.url)) {
          callback({ cancel: true });
          return;
        }
        callback({ cancel: false });
      });
    } catch {
      // Ignore outside Electron runtime
    }
  }

  private unbindSessionFilter(): void {
    if (!this.filterBound) return;
    this.filterBound = false;
    try {
      session.fromPartition(YTM_PARTITION).webRequest.onBeforeRequest(null);
    } catch {
      // Ignore outside Electron runtime
    }
  }

  private audioOutput = '';

  setAudioOutput(label: string): void {
    this.audioOutput = label;
    if (this.win && !this.win.isDestroyed()) {
      void this.win.webContents.executeJavaScript(audioOutputScript(label)).catch(() => {});
    }
  }

  private ensureWindow(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win;
    this.ensureSessionFilter();

    const win = new BrowserWindow({
      width: 320,
      height: 180,
      show: false,
      webPreferences: {
        partition: YTM_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false
      }
    });

    win.webContents.on('dom-ready', () => {
      if (!win.isDestroyed()) {
        void win.webContents.executeJavaScript(YTM_AUDIO_ONLY_SCRIPT).catch(() => {});
        void win.webContents.executeJavaScript(audioOutputScript(this.audioOutput)).catch(() => {});
      }
    });
    win.on('closed', () => {
      if (this.win === win) {
        this.win = null;
        this.currentVideoId = null;
        this.clearIdleTimer();
      }
    });

    this.win = win;
    return win;
  }

  async play(
    videoId: string,
    positionMs = 0,
    volumePercent = 85,
    playbackRate = 1
  ): Promise<YouTubeWebPlayResult> {
    const cleanId = videoId.trim();
    if (!cleanId) {
      return { ok: false, errorCode: 'TRACK_NOT_FOUND', message: t('YouTube video ID not found.') };
    }

    const seq = ++this.playSeq;
    this.targetVolume = Math.max(0, Math.min(1, volumePercent / 100));
    this.targetRate = Math.max(0.5, Math.min(2, playbackRate || 1));

    try {
      const win = this.ensureWindow();
      const startSec = Math.max(0, positionMs / 1000);
      const curUrl = win.webContents.getURL();
      const isSameVideo = cleanId === this.currentVideoId;
      let switchedViaSpa = false;

      if (curUrl.includes('music.youtube.com')) {
        switchedViaSpa = Boolean(
          await win.webContents
            .executeJavaScript(
              `(() => {
                const p = document.getElementById('movie_player');
                const v = document.querySelector('video');
                if (${JSON.stringify(isSameVideo)} && (v || p)) {
                  if (p && typeof p.seekTo === 'function') p.seekTo(${startSec}, true);
                  else if (v) v.currentTime = ${startSec};
                  if (p && typeof p.playVideo === 'function') p.playVideo();
                  else if (v && typeof v.play === 'function') void v.play();
                  return true;
                }
                if (p && typeof p.loadVideoById === 'function') {
                  p.loadVideoById(${JSON.stringify(cleanId)}, ${startSec});
                  if (typeof p.playVideo === 'function') p.playVideo();
                  return true;
                }
                return false;
              })()`
            )
            .catch(() => false)
        );
      }

      if (!switchedViaSpa) {
        await new Promise<void>((resolve, reject) => {
          if (win.isDestroyed()) {
            resolve();
            return;
          }
          let settled = false;
          const cleanup = () => {
            win.webContents.off('dom-ready', onDomReady);
          };
          const onDomReady = () => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve();
          };
          win.webContents.once('dom-ready', onDomReady);
          void win
            .loadURL(`https://music.youtube.com/watch?v=${encodeURIComponent(cleanId)}`)
            .catch((err) => {
              if (settled) return;
              settled = true;
              cleanup();
              const code = (err as { code?: string } | null)?.code;
              if (code === 'ERR_ABORTED' || seq !== this.playSeq || win.isDestroyed()) {
                resolve();
              } else {
                reject(err);
              }
            });
        });
      }
      if (seq !== this.playSeq || win.isDestroyed()) {
        return { ok: false, errorCode: 'SUPERSEDED' };
      }

      await win.webContents.executeJavaScript(YTM_AUDIO_ONLY_SCRIPT).catch(() => {});

      const waitForVideoIdMatch = switchedViaSpa && !isSameVideo;
      const ready = (await win.webContents.executeJavaScript(
        `(async () => {
          window.__asioTargetVolume = ${this.targetVolume};
          window.__asioTargetRate = ${this.targetRate};
          const deadline = Date.now() + ${READY_TIMEOUT_MS};
          let v = null;
          let p = null;
          while (Date.now() < deadline) {
            p = document.getElementById('movie_player');
            v = document.querySelector('video');
            const idMatches = !${JSON.stringify(waitForVideoIdMatch)} ||
              typeof p?.getVideoData !== 'function' ||
              p.getVideoData()?.video_id === ${JSON.stringify(cleanId)};
            if (idMatches && v && (v.readyState >= 1 || v.src || v.currentSrc)) break;
            await new Promise(r => setTimeout(r, 60));
          }
          if (!v) return { ok: false, error: 'VIDEO_ELEMENT_MISSING' };
          const adShowing = Boolean(
            document.querySelector('#movie_player.ad-showing, #movie_player.ad-interrupting')
          );
          if (!adShowing) {
            v.volume = ${this.targetVolume};
            v.muted = ${this.targetVolume === 0};
            v.playbackRate = ${this.targetRate};
          } else {
            v.muted = true;
          }
          if (${startSec} > 0.5 && !adShowing) {
            try { v.currentTime = ${startSec}; } catch {}
          }
          try { p?.playVideo?.(); } catch {}
          try { await v.play(); } catch {}
          return { ok: true };
        })()`
      )) as { ok: boolean; error?: string };

      if (seq !== this.playSeq) return { ok: false, errorCode: 'SUPERSEDED' };
      if (!ready?.ok) {
        return {
          ok: false,
          errorCode: 'PLAYBACK_FAILED',
          detail: ready?.error ?? 'VIDEO_NOT_READY'
        };
      }

      this.currentVideoId = cleanId;
      this.touchActivity();
      return { ok: true, videoId: cleanId };
    } catch (err) {
      if (seq !== this.playSeq) return { ok: false, errorCode: 'SUPERSEDED' };
      return {
        ok: false,
        errorCode: 'PLAYBACK_FAILED',
        detail: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async pause(): Promise<void> {
    if (!this.isRunning() || !this.win) return;
    this.touchActivity();
    await this.win.webContents
      .executeJavaScript(`document.querySelector('video')?.pause();`)
      .catch(() => {});
  }

  /** false: no player to resume (for example, it closed while idle); reload the track. */
  async resume(): Promise<boolean> {
    if (!this.isRunning() || !this.win) return false;
    this.touchActivity();
    return this.win.webContents
      .executeJavaScript(
        `(() => { const v = document.querySelector('video'); if (!v) return false; void v.play(); return true; })()`
      )
      .then(Boolean)
      .catch(() => false);
  }

  async seek(positionMs: number): Promise<void> {
    if (!this.isRunning() || !this.win) return;
    this.touchActivity();
    const sec = Math.max(0, positionMs / 1000);
    await this.win.webContents
      .executeJavaScript(
        `(() => { const v = document.querySelector('video'); if (v) v.currentTime = ${sec}; })()`
      )
      .catch(() => {});
  }

  async setVolume(volumePercent: number): Promise<void> {
    this.targetVolume = Math.max(0, Math.min(1, volumePercent / 100));
    if (!this.isRunning() || !this.win) return;
    this.touchActivity();
    await this.win.webContents
      .executeJavaScript(
        `(() => {
          window.__asioTargetVolume = ${this.targetVolume};
          const adShowing = Boolean(
            document.querySelector('#movie_player.ad-showing, #movie_player.ad-interrupting')
          );
          const v = document.querySelector('video');
          if (v && !adShowing) {
            v.volume = ${this.targetVolume};
            v.muted = ${this.targetVolume === 0};
          }
        })()`
      )
      .catch(() => {});
  }

  async setPlaybackRate(rate: number): Promise<void> {
    this.targetRate = Math.max(0.5, Math.min(2, rate || 1));
    if (!this.isRunning() || !this.win) return;
    await this.win.webContents
      .executeJavaScript(
        `(() => {
          window.__asioTargetRate = ${this.targetRate};
          const v = document.querySelector('video');
          if (v) v.playbackRate = ${this.targetRate};
        })()`
      )
      .catch(() => {});
  }

  async getStatus(): Promise<YouTubeWebPlaybackState | null> {
    if (!this.isRunning() || !this.win) return null;
    try {
      const state = (await this.win.webContents.executeJavaScript(
        `(() => {
          const v = document.querySelector('video');
          if (!v) return null;
          const adShowing = Boolean(
            document.querySelector('#movie_player.ad-showing, #movie_player.ad-interrupting')
          );
          const p = document.getElementById('movie_player');
          const playerVideoId = typeof p?.getVideoData === 'function' ? p.getVideoData()?.video_id : undefined;
          const urlParams = new URLSearchParams(location.search);
          return {
            isPlaying: !v.paused && !v.ended,
            progressMs: Math.round((v.currentTime || 0) * 1000),
            durationMs: Number.isFinite(v.duration) && v.duration > 0 ? Math.round(v.duration * 1000) : 0,
            videoId: playerVideoId || urlParams.get('v') || undefined,
            isAdShowing: adShowing
          };
        })()`
      )) as YouTubeWebPlaybackState | null;
      if (state?.isPlaying) this.touchActivity();
      return state
        ? { ...state, videoId: state.videoId ?? this.currentVideoId ?? undefined }
        : null;
    } catch {
      return null;
    }
  }

  stop(): void {
    this.playSeq++;
    this.clearIdleTimer();
    this.currentVideoId = null;
    this.unbindSessionFilter();
    if (this.win && !this.win.isDestroyed()) {
      this.win.destroy();
    }
    this.win = null;
  }

  dispose(): void {
    this.stop();
  }
}
