import { useEffect, useState } from 'react';
import { SpotifyGlyph, YouTubeMusicGlyph } from '../components/PlatformIcons';
import { TrackList } from '../components/TrackList';
import { getAsioBridge } from '../data/demoData';
import { useAppStore } from '../store/useAppStore';
import type { SearchFilter, Track } from '../types/asio';

const QUICK_SUGGESTIONS = [
  'Türkçe Alternatif',
  'Gece Sürüşü',
  'Akustik',
  'Lo-Fi',
  'Synthwave',
  'Klasik'
];

export function SearchPage() {
  const query = useAppStore((s) => s.searchQuery);
  const setSearchQuery = useAppStore((s) => s.setSearchQuery);
  const advancedMode = useAppStore((s) => s.settings.advancedMode);
  const showTechnical = useAppStore((s) => s.settings.showQualityBadge);
  const showSourceFilter = advancedMode && showTechnical;
  const logDev = useAppStore((s) => s.logDev);
  const [filter, setFilter] = useState<SearchFilter>('ALL');
  const [results, setResults] = useState<Track[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setError(null);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    const runSearch = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const tracks = await getAsioBridge().search.unified(trimmed, filter);
        if (!cancelled) setResults(tracks);
      } catch (err) {
        if (!cancelled) {
          logDev(`Arama hatası: ${err instanceof Error ? err.message : String(err)}`, 'error');
          setError('Arama şu an yapılamadı. İnternet bağlantını kontrol edip tekrar dene.');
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
  }, [query, filter, logDev]);

  // Kaynak filtresi yalnızca Gelişmiş mod + "Teknik bilgileri göster" açıkken kullanılabilir.
  useEffect(() => {
    if (!showSourceFilter) setFilter('ALL');
  }, [showSourceFilter]);

  const filters: Array<{ id: SearchFilter; label: string }> = [
    { id: 'ALL', label: 'Tümü' },
    { id: 'SPOTIFY', label: 'Spotify' },
    { id: 'YOUTUBE_MUSIC', label: 'YouTube Music' }
  ];

  return (
    <div className="min-h-full w-full pb-10">
      {/* Mobil düzende üst çubukta arama yok: sayfa içi arama kutusu */}
      <div className="px-4 pt-4 sm:hidden">
        <input
          type="search"
          value={query}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Şarkı, sanatçı veya albüm ara"
          aria-label="Şarkı, sanatçı veya albüm ara"
          className="h-10 w-full rounded-xl bg-asio-elevated px-4 text-sm text-asio-text placeholder-asio-faint outline-none focus:ring-2 focus:ring-white/50"
        />
      </div>

      {showSourceFilter && (
      <div className="frosted-bar sticky top-0 z-20 flex items-center gap-2.5 px-6 py-3.5">
        {filters.map((f) => {
          const active = filter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-[13px] font-medium transition-colors ${
                active
                  ? 'bg-white text-black'
                  : 'bg-white/[0.08] text-white/90 hover:bg-white/[0.15]'
              }`}
            >
              {f.id === 'SPOTIFY' && <SpotifyGlyph size={14} className={active ? 'text-black' : 'text-[#1ed760]'} />}
              {f.id === 'YOUTUBE_MUSIC' && (
                <YouTubeMusicGlyph size={14} className={active ? 'text-black' : 'text-[#ff0033]'} />
              )}
              <span>{f.label}</span>
            </button>
          );
        })}
      </div>
      )}

      <div className="px-4 pt-5 sm:px-9">
        {isLoading ? (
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
        ) : results.length > 0 ? (
          <>
            <h1 className="mb-3 text-[20px] font-bold tracking-[-0.02em] text-white">
              Şarkılar
            </h1>
            <TrackList tracks={results} stickyTopClass={showSourceFilter ? 'top-[60px]' : 'top-0'} />
          </>
        ) : query.trim() ? (
          <div className="py-16 text-sm text-[#a7a7a7]">
            &ldquo;{query}&rdquo; için sonuç bulunamadı.
          </div>
        ) : (
          <div className="py-12">
            <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-asio-text">
              Ne dinlemek istersin?
            </h1>
            <p className="mt-1.5 text-sm text-asio-muted">
              Bir şarkı, sanatçı veya albüm adı yaz ya da hızlıca keşfet.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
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
          </div>
        )}
      </div>
    </div>
  );
}
