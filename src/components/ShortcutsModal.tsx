import { t } from '../../electron/i18n';
import { useEffect } from 'react';
import { Keyboard, X } from '@phosphor-icons/react';
import { useAppStore } from '../store/useAppStore';

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: [t('Space')], label: t('Play / pause') },
  { keys: ['Ctrl', 'K'], label: t('Quick search') },
  { keys: ['Ctrl', '→'], label: t('Next song') },
  { keys: ['Ctrl', '←'], label: t('Previous song') },
  { keys: ['M'], label: t('Mute / unmute') },
  { keys: ['←', '→'], label: t('Seek back / forward 5 seconds') },
  { keys: ['Ctrl', '↑ ↓'], label: t('Volume up / down') },
  { keys: ['S'], label: t('Shuffle') },
  { keys: ['R'], label: t('Repeat') },
  { keys: ['F'], label: t('Fullscreen') },
  { keys: ['L'], label: t('Lyrics') },
  { keys: ['Q'], label: t('Queue panel') },
  { keys: ['Alt', '← →'], label: t('Navigate back / forward') },
  { keys: ['?'], label: t('Keyboard shortcuts') },
  { keys: ['Esc'], label: t('Exit fullscreen / close window') }
];

export function ShortcutsModal() {
  const isOpen = useAppStore((s) => s.isShortcutsOpen);
  const toggleShortcutsModal = useAppStore((s) => s.toggleShortcutsModal);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') toggleShortcutsModal(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, toggleShortcutsModal]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('Keyboard shortcuts')}
      onClick={() => toggleShortcutsModal(false)}
      className="asio-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="asio-modal-enter max-h-[calc(100dvh-32px)] w-full max-w-md overflow-y-auto rounded-2xl bg-asio-popover p-5 shadow-2xl ring-1 ring-white/[0.1]"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.08] text-asio-accent">
              <Keyboard size={18} />
            </div>
            <h3 className="text-base font-semibold tracking-tight text-asio-text">
              {t('Keyboard shortcuts')}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => toggleShortcutsModal(false)}
            aria-label={t('Close')}
            className="flex h-7 w-7 items-center justify-center rounded-full text-asio-faint transition-colors hover:bg-white/10 hover:text-white"
          >
            <X size={16} />
          </button>
        </div>

        <div className="divide-y divide-white/[0.06] rounded-xl bg-asio-surface px-4 py-1">
          {SHORTCUTS.map((item) => (
            <div key={item.label} className="flex items-center justify-between gap-4 py-2.5">
              <span className="text-[13px] text-asio-muted">{item.label}</span>
              <div className="flex items-center gap-1">
                {item.keys.map((k) => (
                  <kbd
                    key={k}
                    className="rounded-md bg-white/[0.08] px-2 py-0.5 font-mono text-[11.5px] font-medium text-asio-text ring-1 ring-white/[0.08]"
                  >
                    {k}
                  </kbd>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
