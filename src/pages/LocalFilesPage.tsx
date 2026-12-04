import { t } from '../../electron/i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMenuKeyboard } from '../hooks/useMenuKeyboard';
import {
  ArrowsClockwise,
  CaretDown,
  Desktop,
  FileAudio,
  FolderOpen,
  FolderPlus,
  MagnifyingGlass,
  Play,
  Shuffle,
  UploadSimple,
  X
} from '@phosphor-icons/react';
import { TrackList } from '../components/TrackList';
import { getAsioBridge } from '../data/demoData';
import { useAppStore } from '../store/useAppStore';

export function LocalFilesPage() {
  const localTracks = useAppStore((s) => s.library.localTracks);
  const localFolders = useAppStore((s) => s.library.localFolders);
  const playQueue = useAppStore((s) => s.playQueue);
  const pickLocalFiles = useAppStore((s) => s.pickLocalFiles);
  const pickLocalFolder = useAppStore((s) => s.pickLocalFolder);
  const importLocalPaths = useAppStore((s) => s.importLocalPaths);
  const rescanLocalFolders = useAppStore((s) => s.rescanLocalFolders);
  const removeLocalFolder = useAppStore((s) => s.removeLocalFolder);
  const showToast = useAppStore((s) => s.showToast);

  const [menuOpen, setMenuOpen] = useState(false);
  const [filterQuery, setFilterQuery] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const onAddMenuKeyDown = useMenuKeyboard(menuOpen, menuRef);
  // Prevent menu from overflowing the right edge on narrow screens and scroll into view if clipped below.
  const fitAddMenu = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const overflow = el.getBoundingClientRect().right - (window.innerWidth - 12);
    if (overflow > 0) el.style.marginLeft = `${-overflow}px`;
    el.scrollIntoView({ block: 'nearest' });
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const filteredTracks = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return localTracks;
    return localTracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artists.some((a) => a.name.toLowerCase().includes(q)) ||
        (t.albumTitle?.toLowerCase().includes(q) ?? false) ||
        (t.localFormat?.toLowerCase().includes(q) ?? false)
    );
  }, [localTracks, filterQuery]);

  const minutes = Math.round(localTracks.reduce((sum, t) => sum + t.durationMs, 0) / 60000);

  const playShuffled = () => {
    if (filteredTracks.length === 0) return;
    void playQueue([...filteredTracks].sort(() => Math.random() - 0.5), 0);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length === 0) return;
    setBusy(true);
    try {
      const bridge = getAsioBridge();
      const paths = files
        .map((f) => bridge.local.getPathForDroppedFile(f))
        .filter((p): p is string => Boolean(p));
      if (paths.length > 0) {
        await importLocalPaths(paths);
      }
    } catch {
      showToast(t('Could not add music. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const runAction = async (fn: () => Promise<void>) => {
    setMenuOpen(false);
    setBusy(true);
    try {
      await fn();
    } catch {
      showToast(t('Could not add music. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDragging) setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={(e) => void handleDrop(e)}
      className="relative min-h-full w-full pb-12"
    >
      {isDragging && (
        <div className="pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-asio-accent bg-asio-bg/85 backdrop-blur-sm">
          <UploadSimple size={40} className="text-asio-accent" />
          <div className="mt-2 text-base font-semibold text-white">{t('Drop music files or folders here')}</div>
          <div className="mt-1 text-xs text-asio-muted">{t('MP3, FLAC, M4A, WAV, OGG, OPUS · Your files stay where they are')}</div>
        </div>
      )}

      <div className="flex flex-col gap-5 px-4 pb-6 pt-6 sm:flex-row sm:items-end sm:gap-6 sm:px-9 sm:pt-8">
        <div className="flex h-40 w-40 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-emerald-500/80 via-teal-700 to-slate-900 shadow-[0_16px_40px_rgba(0,0,0,0.45)] sm:h-[168px] sm:w-[168px]">
          <Desktop size={56} weight="duotone" className="text-white" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-asio-muted">{t('Local library')}</div>
          <h1 className="mt-2 truncate text-[28px] font-bold tracking-[-0.035em] text-asio-text sm:text-[34px]">
            {t('My Computer')}
          </h1>
          <p className="mt-1.5 max-w-[68ch] text-[13px] text-asio-muted">
            {t('Audio files on your computer play directly from their original location.')}
          </p>
          <p className="mt-1.5 text-[13px] tabular-nums text-asio-muted">
            {localTracks.length} {localTracks.length === 1 ? t('song') : t('songs')}
            {minutes > 0 ? t(' · {0} min', minutes) : ''}
            {localFolders.length > 0
              ? t(' · {0} {1}', localFolders.length, localFolders.length === 1 ? 'folder' : 'folders')
              : ''}
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={filteredTracks.length === 0}
              onClick={() => void playQueue(filteredTracks, 0)}
              className="flex h-10 items-center gap-2 rounded-full bg-asio-accent pl-4 pr-5 text-[13.5px] font-semibold text-asio-accent-ink transition hover:brightness-110 disabled:opacity-35"
            >
              <Play size={16} weight="fill" />
              {t('Play')}
            </button>
            <button
              type="button"
              disabled={filteredTracks.length === 0}
              onClick={playShuffled}
              aria-label={t('Shuffle')}
              title={t('Shuffle')}
              className="flex h-10 items-center gap-2 rounded-full bg-white/[0.08] px-4 text-[13.5px] font-medium text-asio-text transition-colors hover:bg-white/[0.13] disabled:opacity-35"
            >
              <Shuffle size={16} />
              <span className="hidden sm:inline">{t('Shuffle')}</span>
            </button>

            <div ref={menuRef} className="relative">
              <button
                type="button"
                disabled={busy}
                onClick={() => setMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                className="flex h-10 items-center gap-1.5 rounded-full bg-white/[0.08] pl-4 pr-3.5 text-[13.5px] font-medium text-asio-text transition-colors hover:bg-white/[0.13] disabled:opacity-40"
              >
                <FolderPlus size={16} />
                <span>{busy ? t('Scanning…') : t('Add music')}</span>
                <CaretDown size={13} className="text-asio-faint" />
              </button>

              {menuOpen && (
                <div
                  ref={fitAddMenu}
                  role="menu"
                  onKeyDown={onAddMenuKeyDown}
                  className="absolute left-0 top-full z-30 mt-2 w-56 rounded-xl bg-asio-popover p-1.5 shadow-2xl ring-1 ring-white/[0.08]"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void runAction(pickLocalFolder)}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] text-asio-text hover:bg-white/[0.07]"
                  >
                    <FolderOpen size={16} className="text-asio-muted" />
                    <div>
                      <div className="font-medium">{t('Add folder…')}</div>
                      <div className="text-[11px] text-asio-faint">{t('Scans subfolders as well')}</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void runAction(pickLocalFiles)}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] text-asio-text hover:bg-white/[0.07]"
                  >
                    <FileAudio size={16} className="text-asio-muted" />
                    <div>
                      <div className="font-medium">{t('Choose files…')}</div>
                      <div className="text-[11px] text-asio-faint">MP3, FLAC, M4A, WAV, OGG</div>
                    </div>
                  </button>
                  {localFolders.length > 0 && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void runAction(rescanLocalFolders)}
                      className="mt-1 flex w-full items-center gap-2.5 border-t border-white/[0.06] px-3 py-2 text-left text-[13px] text-asio-muted hover:bg-white/[0.07] hover:text-white"
                    >
                      <ArrowsClockwise size={15} />
                      {t('Rescan folders')}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Added folder chips + filter */}
      {(localFolders.length > 0 || localTracks.length > 5) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 px-4 sm:px-9">
          <div className="flex flex-wrap items-center gap-1.5">
            {localFolders.map((folder) => (
              <span
                key={folder.path}
                title={folder.path}
                className="flex items-center gap-1.5 rounded-full bg-white/[0.06] py-1 pl-3 pr-2 text-xs text-asio-muted"
              >
                <FolderOpen size={13} className="shrink-0 text-asio-faint" />
                <span className="max-w-[220px] truncate">{folder.path}</span>
                <span className="text-asio-faint">· {folder.trackCount}</span>
                <button
                  type="button"
                  onClick={() => void removeLocalFolder(folder.path)}
                  aria-label={t('Remove folder {0}', folder.path)}
                  title={t('Remove folder from list')}
                  className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full text-asio-faint hover:bg-white/15 hover:text-white"
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>

          {localTracks.length > 5 && (
            <label className="relative flex h-8 w-full items-center sm:w-60">
              <MagnifyingGlass size={14} className="pointer-events-none absolute left-3 text-asio-faint" />
              <input
                type="search"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder={t('Filter in My Computer')}
                className="h-8 w-full rounded-lg bg-asio-elevated pl-8 pr-3 text-xs text-asio-text placeholder-asio-faint outline-none focus:ring-1 focus:ring-white/40"
              />
            </label>
          )}
        </div>
      )}

      <div className="px-2 sm:px-7">
        {localTracks.length === 0 ? (
          <div className="mx-2 flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.1] bg-white/[0.02] px-6 py-14 text-center">
            <FileAudio size={36} className="text-asio-faint" />
            <div className="mt-3 text-base font-semibold text-asio-text">{t('Add music from your computer')}</div>
            <p className="mt-1 max-w-md text-[13px] text-asio-muted">
              {t('Choose a music folder or drag and drop audio files (FLAC, MP3, M4A, WAV, OGG) right here.')}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={() => void runAction(pickLocalFolder)}
                className="flex h-9 items-center gap-2 rounded-full bg-asio-accent px-4 text-[13px] font-semibold text-asio-accent-ink hover:brightness-110"
              >
                <FolderOpen size={15} />
                {t('Choose folder')}
              </button>
              <button
                type="button"
                onClick={() => void runAction(pickLocalFiles)}
                className="flex h-9 items-center gap-2 rounded-full bg-white/[0.08] px-4 text-[13px] font-medium text-asio-text hover:bg-white/[0.14]"
              >
                <FileAudio size={15} />
                {t('Add files')}
              </button>
            </div>
          </div>
        ) : filteredTracks.length === 0 ? (
          <div className="mx-2 rounded-xl bg-white/[0.03] py-12 text-center text-sm text-asio-muted">
            {t('No songs matching &ldquo;')}{filterQuery}&rdquo;.
          </div>
        ) : (
          <TrackList tracks={filteredTracks} isLocalLibrary />
        )}
      </div>
    </div>
  );
}
