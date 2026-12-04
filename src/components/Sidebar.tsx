import { t } from '../../electron/i18n';
import { thumbUrl } from '../lib/artwork';
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useMenuKeyboard } from '../hooks/useMenuKeyboard';
import {
  ArrowsMerge,
  Compass,
  Desktop,
  Heart,
  House,
  MusicNote,
  GearSix,
  VinylRecord,
  Plus,
  X
} from '@phosphor-icons/react';
import { playlistArtwork, sortPlaylists } from '../lib/playlist';
import { PlaylistContextMenu } from './PlaylistContextMenu';
import { useAppStore } from '../store/useAppStore';
import type { AppView, Playlist } from '../types/asio';
import { AppleMusicGlyph, SpotifyGlyph, YouTubeMusicGlyph } from './PlatformIcons';

function PlaylistSourceIcons({ pl }: { pl: Playlist }) {
  const hasSp = pl.source === 'SPOTIFY' || Boolean(pl.linkedRemoteIds?.spotify);
  const hasAm = pl.source === 'APPLE_MUSIC' || Boolean(pl.linkedRemoteIds?.appleMusic);
  const hasYt = pl.source === 'YOUTUBE_MUSIC';
  if (!hasSp && !hasAm && !hasYt) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {hasSp && <SpotifyGlyph size={11} />}
      {hasYt && <YouTubeMusicGlyph size={11} />}
      {hasAm && <AppleMusicGlyph size={11} />}
    </span>
  );
}

interface SidebarProps {
  /** Compact layout: icons only (64px). */
  compact?: boolean;
}

export function Sidebar({ compact = false }: SidebarProps) {
  const view = useAppStore((s) => s.view);
  const setView = useAppStore((s) => s.setView);
  const library = useAppStore((s) => s.library);
  const spotifyAuth = useAppStore((s) => s.spotifyAuth);
  const appleAuth = useAppStore((s) => s.appleAuth);
  const ytMusicAuth = useAppStore((s) => s.ytMusicAuth);
  const localFilesEnabled = useAppStore((s) => s.settings.localFilesEnabled);
  const openPlaylistDialog = useAppStore((s) => s.openPlaylistDialog);
  const mergePlaylists = useAppStore((s) => s.mergePlaylists);

  const [isMergeOpen, setIsMergeOpen] = useState(false);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const menuPlaylist = menu ? library.playlists.find((p) => p.id === menu.id) : undefined;
  const [compactActionsOpen, setCompactActionsOpen] = useState(false);
  const compactActions = useRef<HTMLDivElement>(null);
  const compactTrigger = useRef<HTMLButtonElement>(null);
  const onCompactActionsKeyDown = useMenuKeyboard(compact && compactActionsOpen, compactActions);

  useEffect(() => {
    if (!compact || !compactActionsOpen) return;
    const onDown = (event: PointerEvent) => {
      if (!compactActions.current?.contains(event.target as Node)) {
        setCompactActionsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCompactActionsOpen(false);
        compactTrigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [compact, compactActionsOpen]);

  useEffect(() => {
    if (!isMergeOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMergeOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMergeOpen]);
  const [mergeTitle, setMergeTitle] = useState(t('New playlist'));
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const handleMergeConfirm = async () => {
    if (selectedIds.length < 2) return;
    await mergePlaylists(mergeTitle.trim() || t('New playlist'), selectedIds);
    setSelectedIds([]);
    setIsMergeOpen(false);
  };

  const navItems: Array<{ view: AppView; label: string; icon: typeof House; active: boolean; isConnections?: boolean }> = [
    { view: { type: 'home' }, label: t('Home'), icon: House, active: view.type === 'home' },
    { view: { type: 'search' }, label: t('Discover'), icon: Compass, active: view.type === 'search' },
    { view: { type: 'accounts' }, label: t('Settings'), icon: GearSix, active: view.type === 'accounts', isConnections: true }
  ];

  const openMerge = () => {
    setSelectedIds(library.playlists.slice(0, 2).map((playlist) => playlist.id));
    setIsMergeOpen(true);
  };

  const isLiked = view.type === 'liked';

  return (
    <>
      <aside
        className={`flex shrink-0 flex-col select-none ${
          compact ? 'w-16 items-center gap-1 px-2 py-2' : 'w-60 gap-0.5 px-3 py-2'
        }`}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => setView(item.view)}
              title={item.label}
              aria-current={item.active ? 'page' : undefined}
              className={`flex h-9 items-center gap-3 rounded-[9px] text-[13.5px] transition-colors ${
                compact ? 'w-10 justify-center' : 'px-2.5'
              } ${item.active ? 'bg-asio-elevated text-asio-text' : 'text-asio-muted hover:bg-white/[0.04] hover:text-asio-text'}`}
            >
              <Icon size={18} weight={item.active ? 'fill' : 'regular'} />
              {!compact && <span className="flex-1 text-left">{item.label}</span>}
              {!compact && item.isConnections && (
                <span className="flex items-center gap-1">
                  {spotifyAuth.isConnected && <SpotifyGlyph size={11} />}
                  {ytMusicAuth.isConnected && <YouTubeMusicGlyph size={11} />}
                  {appleAuth.isConnected && <AppleMusicGlyph size={11} />}
                </span>
              )}
            </button>
          );
        })}

        {/* Library header */}
        {compact ? (
          <div ref={compactActions} className="relative mt-2 border-t border-white/[0.06] pt-1">
            <button
              ref={compactTrigger}
              type="button"
              aria-label={t('Playlist actions')}
              title={t('Playlist actions')}
              aria-haspopup="menu"
              aria-expanded={compactActionsOpen}
              onClick={() => {
                setCompactActionsOpen((open) => !open);
              }}
              className="grid h-11 w-11 place-items-center rounded-lg text-asio-muted hover:bg-white/[0.07] hover:text-white"
            >
              <Plus size={18} aria-hidden="true" />
            </button>
            {compactActionsOpen && (
              <div className="absolute left-full top-0 z-50 ml-2 w-56 rounded-xl bg-asio-popover p-1.5 shadow-2xl ring-1 ring-white/[0.1]">
                  <div role="menu" aria-label={t('Playlist actions')} onKeyDown={onCompactActionsKeyDown}>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setCompactActionsOpen(false);
                        openPlaylistDialog({ mode: 'create' });
                      }}
                      className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 text-left text-sm text-asio-text hover:bg-white/[0.07]"
                    >
                      <Plus size={15} aria-hidden="true" />
                      {t('Create new playlist')}
                    </button>
                    {library.playlists.length >= 2 && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setCompactActionsOpen(false);
                          openMerge();
                        }}
                        className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 text-left text-sm text-asio-text hover:bg-white/[0.07]"
                      >
                        <ArrowsMerge size={15} aria-hidden="true" />
                        {t('Merge playlists')}
                      </button>
                    )}
                  </div>
              </div>
            )}
          </div>
        ) : (
          <div className="mb-1.5 mt-5 flex items-center justify-between px-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-asio-faint">
              {t('Library')}
            </span>
            <div className="flex items-center gap-0.5">
              {library.playlists.length >= 2 && (
                <button
                  type="button"
                  onClick={openMerge}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-asio-faint transition-colors hover:bg-white/[0.07] hover:text-white"
                  aria-label={t('Merge playlists')}
                  title={t('Merge playlists')}
                >
                  <ArrowsMerge size={15} />
                </button>
              )}
              <button
                type="button"
                onClick={() => openPlaylistDialog({ mode: 'create' })}
                className="flex h-7 w-7 items-center justify-center rounded-full text-asio-faint transition-colors hover:bg-white/[0.07] hover:text-white"
                aria-label={t('Create new playlist')}
                title={t('Create new playlist')}
              >
                <Plus size={15} />
              </button>
            </div>
          </div>
        )}

        <div className={`min-h-0 flex-1 overflow-y-auto ${compact ? 'flex flex-col items-center gap-1' : 'space-y-0.5'}`}>
          <LibraryItem
            compact={compact}
            active={isLiked}
            title={t('Liked Songs')}
            subtitle={`${library.favorites.length} ${library.favorites.length === 1 ? t('song') : t('songs')}`}
            onClick={() => setView({ type: 'liked' })}
            cover={
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-asio-accent to-rose-800">
                <Heart size={16} weight="fill" className="text-white" />
              </div>
            }
          />
          <LibraryItem
            compact={compact}
            active={view.type === 'library'}
            title={t('Albums and artists')}
            subtitle={t('Saved')}
            onClick={() => setView({ type: 'library' })}
            cover={
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-indigo-500 to-violet-800">
                <VinylRecord size={16} weight="fill" className="text-white" />
              </div>
            }
          />
          {localFilesEnabled && (
            <LibraryItem
              compact={compact}
              active={view.type === 'local'}
              title={t('My Computer')}
              subtitle={`${library.localTracks.length} ${library.localTracks.length === 1 ? t('song') : t('songs')}`}
              onClick={() => setView({ type: 'local' })}
              cover={
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-emerald-500 to-teal-800">
                  <Desktop size={16} weight="fill" className="text-white" />
                </div>
              }
            />
          )}
          {sortPlaylists(library.playlists).map((pl) => (
            <LibraryItem
              key={pl.id}
              compact={compact}
              active={view.type === 'playlist' && view.playlistId === pl.id}
              title={pl.title}
              subtitle={`${pl.trackCount} ${pl.trackCount === 1 ? t('song') : t('songs')}`}
              badge={<PlaylistSourceIcons pl={pl} />}
              onClick={() => setView({ type: 'playlist', playlistId: pl.id })}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ id: pl.id, x: e.clientX, y: e.clientY });
              }}
              cover={
                playlistArtwork(pl) ? (
                  <img src={thumbUrl(playlistArtwork(pl)!, 64)} loading="lazy" decoding="async" alt="" className="h-full w-full object-cover" />
                ) : (
                  <div
                    style={pl.color ? { backgroundColor: pl.color, color: '#fff' } : undefined}
                    className="flex h-full w-full items-center justify-center bg-asio-elevated text-asio-faint"
                  >
                    <MusicNote size={16} />
                  </div>
                )
              }
            />
          ))}
        </div>
      </aside>

      {menu && menuPlaylist && (
        <PlaylistContextMenu key={menu.id} playlist={menuPlaylist} x={menu.x} y={menu.y} onClose={closeMenu} />
      )}

      {isMergeOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('Merge playlists')}
          onClick={() => setIsMergeOpen(false)}
          className="asio-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="asio-modal-enter max-h-[calc(100dvh-32px)] w-full max-w-md overflow-y-auto rounded-2xl bg-asio-popover p-5 shadow-2xl ring-1 ring-white/[0.08]"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">{t('Merge playlists')}</h3>
              <button
                type="button"
                onClick={() => setIsMergeOpen(false)}
                aria-label={t('Close')}
                className="flex h-7 w-7 items-center justify-center rounded-full text-asio-faint hover:bg-white/10 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>
            <label htmlFor="merge-title" className="text-xs font-medium text-asio-muted">
              {t('New playlist name')}
            </label>
            <input
              id="merge-title"
              value={mergeTitle}
              onChange={(e) => setMergeTitle(e.target.value)}
              className="mb-4 mt-1.5 w-full rounded-lg bg-asio-surface px-3 py-2 text-sm text-white outline-none focus:ring-1 focus:ring-white/50"
            />
            <div className="mb-1.5 text-xs text-asio-muted">{t('Playlists to merge (at least 2)')}</div>
            <div className="mb-4 max-h-56 space-y-1 overflow-y-auto">
              {library.playlists.map((pl) => {
                const checked = selectedIds.includes(pl.id);
                return (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() =>
                      setSelectedIds((prev) =>
                        prev.includes(pl.id) ? prev.filter((id) => id !== pl.id) : [...prev, pl.id]
                      )
                    }
                    aria-pressed={checked}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                      checked ? 'bg-white/[0.12] text-white' : 'bg-white/[0.04] text-asio-muted hover:bg-white/[0.08]'
                    }`}
                  >
                    <span className="truncate">{pl.title}</span>
                    <span className="text-xs tabular-nums text-asio-faint">
                      {pl.trackCount} {pl.trackCount === 1 ? t('song') : t('songs')}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsMergeOpen(false)}
                className="rounded-full bg-white/[0.08] px-4 py-2 text-xs font-medium text-white hover:bg-white/[0.14]"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                disabled={selectedIds.length < 2}
                onClick={() => void handleMergeConfirm()}
                className="rounded-full bg-asio-accent px-5 py-2 text-xs font-semibold text-asio-accent-ink hover:brightness-110 disabled:opacity-40"
              >
                {t('Merge')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function LibraryItem({
  compact,
  active,
  title,
  subtitle,
  badge,
  cover,
  onClick,
  onContextMenu
}: {
  compact: boolean;
  active: boolean;
  title: string;
  subtitle: string;
  badge?: ReactNode;
  cover: ReactNode;
  onClick: () => void;
  onContextMenu?: (event: MouseEvent) => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onContextMenu={onContextMenu}
      title={title}
      aria-current={active ? 'page' : undefined}
      className={`flex items-center gap-3 rounded-[9px] text-left transition-colors ${
        compact ? 'p-1' : 'w-full px-2.5 py-1.5'
      } ${active ? 'bg-asio-elevated' : 'hover:bg-white/[0.04]'}`}
    >
      <div className="h-9 w-9 shrink-0 overflow-hidden rounded-[7px]">{cover}</div>
      {!compact && (
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium text-asio-text">{title}</div>
          <div className="flex items-center gap-1.5 truncate text-[11.5px] text-asio-faint">
            {badge}
            <span className="truncate">{subtitle}</span>
          </div>
        </div>
      )}
    </button>
  );
}
