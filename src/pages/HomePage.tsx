import { mixRecommendations } from '../lib/recommendations';
import { t } from '../../electron/i18n';
import { thumbUrl } from '../lib/artwork';
import { useEffect, useState } from 'react';
import { ArrowRight, Compass, Link as LinkIcon, MusicNote, Play, Shuffle, WarningCircle } from '@phosphor-icons/react';
import {
  AppleMusicBadge,
  AsioLogo,
  LocalMusicBadge,
  SpotifyBadge,
  YouTubeMusicBadge
} from '../components/PlatformIcons';
import { PageLoading } from '../components/PageBoundary';
import { playlistArtwork, sortPlaylists } from '../lib/playlist';
import { useAppStore } from '../store/useAppStore';
import { formatArtists, formatDuration, type Track } from '../types/asio';

function greeting(date = new Date()): string {
  const h = date.getHours();
  if (h < 6) return t('Good night');
  if (h < 12) return t('Good morning');
  if (h < 18) return t('Good afternoon');
  return t('Good evening');
}

function totalMinutes(tracks: Track[]): number {
  return Math.round(tracks.reduce((sum, t) => sum + t.durationMs, 0) / 60000);
}

export function HomePage() {
  const isBootstrapped = useAppStore((s) => s.isBootstrapped);
  const library = useAppStore((s) => s.library);
  const spotifyAuth = useAppStore((s) => s.spotifyAuth);
  const appleAuth = useAppStore((s) => s.appleAuth);
  const setView = useAppStore((s) => s.setView);
  const playQueue = useAppStore((s) => s.playQueue);
  const connectSpotifyWeb = useAppStore((s) => s.connectSpotifyWeb);
  const connectAppleMusicWeb = useAppStore((s) => s.connectAppleMusicWeb);
  const connectYouTubeMusicWeb = useAppStore((s) => s.connectYouTubeMusicWeb);
  const importPlaylistUrl = useAppStore((s) => s.importPlaylistUrl);
  const showToast = useAppStore((s) => s.showToast);

  const [connecting, setConnecting] = useState<'spotify' | 'apple' | 'ytmusic' | null>(null);
  const [quickUrl, setQuickUrl] = useState('');
  const [importingUrl, setImportingUrl] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);

  const firstName = spotifyAuth.displayName?.split(/[\s(]/)[0]?.trim();
  const heroList = sortPlaylists(library.playlists).find((p) => p.tracks.length > 0);
  const hero = heroList && { ...heroList, artworkUrl: playlistArtwork(heroList) };
  const discoverFeed = useAppStore((s) => s.discoverFeed);
  const refreshDiscover = useAppStore((s) => s.refreshDiscover);
  const spotifyConnected = useAppStore((s) => s.spotifyAuth.isConnected);
  const ytConnected = useAppStore((s) => s.ytMusicAuth.isConnected);
  const demoMode = useAppStore((s) => s.settings.demoMode);
  const forYou = mixRecommendations(discoverFeed, library.recentTracks.slice(0, 6), {
    SPOTIFY: spotifyConnected || demoMode,
    YOUTUBE_MUSIC: ytConnected || demoMode
  });
  const recent = library.recentTracks.slice(0, 6);
  useEffect(() => {
    if (isBootstrapped) void refreshDiscover(false);
  }, [isBootstrapped, spotifyConnected, ytConnected, demoMode, refreshDiscover]);
  const isLibraryEmpty =
    !hero && recent.length === 0 && library.localTracks.length === 0 && library.favorites.length === 0;

  const handleQuickConnect = async (which: 'spotify' | 'apple' | 'ytmusic') => {
    setConnecting(which);
    try {
      if (which === 'spotify') await connectSpotifyWeb();
      else if (which === 'apple') await connectAppleMusicWeb(appleAuth.storefront || 'tr');
      else await connectYouTubeMusicWeb();
    } catch {
      showToast(t('Sign-in window was closed or could not be completed.'));
    } finally {
      setConnecting(null);
    }
  };

  const handleImportUrl = async () => {
    const trimmed = quickUrl.trim();
    if (!trimmed) return;
    setUrlError(null);
    setImportingUrl(true);
    try {
      await importPlaylistUrl(trimmed);
      setQuickUrl('');
    } catch (err) {
      setUrlError(err instanceof Error ? err.message : t('Could not read playlist link.'));
    } finally {
      setImportingUrl(false);
    }
  };

  if (!isBootstrapped) return <PageLoading />;

  return (
    <div className="min-h-full w-full px-4 pb-10 pt-6 sm:px-10 sm:pt-9">
      {!isLibraryEmpty && (
        <>
          <h1 className="text-[24px] font-semibold tracking-[-0.03em] text-asio-text sm:text-[30px]">
            {greeting()}
            {firstName ? `, ${firstName}` : ''}
          </h1>
          <p className="mt-1.5 hidden text-sm text-asio-muted sm:block">
            {t('Pick up where you left off or discover something new.')}
          </p>
        </>
      )}

      {hero && (
        <div className="relative mt-5 flex items-center gap-4 overflow-hidden rounded-2xl p-3 sm:mt-6 sm:items-end sm:gap-7 sm:p-6">
          {hero.artworkUrl && (
            <img
              src={thumbUrl(hero.artworkUrl, 64)}
              alt=""
              aria-hidden="true"
              className="absolute -inset-10 h-[calc(100%+5rem)] w-[calc(100%+5rem)] object-cover opacity-35 blur-xl"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-r from-asio-surface/90 via-asio-surface/55 to-asio-surface/30" />
          <button
            type="button"
            onClick={() => setView({ type: 'playlist', playlistId: hero.id })}
            className="relative h-[72px] w-[72px] shrink-0 overflow-hidden rounded-xl shadow-[0_20px_50px_rgba(0,0,0,0.5)] sm:h-[164px] sm:w-[164px]"
            aria-label={t('Open {0} playlist', hero.title)}
          >
            {hero.artworkUrl ? (
              <img src={hero.artworkUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-asio-elevated text-asio-faint">
                <MusicNote size={28} />
              </div>
            )}
          </button>
          <div className="relative min-w-0 flex-1">
            <div className="hidden text-[11px] font-semibold uppercase tracking-[0.08em] text-asio-muted sm:block">
              {t('Jump back in')}
            </div>
            <h2 className="truncate text-base font-semibold text-asio-text sm:mt-2 sm:text-[40px] sm:font-bold sm:leading-[1.05] sm:tracking-[-0.035em]">
              {hero.title}
            </h2>
            <p className="mt-0.5 text-[12.5px] text-asio-muted sm:mt-2 sm:text-sm">
              <span className="sm:hidden">{t('Jump back in')}</span>
              <span className="hidden sm:inline">
                {hero.trackCount} {hero.trackCount === 1 ? t('song') : t('songs')} · {totalMinutes(hero.tracks)}{' '}{t('min')}
              </span>
            </p>
            <div className="mt-5 hidden items-center gap-2.5 sm:flex">
              <button
                type="button"
                onClick={() => void playQueue(hero.tracks, 0)}
                className="flex h-10 items-center gap-2 rounded-full bg-asio-accent pl-4 pr-5 text-[13.5px] font-semibold text-asio-accent-ink transition hover:brightness-110"
              >
                <Play size={16} weight="fill" />
                {t('Continue')}
              </button>
              <button
                type="button"
                onClick={() => void playQueue([...hero.tracks].sort(() => Math.random() - 0.5), 0)}
                className="flex h-10 items-center gap-2 rounded-full bg-white/[0.08] px-4 text-[13.5px] font-medium text-asio-text transition-colors hover:bg-white/[0.13]"
              >
                <Shuffle size={16} />
                {t('Shuffle')}
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void playQueue(hero.tracks, 0)}
            aria-label={t('Continue')}
            className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-asio-accent text-asio-accent-ink sm:hidden"
          >
            <Play size={16} weight="fill" />
          </button>
        </div>
      )}

      {forYou.length > 0 && (
        <section>
          <SectionHeader title={t('For you')} />
          <div className="-mr-4 flex gap-3 overflow-x-auto pb-2 sm:mr-0 sm:grid sm:grid-cols-[repeat(auto-fill,minmax(140px,1fr))] sm:gap-[18px] sm:overflow-visible">
            {forYou.map((track, idx) => (
              <button
                key={track.canonicalId}
                type="button"
                onClick={() => void playQueue(forYou, idx)}
                className="group w-32 shrink-0 text-left sm:w-auto"
              >
                <div className="relative aspect-square w-full overflow-hidden rounded-[10px] bg-asio-elevated">
                  {track.artworkUrl ? (
                    <img src={thumbUrl(track.artworkUrl, 300)} loading="lazy" decoding="async" alt="" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-asio-faint">
                      <MusicNote size={28} />
                    </div>
                  )}
                  <div className="absolute bottom-2 right-2 flex h-10 w-10 translate-y-1 items-center justify-center rounded-full bg-asio-accent text-asio-accent-ink opacity-0 shadow-lg transition-all group-hover:translate-y-0 group-hover:opacity-100">
                    <Play size={16} weight="fill" />
                  </div>
                </div>
                <div className="mt-2.5 truncate text-[13.5px] font-medium text-asio-text">{track.title}</div>
                <div className="truncate text-[12.5px] text-asio-faint">{formatArtists(track.artists)}</div>
              </button>
            ))}
          </div>
        </section>
      )}

      {recent.length > 0 && (
        <section>
          <SectionHeader title={t('Recently played')} />
          <div className="grid grid-cols-1 gap-x-8 gap-y-1 lg:grid-cols-2">
            {recent.map((track, idx) => (
              <button
                key={track.canonicalId}
                type="button"
                onClick={() => void playQueue(recent, idx)}
                className="flex items-center gap-3 rounded-lg py-1.5 text-left transition-colors hover:bg-white/[0.04] sm:px-1.5"
              >
                {track.artworkUrl ? (
                  <img
                    src={thumbUrl(track.artworkUrl, 64)}
                      loading="lazy"
                      decoding="async"
                    alt=""
                    className="h-11 w-11 shrink-0 rounded-md object-cover sm:h-10 sm:w-10"
                  />
                ) : (
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-asio-elevated text-asio-faint sm:h-10 sm:w-10">
                    <MusicNote size={16} />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-medium text-asio-text">{track.title}</div>
                  <div className="truncate text-xs text-asio-faint">{formatArtists(track.artists)}</div>
                </div>
                <span className="hidden text-xs tabular-nums text-asio-faint sm:block">
                  {formatDuration(track.durationMs)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {isBootstrapped && isLibraryEmpty && (
        <div className="mx-auto mt-4 max-w-4xl space-y-5">
          <div className="flex flex-col items-start gap-4 rounded-2xl bg-gradient-to-br from-asio-elevated via-asio-elevated to-[#1f1414] p-6 ring-1 ring-white/[0.06] sm:p-8">
            <AsioLogo size={48} />
            <div>
              <h1 className="text-[26px] font-bold tracking-[-0.03em] text-asio-text sm:text-[32px]">
                {t('Welcome to ASIO')}
              </h1>
              <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-asio-muted">
                {t('Bring your Spotify, YouTube Music, and Apple Music playlists together, add music from your computer, and play any song instantly.')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setView({ type: 'search' })}
              className="flex h-10 items-center gap-2 rounded-full bg-asio-accent px-5 text-[13.5px] font-semibold text-asio-accent-ink transition hover:brightness-110"
            >
              <Compass size={16} weight="bold" />
              {t('Start discovering')}
            </button>
          </div>

          {/* Add a playlist link in one click without signing in */}
          <div className="rounded-2xl bg-asio-elevated p-5 ring-1 ring-white/[0.06]">
            <div className="flex items-center gap-2 text-sm font-semibold text-asio-text">
              <LinkIcon size={16} className="text-asio-accent" />
              <span>{t('Add a playlist link without signing in')}</span>
            </div>
            <p className="mt-1 text-xs text-asio-faint">
              {t('Paste a Spotify, YouTube Music, or Apple Music playlist link to add it to your library right away.')}
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                type="url"
                value={quickUrl}
                onChange={(e) => setQuickUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && quickUrl.trim()) void handleImportUrl();
                }}
                placeholder={t('https://open.spotify.com/playlist/... or https://music.youtube.com/playlist?list=...')}
                className="h-10 flex-1 rounded-xl bg-asio-surface px-3.5 text-sm text-white placeholder-asio-faint outline-none focus:ring-1 focus:ring-white/50"
              />
              <button
                type="button"
                disabled={importingUrl || !quickUrl.trim()}
                onClick={() => void handleImportUrl()}
                className="flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-asio-text px-5 text-xs font-semibold text-asio-bg transition hover:brightness-95 disabled:opacity-40"
              >
                <span>{importingUrl ? t('Adding…') : t('Add to library')}</span>
                <ArrowRight size={14} weight="bold" />
              </button>
            </div>
            {urlError && (
              <div role="alert" className="mt-2.5 flex items-center gap-1.5 text-xs text-amber-300">
                <WarningCircle size={14} />
                <span>{urlError}</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <button
              type="button"
              disabled={connecting === 'spotify'}
              onClick={() => void handleQuickConnect('spotify')}
              className="group flex flex-col items-start rounded-2xl bg-asio-elevated p-5 text-left ring-1 ring-white/[0.06] transition hover:bg-white/[0.08] disabled:opacity-50"
            >
              <SpotifyBadge size={40} />
              <div className="mt-4 text-[15px] font-semibold text-asio-text">
                {connecting === 'spotify' ? t('Waiting for sign-in…') : t('Connect Spotify')}
              </div>
              <p className="mt-1 text-xs text-asio-faint">{t('Your playlists and liked songs sync automatically.')}</p>
              <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-[#1ed760] transition-transform group-hover:translate-x-0.5">
                {t('Connect')}{' '}<ArrowRight size={13} />
              </span>
            </button>

            <button
              type="button"
              disabled={connecting === 'ytmusic'}
              onClick={() => void handleQuickConnect('ytmusic')}
              className="group flex flex-col items-start rounded-2xl bg-asio-elevated p-5 text-left ring-1 ring-white/[0.06] transition hover:bg-white/[0.08] disabled:opacity-50"
            >
              <YouTubeMusicBadge size={40} />
              <div className="mt-4 text-[15px] font-semibold text-asio-text">
                {connecting === 'ytmusic' ? t('Waiting for sign-in…') : t('Connect YouTube Music')}
              </div>
              <p className="mt-1 text-xs text-asio-faint">{t('Import your YouTube playlists in one click.')}</p>
              <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-[#ff4e6a] transition-transform group-hover:translate-x-0.5">
                {t('Connect')}{' '}<ArrowRight size={13} />
              </span>
            </button>

            <button
              type="button"
              disabled={connecting === 'apple'}
              onClick={() => void handleQuickConnect('apple')}
              className="group flex flex-col items-start rounded-2xl bg-asio-elevated p-5 text-left ring-1 ring-white/[0.06] transition hover:bg-white/[0.08] disabled:opacity-50"
            >
              <AppleMusicBadge size={40} />
              <div className="mt-4 text-[15px] font-semibold text-asio-text">
                {connecting === 'apple' ? t('Waiting for sign-in…') : t('Connect Apple Music')}
              </div>
              <p className="mt-1 text-xs text-asio-faint">{t('Sign in with your Apple account in one click.')}</p>
              <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-[#ff4f64] transition-transform group-hover:translate-x-0.5">
                {t('Connect')}{' '}<ArrowRight size={13} />
              </span>
            </button>

            <button
              type="button"
              onClick={() => setView({ type: 'local' })}
              className="group flex flex-col items-start rounded-2xl bg-asio-elevated p-5 text-left ring-1 ring-white/[0.06] transition hover:bg-white/[0.08]"
            >
              <LocalMusicBadge size={40} />
              <div className="mt-4 text-[15px] font-semibold text-asio-text">{t('Add from My Computer')}</div>
              <p className="mt-1 text-xs text-asio-faint">{t('Pick MP3, FLAC, WAV files or folders.')}</p>
              <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-emerald-400 transition-transform group-hover:translate-x-0.5">
                {t('Choose folder')}{' '}<ArrowRight size={13} />
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function SectionHeader({ title }: { title: string }) {
  return (
    <div className="mb-3.5 mt-7 flex items-baseline justify-between sm:mt-8">
      <h3 className="text-base font-semibold tracking-[-0.02em] text-asio-text sm:text-lg">{title}</h3>
    </div>
  );
}
