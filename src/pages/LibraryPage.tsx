import { useState, type ReactNode } from 'react';
import { Heart, MusicNote, Plus } from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore';

/** Mobil düzende "Kitaplık" sekmesi. */
export function LibraryPage() {
  const library = useAppStore((s) => s.library);
  const setView = useAppStore((s) => s.setView);
  const createPlaylist = useAppStore((s) => s.createPlaylist);

  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');

  const submit = async () => {
    const trimmed = title.trim();
    if (trimmed) await createPlaylist(trimmed);
    setTitle('');
    setCreating(false);
  };

  return (
    <div className="px-4 pb-6 pt-4">
      <h1 className="text-[24px] font-bold tracking-[-0.03em] text-asio-text">Kitaplık</h1>
      <div className="mt-3 flex gap-2">
        <span className="flex h-8 items-center rounded-full bg-asio-text px-3.5 text-[13px] font-semibold text-asio-bg">Listeler</span>
        <span className="flex h-8 items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 text-[13px] text-asio-faint" title="Yakında">
          Bilgisayarım
        </span>
      </div>

      <div className="mt-3">
        <Row
          title="Beğenilenler"
          subtitle={`${library.favorites.length} şarkı`}
          onClick={() => setView({ type: 'liked' })}
          cover={
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-asio-accent to-rose-800">
              <Heart size={18} weight="fill" className="text-white" />
            </div>
          }
        />
        {library.playlists.map((pl) => (
          <Row
            key={pl.id}
            title={pl.title}
            subtitle={`${pl.trackCount} şarkı`}
            onClick={() => setView({ type: 'playlist', playlistId: pl.id })}
            cover={
              pl.artworkUrl ? (
                <img src={pl.artworkUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-asio-elevated text-asio-faint">
                  <MusicNote size={18} />
                </div>
              )
            }
          />
        ))}

        {creating ? (
          <div className="mt-2 flex gap-2">
            <input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submit();
                if (e.key === 'Escape') setCreating(false);
              }}
              placeholder="Liste adı"
              className="h-10 flex-1 rounded-xl bg-asio-elevated px-3 text-sm text-white placeholder-asio-faint outline-none focus:ring-1 focus:ring-white/40"
            />
            <button type="button" onClick={() => void submit()} className="rounded-xl bg-white px-4 text-sm font-semibold text-black">
              Ekle
            </button>
          </div>
        ) : (
          <Row
            title="Yeni liste"
            subtitle="Boş bir liste oluştur"
            onClick={() => setCreating(true)}
            cover={
              <div className="flex h-full w-full items-center justify-center bg-white/[0.07] text-asio-muted">
                <Plus size={20} />
              </div>
            }
          />
        )}
      </div>
    </div>
  );
}

function Row({
  title,
  subtitle,
  cover,
  onClick
}: {
  title: string;
  subtitle: string;
  cover: ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 rounded-lg py-1.5 text-left active:bg-white/[0.04]">
      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-md">{cover}</div>
      <div className="min-w-0">
        <div className="truncate text-sm font-medium text-asio-text">{title}</div>
        <div className="truncate text-xs text-asio-faint">{subtitle}</div>
      </div>
    </button>
  );
}
