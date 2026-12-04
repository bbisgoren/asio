import { useEffect, useState } from 'react';
import {
  ArrowCounterClockwise,
  Bug,
  CaretDown,
  CaretUp,
  Copy,
  SpeakerSimpleHigh,
  SpeakerSimpleSlash,
  Terminal,
  X
} from '@phosphor-icons/react';
import { getAsioBridge } from '../data/demoData';
import { buildDevDiagnostics } from '../lib/devDiagnostics';
import { useAppStore } from '../store/useAppStore';
import type { AppSettings, SystemMemoryUsage } from '../types/asio';

type Simulation = 'off' | 'slow' | 'play' | 'sync';

const SIMULATIONS: Array<{ val: Simulation; label: string; patch: Partial<AppSettings> }> = [
  { val: 'off', label: 'Kapalı', patch: { demoLatencyMs: 0, demoFailPlayback: false, demoFailSync: false } },
  { val: 'slow', label: 'Yavaş ağ', patch: { demoLatencyMs: 1500, demoFailPlayback: false, demoFailSync: false } },
  { val: 'play', label: 'Çalma hatası', patch: { demoLatencyMs: 0, demoFailPlayback: true, demoFailSync: false } },
  { val: 'sync', label: 'Sync hatası', patch: { demoLatencyMs: 0, demoFailPlayback: false, demoFailSync: true } }
];

function currentSimulation(s: AppSettings): Simulation {
  if (s.demoFailPlayback) return 'play';
  if (s.demoFailSync) return 'sync';
  if (s.demoLatencyMs > 0) return 'slow';
  return 'off';
}

const LEVEL_CLASS = {
  info: 'text-[#9aa4ae]',
  warn: 'text-amber-300',
  error: 'text-red-400'
} as const;

const iconBtn =
  'flex h-7 w-7 items-center justify-center rounded-md text-[#9aa4ae] transition-colors hover:bg-white/10 hover:text-white';

/** Geliştirici modunda sağ altta duran sade durum paneli. Varsayılan olarak daraltılmıştır. */
export function DevPanel() {
  const settings = useAppStore((s) => s.settings);
  const isElectron = useAppStore((s) => s.isElectron);
  const currentTrack = useAppStore((s) => s.currentTrack);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const isBuffering = useAppStore((s) => s.isBuffering);
  const playbackError = useAppStore((s) => s.playbackError);
  const syncStatus = useAppStore((s) => s.library.syncStatus);
  const devLog = useAppStore((s) => s.devLog);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const toggleDeveloperMode = useAppStore((s) => s.toggleDeveloperMode);
  const toggleDemoMode = useAppStore((s) => s.toggleDemoMode);
  const resetDemoData = useAppStore((s) => s.resetDemoData);
  const showToast = useAppStore((s) => s.showToast);

  const [expanded, setExpanded] = useState(false);
  const [memory, setMemory] = useState<SystemMemoryUsage | null>(null);

  useEffect(() => {
    if (!expanded || !isElectron) return;
    let active = true;
    const poll = () => {
      void getAsioBridge()
        .system.getMemoryUsage()
        .then((m) => {
          if (active) setMemory(m);
        })
        .catch(() => {});
    };
    poll();
    const timer = setInterval(poll, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [expanded, isElectron]);

  if (!settings.developerMode) return null;

  const sim = currentSimulation(settings);
  const playerState = playbackError
    ? 'hata'
    : isBuffering
      ? 'yükleniyor'
      : isPlaying
        ? 'çalıyor'
        : 'duraklatıldı';

  const ramLabel = memory
    ? memory.spotifyEngineMb > 0
      ? `ASIO ${memory.asioMb} MB + Spotify ${memory.spotifyEngineMb} MB (${memory.totalMb} MB)`
      : `ASIO ${memory.asioMb} MB (Spotify kapalı)`
    : isElectron
      ? 'ölçülüyor…'
      : 'tarayıcı önizlemesi';

  const rows: Array<[string, string]> = [
    ['Ortam', `${isElectron ? 'Electron' : 'Önizleme'} · ${settings.demoMode ? 'demo' : 'canlı'}`],
    ['Private', ramLabel],
    ...(memory?.spotifyEnginePath
      ? [['Spotify', memory.spotifyEnginePath] as [string, string]]
      : []),
    ['Ses', settings.devSilentLock ? 'sessiz kilit' : 'açık'],
    ['Oynatıcı', currentTrack ? `${playerState} · ${currentTrack.canonicalId}` : playerState],
    ['Sync', `${syncStatus.pendingCount} bekleyen · ${syncStatus.failedCount} başarısız`]
  ];

  const copyState = () => {
    void navigator.clipboard.writeText(
      buildDevDiagnostics({
        isElectron,
        memory,
        settings,
        currentTrackId: currentTrack?.canonicalId ?? null,
        playbackError,
        devLog
      })
    );
    showToast('Geliştirici durumu panoya kopyalandı');
  };

  return (
    <aside
      aria-label="Geliştirici paneli"
      className="theme-dark fixed bottom-24 right-3 z-40 w-[300px] max-w-[calc(100vw-24px)] overflow-hidden rounded-lg border border-white/10 bg-[#0d1014]/95 text-[11.5px] text-white shadow-2xl backdrop-blur"
    >
      <header className="flex items-center gap-2 px-2.5 py-1.5">
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 py-1 text-left hover:bg-white/5"
        >
          <Bug size={14} weight="bold" className="shrink-0 text-sky-300" />
          <span className="font-semibold text-sky-300">DEV</span>
          <span className="truncate text-[#9aa4ae]">
            {settings.demoMode ? 'demo' : 'canlı'}
            {settings.devSilentLock ? ' · sessiz' : ''}
            {sim !== 'off' ? ` · ${SIMULATIONS.find((s) => s.val === sim)?.label.toLowerCase()}` : ''}
          </span>
          {expanded ? (
            <CaretDown size={12} className="ml-auto shrink-0 text-[#9aa4ae]" />
          ) : (
            <CaretUp size={12} className="ml-auto shrink-0 text-[#9aa4ae]" />
          )}
        </button>
        <button
          type="button"
          onClick={() => void updateSettings({ devSilentLock: !settings.devSilentLock })}
          aria-pressed={settings.devSilentLock}
          title={settings.devSilentLock ? 'Sessiz kilidi kapat' : 'Sessiz kilidi aç'}
          aria-label="Sessiz kilit"
          className={`${iconBtn} ${settings.devSilentLock ? '!text-sky-300' : '!text-amber-300'}`}
        >
          {settings.devSilentLock ? <SpeakerSimpleSlash size={14} /> : <SpeakerSimpleHigh size={14} />}
        </button>
        <button
          type="button"
          onClick={() => void toggleDeveloperMode()}
          title="Geliştirici modunu kapat"
          aria-label="Geliştirici modunu kapat"
          className={iconBtn}
        >
          <X size={14} />
        </button>
      </header>

      {expanded && (
        <div className="border-t border-white/10">
          <dl className="grid grid-cols-[64px_1fr] gap-x-2 gap-y-1 px-3 py-2.5 font-mono text-[11px]">
            {rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-[#6e7a86]">{k}</dt>
                <dd className="truncate text-[#e6edf3]" title={v}>
                  {v}
                </dd>
              </div>
            ))}
            {playbackError && (
              <>
                <dt className="text-red-400">Hata</dt>
                <dd className="text-red-300">{playbackError}</dd>
              </>
            )}
          </dl>

          {/* Demo: tek anahtar + tek simülasyon seçimi */}
          <section aria-label="Demo" className="space-y-2 border-t border-white/10 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#c9d1d9]">Demo modu</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void resetDemoData()}
                  disabled={!settings.demoMode}
                  title="Demo verisini sıfırla"
                  aria-label="Demo verisini sıfırla"
                  className={`${iconBtn} disabled:opacity-30`}
                >
                  <ArrowCounterClockwise size={13} />
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.demoMode}
                  aria-label="Demo modu"
                  disabled={!isElectron}
                  title={isElectron ? 'Ctrl+Shift+D' : 'Önizlemede demo daima açık'}
                  onClick={() => void toggleDemoMode()}
                  className={`relative h-[18px] w-8 shrink-0 rounded-full transition-colors disabled:opacity-60 ${
                    settings.demoMode ? 'bg-amber-400' : 'bg-white/15'
                  }`}
                >
                  <span
                    className={`absolute top-[3px] block h-3 w-3 rounded-full bg-white transition-transform ${
                      settings.demoMode ? 'translate-x-[17px]' : 'translate-x-[3px]'
                    }`}
                  />
                </button>
              </div>
            </div>
            <div
              role="radiogroup"
              aria-label="Demo simülasyonu"
              className={`grid grid-cols-4 gap-0.5 rounded-md bg-white/[0.05] p-0.5 ${settings.demoMode ? '' : 'opacity-40'}`}
            >
              {SIMULATIONS.map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  role="radio"
                  aria-checked={sim === opt.val}
                  disabled={!settings.demoMode}
                  onClick={() => void updateSettings(opt.patch)}
                  className={`rounded px-1 py-1 text-[10.5px] leading-tight transition-colors ${
                    sim === opt.val
                      ? opt.val === 'off'
                        ? 'bg-white/15 text-white'
                        : 'bg-amber-400/20 text-amber-200'
                      : 'text-[#9aa4ae] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </section>

          {/* Son olaylar + araçlar */}
          <div className="border-t border-white/10 px-3 py-2">
            <ol className="h-16 space-y-0.5 overflow-y-auto font-mono text-[10.5px]">
              {devLog.length === 0 && <li className="text-[#6e7a86]">Henüz olay yok.</li>}
              {devLog.slice(0, 12).map((entry) => (
                <li key={entry.id} className={`truncate ${LEVEL_CLASS[entry.level]}`} title={entry.message}>
                  {entry.message}
                </li>
              ))}
            </ol>
            <div className="mt-1.5 flex items-center gap-1">
              {isElectron && (
                <button type="button" onClick={() => void getAsioBridge().window.toggleDevTools()} title="DevTools" aria-label="DevTools" className={iconBtn}>
                  <Terminal size={14} />
                </button>
              )}
              <button type="button" onClick={copyState} title="Durumu kopyala" aria-label="Durumu kopyala" className={iconBtn}>
                <Copy size={14} />
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
