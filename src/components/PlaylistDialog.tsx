import { t } from '../../electron/i18n';
import { useEffect, useRef, useState } from 'react';
import { PushPin, X } from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore';
import { PLAYLIST_COLORS, playlistArtwork } from '../lib/playlist';
import type { PlaylistTarget } from '../types/asio';

const COVER_SIZE = 300;

/** Resizes the chosen image to a small square so the library file stays compact. */
async function readCover(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = COVER_SIZE;
  canvas.height = COVER_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, COVER_SIZE, COVER_SIZE);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.82);
}

export function PlaylistDialog() {
  const dialog = useAppStore((s) => s.playlistDialog);
  const close = useAppStore((s) => s.closePlaylistDialog);
  const library = useAppStore((s) => s.library);
  const spotifyConnected = useAppStore((s) => s.spotifyAuth.isConnected);
  const appleConnected = useAppStore((s) => s.appleAuth.isConnected);
  const createPlaylist = useAppStore((s) => s.createPlaylist);
  const addToPlaylist = useAppStore((s) => s.addToPlaylist);
  const updatePlaylist = useAppStore((s) => s.updatePlaylist);

  const playlist = dialog?.mode === 'edit' ? library.playlists.find((p) => p.id === dialog.playlistId) : undefined;
  const isEdit = dialog?.mode === 'edit';
  // Title and description can only change on ASIO playlists; cover, color, and pin are local overrides on remote playlists
  const canRename = !isEdit || playlist?.source === 'LOCAL';

  const [title, setTitle] = useState(playlist?.title ?? '');
  const [description, setDescription] = useState(playlist?.description ?? '');
  const [color, setColor] = useState(playlist?.color ?? '');
  const [cover, setCover] = useState(playlist?.customArtworkUrl ?? '');
  const [pinned, setPinned] = useState(Boolean(playlist?.pinned));
  const [target, setTarget] = useState<PlaylistTarget>('ASIO');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  if (!dialog) return null;

  const targets: Array<{ id: PlaylistTarget; label: string; hint: string; disabled?: boolean }> = [
    { id: 'ASIO', label: t('ASIO playlist'), hint: t('Holds songs from Spotify, YouTube Music, and your computer together.') },
    {
      id: 'SPOTIFY',
      label: 'Spotify',
      hint: spotifyConnected ? t('Also created in your Spotify account.') : t('Connect your Spotify account first.'),
      disabled: !spotifyConnected
    },
    {
      id: 'APPLE_MUSIC',
      label: 'Apple Music',
      hint: appleConnected ? t('Also created in your Apple Music account.') : t('Connect your Apple Music account first.'),
      disabled: !appleConnected
    },
    { id: 'YOUTUBE_MUSIC', label: 'YouTube Music', hint: t('Writing to YouTube Music is not supported yet.'), disabled: true }
  ];

  const submit = async () => {
    const trimmed = title.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const personal = { color: color || undefined, customArtworkUrl: cover || undefined, pinned };
      if (isEdit && playlist) {
        await updatePlaylist(playlist.id, {
          ...personal,
          ...(canRename ? { title: trimmed, description: description.trim() } : {})
        });
      } else {
        const created = await createPlaylist(trimmed, { description: description.trim(), target, ...personal });
        if (created && dialog?.mode === 'create' && dialog.track) await addToPlaylist(created.id, dialog.track);
      }
      close();
    } catch {
      setError(t('Could not save. Try again.'));
      setBusy(false);
    }
  };

  const preview = cover || (playlist ? playlistArtwork(playlist) : undefined);
  const field =
    'w-full rounded-lg bg-white/[0.06] px-3 py-2 text-[13px] text-asio-text placeholder-asio-faint outline-none focus:ring-2 focus:ring-asio-accent disabled:opacity-50';

  return (
    <div className="asio-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4" onMouseDown={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEdit ? t('Customize playlist') : t('New playlist')}
        onMouseDown={(e) => e.stopPropagation()}
        className="asio-modal-enter max-h-full w-[460px] max-w-full overflow-y-auto rounded-2xl bg-asio-popover p-5 shadow-2xl ring-1 ring-white/10"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-[17px] font-bold text-asio-text">{isEdit ? t('Customize playlist') : t('New playlist')}</h2>
          <button type="button" aria-label={t('Close')} onClick={close} className="rounded-full p-1.5 text-asio-muted hover:text-white">
            <X size={16} />
          </button>
        </div>

        <div className="mt-4 flex gap-4">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            aria-label={t('Choose cover image')}
            style={!preview && color ? { backgroundColor: color } : undefined}
            className="relative h-28 w-28 shrink-0 overflow-hidden rounded-xl bg-white/[0.06] text-[11.5px] text-asio-muted"
          >
            {preview ? <img src={preview} alt="" className="h-full w-full object-cover" /> : t('Choose cover')}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) readCover(file).then(setCover, () => setError(t('Could not read image.')));
            }}
          />
          <div className="min-w-0 flex-1 space-y-2">
            <input
              autoFocus
              value={title}
              disabled={!canRename}
              maxLength={100}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void submit()}
              placeholder={t('Playlist name')}
              className={field}
            />
            <textarea
              value={description}
              disabled={!canRename}
              maxLength={300}
              rows={2}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('Description (optional)')}
              className={`${field} resize-none`}
            />
          </div>
        </div>
        {cover && (
          <button type="button" onClick={() => setCover('')} className="mt-1.5 text-[12px] text-asio-muted underline">
            {t('Remove cover')}
          </button>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div role="radiogroup" aria-label={t('Playlist color')} className="flex gap-2">
            {PLAYLIST_COLORS.map((c) => (
              <button
                key={c.value || 'none'}
                type="button"
                role="radio"
                aria-checked={color === c.value}
                aria-label={c.label}
                title={c.label}
                onClick={() => setColor(c.value)}
                style={c.value ? { backgroundColor: c.value } : undefined}
                className={`h-6 w-6 rounded-full ${c.value ? '' : 'bg-white/[0.12]'} ${
                  color === c.value ? 'ring-2 ring-asio-text ring-offset-2 ring-offset-asio-popover' : ''
                }`}
              />
            ))}
          </div>
          <button
            type="button"
            aria-pressed={pinned}
            onClick={() => setPinned((v) => !v)}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium ${
              pinned ? 'bg-asio-accent text-asio-accent-ink' : 'bg-white/[0.08] text-asio-text'
            }`}
          >
            <PushPin size={13} weight={pinned ? 'fill' : 'regular'} />
            {pinned ? t('Pinned') : t('Pin to top')}
          </button>
        </div>

        {!isEdit && (
          <fieldset className="mt-4">
            <legend className="mb-1.5 text-[12px] font-semibold text-asio-muted">{t('Where should it be created?')}</legend>
            <div role="radiogroup" aria-label={t('Where to create')} className="space-y-1.5">
              {targets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={target === t.id}
                  aria-label={t.label}
                  disabled={t.disabled}
                  onClick={() => setTarget(t.id)}
                  className={`block w-full rounded-lg px-3 py-2 text-left ring-1 disabled:opacity-45 ${
                    target === t.id ? 'bg-white/[0.08] ring-asio-accent' : 'ring-white/[0.08] hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="block text-[13px] font-medium text-asio-text">{t.label}</span>
                  <span className="block text-[11.5px] text-asio-faint">{t.hint}</span>
                </button>
              ))}
            </div>
          </fieldset>
        )}

        {error && (
          <p role="alert" className="mt-3 text-[12.5px] text-amber-300">
            {error}
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={close} className="rounded-full px-4 py-2 text-[13px] text-asio-muted hover:text-white">
            {t('Cancel')}
          </button>
          <button
            type="button"
            disabled={!title.trim() || busy}
            onClick={() => void submit()}
            className="rounded-full bg-asio-accent px-5 py-2 text-[13px] font-semibold text-asio-accent-ink disabled:opacity-40"
          >
            {isEdit ? t('Save') : t('Create')}
          </button>
        </div>
      </div>
    </div>
  );
}
