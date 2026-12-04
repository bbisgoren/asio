import { t } from '../../electron/i18n';
import { Fragment, useCallback, useEffect, useState } from 'react';
import { Heart, MusicNote, Play, Shuffle } from '@phosphor-icons/react';
import { CatalogError, CatalogSkeleton, releaseTypeLabel } from '../components/CatalogShelf';
import { TrackList } from '../components/TrackList';
import { getAsioBridge } from '../data/demoData';
import { useAppStore } from '../store/useAppStore';
import type { AlbumPageData } from '../types/asio';

export function AlbumPage({ albumId }: { albumId: string }) {
  const playQueue = useAppStore((s) => s.playQueue);
  const openArtist = useAppStore((s) => s.openArtist);
  const showToast = useAppStore((s) => s.showToast);
  const logDev = useAppStore((s) => s.logDev);

  const [data, setData] = useState<AlbumPageData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveBusy, setSaveBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    getAsioBridge()
      .catalog.getAlbum(albumId)
      .then((page) => !cancelled && setData(page))
      .catch((err: unknown) => {
        if (cancelled) return;
        logDev(`Failed to load album page: ${err instanceof Error ? err.message : String(err)}`, 'warn');
        setError(t('Could not load album details. Check your Spotify connection and try again.'));
      });
    return () => {
      cancelled = true;
    };
  }, [albumId, reloadKey, logDev]);

  const toggleSaved = useCallback(async () => {
    if (!data || saveBusy) return;
    const next = !data.isSaved;
    setSaveBusy(true);
    setData({ ...data, isSaved: next });
    try {
      await getAsioBridge().catalog.setAlbumSaved(data.id, next);
      showToast(next ? t('Album saved to library') : t('Album removed from library'));
    } catch (err) {
      setData((cur) => (cur ? { ...cur, isSaved: !next } : cur));
      logDev(`Failed to update saved album: ${err instanceof Error ? err.message : String(err)}`, 'warn');
      showToast(t('Could not update saved album.'));
    } finally {
      setSaveBusy(false);
    }
  }, [data, saveBusy, logDev, showToast]);

  if (error) return <CatalogError message={error} onRetry={() => setReloadKey((k) => k + 1)} />;
  if (!data) return <CatalogSkeleton />;

  const minutes = Math.round(data.tracks.reduce((sum, t) => sum + t.durationMs, 0) / 60000);
  const meta = [
    data.year,
    `${data.tracks.length} ${data.tracks.length === 1 ? t('song') : t('songs')}`,
    minutes > 0 ? t('{0} min', minutes) : null
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="min-h-full w-full pb-12">
      <div className="flex flex-col gap-5 px-4 pb-6 pt-6 sm:flex-row sm:items-end sm:gap-6 sm:px-9 sm:pt-8">
        <div className="h-40 w-40 shrink-0 overflow-hidden rounded-xl bg-asio-elevated shadow-[0_16px_40px_rgba(0,0,0,0.45)] sm:h-[168px] sm:w-[168px]">
          {data.artworkUrl ? (
            <img src={data.artworkUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-asio-faint">
              <MusicNote size={48} />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-asio-muted">
            {releaseTypeLabel(data.type)}
          </div>
          <h1 className="mt-2 truncate text-[28px] font-bold tracking-[-0.035em] text-asio-text sm:text-[34px]">
            {data.title}
          </h1>
          <p className="mt-1.5 text-[13px] text-asio-muted">
            {data.artists.map((artist, i) => (
              <Fragment key={artist.id}>
                {i > 0 && ', '}
                <button
                  type="button"
                  onClick={() => void openArtist(artist)}
                  className="font-semibold text-asio-text hover:underline"
                >
                  {artist.name}
                </button>
              </Fragment>
            ))}
            {meta && <span className="tabular-nums"> · {meta}</span>}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={data.tracks.length === 0}
              onClick={() => void playQueue(data.tracks, 0)}
              className="flex h-10 items-center gap-2 rounded-full bg-asio-accent pl-4 pr-5 text-[13.5px] font-semibold text-asio-accent-ink transition hover:brightness-110 disabled:opacity-35"
            >
              <Play size={16} weight="fill" />
              {t('Play')}
            </button>
            <button
              type="button"
              disabled={data.tracks.length === 0}
              onClick={() => void playQueue([...data.tracks].sort(() => Math.random() - 0.5), 0)}
              aria-label={t('Shuffle')}
              className="flex h-10 items-center gap-2 rounded-full bg-white/[0.08] px-4 text-[13.5px] font-medium text-asio-text transition-colors hover:bg-white/[0.13] disabled:opacity-35"
            >
              <Shuffle size={16} />
              <span className="hidden sm:inline">{t('Shuffle')}</span>
            </button>
            <button
              type="button"
              disabled={saveBusy}
              aria-pressed={data.isSaved}
              aria-label={data.isSaved ? t('Remove from library') : t('Save to library')}
              title={data.isSaved ? t('Remove from library') : t('Save to library')}
              onClick={() => void toggleSaved()}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.07] transition-colors hover:bg-white/[0.13] disabled:opacity-50"
            >
              <Heart
                size={18}
                weight={data.isSaved ? 'fill' : 'regular'}
                className={data.isSaved ? 'text-asio-accent' : 'text-asio-muted'}
              />
            </button>
          </div>
          {data.label && <p className="mt-3 text-[11.5px] text-asio-faint">{data.label}</p>}
        </div>
      </div>

      <div className="px-2 sm:px-7">
        <TrackList tracks={data.tracks} />
      </div>
    </div>
  );
}
