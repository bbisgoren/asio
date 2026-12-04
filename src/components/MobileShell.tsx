import { t } from '../../electron/i18n';
import { useEffect, useRef, type ReactNode } from 'react';
import {
  ArrowsOutSimple,
  Books,
  CaretDown,
  House,
  MagnifyingGlass,
  MicrophoneStage,
  MusicNote,
  Pause,
  Play,
  Repeat,
  RepeatOnce,
  Shuffle,
  SkipBack,
  SkipForward
} from '@phosphor-icons/react';
import { findActiveLyricIndex } from '../data/demoContent';
import { useSeekScrub } from '../hooks/useSeekScrub';
import { useLiveTimeMs } from '../hooks/useLiveTime';
import { useSyncedLyrics } from '../hooks/useSyncedLyrics';
import { useAppStore } from '../store/useAppStore';
import { formatArtists, formatDuration } from '../types/asio';
import { DeviceControlPopover } from './DeviceControlPopover';
import { LikeHeart } from './MicroAnimations';
import { SourceMenu } from './SourceMenu';
import { TitleBar } from './TitleBar';

/** Mobile shell used when the window width drops below 720px. */
export function MobileShell({ children }: { children: ReactNode }) {
  const isNowPlayingOpen = useAppStore((s) => s.isFullscreenOpen);
  const view = useAppStore((s) => s.view);
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [view]);

  return (
    <div className="flex h-[100dvh] w-screen flex-col overflow-hidden bg-asio-bg text-asio-text">
      <TitleBar compact />
      {isNowPlayingOpen ? (
        <NowPlaying />
      ) : (
        <>
          <main ref={mainRef} className="min-h-0 flex-1 overflow-y-auto">{children}</main>
          <MiniPlayer />
          <MobileTabBar />
        </>
      )}
    </div>
  );
}

function MobileTabBar() {
  const view = useAppStore((s) => s.view);
  const setView = useAppStore((s) => s.setView);

  const tabs = [
    { label: t('Home'), icon: House, active: view.type === 'home', go: () => setView({ type: 'home' }) },
    { label: t('Search'), icon: MagnifyingGlass, active: view.type === 'search', go: () => setView({ type: 'search' }) },
    {
      label: t('Library'),
      icon: Books,
      active:
        view.type === 'library' ||
        view.type === 'playlist' ||
        view.type === 'liked' ||
        view.type === 'local',
      go: () => setView({ type: 'library' })
    }
  ];

  return (
    <nav aria-label={t('Primary navigation')} className="grid shrink-0 grid-cols-3 border-t border-white/[0.06] bg-asio-bg px-2 pb-3 pt-1.5">
      {tabs.map((tab) => {
        const Icon = tab.icon;
        return (
          <button
            key={tab.label}
            type="button"
            onClick={tab.go}
            aria-current={tab.active ? 'page' : undefined}
            className={`flex flex-col items-center gap-1 py-1 text-[11px] ${tab.active ? 'text-asio-text' : 'text-asio-faint'}`}
          >
            <Icon size={22} weight={tab.active ? 'fill' : 'regular'} />
            {tab.label}
          </button>
        );
      })}
    </nav>
  );
}

function MiniPlayer() {
  const currentTrack = useAppStore((s) => s.currentTrack);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const currentTimeMs = useAppStore((s) => s.currentTimeMs);
  const durationMs = useAppStore((s) => s.durationMs);
  const togglePlayPause = useAppStore((s) => s.togglePlayPause);
  const skipNext = useAppStore((s) => s.skipNext);
  const openFullscreen = useAppStore((s) => s.openFullscreen);

  if (!currentTrack) return null;
  const progress = durationMs > 0 ? Math.min(100, (currentTimeMs / durationMs) * 100) : 0;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => openFullscreen('artwork')}
      onKeyDown={(e) => {
        // Do not let key events from inner buttons open fullscreen
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openFullscreen('artwork');
        }
      }}
      aria-label={t('Open now playing')}
      className="relative mx-2 mb-1.5 flex shrink-0 cursor-pointer items-center gap-3 rounded-xl bg-[#1f1c27] px-2.5 py-2"
    >
      {currentTrack.artworkUrl ? (
        <img src={currentTrack.artworkUrl} alt="" className="h-10 w-10 shrink-0 rounded-md object-cover" />
      ) : (
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-asio-elevated text-asio-faint">
          <MusicNote size={16} />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13.5px] font-semibold">{currentTrack.title}</div>
        <div className="truncate text-xs text-asio-muted">{formatArtists(currentTrack.artists)}</div>
      </div>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          togglePlayPause();
        }}
        aria-label={isPlaying ? t('Pause') : t('Play')}
        className="flex h-9 w-9 items-center justify-center"
      >
        {isPlaying ? <Pause size={22} weight="fill" /> : <Play size={22} weight="fill" />}
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          skipNext();
        }}
        aria-label={t('Next')}
        className="flex h-9 w-9 items-center justify-center"
      >
        <SkipForward size={22} weight="fill" />
      </button>
      <div className="absolute bottom-0 left-2.5 right-2.5 h-0.5 overflow-hidden rounded-full bg-white/15">
        <div className="h-full w-full origin-left bg-asio-text" style={{ transform: `scaleX(${progress / 100})` }} />
      </div>
    </div>
  );
}

function NowPlaying() {
  const currentTrack = useAppStore((s) => s.currentTrack);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const isBuffering = useAppStore((s) => s.isBuffering);
  const currentTimeMs = useAppStore((s) => s.currentTimeMs);
  const durationMs = useAppStore((s) => s.durationMs);
  const isShuffled = useAppStore((s) => s.isShuffled);
  const repeatMode = useAppStore((s) => s.repeatMode);
  const fullscreenTab = useAppStore((s) => s.fullscreenTab);
  const favorites = useAppStore((s) => s.library.favorites);
  const playbackError = useAppStore((s) => s.playbackError);
  const togglePlayPause = useAppStore((s) => s.togglePlayPause);
  const seekTo = useAppStore((s) => s.seekTo);
  const skipNext = useAppStore((s) => s.skipNext);
  const skipPrevious = useAppStore((s) => s.skipPrevious);
  const toggleShuffle = useAppStore((s) => s.toggleShuffle);
  const cycleRepeat = useAppStore((s) => s.cycleRepeat);
  const closeFullscreen = useAppStore((s) => s.closeFullscreen);
  const setFullscreenTab = useAppStore((s) => s.setFullscreenTab);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);

  const { lines, isSynced } = useSyncedLyrics(currentTrack);
  const lyricTimeMs = useLiveTimeMs(isSynced);
  const activeIdx = isSynced ? findActiveLyricIndex(lines, lyricTimeMs) : -1;
  const activeRef = useRef<HTMLButtonElement | null>(null);
  const manualScrollUntilRef = useRef(0);
  const showLyrics = fullscreenTab === 'lyrics';
  const scrub = useSeekScrub(currentTimeMs, currentTrack?.canonicalId, seekTo);

  const pauseAutoScroll = () => {
    manualScrollUntilRef.current = Date.now() + 5000;
  };

  useEffect(() => {
    manualScrollUntilRef.current = 0;
  }, [currentTrack?.canonicalId]);

  useEffect(() => {
    if (!isSynced || !showLyrics || !activeRef.current) return;
    if (Date.now() < manualScrollUntilRef.current) return;
    activeRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeIdx, showLyrics, isSynced]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeFullscreen();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeFullscreen]);

  if (!currentTrack) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-asio-muted">
        <button type="button" onClick={closeFullscreen}>
          {t('Go back')}
        </button>
      </div>
    );
  }

  const isFav = favorites.some((f) => f.canonicalId === currentTrack.canonicalId);
  const previewIdx = activeIdx >= 0 ? activeIdx : 0;

  return (
    <section aria-label={t('Now playing')} className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#3b1d6e] via-[#1a0f2e] to-asio-bg" />
      <div className="relative flex min-h-0 flex-1 flex-col px-6 pb-6 pt-2">
        <div className="flex items-center justify-between text-xs text-white/75">
          <button type="button" onClick={closeFullscreen} aria-label={t('Minimize')} className="p-1">
            <CaretDown size={22} />
          </button>
          <b className="font-semibold tracking-wide">{t('Now playing')}</b>
          <span className="w-[30px]" aria-hidden="true" />
        </div>

        {showLyrics ? (
          <div
            onWheel={pauseAutoScroll}
            onTouchMove={pauseAutoScroll}
            onPointerDown={(e) => {
              if (e.target === e.currentTarget) pauseAutoScroll();
            }}
            className="mt-6 min-h-0 flex-1 space-y-4 overflow-y-auto pb-6"
          >
            {lines.length === 0 ? (
              <div className="pt-8 text-lg font-semibold text-white/60">{t('No lyrics found for this song.')}</div>
            ) : isSynced ? (
              lines.map((line, i) => (
                <button
                  key={`${line.timeMs}-${i}`}
                  ref={i === activeIdx ? activeRef : null}
                  type="button"
                  onClick={() => seekTo(line.timeMs)}
                  className={`block w-full text-left text-[24px] font-bold leading-tight tracking-[-0.02em] ${
                    i === activeIdx ? 'text-white' : i < activeIdx ? 'text-white/25' : 'text-white/45'
                  }`}
                >
                  {line.text}
                </button>
              ))
            ) : (
              lines.map((line, i) => (
                <p key={i} className="text-[18px] font-medium leading-[1.55] text-white/80">
                  {line.text}
                </p>
              ))
            )}
          </div>
        ) : (
          <div className="mx-auto mt-6 aspect-square w-full max-w-[320px] overflow-hidden rounded-2xl shadow-[0_30px_70px_rgba(0,0,0,0.5)]">
            {currentTrack.artworkUrl ? (
              <img src={currentTrack.artworkUrl} alt={currentTrack.title} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-asio-elevated text-asio-faint">
                <MusicNote size={56} />
              </div>
            )}
          </div>
        )}

        <div className="mt-6 flex items-center">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[22px] font-bold tracking-[-0.02em]">{currentTrack.title}</div>
            <div className="truncate text-[15px] text-white/70">{formatArtists(currentTrack.artists)}</div>
            {playbackError && <div className="mt-1 text-xs text-amber-300">{playbackError}</div>}
          </div>
          <button
            type="button"
            onClick={() => void toggleFavorite(currentTrack)}
            aria-label={isFav ? t('Remove from Liked Songs') : t('Like')}
            aria-pressed={isFav}
            className={`asio-press ${isFav ? 'text-asio-accent' : 'text-white/70'}`}
          >
            <LikeHeart trackId={currentTrack.canonicalId} isFavorite={isFav} size={26} />
          </button>
        </div>

        <div className="mt-5">
          <input
            type="range"
            aria-label={t('Seek position')}
            min={0}
            max={Math.max(durationMs, 1)}
            value={Math.min(scrub.displayMs, Math.max(durationMs, 1))}
            onPointerDown={scrub.onPointerDown}
            onChange={(e) => scrub.onChange(Number(e.target.value))}
            className="asio-slider asio-slider-touch w-full"
          />
          <div className="mt-1 flex justify-between text-[11.5px] tabular-nums text-white/60">
            <span>{formatDuration(scrub.displayMs)}</span>
            <span>{formatDuration(durationMs)}</span>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between text-white/85">
          <button type="button" onClick={toggleShuffle} aria-label={t('Shuffle')} aria-pressed={isShuffled} className={`asio-press ${isShuffled ? 'text-asio-accent' : ''}`}>
            <Shuffle size={24} />
          </button>
          <button type="button" onClick={skipPrevious} aria-label={t('Previous')} className="asio-press">
            <SkipBack size={30} weight="fill" />
          </button>
          <button
            type="button"
            onClick={togglePlayPause}
            aria-label={isPlaying ? t('Pause') : t('Play')}
            className="asio-press flex h-16 w-16 items-center justify-center rounded-full bg-asio-text text-asio-bg"
          >
            {isBuffering ? (
              <span className="h-4 w-4 animate-pulse rounded-full bg-asio-bg" />
            ) : isPlaying ? (
              <Pause size={26} weight="fill" />
            ) : (
              <Play size={26} weight="fill" className="ml-1" />
            )}
          </button>
          <button type="button" onClick={skipNext} aria-label={t('Next')} className="asio-press">
            <SkipForward size={30} weight="fill" />
          </button>
          <button
            type="button"
            onClick={cycleRepeat}
            aria-label={t('Repeat')}
            className={`asio-press ${repeatMode !== 'off' ? 'text-asio-accent' : ''}`}
          >
            {repeatMode === 'one' ? <RepeatOnce size={24} /> : <Repeat size={24} />}
          </button>
        </div>

        <div className="mt-5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <SourceMenu hideCodec />
            <DeviceControlPopover />
          </div>
          <button
            type="button"
            onClick={() => setFullscreenTab(showLyrics ? 'artwork' : 'lyrics')}
            aria-label={t('Lyrics')}
            aria-pressed={showLyrics}
            className={showLyrics ? 'text-asio-accent' : 'text-white/80'}
          >
            <MicrophoneStage size={22} weight={showLyrics ? 'fill' : 'regular'} />
          </button>
        </div>

        {!showLyrics && lines.length > 0 && (
          <button
            type="button"
            onClick={() => setFullscreenTab('lyrics')}
            className="mt-auto rounded-2xl bg-violet-400/[0.18] p-4 text-left"
          >
            <div className="flex items-center justify-between text-[13px] font-semibold">
              {t('Lyrics')}
              <ArrowsOutSimple size={16} className="text-white/70" />
            </div>
            <div className={`mt-2.5 truncate text-[17px] font-bold ${isSynced ? 'text-white' : 'text-white/80'}`}>
              {lines[previewIdx]?.text}
            </div>
            {lines[previewIdx + 1] && (
              <div className={`mt-1 truncate text-[17px] font-bold ${isSynced ? 'text-white/45' : 'text-white/80'}`}>
                {lines[previewIdx + 1].text}
              </div>
            )}
          </button>
        )}
      </div>
    </section>
  );
}
