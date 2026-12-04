import { t } from '../../electron/i18n';
import { useEffect, useState } from 'react';
import { useAppStore } from '../store/useAppStore';

/** Lets the user choose where to play when Spotify cannot stream in the built-in player. */
export function SpotifyFallbackModal() {
  const prompt = useAppStore((s) => s.spotifyFallbackPrompt);
  const choose = useAppStore((s) => s.chooseSpotifyFallback);
  const dismiss = useAppStore((s) => s.dismissSpotifyFallback);
  const [remember, setRemember] = useState(false);

  useEffect(() => {
    if (!prompt) return;
    setRemember(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [prompt, dismiss]);

  if (!prompt) return null;

  const options = [
    {
      value: 'ytmusic' as const,
      title: t('Play on YouTube Music'),
      detail:
        t('No Spotify required; plays directly via YouTube Music inside ASIO (listening does not count toward Spotify).')
    },
    {
      value: 'app' as const,
      title: t('Play in the Spotify app'),
      detail:
        t('Plays the same song and counts toward Spotify. Keeps Spotify open and uses more memory.')
    }
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="spotify-fallback-title"
      onClick={dismiss}
      className="asio-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="asio-modal-enter max-h-[calc(100dvh-32px)] w-full max-w-md overflow-y-auto rounded-2xl bg-asio-popover p-5 shadow-2xl ring-1 ring-white/[0.1]"
      >
        <h3
          id="spotify-fallback-title"
          className="text-base font-semibold tracking-tight text-asio-text"
        >
          {t('Where should “')}{prompt.title}{t('” play?')}
        </h3>
        <p className="mt-1.5 text-[13px] text-asio-muted">
          {prompt.reason ?? t('Spotify does not allow playing this song inside ASIO.')}
        </p>

        <div className="mt-4 space-y-2">
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => choose(option.value, remember)}
              className="w-full rounded-xl bg-asio-surface px-4 py-3 text-left transition-colors hover:bg-white/[0.1]"
            >
              <span className="block text-[13.5px] font-medium text-asio-text">{option.title}</span>
              <span className="mt-0.5 block text-[12.5px] leading-snug text-asio-faint">
                {option.detail}
              </span>
            </button>
          ))}
        </div>

        <div className="mt-4 flex items-center justify-between gap-3">
          <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-asio-muted">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />
            {t('Always use this')}
          </label>
          <button
            type="button"
            onClick={dismiss}
            className="rounded-lg px-3 py-1.5 text-[12.5px] text-asio-muted hover:text-asio-text"
          >
            {t('Cancel')}
          </button>
        </div>
        <p className="mt-2 text-[11.5px] text-asio-faint">
          {t('If left unchecked, your choice applies until ASIO closes. You can change this in Settings › Playback.')}
        </p>
      </div>
    </div>
  );
}
