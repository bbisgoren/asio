import { useEffect, useState, type ReactNode } from 'react';
import {
  ArrowsClockwise,
  CaretDown,
  CheckCircle,
  Copy,
  SlidersHorizontal,
  User,
  Waveform,
  WarningCircle,
  Books
} from '@phosphor-icons/react';
import { AppleMusicGlyph, SpotifyGlyph } from '../components/PlatformIcons';
import { getAsioBridge } from '../data/demoData';
import { useAppStore } from '../store/useAppStore';
import type { AudioQuality, PlaybackRate, PreferredAudioCodec } from '../types/asio';

type SettingsTab = 'accounts' | 'playback' | 'library' | 'advanced';

const TABS: Array<{ id: SettingsTab; label: string; icon: typeof User }> = [
  { id: 'accounts', label: 'Hesaplar', icon: User },
  { id: 'playback', label: 'Çalma', icon: Waveform },
  { id: 'library', label: 'Kitaplık', icon: Books },
  { id: 'advanced', label: 'Gelişmiş', icon: SlidersHorizontal }
];

const QUALITY_OPTIONS: Array<{ val: AudioQuality; label: string }> = [
  { val: 'low', label: 'Düşük' },
  { val: 'medium', label: 'Normal' },
  { val: 'high', label: 'Yüksek' },
  { val: 'best', label: 'En iyi' }
];

const CODEC_OPTIONS: Array<{ val: PreferredAudioCodec; label: string }> = [
  { val: 'auto', label: 'Otomatik' },
  { val: 'opus', label: 'Opus' },
  { val: 'aac', label: 'AAC' }
];

const SPEED_OPTIONS: PlaybackRate[] = [0.75, 1, 1.25, 1.5];

const SYNC_OPTIONS = [
  { val: 0, label: 'Kapalı' },
  { val: 5, label: '5 dk' },
  { val: 15, label: '15 dk' },
  { val: 30, label: '30 dk' }
];

/** Ayarlar: Hesaplar / Çalma / Kitaplık / Gelişmiş */
export function AccountsPage() {
  const [tab, setTab] = useState<SettingsTab>('accounts');

  return (
    <div className="flex min-h-full w-full flex-col sm:grid sm:grid-cols-[200px_minmax(0,1fr)]">
      <nav aria-label="Ayarlar" className="border-white/[0.06] px-3 pt-5 sm:border-r sm:pt-8">
        <h1 className="px-2.5 pb-3 text-xl font-semibold tracking-[-0.02em] text-asio-text sm:pb-4">Ayarlar</h1>
        <div className="flex gap-1 overflow-x-auto pb-2 sm:flex-col sm:gap-0.5 sm:pb-0">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex h-9 shrink-0 items-center gap-3 rounded-[9px] px-2.5 text-[13px] transition-colors ${
                  active ? 'bg-asio-elevated text-asio-text' : 'text-asio-muted hover:bg-white/[0.04] hover:text-asio-text'
                }`}
              >
                <Icon size={17} weight={active ? 'fill' : 'regular'} />
                {t.label}
              </button>
            );
          })}
        </div>
      </nav>

      <div className="w-full max-w-[840px] px-4 pb-14 pt-4 sm:px-12 sm:pt-8">
        {tab === 'accounts' && <AccountsTab onOpenAdvanced={() => setTab('advanced')} />}
        {tab === 'playback' && <PlaybackTab />}
        {tab === 'library' && <LibraryTab />}
        {tab === 'advanced' && <AdvancedTab />}
      </div>
    </div>
  );
}

/* ---------------- Hesaplar ---------------- */

function AccountsTab({ onOpenAdvanced }: { onOpenAdvanced: () => void }) {
  const spotifyAuth = useAppStore((s) => s.spotifyAuth);
  const appleAuth = useAppStore((s) => s.appleAuth);
  const connectSpotify = useAppStore((s) => s.connectSpotify);
  const disconnectSpotify = useAppStore((s) => s.disconnectSpotify);
  const connectAppleMusicWeb = useAppStore((s) => s.connectAppleMusicWeb);
  const disconnectAppleMusic = useAppStore((s) => s.disconnectAppleMusic);
  const logDev = useAppStore((s) => s.logDev);

  const [busy, setBusy] = useState<'spotify' | 'apple' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (which: 'spotify' | 'apple', fn: () => Promise<void>) => {
    setError(null);
    setBusy(which);
    try {
      await fn();
    } catch (err) {
      logDev(`Hesap bağlantı hatası (${which}): ${err instanceof Error ? err.message : String(err)}`, 'error');
      setError(which === 'spotify' ? 'Spotify bağlanamadı. Tekrar dene.' : 'Apple Music bağlanamadı. Tekrar dene.');
    } finally {
      setBusy(null);
    }
  };

  const hasSpotifyClient = spotifyAuth.clientId.trim().length > 0;

  return (
    <>
      <Header title="Hesaplar" subtitle="Kitaplığını getirmek için müzik hesaplarını bağla." />

      <Group>
        <Row
          icon={<SpotifyGlyph size={22} />}
          title="Spotify"
          subtitle={spotifyAuth.isConnected ? `Bağlı · ${spotifyAuth.displayName ?? spotifyAuth.userId ?? ''}` : 'Bağlı değil'}
        >
          {spotifyAuth.isConnected ? (
            <SecondaryButton onClick={() => void disconnectSpotify()}>Bağlantıyı kes</SecondaryButton>
          ) : (
            <PrimaryButton
              disabled={busy === 'spotify' || !hasSpotifyClient}
              onClick={() => void run('spotify', () => connectSpotify(spotifyAuth.clientId))}
            >
              {busy === 'spotify' ? 'Bağlanıyor…' : 'Spotify ile bağlan'}
            </PrimaryButton>
          )}
        </Row>
        {!spotifyAuth.isConnected && !hasSpotifyClient && (
          <div className="border-t border-white/[0.06] px-[18px] py-3 text-[12.5px] text-asio-faint">
            Spotify'ı bağlamak için önce uygulama kimliği gerekir.{' '}
            <button type="button" onClick={onOpenAdvanced} className="font-medium text-asio-text underline-offset-2 hover:underline">
              Gelişmiş › Bağlantı ayarları
            </button>
          </div>
        )}
        <Row
          icon={<AppleMusicGlyph size={22} />}
          title="Apple Music"
          subtitle={appleAuth.isConnected ? 'Bağlı' : 'Bağlı değil'}
        >
          {appleAuth.isConnected ? (
            <SecondaryButton onClick={() => void disconnectAppleMusic()}>Bağlantıyı kes</SecondaryButton>
          ) : (
            <PrimaryButton
              disabled={busy === 'apple'}
              onClick={() => void run('apple', () => connectAppleMusicWeb(appleAuth.storefront || 'tr'))}
            >
              {busy === 'apple' ? 'Giriş penceresi açık…' : 'Apple Music ile giriş yap'}
            </PrimaryButton>
          )}
        </Row>
      </Group>

      {error && (
        <div role="alert" className="mt-3 flex items-center gap-2 text-[12.5px] text-amber-300">
          <WarningCircle size={15} />
          {error}
        </div>
      )}
    </>
  );
}

/* ---------------- Çalma ---------------- */

function PlaybackTab() {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);

  return (
    <>
      <Header title="Çalma" subtitle="Dinleme deneyimini kişiselleştir." />
      <Group>
        <Row title="Ses kalitesi" subtitle="Yüksek kalite daha fazla internet kullanır.">
          <Segmented
            options={QUALITY_OPTIONS}
            value={settings.audioQuality}
            onChange={(v) => void updateSettings({ audioQuality: v })}
          />
        </Row>
        <Row title="Şarkı sözlerini otomatik göster" subtitle="Çalan şarkının sözleri varsa getirilir.">
          <Toggle
            label="Şarkı sözlerini otomatik göster"
            checked={settings.autoFetchLyrics}
            onChange={() => void updateSettings({ autoFetchLyrics: !settings.autoFetchLyrics })}
          />
        </Row>
      </Group>
    </>
  );
}

/* ---------------- Kitaplık ---------------- */

function LibraryTab() {
  const library = useAppStore((s) => s.library);
  const spotifyAuth = useAppStore((s) => s.spotifyAuth);
  const appleAuth = useAppStore((s) => s.appleAuth);
  const isSyncingAll = useAppStore((s) => s.isSyncingAll);
  const syncAllPlatforms = useAppStore((s) => s.syncAllPlatforms);
  const retryFailedSync = useAppStore((s) => s.retryFailedSync);
  const setAutoSyncInterval = useAppStore((s) => s.setAutoSyncInterval);

  const anyConnected = spotifyAuth.isConnected || appleAuth.isConnected;
  const failed = library.syncStatus.failedCount;

  return (
    <>
      <Header title="Kitaplık" subtitle="Kitaplığında hangi müziklerin görüneceğini seç." />

      <Label>Bağlı hesaplar</Label>
      <Group>
        <Row title="Kitaplığı otomatik güncelle" subtitle="Diğer uygulamalarda yaptığın değişiklikler buraya gelir.">
          <Segmented
            options={SYNC_OPTIONS}
            value={library.syncStatus.autoSyncIntervalMinutes}
            onChange={(v) => void setAutoSyncInterval(v)}
          />
        </Row>
        <Row
          title="Şimdi güncelle"
          subtitle={`${library.playlists.length} liste · ${library.favorites.length} beğeni`}
        >
          <SecondaryButton disabled={!anyConnected || isSyncingAll} onClick={() => void syncAllPlatforms()}>
            <ArrowsClockwise size={14} className={isSyncingAll ? 'animate-spin' : ''} />
            {isSyncingAll ? 'Güncelleniyor…' : 'Güncelle'}
          </SecondaryButton>
        </Row>
        {failed > 0 && (
          <Row title="Bazı değişiklikler kaydedilemedi" subtitle={`${failed} değişiklik diğer uygulamalara gönderilemedi.`}>
            <SecondaryButton onClick={() => void retryFailedSync()}>Tekrar dene</SecondaryButton>
          </Row>
        )}
      </Group>

      <Label>Bilgisayarım</Label>
      <Group>
        <Row
          title="Bilgisayarımdaki müzikleri göster"
          subtitle="Seçtiğin klasörlerdeki şarkılar kitaplığına eklenir. Dosyaların yerinde kalır."
        >
          <span className="rounded-full bg-white/[0.07] px-2.5 py-1 text-[11px] font-medium text-asio-muted">Yakında</span>
        </Row>
      </Group>
    </>
  );
}

/* ---------------- Gelişmiş ---------------- */

function AdvancedTab() {
  const settings = useAppStore((s) => s.settings);
  const isElectron = useAppStore((s) => s.isElectron);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const clearAudioCache = useAppStore((s) => s.clearAudioCache);

  return (
    <>
      <Header title="Gelişmiş" subtitle="Çoğu kişinin değiştirmesi gerekmez." />

      <Label>Ses</Label>
      <Group>
        <Row title="Dosya biçimi tercihi" subtitle="Otomatik çoğu durumda en iyisidir.">
          <Segmented
            options={CODEC_OPTIONS}
            value={settings.preferredAudioCodec}
            onChange={(v) => void updateSettings({ preferredAudioCodec: v })}
          />
        </Row>
        <Row title="Oynatma hızı">
          <Segmented
            options={SPEED_OPTIONS.map((r) => ({ val: r, label: `${r}x` }))}
            value={settings.playbackRate}
            onChange={(v) => void updateSettings({ playbackRate: v })}
          />
        </Row>
        <Row title="Teknik bilgileri göster" subtitle="Listelerde şarkının hangi uygulamadan geldiğini ve aramada kaynak filtresini gösterir.">
          <Toggle
            label="Teknik bilgileri göster"
            checked={settings.showQualityBadge}
            onChange={() => void updateSettings({ showQualityBadge: !settings.showQualityBadge })}
          />
        </Row>
      </Group>

      <Label>Şarkılar nereden çalınsın</Label>
      <Group>
        <Row title="1 · İnternet (YouTube Music)" subtitle="Ücretsiz, internetten çalar" />
        <Row title="2 · Bilgisayarım" subtitle="Şarkı bilgisayarında varsa önce onu çal">
          <span className="rounded-full bg-white/[0.07] px-2.5 py-1 text-[11px] font-medium text-asio-muted">Yakında</span>
        </Row>
        <Row title="Bulunamazsa diğerini dene">
          <Toggle
            label="Bulunamazsa diğerini dene"
            checked={settings.autoSourceSelect}
            onChange={() => void updateSettings({ autoSourceSelect: !settings.autoSourceSelect })}
          />
        </Row>
      </Group>

      <Label>Depolama</Label>
      <Group>
        <Row title="Geçici dosyalar" subtitle="Daha hızlı başlatma için saklanan ses parçaları.">
          <SecondaryButton onClick={() => void clearAudioCache()}>Temizle</SecondaryButton>
        </Row>
      </Group>

      <div className="mt-6 space-y-3">
        <ConnectionSettings />
        <SyncHistory />
        <Disclosure
          title="Geliştirici seçenekleri"
          subtitle="Test ve hata ayıklama araçları"
          status={settings.developerMode ? 'Açık' : 'Kapalı'}
          defaultOpen={settings.developerMode}
        >
          <Row title="Geliştirici modu" subtitle="Durum paneli ve demo seçenekleri (Ctrl+Shift+G).">
            <Toggle
              label="Geliştirici modu"
              checked={settings.developerMode}
              onChange={() => void updateSettings({ developerMode: !settings.developerMode })}
            />
          </Row>
          {settings.developerMode && (
            <>
              <Row title="Sessiz kilit" subtitle="Ses çıkışını tamamen kapatır.">
                <Toggle
                  label="Sessiz kilit"
                  checked={settings.devSilentLock}
                  onChange={() => void updateSettings({ devSilentLock: !settings.devSilentLock })}
                />
              </Row>
              <Row
                title="Demo modu"
                subtitle={isElectron ? 'Örnek kitaplık, gerçek şarkı çalınmaz (Ctrl+Shift+D).' : 'Önizlemede demo daima açık.'}
                indent
              >
                <Toggle
                  label="Demo modu"
                  checked={settings.demoMode}
                  disabled={!isElectron}
                  tone="amber"
                  onChange={() => void updateSettings({ demoMode: !settings.demoMode })}
                />
              </Row>
            </>
          )}
        </Disclosure>
      </div>
    </>
  );
}

function ConnectionSettings() {
  const spotifyAuth = useAppStore((s) => s.spotifyAuth);
  const appleAuth = useAppStore((s) => s.appleAuth);
  const settings = useAppStore((s) => s.settings);
  const connectAppleMusic = useAppStore((s) => s.connectAppleMusic);
  const showToast = useAppStore((s) => s.showToast);
  const logDev = useAppStore((s) => s.logDev);
  const refreshAuth = useAppStore((s) => s.refreshAuth);

  const [clientId, setClientId] = useState(spotifyAuth.clientId);
  const [redirectUri, setRedirectUri] = useState('http://127.0.0.1:43821/callback');
  const [devToken, setDevToken] = useState('');
  const [userToken, setUserToken] = useState('');
  const [storefront, setStorefront] = useState(appleAuth.storefront || 'tr');
  const [appleBusy, setAppleBusy] = useState(false);

  useEffect(() => setClientId(spotifyAuth.clientId), [spotifyAuth.clientId]);
  useEffect(() => {
    void getAsioBridge().auth.getSpotifyRedirectUri().then(setRedirectUri);
  }, [settings.demoMode]);

  const saveClientId = async () => {
    await getAsioBridge().auth.setSpotifyClientId(clientId.trim());
    await refreshAuth();
    showToast('Spotify uygulama kimliği kaydedildi.');
  };

  const connectManualApple = async () => {
    setAppleBusy(true);
    try {
      await connectAppleMusic(devToken, userToken, storefront);
      setDevToken('');
      setUserToken('');
    } catch (err) {
      logDev(`Apple manuel bağlantı hatası: ${err instanceof Error ? err.message : String(err)}`, 'error');
      showToast('Apple Music bağlanamadı. Bilgileri kontrol et.');
    } finally {
      setAppleBusy(false);
    }
  };

  const inputCls =
    'w-full rounded-lg bg-asio-surface px-3 py-2 text-[13px] text-white placeholder-asio-faint outline-none focus:ring-1 focus:ring-white/50';

  return (
    <Disclosure title="Bağlantı ayarları" subtitle="Kendi Spotify uygulama kimliğin ve Apple Music için elle giriş">
      <div className="space-y-3 px-[18px] py-4">
        <div className="text-[12.5px] font-semibold text-asio-text">Spotify</div>
        <label className="block text-[12px] text-asio-faint" htmlFor="sp-client">
          Uygulama kimliği (Client ID)
        </label>
        <div className="flex gap-2">
          <input id="sp-client" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="Kimliği yapıştır" className={inputCls} />
          <SecondaryButton disabled={!clientId.trim() || clientId === spotifyAuth.clientId} onClick={() => void saveClientId()}>
            Kaydet
          </SecondaryButton>
        </div>
        <div className="flex items-center justify-between gap-2 rounded-lg bg-asio-surface px-3 py-2">
          <span className="truncate text-[12px] text-asio-muted">Yönlendirme adresi: {redirectUri}</span>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(redirectUri);
              showToast('Adres kopyalandı');
            }}
            className="flex shrink-0 items-center gap-1 rounded-md bg-white/[0.08] px-2 py-1 text-[11.5px] text-white hover:bg-white/[0.14]"
          >
            <Copy size={12} />
            Kopyala
          </button>
        </div>

        <div className="pt-2 text-[12.5px] font-semibold text-asio-text">Apple Music (elle giriş)</div>
        <input type="password" value={devToken} onChange={(e) => setDevToken(e.target.value)} placeholder="Developer Token" aria-label="Apple Developer Token" className={inputCls} />
        <div className="grid grid-cols-[1fr_88px] gap-2">
          <input type="password" value={userToken} onChange={(e) => setUserToken(e.target.value)} placeholder="Music User Token" aria-label="Apple Music User Token" className={inputCls} />
          <input value={storefront} onChange={(e) => setStorefront(e.target.value)} placeholder="tr" aria-label="Bölge" className={inputCls} />
        </div>
        <SecondaryButton disabled={appleBusy || !devToken.trim() || !userToken.trim()} onClick={() => void connectManualApple()}>
          {appleBusy ? 'Bağlanıyor…' : 'Elle bağlan'}
        </SecondaryButton>
      </div>
    </Disclosure>
  );
}

function SyncHistory() {
  const jobs = useAppStore((s) => s.library.syncStatus.recentJobs);
  const label = (type: string) =>
    type === 'LIKE' ? 'Beğenildi' : type === 'UNLIKE' ? 'Beğeni kaldırıldı' : type === 'ADD_TO_PLAYLIST' ? 'Listeye eklendi' : 'Listeden çıkarıldı';

  return (
    <Disclosure title="Değişiklik geçmişi" subtitle="Spotify ve Apple Music'e gönderilen son değişiklikler">
      <div className="space-y-1 px-[18px] py-3">
        {jobs.length === 0 ? (
          <div className="py-2 text-[12.5px] text-asio-faint">Henüz kayıt yok.</div>
        ) : (
          jobs.slice(0, 8).map((job) => (
            <div key={job.id} className="flex items-center gap-2.5 py-1.5 text-[12.5px]">
              {job.status === 'synced' ? (
                <CheckCircle size={15} weight="fill" className="shrink-0 text-emerald-400" />
              ) : (
                <WarningCircle size={15} weight="fill" className="shrink-0 text-amber-400" />
              )}
              <span className="truncate text-asio-text">{job.trackTitle}</span>
              <span className="shrink-0 text-asio-faint">· {label(job.type)}</span>
            </div>
          ))
        )}
      </div>
    </Disclosure>
  );
}

/* ---------------- Ortak parçalar ---------------- */

function Header({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <>
      <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-asio-text">{title}</h2>
      <p className="mt-1.5 text-[13.5px] text-asio-muted">{subtitle}</p>
    </>
  );
}

function Label({ children }: { children: ReactNode }) {
  return (
    <div data-label className="mb-2.5 mt-6 text-[11px] font-semibold uppercase tracking-[0.06em] text-asio-faint">
      {children}
    </div>
  );
}

function Group({ children }: { children: ReactNode }) {
  return (
    <div className="mt-5 divide-y divide-white/[0.06] overflow-hidden rounded-xl bg-asio-elevated [[data-label]+&]:mt-0">
      {children}
    </div>
  );
}

function Row({
  icon,
  title,
  subtitle,
  indent = false,
  children
}: {
  icon?: ReactNode;
  title: string;
  subtitle?: string;
  indent?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-[18px] py-[13px] ${indent ? 'pl-9' : ''}`}>
      {icon && <div className="shrink-0">{icon}</div>}
      <div className="min-w-0 flex-1">
        <div className="text-[13.5px] font-medium text-asio-text">{title}</div>
        {subtitle && <div className="mt-0.5 text-[12.5px] leading-snug text-asio-faint">{subtitle}</div>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}

function Disclosure({
  title,
  subtitle,
  status,
  defaultOpen = false,
  children
}: {
  title: string;
  subtitle: string;
  status?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="overflow-hidden rounded-xl bg-asio-elevated">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-4 px-[18px] py-[13px] text-left"
      >
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-medium text-asio-text">{title}</div>
          <div className="mt-0.5 text-[12.5px] text-asio-faint">{subtitle}</div>
        </div>
        {status && <span className="text-[13px] text-asio-muted">{status}</span>}
        <CaretDown size={14} className={`text-asio-faint transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">{children}</div>}
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
  disabled = false,
  tone = 'default'
}: {
  label: string;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  tone?: 'default' | 'amber';
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`relative h-6 w-10 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
        checked ? (tone === 'amber' ? 'bg-amber-400' : 'bg-asio-text') : 'bg-white/15'
      }`}
    >
      <span
        className={`absolute top-[3px] block h-[18px] w-[18px] rounded-full transition-transform ${
          checked ? 'translate-x-[19px] bg-asio-bg' : 'translate-x-[3px] bg-white'
        }`}
      />
    </button>
  );
}

function Segmented<T extends string | number>({
  options,
  value,
  onChange
}: {
  options: Array<{ val: T; label: string }>;
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex gap-0.5 rounded-lg bg-white/[0.06] p-[3px]" role="radiogroup">
      {options.map((opt) => (
        <button
          key={String(opt.val)}
          type="button"
          role="radio"
          aria-checked={value === opt.val}
          onClick={() => onChange(opt.val)}
          className={`rounded-md px-3 py-1 text-[12.5px] tabular-nums transition-colors ${
            value === opt.val ? 'bg-white/[0.14] text-asio-text' : 'text-asio-muted hover:text-asio-text'
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function PrimaryButton({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex h-8 items-center gap-1.5 rounded-full bg-asio-accent px-4 text-[12.5px] font-semibold text-asio-accent-ink transition hover:brightness-110 disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function SecondaryButton({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-white/[0.08] px-3.5 text-[12.5px] font-medium text-asio-text transition-colors hover:bg-white/[0.13] disabled:opacity-40"
    >
      {children}
    </button>
  );
}
