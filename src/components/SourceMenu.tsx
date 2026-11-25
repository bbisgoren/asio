import { useEffect, useRef, useState } from 'react';
import { ArrowsClockwise, CaretDown } from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore';

const QUALITY_KBPS: Record<string, string> = {
  low: '64 kbps',
  medium: '128 kbps',
  high: '160 kbps',
  best: 'en yüksek kalite'
};

interface SourceMenuProps {
  /** Dar alanlarda codec etiketini gizle. */
  hideCodec?: boolean;
  /** Menünün açılacağı yön. */
  placement?: 'up' | 'down';
}

/** Oynatıcıdaki ses kaynağı anahtarı: "● YT Music Opus ▾" + sağlayıcı menüsü. */
export function SourceMenu({ hideCodec = false, placement = 'up' }: SourceMenuProps) {
  const currentTrack = useAppStore((s) => s.currentTrack);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const openAltSourceModal = useAppStore((s) => s.openAltSourceModal);

  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const codec = settings.preferredAudioCodec === 'aac' ? 'AAC' : 'Opus';
  const isDemo = settings.demoMode;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title="Ses kaynağı"
        className={`flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg pl-2.5 pr-1.5 text-xs font-medium text-asio-text ring-1 ring-inset ring-white/[0.08] transition-colors ${
          open ? 'bg-white/[0.13]' : 'bg-white/[0.07] hover:bg-white/[0.11]'
        }`}
      >
        <span className={`h-[7px] w-[7px] rounded-full ${isDemo ? 'bg-amber-400' : 'bg-[#ff4e45]'}`} />
        <span>{isDemo ? 'Demo' : 'YT Music'}</span>
        {!hideCodec && !isDemo && <span className="text-[11px] font-normal text-asio-faint">{codec}</span>}
        <CaretDown size={11} className="text-asio-faint" />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Ses kaynağı"
          className={`absolute right-0 z-40 w-[352px] max-w-[calc(100vw-24px)] rounded-[14px] bg-asio-popover p-2 shadow-2xl ring-1 ring-white/[0.08] ${
            placement === 'up' ? 'bottom-full mb-3' : 'top-full mt-3'
          }`}
        >
          <div className="flex items-baseline justify-between px-2.5 pb-2.5 pt-2">
            <b className="text-[13px] font-semibold text-asio-text">Ses kaynağı</b>
            {currentTrack && <span className="truncate pl-3 text-[11.5px] text-asio-faint">{currentTrack.title}</span>}
          </div>

          <ProviderRow
            dot="bg-[#ff4e45]"
            title={isDemo ? 'Demo ses (sessiz)' : 'YouTube Music'}
            subtitle={isDemo ? 'Örnek kitaplık · gerçek şarkı çalınmaz' : `${codec} · ${QUALITY_KBPS[settings.audioQuality] ?? ''}`}
            selected
          />
          <ProviderRow dot="bg-lime-400" title="Yerel dosya" subtitle="Bilgisayarındaki dosyadan çal" badge="Yakında" disabled />
          <ProviderRow dot="bg-[#1ed760]" title="Spotify" subtitle="Yalnızca kitaplık ve meta veri" badge="Yakında" disabled />
          <ProviderRow dot="bg-[#fa586a]" title="Apple Music" subtitle="Yalnızca kitaplık ve meta veri" badge="Yakında" disabled />

          {currentTrack?.spotifyId && !isDemo && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openAltSourceModal(currentTrack);
              }}
              className="mt-1 flex w-full items-center gap-2 rounded-[10px] px-2.5 py-2 text-left text-[12.5px] text-asio-muted transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              <ArrowsClockwise size={14} />
              Yanlış şarkı mı çalıyor? Farklı sürüm seç…
            </button>
          )}

          <div className="mt-1.5 flex items-center gap-2.5 border-t border-white/[0.06] px-2.5 pb-1.5 pt-2.5">
            <div className="min-w-0">
              <div className="text-[12.5px] font-medium text-asio-text">Otomatik seç</div>
              <div className="text-[11.5px] text-asio-faint">Sıra: Yerel → YouTube Music</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.autoSourceSelect}
              aria-label="Otomatik seç"
              onClick={() => void updateSettings({ autoSourceSelect: !settings.autoSourceSelect })}
              className={`relative ml-auto h-5 w-8 shrink-0 rounded-full transition-colors ${
                settings.autoSourceSelect ? 'bg-asio-text' : 'bg-white/15'
              }`}
            >
              <span
                className={`absolute top-[3px] block h-3.5 w-3.5 rounded-full transition-transform ${
                  settings.autoSourceSelect ? 'translate-x-[15px] bg-asio-bg' : 'translate-x-[3px] bg-white'
                }`}
              />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ProviderRow({
  dot,
  title,
  subtitle,
  badge,
  selected = false,
  disabled = false
}: {
  dot: string;
  title: string;
  subtitle: string;
  badge?: string;
  selected?: boolean;
  disabled?: boolean;
}) {
  return (
    <div
      role="option"
      aria-selected={selected}
      aria-disabled={disabled}
      className={`flex items-center gap-3 rounded-[10px] p-2.5 ${selected ? 'bg-white/[0.06]' : ''} ${
        disabled ? 'opacity-45' : ''
      }`}
    >
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.06]">
        <span className={`h-2.5 w-2.5 rounded-full ${dot}`} />
      </div>
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-asio-text">{title}</div>
        <div className="truncate text-[11.5px] text-asio-faint">{subtitle}</div>
      </div>
      {badge && (
        <span className="ml-auto whitespace-nowrap rounded-full bg-white/[0.07] px-2 py-0.5 text-[10.5px] font-medium text-asio-muted">
          {badge}
        </span>
      )}
      {!disabled && (
        <span
          className={`ml-auto h-4 w-4 shrink-0 rounded-full ${
            selected ? 'border-[5px] border-asio-accent' : 'border-[1.5px] border-white/25'
          }`}
        />
      )}
    </div>
  );
}
