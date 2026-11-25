import { Heart, MusicNote, Play, Shuffle } from '@phosphor-icons/react';
import { TrackList } from '../components/TrackList';
import { useAppStore } from '../store/useAppStore';

interface PlaylistPageProps {
  mode: 'liked' | 'playlist';
  playlistId?: string;
}

export function PlaylistPage({ mode, playlistId }: PlaylistPageProps) {
  const library = useAppStore((s) => s.library);
  const playQueue = useAppStore((s) => s.playQueue);

  const playlist = mode === 'playlist' ? library.playlists.find((p) => p.id === playlistId) : undefined;
  const title = mode === 'liked' ? 'Beğenilenler' : playlist?.title ?? 'Çalma listesi';
  const description = mode === 'liked' ? 'Beğendiğin tüm şarkılar tek yerde.' : playlist?.description;
  const tracks = mode === 'liked' ? library.favorites : playlist?.tracks ?? [];
  const artwork = playlist?.artworkUrl ?? tracks[0]?.artworkUrl;
  const minutes = Math.round(tracks.reduce((sum, t) => sum + t.durationMs, 0) / 60000);

  const playShuffled = () => {
    if (tracks.length === 0) return;
    void playQueue([...tracks].sort(() => Math.random() - 0.5), 0);
  };

  return (
    <div className="min-h-full w-full pb-12">
      <div className="flex flex-col gap-5 px-4 pb-6 pt-6 sm:flex-row sm:items-end sm:gap-6 sm:px-9 sm:pt-8">
        <div className="h-40 w-40 shrink-0 overflow-hidden rounded-xl shadow-[0_16px_40px_rgba(0,0,0,0.45)] sm:h-[168px] sm:w-[168px]">
          {mode === 'liked' ? (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-asio-accent to-rose-800">
              <Heart size={56} weight="fill" className="text-white" />
            </div>
          ) : artwork ? (
            <img src={artwork} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-asio-elevated text-asio-faint">
              <MusicNote size={48} />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-asio-muted">Çalma listesi</div>
          <h1 className="mt-2 truncate text-[28px] font-bold tracking-[-0.035em] text-asio-text sm:text-[34px]">{title}</h1>
          {description && <p className="mt-1.5 line-clamp-2 max-w-[68ch] text-[13px] text-asio-muted">{description}</p>}
          <p className="mt-1.5 text-[13px] tabular-nums text-asio-muted">
            {tracks.length} şarkı{minutes > 0 ? ` · ${minutes} dk` : ''}
          </p>
          <div className="mt-5 flex items-center gap-2.5">
            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => void playQueue(tracks, 0)}
              className="flex h-10 items-center gap-2 rounded-full bg-asio-accent pl-4 pr-5 text-[13.5px] font-semibold text-asio-accent-ink transition hover:brightness-110 disabled:opacity-35"
            >
              <Play size={16} weight="fill" />
              Çal
            </button>
            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={playShuffled}
              aria-label="Karıştır"
              title="Karıştır"
              className="flex h-10 items-center gap-2 rounded-full bg-white/[0.08] px-4 text-[13.5px] font-medium text-asio-text transition-colors hover:bg-white/[0.13] disabled:opacity-35"
            >
              <Shuffle size={16} />
              <span className="hidden sm:inline">Karıştır</span>
            </button>
          </div>
        </div>
      </div>

      <div className="px-2 sm:px-7">
        {tracks.length === 0 ? (
          <div className="mx-2 rounded-xl bg-white/[0.03] py-14 text-center text-sm text-asio-muted">
            Bu listede henüz şarkı yok. Yukarıdaki aramadan şarkı ekleyebilirsin.
          </div>
        ) : (
          <TrackList tracks={tracks} playlistIdForRemoval={playlist?.source === 'LOCAL' ? playlist.id : undefined} />
        )}
      </div>
    </div>
  );
}
