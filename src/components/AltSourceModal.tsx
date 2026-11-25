import { useEffect, useState } from 'react';
import { Check, X } from '@phosphor-icons/react';
import { getAsioBridge } from '../data/demoData';
import { useAppStore } from '../store/useAppStore';
import { formatArtists, formatDuration, type Track } from '../types/asio';

export function AltSourceModal() {
  const track = useAppStore((s) => s.altSourceTrack);
  const close = () => useAppStore.getState().openAltSourceModal(null);
  const reloadCurrentTrack = useAppStore((s) => s.reloadCurrentTrack);
  const showToast = useAppStore((s) => s.showToast);

  const [candidates, setCandidates] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!track) return;
    setLoading(true);
    getAsioBridge().playback
      .findAlternatives(track)
      .then(setCandidates)
      .catch(() => setCandidates([]))
      .finally(() => setLoading(false));
  }, [track]);

  useEffect(() => {
    if (!track) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [track]);

  if (!track || !track.spotifyId) return null;

  const handleSelect = async (cand: Track) => {
    if (!cand.ytVideoId || !track.spotifyId) return;
    await getAsioBridge().playback.overrideMapping(track.spotifyId, cand.ytVideoId, track.canonicalId);
    showToast('Ses kaynağı güncellendi');
    close();
    await reloadCurrentTrack();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Alternatif ses kaynağı seç"
      onClick={close}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="frosted-bar w-full max-w-lg rounded-xl border border-white/10 p-5 shadow-2xl"
      >
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h3 className="text-base font-semibold tracking-tight text-white">
              Alternatif ses kaynağı
            </h3>
            <p className="mt-0.5 text-xs text-[#a7a7a7]">
              {track.title} — {formatArtists(track.artists)}
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Kapat"
            className="flex h-7 w-7 items-center justify-center rounded-full text-[#a7a7a7] hover:bg-white/10 hover:text-white"
          >
            <X size={16} />
          </button>
        </div>

        {loading ? (
          <div className="space-y-2 py-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-3 rounded-md p-2">
                <div className="asio-skeleton h-10 w-10 rounded-[4px]" />
                <div className="flex-1 space-y-2">
                  <div className="asio-skeleton h-3.5 w-2/3 rounded" />
                  <div className="asio-skeleton h-2.5 w-1/3 rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : candidates.length === 0 ? (
          <div className="py-10 text-center text-sm text-[#8e8e8e]">
            Alternatif kaynak bulunamadı.
          </div>
        ) : (
          <div className="max-h-80 space-y-1 overflow-y-auto">
            {candidates.map((cand) => (
              <button
                key={cand.ytVideoId}
                type="button"
                onClick={() => void handleSelect(cand)}
                className="flex w-full items-center gap-3 rounded-md p-2 text-left transition-colors hover:bg-white/[0.08]"
              >
                {cand.artworkUrl && (
                  <img
                    src={cand.artworkUrl}
                    alt={cand.title}
                    className="h-10 w-10 rounded-[4px] object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-white">{cand.title}</div>
                  <div className="truncate text-xs tabular-nums text-[#a7a7a7]">
                    {formatArtists(cand.artists)} • {formatDuration(cand.durationMs)}
                  </div>
                </div>
                <Check size={16} className="text-[#1ed760]" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
