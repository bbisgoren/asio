import { t } from '../../electron/i18n';
import { thumbUrl } from '../lib/artwork';
import { useEffect, useRef } from 'react';
import { ArrowsOutSimple, MusicNote, Play, X } from '@phosphor-icons/react';
import { findActiveLyricIndex } from '../data/demoContent';
import { useLiveTimeMs } from '../hooks/useLiveTime';
import { useSyncedLyrics } from '../hooks/useSyncedLyrics';
import { NowPlayingPanel } from './NowPlayingPanel';
import { useAppStore, type RightPanelTab } from '../store/useAppStore';
import { formatArtists, formatDuration, type Track } from '../types/asio';

interface QueueDrawerProps {
  /** Compact layout: dimmed overlay panel above content. */
  overlay?: boolean;
}

/** Right side panel: Up next | Lyrics */
export function QueueDrawer({ overlay = false }: QueueDrawerProps) {
  const isQueueOpen = useAppStore((s) => s.isQueueOpen);
  const toggleQueue = useAppStore((s) => s.toggleQueue);
  const activeTab = useAppStore((s) => s.rightPanelTab);
  const setRightPanelTab = useAppStore((s) => s.setRightPanelTab);
  const currentTrack = useAppStore((s) => s.currentTrack);
  const currentTimeMs = useAppStore((s) => s.currentTimeMs);
  const queue = useAppStore((s) => s.queue);
  const currentIndex = useAppStore((s) => s.currentIndex);
  const library = useAppStore((s) => s.library);
  const playQueue = useAppStore((s) => s.playQueue);
  const removeFromQueue = useAppStore((s) => s.removeFromQueue);
  const moveInQueue = useAppStore((s) => s.moveInQueue);
  const clearUpcoming = useAppStore((s) => s.clearUpcoming);
  const autoplay = useAppStore((s) => s.settings.autoplay);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const dragFrom = useRef<number | null>(null);
  const seekTo = useAppStore((s) => s.seekTo);
  const openFullscreen = useAppStore((s) => s.openFullscreen);
  const openTrackInfo = useAppStore((s) => s.openTrackInfo);

  const { lines: syncedLyrics, isSynced, isLoading: isLyricsLoading } = useSyncedLyrics(currentTrack);
  const lyricTimeMs = useLiveTimeMs(isSynced && isQueueOpen && activeTab === 'lyrics');
  const activeLyricIdx = isSynced ? findActiveLyricIndex(syncedLyrics, lyricTimeMs) : -1;
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);
  const manualScrollUntilRef = useRef(0);

  const pauseAutoScroll = () => {
    manualScrollUntilRef.current = Date.now() + 5000;
  };

  useEffect(() => {
    manualScrollUntilRef.current = 0;
  }, [currentTrack?.canonicalId]);

  useEffect(() => {
    if (!isSynced || !isQueueOpen || activeTab !== 'lyrics' || !activeLyricRef.current) return;
    if (Date.now() < manualScrollUntilRef.current) return;
    activeLyricRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeLyricIdx, activeTab, isQueueOpen, isSynced]);

  if (!isQueueOpen) return null;

  const upcoming = currentIndex >= 0 ? queue.slice(currentIndex + 1) : [];
  const tabs: Array<{ id: RightPanelTab; label: string }> = [
    { id: 'now', label: t('Playing') },
    { id: 'upnext', label: t('Up next') },
    { id: 'lyrics', label: t('Lyrics') }
  ];

  const panel = (
    <aside
      aria-label={t('Side panel')}
      className={`asio-drawer-enter flex min-h-0 flex-col rounded-[14px] p-4 select-none ${
        overlay
          ? 'absolute bottom-2 right-2 top-2 z-30 w-[320px] max-w-[calc(100%-16px)] bg-asio-elevated shadow-[-20px_0_60px_rgba(0,0,0,0.5)]'
          : 'w-[344px] shrink-0 bg-asio-surface'
      }`}
    >
      <div className="flex items-center justify-between">
        <div className="flex gap-0.5 rounded-[9px] bg-white/[0.05] p-[3px]" role="tablist" aria-label={t('Side panel')}>
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setRightPanelTab(tab.id)}
                className={`rounded-[7px] px-3 py-1 text-[12.5px] transition-colors ${
                  active ? 'bg-white/[0.1] text-asio-text' : 'text-asio-muted hover:text-asio-text'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => toggleQueue()}
          aria-label={t('Close panel')}
          title={t('Close')}
          className="flex h-7 w-7 items-center justify-center rounded-full text-asio-faint transition-colors hover:bg-white/10 hover:text-white"
        >
          <X size={16} />
        </button>
      </div>

      {activeTab === 'now' && <NowPlayingPanel track={currentTrack} />}

      {activeTab === 'upnext' && (
        <div key="upnext" className="asio-page-enter mt-4 min-h-0 flex-1 overflow-y-auto">
          {currentTrack && (
            <>
              <div className="mb-1.5 px-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-asio-faint">{t('Now playing')}</div>
              <TrackRow track={currentTrack} highlighted />
            </>
          )}
          <div className="mb-1.5 mt-4 flex items-center justify-between px-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-asio-faint">{t('Up next')}</span>
            {upcoming.length > 0 && (
              <button type="button" onClick={clearUpcoming} className="text-[11.5px] text-asio-muted hover:text-white">
                {t('Clear')}
              </button>
            )}
          </div>
          {upcoming.length === 0 ? (
            <div className="px-1.5 py-4 text-xs text-asio-faint">{t('No more songs in queue.')}</div>
          ) : (
            upcoming.map((track, idx) => (
              <div
                key={`${track.canonicalId}-${idx}`}
                draggable
                onDragStart={(e) => {
                  dragFrom.current = currentIndex + 1 + idx;
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', track.canonicalId);
                }}
                onDragOver={(e) => dragFrom.current !== null && e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragFrom.current !== null) moveInQueue(dragFrom.current, currentIndex + 1 + idx);
                  dragFrom.current = null;
                }}
                onDragEnd={() => {
                  dragFrom.current = null;
                }}
              >
                <TrackRow
                  track={track}
                  onClick={() => void playQueue(queue, currentIndex + 1 + idx)}
                  onRemove={() => removeFromQueue(currentIndex + 1 + idx)}
                  onContextMenu={() => openTrackInfo(track)}
                />
              </div>
            ))
          )}
          <label className="mt-4 flex items-center justify-between gap-3 border-t border-white/[0.06] px-1.5 pt-3 text-xs text-asio-muted">
            {t('Play similar songs when queue ends')}
            <input type="checkbox" checked={autoplay} onChange={() => void updateSettings({ autoplay: !autoplay })} />
          </label>
        </div>
      )}

      {activeTab === 'lyrics' && (
        <div key="lyrics" className="asio-page-enter flex min-h-0 flex-1 flex-col">
          {currentTrack && (
            <div className="mt-4 flex items-center gap-3">
              <Cover track={currentTrack} size="h-11 w-11" />
              <div className="min-w-0">
                <div className="truncate text-[13.5px] font-semibold text-asio-text">{currentTrack.title}</div>
                <div className="truncate text-xs text-asio-faint">{formatArtists(currentTrack.artists)}</div>
              </div>
            </div>
          )}
          <div
            onWheel={pauseAutoScroll}
            onTouchMove={pauseAutoScroll}
            onPointerDown={(e) => {
              if (e.target === e.currentTarget) pauseAutoScroll();
            }}
            className="mt-5 min-h-0 flex-1 overflow-y-auto pr-1"
          >
            {!currentTrack ? (
              <div className="py-6 text-sm text-asio-faint">{t('Play a song to see lyrics.')}</div>
            ) : isLyricsLoading ? (
              <div className="space-y-3">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="asio-skeleton h-5 w-4/5 rounded" />
                ))}
              </div>
            ) : syncedLyrics.length > 0 ? (
              isSynced ? (
                <div className="space-y-3.5 pb-10">
                  {syncedLyrics.map((line, i) => {
                    const isActive = i === activeLyricIdx;
                    const isPast = activeLyricIdx >= 0 && i < activeLyricIdx;
                    return (
                      <button
                        key={`${line.timeMs}-${i}`}
                        ref={isActive ? activeLyricRef : null}
                        type="button"
                        onClick={() => seekTo(line.timeMs)}
                        className={`block w-full text-left text-[19px] font-semibold leading-[1.3] tracking-[-0.015em] transition-colors ${
                          isActive ? 'text-white' : isPast ? 'text-white/25 hover:text-white/60' : 'text-white/40 hover:text-white/75'
                        }`}
                      >
                        {line.text}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-3 pb-10">
                  {syncedLyrics.map((line, i) => (
                    <p key={i} className="text-[15.5px] leading-[1.6] text-white/80">
                      {line.text}
                    </p>
                  ))}
                </div>
              )
            ) : (
              <div className="py-6 text-sm text-asio-faint">{t('No lyrics found for this song.')}</div>
            )}
          </div>
          {currentTrack && (
            <div className="flex justify-end border-t border-white/[0.06] pt-3">
              <button
                type="button"
                onClick={() => openFullscreen('lyrics')}
                className="flex items-center gap-1.5 text-xs font-medium text-asio-muted transition-colors hover:text-white"
              >
                <ArrowsOutSimple size={14} />
                {t('Fullscreen')}
              </button>
            </div>
          )}
        </div>
      )}

    </aside>
  );

  if (!overlay) return panel;
  return (
    <>
      <div
        className="asio-modal-backdrop absolute inset-0 z-20 rounded-[14px] bg-black/55"
        onClick={() => toggleQueue()}
        aria-hidden="true"
      />
      {panel}
    </>
  );
}

function Cover({ track, size }: { track: Track; size: string }) {
  return track.artworkUrl ? (
    <img src={thumbUrl(track.artworkUrl, 64)} loading="lazy" decoding="async" alt="" className={`${size} shrink-0 rounded-md object-cover`} />
  ) : (
    <div className={`${size} flex shrink-0 items-center justify-center rounded-md bg-asio-elevated text-asio-faint`}>
      <MusicNote size={16} />
    </div>
  );
}

function TrackRow({
  track,
  highlighted = false,
  onClick,
  onRemove,
  onContextMenu
}: {
  track: Track;
  highlighted?: boolean;
  onClick?: () => void;
  onRemove?: () => void;
  onContextMenu?: () => void;
}) {
  return (
    <div
      onContextMenu={(e) => {
        if (onContextMenu) {
          e.preventDefault();
          onContextMenu();
        }
      }}
      className={`group flex w-full items-center gap-3 rounded-lg p-1.5 text-left transition-colors ${
        highlighted ? 'bg-asio-accent/10' : 'hover:bg-white/[0.06]'
      }`}
    >
      <button
        type="button"
        onClick={onClick}
        disabled={!onClick}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
      >
        <div className="relative">
          <Cover track={track} size="h-10 w-10" />
          {onClick && (
            <div className="absolute inset-0 flex items-center justify-center rounded-md bg-black/50 opacity-0 transition-opacity group-hover:opacity-100">
              <Play size={14} weight="fill" className="text-white" />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium text-asio-text">{track.title}</div>
          <div className="truncate text-xs text-asio-faint">{formatArtists(track.artists)}</div>
        </div>
      </button>
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label={t('Remove from queue')}
          title={t('Remove from queue')}
          className="hidden h-6 w-6 shrink-0 items-center justify-center rounded-full text-asio-faint hover:bg-white/10 hover:text-white group-hover:flex"
        >
          <X size={13} />
        </button>
      ) : null}
      <span className={`text-xs tabular-nums text-asio-faint ${onRemove ? 'group-hover:hidden' : ''}`}>
        {formatDuration(track.durationMs)}
      </span>
    </div>
  );
}
