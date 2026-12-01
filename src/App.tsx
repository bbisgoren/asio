import { lazy, Suspense, useEffect, useRef } from 'react';
import { PlayerBar } from './components/PlayerBar';
import { Sidebar } from './components/Sidebar';
import { TitleBar } from './components/TitleBar';
import { useLayoutMode } from './hooks/useLayoutMode';
import { HomePage } from './pages/HomePage';
import { useAppStore } from './store/useAppStore';
import type { AppView } from './types/asio';

const SearchPage = lazy(() => import('./pages/SearchPage').then((m) => ({ default: m.SearchPage })));
const PlaylistPage = lazy(() => import('./pages/PlaylistPage').then((m) => ({ default: m.PlaylistPage })));
const LocalFilesPage = lazy(() =>
  import('./pages/LocalFilesPage').then((m) => ({ default: m.LocalFilesPage }))
);
const AccountsPage = lazy(() => import('./pages/AccountsPage').then((m) => ({ default: m.AccountsPage })));
const LibraryPage = lazy(() => import('./pages/LibraryPage').then((m) => ({ default: m.LibraryPage })));

const FullscreenPlayer = lazy(() =>
  import('./components/FullscreenPlayer').then((m) => ({ default: m.FullscreenPlayer }))
);
const MobileShell = lazy(() =>
  import('./components/MobileShell').then((m) => ({ default: m.MobileShell }))
);
const QueueDrawer = lazy(() =>
  import('./components/QueueDrawer').then((m) => ({ default: m.QueueDrawer }))
);
const AltSourceModal = lazy(() =>
  import('./components/AltSourceModal').then((m) => ({ default: m.AltSourceModal }))
);
const TrackInfoModal = lazy(() =>
  import('./components/TrackInfoModal').then((m) => ({ default: m.TrackInfoModal }))
);
const ShortcutsModal = lazy(() =>
  import('./components/ShortcutsModal').then((m) => ({ default: m.ShortcutsModal }))
);
const SpotifyFallbackModal = lazy(() =>
  import('./components/SpotifyFallbackModal').then((m) => ({ default: m.SpotifyFallbackModal }))
);
const DevPanel = lazy(() => import('./components/DevPanel').then((m) => ({ default: m.DevPanel })));

const SPACE_TARGETS = [
  'button',
  'a',
  'summary',
  '[role="button"]',
  '[role="switch"]',
  '[role="radio"]',
  '[role="checkbox"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[role="slider"]'
].join(', ');

function CurrentPage({ view }: { view: AppView }) {
  switch (view.type) {
    case 'home':
      return <HomePage />;
    case 'search':
      return <SearchPage />;
    case 'liked':
      return <PlaylistPage mode="liked" />;
    case 'local':
      return <LocalFilesPage />;
    case 'playlist':
      return <PlaylistPage mode="playlist" playlistId={view.playlistId} />;
    case 'accounts':
      return <AccountsPage initialTab={view.tab} />;
    case 'library':
      return <LibraryPage />;
  }
}

export function App() {
  const init = useAppStore((s) => s.init);
  const view = useAppStore((s) => s.view);
  const isFullscreenOpen = useAppStore((s) => s.isFullscreenOpen);
  const isQueueOpen = useAppStore((s) => s.isQueueOpen);
  const altSourceTrack = useAppStore((s) => s.altSourceTrack);
  const infoTrack = useAppStore((s) => s.infoTrack);
  const isShortcutsOpen = useAppStore((s) => s.isShortcutsOpen);
  const spotifyFallbackPrompt = useAppStore((s) => s.spotifyFallbackPrompt);
  const developerMode = useAppStore((s) => s.settings.developerMode);
  const togglePlayPause = useAppStore((s) => s.togglePlayPause);
  const skipNext = useAppStore((s) => s.skipNext);
  const skipPrevious = useAppStore((s) => s.skipPrevious);
  const toggleMute = useAppStore((s) => s.toggleMute);
  const toggleShortcutsModal = useAppStore((s) => s.toggleShortcutsModal);
  const toastMessage = useAppStore((s) => s.toastMessage);
  const toggleDemoMode = useAppStore((s) => s.toggleDemoMode);
  const toggleDeveloperMode = useAppStore((s) => s.toggleDeveloperMode);
  const layout = useLayoutMode();
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    void init();
  }, [init]);

  // Sayfa değişince içerik en üstten başlasın.
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [view]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      // Ctrl+Shift+G → Geliştirici seçenekleri, Ctrl+Shift+D → Demo (geliştirici modunda)
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 'd') {
          e.preventDefault();
          void toggleDemoMode();
          return;
        }
        if (key === 'g') {
          e.preventDefault();
          void toggleDeveloperMode();
          return;
        }
      }

      // Odaktaki etkileşimli öğede Space, öğenin kendi işlevine kalır.
      if (e.code === 'Space' && !isInput && !target?.closest?.(SPACE_TARGETS)) {
        e.preventDefault();
        togglePlayPause();
        return;
      }

      if (!isInput) {
        if (e.key === '?' || ((e.ctrlKey || e.metaKey) && (e.key === '/' || e.code === 'Slash'))) {
          e.preventDefault();
          toggleShortcutsModal();
          return;
        }
        if ((e.key === 'm' || e.key === 'M') && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          toggleMute();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key === 'ArrowRight') {
          e.preventDefault();
          skipNext();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key === 'ArrowLeft') {
          e.preventDefault();
          skipPrevious();
          return;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlayPause, toggleDemoMode, toggleDeveloperMode, toggleShortcutsModal, toggleMute, skipNext, skipPrevious]);

  const viewKey = view.type === 'playlist' ? `playlist:${view.playlistId}` : view.type;

  const toast = toastMessage && (
    <div
      key={toastMessage}
      role="status"
      aria-live="polite"
      className={`asio-toast-enter pointer-events-none fixed left-1/2 z-50 max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-full bg-asio-popover px-4 py-2 text-xs font-medium text-white shadow-2xl ring-1 ring-white/10 ${
        layout === 'mobile' ? 'bottom-36' : 'bottom-24'
      }`}
    >
      {toastMessage}
    </div>
  );

  const overlays = (
    <Suspense fallback={null}>
      {altSourceTrack && <AltSourceModal />}
      {infoTrack && <TrackInfoModal />}
      {isShortcutsOpen && <ShortcutsModal />}
      {spotifyFallbackPrompt && <SpotifyFallbackModal />}
      {developerMode && <DevPanel />}
    </Suspense>
  );

  if (layout === 'mobile') {
    return (
      <>
        <Suspense fallback={null}>
          <MobileShell>
            <div key={viewKey} className="asio-page-enter min-h-full">
              <CurrentPage view={view} />
            </div>
          </MobileShell>
        </Suspense>
        {overlays}
        {toast}
      </>
    );
  }

  const compact = layout === 'compact';

  return (
    <div className="flex h-[100dvh] w-screen flex-col overflow-hidden bg-asio-bg text-asio-text">
      {!isFullscreenOpen && <TitleBar />}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {isFullscreenOpen ? (
          <Suspense fallback={null}>
            <FullscreenPlayer />
          </Suspense>
        ) : (
          <>
            <Sidebar compact={compact} />
            <div className={`relative flex min-w-0 flex-1 ${compact ? 'mr-3' : 'mr-3 gap-2.5'}`}>
              <main ref={mainRef} className="min-w-0 flex-1 overflow-y-auto rounded-[14px] bg-asio-surface">
                <div key={viewKey} className="asio-page-enter min-h-full">
                  <Suspense fallback={null}>
                    <CurrentPage view={view} />
                  </Suspense>
                </div>
              </main>
              {isQueueOpen && (
                <Suspense fallback={null}>
                  <QueueDrawer overlay={compact} />
                </Suspense>
              )}
            </div>
          </>
        )}
      </div>

      <PlayerBar compact={compact} />
      <div className="h-3 shrink-0" />
      {overlays}
      {toast}
    </div>
  );
}
