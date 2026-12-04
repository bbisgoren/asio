import { useEffect, useState } from 'react';
import { useAppStore } from '../store/useAppStore';

/** Spotify dahili oynatıcıya ses vermediğinde nereden çalınacağını kullanıcı seçer. */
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
      title: 'YouTube Music’ten çal',
      detail:
        'Spotify gerekmez; ASIO içinde doğrudan YouTube Music üzerinden çalar (dinlemen Spotify’a işlenmez).'
    },
    {
      value: 'app' as const,
      title: 'Spotify uygulamasında çal',
      detail:
        'Aynı şarkı çalar ve dinlemen Spotify’a işlenir. Spotify açık kalır, daha fazla bellek kullanır.'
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
          “{prompt.title}” nereden çalınsın?
        </h3>
        <p className="mt-1.5 text-[13px] text-asio-muted">
          {prompt.reason ?? 'Spotify bu şarkıyı ASIO içinde çalmaya izin vermiyor.'}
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
            Her zaman bunu kullan
          </label>
          <button
            type="button"
            onClick={dismiss}
            className="rounded-lg px-3 py-1.5 text-[12.5px] text-asio-muted hover:text-asio-text"
          >
            Vazgeç
          </button>
        </div>
        <p className="mt-2 text-[11.5px] text-asio-faint">
          İşaretlemezsen seçimin ASIO kapanana kadar geçerli olur. Ayarlar › Dinleme’den
          değiştirebilirsin.
        </p>
      </div>
    </div>
  );
}
