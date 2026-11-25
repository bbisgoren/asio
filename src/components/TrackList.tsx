import { useState } from 'react';
import { Clock, Heart, MusicNote, Pause, Play, Plus, Trash } from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore';
import { formatArtists, formatDuration, type Track } from '../types/asio';
import { AppleMusicGlyph, SpotifyGlyph } from './PlatformIcons';

interface TrackListProps {
  tracks: Track[];
  playlistIdForRemoval?: string;
  stickyTopClass?: string;
}

const GRID = 'grid-cols-[32px_minmax(0,1.6fr)_88px_52px] lg:grid-cols-[32px_minmax(0,1.6fr)_minmax(0,1fr)_88px_52px]';

export function TrackList({ tracks, playlistIdForRemoval, stickyTopClass = 'top-0' }: TrackListProps) {
  const currentTrack = useAppStore((s) => s.currentTrack);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const library = useAppStore((s) => s.library);
  const showTechnical = useAppStore((s) => s.settings.showQualityBadge);
  const playQueue = useAppStore((s) => s.playQueue);
  const togglePlayPause = useAppStore((s) => s.togglePlayPause);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const addToPlaylist = useAppStore((s) => s.addToPlaylist);
  const removeFromPlaylist = useAppStore((s) => s.removeFromPlaylist);

  const [menuTrackId, setMenuTrackId] = useState<string | null>(null);
  const favSet = new Set(library.favorites.map((t) => t.canonicalId));
  const localPlaylists = library.playlists.filter((p) => p.source === 'LOCAL');

  return (
    <div className="w-full">
      <div
        className={`frosted-bar sticky ${stickyTopClass} z-10 mb-1 grid ${GRID} items-center gap-4 border-b border-white/[0.06] px-2.5 py-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-asio-faint`}
      >
        <span className="text-right">#</span>
        <span>Başlık</span>
        <span className="hidden lg:block">Albüm</span>
        <span />
        <span className="flex justify-end pr-1" aria-label="Süre">
          <Clock size={14} />
        </span>
      </div>

      <div className="space-y-0.5">
        {tracks.map((track, idx) => {
          const isCurrent = currentTrack?.canonicalId === track.canonicalId;
          const isFav = favSet.has(track.canonicalId);

          return (
            <div
              key={`${track.canonicalId}-${idx}`}
              onDoubleClick={() => void playQueue(tracks, idx)}
              className={`group relative grid h-[52px] ${GRID} items-center gap-4 rounded-lg px-2.5 transition-colors ${
                isCurrent ? 'bg-white/[0.06]' : 'hover:bg-white/[0.05]'
              }`}
            >
              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => (isCurrent ? togglePlayPause() : void playQueue(tracks, idx))}
                  aria-label={isCurrent && isPlaying ? 'Duraklat' : `${track.title} çal`}
                  className="flex h-7 w-7 items-center justify-center text-asio-muted hover:text-white"
                >
                  {isCurrent && isPlaying ? (
                    <Pause size={14} weight="fill" className="text-asio-accent" />
                  ) : (
                    <>
                      <span className={`text-[13px] tabular-nums group-hover:hidden ${isCurrent ? 'text-asio-accent' : 'text-asio-faint'}`}>
                        {idx + 1}
                      </span>
                      <Play size={14} weight="fill" className="hidden text-white group-hover:block" />
                    </>
                  )}
                </button>
              </div>

              <div className="flex min-w-0 cursor-pointer items-center gap-3" onClick={() => void playQueue(tracks, idx)}>
                {track.artworkUrl ? (
                  <img src={track.artworkUrl} alt="" className="h-9 w-9 shrink-0 rounded-md object-cover" />
                ) : (
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-asio-elevated text-asio-faint">
                    <MusicNote size={15} />
                  </div>
                )}
                <div className="min-w-0">
                  <div className={`flex items-center gap-1.5 truncate text-[13.5px] font-medium leading-snug ${isCurrent ? 'text-asio-accent' : 'text-asio-text'}`}>
                    <span className="truncate">{track.title}</span>
                    {showTechnical && track.spotifyId && <SpotifyGlyph size={12} />}
                    {showTechnical && track.appleId && <AppleMusicGlyph size={12} />}
                  </div>
                  <div className="truncate text-[12.5px] leading-snug text-asio-faint">{formatArtists(track.artists)}</div>
                </div>
              </div>

              <div className="hidden min-w-0 truncate text-[13px] text-asio-muted lg:block">{track.albumTitle ?? ''}</div>

              <div className="flex items-center justify-end gap-1">
                <button
                  type="button"
                  onClick={() => void toggleFavorite(track)}
                  className={`flex h-7 w-7 items-center justify-center rounded-full transition-opacity ${
                    isFav ? 'text-asio-accent opacity-100' : 'text-asio-muted opacity-0 hover:text-white group-hover:opacity-100'
                  }`}
                  aria-label={isFav ? 'Beğenilenlerden çıkar' : 'Beğen'}
                  title={isFav ? 'Beğenilenlerden çıkar' : 'Beğen'}
                >
                  <Heart size={15} weight={isFav ? 'fill' : 'regular'} />
                </button>

                {localPlaylists.length > 0 && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setMenuTrackId(menuTrackId === track.canonicalId ? null : track.canonicalId)}
                      className="flex h-7 w-7 items-center justify-center rounded-full text-asio-muted opacity-0 transition-opacity hover:text-white group-hover:opacity-100"
                      aria-label="Listeye ekle"
                      title="Listeye ekle"
                    >
                      <Plus size={15} />
                    </button>
                    {menuTrackId === track.canonicalId && (
                      <div className="absolute right-0 top-8 z-30 w-52 rounded-xl bg-asio-popover p-1.5 shadow-2xl ring-1 ring-white/[0.08]">
                        <div className="px-2 py-1 text-[11px] font-semibold text-asio-faint">Listeye ekle</div>
                        {localPlaylists.map((pl) => (
                          <button
                            key={pl.id}
                            type="button"
                            onClick={() => {
                              void addToPlaylist(pl.id, track);
                              setMenuTrackId(null);
                            }}
                            className="flex w-full items-center truncate rounded-lg px-2 py-1.5 text-left text-[13px] text-white hover:bg-white/[0.07]"
                          >
                            {pl.title}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {playlistIdForRemoval && (
                  <button
                    type="button"
                    onClick={() => void removeFromPlaylist(playlistIdForRemoval, track.canonicalId)}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-asio-muted opacity-0 transition-opacity hover:text-white group-hover:opacity-100"
                    aria-label="Listeden kaldır"
                    title="Listeden kaldır"
                  >
                    <Trash size={14} />
                  </button>
                )}
              </div>

              <div className="pr-1 text-right text-[12.5px] tabular-nums text-asio-faint">
                {track.durationMs > 0 ? formatDuration(track.durationMs) : '–'}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
