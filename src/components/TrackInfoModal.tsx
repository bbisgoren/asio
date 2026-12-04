import { t } from '../../electron/i18n';
import { useEffect, useState } from 'react';
import { CaretDown, FolderOpen, MusicNote, X } from '@phosphor-icons/react';
import { getAsioBridge } from '../data/demoData';
import { useAppStore } from '../store/useAppStore';
import {
  formatArtists,
  formatDuration,
  formatFileSize,
  type PlaybackStreamInfo
} from '../types/asio';
import { LocalMusicGlyph, SpotifyGlyph, YouTubeMusicGlyph } from './PlatformIcons';

/** "Song info" modal. Technical details are shown only when "Detailed technical view" is enabled. */
export function TrackInfoModal() {
  const track = useAppStore((s) => s.infoTrack);
  const isElectron = useAppStore((s) => s.isElectron);
  const advancedMode = useAppStore((s) => s.settings.advancedMode);
  const openTrackInfo = useAppStore((s) => s.openTrackInfo);
  const showTrackInFolder = useAppStore((s) => s.showTrackInFolder);

  const [streamInfo, setStreamInfo] = useState<PlaybackStreamInfo | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);

  useEffect(() => {
    if (!track) {
      setStreamInfo(null);
      setDetailsOpen(false);
      return;
    }
    setStreamInfo(null);
    let cancelled = false;
    getAsioBridge()
      .playback.getStreamInfo(track)
      .then((info) => {
        if (!cancelled) setStreamInfo(info);
      })
      .catch(() => {
        if (!cancelled) setStreamInfo(null);
      });
    return () => {
      cancelled = true;
    };
  }, [track]);

  useEffect(() => {
    if (!track) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') openTrackInfo(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [track, openTrackInfo]);

  if (!track) return null;

  const localRef = streamInfo?.availableLocalTrack ?? (track.localPath ? track : undefined);
  const isSpotify = streamInfo?.activeSource === 'spotify';
  const isLocal = !isSpotify && (streamInfo?.activeSource === 'local' || Boolean(track.localPath));
  const sourceLabel = isSpotify
    ? streamInfo?.deviceName
      ? `Spotify Premium (${streamInfo.deviceName})`
      : 'Spotify Premium'
    : isLocal
      ? t('My Computer')
      : streamInfo?.activeSource === 'demo'
        ? t('Demo (Sample Library)')
        : 'YouTube Music';

  const catalogs: string[] = [];
  if (localRef?.localPath) catalogs.push(t('My Computer'));
  if (track.spotifyId) catalogs.push('Spotify');
  if (track.appleId) catalogs.push('Apple Music');
  if (track.ytVideoId) catalogs.push('YouTube Music');

  const sampleRateLabel = localRef?.localSampleRate
    ? `${Number((localRef.localSampleRate / 1000).toFixed(1))} kHz${localRef.localBitDepth ? ` / ${localRef.localBitDepth}-bit` : ''}`
    : undefined;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('Song info')}
      onClick={() => openTrackInfo(null)}
      className="asio-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="asio-modal-enter max-h-[calc(100dvh-32px)] w-full max-w-md overflow-y-auto rounded-2xl bg-asio-popover p-5 shadow-2xl ring-1 ring-white/[0.09]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3.5">
            {track.artworkUrl ? (
              <img
                src={track.artworkUrl}
                alt=""
                className="h-14 w-14 shrink-0 rounded-xl object-cover shadow-lg"
              />
            ) : (
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-asio-elevated text-asio-faint">
                <MusicNote size={24} />
              </div>
            )}
            <div className="min-w-0">
              <h3 className="truncate text-[16px] font-semibold text-asio-text">{track.title}</h3>
              <p className="mt-0.5 truncate text-[13px] text-asio-muted">{formatArtists(track.artists)}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openTrackInfo(null)}
            aria-label={t('Close')}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-asio-faint transition-colors hover:bg-white/10 hover:text-white"
          >
            <X size={16} />
          </button>
        </div>

        <dl className="mt-5 divide-y divide-white/[0.06] rounded-xl bg-asio-surface px-4 py-1 text-[13px]">
          <InfoRow label={t('Album')} value={track.albumTitle || '–'} />
          <InfoRow label={t('Duration')} value={track.durationMs > 0 ? formatDuration(track.durationMs) : '–'} />
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="shrink-0 text-asio-faint">{t('Playing from')}</dt>
            <dd className="flex items-center gap-1.5 truncate text-right text-asio-text">
              {isSpotify ? (
                <SpotifyGlyph size={14} className="text-[#1DB954]" />
              ) : isLocal ? (
                <LocalMusicGlyph size={14} className="text-emerald-400" />
              ) : (
                <YouTubeMusicGlyph size={14} className="text-[#ff274f]" />
              )}
              <span>{sourceLabel}</span>
            </dd>
          </div>
          {catalogs.length > 0 && <InfoRow label={t('Available on')} value={catalogs.join(' · ')} />}
        </dl>

        {isElectron && localRef?.localPath && (
          <button
            type="button"
            onClick={() => void showTrackInFolder(localRef.localPath!)}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-white/[0.07] py-2.5 text-[12.5px] font-medium text-asio-text transition-colors hover:bg-white/[0.12]"
          >
            <FolderOpen size={15} />
            {t('Show in folder')}
          </button>
        )}

        {advancedMode && (
          <div className="mt-3 overflow-hidden rounded-xl bg-asio-surface">
            <button
              type="button"
              onClick={() => setDetailsOpen((v) => !v)}
              aria-expanded={detailsOpen}
              className="flex w-full items-center justify-between px-4 py-2.5 text-left text-[12.5px] font-medium text-asio-muted transition-colors hover:text-asio-text"
            >
              <span>{t('Details')}</span>
              <CaretDown
                size={14}
                className={`text-asio-faint transition-transform ${detailsOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {detailsOpen && (
              <dl className="divide-y divide-white/[0.06] border-t border-white/[0.06] px-4 py-1 text-[12.5px]">
                <InfoRow
                  label={t('Audio quality')}
                  value={streamInfo?.formatLabel || localRef?.localFormat || t('Auto')}
                />
                {sampleRateLabel && <InfoRow label={t('Sample rate')} value={sampleRateLabel} />}
                {localRef?.localFileSize && (
                  <InfoRow label={t('File size')} value={formatFileSize(localRef.localFileSize)} />
                )}
                {track.isrc && <InfoRow label="ISRC" value={track.isrc} mono />}
                {localRef?.localPath && (
                  <div className="py-2.5">
                    <dt className="text-asio-faint">{t('Location')}</dt>
                    <dd className="mt-1 break-all font-mono text-[11.5px] text-asio-muted">
                      {localRef.localPath}
                    </dd>
                  </div>
                )}
              </dl>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function InfoRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-asio-faint">{label}</dt>
      <dd className={`truncate text-right text-asio-text ${mono ? 'font-mono text-xs' : ''}`}>{value}</dd>
    </div>
  );
}
