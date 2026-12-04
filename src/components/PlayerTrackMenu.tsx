import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  CaretRight,
  Disc,
  Heart,
  Info,
  Link as LinkIcon,
  MagnifyingGlass,
  MicrophoneStage,
  Moon,
  Plus,
  Queue
} from '@phosphor-icons/react';
import { t } from '../../electron/i18n';
import { useMenuKeyboard } from '../hooks/useMenuKeyboard';
import { useAppStore } from '../store/useAppStore';
import type { Track } from '../types/asio';

const ITEM = 'flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] text-asio-text hover:bg-white/[0.07]';
const SHEET = 'rounded-xl bg-asio-popover p-1.5 shadow-2xl ring-1 ring-white/[0.1]';

function shareLink(track: Track): string | null {
  if (track.spotifyId) return `https://open.spotify.com/track/${track.spotifyId}`;
  if (track.ytVideoId) return `https://music.youtube.com/watch?v=${track.ytVideoId}`;
  return null;
}

/** Right-click menu of the current song in the player bar. */
export function PlayerTrackMenu({ track, x, y, onClose }: { track: Track; x: number; y: number; onClose: () => void }) {
  const library = useAppStore((s) => s.library);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const addToPlaylist = useAppStore((s) => s.addToPlaylist);
  const addToQueue = useAppStore((s) => s.addToQueue);
  const openPlaylistDialog = useAppStore((s) => s.openPlaylistDialog);
  const openArtist = useAppStore((s) => s.openArtist);
  const openAlbum = useAppStore((s) => s.openAlbum);
  const openTrackInfo = useAppStore((s) => s.openTrackInfo);
  const setSleepMinutes = useAppStore((s) => s.setSleepTimerMinutes);
  const setSleepEndOfTrack = useAppStore((s) => s.setSleepTimerEndOfTrack);
  const showToast = useAppStore((s) => s.showToast);
  const [sub, setSub] = useState<'playlist' | 'sleep' | null>(null);
  const [query, setQuery] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const onMenuKeyDown = useMenuKeyboard(true, menu);

  const isFavorite = library.favorites.some((f) => f.canonicalId === track.canonicalId);
  const needle = query.trim().toLocaleLowerCase('tr');
  const playlists = library.playlists.filter(
    (p) => p.source !== 'YOUTUBE_MUSIC' && p.canAddTracks !== false && p.title.toLocaleLowerCase('tr').includes(needle)
  );
  const link = shareLink(track);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    el.style.left = `${Math.max(8, Math.min(x, window.innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(y - el.offsetHeight, window.innerHeight - el.offsetHeight - 8))}px`;
  });

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) onClose();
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
  const item = (icon: ReactNode, label: string, action: () => unknown) => (
    <button type="button" role="menuitem" className={ITEM} onClick={run(action)} onPointerEnter={() => setSub(null)}>
      {icon}
      <span className="flex-1 truncate">{label}</span>
    </button>
  );
  const parent = (id: 'playlist' | 'sleep', icon: ReactNode, label: string) => (
    <button
      type="button"
      role="menuitem"
      aria-haspopup="menu"
      aria-expanded={sub === id}
      className={`${ITEM} ${sub === id ? 'bg-white/[0.07]' : ''}`}
      onClick={() => setSub(id)}
      onPointerEnter={() => setSub(id)}
    >
      {icon}
      <span className="flex-1 truncate">{label}</span>
      <CaretRight size={12} className="text-asio-faint" />
    </button>
  );

  // Portaled to body: the player bar's animated containers would offset fixed positioning.
  return createPortal(
    <div ref={root} className="fixed z-50 flex items-end gap-1.5" onContextMenu={(e) => e.preventDefault()}>
      <div ref={menu} role="menu" aria-label={t('Song menu')} onKeyDown={onMenuKeyDown} className={`w-60 ${SHEET}`}>
        {parent('playlist', <Plus size={15} />, t('Add to playlist'))}
        {item(
          <Heart size={15} weight={isFavorite ? 'fill' : 'regular'} />,
          isFavorite ? t('Remove from Liked Songs') : t('Add to Liked Songs'),
          () => toggleFavorite(track)
        )}
        {item(<Queue size={15} />, t('Add to queue'), () => addToQueue(track))}
        {parent('sleep', <Moon size={15} />, t('Sleep timer'))}
        <div className="my-1 h-px bg-white/[0.06]" />
        {track.artists[0] && item(<MicrophoneStage size={15} />, t('Go to artist'), () => openArtist(track.artists[0]))}
        {(track.spotifyAlbumId || track.albumTitle) && item(<Disc size={15} />, t('Go to album'), () => openAlbum(track))}
        {item(<Info size={15} />, t('Song details'), () => openTrackInfo(track))}
        {link &&
          item(<LinkIcon size={15} />, t('Copy link'), async () => {
            await navigator.clipboard.writeText(link);
            showToast(t('Link copied'));
          })}
      </div>

      {sub === 'playlist' && (
        <div role="menu" className={`w-60 ${SHEET}`}>
          <label className="flex items-center gap-2 rounded-lg bg-asio-surface px-2.5">
            <MagnifyingGlass size={13} className="text-asio-faint" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('Search playlists…')}
              aria-label={t('Search playlists')}
              className="h-8 min-w-0 flex-1 bg-transparent text-xs text-asio-text placeholder-asio-faint outline-none"
            />
          </label>
          <button type="button" role="menuitem" className={ITEM} onClick={run(() => openPlaylistDialog({ mode: 'create', track }))}>
            <Plus size={14} />
            {t('Create new playlist…')}
          </button>
          <div className="my-1 h-px bg-white/[0.06]" />
          <div className="max-h-56 overflow-y-auto">
            {playlists.map((p) => (
              <button key={p.id} type="button" role="menuitem" className={ITEM} onClick={run(() => addToPlaylist(p.id, track))}>
                <span className="truncate">{p.title}</span>
              </button>
            ))}
            {!playlists.length && <p className="px-2.5 py-1.5 text-xs text-asio-muted">{t('No matching playlists.')}</p>}
          </div>
        </div>
      )}

      {sub === 'sleep' && (
        <div role="menu" className={`w-48 ${SHEET}`}>
          {[15, 30, 45, 60].map((minutes) => (
            <button key={minutes} type="button" role="menuitem" className={ITEM} onClick={run(() => setSleepMinutes(minutes))}>
              {minutes} {t('minutes')}
            </button>
          ))}
          <button type="button" role="menuitem" className={ITEM} onClick={run(() => setSleepEndOfTrack(true))}>
            {t('End of this song')}
          </button>
          <button
            type="button"
            role="menuitem"
            className={ITEM}
            onClick={run(() => {
              setSleepEndOfTrack(false);
              setSleepMinutes(null);
            })}
          >
            {t('Off')}
          </button>
        </div>
      )}
    </div>,
    document.body
  );
}
