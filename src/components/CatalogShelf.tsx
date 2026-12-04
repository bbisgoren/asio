import { t } from '../../electron/i18n';
import { MusicNote, User } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import { thumbUrl } from '../lib/artwork';
import type { CatalogAlbumSummary, CatalogArtistSummary, CatalogPlaylistSummary } from '../types/asio';

const GRID =
  '-mr-4 flex gap-3 overflow-x-auto pb-2 sm:mr-0 sm:grid sm:grid-cols-[repeat(auto-fill,minmax(140px,1fr))] sm:gap-[18px] sm:overflow-visible';

const RELEASE_TYPES: Record<string, string> = {
  ALBUM: t('Album'),
  SINGLE: 'Single',
  EP: 'EP',
  COMPILATION: t('Compilation')
};

export function releaseTypeLabel(type?: string): string {
  return (type && RELEASE_TYPES[type]) || t('Album');
}

export function Shelf({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="mt-8">
      <h2 className="mb-3.5 text-[19px] font-bold tracking-[-0.02em] text-asio-text">{title}</h2>
      <div className={GRID}>{children}</div>
    </section>
  );
}

function Cover({ url, round }: { url?: string; round?: boolean }) {
  return (
    <div
      className={`relative aspect-square w-full overflow-hidden bg-asio-elevated ${round ? 'rounded-full' : 'rounded-[10px]'}`}
    >
      {url ? (
        <img src={thumbUrl(url, 300)} loading="lazy" decoding="async" alt="" className="h-full w-full object-cover" />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-asio-faint">
          {round ? <User size={36} /> : <MusicNote size={36} />}
        </div>
      )}
    </div>
  );
}

const CARD = 'group w-32 shrink-0 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-white/60 sm:w-auto';

export function AlbumCard({
  album,
  onOpen,
  showArtist = false
}: {
  album: CatalogAlbumSummary;
  onOpen: (album: CatalogAlbumSummary) => void;
  showArtist?: boolean;
}) {
  const meta = [album.year, showArtist ? album.artistNames : releaseTypeLabel(album.type)].filter(Boolean).join(' · ');
  return (
    <button type="button" className={CARD} onClick={() => onOpen(album)} aria-label={t('Open {0} album', album.title)}>
      <Cover url={album.artworkUrl} />
      <div className="mt-2.5 truncate text-[13.5px] font-medium text-asio-text">{album.title}</div>
      <div className="truncate text-[12.5px] text-asio-faint">{meta}</div>
    </button>
  );
}

export function ArtistCard({
  artist,
  onOpen
}: {
  artist: CatalogArtistSummary;
  onOpen: (artist: CatalogArtistSummary) => void;
}) {
  return (
    <button type="button" className={CARD} onClick={() => onOpen(artist)} aria-label={t('Open {0} artist page', artist.name)}>
      <Cover url={artist.imageUrl} round />
      <div className="mt-2.5 truncate text-center text-[13.5px] font-medium text-asio-text">{artist.name}</div>
      <div className="truncate text-center text-[12.5px] text-asio-faint">{t('Artist')}</div>
    </button>
  );
}

export function PlaylistCard({
  playlist,
  onOpen
}: {
  playlist: CatalogPlaylistSummary;
  onOpen: (playlist: CatalogPlaylistSummary) => void;
}) {
  return (
    <button type="button" className={CARD} onClick={() => onOpen(playlist)} aria-label={t('Open {0} playlist', playlist.title)}>
      <Cover url={playlist.artworkUrl} />
      <div className="mt-2.5 truncate text-[13.5px] font-medium text-asio-text">{playlist.title}</div>
      <div className="truncate text-[12.5px] text-asio-faint">{playlist.ownerName ?? t('Playlist')}</div>
    </button>
  );
}

/** Placeholder shown while a page is loading. */
export function CatalogSkeleton() {
  return (
    <div className="animate-pulse px-4 pt-8 sm:px-9" aria-busy="true" aria-label={t('Loading')}>
      <div className="flex items-end gap-6">
        <div className="h-40 w-40 rounded-xl bg-white/[0.06] sm:h-[168px] sm:w-[168px]" />
        <div className="flex-1 space-y-3">
          <div className="h-3 w-24 rounded bg-white/[0.06]" />
          <div className="h-8 w-2/3 rounded bg-white/[0.08]" />
          <div className="h-3 w-40 rounded bg-white/[0.06]" />
        </div>
      </div>
    </div>
  );
}

export function CatalogError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="mx-4 mt-10 rounded-xl bg-white/[0.03] px-6 py-12 text-center sm:mx-9">
      <p className="text-sm text-asio-muted">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 rounded-full bg-white/[0.08] px-4 py-2 text-[13px] font-medium text-asio-text hover:bg-white/[0.13]"
      >
        {t('Try again')}
      </button>
    </div>
  );
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat(t('en-US')).format(value);
}
