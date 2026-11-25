import { useEffect, useRef } from 'react';
import { AltSourceModal } from './components/AltSourceModal';
import { DevPanel } from './components/DevPanel';
import { FullscreenPlayer } from './components/FullscreenPlayer';
import { MobileShell } from './components/MobileShell';
import { PlayerBar } from './components/PlayerBar';
import { QueueDrawer } from './components/QueueDrawer';
import { ShortcutsModal } from './components/ShortcutsModal';
import { Sidebar } from './components/Sidebar';
import { TitleBar } from './components/TitleBar';
import { TrackInfoModal } from './components/TrackInfoModal';
import { useLayoutMode } from './hooks/useLayoutMode';
import { AccountsPage } from './pages/AccountsPage';
import { HomePage } from './pages/HomePage';
import { LibraryPage } from './pages/LibraryPage';
import { LocalFilesPage } from './pages/LocalFilesPage';
import { PlaylistPage } from './pages/PlaylistPage';
import { SearchPage } from './pages/SearchPage';
import { ShiftPage } from './pages/ShiftPage';
import { useAppStore } from './store/useAppStore';
import type { AppView } from './types/asio';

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
    case 'shift':
      return <ShiftPage />;
    case 'accounts':
      return <AccountsPage />;
    case 'library':
      return <LibraryPage />;
  }
}

export function App() {
  const init = useAppStore((s) => s.init);
  const view = useAppStore((s) => s.view);
  const isFullscreenOpen = useAppStore((s) => s.isFullscreenOpen);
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
      const isInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;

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

      if (e.code === 'Space' && !isInput) {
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

  if (layout === 'mobile') {
    return (
      <>
        <MobileShell>
          <div key={viewKey} className="asio-page-enter min-h-full">
            <CurrentPage view={view} />
          </div>
        </MobileShell>
        <AltSourceModal />
        <TrackInfoModal />
        <ShortcutsModal />
        <DevPanel />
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
          <FullscreenPlayer />
        ) : (
          <>
            <Sidebar compact={compact} />
            <div className={`relative flex min-w-0 flex-1 ${compact ? 'mr-3' : 'mr-3 gap-2.5'}`}>
              <main ref={mainRef} className="min-w-0 flex-1 overflow-y-auto rounded-[14px] bg-asio-surface">
                <div key={viewKey} className="asio-page-enter min-h-full">
                  <CurrentPage view={view} />
                </div>
              </main>
              <QueueDrawer overlay={compact} />
            </div>
          </>
        )}
      </div>

      <PlayerBar compact={compact} />
      <div className="h-3 shrink-0" />
      <AltSourceModal />
      <TrackInfoModal />
      <ShortcutsModal />
      <DevPanel />
      {toast}
    </div>
  );
}
