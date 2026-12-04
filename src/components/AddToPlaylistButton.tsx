import { useEffect, useRef, useState } from 'react';
import { Plus, PlusCircle } from '@phosphor-icons/react';
import { t } from '../../electron/i18n';
import { useMenuKeyboard } from '../hooks/useMenuKeyboard';
import { useAppStore } from '../store/useAppStore';
import type { Track } from '../types/asio';

const ITEM = 'flex min-h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-[12.5px] text-asio-text hover:bg-white/[0.08]';

export function AddToPlaylistButton({ track, alignRight = false }: { track: Track; alignRight?: boolean }) {
  const playlists = useAppStore((s) => s.library.playlists);
  const addToPlaylist = useAppStore((s) => s.addToPlaylist);
  const openPlaylistDialog = useAppStore((s) => s.openPlaylistDialog);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const onMenuKeyDown = useMenuKeyboard(open, menu);
  const writable = playlists.filter((p) => p.source !== 'YOUTUBE_MUSIC' && p.canAddTracks !== false);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative -ml-2 flex shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t('Add to playlist')}
        aria-label={t('Add to playlist')}
        className="asio-press p-1.5 text-asio-muted hover:text-white"
      >
        <PlusCircle size={18} />
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          onKeyDown={onMenuKeyDown}
          className={`asio-popover-enter absolute bottom-full z-40 mb-3 w-56 rounded-xl bg-asio-popover p-1.5 shadow-2xl ring-1 ring-white/[0.08] ${alignRight ? 'right-0' : 'left-0'}`}
        >
          <button
            type="button"
            role="menuitem"
            className={ITEM}
            onClick={() => {
              setOpen(false);
              openPlaylistDialog({ mode: 'create', track });
            }}
          >
            <Plus size={13} aria-hidden="true" />
            {t('Create new playlist…')}
          </button>
          <div className="max-h-56 overflow-y-auto">
            {writable.map((p) => (
              <button
                key={p.id}
                type="button"
                role="menuitem"
                className={ITEM}
                onClick={() => {
                  setOpen(false);
                  void addToPlaylist(p.id, track);
                }}
              >
                <span className="truncate">{p.title}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
