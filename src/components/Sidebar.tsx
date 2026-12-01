import { thumbUrl } from '../lib/artwork';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMenuKeyboard } from '../hooks/useMenuKeyboard';
import {
  ArrowsMerge,
  Compass,
  Desktop,
  Heart,
  House,
  MusicNote,
  PlugsConnected,
  Plus,
  X
} from '@phosphor-icons/react';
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
  /** Kompakt düzen: yalnız ikonlar (64px). */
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
  const createPlaylist = useAppStore((s) => s.createPlaylist);
  const mergePlaylists = useAppStore((s) => s.mergePlaylists);

  const [isCreating, setIsCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [isMergeOpen, setIsMergeOpen] = useState(false);
  const [compactActionsOpen, setCompactActionsOpen] = useState(false);
  const compactActions = useRef<HTMLDivElement>(null);
  const compactTrigger = useRef<HTMLButtonElement>(null);
  const onCompactActionsKeyDown = useMenuKeyboard(compact && compactActionsOpen, compactActions);

  useEffect(() => {
    if (!compact || (!compactActionsOpen && !isCreating)) return;
    const onDown = (event: PointerEvent) => {
      if (!compactActions.current?.contains(event.target as Node)) {
        setCompactActionsOpen(false);
        setIsCreating(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCompactActionsOpen(false);
        setIsCreating(false);
        compactTrigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [compact, compactActionsOpen, isCreating]);

  useEffect(() => {
    if (!isMergeOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMergeOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMergeOpen]);
  const [mergeTitle, setMergeTitle] = useState('Yeni liste');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const handleCreate = async () => {
    const trimmed = newTitle.trim();
    if (trimmed) await createPlaylist(trimmed);
    setNewTitle('');
    setIsCreating(false);
    if (compact) compactTrigger.current?.focus();
  };

  const handleMergeConfirm = async () => {
    if (selectedIds.length < 2) return;
    await mergePlaylists(mergeTitle.trim() || 'Yeni liste', selectedIds);
    setSelectedIds([]);
    setIsMergeOpen(false);
  };

  const navItems: Array<{ view: AppView; label: string; icon: typeof House; active: boolean; isConnections?: boolean }> = [
    { view: { type: 'home' }, label: 'Ana Sayfa', icon: House, active: view.type === 'home' },
    { view: { type: 'search' }, label: 'Keşfet', icon: Compass, active: view.type === 'search' },
    { view: { type: 'accounts' }, label: 'Bağlantılar', icon: PlugsConnected, active: view.type === 'accounts', isConnections: true }
  ];

  const openMerge = () => {
    setSelectedIds(library.playlists.slice(0, 2).map((playlist) => playlist.id));
    setIsMergeOpen(true);
  };

  const createForm = (
    <div className="mb-2 flex gap-1.5 px-1">
      <input
        autoFocus
        value={newTitle}
        onChange={(e) => setNewTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void handleCreate();
          if (e.key === 'Escape') setIsCreating(false);
        }}
        placeholder="Liste adı"
        className="w-full rounded-lg bg-asio-elevated px-3 py-1.5 text-xs text-white placeholder-asio-faint outline-none focus:ring-1 focus:ring-white/40"
      />
      <button
        type="button"
        onClick={() => void handleCreate()}
        className="rounded-lg bg-white px-3 text-xs font-semibold text-black hover:bg-white/90"
      >
        Ekle
      </button>
    </div>
  );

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

        {/* Kitaplık başlığı */}
        {compact ? (
          <div ref={compactActions} className="relative mt-2 border-t border-white/[0.06] pt-1">
            <button
              ref={compactTrigger}
              type="button"
              aria-label="Liste işlemleri"
              title="Liste işlemleri"
              aria-haspopup="menu"
              aria-expanded={compactActionsOpen}
              onClick={() => {
                setIsCreating(false);
                setCompactActionsOpen((open) => !open);
              }}
              className="grid h-11 w-11 place-items-center rounded-lg text-asio-muted hover:bg-white/[0.07] hover:text-white"
            >
              <Plus size={18} aria-hidden="true" />
            </button>
            {(compactActionsOpen || isCreating) && (
              <div className="absolute left-full top-0 z-50 ml-2 w-56 rounded-xl bg-asio-popover p-1.5 shadow-2xl ring-1 ring-white/[0.1]">
                {isCreating ? createForm : (
                  <div role="menu" aria-label="Liste işlemleri" onKeyDown={onCompactActionsKeyDown}>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setCompactActionsOpen(false);
                        setIsCreating(true);
                      }}
                      className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 text-left text-sm text-asio-text hover:bg-white/[0.07]"
                    >
                      <Plus size={15} aria-hidden="true" />
                      Yeni liste oluştur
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
                        Listeleri birleştir
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="mb-1.5 mt-5 flex items-center justify-between px-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-asio-faint">
              Kitaplık
            </span>
            <div className="flex items-center gap-0.5">
              {library.playlists.length >= 2 && (
                <button
                  type="button"
                  onClick={openMerge}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-asio-faint transition-colors hover:bg-white/[0.07] hover:text-white"
                  aria-label="Listeleri birleştir"
                  title="Listeleri birleştir"
                >
                  <ArrowsMerge size={15} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsCreating((v) => !v)}
                className="flex h-7 w-7 items-center justify-center rounded-full text-asio-faint transition-colors hover:bg-white/[0.07] hover:text-white"
                aria-label="Yeni liste oluştur"
                title="Yeni liste oluştur"
              >
                <Plus size={15} />
              </button>
            </div>
          </div>
        )}

        {!compact && isCreating && createForm}

        <div className={`min-h-0 flex-1 overflow-y-auto ${compact ? 'flex flex-col items-center gap-1' : 'space-y-0.5'}`}>
          <LibraryItem
            compact={compact}
            active={isLiked}
            title="Beğenilenler"
            subtitle={`${library.favorites.length} şarkı`}
            onClick={() => setView({ type: 'liked' })}
            cover={
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-asio-accent to-rose-800">
                <Heart size={16} weight="fill" className="text-white" />
              </div>
            }
          />
          {localFilesEnabled && (
            <LibraryItem
              compact={compact}
              active={view.type === 'local'}
              title="Bilgisayarım"
              subtitle={`${library.localTracks.length} şarkı`}
              onClick={() => setView({ type: 'local' })}
              cover={
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-emerald-500 to-teal-800">
                  <Desktop size={16} weight="fill" className="text-white" />
                </div>
              }
            />
          )}
          {library.playlists.map((pl) => (
            <LibraryItem
              key={pl.id}
              compact={compact}
              active={view.type === 'playlist' && view.playlistId === pl.id}
              title={pl.title}
              subtitle={`${pl.trackCount} şarkı`}
              badge={<PlaylistSourceIcons pl={pl} />}
              onClick={() => setView({ type: 'playlist', playlistId: pl.id })}
              cover={
                pl.artworkUrl ? (
                  <img src={thumbUrl(pl.artworkUrl, 64)} loading="lazy" decoding="async" alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-asio-elevated text-asio-faint">
                    <MusicNote size={16} />
                  </div>
                )
              }
            />
          ))}
        </div>
      </aside>

      {isMergeOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Listeleri birleştir"
          onClick={() => setIsMergeOpen(false)}
          className="asio-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="asio-modal-enter max-h-[calc(100dvh-32px)] w-full max-w-md overflow-y-auto rounded-2xl bg-asio-popover p-5 shadow-2xl ring-1 ring-white/[0.08]"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Listeleri birleştir</h3>
              <button
                type="button"
                onClick={() => setIsMergeOpen(false)}
                aria-label="Kapat"
                className="flex h-7 w-7 items-center justify-center rounded-full text-asio-faint hover:bg-white/10 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>
            <label htmlFor="merge-title" className="text-xs font-medium text-asio-muted">
              Yeni liste adı
            </label>
            <input
              id="merge-title"
              value={mergeTitle}
              onChange={(e) => setMergeTitle(e.target.value)}
              className="mb-4 mt-1.5 w-full rounded-lg bg-asio-surface px-3 py-2 text-sm text-white outline-none focus:ring-1 focus:ring-white/50"
            />
            <div className="mb-1.5 text-xs text-asio-muted">Birleştirilecek listeler (en az 2)</div>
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
                    <span className="text-xs tabular-nums text-asio-faint">{pl.trackCount} şarkı</span>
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
                İptal
              </button>
              <button
                type="button"
                disabled={selectedIds.length < 2}
                onClick={() => void handleMergeConfirm()}
                className="rounded-full bg-asio-accent px-5 py-2 text-xs font-semibold text-asio-accent-ink hover:brightness-110 disabled:opacity-40"
              >
                Birleştir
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
  onClick
}: {
  compact: boolean;
  active: boolean;
  title: string;
  subtitle: string;
  badge?: ReactNode;
  cover: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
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
