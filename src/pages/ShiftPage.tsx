import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowsLeftRight,
  Check,
  CheckCircle,
  Link as LinkIcon,
  MagnifyingGlass,
  MusicNote,
  Play,
  SkipForward,
  Sparkle,
  WarningCircle,
  XCircle
} from '@phosphor-icons/react';
import { AppleMusicGlyph, SpotifyGlyph, YouTubeMusicGlyph } from '../components/PlatformIcons';
import { getAsioBridge } from '../data/demoData';
import { useAppStore } from '../store/useAppStore';
import {
  formatArtists,
  formatDuration,
  type ShiftDestination,
  type ShiftExecuteResult,
  type ShiftMatchItem,
  type ShiftSourcePreview,
  type Track
} from '../types/asio';

type WizardStep = 1 | 2 | 3 | 4;
type SourceMode = 'url' | 'library';
type ReviewFilter = 'all' | 'matched' | 'review' | 'unmatched' | 'skipped';

export function ShiftPage() {
  const library = useAppStore((s) => s.library);
  const spotifyAuth = useAppStore((s) => s.spotifyAuth);
  const appleAuth = useAppStore((s) => s.appleAuth);
  const setView = useAppStore((s) => s.setView);
  const setLibrarySnapshot = useAppStore((s) => s.setLibrarySnapshot);
  const connectAppleMusicWeb = useAppStore((s) => s.connectAppleMusicWeb);
  const syncAllPlatforms = useAppStore((s) => s.syncAllPlatforms);
  const showToast = useAppStore((s) => s.showToast);

  const [step, setStep] = useState<WizardStep>(1);
  const [sourceMode, setSourceMode] = useState<SourceMode>('url');
  const [sourceUrl, setSourceUrl] = useState('');
  const [loadingSource, setLoadingSource] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [sourcePreview, setSourcePreview] = useState<ShiftSourcePreview | null>(null);

  const [destination, setDestination] = useState<ShiftDestination>('ASIO_LOCAL');
  const [targetTitle, setTargetTitle] = useState('');
  const [existingPlaylistId, setExistingPlaylistId] = useState<string>('');
  const [matching, setMatching] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);

  const [matchItems, setMatchItems] = useState<ShiftMatchItem[]>([]);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [manualQuery, setManualQuery] = useState('');
  const [manualResults, setManualResults] = useState<Track[]>([]);
  const [searchingManual, setSearchingManual] = useState(false);

  const [executing, setExecuting] = useState(false);
  const [executeError, setExecuteError] = useState<string | null>(null);
  const [executeResult, setExecuteResult] = useState<ShiftExecuteResult | null>(null);

  const [connectingAppleWeb, setConnectingAppleWeb] = useState(false);

  const counts = useMemo(() => {
    let matched = 0;
    let review = 0;
    let unmatched = 0;
    let skipped = 0;
    for (const item of matchItems) {
      if (item.status === 'matched') matched++;
      else if (item.status === 'review') review++;
      else if (item.status === 'unmatched') unmatched++;
      else if (item.status === 'skipped') skipped++;
    }
    return { matched, review, unmatched, skipped, ready: matched + review };
  }, [matchItems]);

  const filteredItems = useMemo(() => {
    if (reviewFilter === 'all') return matchItems;
    return matchItems.filter((i) => i.status === reviewFilter);
  }, [matchItems, reviewFilter]);

  const eligibleExistingPlaylists = useMemo(() => {
    return library.playlists.filter((p) => {
      if (destination === 'ASIO_LOCAL') return p.source === 'LOCAL';
      if (destination === 'SPOTIFY') return p.source === 'SPOTIFY';
      return p.source === 'APPLE_MUSIC';
    });
  }, [library.playlists, destination]);

  const handleLoadUrl = async () => {
    setSourceError(null);
    setLoadingSource(true);
    try {
      const preview = await getAsioBridge().shift.previewUrl(sourceUrl);
      setSourcePreview(preview);
      setTargetTitle(preview.title);
      setStep(2);
    } catch (err) {
      setSourceError(err instanceof Error ? err.message : 'Liste okunamadı.');
    } finally {
      setLoadingSource(false);
    }
  };

  const handleSelectLibrarySource = async (playlistId: string) => {
    setSourceError(null);
    setLoadingSource(true);
    try {
      const preview = await getAsioBridge().shift.previewLibrary(playlistId);
      if (preview.tracks.length === 0) {
        setSourceError('Bu listede aktarılacak parça bulunmuyor.');
        return;
      }
      setSourcePreview(preview);
      setTargetTitle(preview.title);
      setStep(2);
    } catch (err) {
      setSourceError(err instanceof Error ? err.message : 'Liste yüklenemedi.');
    } finally {
      setLoadingSource(false);
    }
  };

  const handleQuickAppleWebLogin = async () => {
    setConnectingAppleWeb(true);
    setSourceError(null);
    try {
      await connectAppleMusicWeb('tr');
      await syncAllPlatforms();
    } catch (err) {
      setSourceError(err instanceof Error ? err.message : 'Apple Music girişi tamamlanamadı.');
    } finally {
      setConnectingAppleWeb(false);
    }
  };

  const handleStartMatching = async () => {
    if (!sourcePreview) return;
    setMatchError(null);
    setMatching(true);
    try {
      const items = await getAsioBridge().shift.match(sourcePreview.tracks, destination);
      setMatchItems(items);
      setReviewFilter('all');
      setStep(3);
    } catch (err) {
      setMatchError(err instanceof Error ? err.message : 'Eşleştirme sırasında hata oluştu.');
    } finally {
      setMatching(false);
    }
  };

  const handleToggleSkip = (itemId: string) => {
    setMatchItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        if (item.status === 'skipped') {
          return {
            ...item,
            status: item.matchedTrack
              ? item.confidence >= 0.78
                ? 'matched'
                : 'review'
              : 'unmatched'
          };
        }
        return { ...item, status: 'skipped' };
      })
    );
  };

  const handlePickAlternative = (itemId: string, chosen: Track) => {
    setMatchItems((prev) =>
      prev.map((item) =>
        item.id === itemId
          ? {
              ...item,
              matchedTrack: chosen,
              confidence: 1.0,
              status: 'matched'
            }
          : item
      )
    );
    setEditingItemId(null);
    setManualResults([]);
    setManualQuery('');
  };

  const handleOpenRematch = (item: ShiftMatchItem) => {
    if (editingItemId === item.id) {
      setEditingItemId(null);
      setManualResults([]);
      return;
    }
    setEditingItemId(item.id);
    setManualQuery(`${item.sourceTrack.artists[0]?.name ?? ''} ${item.sourceTrack.title}`.trim());
    setManualResults([]);
  };

  const handleManualSearch = async () => {
    if (!manualQuery.trim()) return;
    setSearchingManual(true);
    try {
      const res = await getAsioBridge().shift.searchManual(manualQuery, destination);
      setManualResults(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Arama başarısız.');
    } finally {
      setSearchingManual(false);
    }
  };

  const handleExecuteShift = async () => {
    if (!sourcePreview) return;
    setExecuteError(null);
    setExecuting(true);
    try {
      const res = await getAsioBridge().shift.execute({
        title: targetTitle.trim() || sourcePreview.title,
        description: sourcePreview.description,
        artworkUrl: sourcePreview.artworkUrl,
        destination,
        existingPlaylistId: existingPlaylistId || undefined,
        items: matchItems
      });
      setLibrarySnapshot(res.snapshot);
      setExecuteResult(res);
      setStep(4);
      showToast(`${res.transferredCount} şarkı başarıyla aktarıldı!`);
    } catch (err) {
      setExecuteError(err instanceof Error ? err.message : 'Aktarım tamamlanamadı.');
    } finally {
      setExecuting(false);
    }
  };

  const resetWizard = () => {
    setStep(1);
    setSourcePreview(null);
    setSourceUrl('');
    setMatchItems([]);
    setExecuteResult(null);
    setSourceError(null);
    setMatchError(null);
    setExecuteError(null);
    setExistingPlaylistId('');
  };

  const destinationLabel =
    destination === 'ASIO_LOCAL'
      ? 'ASIO Kütüphanesi'
      : destination === 'SPOTIFY'
        ? 'Spotify'
        : 'Apple Music';

  return (
    <div className="min-h-full w-full space-y-6 p-6 pb-16">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#1ed760] uppercase">
            <ArrowsLeftRight size={14} weight="bold" />
            <span>Listeleri taşı</span>
          </div>
          <h1 className="mt-1 text-[28px] font-bold tracking-[-0.025em] text-white">
            Bir listeyi başka uygulamaya taşı
          </h1>
          <p className="mt-1 text-sm text-[#a7a7a7]">
            Spotify veya Apple Music listesini seç, şarkıları kontrol et ve istediğin yere aktar.
          </p>
        </div>

        {/* Stepper */}
        <div className="flex items-center gap-1.5 rounded-full bg-[#1a1a1a] p-1 text-xs">
          {[
            { num: 1, label: 'Kaynak' },
            { num: 2, label: 'Hedef' },
            { num: 3, label: 'İncele' },
            { num: 4, label: 'Sonuç' }
          ].map((s) => (
            <div
              key={s.num}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 font-medium transition-colors ${
                step === s.num
                  ? 'bg-white text-black'
                  : step > s.num
                    ? 'text-[#1ed760]'
                    : 'text-[#8e8e8e]'
              }`}
            >
              <span>{s.num}.</span>
              <span>{s.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* STEP 1: Choose Source */}
      {step === 1 && (
        <div className="space-y-5">
          {/* Source mode toggle */}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setSourceMode('url');
                setSourceError(null);
              }}
              className={`flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                sourceMode === 'url'
                  ? 'bg-white text-black'
                  : 'bg-[#1f1f1f] text-[#d4d4d4] hover:bg-[#2a2a2a]'
              }`}
            >
              <LinkIcon size={14} weight="bold" />
              <span>Bağlantı yapıştır</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceMode('library');
                setSourceError(null);
              }}
              className={`flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                sourceMode === 'library'
                  ? 'bg-white text-black'
                  : 'bg-[#1f1f1f] text-[#d4d4d4] hover:bg-[#2a2a2a]'
              }`}
            >
              <MusicNote size={14} weight="bold" />
              <span>Kütüphanenden Seç</span>
            </button>
          </div>

          {sourceMode === 'url' ? (
            <section className="rounded-lg bg-[#1a1a1a] p-6">
              <div className="flex items-center gap-2.5">
                <AppleMusicGlyph size={20} />
                <SpotifyGlyph size={20} />
                <h2 className="text-base font-semibold text-white">
                  Liste bağlantısı
                </h2>
              </div>
              <p className="mt-1.5 text-xs text-[#a7a7a7]">
                Spotify veya Apple Music'te bir listeyi ya da albümü paylaş, bağlantıyı buraya yapıştır.
                Giriş yapman gerekmez.
              </p>

              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <input
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && sourceUrl.trim()) void handleLoadUrl();
                  }}
                  placeholder="Liste bağlantısını yapıştır"
                  className="flex-1 rounded-md bg-[#121212] px-4 py-3 text-sm text-white placeholder-[#737373] outline-none focus:ring-1 focus:ring-white/50"
                />
                <button
                  type="button"
                  onClick={() => void handleLoadUrl()}
                  disabled={loadingSource || !sourceUrl.trim()}
                  className="flex items-center justify-center gap-2 rounded-md bg-[#1ed760] px-6 py-3 text-xs font-semibold text-black transition-colors hover:bg-[#3be477] disabled:opacity-40"
                >
                  <span>{loadingSource ? 'Okunuyor...' : 'Listeyi Getir'}</span>
                  <ArrowRight size={15} weight="bold" />
                </button>
              </div>

              {sourceError && (
                <div role="alert" className="mt-3 flex items-center gap-2 text-xs text-amber-300">
                  <WarningCircle size={15} />
                  <span>{sourceError}</span>
                </div>
              )}
            </section>
          ) : (
            <section className="space-y-4 rounded-lg bg-[#1a1a1a] p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-white">Bağlı ve Yerel Listelerin</h2>
                  <p className="text-xs text-[#a7a7a7]">
                    Aktarmak istediğin kaynak çalma listesini seç.
                  </p>
                </div>

                {!appleAuth.isConnected && (
                  <button
                    type="button"
                    onClick={() => void handleQuickAppleWebLogin()}
                    disabled={connectingAppleWeb}
                    className="flex items-center gap-2 rounded-full bg-[#fa243c] px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    <AppleMusicGlyph size={14} />
                    <span>
                      {connectingAppleWeb
                        ? 'Giriş bekleniyor...'
                        : 'Apple Music ile Giriş Yap (Ücretsiz)'}
                    </span>
                  </button>
                )}
              </div>

              {sourceError && (
                <div role="alert" className="flex items-center gap-2 text-xs text-amber-300">
                  <WarningCircle size={15} />
                  <span>{sourceError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                <button
                  type="button"
                  onClick={() => void handleSelectLibrarySource('liked')}
                  className="flex items-center gap-3 rounded-md bg-[#121212] p-3 text-left transition-colors hover:bg-white/[0.08]"
                >
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded bg-[#2a2a2e] text-[#1ed760]">
                    <Sparkle size={20} weight="fill" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-white">
                      Beğenilen Şarkılar
                    </div>
                    <div className="text-xs text-[#a7a7a7] tabular-nums">
                      {library.favorites.length} şarkı
                    </div>
                  </div>
                </button>

                {library.playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => void handleSelectLibrarySource(pl.id)}
                    className="flex items-center gap-3 rounded-md bg-[#121212] p-3 text-left transition-colors hover:bg-white/[0.08]"
                  >
                    {pl.artworkUrl ? (
                      <img
                        src={pl.artworkUrl}
                        alt={pl.title}
                        className="h-12 w-12 shrink-0 rounded object-cover"
                      />
                    ) : (
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded bg-[#242424] text-[#8e8e8e]">
                        <MusicNote size={18} />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-white">{pl.title}</div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#a7a7a7] tabular-nums">
                        {pl.source === 'SPOTIFY' && <SpotifyGlyph size={11} />}
                        {pl.source === 'APPLE_MUSIC' && <AppleMusicGlyph size={11} />}
                        <span>{pl.trackCount} şarkı</span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* STEP 2: Choose Destination */}
      {step === 2 && sourcePreview && (
        <div className="space-y-5">
          {/* Source summary banner */}
          <div className="flex items-center justify-between gap-4 rounded-lg bg-[#1a1a1a] p-4">
            <div className="flex min-w-0 items-center gap-3.5">
              {sourcePreview.artworkUrl ? (
                <img
                  src={sourcePreview.artworkUrl}
                  alt={sourcePreview.title}
                  className="h-14 w-14 shrink-0 rounded object-cover"
                />
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded bg-[#242424] text-[#8e8e8e]">
                  <MusicNote size={22} />
                </div>
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs text-[#a7a7a7]">
                  {sourcePreview.sourcePlatform === 'APPLE_MUSIC' && <AppleMusicGlyph size={13} />}
                  {sourcePreview.sourcePlatform === 'SPOTIFY' && <SpotifyGlyph size={13} />}
                  <span>Kaynak Liste • {sourcePreview.tracks.length} şarkı</span>
                </div>
                <div className="truncate text-base font-semibold text-white">
                  {sourcePreview.title}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/[0.14]"
            >
              <ArrowLeft size={13} />
              <span>Değiştir</span>
            </button>
          </div>

          {/* Destination Cards */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <button
              type="button"
              onClick={() => {
                setDestination('ASIO_LOCAL');
                setExistingPlaylistId('');
              }}
              className={`rounded-lg border p-4 text-left transition-colors ${
                destination === 'ASIO_LOCAL'
                  ? 'border-[#1ed760] bg-[#1ed760]/10'
                  : 'border-white/10 bg-[#1a1a1a] hover:bg-[#222222]'
              }`}
            >
              <div className="flex items-center justify-between">
                <YouTubeMusicGlyph size={22} />
                <span className="rounded-full bg-[#1ed760]/20 px-2 py-0.5 text-[10px] font-semibold text-[#1ed760]">
                  Ücretsiz
                </span>
              </div>
              <div className="mt-3 text-sm font-semibold text-white">ASIO'da yeni liste</div>
              <p className="mt-1 text-xs text-[#a7a7a7]">
                Şarkıları bulur ve hemen dinleyebileceğin bir liste oluşturur.
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setDestination('SPOTIFY');
                setExistingPlaylistId('');
              }}
              className={`rounded-lg border p-4 text-left transition-colors ${
                destination === 'SPOTIFY'
                  ? 'border-[#1ed760] bg-[#1ed760]/10'
                  : 'border-white/10 bg-[#1a1a1a] hover:bg-[#222222]'
              }`}
            >
              <div className="flex items-center justify-between">
                <SpotifyGlyph size={22} />
                <span
                  className={`text-[11px] font-medium ${
                    spotifyAuth.isConnected ? 'text-[#1ed760]' : 'text-[#8e8e8e]'
                  }`}
                >
                  {spotifyAuth.isConnected ? 'Bağlı' : 'Bağlı değil'}
                </span>
              </div>
              <div className="mt-3 text-sm font-semibold text-white">Spotify</div>
              <p className="mt-1 text-xs text-[#a7a7a7]">
                Şarkıları Spotify'da bulur ve hesabındaki yeni bir listeye ekler.
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setDestination('APPLE_MUSIC');
                setExistingPlaylistId('');
              }}
              className={`rounded-lg border p-4 text-left transition-colors ${
                destination === 'APPLE_MUSIC'
                  ? 'border-[#fa243c] bg-[#fa243c]/10'
                  : 'border-white/10 bg-[#1a1a1a] hover:bg-[#222222]'
              }`}
            >
              <div className="flex items-center justify-between">
                <AppleMusicGlyph size={22} />
                <span
                  className={`text-[11px] font-medium ${
                    appleAuth.isConnected ? 'text-[#1ed760]' : 'text-[#8e8e8e]'
                  }`}
                >
                  {appleAuth.isConnected ? 'Bağlı' : 'Bağlı değil'}
                </span>
              </div>
              <div className="mt-3 text-sm font-semibold text-white">Apple Music</div>
              <p className="mt-1 text-xs text-[#a7a7a7]">
                Apple Music kütüphanene yeni çalma listesi olarak aktarır.
              </p>
            </button>
          </div>

          {/* Target Playlist Options */}
          <div className="grid grid-cols-1 gap-4 rounded-lg bg-[#1a1a1a] p-5 md:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="shift-target-title" className="text-xs font-medium text-[#d4d4d4]">
                Hedef Liste Adı
              </label>
              <input
                id="shift-target-title"
                value={targetTitle}
                onChange={(e) => setTargetTitle(e.target.value)}
                disabled={Boolean(existingPlaylistId)}
                placeholder="Liste adı..."
                className="rounded-md bg-[#121212] px-3.5 py-2.5 text-sm text-white placeholder-[#737373] outline-none focus:ring-1 focus:ring-white/50 disabled:opacity-45"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="shift-existing-pl" className="text-xs font-medium text-[#d4d4d4]">
                Veya Mevcut Listeye Ekle (İsteğe Bağlı)
              </label>
              <select
                id="shift-existing-pl"
                value={existingPlaylistId}
                onChange={(e) => setExistingPlaylistId(e.target.value)}
                className="rounded-md bg-[#121212] px-3.5 py-2.5 text-sm text-white outline-none focus:ring-1 focus:ring-white/50"
              >
                <option value="">Yeni çalma listesi oluştur</option>
                {eligibleExistingPlaylists.map((pl) => (
                  <option key={pl.id} value={pl.id}>
                    {pl.title} ({pl.trackCount} şarkı)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {matchError && (
            <div role="alert" className="flex items-center gap-2 text-xs text-amber-300">
              <WarningCircle size={15} />
              <span>{matchError}</span>
            </div>
          )}

          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="rounded-full bg-white/[0.08] px-5 py-2.5 text-xs font-medium text-white hover:bg-white/[0.14]"
            >
              Geri
            </button>

            <button
              type="button"
              onClick={() => void handleStartMatching()}
              disabled={matching}
              className="flex items-center gap-2 rounded-full bg-[#1ed760] px-6 py-2.5 text-xs font-semibold text-black hover:bg-[#3be477] disabled:opacity-50"
            >
              <span>
                {matching
                  ? `${sourcePreview.tracks.length} şarkı aranıyor…`
                  : 'Şarkıları bul'}
              </span>
              <ArrowRight size={15} weight="bold" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: Review Matches (SongShift Review Screen) */}
      {step === 3 && (
        <div className="space-y-4">
          {/* Summary Pills & Action */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#1a1a1a] p-4">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { key: 'all' as const, label: `Tümü (${matchItems.length})` },
                { key: 'matched' as const, label: `Eşleşti (${counts.matched})`, color: 'text-[#1ed760]' },
                { key: 'review' as const, label: `İncele (${counts.review})`, color: 'text-amber-300' },
                { key: 'unmatched' as const, label: `Bulunamadı (${counts.unmatched})`, color: 'text-rose-400' },
                { key: 'skipped' as const, label: `Atlandı (${counts.skipped})`, color: 'text-[#8e8e8e]' }
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setReviewFilter(tab.key)}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                    reviewFilter === tab.key
                      ? 'bg-white text-black'
                      : `bg-[#121212] hover:bg-white/[0.08] ${tab.color ?? 'text-[#d4d4d4]'}`
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="rounded-full bg-white/[0.08] px-4 py-2 text-xs font-medium text-white hover:bg-white/[0.14]"
              >
                Geri
              </button>
              <button
                type="button"
                onClick={() => void handleExecuteShift()}
                disabled={executing || counts.ready === 0}
                className="flex items-center gap-2 rounded-full bg-[#1ed760] px-5 py-2 text-xs font-semibold text-black hover:bg-[#3be477] disabled:opacity-40"
              >
                <Check size={14} weight="bold" />
                <span>
                  {executing ? 'Aktarılıyor...' : `Onayla ve Aktar (${counts.ready} şarkı)`}
                </span>
              </button>
            </div>
          </div>

          {executeError && (
            <div role="alert" className="flex items-center gap-2 text-xs text-amber-300">
              <WarningCircle size={15} />
              <span>{executeError}</span>
            </div>
          )}

          {/* Match rows */}
          <div className="space-y-2">
            {filteredItems.map((item) => {
              const isEditing = editingItemId === item.id;
              return (
                <div key={item.id} className="rounded-lg bg-[#1a1a1a] p-3.5">
                  <div className="flex flex-wrap items-center gap-3">
                    {/* Source track */}
                    <div className="flex min-w-[200px] flex-1 items-center gap-3">
                      {item.sourceTrack.artworkUrl ? (
                        <img
                          src={item.sourceTrack.artworkUrl}
                          alt={item.sourceTrack.title}
                          className="h-10 w-10 shrink-0 rounded object-cover"
                        />
                      ) : (
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-[#262626] text-[#8e8e8e]">
                          <MusicNote size={16} />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-white">
                          {item.sourceTrack.title}
                        </div>
                        <div className="truncate text-xs text-[#a7a7a7]">
                          {formatArtists(item.sourceTrack.artists)} •{' '}
                          {formatDuration(item.sourceTrack.durationMs)}
                        </div>
                      </div>
                    </div>

                    <ArrowRight size={15} className="shrink-0 text-[#737373]" />

                    {/* Matched target track */}
                    <div className="flex min-w-[220px] flex-1 items-center gap-2.5">
                      {item.status === 'matched' && (
                        <CheckCircle size={18} weight="fill" className="shrink-0 text-[#1ed760]" />
                      )}
                      {item.status === 'review' && (
                        <WarningCircle size={18} weight="fill" className="shrink-0 text-amber-300" />
                      )}
                      {item.status === 'unmatched' && (
                        <XCircle size={18} weight="fill" className="shrink-0 text-rose-400" />
                      )}
                      {item.status === 'skipped' && (
                        <SkipForward size={18} className="shrink-0 text-[#737373]" />
                      )}

                      <div className="min-w-0 flex-1">
                        {item.status === 'skipped' ? (
                          <div className="text-xs text-[#8e8e8e]">Atlandı (aktarılmayacak)</div>
                        ) : item.matchedTrack ? (
                          <>
                            <div className="truncate text-sm font-medium text-white">
                              {item.matchedTrack.title}
                            </div>
                            <div className="truncate text-xs text-[#a7a7a7]">
                              {formatArtists(item.matchedTrack.artists)} •{' '}
                              <span
                                className={
                                  item.status === 'matched' ? 'text-[#1ed760]' : 'text-amber-300'
                                }
                              >
                                {item.status === 'matched' ? 'Eşleşti' : 'Kontrol et'}
                              </span>
                            </div>
                          </>
                        ) : (
                          <div className="text-xs text-rose-300">
                            Bulunamadı — kendin arayabilirsin
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Row actions */}
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleOpenRematch(item)}
                        className="rounded-full bg-white/[0.08] px-3 py-1.5 text-xs font-medium text-white hover:bg-white/[0.15]"
                      >
                        {isEditing ? 'Kapat' : 'Değiştir'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleSkip(item.id)}
                        className="rounded-full bg-white/[0.06] px-3 py-1.5 text-xs text-[#b3b3b3] hover:bg-white/[0.12] hover:text-white"
                      >
                        {item.status === 'skipped' ? 'Dahil et' : 'Atla'}
                      </button>
                    </div>
                  </div>

                  {/* Inline Rematch / Manual Search Drawer */}
                  {isEditing && (
                    <div className="mt-3 space-y-3 border-t border-white/10 pt-3">
                      <div className="flex gap-2">
                        <input
                          value={manualQuery}
                          onChange={(e) => setManualQuery(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleManualSearch();
                          }}
                          placeholder={`${destinationLabel} üzerinde ara...`}
                          className="flex-1 rounded-md bg-[#121212] px-3 py-2 text-xs text-white placeholder-[#737373] outline-none focus:ring-1 focus:ring-white/40"
                        />
                        <button
                          type="button"
                          onClick={() => void handleManualSearch()}
                          disabled={searchingManual}
                          className="flex items-center gap-1.5 rounded-md bg-white px-3.5 py-2 text-xs font-semibold text-black hover:bg-white/90 disabled:opacity-50"
                        >
                          <MagnifyingGlass size={13} weight="bold" />
                          <span>{searchingManual ? 'Aranıyor...' : 'Ara'}</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {(manualResults.length > 0 ? manualResults : item.alternatives).map(
                          (cand, cIdx) => (
                            <button
                              key={`${cand.canonicalId}-${cIdx}`}
                              type="button"
                              onClick={() => handlePickAlternative(item.id, cand)}
                              className="flex items-center justify-between gap-2 rounded-md bg-[#121212] px-3 py-2 text-left transition-colors hover:bg-white/[0.09]"
                            >
                              <div className="min-w-0">
                                <div className="truncate text-xs font-medium text-white">
                                  {cand.title}
                                </div>
                                <div className="truncate text-[11px] text-[#a7a7a7]">
                                  {formatArtists(cand.artists)} • {formatDuration(cand.durationMs)}
                                </div>
                              </div>
                              <span className="shrink-0 rounded-full bg-[#1ed760]/15 px-2.5 py-1 text-[11px] font-semibold text-[#1ed760]">
                                Seç
                              </span>
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* STEP 4: Completed */}
      {step === 4 && executeResult && (
        <section className="mx-auto max-w-xl rounded-xl bg-[#1a1a1a] p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#1ed760]/15 text-[#1ed760]">
            <CheckCircle size={34} weight="fill" />
          </div>
          <h2 className="mt-4 text-xl font-bold text-white">Aktarım Tamamlandı!</h2>
          <p className="mt-1 text-sm text-[#a7a7a7]">
            <strong className="text-white">{executeResult.playlistTitle}</strong> listesi{' '}
            {destinationLabel} hedefine aktarıldı.
          </p>

          <div className="mt-6 grid grid-cols-3 gap-3 rounded-lg bg-[#121212] p-4">
            <div>
              <div className="text-2xl font-bold text-[#1ed760] tabular-nums">
                {executeResult.transferredCount}
              </div>
              <div className="text-xs text-[#a7a7a7]">Aktarıldı</div>
            </div>
            <div>
              <div className="text-2xl font-bold text-white tabular-nums">
                {executeResult.skippedCount}
              </div>
              <div className="text-xs text-[#a7a7a7]">Atlandı</div>
            </div>
            <div>
              <div className="text-2xl font-bold text-amber-300 tabular-nums">
                {executeResult.failedCount}
              </div>
              <div className="text-xs text-[#a7a7a7]">Başarısız</div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {executeResult.playlistId && (
              <button
                type="button"
                onClick={() => setView({ type: 'playlist', playlistId: executeResult.playlistId! })}
                className="flex items-center gap-2 rounded-full bg-[#1ed760] px-6 py-2.5 text-xs font-semibold text-black hover:bg-[#3be477]"
              >
                <Play size={14} weight="fill" />
                <span>Listeyi Aç ve Dinle</span>
              </button>
            )}
            <button
              type="button"
              onClick={resetWizard}
              className="rounded-full bg-white/[0.08] px-5 py-2.5 text-xs font-medium text-white hover:bg-white/[0.14]"
            >
              Yeni Aktarım Yap
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
