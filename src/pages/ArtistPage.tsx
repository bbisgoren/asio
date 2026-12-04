import { t } from '../../electron/i18n';
import { useCallback, useEffect, useState } from 'react';
import { Play, Shuffle, User } from '@phosphor-icons/react';
import {
  AlbumCard,
  ArtistCard,
  CatalogError,
  CatalogSkeleton,
  Shelf,
  formatCount
} from '../components/CatalogShelf';
import { TrackList } from '../components/TrackList';
import { getAsioBridge } from '../data/demoData';
import { thumbUrl } from '../lib/artwork';
import { useAppStore } from '../store/useAppStore';
import type { ArtistPageData } from '../types/asio';

const TOP_COLLAPSED = 5;

export function ArtistPage({ artistId }: { artistId: string }) {
  const playQueue = useAppStore((s) => s.playQueue);
  const setView = useAppStore((s) => s.setView);
  const showToast = useAppStore((s) => s.showToast);
  const logDev = useAppStore((s) => s.logDev);

  const [data, setData] = useState<ArtistPageData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAllTop, setShowAllTop] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    setShowAllTop(false);
    getAsioBridge()
      .catalog.getArtist(artistId)
      .then((page) => !cancelled && setData(page))
      .catch((err: unknown) => {
        if (cancelled) return;
        logDev(`Failed to load artist page: ${err instanceof Error ? err.message : String(err)}`, 'warn');
        setError(t('Could not load artist details. Check your Spotify connection and try again.'));
      });
    return () => {
      cancelled = true;
    };
  }, [artistId, reloadKey, logDev]);

  const toggleFollow = useCallback(async () => {
    if (!data || followBusy) return;
    const next = !data.isFollowing;
    setFollowBusy(true);
    setData({ ...data, isFollowing: next });
    try {
      await getAsioBridge().catalog.setArtistFollowed(data.id, next);
      showToast(next ? t('Following {0}', data.name) : t('Unfollowed {0}', data.name));
    } catch (err) {
      setData((cur) => (cur ? { ...cur, isFollowing: !next } : cur));
      logDev(`Failed to update follow status: ${err instanceof Error ? err.message : String(err)}`, 'warn');
      showToast(t('Could not update follow status.'));
    } finally {
      setFollowBusy(false);
    }
  }, [data, followBusy, logDev, showToast]);

  if (error) return <CatalogError message={error} onRetry={() => setReloadKey((k) => k + 1)} />;
  if (!data) return <CatalogSkeleton />;

  const top = showAllTop ? data.topTracks : data.topTracks.slice(0, TOP_COLLAPSED);
  const openAlbum = (album: { id: string }) => setView({ type: 'album', albumId: album.id });
  const openArtist = (artist: { id: string }) => setView({ type: 'artist', artistId: artist.id });

  return (
    <div className="min-h-full w-full pb-12">
      <div className="flex flex-col gap-5 px-4 pb-6 pt-6 sm:flex-row sm:items-end sm:gap-6 sm:px-9 sm:pt-8">
        <div className="h-40 w-40 shrink-0 overflow-hidden rounded-full bg-asio-elevated shadow-[0_16px_40px_rgba(0,0,0,0.45)] sm:h-[168px] sm:w-[168px]">
          {data.imageUrl ? (
            <img src={data.imageUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-asio-faint">
              <User size={56} />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-asio-muted">{t('Artist')}</div>
          <h1 className="mt-2 truncate text-[28px] font-bold tracking-[-0.035em] text-asio-text sm:text-[40px]">
            {data.name}
          </h1>
          {typeof data.monthlyListeners === 'number' && (
            <p className="mt-1.5 text-[13px] tabular-nums text-asio-muted">
              {formatCount(data.monthlyListeners)}{' '}{t('monthly listeners')}
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={data.topTracks.length === 0}
              onClick={() => void playQueue(data.topTracks, 0)}
              className="flex h-10 items-center gap-2 rounded-full bg-asio-accent pl-4 pr-5 text-[13.5px] font-semibold text-asio-accent-ink transition hover:brightness-110 disabled:opacity-35"
            >
              <Play size={16} weight="fill" />
              {t('Play')}
            </button>
            <button
              type="button"
              disabled={data.topTracks.length === 0}
              onClick={() => void playQueue([...data.topTracks].sort(() => Math.random() - 0.5), 0)}
              aria-label={t('Shuffle')}
              className="flex h-10 items-center gap-2 rounded-full bg-white/[0.08] px-4 text-[13.5px] font-medium text-asio-text transition-colors hover:bg-white/[0.13] disabled:opacity-35"
            >
              <Shuffle size={16} />
              <span className="hidden sm:inline">{t('Shuffle')}</span>
            </button>
            <button
              type="button"
              disabled={followBusy}
              aria-pressed={data.isFollowing}
              onClick={() => void toggleFollow()}
              className={`flex h-10 items-center rounded-full px-4 text-[13px] font-semibold transition-colors disabled:opacity-50 ${
                data.isFollowing
                  ? 'bg-white/[0.08] text-asio-text ring-1 ring-white/25 hover:bg-white/[0.13]'
                  : 'text-asio-text ring-1 ring-white/35 hover:ring-white/70'
              }`}
            >
              {data.isFollowing ? t('Following') : t('Follow')}
            </button>
          </div>
        </div>
      </div>

      <div className="px-2 sm:px-7">
        {data.topTracks.length > 0 && (
          <section aria-label={t('Popular')}>
            <h2 className="mb-2 px-2 text-[19px] font-bold tracking-[-0.02em] text-asio-text">{t('Popular')}</h2>
            <TrackList tracks={top} />
            {data.topTracks.length > TOP_COLLAPSED && (
              <button
                type="button"
                onClick={() => setShowAllTop((v) => !v)}
                className="ml-2 mt-2 text-[13px] font-semibold text-asio-muted hover:text-white"
              >
                {showAllTop ? t('Show less') : t('Show more')}
              </button>
            )}
          </section>
        )}
      </div>

      <div className="px-4 sm:px-9">
        {data.albums.length > 0 && (
          <Shelf title={t('Albums')}>
            {data.albums.map((album) => (
              <AlbumCard key={album.id} album={album} onOpen={openAlbum} />
            ))}
          </Shelf>
        )}
        {data.singles.length > 0 && (
          <Shelf title={t('Singles and EPs')}>
            {data.singles.map((album) => (
              <AlbumCard key={album.id} album={album} onOpen={openAlbum} />
            ))}
          </Shelf>
        )}
        {data.related.length > 0 && (
          <Shelf title={t('Fans also like')}>
            {data.related.slice(0, 12).map((artist) => (
              <ArtistCard key={artist.id} artist={{ ...artist, imageUrl: artist.imageUrl && thumbUrl(artist.imageUrl, 300) }} onOpen={openArtist} />
            ))}
          </Shelf>
        )}
      </div>
    </div>
  );
}
