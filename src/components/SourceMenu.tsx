import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowsClockwise, CaretDown, Desktop, FolderOpen, Sparkle } from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore';
import {
  LocalMusicGlyph,
  SpotifyGlyph,
  YouTubeMusicGlyph
} from './PlatformIcons';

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

/** Oynatıcıdaki ses kaynağı seçici — kullanıcı istediği zaman Auto / YouTube Music / Bilgisayarım seçebilir. */
export function SourceMenu({ hideCodec = false, placement = 'up' }: SourceMenuProps) {
  const currentTrack = useAppStore((s) => s.currentTrack);
  const currentStreamInfo = useAppStore((s) => s.currentStreamInfo);
  const settings = useAppStore((s) => s.settings);
  const spotifyAuth = useAppStore((s) => s.spotifyAuth);
  const spotifyDeviceName = useAppStore((s) => s.spotifyDeviceName);
  const spotifyDevices = useAppStore((s) => s.spotifyDevices);
  const selectedSpotifyDeviceId = useAppStore((s) => s.selectedSpotifyDeviceId);
  const spotifyNeedsDevice = useAppStore((s) => s.spotifyNeedsDevice);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const openAltSourceModal = useAppStore((s) => s.openAltSourceModal);
  const setTrackPreferredSource = useAppStore((s) => s.setTrackPreferredSource);
  const bindLocalFileToTrack = useAppStore((s) => s.bindLocalFileToTrack);
  const setView = useAppStore((s) => s.setView);
  const showToast = useAppStore((s) => s.showToast);
  const refreshSpotifyDevices = useAppStore((s) => s.refreshSpotifyDevices);
  const setSelectedSpotifyDevice = useAppStore((s) => s.setSelectedSpotifyDevice);
  const openSpotifyClient = useAppStore((s) => s.openSpotifyClient);

  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open && spotifyAuth.isConnected && spotifyAuth.isPremium && !settings.demoMode) {
      void refreshSpotifyDevices();
    }
  }, [open, spotifyAuth.isConnected, spotifyAuth.isPremium, settings.demoMode, refreshSpotifyDevices]);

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
  const isAdvanced = settings.advancedMode;
  const localCandidate =
    currentStreamInfo?.availableLocalTrack ?? (currentTrack?.localPath ? currentTrack : undefined);
  const isLocalActive = currentStreamInfo?.activeSource === 'local';
  const isSpotifyActive = currentStreamInfo?.activeSource === 'spotify';
  const localFmt = localCandidate?.localFormat ?? 'FLAC';
  const isLossless = localFmt === 'FLAC' || localFmt === 'WAV';

  const activeChoice: 'auto' | 'spotify' | 'ytmusic' | 'local' = currentTrack
    ? currentTrack.preferredSource
      ? currentTrack.preferredSource
      : settings.autoSourceSelect
        ? 'auto'
        : settings.preferredPrimarySource === 'spotify' || isSpotifyActive
          ? 'spotify'
          : isLocalActive
            ? 'local'
            : 'ytmusic'
    : settings.autoSourceSelect
      ? 'auto'
      : settings.preferredPrimarySource;

  const buttonIsSpotify =
    activeChoice === 'spotify' || (Boolean(currentTrack) && isSpotifyActive);
  const buttonIsLocal =
    !buttonIsSpotify &&
    (currentTrack
      ? isLocalActive
      : settings.preferredPrimarySource === 'local' && !settings.autoSourceSelect);
  const buttonIsAuto = !buttonIsSpotify && !currentTrack && settings.autoSourceSelect;

  const buttonIcon = buttonIsSpotify ? (
    <SpotifyGlyph size={14} className="text-[#1DB954]" />
  ) : buttonIsLocal ? (
    <LocalMusicGlyph size={14} className="text-emerald-400" />
  ) : buttonIsAuto ? (
    <Sparkle size={14} weight="fill" className="text-asio-accent" />
  ) : (
    <YouTubeMusicGlyph size={14} className={isDemo ? 'text-amber-400' : 'text-[#ff274f]'} />
  );
  const buttonLabel = buttonIsSpotify
    ? 'Spotify'
    : buttonIsLocal
      ? 'Bilgisayarım'
      : buttonIsAuto
        ? 'Otomatik'
        : isDemo
          ? 'Demo'
          : 'YT Music';
  const buttonDetail = buttonIsSpotify
    ? 'Premium'
    : buttonIsLocal
      ? localFmt
      : !isDemo && !buttonIsAuto
        ? codec
        : '';

  const chooseAuto = async () => {
    await updateSettings({ autoSourceSelect: true, preferredPrimarySource: 'local' });
    if (currentTrack?.preferredSource) {
      await setTrackPreferredSource(currentTrack.canonicalId, null);
    }
    setOpen(false);
  };

  const chooseSpotify = async () => {
    if (!isDemo) {
      if (!spotifyAuth.isConnected) {
        setOpen(false);
        setView({ type: 'accounts' });
        showToast('Spotify üzerinden dinlemek için Premium hesabını bağla.');
        return;
      }
      if (spotifyAuth.isPremium === false) {
        showToast('Spotify üzerinden dinlemek için Spotify Premium zorunludur.');
        return;
      }
    }
    await updateSettings({ autoSourceSelect: false, preferredPrimarySource: 'spotify' });
    if (currentTrack) {
      await setTrackPreferredSource(currentTrack.canonicalId, 'spotify');
    }
    setOpen(false);
  };

  const chooseYtMusic = async () => {
    await updateSettings({ autoSourceSelect: false, preferredPrimarySource: 'ytmusic' });
    if (currentTrack) {
      await setTrackPreferredSource(currentTrack.canonicalId, 'ytmusic');
    }
    setOpen(false);
  };

  const chooseLocal = async () => {
    if (currentTrack) {
      if (localCandidate) {
        await updateSettings({ autoSourceSelect: false, preferredPrimarySource: 'local' });
        await setTrackPreferredSource(currentTrack.canonicalId, 'local');
        setOpen(false);
      } else {
        setOpen(false);
        await bindLocalFileToTrack(currentTrack);
      }
      return;
    }
    await updateSettings({ autoSourceSelect: false, preferredPrimarySource: 'local' });
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title="Ses kaynağını seç"
        className={`flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg pl-2 pr-1.5 text-xs font-medium text-asio-text ring-1 ring-inset ring-white/[0.08] transition-colors ${
          open ? 'bg-white/[0.13]' : 'bg-white/[0.07] hover:bg-white/[0.11]'
        }`}
      >
        {buttonIcon}
        <span>{buttonLabel}</span>
        {!hideCodec && isAdvanced && buttonDetail && (
          <span className="text-[11px] font-normal text-asio-faint">{buttonDetail}</span>
        )}
        <CaretDown size={11} className="text-asio-faint" />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Ses kaynağı"
          className={`asio-popover-enter absolute right-0 z-40 w-[340px] max-w-[calc(100vw-24px)] rounded-[14px] bg-asio-popover p-2 shadow-2xl ring-1 ring-white/[0.08] ${
            placement === 'up' ? 'bottom-full mb-3' : 'top-full mt-3'
          }`}
        >
          <div className="flex items-baseline justify-between px-2.5 pb-2 pt-1.5">
            <b className="text-[13px] font-semibold text-asio-text">Ses kaynağını seç</b>
            {currentTrack && (
              <span className="truncate pl-3 text-[11.5px] text-asio-faint">{currentTrack.title}</span>
            )}
          </div>

          <ProviderRow
            icon={<Sparkle size={18} weight="fill" className="text-asio-accent" />}
            title="Otomatik"
            subtitle="Varsa Bilgisayarım, yoksa YouTube Music"
            selected={activeChoice === 'auto'}
            onClick={() => void chooseAuto()}
          />

          <ProviderRow
            icon={<SpotifyGlyph size={18} className="text-[#1DB954]" />}
            title="Spotify"
            subtitle={
              !isDemo && !spotifyAuth.isConnected
                ? 'Spotify Premium zorunlu · Bağlanmak için tıkla'
                : !isDemo && spotifyAuth.isPremium === false
                  ? 'Spotify Premium zorunlu · Hesabın Ücretsiz planda'
                  : spotifyDeviceName
                    ? `Dinleme süren Spotify'a işlenir · ${spotifyDeviceName}`
                    : "Dinleme süren Spotify'a işlenir (Premium)"
            }
            badge="Premium"
            selected={activeChoice === 'spotify'}
            onClick={() => void chooseSpotify()}
          />

          {!isDemo &&
            spotifyAuth.isConnected &&
            spotifyAuth.isPremium !== false &&
            (activeChoice === 'spotify' || spotifyNeedsDevice) && (
              <div className="mx-1.5 my-1 rounded-lg bg-white/[0.04] px-2.5 py-2 text-[11.5px]">
                {spotifyDevices.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-asio-faint">Cihaz:</span>
                    {spotifyDevices.map((dev) => {
                      const isSel =
                        selectedSpotifyDeviceId === dev.id ||
                        (!selectedSpotifyDeviceId && dev.isActive);
                      return (
                        <button
                          key={dev.id}
                          type="button"
                          onClick={() => setSelectedSpotifyDevice(dev.id)}
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 transition-colors ${
                            isSel
                              ? 'bg-[#1DB954]/20 text-[#1DB954]'
                              : 'bg-white/[0.06] text-asio-muted hover:text-white'
                          }`}
                        >
                          <Desktop size={11} />
                          {dev.name}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-asio-faint">Açık Spotify cihazı bulunamadı</span>
                    <button
                      type="button"
                      onClick={() => void openSpotifyClient()}
                      className="shrink-0 rounded-md bg-[#1DB954] px-2 py-0.5 font-medium text-black hover:brightness-110"
                    >
                      Spotify&apos;ı Aç
                    </button>
                  </div>
                )}
              </div>
            )}

          <ProviderRow
            icon={<YouTubeMusicGlyph size={18} className={isDemo ? 'text-amber-400' : 'text-[#ff274f]'} />}
            title={isDemo ? 'Demo / YouTube Music' : 'YouTube Music'}
            subtitle={
              isDemo
                ? 'Örnek ses · sürüm veya link seçebilirsin'
                : !isAdvanced
                  ? 'İnternetten ücretsiz çal'
                  : !isLocalActive && currentStreamInfo?.formatLabel
                    ? currentStreamInfo.formatLabel
                    : `${codec} · ${QUALITY_KBPS[settings.audioQuality] ?? ''}`
            }
            selected={activeChoice === 'ytmusic'}
            onClick={() => void chooseYtMusic()}
          />

          <ProviderRow
            icon={<LocalMusicGlyph size={18} className="text-emerald-400" />}
            title="Bilgisayarım"
            subtitle={
              localCandidate
                ? !isAdvanced
                  ? 'Bilgisayarındaki ses dosyasından çal'
                  : `${localFmt}${localCandidate.localBitrateKbps ? ` · ${localCandidate.localBitrateKbps} kbps` : ''} · Yerel dosya`
                : currentTrack
                  ? 'Bu şarkı için bilgisayardan dosya seç…'
                  : 'Önceliği bilgisayardaki dosyaya ver'
            }
            badge={isAdvanced && localCandidate && isLossless ? 'Kayıpsız' : undefined}
            selected={activeChoice === 'local'}
            onClick={() => void chooseLocal()}
          />

          {currentTrack && (
            <div className="mt-1.5 space-y-0.5 border-t border-white/[0.06] pt-1.5">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  openAltSourceModal(currentTrack);
                }}
                className="flex w-full items-center gap-2 rounded-[10px] px-2.5 py-2 text-left text-[12.5px] text-asio-muted transition-colors hover:bg-white/[0.06] hover:text-white"
              >
                <ArrowsClockwise size={14} className="shrink-0" />
                <span>YouTube&apos;da başka sürüm / link seç…</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  void bindLocalFileToTrack(currentTrack);
                }}
                className="flex w-full items-center gap-2 rounded-[10px] px-2.5 py-2 text-left text-[12.5px] text-asio-muted transition-colors hover:bg-white/[0.06] hover:text-white"
              >
                <FolderOpen size={14} className="shrink-0" />
                <span>Bu şarkı için bilgisayardan dosya seç…</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ProviderRow({
  icon,
  title,
  subtitle,
  badge,
  selected = false,
  onClick
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
  badge?: string;
  selected?: boolean;
  onClick: () => void;
}) {
  return (
    <div
      role="option"
      tabIndex={0}
      aria-selected={selected}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      className={`flex cursor-pointer items-center gap-3 rounded-[10px] p-2.5 transition-colors ${
        selected ? 'bg-white/[0.07]' : 'hover:bg-white/[0.05]'
      }`}
    >
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.06]">
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium text-asio-text">{title}</div>
        <div className="truncate text-[11.5px] text-asio-faint">{subtitle}</div>
      </div>
      {badge && (
        <span className="whitespace-nowrap rounded-full bg-white/[0.07] px-2 py-0.5 text-[10.5px] font-medium text-asio-muted">
          {badge}
        </span>
      )}
      <span
        className={`ml-1 h-4 w-4 shrink-0 rounded-full ${
          selected ? 'border-[5px] border-asio-accent' : 'border-[1.5px] border-white/25'
        }`}
      />
    </div>
  );
}
