import { t } from '../../electron/i18n';
import { thumbUrl } from '../lib/artwork';
import { Fragment, useEffect, useRef, useState, type CSSProperties, useCallback } from 'react';
import {
  ArrowsInSimple,
  ArrowsOutSimple,
  MicrophoneStage,
  Moon,
  MusicNote,
  Pause,
  Play,
  Queue,
  Repeat,
  RepeatOnce,
  Shuffle,
  SkipBack,
  SkipForward,
  SpeakerHigh,
  SpeakerSlash
} from '@phosphor-icons/react';
import { useSeekScrub } from '../hooks/useSeekScrub';
import { useAppStore } from '../store/useAppStore';
import { formatDuration } from '../types/asio';
import { DeviceControlPopover } from './DeviceControlPopover';
import { useMenuKeyboard } from '../hooks/useMenuKeyboard';
import { LikeHeart } from './MicroAnimations';
import { SourceMenu } from './SourceMenu';
import { AddToPlaylistButton } from './AddToPlaylistButton';
import { PlayerTrackMenu } from './PlayerTrackMenu';

const REPEAT_LABEL = {
  off: t('Repeat off'),
  all: t('Repeat playlist'),
  one: t('Repeat song')
} as const;

interface PlayerBarProps {
  /** Hides the codec label in compact layout. */
  compact?: boolean;
}

export function PlayerBar({ compact = false }: PlayerBarProps) {
  const currentTrack = useAppStore((s) => s.currentTrack);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const isBuffering = useAppStore((s) => s.isBuffering);
  const currentTimeMs = useAppStore((s) => s.currentTimeMs);
  const durationMs = useAppStore((s) => s.durationMs);
  const volume = useAppStore((s) => s.volume);
  const isMuted = useAppStore((s) => s.isMuted);
  const isShuffled = useAppStore((s) => s.isShuffled);
  const repeatMode = useAppStore((s) => s.repeatMode);
  const isQueueOpen = useAppStore((s) => s.isQueueOpen);
  const rightPanelTab = useAppStore((s) => s.rightPanelTab);
  const isFullscreenOpen = useAppStore((s) => s.isFullscreenOpen);
  const fullscreenTab = useAppStore((s) => s.fullscreenTab);
  const playbackError = useAppStore((s) => s.playbackError);
  const favorites = useAppStore((s) => s.library.favorites);

  const togglePlayPause = useAppStore((s) => s.togglePlayPause);
  const seekTo = useAppStore((s) => s.seekTo);
  const setVolume = useAppStore((s) => s.setVolume);
  const toggleMute = useAppStore((s) => s.toggleMute);
  const skipNext = useAppStore((s) => s.skipNext);
  const skipPrevious = useAppStore((s) => s.skipPrevious);
  const toggleShuffle = useAppStore((s) => s.toggleShuffle);
  const cycleRepeat = useAppStore((s) => s.cycleRepeat);
  const toggleQueue = useAppStore((s) => s.toggleQueue);
  const openFullscreen = useAppStore((s) => s.openFullscreen);
  const closeFullscreen = useAppStore((s) => s.closeFullscreen);
  const setFullscreenTab = useAppStore((s) => s.setFullscreenTab);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const openArtist = useAppStore((s) => s.openArtist);
  const openAlbum = useAppStore((s) => s.openAlbum);
  const [trackMenu, setTrackMenu] = useState<{ x: number; y: number } | null>(null);
  const closeTrackMenu = useCallback(() => setTrackMenu(null), []);
  const sleepTimerEndsAt = useAppStore((s) => s.sleepTimerEndsAt);
  const sleepTimerEndOfTrack = useAppStore((s) => s.sleepTimerEndOfTrack);
  const setSleepTimerMinutes = useAppStore((s) => s.setSleepTimerMinutes);
  const setSleepTimerEndOfTrack = useAppStore((s) => s.setSleepTimerEndOfTrack);

  const [sleepOpen, setSleepOpen] = useState(false);
  const sleepRef = useRef<HTMLDivElement>(null);
  const onSleepMenuKeyDown = useMenuKeyboard(sleepOpen, sleepRef);
  const [isDraggingSeek, setIsDraggingSeek] = useState(false);
  const [seekGlide, setSeekGlide] = useState(false);
  const seekGlideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (seekGlideTimerRef.current) clearTimeout(seekGlideTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!sleepOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!sleepRef.current?.contains(e.target as Node)) setSleepOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSleepOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [sleepOpen]);

  const sleepActive = Boolean(sleepTimerEndsAt) || sleepTimerEndOfTrack;

  const isFav = currentTrack ? favorites.some((f) => f.canonicalId === currentTrack.canonicalId) : false;
  const lyricsActive = isFullscreenOpen ? fullscreenTab === 'lyrics' : isQueueOpen && rightPanelTab === 'lyrics';
  const queueActive = !isFullscreenOpen && isQueueOpen && rightPanelTab === 'upnext';

  const onLyrics = () => {
    if (isFullscreenOpen) setFullscreenTab(fullscreenTab === 'lyrics' ? 'artwork' : 'lyrics');
    else toggleQueue('lyrics');
  };
  const onQueue = () => {
    if (isFullscreenOpen) closeFullscreen();
    toggleQueue('upnext');
  };

  const scrub = useSeekScrub(currentTimeMs, currentTrack?.canonicalId, seekTo);

  const maxDurationMs = Math.max(durationMs, 1);
  const clampedTimeMs = Math.min(Math.max(scrub.displayMs, 0), maxDurationMs);
  const seekRatio = currentTrack ? clampedTimeMs / maxDurationMs : 0;
  const seekPct = seekRatio * 100;

  const triggerSeekGlide = () => {
    if (seekGlideTimerRef.current) clearTimeout(seekGlideTimerRef.current);
    setSeekGlide(true);
    seekGlideTimerRef.current = setTimeout(() => {
      setSeekGlide(false);
      seekGlideTimerRef.current = null;
    }, 260);
  };

  const iconBtn = (active: boolean) =>
    `flex h-8 w-8 items-center justify-center rounded-md transition-colors disabled:opacity-35 ${
      active ? 'text-asio-accent' : 'text-asio-muted hover:text-white'
    }`;

  return (
    <footer
      className={`asio-player mx-3 mt-2.5 grid h-[76px] shrink-0 items-center rounded-[14px] bg-asio-surface px-4 select-none ${
        compact ? 'grid-cols-[minmax(0,1fr)_minmax(210px,1.1fr)_auto] gap-3' : 'grid-cols-[1fr_minmax(0,1.3fr)_1fr] gap-4'
      }`}
    >
      {/* Now playing */}
      <div
        onContextMenu={(e) => {
          if (currentTrack) {
            e.preventDefault();
            setTrackMenu({ x: e.clientX, y: e.clientY });
          }
        }}
        className="flex min-w-0 items-center gap-3"
      >
        {currentTrack ? (
          <div key={currentTrack.canonicalId} className="asio-artwork-enter flex min-w-0 flex-1 items-center gap-3">
            <button
              type="button"
              onClick={() => toggleQueue('now')}
              title={t('Now playing')}
              aria-label={t('Now playing')}
              className="asio-press shrink-0 rounded-lg"
            >
              {currentTrack.artworkUrl ? (
                <img src={thumbUrl(currentTrack.artworkUrl, 300)} alt="" className="asio-cover-enter h-12 w-12 rounded-lg object-cover" />
              ) : (
                <div className="asio-cover-enter flex h-12 w-12 items-center justify-center rounded-lg bg-asio-elevated text-asio-faint">
                  <MusicNote size={20} />
                </div>
              )}
            </button>
            <div className="min-w-0">
              {/* Like Spotify: title opens the album, artist name opens the artist page */}
              <button
                type="button"
                onClick={() => void openAlbum(currentTrack)}
                disabled={!currentTrack.spotifyAlbumId && !currentTrack.albumTitle}
                className="block max-w-full truncate text-left text-[13.5px] font-medium text-asio-text enabled:hover:underline"
              >
                {currentTrack.title}
              </button>
              <div className="truncate text-[12.5px] text-asio-faint">
                {currentTrack.artists.map((artist, i) => (
                  <Fragment key={artist.id}>
                    {i > 0 && ', '}
                    <button type="button" onClick={() => void openArtist(artist)} className="hover:text-asio-text hover:underline">
                      {artist.name}
                    </button>
                  </Fragment>
                ))}
              </div>
              {playbackError && <div className="truncate text-[11.5px] text-amber-300">{playbackError}</div>}
            </div>
            <button
              type="button"
              onClick={() => void toggleFavorite(currentTrack)}
              className={`asio-press ml-1 flex shrink-0 p-1.5 ${isFav ? 'text-asio-accent' : 'text-asio-muted hover:text-white'}`}
              title={isFav ? t('Remove from Liked Songs') : t('Like')}
              aria-label={isFav ? t('Remove from Liked Songs') : t('Like')}
              aria-pressed={isFav}
            >
              <LikeHeart trackId={currentTrack.canonicalId} isFavorite={isFav} size={18} />
            </button>
            <AddToPlaylistButton key={currentTrack.canonicalId} track={currentTrack} />
          </div>
        ) : (
          <div className="text-xs text-asio-faint">{t('Choose a song to play')}</div>
        )}
      </div>

      {trackMenu && currentTrack && (
        <PlayerTrackMenu key={currentTrack.canonicalId} track={currentTrack} x={trackMenu.x} y={trackMenu.y} onClose={closeTrackMenu} />
      )}

      {/* Controls */}
      <div className="group flex flex-col items-center gap-1.5">
        <div className={`flex items-center ${compact ? 'gap-2' : 'gap-5'}`}>
          <button
            type="button"
            onClick={toggleShuffle}
            className={`asio-press ${iconBtn(isShuffled)}`}
            aria-label={t('Shuffle')}
            aria-pressed={isShuffled}
            title={isShuffled ? t('Shuffle on') : t('Shuffle')}
          >
            <Shuffle size={17} weight={isShuffled ? 'bold' : 'regular'} />
          </button>
          <button type="button" onClick={skipPrevious} className={`asio-press ${iconBtn(false)}`} aria-label={t('Previous')} title={t('Previous')}>
            <SkipBack size={18} weight="fill" />
          </button>
          <button
            type="button"
            onClick={togglePlayPause}
            disabled={!currentTrack}
            className="asio-press flex h-9 w-9 items-center justify-center rounded-full bg-asio-text text-asio-bg enabled:hover:scale-105 disabled:opacity-35"
            aria-label={isPlaying ? t('Pause') : t('Play')}
            title={isPlaying ? t('Pause (Space)') : t('Play (Space)')}
          >
            {isBuffering ? (
              <span className="h-3 w-3 animate-pulse rounded-full bg-asio-bg" />
            ) : isPlaying ? (
              <Pause size={16} weight="fill" />
            ) : (
              <Play size={16} weight="fill" className="ml-0.5" />
            )}
          </button>
          <button type="button" onClick={skipNext} className={`asio-press ${iconBtn(false)}`} aria-label={t('Next')} title={t('Next')}>
            <SkipForward size={18} weight="fill" />
          </button>
          <button
            type="button"
            onClick={cycleRepeat}
            className={`asio-press ${iconBtn(repeatMode !== 'off')}`}
            aria-label={REPEAT_LABEL[repeatMode]}
            title={REPEAT_LABEL[repeatMode]}
          >
            {repeatMode === 'one' ? <RepeatOnce size={17} weight="bold" /> : <Repeat size={17} weight={repeatMode === 'all' ? 'bold' : 'regular'} />}
          </button>
        </div>
        <div className="flex w-full max-w-[460px] items-center gap-2.5">
          <span className="w-9 text-right text-[11px] tabular-nums text-asio-faint">{formatDuration(scrub.displayMs)}</span>
          <div className="group/seek relative flex h-5 flex-1 items-center">
            <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.18] transition-transform duration-150 group-hover/seek:scale-y-[1.35]">
              <div
                className={`asio-seek-fill h-full w-full rounded-full bg-asio-text transition-colors duration-150 group-hover/seek:bg-asio-accent ${
                  seekGlide && !isDraggingSeek ? 'asio-seek-glide' : ''
                }`}
                style={{ transform: `scaleX(${seekRatio})` }}
              />
            </div>
            <div
              className={`asio-seek-thumb pointer-events-none absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow ${
                isDraggingSeek
                  ? 'scale-[1.35] opacity-100'
                  : 'scale-50 opacity-0 group-hover/seek:scale-100 group-hover/seek:opacity-100 group-focus-within/seek:scale-100 group-focus-within/seek:opacity-100'
              } ${seekGlide && !isDraggingSeek ? 'asio-seek-glide' : ''}`}
              style={{ left: `${seekPct}%` }}
            />
            <input
              type="range"
              aria-label={t('Seek position')}
              min={0}
              max={maxDurationMs}
              value={clampedTimeMs}
              onPointerDown={() => {
                setIsDraggingSeek(false);
                triggerSeekGlide();
                scrub.onPointerDown();
              }}
              onPointerMove={(e) => {
                if (e.buttons === 1) {
                  setIsDraggingSeek(true);
                  setSeekGlide(false);
                }
              }}
              onPointerUp={() => setIsDraggingSeek(false)}
              onPointerCancel={() => setIsDraggingSeek(false)}
              onChange={(e) => scrub.onChange(Number(e.target.value))}
              disabled={!currentTrack}
              className="absolute inset-0 m-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
            />
          </div>
          <span className="w-9 text-[11px] tabular-nums text-asio-faint">{formatDuration(durationMs)}</span>
        </div>
      </div>

      {/* Right: source, devices, lyrics, up next, volume, fullscreen */}
      <div className="group flex min-w-0 items-center justify-end gap-1.5">
        <SourceMenu hideCodec={compact} />
        <DeviceControlPopover />
        <button
          type="button"
          onClick={onLyrics}
          disabled={!currentTrack}
          className={iconBtn(lyricsActive)}
          aria-label={t('Lyrics')}
          aria-pressed={lyricsActive}
          title={t('Lyrics')}
        >
          <MicrophoneStage size={18} weight={lyricsActive ? 'fill' : 'regular'} />
        </button>
        <button type="button" onClick={onQueue} className={iconBtn(queueActive)} aria-label={t('Up next')} aria-pressed={queueActive} title={t('Up next')}>
          <Queue size={18} weight={queueActive ? 'fill' : 'regular'} />
        </button>
        <div ref={sleepRef} className="relative">
          <button
            type="button"
            onClick={() => setSleepOpen((v) => !v)}
            className={iconBtn(sleepActive)}
            aria-label={t('Sleep timer')}
            aria-expanded={sleepOpen}
            title={t('Sleep timer')}
          >
            <Moon size={18} weight={sleepActive ? 'fill' : 'regular'} />
          </button>
          {sleepOpen && (
            <div
              role="menu"
              onKeyDown={onSleepMenuKeyDown}
              aria-label={t('Sleep timer')}
              className="asio-popover-enter absolute bottom-full right-0 z-40 mb-3 w-48 rounded-[12px] bg-asio-popover p-1.5 shadow-2xl ring-1 ring-white/[0.08]"
            >
              <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-asio-faint">
                {t('Sleep timer')}
              </div>
              {[15, 30, 45, 60].map((min) => (
                <button
                  key={min}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setSleepTimerMinutes(min);
                    setSleepOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-asio-text hover:bg-white/[0.08]"
                >
                  <span>{min}{' '}{t('minutes')}</span>
                </button>
              ))}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setSleepTimerEndOfTrack(!sleepTimerEndOfTrack);
                  setSleepOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12.5px] hover:bg-white/[0.08] ${
                  sleepTimerEndOfTrack ? 'text-asio-accent' : 'text-asio-text'
                }`}
              >
                <span>{t('End of this song')}</span>
              </button>
              {sleepActive && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setSleepTimerMinutes(null);
                    setSleepOpen(false);
                  }}
                  className="mt-1 flex w-full items-center rounded-lg border-t border-white/[0.06] px-2.5 pt-2 pb-1.5 text-left text-[12.5px] text-amber-300 hover:bg-white/[0.08]"
                >
                  {t('Turn off timer')}
                </button>
              )}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={toggleMute}
          className={iconBtn(false)}
          aria-label={isMuted || volume === 0 ? t('Unmute') : t('Mute')}
          title={isMuted || volume === 0 ? t('Unmute') : t('Mute')}
        >
          {isMuted || volume === 0 ? <SpeakerSlash size={18} /> : <SpeakerHigh size={18} />}
        </button>
        <input
          type="range"
          aria-label={t('Volume')}
          min={0}
          max={1}
          step={0.01}
          value={isMuted ? 0 : volume}
          onChange={(e) => setVolume(Number(e.target.value))}
          className={`asio-slider asio-volume ${compact ? 'w-16' : 'w-24'}`}
          style={{ '--asio-fill': `${Math.round((isMuted ? 0 : volume) * 100)}%` } as CSSProperties}
        />
        <button
          type="button"
          onClick={() => (isFullscreenOpen ? closeFullscreen() : openFullscreen('artwork'))}
          disabled={!currentTrack}
          className={iconBtn(isFullscreenOpen)}
          aria-label={isFullscreenOpen ? t('Exit fullscreen') : t('Fullscreen')}
          title={isFullscreenOpen ? t('Exit fullscreen (Esc)') : t('Fullscreen')}
        >
          {isFullscreenOpen ? <ArrowsInSimple size={18} /> : <ArrowsOutSimple size={18} />}
        </button>
      </div>
    </footer>
  );
}
