import { t } from '../../electron/i18n';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowsClockwise,
  ArrowsLeftRight,
  CaretDown,
  Desktop,
  DeviceMobile,
  LinkBreak,
  PlugsConnected,
  Devices,
  X
} from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore';
import { AudioOutputList } from './AudioOutputList';

interface DeviceControlPopoverProps {
  /** Inline, always-open panel without a trigger button on the Settings page. */
  inline?: boolean;
}

/** ASIO Device Control System — discover, pair, control, and transfer to Android/PC devices on the network. */
export function DeviceControlPopover({ inline = false }: DeviceControlPopoverProps) {
  const localDeviceInfo = useAppStore((s) => s.localDeviceInfo);
  const remoteDevices = useAppStore((s) => s.remoteDevices);
  const activeRemoteDeviceId = useAppStore((s) => s.activeRemoteDeviceId);
  const currentTrack = useAppStore((s) => s.currentTrack);
  const isPlaying = useAppStore((s) => s.isPlaying);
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
  const [phoneOpen, setPhoneOpen] = useState(false);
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

  const localName = localDeviceInfo?.deviceName ?? t('This computer');
  const outputTrack = activeDevice ? activeDevice.playbackState?.currentTrack : currentTrack;
  const outputPlaying = activeDevice ? Boolean(activeDevice.playbackState?.isPlaying) : isPlaying;
  const OutputIcon = activeDevice?.platform === 'android' ? DeviceMobile : Desktop;
  const address = localDeviceInfo?.addresses[0] ? `http://${localDeviceInfo.addresses[0]}:${localDeviceInfo.port}` : null;
  const heading = 'px-2 pb-1 pt-4 text-[12px] font-medium text-asio-faint';

  const handlePair = async (deviceId: string, host: string, port: number) => {
    const pin = (pinForDevice[deviceId] ?? '').trim();
    if (!/^\d{6}$/.test(pin)) {
      showToast(t('Enter the 6-digit pairing code.'));
      return;
    }
    setBusyId(deviceId);
    try {
      await pairDevice(host, port, pin);
      setPinForDevice((prev) => ({ ...prev, [deviceId]: '' }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('Pairing failed.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleManualPair = async () => {
    const raw = manualAddress.trim();
    const [host, portStr] = raw.split(':');
    const port = Number(portStr) || 43825;
    if (!host || !/^\d{6}$/.test(manualPin.trim())) {
      showToast(t('Enter an IP address (e.g., 192.168.1.104) and a 6-digit code.'));
      return;
    }
    setBusyId('manual');
    try {
      await pairDevice(host, port, manualPin.trim());
      setManualAddress('');
      setManualPin('');
      setManualOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('Could not connect to device.'));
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
        title={t('Device control')}
        aria-label={t('Device control')}
        className={`relative flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors ${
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
          <Devices size={16} weight={activeDevice ? 'fill' : 'regular'} />
        )}
        {activeDevice && (
          <span className="max-w-[100px] truncate text-[11.5px]">{activeDevice.deviceName}</span>
        )}
        {activeDevice && <span className="absolute -bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-asio-accent" />}
      </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-label={t('Devices')}
          className={
            inline
              ? 'flex w-full flex-col rounded-[14px] bg-asio-elevated p-4'
              : 'asio-popover-enter fixed bottom-[100px] right-3 z-40 flex max-h-[calc(100dvh-170px)] w-[300px] max-w-[calc(100vw-24px)] flex-col rounded-[14px] bg-asio-popover p-4 shadow-2xl ring-1 ring-white/[0.08]'
          }
        >
          <div className="flex items-center justify-between pb-3">
            <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-asio-text">{t('Devices')}</h2>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => void refreshDevices()}
                title={t('Scan for devices')}
                aria-label={t('Scan for devices')}
                className="flex h-7 w-7 items-center justify-center rounded-full text-asio-faint hover:bg-white/10 hover:text-white"
              >
                <ArrowsClockwise size={15} />
              </button>
              {!inline && (
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label={t('Close panel')}
                  title={t('Close')}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-asio-faint hover:bg-white/10 hover:text-white"
                >
                  <X size={16} />
                </button>
              )}
            </div>
          </div>

          <div className={inline ? '' : 'min-h-0 flex-1 overflow-y-auto'}>
            <div className="flex items-center gap-3 rounded-xl bg-white/[0.05] px-3 py-3">
              <OutputIcon size={22} className="shrink-0 text-asio-accent" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13.5px] font-semibold text-asio-accent">{activeDevice?.deviceName ?? localName}</div>
                <div className="truncate text-[12px] text-asio-faint">{outputTrack?.title ?? t('Nothing is playing')}</div>
              </div>
              {outputTrack && (
                <span className="asio-eq shrink-0 text-asio-accent" data-playing={outputPlaying} aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
              )}
            </div>

            <AudioOutputList heading={heading} />

            {(activeRemoteDeviceId || remoteDevices.length > 0) && <div className={heading}>{t('Other devices')}</div>}
            {activeRemoteDeviceId && (
              <button
                type="button"
                onClick={() => setActiveRemoteDevice(null)}
                className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left hover:bg-white/[0.06]"
              >
                <Desktop size={22} className="shrink-0 text-asio-muted" />
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] font-medium text-asio-text">{localName}</span>
                  <span className="block text-[11.5px] text-asio-faint">{t('Switch back to this computer')}</span>
                </span>
              </button>
            )}
            {remoteDevices.length > 0 && (
              remoteDevices.map((dev) => {
                const isActive = activeRemoteDeviceId === dev.deviceId;
                const Icon = dev.platform === 'android' ? DeviceMobile : Desktop;
                const playingLabel = dev.playbackState?.currentTrack
                  ? `${dev.playbackState.isPlaying ? '▶ ' : ''}${dev.playbackState.currentTrack.title}`
                  : dev.isOnline
                    ? t('Online')
                    : t('Offline');

                return (
                  <div key={dev.deviceId} className="rounded-xl px-2 py-2.5 hover:bg-white/[0.04]">
                    <div className="flex items-center gap-3">
                      <Icon size={22} className={`shrink-0 ${isActive ? 'text-asio-accent' : 'text-asio-muted'}`} />
                      <div className="min-w-0 flex-1">
                        <div className={`truncate text-[13.5px] font-medium ${isActive ? 'text-asio-accent' : 'text-asio-text'}`}>{dev.deviceName}</div>
                        <div className="flex items-center gap-1.5 text-[11.5px] text-asio-faint">
                          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dev.isOnline ? 'bg-emerald-400' : 'bg-zinc-500'}`} />
                          <span className="truncate">{playingLabel}</span>
                        </div>
                      </div>
                      {dev.isPaired && (
                        <button
                          type="button"
                          onClick={() => void unpairDevice(dev.deviceId)}
                          title={t('Unpair')}
                          aria-label={t('Unpair')}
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
                          {isActive ? t('Controlling') : t('Control')}
                        </button>
                        {currentTrack && !isActive && (
                          <button
                            type="button"
                            onClick={() => void transferPlaybackToDevice(dev.deviceId)}
                            className="rounded-lg bg-white/[0.08] px-2.5 py-1 text-[11px] font-medium text-asio-text hover:bg-white/[0.14]"
                          >
                            {t('Transfer playback')}
                          </button>
                        )}
                        {dev.playbackState?.currentTrack && (
                          <button
                            type="button"
                            onClick={() => void pullPlaybackFromDevice(dev.deviceId)}
                            className="rounded-lg bg-white/[0.08] px-2.5 py-1 text-[11px] font-medium text-asio-text hover:bg-white/[0.14]"
                          >
                            {t('Pull here')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void syncDeviceLibrary(dev.deviceId)}
                          className="inline-flex items-center gap-1 rounded-lg bg-white/[0.06] px-2 py-1 text-[11px] text-asio-muted hover:bg-white/[0.12] hover:text-white"
                        >
                          <ArrowsLeftRight size={11} />
                          {t('Sync library')}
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
                          placeholder={t('6-digit code')}
                          className="h-7 flex-1 rounded-lg bg-asio-surface px-2.5 text-xs text-white placeholder-asio-faint outline-none focus:ring-1 focus:ring-white/40"
                        />
                        <button
                          type="button"
                          disabled={busyId === dev.deviceId}
                          onClick={() => void handlePair(dev.deviceId, dev.host, dev.port)}
                          className="h-7 rounded-lg bg-asio-accent px-3 text-[11.5px] font-semibold text-asio-accent-ink hover:brightness-110 disabled:opacity-40"
                        >
                          {busyId === dev.deviceId ? '…' : t('Pair')}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}

          </div>

          <div className="mt-3 space-y-3 border-t border-white/[0.06] pt-3">
            {localDeviceInfo && address && (
              <div>
                <button
                  type="button"
                  onClick={() => setPhoneOpen((v) => !v)}
                  aria-expanded={phoneOpen}
                  className="flex w-full items-center gap-2 text-[12.5px] font-medium text-asio-muted hover:text-white"
                >
                  <DeviceMobile size={15} />
                  <span className="flex-1 text-left">{t('Use your phone as a remote')}</span>
                  <CaretDown size={13} className={`transition-transform ${phoneOpen ? 'rotate-180' : ''}`} />
                </button>
                {phoneOpen && (
                  <div className="mt-2 space-y-1 pl-[23px] text-[12px] text-asio-faint">
                    <div>{t('On your phone, open in a browser:')}</div>
                    <div className="select-all break-all text-asio-text">{address}</div>
                    <div className="flex items-center gap-2">
                      {t('Code')}
                      <span className="select-all text-[13px] tracking-[0.15em] text-asio-text">{localDeviceInfo.pin}</span>
                      <button
                        type="button"
                        onClick={() => void regenerateDevicePin()}
                        title={t('Generate new code')}
                        aria-label={t('Generate new code')}
                        className="p-1 hover:text-white"
                      >
                        <ArrowsClockwise size={13} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() => setManualOpen((v) => !v)}
              aria-expanded={manualOpen}
              className="flex w-full items-center gap-2 text-[12.5px] font-medium text-asio-muted hover:text-white"
            >
              <PlugsConnected size={15} />
              <span className="flex-1 text-left">{t("Don't see your device?")}</span>
              <CaretDown size={13} className={`transition-transform ${manualOpen ? 'rotate-180' : ''}`} />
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
                  placeholder={t('Code')}
                  maxLength={6}
                  className="h-8 w-20 rounded-lg bg-asio-surface px-2 text-xs text-white placeholder-asio-faint outline-none focus:ring-1 focus:ring-white/40"
                />
                <button
                  type="button"
                  disabled={busyId === 'manual'}
                  onClick={() => void handleManualPair()}
                  className="h-8 rounded-lg bg-asio-text px-3 text-xs font-semibold text-asio-bg disabled:opacity-40"
                >
                  {t('Connect')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
