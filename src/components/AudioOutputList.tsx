import { useEffect, useState } from 'react';
import { Check, Headphones, SpeakerHigh } from '@phosphor-icons/react';
import { t } from '../../electron/i18n';
import { useAppStore } from '../store/useAppStore';

/** Drops the USB id and the "Speakers (...)" wrapper Windows puts around the product name. */
function shortName(label: string): string {
  const clean = label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, '');
  return /^[^(]+\((.+)\)$/.exec(clean)?.[1] ?? clean;
}

/** Speakers and headphones on this computer; the choice affects only ASIO's sound. */
export function AudioOutputList({ heading }: { heading: string }) {
  const selected = useAppStore((s) => s.settings.audioOutput);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const [outputs, setOutputs] = useState<string[]>([]);

  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media?.enumerateDevices) return;
    const read = () =>
      void media.enumerateDevices().then((devices) =>
        setOutputs(
          // "default" and "communications" are aliases of devices already in the list.
          devices
            .filter((d) => d.kind === 'audiooutput' && d.label && d.deviceId !== 'default' && d.deviceId !== 'communications')
            .map((d) => d.label)
        )
      );
    read();
    media.addEventListener('devicechange', read);
    return () => media.removeEventListener('devicechange', read);
  }, []);

  if (!outputs.length) return null;
  const active = outputs.includes(selected) ? selected : '';

  return (
    <>
      <div className={heading}>{t('Audio output')}</div>
      <div role="radiogroup" aria-label={t('Audio output')}>
        {['', ...outputs].map((label) => {
          const Icon = /head|kulakl|airpods|buds/i.test(label) ? Headphones : SpeakerHigh;
          const on = active === label;
          return (
            <button
              key={label}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => void updateSettings({ audioOutput: label })}
              className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-white/[0.06]"
            >
              <Icon size={18} className={`shrink-0 ${on ? 'text-asio-accent' : 'text-asio-muted'}`} />
              <span title={label} className={`min-w-0 flex-1 truncate text-[13px] ${on ? 'font-medium text-asio-accent' : 'text-asio-text'}`}>
                {label ? shortName(label) : t('Same as Windows')}
              </span>
              {on && <Check size={14} className="shrink-0 text-asio-accent" />}
            </button>
          );
        })}
      </div>
    </>
  );
}
