import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PaintBrush, Play, PushPin, PushPinSlash, Shuffle, Trash } from '@phosphor-icons/react';
import { t } from '../../electron/i18n';
import { useMenuKeyboard } from '../hooks/useMenuKeyboard';
import { useAppStore } from '../store/useAppStore';
import type { Playlist } from '../types/asio';

const ITEM =
  'flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] text-asio-text hover:bg-white/[0.07] disabled:opacity-35';

export function PlaylistContextMenu({
  playlist,
  x,
  y,
  onClose
}: {
  playlist: Playlist;
  x: number;
  y: number;
  onClose: () => void;
}) {
  const playQueue = useAppStore((s) => s.playQueue);
  const openPlaylistDialog = useAppStore((s) => s.openPlaylistDialog);
  const updatePlaylist = useAppStore((s) => s.updatePlaylist);
  const deletePlaylist = useAppStore((s) => s.deletePlaylist);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const onMenuKeyDown = useMenuKeyboard(true, menu);

  useLayoutEffect(() => {
    const el = menu.current;
    if (!el) return;
    el.style.left = `${Math.max(8, Math.min(x, window.innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(y, window.innerHeight - el.offsetHeight - 8))}px`;
  }, [x, y]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!menu.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  const run = (action: () => unknown) => () => {
    onClose();
    void action();
  };
  const empty = playlist.tracks.length === 0;

  return (
    <div
      ref={menu}
      role="menu"
      aria-label={playlist.title}
      onKeyDown={onMenuKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-50 w-52 rounded-xl bg-asio-popover p-1.5 shadow-2xl ring-1 ring-white/[0.08]"
    >
      <button type="button" role="menuitem" disabled={empty} className={ITEM} onClick={run(() => playQueue(playlist.tracks, 0))}>
        <Play size={15} aria-hidden="true" />
        {t('Play')}
      </button>
      <button
        type="button"
        role="menuitem"
        disabled={empty}
        className={ITEM}
        onClick={run(() => playQueue([...playlist.tracks].sort(() => Math.random() - 0.5), 0))}
      >
        <Shuffle size={15} aria-hidden="true" />
        {t('Shuffle')}
      </button>
      <button type="button" role="menuitem" className={ITEM} onClick={run(() => openPlaylistDialog({ mode: 'edit', playlistId: playlist.id }))}>
        <PaintBrush size={15} aria-hidden="true" />
        {t('Customize')}
      </button>
      <button type="button" role="menuitem" className={ITEM} onClick={run(() => updatePlaylist(playlist.id, { pinned: !playlist.pinned }))}>
        {playlist.pinned ? <PushPinSlash size={15} aria-hidden="true" /> : <PushPin size={15} aria-hidden="true" />}
        {playlist.pinned ? t('Unpin') : t('Pin to top')}
      </button>
      {playlist.source === 'LOCAL' && (
        <button
          type="button"
          role="menuitem"
          className={ITEM}
          onClick={confirmDelete ? run(() => deletePlaylist(playlist.id)) : () => setConfirmDelete(true)}
        >
          <Trash size={15} aria-hidden="true" />
          {confirmDelete ? t('Delete?') : t('Delete')}
        </button>
      )}
    </div>
  );
}
