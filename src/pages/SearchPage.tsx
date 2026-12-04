import { t } from '../../electron/i18n';
import { useEffect, useState } from 'react';
import { ArrowsClockwise, MusicNote, Play } from '@phosphor-icons/react';
import { AlbumCard, ArtistCard, PlaylistCard, Shelf } from '../components/CatalogShelf';
import { SpotifyGlyph, YouTubeMusicGlyph } from '../components/PlatformIcons';
import { TrackList } from '../components/TrackList';
import { getAsioBridge } from '../data/demoData';
import { thumbUrl } from '../lib/artwork';
import { useAppStore } from '../store/useAppStore';
import { formatArtists, type CatalogSearchResult, type SearchFilter, type Track } from '../types/asio';

const EMPTY_CATALOG: CatalogSearchResult = { albums: [], artists: [], playlists: [] };
const SHELF_LIMIT = 6;

const QUICK_SUGGESTIONS = [
  t('Indie Rock'),
  t('Night Drive'),
  t('Acoustic'),
  'Lo-Fi',
  'Synthwave',
  t('Classical')
];

export function SearchPage() {
  const query = useAppStore((s) => s.searchQuery);
  const setSearchQuery = useAppStore((s) => s.setSearchQuery);
  const demoMode = useAppStore((s) => s.settings.demoMode);
  const spotifyConnected = useAppStore((s) => s.spotifyAuth.isConnected);
  const ytConnected = useAppStore((s) => s.ytMusicAuth.isConnected);
  const discoverFeed = useAppStore((s) => s.discoverFeed);
  const isLoadingDiscover = useAppStore((s) => s.isLoadingDiscover);
  const refreshDiscover = useAppStore((s) => s.refreshDiscover);
  const playQueue = useAppStore((s) => s.playQueue);
  const setView = useAppStore((s) => s.setView);
  const logDev = useAppStore((s) => s.logDev);
  const importPlaylistUrl = useAppStore((s) => s.importPlaylistUrl);
  const showToast = useAppStore((s) => s.showToast);
  const [catalog, setCatalog] = useState<CatalogSearchResult>(EMPTY_CATALOG);
  const [filter, setFilter] = useState<SearchFilter>('ALL');
  const [results, setResults] = useState<Track[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void refreshDiscover(false);
  }, [spotifyConnected, ytConnected, demoMode, refreshDiscover]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setCatalog(EMPTY_CATALOG);
      setError(null);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    const runSearch = async () => {
      setIsLoading(true);
      setError(null);
      // Artist/album/playlist results come from the Spotify catalog; errors here do not break track search
      const wantsCatalog = filter !== 'YOUTUBE_MUSIC' && (spotifyConnected || demoMode);
      const catalogPromise = wantsCatalog
        ? getAsioBridge()
            .catalog.search(trimmed)
            .catch((err: unknown) => {
              logDev(`Catalog search: ${err instanceof Error ? err.message : String(err)}`, 'warn');
              return EMPTY_CATALOG;
            })
        : Promise.resolve(EMPTY_CATALOG);
      try {
        const [tracks, found] = await Promise.all([
          getAsioBridge().search.unified(trimmed, filter),
          catalogPromise
        ]);
        if (!cancelled) {
          setResults(tracks);
          setCatalog(found);
        }
      } catch (err) {
        if (!cancelled) {
          logDev(`Search error: ${err instanceof Error ? err.message : String(err)}`, 'error');
          setError(t('Could not complete search right now. Check your internet connection and try again.'));
          setResults([]);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    const timer = setTimeout(() => void runSearch(), 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, filter, spotifyConnected, demoMode, logDev]);

  const filters: Array<{ id: SearchFilter; label: string }> = [
    { id: 'ALL', label: t('All') },
    { id: 'SPOTIFY', label: 'Spotify' },
    { id: 'YOUTUBE_MUSIC', label: 'YouTube Music' }
  ];

  const discoverSections = (discoverFeed?.sections ?? []).filter(
    (section) => filter === 'ALL' || section.source === filter
  );
  const hasConnectedDiscoverSource = demoMode || spotifyConnected || ytConnected;
  const hasCatalogHits =
    catalog.artists.length > 0 || catalog.albums.length > 0 || catalog.playlists.length > 0;

  /** Adds another user's playlist to the library and opens it (like Spotify's "Add to Your Library"). */
  const openCatalogPlaylist = (playlist: { id: string; title: string }) => {
    const existing = useAppStore
      .getState()
      .library.playlists.find((p) => p.id === playlist.id || p.remoteId === playlist.id);
    if (existing) {
      setView({ type: 'playlist', playlistId: existing.id });
      return;
    }
    void importPlaylistUrl(`https://open.spotify.com/playlist/${playlist.id}`).catch((err: unknown) => {
      logDev(`Could not open playlist: ${err instanceof Error ? err.message : String(err)}`, 'warn');
      showToast(t('Could not open "{0}".', playlist.title));
    });
  };
  const needsSpotifyConnection = filter === 'SPOTIFY' && !spotifyConnected && !demoMode;

  const connectPrompt = (message: string) => (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-asio-elevated px-4 py-3 text-[13px] text-asio-muted ring-1 ring-white/[0.06]">
      <span>{message}</span>
      <button
        type="button"
        onClick={() => setView({ type: 'accounts' })}
        className="font-medium text-asio-text underline underline-offset-2 hover:text-white"
      >
        {t('Go to Settings')}
      </button>
    </div>
  );

  return (
    <div className="min-h-full w-full pb-10">
      {/* No search bar in the top bar on mobile layout: inline search input */}
      <div className="px-4 pt-4 min-[720px]:hidden">
        <input
          type="search"
          value={query}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={t('Search songs, artists, albums, or paste a YouTube link')}
          aria-label={t('Search songs, artists, albums, or paste a YouTube link')}
          className="h-10 w-full rounded-xl bg-asio-elevated px-4 text-sm text-asio-text placeholder-asio-faint outline-none focus:ring-2 focus:ring-white/50"
        />
      </div>

      {!query.trim() && (
        <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-5 sm:px-9">
          <div>
            <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-asio-text">{t('Discover')}</h1>
            <p className="mt-1 text-sm text-asio-muted">
              {t('Recommendations automatically refreshed from your connected accounts, or quick search.')}
            </p>
          </div>
          <button
            type="button"
            disabled={isLoadingDiscover}
            onClick={() => void refreshDiscover(true)}
            className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-white/[0.08] px-3 text-[12.5px] font-medium text-asio-text transition-colors hover:bg-white/[0.14] disabled:opacity-40"
          >
            <ArrowsClockwise size={14} className={isLoadingDiscover ? 'animate-spin' : ''} />
            {isLoadingDiscover ? t('Refreshing…') : t('Refresh')}
          </button>
        </div>
      )}

      <div
        role="group"
        aria-label={t('Search source')}
        className="frosted-bar sticky top-0 z-20 flex items-center gap-2.5 overflow-x-auto px-4 py-3.5 sm:px-9"
      >
        {filters.map((f) => {
          const active = filter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(f.id)}
              className={`flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-[13px] font-medium transition-colors ${
                active
                  ? 'bg-white text-black'
                  : 'bg-white/[0.08] text-white/90 hover:bg-white/[0.15]'
              }`}
            >
              {f.id === 'SPOTIFY' && (
                <SpotifyGlyph decorative size={14} className={active ? 'text-black' : 'text-[#1ed760]'} />
              )}
              {f.id === 'YOUTUBE_MUSIC' && (
                <YouTubeMusicGlyph decorative size={14} className={active ? 'text-black' : 'text-[#ff0033]'} />
              )}
              <span>{f.label}</span>
            </button>
          );
        })}
      </div>

      <div className="px-4 pt-2 sm:px-9">
        {query.trim() && needsSpotifyConnection ? (
          connectPrompt(t('Connect your Spotify account first to search on Spotify.'))
        ) : isLoading ? (
          <div className="space-y-2 pt-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex h-14 items-center gap-4 px-3">
                <div className="asio-skeleton h-4 w-5 rounded" />
                <div className="asio-skeleton h-10 w-10 rounded-[4px]" />
                <div className="flex-1 space-y-2">
                  <div className="asio-skeleton h-3.5 w-1/3 rounded" />
                  <div className="asio-skeleton h-3 w-1/5 rounded" />
                </div>
                <div className="asio-skeleton h-3.5 w-10 rounded" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="rounded-lg bg-white/[0.06] px-4 py-3 text-sm text-amber-300">{error}</div>
        ) : results.length > 0 || hasCatalogHits ? (
          <>
            {results.length > 0 && (
              <>
                <h1 className="mb-3 text-[20px] font-bold tracking-[-0.02em] text-white">
                  {t('Songs')}
                </h1>
                <TrackList tracks={results} stickyTopClass="top-[60px]" />
              </>
            )}
            {catalog.artists.length > 0 && (
              <Shelf title={t('Artists')}>
                {catalog.artists.slice(0, SHELF_LIMIT).map((artist) => (
                  <ArtistCard
                    key={artist.id}
                    artist={artist}
                    onOpen={(a) => setView({ type: 'artist', artistId: a.id })}
                  />
                ))}
              </Shelf>
            )}
            {catalog.albums.length > 0 && (
              <Shelf title={t('Albums')}>
                {catalog.albums.slice(0, SHELF_LIMIT).map((album) => (
                  <AlbumCard
                    key={album.id}
                    album={album}
                    showArtist
                    onOpen={(a) => setView({ type: 'album', albumId: a.id })}
                  />
                ))}
              </Shelf>
            )}
            {catalog.playlists.length > 0 && (
              <Shelf title={t('Playlists')}>
                {catalog.playlists.slice(0, SHELF_LIMIT).map((playlist) => (
                  <PlaylistCard key={playlist.id} playlist={playlist} onOpen={openCatalogPlaylist} />
                ))}
              </Shelf>
            )}
          </>
        ) : query.trim() ? (
          <div className="py-16 text-sm text-[#a7a7a7]">
            {t('No results for &ldquo;')}{query}&rdquo;.
          </div>
        ) : (
          <div className="space-y-7 pb-6 pt-3">
            <div className="flex flex-wrap gap-2">
              {QUICK_SUGGESTIONS.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => setSearchQuery(term)}
                  className="rounded-full bg-asio-elevated px-4 py-2 text-[13px] font-medium text-asio-text ring-1 ring-white/[0.06] transition-colors hover:bg-white/[0.1]"
                >
                  {term}
                </button>
              ))}
            </div>

            {needsSpotifyConnection ? (
              connectPrompt(t('Connect your Spotify account first to see Spotify recommendations.'))
            ) : isLoadingDiscover && discoverSections.length === 0 ? (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(145px,1fr))] gap-[18px]">
                {[0, 1, 2, 3, 4].map((i) => (
                  <div key={i} className="space-y-2">
                    <div className="asio-skeleton aspect-square w-full rounded-[10px]" />
                    <div className="asio-skeleton h-3.5 w-3/4 rounded" />
                    <div className="asio-skeleton h-3 w-1/2 rounded" />
                  </div>
                ))}
              </div>
            ) : discoverSections.length > 0 ? (
              discoverSections.map((section) => (
                <section key={section.id} className="space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {section.source === 'SPOTIFY' ? (
                        <SpotifyGlyph size={15} className="text-[#1ed760]" />
                      ) : (
                        <YouTubeMusicGlyph size={15} className="text-[#ff0033]" />
                      )}
                      <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-asio-text">
                        {section.title}
                      </h2>
                    </div>
                    {section.subtitle && (
                      <span className="truncate text-xs text-asio-faint">{section.subtitle}</span>
                    )}
                  </div>
                  <div className="-mr-4 flex gap-3 overflow-x-auto pb-2 sm:mr-0 sm:grid sm:grid-cols-[repeat(auto-fill,minmax(145px,1fr))] sm:gap-[18px] sm:overflow-visible">
                    {section.tracks.map((track, idx) => (
                      <button
                        key={track.canonicalId}
                        type="button"
                        onClick={() => void playQueue(section.tracks, idx)}
                        className="group w-32 shrink-0 text-left sm:w-auto"
                      >
                        <div className="relative aspect-square w-full overflow-hidden rounded-[10px] bg-asio-elevated">
                          {track.artworkUrl ? (
                            <img
                              src={thumbUrl(track.artworkUrl, 300)}
                              loading="lazy"
                              decoding="async"
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-asio-faint">
                              <MusicNote size={28} />
                            </div>
                          )}
                          <div className="absolute bottom-2 right-2 flex h-10 w-10 translate-y-1 items-center justify-center rounded-full bg-asio-accent text-asio-accent-ink opacity-0 shadow-lg transition-all group-hover:translate-y-0 group-hover:opacity-100">
                            <Play size={16} weight="fill" />
                          </div>
                        </div>
                        <div className="mt-2 truncate text-[13.5px] font-medium text-asio-text">
                          {track.title}
                        </div>
                        <div className="truncate text-[12.5px] text-asio-faint">
                          {formatArtists(track.artists)}
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              ))
            ) : !hasConnectedDiscoverSource ? (
              connectPrompt(
                t('Connect Spotify or YouTube Music to see personalized Discover playlists updated here automatically.')
              )
            ) : filter !== 'ALL' ? (
              <div className="text-[13px] text-asio-muted">{t('No recommendations for this source right now.')}</div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
