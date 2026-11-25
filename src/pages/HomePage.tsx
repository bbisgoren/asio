import { MusicNote, Play, Shuffle } from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore';
import { formatArtists, formatDuration, type Track } from '../types/asio';

function greeting(date = new Date()): string {
  const h = date.getHours();
  if (h < 6) return 'İyi geceler';
  if (h < 12) return 'Günaydın';
  if (h < 18) return 'İyi günler';
  return 'İyi akşamlar';
}

function totalMinutes(tracks: Track[]): number {
  return Math.round(tracks.reduce((sum, t) => sum + t.durationMs, 0) / 60000);
}

export function HomePage() {
  const library = useAppStore((s) => s.library);
  const spotifyAuth = useAppStore((s) => s.spotifyAuth);
  const setView = useAppStore((s) => s.setView);
  const playQueue = useAppStore((s) => s.playQueue);

  const firstName = spotifyAuth.displayName?.split(/[\s(]/)[0]?.trim();
  const hero = library.playlists.find((p) => p.tracks.length > 0);
  const forYou = library.recentTracks.slice(0, 7);
  const recent = library.recentTracks.slice(0, 6);

  return (
    <div className="min-h-full w-full px-4 pb-10 pt-6 sm:px-10 sm:pt-9">
      <h1 className="text-[24px] font-semibold tracking-[-0.03em] text-asio-text sm:text-[30px]">
        {greeting()}
        {firstName ? `, ${firstName}` : ''}
      </h1>
      <p className="mt-1.5 hidden text-sm text-asio-muted sm:block">Kaldığın yerden devam et ya da yeni bir şey keşfet.</p>

      {hero && (
        <div className="relative mt-5 flex items-center gap-4 overflow-hidden rounded-2xl p-3 sm:mt-6 sm:items-end sm:gap-7 sm:p-6">
          {hero.artworkUrl && (
            <img src={hero.artworkUrl} alt="" aria-hidden="true" className="absolute -inset-10 h-[calc(100%+5rem)] w-[calc(100%+5rem)] object-cover opacity-50 blur-[60px] saturate-125" />
          )}
          <div className="absolute inset-0 bg-gradient-to-r from-asio-surface/90 via-asio-surface/55 to-asio-surface/30" />
          <button
            type="button"
            onClick={() => setView({ type: 'playlist', playlistId: hero.id })}
            className="relative h-[72px] w-[72px] shrink-0 overflow-hidden rounded-xl shadow-[0_20px_50px_rgba(0,0,0,0.5)] sm:h-[164px] sm:w-[164px]"
            aria-label={`${hero.title} listesini aç`}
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
            <div className="hidden text-[11px] font-semibold uppercase tracking-[0.08em] text-asio-muted sm:block">Kaldığın yerden devam et</div>
            <h2 className="truncate text-base font-semibold text-asio-text sm:mt-2 sm:text-[40px] sm:font-bold sm:leading-[1.05] sm:tracking-[-0.035em]">
              {hero.title}
            </h2>
            <p className="mt-0.5 text-[12.5px] text-asio-muted sm:mt-2 sm:text-sm">
              <span className="sm:hidden">Kaldığın yerden devam et</span>
              <span className="hidden sm:inline">
                {hero.trackCount} şarkı · {totalMinutes(hero.tracks)} dk
              </span>
            </p>
            <div className="mt-5 hidden items-center gap-2.5 sm:flex">
              <button
                type="button"
                onClick={() => void playQueue(hero.tracks, 0)}
                className="flex h-10 items-center gap-2 rounded-full bg-asio-accent pl-4 pr-5 text-[13.5px] font-semibold text-asio-accent-ink transition hover:brightness-110"
              >
                <Play size={16} weight="fill" />
                Devam et
              </button>
              <button
                type="button"
                onClick={() => void playQueue([...hero.tracks].sort(() => Math.random() - 0.5), 0)}
                className="flex h-10 items-center gap-2 rounded-full bg-white/[0.08] px-4 text-[13.5px] font-medium text-asio-text transition-colors hover:bg-white/[0.13]"
              >
                <Shuffle size={16} />
                Karıştır
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void playQueue(hero.tracks, 0)}
            aria-label="Devam et"
            className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-asio-accent text-asio-accent-ink sm:hidden"
          >
            <Play size={16} weight="fill" />
          </button>
        </div>
      )}

      {forYou.length > 0 && (
        <section>
          <SectionHeader title="Senin için" />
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
                    <img src={track.artworkUrl} alt="" className="h-full w-full object-cover" />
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
          <SectionHeader title="Son çalınanlar" />
          <div className="grid grid-cols-1 gap-x-8 gap-y-1 lg:grid-cols-2">
            {recent.map((track, idx) => (
              <button
                key={track.canonicalId}
                type="button"
                onClick={() => void playQueue(recent, idx)}
                className="flex items-center gap-3 rounded-lg py-1.5 text-left transition-colors hover:bg-white/[0.04] sm:px-1.5"
              >
                {track.artworkUrl ? (
                  <img src={track.artworkUrl} alt="" className="h-11 w-11 shrink-0 rounded-md object-cover sm:h-10 sm:w-10" />
                ) : (
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-asio-elevated text-asio-faint sm:h-10 sm:w-10">
                    <MusicNote size={16} />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-medium text-asio-text">{track.title}</div>
                  <div className="truncate text-xs text-asio-faint">{formatArtists(track.artists)}</div>
                </div>
                <span className="hidden text-xs tabular-nums text-asio-faint sm:block">{formatDuration(track.durationMs)}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {!hero && recent.length === 0 && (
        <div className="mt-10 rounded-2xl bg-white/[0.03] px-6 py-12 text-center">
          <div className="text-base font-semibold text-asio-text">Kitaplığın henüz boş</div>
          <p className="mt-1.5 text-sm text-asio-muted">Hesaplarını bağla ya da yukarıdan bir şarkı ara.</p>
          <button
            type="button"
            onClick={() => setView({ type: 'accounts' })}
            className="mt-5 rounded-full bg-asio-accent px-5 py-2 text-[13px] font-semibold text-asio-accent-ink"
          >
            Hesap bağla
          </button>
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
