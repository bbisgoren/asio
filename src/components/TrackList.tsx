import { useEffect, useRef, useState } from 'react';
import {
  ArrowsClockwise,
  CaretRight,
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
import { formatArtists, formatDuration, type Track } from '../types/asio';
import { AppleMusicGlyph, SpotifyGlyph, YouTubeMusicGlyph } from './PlatformIcons';

interface TrackListProps {
  tracks: Track[];
  playlistIdForRemoval?: string;
  isLocalLibrary?: boolean;
  stickyTopClass?: string;
}

interface ActiveMenu {
  track: Track;
  x: number;
  y: number;
}

const GRID =
  'grid-cols-[32px_minmax(0,1.6fr)_84px_52px] lg:grid-cols-[32px_minmax(0,1.6fr)_minmax(0,1fr)_84px_52px]';

export function TrackList({
  tracks,
  playlistIdForRemoval,
  isLocalLibrary = false,
  stickyTopClass = 'top-0'
}: TrackListProps) {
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

  const [menu, setMenu] = useState<ActiveMenu | null>(null);
  const [playlistSubOpen, setPlaylistSubOpen] = useState(false);
  const [creatingNewPl, setCreatingNewPl] = useState(false);
  const [newPlTitle, setNewPlTitle] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);

  const favSet = new Set(library.favorites.map((t) => t.canonicalId));
  const writablePlaylists = library.playlists;

  const closeMenu = () => {
    setMenu(null);
    setPlaylistSubOpen(false);
    setCreatingNewPl(false);
    setNewPlTitle('');
  };

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) closeMenu();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu();
    };
    const onScroll = () => closeMenu();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [menu]);

  const openMenuAt = (track: Track, clientX: number, clientY: number) => {
    const menuWidth = 236;
    const menuHeight = 310;
    const safeX = Math.max(12, Math.min(clientX, window.innerWidth - menuWidth - 12));
    const safeY = Math.max(12, Math.min(clientY, window.innerHeight - menuHeight - 12));
    setPlaylistSubOpen(false);
    setCreatingNewPl(false);
    setNewPlTitle('');
    setMenu({ track, x: safeX, y: safeY });
  };

  const handleCreateAndAdd = async () => {
    if (!menu) return;
    const title = newPlTitle.trim() || 'Yeni liste';
    const targetTrack = menu.track;
    closeMenu();
    const created = await createPlaylist(title);
    if (created) {
      await addToPlaylist(created.id, targetTrack);
    }
  };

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
          const menuActive = menu?.track.canonicalId === track.canonicalId;

          return (
            <div
              key={`${track.canonicalId}-${idx}`}
              onDoubleClick={() => void playQueue(tracks, idx)}
              onContextMenu={(e) => {
                e.preventDefault();
                openMenuAt(track, e.clientX, e.clientY);
              }}
              className={`group relative grid h-[52px] ${GRID} items-center gap-4 rounded-lg px-2.5 transition-colors ${
                isCurrent || menuActive ? 'bg-white/[0.07]' : 'hover:bg-white/[0.05]'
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
                      <span
                        className={`text-[13px] tabular-nums group-hover:hidden ${
                          isCurrent ? 'text-asio-accent' : 'text-asio-faint'
                        }`}
                      >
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
                    src={track.artworkUrl}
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
                    {advancedMode && (isLocalLibrary || showTechnical) && track.localFormat && (
                      <span className="shrink-0 rounded bg-white/[0.08] px-1.5 py-px text-[10px] font-semibold tracking-wide text-asio-muted">
                        {track.localFormat}
                      </span>
                    )}
                    {advancedMode && showTechnical && track.spotifyId && <SpotifyGlyph size={12} />}
                    {advancedMode && showTechnical && track.appleId && <AppleMusicGlyph size={12} />}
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
                  className={`flex h-7 w-7 items-center justify-center rounded-full transition-opacity ${
                    isFav
                      ? 'text-asio-accent opacity-100'
                      : 'text-asio-muted opacity-0 hover:text-white group-hover:opacity-100 focus-visible:opacity-100'
                  }`}
                  aria-label={isFav ? 'Beğenilenlerden çıkar' : 'Beğen'}
                  title={isFav ? 'Beğenilenlerden çıkar' : 'Beğen'}
                >
                  <Heart size={15} weight={isFav ? 'fill' : 'regular'} />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    if (menuActive) closeMenu();
                    else openMenuAt(track, rect.right - 220, rect.bottom + 6);
                  }}
                  aria-label="Şarkı seçenekleri"
                  title="Seçenekler"
                  className={`flex h-7 w-7 items-center justify-center rounded-full text-asio-muted transition-opacity hover:bg-white/[0.08] hover:text-white ${
                    menuActive ? 'opacity-100 text-white' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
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

      {menu && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Şarkı menüsü"
          style={{ left: menu.x, top: menu.y }}
          className="fixed z-50 w-[236px] rounded-xl bg-asio-popover p-1.5 shadow-2xl ring-1 ring-white/[0.1]"
        >
          <MenuItem
            icon={<Play size={15} />}
            label="Sonra çal"
            onClick={() => {
              playNext(menu.track);
              closeMenu();
            }}
          />
          <MenuItem
            icon={<Queue size={15} />}
            label="Sıraya ekle"
            onClick={() => {
              addToQueue(menu.track);
              closeMenu();
            }}
          />
          <MenuItem
            icon={<Heart size={15} weight={favSet.has(menu.track.canonicalId) ? 'fill' : 'regular'} />}
            label={favSet.has(menu.track.canonicalId) ? 'Beğenilenlerden çıkar' : 'Beğenilenlere ekle'}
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
            onClick={() => setPlaylistSubOpen((v) => !v)}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-asio-text transition-colors hover:bg-white/[0.07]"
          >
            <ListPlus size={15} className="shrink-0 text-asio-muted" />
            <span className="flex-1 truncate">Listeye ekle</span>
            <CaretRight
              size={12}
              className={`text-asio-faint transition-transform ${playlistSubOpen ? 'rotate-90' : ''}`}
            />
          </button>

          {playlistSubOpen && (
            <div className="my-1 max-h-44 space-y-0.5 overflow-y-auto rounded-lg bg-asio-surface/80 p-1">
              {writablePlaylists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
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
              {creatingNewPl ? (
                <div className="flex gap-1 p-1">
                  <input
                    autoFocus
                    value={newPlTitle}
                    onChange={(e) => setNewPlTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleCreateAndAdd();
                      if (e.key === 'Escape') setCreatingNewPl(false);
                    }}
                    placeholder="Yeni liste adı"
                    className="h-7 min-w-0 flex-1 rounded-md bg-asio-elevated px-2 text-xs text-white placeholder-asio-faint outline-none focus:ring-1 focus:ring-white/40"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCreateAndAdd()}
                    className="rounded-md bg-asio-accent px-2 text-xs font-semibold text-asio-accent-ink"
                  >
                    Ekle
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setCreatingNewPl(true)}
                  className="flex w-full items-center gap-1.5 rounded-md px-2.5 py-1.5 text-left text-[12.5px] text-asio-muted hover:bg-white/[0.08] hover:text-white"
                >
                  <Plus size={13} />
                  Yeni liste oluştur…
                </button>
              )}
            </div>
          )}

          {!demoMode && !menu.track.localPath && (
            <MenuItem
              icon={<ArrowsClockwise size={15} />}
              label="Farklı sürüm seç…"
              onClick={() => {
                openAltSourceModal(menu.track);
                closeMenu();
              }}
            />
          )}

          {isElectron && menu.track.localPath && (
            <MenuItem
              icon={<FolderOpen size={15} />}
              label="Klasörde göster"
              onClick={() => {
                void showTrackInFolder(menu.track.localPath!);
                closeMenu();
              }}
            />
          )}

          <MenuItem
            icon={<Info size={15} />}
            label="Şarkı bilgisi"
            onClick={() => {
              openTrackInfo(menu.track);
              closeMenu();
            }}
          />

          {(playlistIdForRemoval || isLocalLibrary) && (
            <>
              <div className="my-1 h-px bg-white/[0.06]" />
              {playlistIdForRemoval && (
                <MenuItem
                  icon={<Trash size={15} />}
                  label="Listeden kaldır"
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
                  label="Bilgisayarım'dan kaldır"
                  danger
                  onClick={() => {
                    void removeLocalTrack(menu.track.canonicalId);
                    closeMenu();
                  }}
                />
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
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
