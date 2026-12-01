import { thumbUrl } from '../lib/artwork';
import { useEffect, useRef } from 'react';
import { ArrowsOutSimple, MusicNote, Play, X } from '@phosphor-icons/react';
import { findActiveLyricIndex } from '../data/demoContent';
import { useSyncedLyrics } from '../hooks/useSyncedLyrics';
import { useAppStore, type RightPanelTab } from '../store/useAppStore';
import { formatArtists, formatDuration, type Track } from '../types/asio';

interface QueueDrawerProps {
  /** Kompakt düzen: içeriğin üstünde, karartmalı panel. */
  overlay?: boolean;
}

/** Sağ yan panel: Sıradaki | Sözler | Benzer */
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
  const seekTo = useAppStore((s) => s.seekTo);
  const openFullscreen = useAppStore((s) => s.openFullscreen);
  const openTrackInfo = useAppStore((s) => s.openTrackInfo);

  const { lines: syncedLyrics, isLoading: isLyricsLoading } = useSyncedLyrics(currentTrack);
  const activeLyricIdx = findActiveLyricIndex(syncedLyrics, currentTimeMs);
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (isQueueOpen && activeTab === 'lyrics' && activeLyricRef.current) {
      activeLyricRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLyricIdx, activeTab, isQueueOpen]);

  if (!isQueueOpen) return null;

  const upcoming = currentIndex >= 0 ? queue.slice(currentIndex + 1) : [];
  const relatedTracks = Array.from(
    new Map(
      [...library.recentTracks, ...library.favorites, ...library.playlists.flatMap((p) => p.tracks)]
        .filter((t) => t.canonicalId !== currentTrack?.canonicalId)
        .map((t) => [t.canonicalId, t])
    ).values()
  ).slice(0, 8);

  const tabs: Array<{ id: RightPanelTab; label: string }> = [
    { id: 'upnext', label: 'Sıradaki' },
    { id: 'lyrics', label: 'Sözler' },
    { id: 'related', label: 'Benzer' }
  ];

  const panel = (
    <aside
      aria-label="Yan panel"
      className={`asio-drawer-enter flex min-h-0 flex-col rounded-[14px] p-4 select-none ${
        overlay
          ? 'absolute bottom-2 right-2 top-2 z-30 w-[320px] max-w-[calc(100%-16px)] bg-asio-elevated shadow-[-20px_0_60px_rgba(0,0,0,0.5)]'
          : 'w-[344px] shrink-0 bg-asio-surface'
      }`}
    >
      <div className="flex items-center justify-between">
        <div className="flex gap-0.5 rounded-[9px] bg-white/[0.05] p-[3px]" role="tablist" aria-label="Yan panel">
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
          aria-label="Paneli kapat"
          title="Kapat"
          className="flex h-7 w-7 items-center justify-center rounded-full text-asio-faint transition-colors hover:bg-white/10 hover:text-white"
        >
          <X size={16} />
        </button>
      </div>

      {activeTab === 'upnext' && (
        <div key="upnext" className="asio-page-enter mt-4 min-h-0 flex-1 overflow-y-auto">
          {currentTrack && (
            <>
              <div className="mb-1.5 px-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-asio-faint">Şimdi çalıyor</div>
              <TrackRow track={currentTrack} highlighted />
            </>
          )}
          <div className="mb-1.5 mt-4 px-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-asio-faint">Sırada</div>
          {upcoming.length === 0 ? (
            <div className="px-1.5 py-4 text-xs text-asio-faint">Sırada başka şarkı yok.</div>
          ) : (
            upcoming.map((track, idx) => (
              <TrackRow
                key={`${track.canonicalId}-${idx}`}
                track={track}
                onClick={() => void playQueue(queue, currentIndex + 1 + idx)}
                onRemove={() => removeFromQueue(currentIndex + 1 + idx)}
                onContextMenu={() => openTrackInfo(track)}
              />
            ))
          )}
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
          <div className="mt-5 min-h-0 flex-1 overflow-y-auto pr-1">
            {!currentTrack ? (
              <div className="py-6 text-sm text-asio-faint">Sözleri görmek için bir şarkı çal.</div>
            ) : isLyricsLoading ? (
              <div className="space-y-3">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="asio-skeleton h-5 w-4/5 rounded" />
                ))}
              </div>
            ) : syncedLyrics.length > 0 ? (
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
              <div className="py-6 text-sm text-asio-faint">Bu şarkının sözleri bulunamadı.</div>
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
                Tam ekran
              </button>
            </div>
          )}
        </div>
      )}

      {activeTab === 'related' && (
        <div key="related" className="asio-page-enter mt-4 min-h-0 flex-1 overflow-y-auto">
          {relatedTracks.length === 0 ? (
            <div className="px-1.5 py-4 text-xs text-asio-faint">Henüz öneri yok.</div>
          ) : (
            relatedTracks.map((track, idx) => (
              <TrackRow key={track.canonicalId} track={track} onClick={() => void playQueue(relatedTracks, idx)} />
            ))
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
          aria-label="Sıradan çıkar"
          title="Sıradan çıkar"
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
