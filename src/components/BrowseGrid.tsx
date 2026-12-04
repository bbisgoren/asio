import { useEffect, useState } from 'react';
import { ArrowLeft, Plus, X } from '@phosphor-icons/react';
import { t } from '../../electron/i18n';
import { getAsioBridge } from '../data/demoData';
import { interleaveSources } from '../lib/recommendations';
import { useAppStore } from '../store/useAppStore';
import type { SearchFilter, Track } from '../types/asio';
import { TrackList } from './TrackList';

interface Category {
  label: string;
  query: string;
}

const CATEGORIES: Category[] = [
  { label: 'Turkish pop', query: 'türkçe pop' },
  { label: 'New releases', query: 'new music' },
  { label: 'Popular', query: 'top hits' },
  { label: 'Pop', query: 'pop' },
  { label: 'Rock', query: 'rock' },
  { label: 'Hip hop', query: 'hip hop' },
  { label: 'Turkish rap', query: 'türkçe rap' },
  { label: 'Electronic', query: 'electronic dance' },
  { label: 'Jazz', query: 'jazz' },
  { label: 'Blues', query: 'blues' },
  { label: 'Classical', query: 'classical' },
  { label: 'Acoustic', query: 'acoustic' },
  { label: 'Metal', query: 'metal' },
  { label: 'Indie', query: 'indie' },
  { label: 'Focus', query: 'focus music' },
  { label: 'Workout', query: 'workout' },
  { label: 'Chill', query: 'chill' },
  { label: 'Sleep', query: 'sleep music' }
];

/** A stable hue per name, so each tile keeps its colour. */
function hue(name: string): number {
  let value = 0;
  for (const char of name) value = (value * 31 + char.codePointAt(0)!) % 360;
  return value;
}

/** Five equalizer bars in the corner, shaped by the name: ASIO's mark instead of cover art. */
function Bars({ seed }: { seed: number }) {
  return (
    <span aria-hidden="true" className="absolute bottom-0 right-3 flex h-3/4 items-end gap-1 opacity-35">
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} className="w-2 rounded-t-full bg-white" style={{ height: `${30 + ((seed * (i + 3)) % 70)}%` }} />
      ))}
    </span>
  );
}

function Tile({ label, onOpen, onRemove }: { label: string; onOpen: () => void; onRemove?: () => void }) {
  const h = hue(label);
  return (
    <div className="group relative">
      <button
        type="button"
        onClick={onOpen}
        style={{ background: `hsl(${h} 45% 32%)` }}
        className="relative block h-24 w-full overflow-hidden rounded-2xl px-4 py-3 text-left text-[15px] font-semibold text-white transition hover:brightness-110"
      >
        <span className="relative z-10 line-clamp-2">{label}</span>
        <Bars seed={h + 17} />
      </button>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={t('Remove {0}', label)}
          title={t('Remove {0}', label)}
          className="absolute right-2 top-2 z-10 rounded-full bg-black/40 p-1 text-white opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
        >
          <X size={12} />
        </button>
      )}
    </div>
  );
}

/** Category tiles; a tile lists matches from Spotify and YouTube Music together. */
export function BrowseGrid({ filter }: { filter: SearchFilter }) {
  const genres = useAppStore((s) => s.settings.discoverGenres);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const [open, setOpen] = useState<Category | null>(null);
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setTracks(null);
    getAsioBridge()
      .search.unified(open.query, filter)
      .then((found) => !cancelled && setTracks(interleaveSources(found).slice(0, 40)))
      .catch(() => !cancelled && setTracks([]));
    return () => {
      cancelled = true;
    };
  }, [open, filter]);

  const add = () => {
    const name = draft.trim();
    if (name && !genres.some((g) => g.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      void updateSettings({ discoverGenres: [...genres, name] });
    }
    setDraft('');
  };

  if (open) {
    return (
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setOpen(null)}
            aria-label={t('Back')}
            title={t('Back')}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.08] text-asio-text hover:bg-white/[0.14]"
          >
            <ArrowLeft size={15} />
          </button>
          <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-asio-text">{open.label}</h2>
        </div>
        {tracks === null ? (
          <p className="text-[13px] text-asio-muted">{t('Loading…')}</p>
        ) : tracks.length ? (
          <TrackList tracks={tracks} stickyTopClass="top-[60px]" />
        ) : (
          <p className="text-[13px] text-asio-muted">{t('No recommendations for this source right now.')}</p>
        )}
      </section>
    );
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-asio-text">{t('Browse')}</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
          className="flex items-center gap-1"
        >
          <input
            value={draft}
            maxLength={40}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={t('Add a genre')}
            aria-label={t('Add a genre')}
            className="h-8 w-40 rounded-full bg-asio-elevated px-3.5 text-[13px] text-asio-text placeholder-asio-faint outline-none focus:ring-2 focus:ring-white/50"
          />
          <button type="submit" aria-label={t('Add')} title={t('Add')} className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.08] text-asio-text hover:bg-white/[0.14]">
            <Plus size={14} />
          </button>
        </form>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3">
        {genres.map((genre) => (
          <Tile
            key={`own-${genre}`}
            label={genre}
            onOpen={() => setOpen({ label: genre, query: genre })}
            onRemove={() => void updateSettings({ discoverGenres: genres.filter((g) => g !== genre) })}
          />
        ))}
        {CATEGORIES.map((c) => (
          <Tile key={c.query} label={t(c.label)} onOpen={() => setOpen({ label: t(c.label), query: c.query })} />
        ))}
      </div>
    </section>
  );
}
