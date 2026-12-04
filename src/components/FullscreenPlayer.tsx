import { t } from '../../electron/i18n';
import { thumbUrl } from '../lib/artwork';
import { useEffect, useRef } from 'react';
import { ArrowsInSimple, Disc, MicrophoneStage, MusicNote, UserCircle } from '@phosphor-icons/react';
import { findActiveLyricIndex, getTrackVisualMeta } from '../data/demoContent';
import { useLiveTimeMs } from '../hooks/useLiveTime';
import { useSyncedLyrics } from '../hooks/useSyncedLyrics';
import { useAppStore, type FullscreenTab } from '../store/useAppStore';
import { formatArtists } from '../types/asio';

const MODES: Array<{ id: FullscreenTab; label: string; icon: typeof Disc }> = [
  { id: 'artwork', label: t('Cover'), icon: Disc },
  { id: 'artist', label: t('Artist'), icon: UserCircle },
  { id: 'lyrics', label: t('Lyrics'), icon: MicrophoneStage }
];

/** Immersive fullscreen player: Cover / Artist / Lyrics. Press Esc to exit. */
export function FullscreenPlayer() {
  const currentTrack = useAppStore((s) => s.currentTrack);
  const currentTimeMs = useAppStore((s) => s.currentTimeMs);
  const activeTab = useAppStore((s) => s.fullscreenTab);
  const setFullscreenTab = useAppStore((s) => s.setFullscreenTab);
  const closeFullscreen = useAppStore((s) => s.closeFullscreen);
  const seekTo = useAppStore((s) => s.seekTo);
  const isPlaying = useAppStore((s) => s.isPlaying);

  const visualMeta = getTrackVisualMeta(currentTrack);
  const { lines, isSynced, isLoading } = useSyncedLyrics(currentTrack);
  const lyricTimeMs = useLiveTimeMs(isSynced && activeTab === 'lyrics');
  const activeLineIndex = isSynced ? findActiveLyricIndex(lines, lyricTimeMs) : -1;
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const manualScrollUntilRef = useRef(0);

  const pauseAutoScroll = () => {
    manualScrollUntilRef.current = Date.now() + 5000;
  };

  useEffect(() => {
    manualScrollUntilRef.current = 0;
  }, [currentTrack?.canonicalId]);

  useEffect(() => {
    if (!isSynced || activeTab !== 'lyrics' || !activeLineRef.current) return;
    if (Date.now() < manualScrollUntilRef.current) return;
    activeLineRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeLineIndex, activeTab, isSynced]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const s = useAppStore.getState();
      if (s.altSourceTrack || s.infoTrack || s.isShortcutsOpen || s.spotifyFallbackPrompt) return;
      closeFullscreen();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeFullscreen]);

  const artists = currentTrack ? formatArtists(currentTrack.artists) : '';

  return (
    <section
      aria-label={t('Fullscreen player')}
      className="theme-dark asio-fullscreen-enter relative mx-3 mt-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-[14px] bg-[#0d0d10] select-none"
    >
      {/* Thin strip for dragging the frameless window */}
      <div className="app-drag absolute inset-x-0 top-0 z-10 h-10" aria-hidden="true" />

      <div
        role="tablist"
        aria-label={t('Fullscreen view')}
        className="app-no-drag absolute right-4 top-4 z-20 flex items-center gap-0.5 rounded-xl bg-black/50 p-1 ring-1 ring-inset ring-white/[0.08] backdrop-blur-xl"
      >
        {MODES.map((mode) => {
          const Icon = mode.icon;
          const active = activeTab === mode.id;
          return (
            <button
              key={mode.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFullscreenTab(mode.id)}
              className={`flex h-8 items-center gap-1.5 rounded-[9px] px-3 text-[12.5px] font-medium transition-colors ${
                active ? 'bg-white/[0.14] text-white' : 'text-white/60 hover:text-white'
              }`}
            >
              <Icon size={15} weight={active ? 'fill' : 'regular'} />
              <span className="hidden sm:inline">{mode.label}</span>
            </button>
          );
        })}
        <span className="mx-1 h-[18px] w-px bg-white/[0.12]" />
        <button
          type="button"
          onClick={closeFullscreen}
          aria-label={t('Exit fullscreen')}
          title={t('Exit fullscreen (Esc)')}
          className="flex h-8 w-8 items-center justify-center rounded-[9px] text-white/60 transition-colors hover:text-white"
        >
          <ArrowsInSimple size={16} />
        </button>
      </div>

      {activeTab === 'artwork' && (
        <div key="artwork" className="asio-page-enter relative flex flex-1 flex-col items-center justify-center p-10">
          {currentTrack?.artworkUrl && (
            <img
              src={thumbUrl(currentTrack.artworkUrl, 64)}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute -inset-32 h-[calc(100%+16rem)] w-[calc(100%+16rem)] object-cover opacity-50 blur-[90px] saturate-150"
            />
          )}
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(80%_80%_at_50%_45%,rgba(13,13,16,0.15),rgba(13,13,16,0.85))]" />
          {currentTrack?.artworkUrl ? (
            <img
              key={currentTrack.canonicalId}
              src={currentTrack.artworkUrl}
              alt={currentTrack.title}
              data-playing={isPlaying}
              className="asio-cover-enter asio-fs-cover relative aspect-square w-[min(460px,52vh)] rounded-2xl object-cover shadow-[0_40px_90px_rgba(0,0,0,0.55)]"
            />
          ) : (
            <div key={currentTrack?.canonicalId} className="asio-cover-enter relative flex aspect-square w-[min(420px,50vh)] items-center justify-center rounded-2xl bg-black/30 text-white/40">
              <MusicNote size={72} />
            </div>
          )}
          {currentTrack && (
            <div className="relative mt-8 text-center">
              <div className="text-[30px] font-bold tracking-[-0.03em] text-white">{currentTrack.title}</div>
              <div className="mt-1.5 text-[15px] text-asio-muted">{artists}</div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'artist' && (
        <div key="artist" className="asio-page-enter absolute inset-0">
          <img src={visualMeta.artistBannerUrl} alt={artists || t('Artist')} className="h-full w-full object-cover" />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08080a]/90 via-[#08080a]/20 to-transparent" />
          {currentTrack && (
            <div className="pointer-events-none absolute bottom-11 left-12 right-12">
              <div className="text-[clamp(40px,7vw,76px)] font-bold leading-[0.95] tracking-[-0.045em] text-white">{artists}</div>
              <div className="mt-3 text-[15px] text-white/75">{currentTrack.title}</div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'lyrics' && (
        <div
          key="lyrics"
          className="asio-page-enter flex min-h-0 flex-1 flex-col"
          style={{ background: `linear-gradient(160deg, ${visualMeta.bgColor} 0%, #120a1c 60%, #0d0716 100%)` }}
        >
          {currentTrack && (
            <div className="flex items-center gap-3 px-10 pt-8">
              {currentTrack.artworkUrl && <img src={currentTrack.artworkUrl} alt="" className="h-11 w-11 rounded-lg object-cover" />}
              <div>
                <div className="text-sm font-semibold text-white">{currentTrack.title}</div>
                <div className="text-[12.5px] text-white/55">{artists}</div>
              </div>
            </div>
          )}
          <div
            onWheel={pauseAutoScroll}
            onTouchMove={pauseAutoScroll}
            onPointerDown={(e) => {
              if (e.target === e.currentTarget) pauseAutoScroll();
            }}
            className="min-h-0 flex-1 overflow-y-auto px-10 pb-32 pt-10 md:pl-[16%] md:pr-[12%]"
          >
            {!currentTrack ? (
              <div className="pt-10 text-2xl font-bold text-white/50">{t('Play a song to see lyrics.')}</div>
            ) : isLoading ? (
              <div className="space-y-6">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="asio-skeleton h-10 w-2/3 rounded-lg" />
                ))}
              </div>
            ) : lines.length === 0 ? (
              <div className="pt-10 text-2xl font-bold text-white/60">{t('No lyrics found for this song.')}</div>
            ) : isSynced ? (
              <div className="space-y-6">
                {lines.map((line, idx) => {
                  const isActive = idx === activeLineIndex;
                  const isPast = activeLineIndex >= 0 && idx < activeLineIndex;
                  return (
                    <button
                      key={`${line.timeMs}-${idx}`}
                      ref={isActive ? activeLineRef : null}
                      type="button"
                      onClick={() => seekTo(line.timeMs)}
                      className={`block w-full text-left text-[clamp(28px,3.4vw,44px)] font-bold leading-[1.15] tracking-[-0.03em] transition-colors duration-300 ${
                        isActive ? 'text-white' : isPast ? 'text-white/20 hover:text-white/60' : 'text-white/35 hover:text-white/75'
                      }`}
                    >
                      {line.text}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-4">
                {lines.map((line, idx) => (
                  <p key={idx} className="text-[clamp(20px,2.2vw,28px)] font-medium leading-[1.55] text-white/80">
                    {line.text}
                  </p>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
