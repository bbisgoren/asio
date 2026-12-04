import { useEffect, useState } from 'react';
import { MusicNote } from '@phosphor-icons/react';
import { t } from '../../electron/i18n';
import { getAsioBridge } from '../data/demoData';
import { thumbUrl } from '../lib/artwork';
import { useAppStore } from '../store/useAppStore';
import type { ArtistPageData, Track } from '../types/asio';
import { LikeHeart } from './MicroAnimations';

/** Side panel view of the current song: cover and the artist. */
export function NowPlayingPanel({ track }: { track: Track | null }) {
  const isFavorite = useAppStore((s) => s.library.favorites.some((f) => f.canonicalId === track?.canonicalId));
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const openArtist = useAppStore((s) => s.openArtist);
  const [artist, setArtist] = useState<ArtistPageData | null>(null);
  const artistId = track?.artists[0]?.id;

  useEffect(() => {
    setArtist(null);
    if (!artistId) return;
    let cancelled = false;
    // Only services with a catalog answer; otherwise the card is simply not shown.
    getAsioBridge()
      .catalog.getArtist(artistId.replace(/^sp:/, ''))
      .then((data) => !cancelled && setArtist(data))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [artistId]);

  if (!track) return <p className="mt-4 px-1.5 text-[13px] text-asio-muted">{t('Nothing is playing')}</p>;

  const image = artist?.imageUrl;

  return (
    <div className="mt-4 min-h-0 flex-1 space-y-3 overflow-y-auto">
      <div className="aspect-square w-full overflow-hidden rounded-2xl bg-asio-elevated">
        {track.artworkUrl ? (
          <img src={track.artworkUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-asio-faint">
            <MusicNote size={48} />
          </div>
        )}
      </div>
      <div className="flex items-center gap-2 px-1">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[19px] font-semibold tracking-[-0.02em] text-asio-text">{track.title}</div>
          <div className="truncate text-[13px] text-asio-muted">{track.artists.map((a) => a.name).join(', ')}</div>
        </div>
        <button
          type="button"
          onClick={() => void toggleFavorite(track)}
          aria-pressed={isFavorite}
          aria-label={isFavorite ? t('Remove from Liked Songs') : t('Like')}
          title={isFavorite ? t('Remove from Liked Songs') : t('Like')}
          className={`asio-press flex p-1.5 ${isFavorite ? 'text-asio-accent' : 'text-asio-muted hover:text-white'}`}
        >
          <LikeHeart trackId={track.canonicalId} isFavorite={isFavorite} size={20} />
        </button>
      </div>

      {artist && (
        <button
          type="button"
          onClick={() => void openArtist(track.artists[0])}
          className="flex w-full items-center gap-3 rounded-2xl bg-white/[0.04] p-3 text-left hover:bg-white/[0.07]"
        >
          {image && <img src={thumbUrl(image, 300)} alt="" className="h-16 w-16 shrink-0 rounded-full object-cover" />}
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-asio-faint">{t('Artist')}</div>
            <div className="truncate text-[15px] font-semibold text-asio-text">{artist.name}</div>
            {typeof artist.monthlyListeners === 'number' && (
              <div className="truncate text-[12px] text-asio-muted">
                {new Intl.NumberFormat(t('en-US')).format(artist.monthlyListeners)} {t('monthly listeners')}
              </div>
            )}
          </div>
        </button>
      )}
    </div>
  );
}
