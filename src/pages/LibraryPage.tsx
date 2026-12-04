import { t } from '../../electron/i18n';
import { thumbUrl } from '../lib/artwork';
import { useEffect, useState, type ReactNode } from 'react';
import { AlbumCard, ArtistCard, Shelf } from '../components/CatalogShelf';
import { getAsioBridge } from '../data/demoData';
import type { CatalogSearchResult } from '../types/asio';
import { Desktop, Heart, MusicNote, Plus } from '@phosphor-icons/react';
import { AppleMusicGlyph, SpotifyGlyph, YouTubeMusicGlyph } from '../components/PlatformIcons';
import { playlistArtwork, sortPlaylists } from '../lib/playlist';
import { useAppStore } from '../store/useAppStore';

/** "Library" tab on mobile layout. */
export function LibraryPage() {
  const openPlaylistDialog = useAppStore((s) => s.openPlaylistDialog);
  const library = useAppStore((s) => s.library);
  const localFilesEnabled = useAppStore((s) => s.settings.localFilesEnabled);
  const setView = useAppStore((s) => s.setView);


  return (
    <div className="px-4 pb-6 pt-4">
      <h1 className="text-[24px] font-bold tracking-[-0.03em] text-asio-text">{t('Library')}</h1>
      <div className="mt-3 flex gap-2">
        <span className="flex h-8 items-center rounded-full bg-asio-text px-3.5 text-[13px] font-semibold text-asio-bg">
          {t('Playlists')}
        </span>
        {localFilesEnabled && (
          <button
            type="button"
            onClick={() => setView({ type: 'local' })}
            className="flex h-8 items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 text-[13px] font-medium text-asio-text hover:bg-white/[0.14]"
          >
            {t('My Computer (')}{library.localTracks.length})
          </button>
        )}
      </div>

      <div className="mt-3">
        <Row
          title={t('Liked Songs')}
          subtitle={`${library.favorites.length} ${library.favorites.length === 1 ? t('song') : t('songs')}`}
          onClick={() => setView({ type: 'liked' })}
          cover={
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-asio-accent to-rose-800">
              <Heart size={18} weight="fill" className="text-white" />
            </div>
          }
        />
        {localFilesEnabled && (
          <Row
            title={t('My Computer')}
            subtitle={`${library.localTracks.length} ${library.localTracks.length === 1 ? t('song') : t('songs')}`}
            onClick={() => setView({ type: 'local' })}
            cover={
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-emerald-500 to-teal-800">
                <Desktop size={18} weight="fill" className="text-white" />
              </div>
            }
          />
        )}
        {sortPlaylists(library.playlists).map((pl) => (
          <Row
            key={pl.id}
            title={pl.title}
            subtitle={`${pl.trackCount} ${pl.trackCount === 1 ? t('song') : t('songs')}`}
            badge={
              pl.source === 'SPOTIFY' ? (
                <SpotifyGlyph size={11} />
              ) : pl.source === 'APPLE_MUSIC' ? (
                <AppleMusicGlyph size={11} />
              ) : pl.source === 'YOUTUBE_MUSIC' ? (
                <YouTubeMusicGlyph size={11} />
              ) : undefined
            }
            onClick={() => setView({ type: 'playlist', playlistId: pl.id })}
            cover={
              playlistArtwork(pl) ? (
                <img src={thumbUrl(playlistArtwork(pl)!, 300)} loading="lazy" decoding="async" alt="" className="h-full w-full object-cover" />
              ) : (
                <div
                  style={pl.color ? { backgroundColor: pl.color, color: '#fff' } : undefined}
                  className="flex h-full w-full items-center justify-center bg-asio-elevated text-asio-faint"
                >
                  <MusicNote size={18} />
                </div>
              )
            }
          />
        ))}

        <Row
          title={t('New playlist')}
          subtitle={t('ASIO, Spotify, or Apple Music')}
          onClick={() => openPlaylistDialog({ mode: 'create' })}
          cover={
            <div className="flex h-full w-full items-center justify-center bg-white/[0.07] text-asio-muted">
              <Plus size={20} />
            </div>
          }
        />
      </div>

      <SavedCatalog />
    </div>
  );
}

/** Saved albums and followed artists from Spotify. */
function SavedCatalog() {
  const setView = useAppStore((s) => s.setView);
  const connected = useAppStore((s) => s.spotifyAuth.isConnected || s.settings.demoMode);
  const [saved, setSaved] = useState<Pick<CatalogSearchResult, 'albums' | 'artists'> | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    setFailed(false);
    getAsioBridge()
      .catalog.getSaved()
      .then((result) => !cancelled && setSaved(result))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [connected]);

  if (!connected) return <p className="mt-8 text-[13px] text-asio-muted">{t('Connect your Spotify account to see your albums and artists.')}</p>;
  if (failed) return <p className="mt-8 text-[13px] text-asio-muted">{t('Could not load your saved items. Check your Spotify connection.')}</p>;
  if (!saved) return <p className="mt-8 text-[13px] text-asio-faint">{t('Loading…')}</p>;

  return (
    <>
      {saved.albums.length > 0 && (
        <Shelf title={t('Saved albums')}>
          {saved.albums.map((album) => (
            <AlbumCard key={album.id} album={album} showArtist onOpen={(a) => setView({ type: 'album', albumId: a.id })} />
          ))}
        </Shelf>
      )}
      {saved.artists.length > 0 && (
        <Shelf title={t('Followed artists')}>
          {saved.artists.map((artist) => (
            <ArtistCard key={artist.id} artist={artist} onOpen={(a) => setView({ type: 'artist', artistId: a.id })} />
          ))}
        </Shelf>
      )}
      {saved.albums.length === 0 && saved.artists.length === 0 && (
        <p className="mt-8 text-[13px] text-asio-muted">{t('Albums and artists you save will appear here.')}</p>
      )}
    </>
  );
}

function Row({
  title,
  subtitle,
  badge,
  cover,
  onClick
}: {
  title: string;
  subtitle: string;
  badge?: ReactNode;
  cover: ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 rounded-lg py-1.5 text-left active:bg-white/[0.04]">
      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-md">{cover}</div>
      <div className="min-w-0">
        <div className="truncate text-sm font-medium text-asio-text">{title}</div>
        <div className="flex items-center gap-1.5 truncate text-xs text-asio-faint">
          {badge}
          <span className="truncate">{subtitle}</span>
        </div>
      </div>
    </button>
  );
}
