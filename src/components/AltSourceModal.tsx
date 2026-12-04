import { t } from '../../electron/i18n';
import { useEffect, useRef, useState } from 'react';
import { Check, FolderOpen, Link as LinkIcon, MagnifyingGlass, X } from '@phosphor-icons/react';
import { getAsioBridge } from '../data/demoData';
import { useAppStore } from '../store/useAppStore';
import { formatArtists, formatDuration, type Track } from '../types/asio';
import { YouTubeMusicGlyph } from './PlatformIcons';

const YOUTUBE_HOST_PREFIX_RE = /^(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)(?:\/|$)/i;

function parseYouTubeVideoIdClient(input: string): string | null {
  try {
    const trimmed = input.trim();
    const normalized =
      !/^https?:\/\//i.test(trimmed) && YOUTUBE_HOST_PREFIX_RE.test(trimmed)
        ? `https://${trimmed}`
        : trimmed;
    const u = new URL(normalized);
    const host = u.hostname.toLowerCase();
    if (host === 'youtu.be' || host.endsWith('.youtu.be')) {
      const id = u.pathname.split('/').filter(Boolean)[0];
      return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (!host.includes('youtube.com')) return null;
    const v = u.searchParams.get('v')?.trim();
    if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
    const parts = u.pathname.split('/').filter(Boolean);
    if (
      (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') &&
      parts[1] &&
      /^[A-Za-z0-9_-]{11}$/.test(parts[1])
    ) {
      return parts[1];
    }
    return null;
  } catch {
    return null;
  }
}

export function AltSourceModal() {
  const track = useAppStore((s) => s.altSourceTrack);
  const openAltSourceModal = useAppStore((s) => s.openAltSourceModal);
  const overrideTrackYtSource = useAppStore((s) => s.overrideTrackYtSource);
  const bindLocalFileToTrack = useAppStore((s) => s.bindLocalFileToTrack);

  const [query, setQuery] = useState('');
  const [candidates, setCandidates] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);
  const [resolvedLinkTrack, setResolvedLinkTrack] = useState<Track | null>(null);
  const [resolvingLink, setResolvingLink] = useState(false);
  const searchRequestId = useRef(0);

  const close = () => {
    searchRequestId.current += 1;
    openAltSourceModal(null);
  };

  useEffect(() => {
    const requestId = ++searchRequestId.current;
    setCandidates([]);
    if (!track) {
      setLoading(false);
      return;
    }
    const defaultQuery = `${track.artists[0]?.name ?? ''} ${track.title}`.trim();
    setQuery(defaultQuery);
    setResolvedLinkTrack(null);
    setResolvingLink(false);
    setLoading(true);
    getAsioBridge()
      .playback.findAlternatives(track)
      .then((results) => {
        if (requestId === searchRequestId.current) setCandidates(results);
      })
      .catch(() => {
        if (requestId === searchRequestId.current) setCandidates([]);
      })
      .finally(() => {
        if (requestId === searchRequestId.current) setLoading(false);
      });
  }, [track]);

  const directVideoId = track ? parseYouTubeVideoIdClient(query) : null;

  useEffect(() => {
    if (!track || !directVideoId) {
      setResolvedLinkTrack(null);
      setResolvingLink(false);
      return;
    }
    let cancelled = false;
    setResolvingLink(true);
    getAsioBridge()
      .search.unified(query.trim(), 'YOUTUBE_MUSIC')
      .then((res) => {
        if (!cancelled) {
          setResolvedLinkTrack(res[0] ?? null);
        }
      })
      .catch(() => {
        if (!cancelled) setResolvedLinkTrack(null);
      })
      .finally(() => {
        if (!cancelled) setResolvingLink(false);
      });
    return () => {
      cancelled = true;
    };
  }, [track, directVideoId, query]);

  useEffect(() => {
    if (!track) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [track]);

  if (!track) return null;

  const handleSearch = async () => {
    const trimmed = query.trim();
    if (!trimmed) return;
    const requestId = ++searchRequestId.current;
    if (directVideoId) {
      await overrideTrackYtSource(track, directVideoId);
      close();
      return;
    }
    setCandidates([]);
    setLoading(true);
    try {
      const res = await getAsioBridge().search.unified(trimmed, 'YOUTUBE_MUSIC');
      if (requestId === searchRequestId.current) setCandidates(res);
    } catch {
      if (requestId === searchRequestId.current) setCandidates([]);
    } finally {
      if (requestId === searchRequestId.current) setLoading(false);
    }
  };

  const handleSelect = async (cand: Track) => {
    if (!cand.ytVideoId) return;
    await overrideTrackYtSource(track, cand.ytVideoId);
    close();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('Choose audio source')}
      onClick={close}
      className="asio-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="asio-modal-enter max-h-[calc(100dvh-32px)] w-full max-w-lg overflow-y-auto rounded-2xl bg-asio-popover p-5 shadow-2xl ring-1 ring-white/[0.1]"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <YouTubeMusicGlyph size={18} />
              <h3 className="text-base font-semibold tracking-tight text-asio-text">
                {t('Choose audio source')}
              </h3>
            </div>
            <p className="mt-0.5 truncate text-xs text-asio-muted">
              {track.title} — {formatArtists(track.artists)}
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label={t('Close')}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-asio-faint hover:bg-white/10 hover:text-white"
          >
            <X size={16} />
          </button>
        </div>

        <div className="mb-3 flex gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleSearch();
            }}
            placeholder={t('Type a song title or paste a YouTube / YT Music link…')}
            className="h-9 min-w-0 flex-1 rounded-xl bg-asio-surface px-3.5 text-[13px] text-white placeholder-asio-faint outline-none focus:ring-1 focus:ring-white/50"
          />
          <button
            type="button"
            onClick={() => void handleSearch()}
            disabled={!query.trim() || loading}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-asio-text px-3.5 text-xs font-semibold text-asio-bg hover:brightness-95 disabled:opacity-40"
          >
            <MagnifyingGlass size={14} weight="bold" />
            <span>{t('Search')}</span>
          </button>
        </div>

        {directVideoId && (
          <button
            type="button"
            onClick={() => {
              void overrideTrackYtSource(track, directVideoId).then(close);
            }}
            className="mb-3 flex w-full items-center justify-between gap-3 rounded-xl bg-asio-accent/15 px-3.5 py-2.5 text-left text-xs font-semibold text-asio-accent ring-1 ring-asio-accent/30 hover:bg-asio-accent/25"
          >
            <div className="flex min-w-0 items-center gap-3">
              {resolvedLinkTrack?.artworkUrl ? (
                <img
                  src={resolvedLinkTrack.artworkUrl}
                  alt={resolvedLinkTrack.title}
                  className="h-9 w-9 shrink-0 rounded-md object-cover"
                />
              ) : (
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-asio-accent/20">
                  <LinkIcon size={15} weight="bold" />
                </div>
              )}
              <div className="min-w-0">
                <div className="truncate font-semibold text-asio-accent">
                  {resolvedLinkTrack
                    ? resolvedLinkTrack.title
                    : resolvingLink
                      ? t('Resolving link ({0})…', directVideoId)
                      : t('Use this YouTube link as audio source ({0})', directVideoId)}
                </div>
                {resolvedLinkTrack && (
                  <div className="truncate text-[11px] font-normal tabular-nums text-asio-muted">
                    {formatArtists(resolvedLinkTrack.artists)}
                    {resolvedLinkTrack.durationMs > 0
                      ? ` · ${formatDuration(resolvedLinkTrack.durationMs)}`
                      : ''}
                  </div>
                )}
              </div>
            </div>
            <Check size={15} weight="bold" className="shrink-0" />
          </button>
        )}

        {loading ? (
          <div className="space-y-2 py-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-3 rounded-lg p-2">
                <div className="asio-skeleton h-10 w-10 rounded-md" />
                <div className="flex-1 space-y-2">
                  <div className="asio-skeleton h-3.5 w-2/3 rounded" />
                  <div className="asio-skeleton h-2.5 w-1/3 rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : candidates.length === 0 ? (
          <div className="py-8 text-center text-sm text-asio-faint">
            {t('No results found. Try a different search or a YouTube link.')}
          </div>
        ) : (
          <div className="max-h-72 space-y-1 overflow-y-auto">
            {candidates.map((cand, idx) => (
              <button
                key={`${cand.ytVideoId ?? cand.canonicalId}-${idx}`}
                type="button"
                onClick={() => void handleSelect(cand)}
                className="flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-white/[0.08]"
              >
                {cand.artworkUrl && (
                  <img
                    src={cand.artworkUrl}
                    alt={cand.title}
                    className="h-10 w-10 shrink-0 rounded-md object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium text-asio-text">{cand.title}</div>
                  <div className="truncate text-xs tabular-nums text-asio-muted">
                    {formatArtists(cand.artists)}
                    {cand.durationMs > 0 ? ` · ${formatDuration(cand.durationMs)}` : ''}
                  </div>
                </div>
                <Check size={16} className="shrink-0 text-emerald-400" />
              </button>
            ))}
          </div>
        )}

        <div className="mt-3 border-t border-white/[0.06] pt-3">
          <button
            type="button"
            onClick={() => {
              close();
              void bindLocalFileToTrack(track);
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-white/[0.07] py-2.5 text-xs font-medium text-asio-text transition-colors hover:bg-white/[0.12]"
          >
            <FolderOpen size={15} />
            <span>{t('Or choose an audio file from my computer…')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
