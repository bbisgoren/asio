import { t } from '../../electron/i18n';
import { thumbUrl } from '../lib/artwork';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMenuKeyboard } from '../hooks/useMenuKeyboard';
import {
  ArrowDown,
  ArrowUp,
  ArrowsClockwise,
  CaretRight,
  Disc,
  LinkSimple,
  MicrophoneStage,
  Clock,
  DotsThree,
  FolderOpen,
  Heart,
  Info,
  ListPlus,
  MusicNote,
  Pause,
  Play,
  Plus,
  Queue,
  Trash
} from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore';
import { LikeHeart, PlayingBars } from './MicroAnimations';
import { formatArtists, formatDuration, type Track } from '../types/asio';
import { AppleMusicGlyph, SpotifyGlyph, YouTubeMusicGlyph } from './PlatformIcons';

interface TrackListProps {
  tracks: Track[];
  playlistIdForRemoval?: string;
  isLocalLibrary?: boolean;
  stickyTopClass?: string;
  /** When provided, rows can be reordered by dragging or via the menu. */
  onReorder?: (canonicalIds: string[]) => void;
}

interface ActiveMenu {
  track: Track;
  x: number;
  y: number;
}

const MENU_WIDTH = 236;

// On narrow screens only the options button stays visible; liking is done from the menu.
const GRID =
  'gap-2.5 sm:gap-4 grid-cols-[24px_minmax(0,1fr)_28px_40px] sm:grid-cols-[32px_minmax(0,1.6fr)_84px_52px] lg:grid-cols-[32px_minmax(0,1.6fr)_minmax(0,1fr)_84px_52px]';

export function TrackList({
  tracks,
  playlistIdForRemoval,
  isLocalLibrary = false,
  stickyTopClass = 'top-0',
  onReorder
}: TrackListProps) {
  const dragFrom = useRef<number | null>(null);
  const move = (from: number, to: number) => {
    if (!onReorder || from === to || to < 0 || to >= tracks.length) return;
    const ids = tracks.map((tr) => tr.canonicalId);
    ids.splice(to, 0, ...ids.splice(from, 1));
    onReorder(ids);
  };
  const currentTrack = useAppStore((s) => s.currentTrack);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const isElectron = useAppStore((s) => s.isElectron);
  const demoMode = useAppStore((s) => s.settings.demoMode);
  const library = useAppStore((s) => s.library);
  const advancedMode = useAppStore((s) => s.settings.advancedMode);
  const showTechnical = useAppStore((s) => s.settings.showQualityBadge);

  const playQueue = useAppStore((s) => s.playQueue);
  const playNext = useAppStore((s) => s.playNext);
  const addToQueue = useAppStore((s) => s.addToQueue);
  const togglePlayPause = useAppStore((s) => s.togglePlayPause);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const createPlaylist = useAppStore((s) => s.createPlaylist);
  const addToPlaylist = useAppStore((s) => s.addToPlaylist);
  const removeFromPlaylist = useAppStore((s) => s.removeFromPlaylist);
  const removeLocalTrack = useAppStore((s) => s.removeLocalTrack);
  const showTrackInFolder = useAppStore((s) => s.showTrackInFolder);
  const openAltSourceModal = useAppStore((s) => s.openAltSourceModal);
  const openTrackInfo = useAppStore((s) => s.openTrackInfo);
  const openArtist = useAppStore((s) => s.openArtist);
  const openAlbum = useAppStore((s) => s.openAlbum);
  const showToast = useAppStore((s) => s.showToast);

  const [menu, setMenu] = useState<ActiveMenu | null>(null);
  const [playlistSubOpen, setPlaylistSubOpen] = useState(false);
  const [creatingNewPl, setCreatingNewPl] = useState(false);
  const [newPlTitle, setNewPlTitle] = useState('');
  const [playlistQuery, setPlaylistQuery] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const favSet = new Set(library.favorites.map((t) => t.canonicalId));
  const onMenuKeyDown = useMenuKeyboard(menu !== null, menuRef);
  const query = playlistQuery.trim().toLocaleLowerCase('tr-TR');
  const writablePlaylists = library.playlists.filter(
    (playlist) => playlist.source !== 'YOUTUBE_MUSIC' && playlist.canAddTracks !== false &&
      playlist.title.toLocaleLowerCase('tr-TR').includes(query)
  );

  const closeMenu = () => {
    setMenu(null);
    setPlaylistSubOpen(false);
    setCreatingNewPl(false);
    setNewPlTitle('');
    setPlaylistQuery('');
  };

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) closeMenu();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu();
    };
    // Only close if an ancestor scrolling container of the track list scrolls.
    // Scrolling inside the menu itself or auto-scrolling lyrics should not close the menu.
    const onScroll = (e: Event) => {
      if ((e.target as Node).contains(rootRef.current)) closeMenu();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', closeMenu);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', closeMenu);
    };
  }, [menu]);

  // Measure actual size on each render to keep the menu within the window ("Add to playlist" expands it).
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!menu || !el) return;
    const margin = 8;
    const { offsetWidth: width, offsetHeight: height } = el;
    const x = menu.x + width > window.innerWidth - margin ? menu.x - width : menu.x;
    el.style.left = `${Math.max(margin, Math.min(x, window.innerWidth - width - margin))}px`;
    el.style.top = `${Math.max(margin, Math.min(menu.y, window.innerHeight - height - margin))}px`;
  });

  const openMenuAt = (track: Track, clientX: number, clientY: number) => {
    setPlaylistSubOpen(false);
    setCreatingNewPl(false);
    setNewPlTitle('');
    setMenu({ track, x: clientX, y: clientY });
  };

  const handleCreateAndAdd = async () => {
    if (!menu) return;
    const title = newPlTitle.trim() || t('New playlist');
    const targetTrack = menu.track;
    closeMenu();
    const created = await createPlaylist(title);
    if (created) {
      await addToPlaylist(created.id, targetTrack);
    }
  };

  return (
    <div ref={rootRef} className="w-full">
      <div
        className={`frosted-bar sticky ${stickyTopClass} z-10 mb-1 grid ${GRID} items-center border-b border-white/[0.06] px-2.5 py-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-asio-faint`}
      >
        <span className="text-right">#</span>
        <span>{t('Title')}</span>
        <span className="hidden lg:block">{t('Album')}</span>
        <span />
        <span className="flex justify-end pr-1" aria-label={t('Duration')}>
          <Clock size={14} />
        </span>
      </div>

      <div className="space-y-0.5">
        {tracks.map((track, idx) => {
          const isCurrent = currentTrack?.canonicalId === track.canonicalId;
          const isFav = favSet.has(track.canonicalId);
          const menuActive = menu?.track.canonicalId === track.canonicalId;

          return (
            <div
              key={`${track.canonicalId}-${idx}`}
              draggable={Boolean(onReorder)}
              onDragStart={(e) => {
                dragFrom.current = idx;
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', track.canonicalId);
              }}
              onDragOver={(e) => {
                if (onReorder && dragFrom.current !== null) e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragFrom.current !== null) move(dragFrom.current, idx);
                dragFrom.current = null;
              }}
              onDragEnd={() => {
                dragFrom.current = null;
              }}
              onDoubleClick={() => void playQueue(tracks, idx)}
              onContextMenu={(e) => {
                e.preventDefault();
                openMenuAt(track, e.clientX, e.clientY);
              }}
              className={`asio-track-row group relative grid h-[52px] ${GRID} items-center rounded-lg px-2.5 transition-colors ${
                isCurrent || menuActive ? 'bg-white/[0.07]' : 'hover:bg-white/[0.05]'
              }`}
            >
              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => (isCurrent ? togglePlayPause() : void playQueue(tracks, idx))}
                  aria-label={isCurrent && isPlaying ? t('Pause') : t('Play {0}', track.title)}
                  className="flex h-7 w-7 items-center justify-center text-asio-muted hover:text-white"
                >
                  {isCurrent ? (
                    <>
                      <PlayingBars
                        isPlaying={isPlaying}
                        className="text-asio-accent group-hover:hidden"
                      />
                      {isPlaying ? (
                        <Pause size={14} weight="fill" className="hidden text-asio-accent group-hover:block" />
                      ) : (
                        <Play size={14} weight="fill" className="hidden text-white group-hover:block" />
                      )}
                    </>
                  ) : (
                    <>
                      <span className="text-[13px] tabular-nums text-asio-faint group-hover:hidden">
                        {idx + 1}
                      </span>
                      <Play size={14} weight="fill" className="hidden text-white group-hover:block" />
                    </>
                  )}
                </button>
              </div>

              <div
                className="flex min-w-0 cursor-pointer items-center gap-3"
                onClick={() => void playQueue(tracks, idx)}
              >
                {track.artworkUrl ? (
                  <img
                    src={thumbUrl(track.artworkUrl, 64)}
                    loading="lazy"
                    decoding="async"
                    alt=""
                    className="h-9 w-9 shrink-0 rounded-md object-cover"
                  />
                ) : (
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-asio-elevated text-asio-faint">
                    <MusicNote size={15} />
                  </div>
                )}
                <div className="min-w-0">
                  <div
                    className={`flex items-center gap-1.5 truncate text-[13.5px] font-medium leading-snug ${
                      isCurrent ? 'text-asio-accent' : 'text-asio-text'
                    }`}
                  >
                    <span className="truncate">{track.title}</span>
                    {(showTechnical || (advancedMode && isLocalLibrary)) && track.localFormat && (
                      <span className="shrink-0 rounded bg-white/[0.08] px-1.5 py-px text-[10px] font-semibold tracking-wide text-asio-muted">
                        {track.localFormat}
                      </span>
                    )}
                    {showTechnical && track.spotifyId && <SpotifyGlyph size={12} />}
                    {showTechnical && track.appleId && <AppleMusicGlyph size={12} />}
                  </div>
                  <div className="truncate text-[12.5px] leading-snug text-asio-faint">
                    {formatArtists(track.artists)}
                  </div>
                </div>
              </div>

              <div className="hidden min-w-0 truncate text-[13px] text-asio-muted lg:block">
                {track.albumTitle ?? ''}
              </div>

              <div className="flex items-center justify-end gap-1">
                <button
                  type="button"
                  onClick={() => void toggleFavorite(track)}
                  className={`asio-press hidden h-7 w-7 items-center justify-center rounded-full sm:flex ${
                    isFav
                      ? 'text-asio-accent opacity-100'
                      : 'text-asio-muted opacity-0 hover:text-white group-hover:opacity-100 focus-visible:opacity-100'
                  }`}
                  aria-label={isFav ? t('Remove from Liked Songs') : t('Like')}
                  title={isFav ? t('Remove from Liked Songs') : t('Like')}
                >
                  <LikeHeart trackId={track.canonicalId} isFavorite={isFav} size={15} />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    if (menuActive) closeMenu();
                    else openMenuAt(track, rect.right - MENU_WIDTH, rect.bottom + 6);
                  }}
                  aria-label={t('Song options')}
                  title={t('Options')}
                  className={`flex h-7 w-7 items-center justify-center rounded-full text-asio-muted transition-opacity hover:bg-white/[0.08] hover:text-white ${
                    menuActive ? 'opacity-100 text-white' : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100'
                  }`}
                >
                  <DotsThree size={18} weight="bold" />
                </button>
              </div>

              <div className="pr-1 text-right text-[12.5px] tabular-nums text-asio-faint">
                {track.durationMs > 0 ? formatDuration(track.durationMs) : '–'}
              </div>
            </div>
          );
        })}
      </div>

      {/* Portaled to body: transformed page containers offset fixed positioning. */}
      {menu && createPortal(
        <div
          ref={menuRef}
          role="menu"
          onKeyDown={onMenuKeyDown}
          aria-label={t('Song menu')}
          style={{ width: MENU_WIDTH }}
          className="fixed z-50 max-h-[calc(100dvh-16px)] overflow-y-auto overscroll-contain rounded-xl bg-asio-popover p-1.5 shadow-2xl ring-1 ring-white/[0.1]"
        >
          <MenuItem
            icon={<Play size={15} />}
            label={t('Play next')}
            onClick={() => {
              playNext(menu.track);
              closeMenu();
            }}
          />
          <MenuItem
            icon={<Queue size={15} />}
            label={t('Add to queue')}
            onClick={() => {
              addToQueue(menu.track);
              closeMenu();
            }}
          />
          <MenuItem
            icon={<Heart size={15} weight={favSet.has(menu.track.canonicalId) ? 'fill' : 'regular'} />}
            label={favSet.has(menu.track.canonicalId) ? t('Remove from Liked Songs') : t('Add to Liked Songs')}
            onClick={() => {
              void toggleFavorite(menu.track);
              closeMenu();
            }}
          />

          <div className="my-1 h-px bg-white/[0.06]" />

          <button
            type="button"
            role="menuitem"
            aria-expanded={playlistSubOpen}
            onClick={() => {
              setPlaylistQuery('');
              setPlaylistSubOpen((v) => !v);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-asio-text transition-colors hover:bg-white/[0.07]"
          >
            <ListPlus size={15} className="shrink-0 text-asio-muted" />
            <span className="flex-1 truncate">{t('Add to playlist')}</span>
            <CaretRight
              size={12}
              className={`text-asio-faint transition-transform ${playlistSubOpen ? 'rotate-90' : ''}`}
            />
          </button>

          {playlistSubOpen && (
            <div className="my-1 space-y-0.5 rounded-lg bg-asio-surface/80 p-1">
              {creatingNewPl ? (
                <div className="flex gap-1 p-1">
                  <input
                    autoFocus
                    value={newPlTitle}
                    onChange={(e) => setNewPlTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleCreateAndAdd();
                      if (e.key === 'Escape') {
                        e.stopPropagation();
                        setCreatingNewPl(false);
                      }
                    }}
                    placeholder={t('New playlist name')}
                    className="h-7 min-w-0 flex-1 rounded-md bg-asio-elevated px-2 text-xs text-white placeholder-asio-faint outline-none focus:ring-1 focus:ring-white/40"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCreateAndAdd()}
                    className="rounded-md bg-asio-accent px-2 text-xs font-semibold text-asio-accent-ink"
                  >
                    {t('Add')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => setCreatingNewPl(true)}
                  className="flex w-full items-center gap-1.5 rounded-md px-2.5 py-1.5 text-left text-[12.5px] text-asio-muted hover:bg-white/[0.08] hover:text-white"
                >
                  <Plus size={13} />
                  {t('Create new playlist…')}
                </button>
              )}
              <input
                type="search"
                aria-label={t('Search playlists')}
                placeholder={t('Search playlists…')}
                value={playlistQuery}
                onChange={(event) => setPlaylistQuery(event.target.value)}
                className="my-1 w-full rounded-md bg-asio-elevated px-2.5 py-1.5 text-xs text-asio-text placeholder-asio-muted focus-visible:outline-2 focus-visible:outline-asio-accent"
              />
              <div className="max-h-44 space-y-0.5 overflow-y-auto overscroll-contain">
                {!writablePlaylists.length && (
                  <p role="status" className="px-2.5 py-1.5 text-xs text-asio-muted">
                    {query ? t('No matching playlists.') : t('No playlists available.')}
                  </p>
                )}
                {writablePlaylists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      void addToPlaylist(pl.id, menu.track);
                      closeMenu();
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] text-asio-text hover:bg-white/[0.08]"
                  >
                    {pl.source === 'SPOTIFY' && <SpotifyGlyph size={11} />}
                    {pl.source === 'YOUTUBE_MUSIC' && <YouTubeMusicGlyph size={11} />}
                    {pl.source === 'APPLE_MUSIC' && <AppleMusicGlyph size={11} />}
                    <span className="truncate">{pl.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="my-1 h-px bg-white/[0.06]" />

          {menu.track.artists
            .filter((artist) => artist.id !== 'sp:unknown')
            .slice(0, 3)
            .map((artist, _i, list) => (
              <MenuItem
                key={artist.id}
                icon={<MicrophoneStage size={15} />}
                label={list.length > 1 ? t('Go to artist: {0}', artist.name) : t('Go to artist')}
                onClick={() => {
                  closeMenu();
                  void openArtist(artist);
                }}
              />
            ))}
          {(menu.track.spotifyAlbumId || menu.track.albumTitle) && (
            <MenuItem
              icon={<Disc size={15} />}
              label={t('Go to album')}
              onClick={() => {
                const track = menu.track;
                closeMenu();
                void openAlbum(track);
              }}
            />
          )}
          {shareUrl(menu.track) && (
            <MenuItem
              icon={<LinkSimple size={15} />}
              label={t('Copy link')}
              onClick={() => {
                const url = shareUrl(menu.track)!;
                closeMenu();
                void navigator.clipboard
                  .writeText(url)
                  .then(() => showToast(t('Link copied')))
                  .catch(() => showToast(t('Could not copy link')));
              }}
            />
          )}

          {!demoMode && !menu.track.localPath && (
            <MenuItem
              icon={<ArrowsClockwise size={15} />}
              label={t('Choose another version…')}
              onClick={() => {
                openAltSourceModal(menu.track);
                closeMenu();
              }}
            />
          )}

          {isElectron && menu.track.localPath && (
            <MenuItem
              icon={<FolderOpen size={15} />}
              label={t('Show in folder')}
              onClick={() => {
                void showTrackInFolder(menu.track.localPath!);
                closeMenu();
              }}
            />
          )}

          <MenuItem
            icon={<Info size={15} />}
            label={t('Song info')}
            onClick={() => {
              openTrackInfo(menu.track);
              closeMenu();
            }}
          />

          {(playlistIdForRemoval || isLocalLibrary) && (
            <>
              <div className="my-1 h-px bg-white/[0.06]" />
              {onReorder &&
                ([[t('Move up'), -1], [t('Move down'), 1]] as const).map(([label, step]) => (
                  <MenuItem
                    key={label}
                    icon={step < 0 ? <ArrowUp size={15} /> : <ArrowDown size={15} />}
                    label={label}
                    onClick={() => {
                      const from = tracks.findIndex((tr) => tr.canonicalId === menu.track.canonicalId);
                      move(from, from + step);
                      closeMenu();
                    }}
                  />
                ))}
              {playlistIdForRemoval && (
                <MenuItem
                  icon={<Trash size={15} />}
                  label={t('Remove from playlist')}
                  danger
                  onClick={() => {
                    void removeFromPlaylist(playlistIdForRemoval, menu.track.canonicalId);
                    closeMenu();
                  }}
                />
              )}
              {isLocalLibrary && (
                <MenuItem
                  icon={<Trash size={15} />}
                  label={t('Remove from My Computer')}
                  danger
                  onClick={() => {
                    void removeLocalTrack(menu.track.canonicalId);
                    closeMenu();
                  }}
                />
              )}
            </>
          )}
        </div>,
        document.body
      )}
    </div>
  );
}

/** Spotify's "Copy song link"; falls back to YouTube Music link when there is no Spotify ID. */
function shareUrl(track: Track): string | null {
  if (track.spotifyId) return `https://open.spotify.com/track/${track.spotifyId}`;
  if (track.ytVideoId) return `https://music.youtube.com/watch?v=${track.ytVideoId}`;
  return null;
}

function MenuItem({
  icon,
  label,
  danger = false,
  onClick
}: {
  icon: React.ReactNode;
  label: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors ${
        danger
          ? 'text-rose-300 hover:bg-rose-500/15 hover:text-rose-200'
          : 'text-asio-text hover:bg-white/[0.07]'
      }`}
    >
      <span className={danger ? 'text-rose-300' : 'text-asio-muted'}>{icon}</span>
      <span className="truncate">{label}</span>
    </button>
  );
}
