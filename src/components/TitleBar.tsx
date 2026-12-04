import { t } from '../../electron/i18n';
import { useEffect, useRef } from 'react';
import { CaretLeft, CaretRight, PictureInPicture,
  DeviceMobile, Code, MagnifyingGlass, Minus, SpeakerSlash, Square, X } from '@phosphor-icons/react';
import { getAsioBridge } from '../data/demoData';
import { useAppStore } from '../store/useAppStore';
import { AsioLogo } from './PlatformIcons';

interface TitleBarProps {
  /** In mobile layout, only the brand and window controls are shown. */
  compact?: boolean;
}

export function TitleBar({ compact = false }: TitleBarProps) {
  const view = useAppStore((s) => s.view);
  const setView = useAppStore((s) => s.setView);
  const searchQuery = useAppStore((s) => s.searchQuery);
  const setSearchQuery = useAppStore((s) => s.setSearchQuery);
  const spotifyAuth = useAppStore((s) => s.spotifyAuth);
  const demoMode = useAppStore((s) => s.settings.demoMode);
  const developerMode = useAppStore((s) => s.settings.developerMode);
  const devSilentLock = useAppStore((s) => s.settings.devSilentLock);
  const isElectron = useAppStore((s) => s.isElectron);
  const toggleDeveloperMode = useAppStore((s) => s.toggleDeveloperMode);

  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setView({ type: 'search' });
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setView]);

  const goBack = useAppStore((s) => s.goBack);
  const goForward = useAppStore((s) => s.goForward);
  const canBack = useAppStore((s) => s.viewHistory.length > 0);
  const canForward = useAppStore((s) => s.viewFuture.length > 0);

  const initial = (spotifyAuth.displayName ?? 'A').trim().charAt(0).toUpperCase() || 'A';

  return (
    <header
      className={`app-drag grid shrink-0 items-center select-none ${
        compact ? 'h-10 grid-cols-[1fr_auto] pl-4 pr-1' : 'h-12 grid-cols-[1fr_minmax(0,520px)_1fr] gap-3 pl-5 pr-2'
      }`}
    >
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => setView({ type: 'home' })}
          className="app-no-drag flex w-fit items-center gap-2 text-[17px] font-bold tracking-[-0.04em] text-asio-text"
          title={t('Home')}
        >
          <AsioLogo size={24} />
          <span>ASIO</span>
        </button>
        <div className="app-no-drag flex gap-1">
          {isElectron && (
            <>
            <button type="button" onClick={() => void useAppStore.getState().toggleMini()} aria-label={t('Mini player')} title={t('Mini player')} className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.06] text-asio-text hover:bg-white/[0.12]">
              <PictureInPicture size={14} />
            </button>
            <button type="button" onClick={() => void getAsioBridge().window.toggleMobile()} aria-label={t('Mobile view')} title={t('Mobile view')} className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.06] text-asio-text hover:bg-white/[0.12]">
              <DeviceMobile size={14} />
            </button>
            </>
          )}
          <button type="button" onClick={goBack} disabled={!canBack} aria-label={t('Back')} title={t('Back (Alt+←)')} className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.06] text-asio-text hover:bg-white/[0.12] disabled:opacity-30">
            <CaretLeft size={14} />
          </button>
          <button type="button" onClick={goForward} disabled={!canForward} aria-label={t('Forward')} title={t('Forward (Alt+→)')} className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.06] text-asio-text hover:bg-white/[0.12] disabled:opacity-30">
            <CaretRight size={14} />
          </button>
        </div>
      </div>

      {!compact && (
        <label className="app-no-drag asio-search relative flex h-8 items-center" title={t('Search (Ctrl+K)')}>
          <MagnifyingGlass size={16} className="pointer-events-none absolute left-3 text-asio-faint" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onFocus={() => {
              if (view.type !== 'search') setView({ type: 'search' });
            }}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (view.type !== 'search') setView({ type: 'search' });
            }}
            placeholder={t('Search songs, artists, albums, or paste a YouTube link')}
            aria-label={t('Search songs, artists, albums, or paste a YouTube link')}
            className="h-8 w-full rounded-[9px] bg-asio-elevated pl-9 pr-8 text-[13px] text-asio-text placeholder-asio-faint outline-none transition-colors hover:bg-[#1f1f23] focus:ring-2 focus:ring-white/60"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                searchInputRef.current?.focus();
              }}
              aria-label={t('Clear search')}
              className="absolute right-2 flex h-6 w-6 items-center justify-center rounded-full text-asio-faint hover:text-white"
            >
              <X size={13} />
            </button>
          )}
        </label>
      )}

      <div className="app-no-drag flex items-center justify-end gap-1">
        {/* Developer status badge is only shown when developer mode is on */}
        {developerMode && (
          <button
            type="button"
            onClick={() => void toggleDeveloperMode()}
            title={t('Developer options enabled — click to disable (Ctrl+Shift+G)')}
            className="flex h-7 items-center gap-1.5 rounded-full bg-sky-400/10 px-2.5 text-[11px] font-semibold text-asio-dev ring-1 ring-inset ring-sky-400/25"
          >
            <Code size={12} weight="bold" />
            {!compact && <span>{t('Developer')}</span>}
            {devSilentLock && <SpeakerSlash size={11} weight="bold" aria-label={t('Silent lock on')} />}
            {demoMode && (
              <span className="flex items-center gap-1 rounded-full bg-amber-400/15 px-1.5 py-px text-[10px] text-amber-300">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                Demo
              </span>
            )}
          </button>
        )}

        {(
          <button
            type="button"
            onClick={() => setView({ type: 'accounts' })}
            title={t('Settings')}
            aria-label={t('Settings')}
            className={`mx-1.5 flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-pink-400 to-orange-400 text-xs font-semibold text-white transition-shadow ${
              view.type === 'accounts' ? 'ring-2 ring-white/70' : 'hover:ring-2 hover:ring-white/30'
            }`}
          >
            {spotifyAuth.avatarUrl ? (
              <img src={spotifyAuth.avatarUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              initial
            )}
          </button>
        )}

        {isElectron && (
          <>
            <button
              type="button"
              onClick={() => void getAsioBridge().window.minimize()}
              className="flex h-8 w-9 items-center justify-center rounded-md text-asio-faint transition-colors hover:bg-white/10 hover:text-white"
              aria-label={t('Minimize')}
              title={t('Minimize')}
            >
              <Minus size={14} />
            </button>
            <button
              type="button"
              onClick={() => void getAsioBridge().window.maximize()}
              className="flex h-8 w-9 items-center justify-center rounded-md text-asio-faint transition-colors hover:bg-white/10 hover:text-white"
              aria-label={t('Maximize')}
              title={t('Maximize')}
            >
              <Square size={12} />
            </button>
            <button
              type="button"
              onClick={() => void getAsioBridge().window.close()}
              className="flex h-8 w-9 items-center justify-center rounded-md text-asio-faint transition-colors hover:bg-red-500/80 hover:text-white"
              aria-label={t('Close')}
              title={t('Close')}
            >
              <X size={15} />
            </button>
          </>
        )}
      </div>
    </header>
  );
}
