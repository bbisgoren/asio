import { t } from '../../electron/i18n';
import { useEffect, useState } from 'react';
import {
  ArrowsClockwise,
  Check,
  Heart,
  MusicNote,
  PaintBrush,
  PencilSimple,
  Play,
  Shuffle,
  Trash,
  X
} from '@phosphor-icons/react';
import { AppleMusicGlyph, SpotifyGlyph, YouTubeMusicGlyph } from '../components/PlatformIcons';
import { TrackList } from '../components/TrackList';
import { playlistArtwork } from '../lib/playlist';
import { useAppStore } from '../store/useAppStore';

interface PlaylistPageProps {
  mode: 'liked' | 'playlist';
  playlistId?: string;
}

export function PlaylistPage({ mode, playlistId }: PlaylistPageProps) {
  const library = useAppStore((s) => s.library);
  const spotifyAuth = useAppStore((s) => s.spotifyAuth);
  const appleAuth = useAppStore((s) => s.appleAuth);
  const ytMusicAuth = useAppStore((s) => s.ytMusicAuth);
  const playQueue = useAppStore((s) => s.playQueue);
  const renamePlaylist = useAppStore((s) => s.renamePlaylist);
  const deletePlaylist = useAppStore((s) => s.deletePlaylist);
  const pushPlaylistToConnected = useAppStore((s) => s.pushPlaylistToConnected);

  const openPlaylistDialog = useAppStore((s) => s.openPlaylistDialog);
  const reorderPlaylist = useAppStore((s) => s.reorderPlaylist);
  const [pushing, setPushing] = useState(false);

  const playlist = mode === 'playlist' ? library.playlists.find((p) => p.id === playlistId) : undefined;
  const isEditableLocal = mode === 'playlist' && playlist?.source === 'LOCAL';
  const anyRemoteConnected =
    spotifyAuth.isConnected || appleAuth.isConnected || ytMusicAuth.isConnected;
  const title = mode === 'liked' ? t('Liked Songs') : playlist?.title ?? t('Playlist');
  const description = mode === 'liked' ? t('All your liked songs in one place.') : playlist?.description;
  const tracks = mode === 'liked' ? library.favorites : playlist?.tracks ?? [];
  const artwork = playlist ? playlistArtwork(playlist) : tracks[0]?.artworkUrl;
  const canReorder = mode === 'playlist' && playlist?.source === 'LOCAL';
  const minutes = Math.round(tracks.reduce((sum, t) => sum + t.durationMs, 0) / 60000);

  const [isRenaming, setIsRenaming] = useState(false);
  const [draftTitle, setDraftTitle] = useState(title);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setIsRenaming(false);
    setConfirmDelete(false);
    setDraftTitle(title);
  }, [playlistId, title]);

  const playShuffled = () => {
    if (tracks.length === 0) return;
    void playQueue([...tracks].sort(() => Math.random() - 0.5), 0);
  };

  const submitRename = async () => {
    if (!playlist) return;
    const trimmed = draftTitle.trim();
    if (trimmed && trimmed !== playlist.title) {
      await renamePlaylist(playlist.id, trimmed);
    }
    setIsRenaming(false);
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
            <div
              style={playlist?.color ? { backgroundColor: playlist.color, color: '#fff' } : undefined}
              className="flex h-full w-full items-center justify-center bg-asio-elevated text-asio-faint"
            >
              <MusicNote size={48} />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-asio-muted">
            {(playlist?.source === 'SPOTIFY' || playlist?.linkedRemoteIds?.spotify) && (
              <SpotifyGlyph size={13} />
            )}
            {(playlist?.source === 'YOUTUBE_MUSIC' || playlist?.linkedRemoteIds?.youtubeMusic) && (
              <YouTubeMusicGlyph size={13} />
            )}
            {(playlist?.source === 'APPLE_MUSIC' || playlist?.linkedRemoteIds?.appleMusic) && (
              <AppleMusicGlyph size={13} />
            )}
            <span>{t('Playlist')}</span>
          </div>

          {isRenaming ? (
            <div className="mt-2 flex max-w-md items-center gap-2">
              <input
                autoFocus
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void submitRename();
                  if (e.key === 'Escape') setIsRenaming(false);
                }}
                className="h-10 min-w-0 flex-1 rounded-xl bg-asio-elevated px-3.5 text-lg font-semibold text-white outline-none focus:ring-2 focus:ring-white/50"
              />
              <button
                type="button"
                onClick={() => void submitRename()}
                aria-label={t('Save')}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-asio-accent text-asio-accent-ink"
              >
                <Check size={16} weight="bold" />
              </button>
              <button
                type="button"
                onClick={() => setIsRenaming(false)}
                aria-label={t('Cancel')}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.08] text-asio-muted hover:text-white"
              >
                <X size={16} />
              </button>
            </div>
          ) : (
            <h1 className="mt-2 truncate text-[28px] font-bold tracking-[-0.035em] text-asio-text sm:text-[34px]">
              {title}
            </h1>
          )}

          {description && <p className="mt-1.5 line-clamp-2 max-w-[68ch] text-[13px] text-asio-muted">{description}</p>}
          <p className="mt-1.5 text-[13px] tabular-nums text-asio-muted">
            {tracks.length} {tracks.length === 1 ? t('song') : t('songs')}
            {minutes > 0 ? t(' · {0} min', minutes) : ''}
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => void playQueue(tracks, 0)}
              className="flex h-10 items-center gap-2 rounded-full bg-asio-accent pl-4 pr-5 text-[13.5px] font-semibold text-asio-accent-ink transition hover:brightness-110 disabled:opacity-35"
            >
              <Play size={16} weight="fill" />
              {t('Play')}
            </button>
            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={playShuffled}
              aria-label={t('Shuffle')}
              title={t('Shuffle')}
              className="flex h-10 items-center gap-2 rounded-full bg-white/[0.08] px-4 text-[13.5px] font-medium text-asio-text transition-colors hover:bg-white/[0.13] disabled:opacity-35"
            >
              <Shuffle size={16} />
              <span className="hidden sm:inline">{t('Shuffle')}</span>
            </button>

            {playlist && (
              <button
                type="button"
                onClick={() => openPlaylistDialog({ mode: 'edit', playlistId: playlist.id })}
                className="flex h-10 items-center gap-2 rounded-full bg-white/[0.07] px-4 text-[13px] font-medium text-asio-text transition-colors hover:bg-white/[0.13]"
              >
                <PaintBrush size={15} />
                {t('Customize')}
              </button>
            )}

            {isEditableLocal && playlist && (
              <>
                {anyRemoteConnected && tracks.length > 0 && (
                  <button
                    type="button"
                    disabled={pushing}
                    onClick={() => {
                      setPushing(true);
                      void pushPlaylistToConnected(playlist.id).finally(() => setPushing(false));
                    }}
                    className="flex h-10 items-center gap-2 rounded-full bg-white/[0.08] px-4 text-[13px] font-medium text-asio-text transition-colors hover:bg-white/[0.13] disabled:opacity-40"
                  >
                    <ArrowsClockwise size={15} className={pushing ? 'animate-spin' : ''} />
                    <span>{pushing ? t('Syncing…') : t('Sync to my accounts')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDraftTitle(playlist.title);
                    setIsRenaming(true);
                  }}
                  title={t('Rename playlist')}
                  aria-label={t('Rename playlist')}
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.07] text-asio-muted transition-colors hover:bg-white/[0.13] hover:text-white"
                >
                  <PencilSimple size={16} />
                </button>
                {confirmDelete ? (
                  <div className="flex items-center gap-1.5 rounded-full bg-rose-500/15 py-1 pl-3 pr-1.5 ring-1 ring-rose-500/30">
                    <span className="text-xs text-rose-200">{t('Delete?')}</span>
                    <button
                      type="button"
                      onClick={() => void deletePlaylist(playlist.id)}
                      className="rounded-full bg-rose-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-400"
                    >
                      {t('Delete')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="rounded-full px-2 py-1 text-xs text-asio-muted hover:text-white"
                    >
                      {t('Cancel')}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    title={t('Delete playlist')}
                    aria-label={t('Delete playlist')}
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.07] text-asio-muted transition-colors hover:bg-rose-500/20 hover:text-rose-300"
                  >
                    <Trash size={16} />
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <div className="px-2 sm:px-7">
        {tracks.length === 0 ? (
          <div className="mx-2 rounded-xl bg-white/[0.03] py-14 text-center text-sm text-asio-muted">
            {t('No songs in this playlist yet. Use the search above to add songs.')}
          </div>
        ) : (
          <TrackList
            tracks={tracks}
            playlistIdForRemoval={mode === 'playlist' ? playlist?.id : undefined}
            onReorder={
              canReorder && playlist
                ? (ids) => void reorderPlaylist(playlist.id, ids)
                : undefined
            }
          />
        )}
      </div>
    </div>
  );
}
