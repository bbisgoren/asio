import {
  ArrowsOutSimple,
  DotsSix,
  MusicNote,
  Pause,
  Play,
  Repeat,
  RepeatOnce,
  ShareNetwork,
  Shuffle,
  SkipBack,
  SkipForward,
  SpeakerHigh,
  SpeakerSlash,
  X
} from '@phosphor-icons/react';
import { t } from '../../electron/i18n';
import { getAsioBridge } from '../data/demoData';
import { useLiveTimeMs } from '../hooks/useLiveTime';
import { useAppStore } from '../store/useAppStore';
import { formatDuration } from '../types/asio';
import { AddToPlaylistButton } from './AddToPlaylistButton';

const ICON = 'asio-press flex h-9 w-9 items-center justify-center rounded-full text-white/90 hover:bg-white/10';
const CORNER = 'app-no-drag flex h-7 w-7 items-center justify-center rounded-full text-asio-muted hover:bg-white/10 hover:text-white';

/** The whole window while the mini player is open. */
export function MiniPlayer() {
  const track = useAppStore((s) => s.currentTrack);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const durationMs = useAppStore((s) => s.durationMs);
  const isShuffled = useAppStore((s) => s.isShuffled);
  const repeatMode = useAppStore((s) => s.repeatMode);
  const isMuted = useAppStore((s) => s.isMuted);
  const device = useAppStore((s) =>
    s.activeRemoteDeviceId
      ? s.remoteDevices.find((d) => d.deviceId === s.activeRemoteDeviceId)?.deviceName
      : s.localDeviceInfo?.deviceName
  );
  const togglePlayPause = useAppStore((s) => s.togglePlayPause);
  const skipNext = useAppStore((s) => s.skipNext);
  const skipPrevious = useAppStore((s) => s.skipPrevious);
  const toggleShuffle = useAppStore((s) => s.toggleShuffle);
  const cycleRepeat = useAppStore((s) => s.cycleRepeat);
  const toggleMute = useAppStore((s) => s.toggleMute);
  const seekTo = useAppStore((s) => s.seekTo);
  const toggleMini = useAppStore((s) => s.toggleMini);
  const showToast = useAppStore((s) => s.showToast);
  const timeMs = useLiveTimeMs(true);

  const link = track?.spotifyId
    ? `https://open.spotify.com/track/${track.spotifyId}`
    : track?.ytVideoId
      ? `https://music.youtube.com/watch?v=${track.ytVideoId}`
      : null;
  const share = async () => {
    if (!link) return;
    await navigator.clipboard.writeText(link);
    showToast(t('Link copied'));
  };

  return (
    <div className="flex h-[100dvh] w-screen select-none flex-col bg-asio-bg text-asio-text">
      <div className="app-drag flex h-9 shrink-0 items-center justify-between px-2">
        <button type="button" onClick={() => void toggleMini()} aria-label={t('Back to full window')} title={t('Back to full window')} className={CORNER}>
          <ArrowsOutSimple size={14} />
        </button>
        <DotsSix size={20} aria-hidden="true" className="text-asio-faint" />
        <button type="button" onClick={() => void getAsioBridge().window.close()} aria-label={t('Close')} title={t('Close')} className={CORNER}>
          <X size={15} />
        </button>
      </div>

      <div className="relative mx-2 min-h-0 flex-1 overflow-hidden rounded-2xl bg-asio-elevated">
        {track?.artworkUrl ? (
          <>
            <img src={track.artworkUrl} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full scale-110 object-cover opacity-50 blur-2xl" />
            <img src={track.artworkUrl} alt="" className="absolute inset-x-0 bottom-8 top-2 mx-auto h-[calc(100%-2.5rem)] w-full object-contain" />
          </>
        ) : (
          <div className="flex h-full items-center justify-center text-asio-faint">
            <MusicNote size={56} />
          </div>
        )}
        <div className="absolute inset-0 flex items-center justify-center gap-0.5 bg-black/35">
          <button type="button" onClick={toggleMute} aria-label={t('Mute')} aria-pressed={isMuted} className={ICON}>
            {isMuted ? <SpeakerSlash size={20} /> : <SpeakerHigh size={20} />}
          </button>
          <button type="button" onClick={toggleShuffle} aria-label={t('Shuffle')} aria-pressed={isShuffled} className={`${ICON} ${isShuffled ? '!text-asio-accent' : ''}`}>
            <Shuffle size={20} />
          </button>
          <button type="button" onClick={() => skipPrevious()} aria-label={t('Previous')} className={ICON}>
            <SkipBack size={22} weight="fill" />
          </button>
          <button type="button" onClick={() => togglePlayPause()} aria-label={isPlaying ? t('Pause') : t('Play')} className="asio-press mx-1 flex h-14 w-14 items-center justify-center rounded-full bg-white text-black">
            {isPlaying ? <Pause size={24} weight="fill" /> : <Play size={24} weight="fill" />}
          </button>
          <button type="button" onClick={() => skipNext()} aria-label={t('Next')} className={ICON}>
            <SkipForward size={22} weight="fill" />
          </button>
          <button type="button" onClick={cycleRepeat} aria-label={t('Repeat')} className={`${ICON} ${repeatMode !== 'off' ? '!text-asio-accent' : ''}`}>
            {repeatMode === 'one' ? <RepeatOnce size={20} /> : <Repeat size={20} />}
          </button>
          <button type="button" onClick={() => void share()} disabled={!link} aria-label={t('Copy link')} title={t('Copy link')} className={`${ICON} disabled:opacity-30`}>
            <ShareNetwork size={20} />
          </button>
        </div>
        <div className="absolute inset-x-2 bottom-1.5">
          <div className="flex justify-between text-[11px] tabular-nums text-white/80">
            <span>{formatDuration(timeMs)}</span>
            <span>{formatDuration(durationMs)}</span>
          </div>
          <input
            type="range"
            min={0}
            max={durationMs || 1}
            value={Math.min(timeMs, durationMs || 1)}
            onChange={(e) => seekTo(Number(e.target.value))}
            aria-label={t('Seek')}
            className="block h-1 w-full cursor-pointer accent-white"
          />
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold">
            {track ? `${track.title} • ${track.artists.map((a) => a.name).join(', ')}` : t('Nothing is playing')}
          </div>
          <div className="truncate text-[12px] text-asio-accent">{device ?? t('This computer')}</div>
        </div>
        {track && <AddToPlaylistButton key={track.canonicalId} track={track} alignRight />}
      </div>
    </div>
  );
}
