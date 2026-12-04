import { useEffect, useRef, useState } from 'react';
import {
  ArrowsClockwise,
  ArrowsLeftRight,
  Desktop,
  DeviceMobile,
  Key,
  LinkBreak,
  PlugsConnected,
  SpeakerHigh
} from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore';

interface DeviceControlPopoverProps {
  placement?: 'up' | 'down';
  /** Ayarlar sayfasında düğmesiz, sürekli açık panel. */
  inline?: boolean;
}

/** ASIO Cihaz Kontrol Sistemi — Ağdaki Android/PC cihazlarını keşfet, eşleştir, kontrol et ve aktar. */
export function DeviceControlPopover({ placement = 'up', inline = false }: DeviceControlPopoverProps) {
  const localDeviceInfo = useAppStore((s) => s.localDeviceInfo);
  const remoteDevices = useAppStore((s) => s.remoteDevices);
  const activeRemoteDeviceId = useAppStore((s) => s.activeRemoteDeviceId);
  const currentTrack = useAppStore((s) => s.currentTrack);
  const refreshDevices = useAppStore((s) => s.refreshDevices);
  const regenerateDevicePin = useAppStore((s) => s.regenerateDevicePin);
  const pairDevice = useAppStore((s) => s.pairDevice);
  const unpairDevice = useAppStore((s) => s.unpairDevice);
  const setActiveRemoteDevice = useAppStore((s) => s.setActiveRemoteDevice);
  const transferPlaybackToDevice = useAppStore((s) => s.transferPlaybackToDevice);
  const pullPlaybackFromDevice = useAppStore((s) => s.pullPlaybackFromDevice);
  const syncDeviceLibrary = useAppStore((s) => s.syncDeviceLibrary);
  const showToast = useAppStore((s) => s.showToast);

  const [popoverOpen, setOpen] = useState(false);
  const open = inline || popoverOpen;
  const [pinForDevice, setPinForDevice] = useState<Record<string, string>>({});
  const [manualOpen, setManualOpen] = useState(false);
  const [manualAddress, setManualAddress] = useState('');
  const [manualPin, setManualPin] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      void refreshDevices();
    }
  }, [open, refreshDevices]);

  useEffect(() => {
    if (!open || inline) return;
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

  const activeDevice = activeRemoteDeviceId
    ? remoteDevices.find((d) => d.deviceId === activeRemoteDeviceId)
    : null;

  const handlePair = async (deviceId: string, host: string, port: number) => {
    const pin = (pinForDevice[deviceId] ?? '').trim();
    if (!/^\d{6}$/.test(pin)) {
      showToast('6 haneli eşleşme kodunu girin.');
      return;
    }
    setBusyId(deviceId);
    try {
      await pairDevice(host, port, pin);
      setPinForDevice((prev) => ({ ...prev, [deviceId]: '' }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Eşleşme başarısız.');
    } finally {
      setBusyId(null);
    }
  };

  const handleManualPair = async () => {
    const raw = manualAddress.trim();
    const [host, portStr] = raw.split(':');
    const port = Number(portStr) || 43825;
    if (!host || !/^\d{6}$/.test(manualPin.trim())) {
      showToast('IP adresi (örn. 192.168.1.104) ve 6 haneli kod girin.');
      return;
    }
    setBusyId('manual');
    try {
      await pairDevice(host, port, manualPin.trim());
      setManualAddress('');
      setManualPin('');
      setManualOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Cihaza bağlanılamadı.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div ref={rootRef} className="relative">
      {!inline && (
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Cihaz Kontrol Sistemi"
        aria-label="Cihaz Kontrol Sistemi"
        className={`flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors ${
          activeDevice
            ? 'bg-asio-accent/20 text-asio-accent ring-1 ring-inset ring-asio-accent/40'
            : open
              ? 'bg-white/[0.13] text-asio-text'
              : 'text-asio-muted hover:bg-white/[0.08] hover:text-white'
        }`}
      >
        {activeDevice?.platform === 'android' ? (
          <DeviceMobile size={16} weight="fill" />
        ) : (
          <SpeakerHigh size={16} weight={activeDevice ? 'fill' : 'regular'} />
        )}
        {activeDevice && (
          <span className="max-w-[100px] truncate text-[11.5px]">{activeDevice.deviceName}</span>
        )}
      </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-label="Cihaz Kontrol Sistemi"
          className={
            inline
              ? 'w-full rounded-[14px] bg-white/[0.03] p-3 ring-1 ring-white/[0.06]'
              : `asio-popover-enter absolute right-0 z-40 w-[360px] max-w-[calc(100vw-24px)] rounded-[14px] bg-asio-popover p-3 shadow-2xl ring-1 ring-white/[0.08] ${
                  placement === 'up' ? 'bottom-full mb-3' : 'top-full mt-3'
                }`
          }
        >
          <div className="flex items-center justify-between px-1 pb-2.5">
            <div>
              <div className="text-[13.5px] font-semibold text-asio-text">Cihaz Kontrol Sistemi</div>
              <div className="text-[11px] text-asio-faint">Aynı Wi-Fi üzerindeki ASIO cihazları</div>
            </div>
            <button
              type="button"
              onClick={() => void refreshDevices()}
              title="Cihazları tara"
              aria-label="Cihazları tara"
              className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/[0.06] text-asio-muted hover:bg-white/[0.12] hover:text-white"
            >
              <ArrowsClockwise size={14} />
            </button>
          </div>

          {/* Bu Bilgisayar */}
          <div
            onClick={() => {
              if (activeRemoteDeviceId) setActiveRemoteDevice(null);
            }}
            className={`cursor-pointer rounded-xl p-2.5 transition-colors ${
              !activeRemoteDeviceId ? 'bg-asio-accent/12 ring-1 ring-asio-accent/35' : 'bg-white/[0.04] hover:bg-white/[0.07]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.08] text-asio-accent">
                  <Desktop size={17} weight="fill" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium text-asio-text">
                    {localDeviceInfo?.deviceName ?? 'Bu bilgisayar'}
                  </div>
                  <div className="text-[11px] text-asio-faint">
                    {!activeRemoteDeviceId ? 'Şu an bu cihaz çalıyor' : 'Bu bilgisayara geri dön'}
                  </div>
                </div>
              </div>
              {localDeviceInfo && (
                <div className="flex items-center gap-1 rounded-md bg-black/30 px-2 py-1 text-[11px] font-mono text-asio-text">
                  <Key size={11} className="text-asio-accent" />
                  <span>{localDeviceInfo.pin}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void regenerateDevicePin();
                    }}
                    title="Yeni kod üret"
                    className="ml-1 text-asio-faint hover:text-white"
                  >
                    <ArrowsClockwise size={11} />
                  </button>
                </div>
              )}
            </div>
            {localDeviceInfo && localDeviceInfo.addresses.length > 0 && (
              <div className="mt-1.5 text-[10.5px] text-asio-faint">
                Adres: {localDeviceInfo.addresses[0]}:{localDeviceInfo.port}
              </div>
            )}
          </div>

          {/* Ağdaki Eşler */}
          <div className="mt-2.5 max-h-[260px] space-y-2 overflow-y-auto">
            {remoteDevices.length === 0 ? (
              <div className="rounded-xl bg-white/[0.03] px-3 py-4 text-center text-xs text-asio-faint">
                Ağda başka bir ASIO cihazı bulunamadı. Android veya PC uygulamasını aynı Wi-Fi ağında aç.
              </div>
            ) : (
              remoteDevices.map((dev) => {
                const isActive = activeRemoteDeviceId === dev.deviceId;
                const Icon = dev.platform === 'android' ? DeviceMobile : Desktop;
                const playingLabel = dev.playbackState?.currentTrack
                  ? `${dev.playbackState.isPlaying ? '▶ ' : ''}${dev.playbackState.currentTrack.title}`
                  : dev.isOnline
                    ? 'Çevrimiçi'
                    : 'Çevrimdışı';

                return (
                  <div
                    key={dev.deviceId}
                    className={`rounded-xl p-2.5 transition-colors ${
                      isActive
                        ? 'bg-asio-accent/12 ring-1 ring-asio-accent/35'
                        : 'bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.07] text-asio-text">
                        <Icon size={17} />
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-asio-popover ${
                            dev.isOnline ? 'bg-emerald-400' : 'bg-zinc-500'
                          }`}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-medium text-asio-text">{dev.deviceName}</div>
                        <div className="truncate text-[11px] text-asio-faint">{playingLabel}</div>
                      </div>
                      {dev.isPaired && (
                        <button
                          type="button"
                          onClick={() => void unpairDevice(dev.deviceId)}
                          title="Eşleşmeyi kaldır"
                          aria-label="Eşleşmeyi kaldır"
                          className="p-1 text-asio-faint hover:text-rose-300"
                        >
                          <LinkBreak size={14} />
                        </button>
                      )}
                    </div>

                    {dev.isPaired ? (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setActiveRemoteDevice(isActive ? null : dev.deviceId)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            isActive
                              ? 'bg-asio-accent text-asio-accent-ink'
                              : 'bg-white/[0.08] text-asio-text hover:bg-white/[0.14]'
                          }`}
                        >
                          {isActive ? 'Kontrol ediliyor' : 'Kontrol et'}
                        </button>
                        {currentTrack && !isActive && (
                          <button
                            type="button"
                            onClick={() => void transferPlaybackToDevice(dev.deviceId)}
                            className="rounded-lg bg-white/[0.08] px-2.5 py-1 text-[11px] font-medium text-asio-text hover:bg-white/[0.14]"
                          >
                            Müziği aktar
                          </button>
                        )}
                        {dev.playbackState?.currentTrack && (
                          <button
                            type="button"
                            onClick={() => void pullPlaybackFromDevice(dev.deviceId)}
                            className="rounded-lg bg-white/[0.08] px-2.5 py-1 text-[11px] font-medium text-asio-text hover:bg-white/[0.14]"
                          >
                            Buraya al
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void syncDeviceLibrary(dev.deviceId)}
                          className="inline-flex items-center gap-1 rounded-lg bg-white/[0.06] px-2 py-1 text-[11px] text-asio-muted hover:bg-white/[0.12] hover:text-white"
                        >
                          <ArrowsLeftRight size={11} />
                          Kitaplığı eşitle
                        </button>
                      </div>
                    ) : (
                      <div className="mt-2 flex items-center gap-1.5">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={pinForDevice[dev.deviceId] ?? ''}
                          onChange={(e) =>
                            setPinForDevice((prev) => ({ ...prev, [dev.deviceId]: e.target.value }))
                          }
                          placeholder="6 haneli kod"
                          className="h-7 flex-1 rounded-lg bg-asio-surface px-2.5 text-xs text-white placeholder-asio-faint outline-none focus:ring-1 focus:ring-white/40"
                        />
                        <button
                          type="button"
                          disabled={busyId === dev.deviceId}
                          onClick={() => void handlePair(dev.deviceId, dev.host, dev.port)}
                          className="h-7 rounded-lg bg-asio-accent px-3 text-[11.5px] font-semibold text-asio-accent-ink hover:brightness-110 disabled:opacity-40"
                        >
                          {busyId === dev.deviceId ? '…' : 'Eşleş'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Manuel IP ile bağlan */}
          <div className="mt-2.5 border-t border-white/[0.06] pt-2">
            <button
              type="button"
              onClick={() => setManualOpen((v) => !v)}
              className="flex w-full items-center gap-1.5 text-[11.5px] font-medium text-asio-muted hover:text-white"
            >
              <PlugsConnected size={13} />
              <span>{manualOpen ? 'Manuel bağlantıyı gizle' : 'IP adresi ile manuel bağlan'}</span>
            </button>
            {manualOpen && (
              <div className="mt-2 flex gap-1.5">
                <input
                  value={manualAddress}
                  onChange={(e) => setManualAddress(e.target.value)}
                  placeholder="192.168.1.104:43825"
                  className="h-8 min-w-0 flex-1 rounded-lg bg-asio-surface px-2.5 text-xs text-white placeholder-asio-faint outline-none focus:ring-1 focus:ring-white/40"
                />
                <input
                  value={manualPin}
                  onChange={(e) => setManualPin(e.target.value)}
                  placeholder="Kod"
                  maxLength={6}
                  className="h-8 w-20 rounded-lg bg-asio-surface px-2 text-xs text-white placeholder-asio-faint outline-none focus:ring-1 focus:ring-white/40"
                />
                <button
                  type="button"
                  disabled={busyId === 'manual'}
                  onClick={() => void handleManualPair()}
                  className="h-8 rounded-lg bg-asio-text px-3 text-xs font-semibold text-asio-bg disabled:opacity-40"
                >
                  Bağla
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
