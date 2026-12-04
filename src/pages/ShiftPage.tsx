import { t } from '../../electron/i18n';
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
import {
  AppleMusicBadge,
  AppleMusicGlyph,
  AsioBadge,
  SpotifyBadge,
  SpotifyGlyph,
  YouTubeMusicBadge,
  YouTubeMusicGlyph
} from '../components/PlatformIcons';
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

export function ShiftPage({ embedded = false }: { embedded?: boolean } = {}) {
  const library = useAppStore((s) => s.library);
  const spotifyAuth = useAppStore((s) => s.spotifyAuth);
  const appleAuth = useAppStore((s) => s.appleAuth);
  const ytMusicAuth = useAppStore((s) => s.ytMusicAuth);
  const advancedMode = useAppStore((s) => s.settings.advancedMode);
  const setView = useAppStore((s) => s.setView);
  const setLibrarySnapshot = useAppStore((s) => s.setLibrarySnapshot);
  const connectSpotifyWeb = useAppStore((s) => s.connectSpotifyWeb);
  const connectAppleMusicWeb = useAppStore((s) => s.connectAppleMusicWeb);
  const connectYouTubeMusicWeb = useAppStore((s) => s.connectYouTubeMusicWeb);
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

  const [connectingPlatform, setConnectingPlatform] = useState<'spotify' | 'apple' | 'ytmusic' | null>(null);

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
      if (destination === 'YOUTUBE_MUSIC') return p.source === 'YOUTUBE_MUSIC';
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
      setSourceError(err instanceof Error ? err.message : t('Could not read playlist.'));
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
        setSourceError(t('This playlist has no tracks to transfer.'));
        return;
      }
      setSourcePreview(preview);
      setTargetTitle(preview.title);
      setStep(2);
    } catch (err) {
      setSourceError(err instanceof Error ? err.message : t('Could not load playlist.'));
    } finally {
      setLoadingSource(false);
    }
  };

  const handleQuickConnect = async (which: 'spotify' | 'apple' | 'ytmusic') => {
    setConnectingPlatform(which);
    setSourceError(null);
    setMatchError(null);
    try {
      if (which === 'spotify') await connectSpotifyWeb();
      else if (which === 'ytmusic') await connectYouTubeMusicWeb();
      else await connectAppleMusicWeb(appleAuth.storefront || 'tr');
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('Could not complete sign-in.');
      setSourceError(msg);
      setMatchError(msg);
    } finally {
      setConnectingPlatform(null);
    }
  };

  const handleStartMatching = async (autoExecute = false) => {
    if (!sourcePreview) return;
    setMatchError(null);
    setMatching(true);
    try {
      const items = await getAsioBridge().shift.match(sourcePreview.tracks, destination);
      setMatchItems(items);
      setReviewFilter('all');

      if (autoExecute) {
        const readyCount = items.filter((i) => i.status === 'matched' || i.status === 'review').length;
        if (readyCount === 0) {
          setStep(3);
          return;
        }
        const res = await getAsioBridge().shift.execute({
          title: targetTitle.trim() || sourcePreview.title,
          description: sourcePreview.description,
          artworkUrl: sourcePreview.artworkUrl,
          destination,
          existingPlaylistId: existingPlaylistId || undefined,
          items
        });
        setLibrarySnapshot(res.snapshot);
        setExecuteResult(res);
        setStep(4);
        showToast(t('Transferred {0} {1}!', res.transferredCount, res.transferredCount === 1 ? t('song') : t('songs')));
        return;
      }

      setStep(3);
    } catch (err) {
      setMatchError(err instanceof Error ? err.message : t('An error occurred while matching.'));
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
      showToast(err instanceof Error ? err.message : t('Search failed.'));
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
      showToast(t('Transferred {0} {1}!', res.transferredCount, res.transferredCount === 1 ? t('song') : t('songs')));
    } catch (err) {
      setExecuteError(err instanceof Error ? err.message : t('Transfer could not be completed.'));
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
      ? t('ASIO Library')
      : destination === 'SPOTIFY'
        ? 'Spotify'
        : destination === 'YOUTUBE_MUSIC'
          ? 'YouTube Music'
          : 'Apple Music';

  const needsSpotifyLogin = destination === 'SPOTIFY' && !spotifyAuth.isConnected;
  const needsAppleLogin = destination === 'APPLE_MUSIC' && !appleAuth.isConnected;
  const needsYtLogin = destination === 'YOUTUBE_MUSIC' && !ytMusicAuth.isConnected;

  const visibleSteps = advancedMode
    ? [
        { num: 1, label: t('Source') },
        { num: 2, label: t('Destination') },
        { num: 3, label: t('Review') },
        { num: 4, label: t('Summary') }
      ]
    : [
        { num: 1, label: t('Source') },
        { num: 2, label: t('Destination') },
        { num: 4, label: t('Summary') }
      ];

  return (
    <div className={embedded ? 'w-full space-y-6' : 'min-h-full w-full space-y-6 p-6 pb-16 sm:p-8'}>
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-asio-accent">
            <ArrowsLeftRight size={14} weight="bold" />
            <span>{t('Transfer playlists')}</span>
          </div>
          {embedded ? (
            <h2 className="mt-1 text-[22px] font-semibold tracking-[-0.025em] text-asio-text">
              {t('Transfer a playlist to another app')}
            </h2>
          ) : (
            <h1 className="mt-1 text-[26px] font-bold tracking-[-0.025em] text-asio-text sm:text-[28px]">
              {t('Transfer a playlist to another app')}
            </h1>
          )}
          <p className="mt-1 text-sm text-asio-muted">
            {t('Pick a Spotify, YouTube Music, or Apple Music playlist and transfer it anywhere in one step.')}
          </p>
        </div>

        {/* Step indicator */}
        <div className="flex items-center gap-1 rounded-full bg-asio-elevated p-1 text-xs">
          {visibleSteps.map((s, idx) => (
            <div
              key={s.num}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 font-medium transition-colors ${
                step === s.num
                  ? 'bg-asio-text text-asio-bg'
                  : step > s.num
                    ? 'text-asio-accent'
                    : 'text-asio-faint'
              }`}
            >
              <span>{idx + 1}.</span>
              <span>{s.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* STEP 1: Choose source */}
      {step === 1 && (
        <div className="space-y-5">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setSourceMode('url');
                setSourceError(null);
              }}
              className={`flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                sourceMode === 'url'
                  ? 'bg-asio-text text-asio-bg'
                  : 'bg-asio-elevated text-asio-muted hover:bg-white/[0.1] hover:text-white'
              }`}
            >
              <LinkIcon size={14} weight="bold" />
              <span>{t('Paste link')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceMode('library');
                setSourceError(null);
              }}
              className={`flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                sourceMode === 'library'
                  ? 'bg-asio-text text-asio-bg'
                  : 'bg-asio-elevated text-asio-muted hover:bg-white/[0.1] hover:text-white'
              }`}
            >
              <MusicNote size={14} weight="bold" />
              <span>{t('Choose from library')}</span>
            </button>
          </div>

          {sourceMode === 'url' ? (
            <section className="rounded-2xl bg-asio-elevated p-6 ring-1 ring-white/[0.06]">
              <div className="flex items-center gap-3">
                <SpotifyBadge size={36} />
                <YouTubeMusicBadge size={36} />
                <AppleMusicBadge size={36} />
                <div>
                  <h2 className="text-base font-semibold text-asio-text">{t('Playlist or album link')}</h2>
                  <p className="text-xs text-asio-muted">
                    {t('Paste a Spotify, YouTube Music, or Apple Music share link — no sign-in required.')}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <input
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && sourceUrl.trim()) void handleLoadUrl();
                  }}
                  placeholder={t('https://open.spotify.com/playlist/... or https://music.apple.com/...')}
                  className="flex-1 rounded-xl bg-asio-surface px-4 py-3 text-sm text-white placeholder-asio-faint outline-none focus:ring-1 focus:ring-white/50"
                />
                <button
                  type="button"
                  onClick={() => void handleLoadUrl()}
                  disabled={loadingSource || !sourceUrl.trim()}
                  className="flex items-center justify-center gap-2 rounded-xl bg-asio-accent px-6 py-3 text-xs font-semibold text-asio-accent-ink transition hover:brightness-110 disabled:opacity-40"
                >
                  <span>{loadingSource ? t('Loading…') : t('Load playlist')}</span>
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
            <section className="space-y-4 rounded-2xl bg-asio-elevated p-6 ring-1 ring-white/[0.06]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-asio-text">{t('Connected and local playlists')}</h2>
                  <p className="text-xs text-asio-muted">{t('Choose the source playlist you want to transfer.')}</p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {!spotifyAuth.isConnected && (
                    <button
                      type="button"
                      onClick={() => void handleQuickConnect('spotify')}
                      disabled={connectingPlatform === 'spotify'}
                      className="flex items-center gap-2 rounded-full bg-[#1ed760] px-4 py-2 text-xs font-semibold text-black transition hover:brightness-110 disabled:opacity-50"
                    >
                      <SpotifyGlyph size={14} className="text-black" />
                      <span>{connectingPlatform === 'spotify' ? t('Waiting for sign-in…') : t('Connect Spotify')}</span>
                    </button>
                  )}
                  {!appleAuth.isConnected && (
                    <button
                      type="button"
                      onClick={() => void handleQuickConnect('apple')}
                      disabled={connectingPlatform === 'apple'}
                      className="flex items-center gap-2 rounded-full bg-[#fa243c] px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                    >
                      <AppleMusicGlyph size={14} className="text-white" />
                      <span>
                        {connectingPlatform === 'apple' ? t('Waiting for sign-in…') : t('Connect Apple Music')}
                      </span>
                    </button>
                  )}
                </div>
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
                  className="flex items-center gap-3 rounded-xl bg-asio-surface p-3 text-left transition-colors hover:bg-white/[0.08]"
                >
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-asio-accent to-rose-800 text-white">
                    <Sparkle size={20} weight="fill" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-asio-text">{t('Liked Songs')}</div>
                    <div className="text-xs tabular-nums text-asio-faint">
                      {library.favorites.length} {library.favorites.length === 1 ? t('song') : t('songs')}
                    </div>
                  </div>
                </button>

                {library.playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => void handleSelectLibrarySource(pl.id)}
                    className="flex items-center gap-3 rounded-xl bg-asio-surface p-3 text-left transition-colors hover:bg-white/[0.08]"
                  >
                    {pl.artworkUrl ? (
                      <img
                        src={pl.artworkUrl}
                        alt={pl.title}
                        className="h-12 w-12 shrink-0 rounded-lg object-cover"
                      />
                    ) : (
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-asio-elevated text-asio-faint">
                        <MusicNote size={18} />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-asio-text">{pl.title}</div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs tabular-nums text-asio-faint">
                        {pl.source === 'SPOTIFY' && <SpotifyGlyph size={11} />}
                        {pl.source === 'YOUTUBE_MUSIC' && <YouTubeMusicGlyph size={11} />}
                        {pl.source === 'APPLE_MUSIC' && <AppleMusicGlyph size={11} />}
                        <span>
                          {pl.trackCount} {pl.trackCount === 1 ? t('song') : t('songs')}
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* STEP 2: Choose destination */}
      {step === 2 && sourcePreview && (
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-4 rounded-2xl bg-asio-elevated p-4 ring-1 ring-white/[0.06]">
            <div className="flex min-w-0 items-center gap-3.5">
              {sourcePreview.artworkUrl ? (
                <img
                  src={sourcePreview.artworkUrl}
                  alt={sourcePreview.title}
                  className="h-14 w-14 shrink-0 rounded-xl object-cover"
                />
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-asio-surface text-asio-faint">
                  <MusicNote size={22} />
                </div>
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs text-asio-muted">
                  {sourcePreview.sourcePlatform === 'APPLE_MUSIC' && <AppleMusicGlyph size={13} />}
                  {sourcePreview.sourcePlatform === 'SPOTIFY' && <SpotifyGlyph size={13} />}
                  {sourcePreview.sourcePlatform === 'YOUTUBE_MUSIC' && <YouTubeMusicGlyph size={13} />}
                  <span>
                    {t('Source playlist ·')}{' '}{sourcePreview.tracks.length}{' '}
                    {sourcePreview.tracks.length === 1 ? t('song') : t('songs')}
                  </span>
                </div>
                <div className="truncate text-base font-semibold text-asio-text">
                  {sourcePreview.title}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-asio-text hover:bg-white/[0.14]"
            >
              <ArrowLeft size={13} />
              <span>{t('Change')}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => {
                setDestination('ASIO_LOCAL');
                setExistingPlaylistId('');
              }}
              className={`rounded-2xl border p-4 text-left transition-colors ${
                destination === 'ASIO_LOCAL'
                  ? 'border-asio-accent bg-asio-accent/10'
                  : 'border-white/[0.08] bg-asio-elevated hover:bg-white/[0.07]'
              }`}
            >
              <div className="flex items-center justify-between">
                <AsioBadge size={36} />
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10.5px] font-semibold text-emerald-300">
                  {t('Free')}
                </span>
              </div>
              <div className="mt-3 text-sm font-semibold text-asio-text">{t('ASIO Library')}</div>
              <p className="mt-1 text-xs text-asio-muted">
                {t('Finds the songs and creates a playlist you can listen to right away.')}
              </p>
            </button>

            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                setDestination('SPOTIFY');
                setExistingPlaylistId('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setDestination('SPOTIFY');
                  setExistingPlaylistId('');
                }
              }}
              className={`cursor-pointer rounded-2xl border p-4 text-left transition-colors ${
                destination === 'SPOTIFY'
                  ? 'border-[#1ed760] bg-[#1ed760]/10'
                  : 'border-white/[0.08] bg-asio-elevated hover:bg-white/[0.07]'
              }`}
            >
              <div className="flex items-center justify-between">
                <SpotifyBadge size={36} />
                {spotifyAuth.isConnected ? (
                  <span className="rounded-full bg-[#1ed760]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#1ed760]">
                    {t('Connected')}
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={connectingPlatform === 'spotify'}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleQuickConnect('spotify');
                    }}
                    className="rounded-full bg-[#1ed760] px-3 py-1 text-[11px] font-semibold text-black hover:brightness-110 disabled:opacity-50"
                  >
                    {connectingPlatform === 'spotify' ? t('Waiting…') : t('Connect')}
                  </button>
                )}
              </div>
              <div className="mt-3 text-sm font-semibold text-asio-text">Spotify</div>
              <p className="mt-1 text-xs text-asio-muted">
                {t('Adds the songs to a new or existing playlist on your Spotify account.')}
              </p>
            </div>

            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                setDestination('YOUTUBE_MUSIC');
                setExistingPlaylistId('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setDestination('YOUTUBE_MUSIC');
                  setExistingPlaylistId('');
                }
              }}
              className={`cursor-pointer rounded-2xl border p-4 text-left transition-colors ${
                destination === 'YOUTUBE_MUSIC'
                  ? 'border-[#ff274f] bg-[#ff274f]/10'
                  : 'border-white/[0.08] bg-asio-elevated hover:bg-white/[0.07]'
              }`}
            >
              <div className="flex items-center justify-between">
                <YouTubeMusicBadge size={36} />
                {ytMusicAuth.isConnected ? (
                  <span className="rounded-full bg-[#ff274f]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#ff4e6a]">
                    {t('Connected')}
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={connectingPlatform === 'ytmusic'}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleQuickConnect('ytmusic');
                    }}
                    className="rounded-full bg-[#ff274f] px-3 py-1 text-[11px] font-semibold text-white hover:brightness-110 disabled:opacity-50"
                  >
                    {connectingPlatform === 'ytmusic' ? t('Waiting…') : t('Connect')}
                  </button>
                )}
              </div>
              <div className="mt-3 text-sm font-semibold text-asio-text">YouTube Music</div>
              <p className="mt-1 text-xs text-asio-muted">
                {t('Saves as a new playlist on your YouTube Music account.')}
              </p>
            </div>

            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                setDestination('APPLE_MUSIC');
                setExistingPlaylistId('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setDestination('APPLE_MUSIC');
                  setExistingPlaylistId('');
                }
              }}
              className={`cursor-pointer rounded-2xl border p-4 text-left transition-colors ${
                destination === 'APPLE_MUSIC'
                  ? 'border-[#fa243c] bg-[#fa243c]/10'
                  : 'border-white/[0.08] bg-asio-elevated hover:bg-white/[0.07]'
              }`}
            >
              <div className="flex items-center justify-between">
                <AppleMusicBadge size={36} />
                {appleAuth.isConnected ? (
                  <span className="rounded-full bg-[#fa243c]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#ff4f64]">
                    {t('Connected')}
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={connectingPlatform === 'apple'}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleQuickConnect('apple');
                    }}
                    className="rounded-full bg-[#fa243c] px-3 py-1 text-[11px] font-semibold text-white hover:brightness-110 disabled:opacity-50"
                  >
                    {connectingPlatform === 'apple' ? t('Waiting…') : t('Connect')}
                  </button>
                )}
              </div>
              <div className="mt-3 text-sm font-semibold text-asio-text">Apple Music</div>
              <p className="mt-1 text-xs text-asio-muted">
                {t('Transfers as a new playlist to your Apple Music library.')}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 rounded-2xl bg-asio-elevated p-5 ring-1 ring-white/[0.06] md:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="shift-target-title" className="text-xs font-medium text-asio-muted">
                {t('Destination playlist name')}
              </label>
              <input
                id="shift-target-title"
                value={targetTitle}
                onChange={(e) => setTargetTitle(e.target.value)}
                disabled={Boolean(existingPlaylistId)}
                placeholder={t('Playlist name…')}
                className="rounded-xl bg-asio-surface px-3.5 py-2.5 text-sm text-white placeholder-asio-faint outline-none focus:ring-1 focus:ring-white/50 disabled:opacity-45"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="shift-existing-pl" className="text-xs font-medium text-asio-muted">
                {t('Or add to an existing playlist (optional)')}
              </label>
              <select
                id="shift-existing-pl"
                value={existingPlaylistId}
                onChange={(e) => setExistingPlaylistId(e.target.value)}
                className="rounded-xl bg-asio-surface px-3.5 py-2.5 text-sm text-white outline-none focus:ring-1 focus:ring-white/50"
              >
                <option value="">{t('Create a new playlist')}</option>
                {eligibleExistingPlaylists.map((pl) => (
                  <option key={pl.id} value={pl.id}>
                    {pl.title} ({pl.trackCount} {pl.trackCount === 1 ? t('song') : t('songs')})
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

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="rounded-full bg-white/[0.08] px-5 py-2.5 text-xs font-medium text-asio-text hover:bg-white/[0.14]"
            >
              {t('Back')}
            </button>

            <div className="flex flex-wrap items-center gap-2.5">
              {!advancedMode && (
                <button
                  type="button"
                  onClick={() => void handleStartMatching(false)}
                  disabled={matching || needsSpotifyLogin || needsAppleLogin || needsYtLogin}
                  className="rounded-full bg-white/[0.08] px-4 py-2.5 text-xs font-medium text-asio-text hover:bg-white/[0.14] disabled:opacity-40"
                >
                  {t('Review songs first')}
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleStartMatching(!advancedMode)}
                disabled={matching || needsSpotifyLogin || needsAppleLogin || needsYtLogin}
                className="flex items-center gap-2 rounded-full bg-asio-accent px-6 py-2.5 text-xs font-semibold text-asio-accent-ink transition hover:brightness-110 disabled:opacity-40"
              >
                <span>
                  {matching
                    ? t('Matching {0} {1}…', sourcePreview.tracks.length, sourcePreview.tracks.length === 1 ? t('song') : t('songs'))
                    : advancedMode
                      ? t('Review matches')
                      : t('Transfer playlist')}
                </span>
                <ArrowRight size={15} weight="bold" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 3: Review matches */}
      {step === 3 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-asio-elevated p-4 ring-1 ring-white/[0.06]">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { key: 'all' as const, label: t('All ({0})', matchItems.length) },
                { key: 'matched' as const, label: t('Matched ({0})', counts.matched), color: 'text-emerald-400' },
                { key: 'review' as const, label: t('Needs review ({0})', counts.review), color: 'text-amber-300' },
                { key: 'unmatched' as const, label: t('Not found ({0})', counts.unmatched), color: 'text-rose-400' },
                { key: 'skipped' as const, label: t('Skipped ({0})', counts.skipped), color: 'text-asio-faint' }
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setReviewFilter(tab.key)}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                    reviewFilter === tab.key
                      ? 'bg-asio-text text-asio-bg'
                      : `bg-asio-surface hover:bg-white/[0.08] ${tab.color ?? 'text-asio-muted'}`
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
                className="rounded-full bg-white/[0.08] px-4 py-2 text-xs font-medium text-asio-text hover:bg-white/[0.14]"
              >
                {t('Back')}
              </button>
              <button
                type="button"
                onClick={() => void handleExecuteShift()}
                disabled={executing || counts.ready === 0}
                className="flex items-center gap-2 rounded-full bg-asio-accent px-5 py-2 text-xs font-semibold text-asio-accent-ink hover:brightness-110 disabled:opacity-40"
              >
                <Check size={14} weight="bold" />
                <span>
                  {executing
                    ? t('Transferring…')
                    : t('Confirm and transfer ({0} {1})', counts.ready, counts.ready === 1 ? t('song') : t('songs'))}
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

          <div className="space-y-2">
            {filteredItems.map((item) => {
              const isEditing = editingItemId === item.id;
              return (
                <div key={item.id} className="rounded-xl bg-asio-elevated p-3.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex min-w-[200px] flex-1 items-center gap-3">
                      {item.sourceTrack.artworkUrl ? (
                        <img
                          src={item.sourceTrack.artworkUrl}
                          alt={item.sourceTrack.title}
                          className="h-10 w-10 shrink-0 rounded-md object-cover"
                        />
                      ) : (
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-asio-surface text-asio-faint">
                          <MusicNote size={16} />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-asio-text">
                          {item.sourceTrack.title}
                        </div>
                        <div className="truncate text-xs text-asio-faint">
                          {formatArtists(item.sourceTrack.artists)} ·{' '}
                          {formatDuration(item.sourceTrack.durationMs)}
                        </div>
                      </div>
                    </div>

                    <ArrowRight size={15} className="shrink-0 text-asio-faint" />

                    <div className="flex min-w-[220px] flex-1 items-center gap-2.5">
                      {item.status === 'matched' && (
                        <CheckCircle size={18} weight="fill" className="shrink-0 text-emerald-400" />
                      )}
                      {item.status === 'review' && (
                        <WarningCircle size={18} weight="fill" className="shrink-0 text-amber-300" />
                      )}
                      {item.status === 'unmatched' && (
                        <XCircle size={18} weight="fill" className="shrink-0 text-rose-400" />
                      )}
                      {item.status === 'skipped' && (
                        <SkipForward size={18} className="shrink-0 text-asio-faint" />
                      )}

                      <div className="min-w-0 flex-1">
                        {item.status === 'skipped' ? (
                          <div className="text-xs text-asio-faint">{t('Skipped (will not be transferred)')}</div>
                        ) : item.matchedTrack ? (
                          <>
                            <div className="truncate text-sm font-medium text-asio-text">
                              {item.matchedTrack.title}
                            </div>
                            <div className="truncate text-xs text-asio-muted">
                              {formatArtists(item.matchedTrack.artists)} ·{' '}
                              <span
                                className={
                                  item.status === 'matched' ? 'text-emerald-400' : 'text-amber-300'
                                }
                              >
                                {item.status === 'matched' ? t('Matched') : t('Review')}
                              </span>
                            </div>
                          </>
                        ) : (
                          <div className="text-xs text-rose-300">
                            {t('Not found — you can search manually')}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleOpenRematch(item)}
                        className="rounded-full bg-white/[0.08] px-3 py-1.5 text-xs font-medium text-asio-text hover:bg-white/[0.15]"
                      >
                        {isEditing ? t('Close') : t('Change')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleSkip(item.id)}
                        className="rounded-full bg-white/[0.06] px-3 py-1.5 text-xs text-asio-muted hover:bg-white/[0.12] hover:text-white"
                      >
                        {item.status === 'skipped' ? t('Include') : t('Skip')}
                      </button>
                    </div>
                  </div>

                  {isEditing && (
                    <div className="mt-3 space-y-3 border-t border-white/[0.06] pt-3">
                      <div className="flex gap-2">
                        <input
                          value={manualQuery}
                          onChange={(e) => setManualQuery(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleManualSearch();
                          }}
                          placeholder={t('Search on {0}…', destinationLabel)}
                          className="flex-1 rounded-lg bg-asio-surface px-3 py-2 text-xs text-white placeholder-asio-faint outline-none focus:ring-1 focus:ring-white/40"
                        />
                        <button
                          type="button"
                          onClick={() => void handleManualSearch()}
                          disabled={searchingManual}
                          className="flex items-center gap-1.5 rounded-lg bg-asio-text px-3.5 py-2 text-xs font-semibold text-asio-bg hover:brightness-95 disabled:opacity-50"
                        >
                          <MagnifyingGlass size={13} weight="bold" />
                          <span>{searchingManual ? t('Searching…') : t('Search')}</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {(manualResults.length > 0 ? manualResults : item.alternatives).map(
                          (cand, cIdx) => (
                            <button
                              key={`${cand.canonicalId}-${cIdx}`}
                              type="button"
                              onClick={() => handlePickAlternative(item.id, cand)}
                              className="flex items-center justify-between gap-2 rounded-lg bg-asio-surface px-3 py-2 text-left transition-colors hover:bg-white/[0.09]"
                            >
                              <div className="min-w-0">
                                <div className="truncate text-xs font-medium text-asio-text">
                                  {cand.title}
                                </div>
                                <div className="truncate text-[11px] text-asio-faint">
                                  {formatArtists(cand.artists)} · {formatDuration(cand.durationMs)}
                                </div>
                              </div>
                              <span className="shrink-0 rounded-full bg-asio-accent/15 px-2.5 py-1 text-[11px] font-semibold text-asio-accent">
                                {t('Select')}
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

      {/* STEP 4: Done */}
      {step === 4 && executeResult && (
        <section className="mx-auto max-w-xl rounded-2xl bg-asio-elevated p-8 text-center ring-1 ring-white/[0.06]">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
            <CheckCircle size={34} weight="fill" />
          </div>
          <h2 className="mt-4 text-xl font-bold text-asio-text">{t('Transfer complete!')}</h2>
          <p className="mt-1 text-sm text-asio-muted">
            <strong className="text-asio-text">{executeResult.playlistTitle}</strong>{' '}{t('has been transferred to')}{' '}{destinationLabel}.
          </p>

          <div className="mt-6 grid grid-cols-3 gap-3 rounded-xl bg-asio-surface p-4">
            <div>
              <div className="text-2xl font-bold tabular-nums text-emerald-400">
                {executeResult.transferredCount}
              </div>
              <div className="text-xs text-asio-muted">{t('Transferred')}</div>
            </div>
            <div>
              <div className="text-2xl font-bold tabular-nums text-asio-text">
                {executeResult.skippedCount}
              </div>
              <div className="text-xs text-asio-muted">{t('Skipped')}</div>
            </div>
            <div>
              <div className="text-2xl font-bold tabular-nums text-amber-300">
                {executeResult.failedCount}
              </div>
              <div className="text-xs text-asio-muted">{t('Failed')}</div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {executeResult.playlistId && (
              <button
                type="button"
                onClick={() => setView({ type: 'playlist', playlistId: executeResult.playlistId! })}
                className="flex items-center gap-2 rounded-full bg-asio-accent px-6 py-2.5 text-xs font-semibold text-asio-accent-ink hover:brightness-110"
              >
                <Play size={14} weight="fill" />
                <span>{t('Open and play playlist')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={resetWizard}
              className="rounded-full bg-white/[0.08] px-5 py-2.5 text-xs font-medium text-asio-text hover:bg-white/[0.14]"
            >
              {t('Start another transfer')}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
