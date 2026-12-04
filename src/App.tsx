import { routeAudioOutput } from '../electron/audioOutput';
import { MiniPlayer } from './components/MiniPlayer';
import { lazy, Suspense, useEffect, useRef } from 'react';
import { PlayerBar } from './components/PlayerBar';
import { Sidebar } from './components/Sidebar';
import { TitleBar } from './components/TitleBar';
import { useAppearance } from './hooks/useAppearance';
import { useLayoutMode } from './hooks/useLayoutMode';
import { HomePage } from './pages/HomePage';
import { useAppStore } from './store/useAppStore';
import type { AppView } from './types/asio';

import { PageBoundary, PageLoading } from './components/PageBoundary';
const PlaylistDialog = lazy(() => import('./components/PlaylistDialog').then((m) => ({ default: m.PlaylistDialog })));
const SearchPage = lazy(() => import('./pages/SearchPage').then((m) => ({ default: m.SearchPage })));
const PlaylistPage = lazy(() => import('./pages/PlaylistPage').then((m) => ({ default: m.PlaylistPage })));
const LocalFilesPage = lazy(() =>
  import('./pages/LocalFilesPage').then((m) => ({ default: m.LocalFilesPage }))
);
const AccountsPage = lazy(() => import('./pages/AccountsPage').then((m) => ({ default: m.AccountsPage })));
const LibraryPage = lazy(() => import('./pages/LibraryPage').then((m) => ({ default: m.LibraryPage })));
const ArtistPage = lazy(() => import('./pages/ArtistPage').then((m) => ({ default: m.ArtistPage })));
const AlbumPage = lazy(() => import('./pages/AlbumPage').then((m) => ({ default: m.AlbumPage })));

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
    case 'artist':
      return <ArtistPage artistId={view.artistId} />;
    case 'album':
      return <AlbumPage albumId={view.albumId} />;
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
  const audioOutput = useAppStore((s) => s.settings.audioOutput);
  useEffect(() => routeAudioOutput(audioOutput), [audioOutput]);
  const isMini = useAppStore((s) => s.isMini);
  useAppearance();
  const isPlaylistDialogOpen = useAppStore((s) => s.playlistDialog !== null);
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

  // Scroll content to the top when navigating to a new view.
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

      // Ctrl+Shift+G → Developer options, Ctrl+Shift+D → Demo (in developer mode)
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

      // When an interactive element is focused, let Space trigger its own action.
      if (e.code === 'Space' && !isInput && !target?.closest?.(SPACE_TARGETS)) {
        e.preventDefault();
        togglePlayPause();
        return;
      }

      if (!isInput) {
        const store = useAppStore.getState();
        if (e.altKey && !e.ctrlKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
          e.preventDefault();
          if (e.key === 'ArrowLeft') store.goBack();
          else store.goForward();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
          e.preventDefault();
          store.setVolume(store.volume + (e.key === 'ArrowUp' ? 0.05 : -0.05));
          return;
        }
        // Arrow keys seek only when focus is idle; menus, sliders, and lists keep their own behavior
        if (
          !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey &&
          (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
          !target?.closest?.(SPACE_TARGETS)
        ) {
          e.preventDefault();
          store.seekTo(store.currentTimeMs + (e.key === 'ArrowRight' ? 5000 : -5000));
          return;
        }
        if (!e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
          const action = {
            s: store.toggleShuffle,
            r: store.cycleRepeat,
            f: () => (store.isFullscreenOpen ? store.closeFullscreen() : store.openFullscreen('artwork')),
            l: () => store.openFullscreen('lyrics'),
            q: () => store.toggleQueue()
          }[e.key.toLowerCase()];
          if (action) {
            e.preventDefault();
            action();
            return;
          }
        }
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
    // Mouse side buttons for back/forward
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) useAppStore.getState().goBack();
      if (e.button === 4) useAppStore.getState().goForward();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [togglePlayPause, toggleDemoMode, toggleDeveloperMode, toggleShortcutsModal, toggleMute, skipNext, skipPrevious]);

  const viewKey =
    view.type === 'playlist'
      ? `playlist:${view.playlistId}`
      : view.type === 'artist'
        ? `artist:${view.artistId}`
        : view.type === 'album'
          ? `album:${view.albumId}`
          : view.type;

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
      {isPlaylistDialogOpen && <PlaylistDialog />}
      {developerMode && <DevPanel />}
    </Suspense>
  );

  if (isMini) {
    return (
      <>
        <MiniPlayer />
        {overlays}
        {toast}
      </>
    );
  }

  if (layout === 'mobile') {
    return (
      <>
        <Suspense fallback={null}>
          <MobileShell>
            <div key={viewKey} className="asio-page-enter min-h-full">
              <PageBoundary>
                <Suspense fallback={<PageLoading />}>
                  <CurrentPage view={view} />
                </Suspense>
              </PageBoundary>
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
                  <PageBoundary>
                    <Suspense fallback={<PageLoading />}>
                      <CurrentPage view={view} />
                    </Suspense>
                  </PageBoundary>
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
