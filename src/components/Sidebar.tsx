import { useState, type ReactNode } from 'react';
import {
  ArrowsLeftRight,
  ArrowsMerge,
  Compass,
  Heart,
  House,
  MusicNote,
  Plus,
  X
} from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore';
import type { AppView } from '../types/asio';

interface SidebarProps {
  /** Kompakt düzen: yalnız ikonlar (64px). */
  compact?: boolean;
}

export function Sidebar({ compact = false }: SidebarProps) {
  const view = useAppStore((s) => s.view);
  const setView = useAppStore((s) => s.setView);
  const library = useAppStore((s) => s.library);
  const createPlaylist = useAppStore((s) => s.createPlaylist);
  const mergePlaylists = useAppStore((s) => s.mergePlaylists);

  const [isCreating, setIsCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [isMergeOpen, setIsMergeOpen] = useState(false);
  const [mergeTitle, setMergeTitle] = useState('Yeni liste');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const handleCreate = async () => {
    const trimmed = newTitle.trim();
    if (trimmed) await createPlaylist(trimmed);
    setNewTitle('');
    setIsCreating(false);
  };

  const handleMergeConfirm = async () => {
    if (selectedIds.length < 2) return;
    await mergePlaylists(mergeTitle.trim() || 'Yeni liste', selectedIds);
    setSelectedIds([]);
    setIsMergeOpen(false);
  };

  const navItems: Array<{ view: AppView; label: string; icon: typeof House; active: boolean }> = [
    { view: { type: 'home' }, label: 'Ana Sayfa', icon: House, active: view.type === 'home' },
    { view: { type: 'search' }, label: 'Keşfet', icon: Compass, active: view.type === 'search' },
    { view: { type: 'shift' }, label: 'Listeleri taşı', icon: ArrowsLeftRight, active: view.type === 'shift' }
  ];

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
              {!compact && <span>{item.label}</span>}
            </button>
          );
        })}

        {/* Kitaplık başlığı */}
        {compact ? (
          <div className="my-2 h-px w-8 bg-white/[0.06]" />
        ) : (
          <div className="mb-1.5 mt-5 flex items-center justify-between px-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-asio-faint">
              Kitaplık
            </span>
            <div className="flex items-center gap-0.5">
              {library.playlists.length >= 2 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedIds(library.playlists.slice(0, 2).map((p) => p.id));
                    setIsMergeOpen(true);
                  }}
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

        {!compact && isCreating && (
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
        )}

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
          {library.playlists.map((pl) => (
            <LibraryItem
              key={pl.id}
              compact={compact}
              active={view.type === 'playlist' && view.playlistId === pl.id}
              title={pl.title}
              subtitle={`${pl.trackCount} şarkı`}
              onClick={() => setView({ type: 'playlist', playlistId: pl.id })}
              cover={
                pl.artworkUrl ? (
                  <img src={pl.artworkUrl} alt="" className="h-full w-full object-cover" />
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-asio-popover p-5 shadow-2xl ring-1 ring-white/[0.08]"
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
  cover,
  onClick
}: {
  compact: boolean;
  active: boolean;
  title: string;
  subtitle: string;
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
        <div className="min-w-0">
          <div className="truncate text-[13px] font-medium text-asio-text">{title}</div>
          <div className="truncate text-[11.5px] text-asio-faint">{subtitle}</div>
        </div>
      )}
    </button>
  );
}
