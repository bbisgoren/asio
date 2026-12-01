import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  ArrowsClockwise,
  ArrowsLeftRight,
  Books,
  CaretDown,
  CheckCircle,
  Copy,
  FileAudio,
  FolderOpen,
  Link as LinkIcon,
  PlugsConnected,
  SlidersHorizontal,
  Trash,
  Waveform,
  WarningCircle
} from '@phosphor-icons/react';
import {
  AppleMusicBadge,
  LocalMusicBadge,
  SpotifyBadge,
  YouTubeMusicBadge
} from '../components/PlatformIcons';
import { isAutoSourceMode } from '../../electron/playbackRules';
import { getAsioBridge } from '../data/demoData';
import { buildDevDiagnostics } from '../lib/devDiagnostics';
import { useAppStore } from '../store/useAppStore';
import type {
  AccountsTabId,
  AudioQuality,
  DemoLatency,
  PlaybackRate,
  PlaybackSource,
  PreferredAudioCodec,
  SpotifyFallback
} from '../types/asio';

const ShiftPage = lazy(() => import('./ShiftPage').then((m) => ({ default: m.ShiftPage })));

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
  { val: 2, label: '2 dk' },
  { val: 5, label: '5 dk' },
  { val: 15, label: '15 dk' },
  { val: 30, label: '30 dk' }
];

const GOOGLE_SETUP_STEPS = [
  { text: 'Bir proje oluştur.', url: 'https://console.cloud.google.com/projectcreate' },
  {
    text: '“YouTube Data API v3” için Etkinleştir’e bas.',
    url: 'https://console.cloud.google.com/apis/library/youtube.googleapis.com'
  },
  {
    text: 'İzin ekranını doldur (Hedef kitle: Harici).',
    url: 'https://console.cloud.google.com/auth/overview'
  },
  {
    text: '“Uygulamayı yayınla”ya bas; yoksa giriş 7 günde bir düşer.',
    url: 'https://console.cloud.google.com/auth/audience'
  },
  {
    text: 'Türü “Masaüstü uygulaması” olan istemci oluştur ve JSON dosyasını indir.',
    url: 'https://console.cloud.google.com/auth/clients/create'
  }
];

/** Google Cloud'dan indirilen masaüstü istemci dosyasını okur. */
function parseGoogleClientFile(content: string): { clientId: string; clientSecret: string } {
  let installed: { client_id?: unknown; client_secret?: unknown } | undefined;
  try {
    installed = (JSON.parse(content) as { installed?: typeof installed }).installed;
  } catch {
    installed = undefined;
  }
  const { client_id: clientId, client_secret: clientSecret } = installed ?? {};
  if (typeof clientId !== 'string' || typeof clientSecret !== 'string') {
    throw new Error(
      'Bu dosya “Masaüstü uygulaması” istemci dosyası değil. İndirdiğin client_secret….json dosyasını seç.'
    );
  }
  return { clientId, clientSecret };
}

function youTubeErrorMessage(err: Error): string {
  return `YouTube bağlantısı tamamlanamadı: ${err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`;
}

/** Ayarlar: Bağlantılar / Listeleri taşı / Dinleme / Kitaplık / Gelişmiş */
export function AccountsPage({ initialTab }: { initialTab?: AccountsTabId }) {
  const [tab, setTab] = useState<AccountsTabId>(initialTab ?? 'accounts');

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  const tabs: Array<{ id: AccountsTabId; label: string; icon: typeof PlugsConnected }> = [
    { id: 'accounts', label: 'Bağlantılar', icon: PlugsConnected },
    { id: 'shift', label: 'Listeleri taşı', icon: ArrowsLeftRight },
    { id: 'playback', label: 'Dinleme', icon: Waveform },
    { id: 'library', label: 'Kitaplık', icon: Books },
    { id: 'advanced', label: 'Gelişmiş', icon: SlidersHorizontal }
  ];

  return (
    <div className="flex min-h-full w-full flex-col sm:grid sm:grid-cols-[220px_minmax(0,1fr)]">
      <nav aria-label="Ayarlar" className="flex flex-col border-white/[0.06] px-3 pt-5 sm:border-r sm:pb-6 sm:pt-8">
        <h1 className="px-2.5 pb-3 text-xl font-semibold tracking-[-0.02em] text-asio-text sm:pb-4">
          Ayarlar
        </h1>
        <div className="flex flex-wrap gap-1 pb-2 sm:flex-col sm:flex-nowrap sm:gap-0.5 sm:pb-0">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex h-9 shrink-0 items-center gap-3 rounded-[9px] px-2.5 text-[13px] transition-colors ${
                  active
                    ? 'bg-asio-elevated text-asio-text'
                    : 'text-asio-muted hover:bg-white/[0.04] hover:text-asio-text'
                }`}
              >
                <Icon size={17} weight={active ? 'fill' : 'regular'} />
                {t.label}
              </button>
            );
          })}
        </div>
      </nav>

      <div
        key={tab}
        className={`asio-page-enter w-full px-4 pb-14 pt-4 sm:px-12 sm:pt-8 ${
          tab === 'shift' ? 'max-w-[960px]' : 'max-w-[840px]'
        }`}
      >
        {tab === 'accounts' && <AccountsTab onOpenShift={() => setTab('shift')} />}
        {tab === 'shift' && (
          <Suspense fallback={null}>
            <ShiftPage embedded />
          </Suspense>
        )}
        {tab === 'playback' && <PlaybackTab />}
        {tab === 'library' && <LibraryTab />}
        {tab === 'advanced' && <AdvancedTab />}
      </div>
    </div>
  );
}

/* ---------------- Bağlantılar ---------------- */

function AccountsTab({ onOpenShift }: { onOpenShift: () => void }) {
  const spotifyAuth = useAppStore((s) => s.spotifyAuth);
  const appleAuth = useAppStore((s) => s.appleAuth);
  const ytMusicAuth = useAppStore((s) => s.ytMusicAuth);
  const connectSpotify = useAppStore((s) => s.connectSpotify);
  const connectSpotifyWeb = useAppStore((s) => s.connectSpotifyWeb);
  const disconnectSpotify = useAppStore((s) => s.disconnectSpotify);
  const connectAppleMusicWeb = useAppStore((s) => s.connectAppleMusicWeb);
  const disconnectAppleMusic = useAppStore((s) => s.disconnectAppleMusic);
  const connectYouTubeMusicWeb = useAppStore((s) => s.connectYouTubeMusicWeb);
  const disconnectYouTubeMusic = useAppStore((s) => s.disconnectYouTubeMusic);
  const importPlaylistUrl = useAppStore((s) => s.importPlaylistUrl);
  const logDev = useAppStore((s) => s.logDev);

  const [busy, setBusy] = useState<'spotify' | 'apple' | 'ytmusic' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [playlistUrl, setPlaylistUrl] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const run = async (which: 'spotify' | 'apple' | 'ytmusic', fn: () => Promise<void>) => {
    setError(null);
    setBusy(which);
    try {
      await fn();
    } catch (err) {
      logDev(
        `Hesap bağlantı hatası (${which}): ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
      setError(
        which === 'ytmusic' && err instanceof Error
          ? youTubeErrorMessage(err)
          : 'Bağlantı tamamlanamadı. Giriş penceresinden hesabınla oturum açıp tekrar dene.'
      );
    } finally {
      setBusy(null);
    }
  };

  const handleSpotifyConnect = () => {
    // Client ID yalnızca kullanıcı Gelişmiş sekmesinden kaydederse dolu olur.
    if (spotifyAuth.clientId.trim()) {
      return connectSpotify(spotifyAuth.clientId);
    }
    return connectSpotifyWeb();
  };

  const handleImportUrl = async () => {
    const trimmed = playlistUrl.trim();
    if (!trimmed) return;
    setImportError(null);
    setImporting(true);
    try {
      await importPlaylistUrl(trimmed);
      setPlaylistUrl('');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Liste bağlantısı okunamadı.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <>
      <Header
        title="Bağlantılar"
        subtitle="Hesabını tek tıkla bağla ya da giriş yapmadan bir çalma listesi linki ekle."
      />

      <Label>Giriş yapmadan liste ekle</Label>
      <div className="rounded-xl bg-asio-elevated p-4">
        <div className="flex items-center gap-2.5">
          <SpotifyBadge size={28} />
          <YouTubeMusicBadge size={28} />
          <AppleMusicBadge size={28} />
          <div className="text-[13px] font-medium text-asio-text">
            Spotify, YouTube Music veya Apple Music bağlantısı yapıştır
          </div>
        </div>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <div className="relative flex flex-1 items-center">
            <LinkIcon size={15} className="pointer-events-none absolute left-3 text-asio-faint" />
            <input
              type="url"
              value={playlistUrl}
              onChange={(e) => setPlaylistUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && playlistUrl.trim()) void handleImportUrl();
              }}
              placeholder="https://open.spotify.com/playlist/... veya https://music.youtube.com/playlist?list=..."
              className="h-9 w-full rounded-lg bg-asio-surface pl-9 pr-3 text-[13px] text-white placeholder-asio-faint outline-none focus:ring-1 focus:ring-white/50"
            />
          </div>
          <PrimaryButton disabled={importing || !playlistUrl.trim()} onClick={() => void handleImportUrl()}>
            <span>{importing ? 'Ekleniyor…' : 'Kitaplığıma Ekle'}</span>
            <ArrowRight size={13} weight="bold" />
          </PrimaryButton>
        </div>
        {importError && (
          <div role="alert" className="mt-2.5 flex items-center gap-1.5 text-xs text-amber-300">
            <WarningCircle size={14} />
            <span>{importError}</span>
          </div>
        )}
      </div>

      <Label>Hesaplarını bağla (tek tıkla giriş)</Label>
      <Group>
        <Row
          icon={<SpotifyBadge size={38} />}
          title="Spotify"
          subtitle={
            spotifyAuth.isConnected
              ? `Bağlı · ${spotifyAuth.displayName ?? spotifyAuth.userId ?? ''} · ${
                  spotifyAuth.isPremium ? 'Premium' : 'Ücretsiz (Spotify çalmak için Premium gerekir)'
                }`
              : 'Listelerin ve beğenilen şarkıların otomatik gelir'
          }
        >
          {spotifyAuth.isConnected ? (
            <SecondaryButton onClick={() => void disconnectSpotify()}>Bağlantıyı kes</SecondaryButton>
          ) : (
            <PrimaryButton
              disabled={busy === 'spotify'}
              onClick={() => void run('spotify', handleSpotifyConnect)}
            >
              {busy === 'spotify' ? 'Giriş bekleniyor…' : 'Bağlan'}
            </PrimaryButton>
          )}
        </Row>

        <Row
          icon={<YouTubeMusicBadge size={38} />}
          title="YouTube Music"
          subtitle={
            ytMusicAuth.isConnected
              ? `Bağlı · ${ytMusicAuth.accountName ?? 'YouTube Music'} · Listelerin, beğenilerin ve Keşfet önerilerin gelir`
              : 'Tek tıkla YouTube Music hesabınla giriş yap · Listelerin, beğenilerin ve Keşfet önerilerin gelir'
          }
        >
          {ytMusicAuth.isConnected ? (
            <SecondaryButton onClick={() => void disconnectYouTubeMusic()}>Bağlantıyı kes</SecondaryButton>
          ) : (
            <PrimaryButton
              disabled={busy === 'ytmusic'}
              onClick={() => void run('ytmusic', () => connectYouTubeMusicWeb())}
            >
              {busy === 'ytmusic' ? 'Giriş bekleniyor…' : 'Bağlan'}
            </PrimaryButton>
          )}
        </Row>

        <Row
          icon={<AppleMusicBadge size={38} />}
          title="Apple Music"
          subtitle={
            appleAuth.isConnected ? 'Bağlı' : 'Apple hesabınla giriş yaparak kitaplığını getir'
          }
        >
          {appleAuth.isConnected ? (
            <SecondaryButton onClick={() => void disconnectAppleMusic()}>Bağlantıyı kes</SecondaryButton>
          ) : (
            <PrimaryButton
              disabled={busy === 'apple'}
              onClick={() => void run('apple', () => connectAppleMusicWeb(appleAuth.storefront || 'tr'))}
            >
              {busy === 'apple' ? 'Giriş bekleniyor…' : 'Bağlan'}
            </PrimaryButton>
          )}
        </Row>
      </Group>

      <Label>Platformlar arası liste taşıma</Label>
      <Group>
        <Row
          icon={
            <div className="flex h-[38px] w-[38px] items-center justify-center rounded-xl bg-white/[0.06] text-asio-accent">
              <ArrowsLeftRight size={18} weight="bold" />
            </div>
          }
          title="Listeleri platformlar arasında taşı"
          subtitle="Spotify, YouTube Music ve Apple Music listelerini tek adımda aktar."
        >
          <SecondaryButton onClick={onOpenShift}>
            <ArrowsLeftRight size={14} />
            <span>Aktarımı aç</span>
          </SecondaryButton>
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

/* ---------------- Dinleme ---------------- */

type SimpleSourceMode = 'auto' | 'spotify' | 'ytmusic' | 'local';

function PlaybackTab() {
  const settings = useAppStore((s) => s.settings);
  const spotifyAuth = useAppStore((s) => s.spotifyAuth);
  const ensureSpotifyPremiumReady = useAppStore((s) => s.ensureSpotifyPremiumReady);
  const showToast = useAppStore((s) => s.showToast);
  const updateSettings = useAppStore((s) => s.updateSettings);

  const sourceMode: SimpleSourceMode = isAutoSourceMode(settings)
    ? 'auto'
    : settings.preferredPrimarySource;

  const setSourceMode = async (mode: SimpleSourceMode) => {
    if (mode === 'spotify' && !settings.demoMode) {
      if (!spotifyAuth.isConnected) {
        showToast('Spotify üzerinden dinlemek için önce Bağlantılar sekmesinden hesabını bağla.');
        return;
      }
      const ok = await ensureSpotifyPremiumReady();
      if (!ok) {
        showToast('Spotify üzerinden dinlemek için Spotify Premium hesabı zorunludur.');
        return;
      }
    }
    if (mode === 'auto') {
      void updateSettings({ autoSourceSelect: true, preferredPrimarySource: 'local' });
    } else {
      void updateSettings({ autoSourceSelect: false, preferredPrimarySource: mode });
    }
  };

  return (
    <>
      <Header title="Dinleme" subtitle="Müzik dinleme deneyimini ve varsayılan ses kaynağını seç." />
      <Group>
        <Row
          title="Varsayılan ses kaynağı"
          subtitle="Spotify seçilirse dinleme süren Spotify'a işlenir (Premium zorunludur)."
        >
          <Segmented<SimpleSourceMode>
            ariaLabel="Varsayılan ses kaynağı"
            options={[
              { val: 'auto', label: 'Otomatik' },
              { val: 'spotify', label: 'Spotify (Premium)' },
              { val: 'ytmusic', label: 'YouTube Music' },
              { val: 'local', label: 'Bilgisayarım' }
            ]}
            value={sourceMode}
            onChange={(m) => void setSourceMode(m)}
          />
        </Row>
        <Row
          title="Spotify, ASIO içinde çalamazsa"
          subtitle="YouTube Music ASIO içinde çalar. Spotify uygulaması daha fazla bellek kullanır ama dinlemen Spotify'a işlenir."
        >
          <Segmented<SpotifyFallback>
            ariaLabel="Spotify yedek kaynağı"
            options={[
              { val: 'ask', label: 'Sor' },
              { val: 'ytmusic', label: 'YouTube Music' },
              { val: 'app', label: 'Spotify uygulaması' }
            ]}
            value={settings.spotifyFallback}
            onChange={(v) => void updateSettings({ spotifyFallback: v })}
          />
        </Row>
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
  const settings = useAppStore((s) => s.settings);
  const spotifyAuth = useAppStore((s) => s.spotifyAuth);
  const appleAuth = useAppStore((s) => s.appleAuth);
  const ytMusicAuth = useAppStore((s) => s.ytMusicAuth);
  const isSyncingAll = useAppStore((s) => s.isSyncingAll);
  const syncAllPlatforms = useAppStore((s) => s.syncAllPlatforms);
  const retryFailedSync = useAppStore((s) => s.retryFailedSync);
  const setAutoSyncInterval = useAppStore((s) => s.setAutoSyncInterval);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const pickLocalFolder = useAppStore((s) => s.pickLocalFolder);
  const pickLocalFiles = useAppStore((s) => s.pickLocalFiles);
  const rescanLocalFolders = useAppStore((s) => s.rescanLocalFolders);
  const removeLocalFolder = useAppStore((s) => s.removeLocalFolder);

  const anyConnected = spotifyAuth.isConnected || appleAuth.isConnected || ytMusicAuth.isConnected;
  const failed = library.syncStatus.failedCount;

  return (
    <>
      <Header title="Kitaplık" subtitle="Kitaplığında hangi müziklerin görüneceğini seç." />

      <Label>Bağlı hesaplar</Label>
      <Group>
        <Row
          title="Kitaplığı otomatik güncelle"
          subtitle="Açılışta, pencereye döndüğünde ve arka planda otomatik eşitler."
        >
          <Segmented
            options={SYNC_OPTIONS}
            value={library.syncStatus.autoSyncIntervalMinutes}
            onChange={(v) => void setAutoSyncInterval(v)}
          />
        </Row>
        <Row
          title="Hesaplar arası otomatik yaz ve eşitle"
          subtitle="ASIO'da veya bağlı bir hesabında beğendiğin şarkıları ve oluşturduğun listeleri diğer bağlı hesaplarına otomatik yazar."
        >
          <Toggle
            label="Hesaplar arası otomatik yaz ve eşitle"
            checked={settings.crossPlatformSync}
            onChange={() => void updateSettings({ crossPlatformSync: !settings.crossPlatformSync })}
          />
        </Row>
        <Row
          title="Şimdi güncelle"
          subtitle={`${library.playlists.length} liste · ${library.favorites.length} beğeni`}
        >
          <SecondaryButton
            disabled={!anyConnected || isSyncingAll}
            onClick={() => void syncAllPlatforms()}
          >
            <ArrowsClockwise size={14} className={isSyncingAll ? 'animate-spin' : ''} />
            {isSyncingAll ? 'Güncelleniyor…' : 'Güncelle'}
          </SecondaryButton>
        </Row>
        {failed > 0 && (
          <Row
            title="Bazı değişiklikler kaydedilemedi"
            subtitle={`${failed} değişiklik diğer uygulamalara gönderilemedi.`}
          >
            <SecondaryButton onClick={() => void retryFailedSync()}>Tekrar dene</SecondaryButton>
          </Row>
        )}
      </Group>

      <Label>Bilgisayarım</Label>
      <Group>
        <Row
          icon={<LocalMusicBadge size={34} />}
          title="Bilgisayarımdaki müzikleri göster"
          subtitle="Seçtiğin klasörlerdeki şarkılar kitaplığına eklenir. Dosyaların yerinde kalır."
        >
          <Toggle
            label="Bilgisayarımdaki müzikleri göster"
            checked={settings.localFilesEnabled}
            onChange={() => void updateSettings({ localFilesEnabled: !settings.localFilesEnabled })}
          />
        </Row>
        {settings.localFilesEnabled && (
          <>
            <Row
              title="Müzik klasörleri ve dosyaları"
              subtitle={`${library.localTracks.length} yerel şarkı · ${library.localFolders.length} klasör`}
            >
              <SecondaryButton onClick={() => void pickLocalFolder()}>
                <FolderOpen size={14} />
                Klasör ekle
              </SecondaryButton>
              <SecondaryButton onClick={() => void pickLocalFiles()}>
                <FileAudio size={14} />
                Dosya seç
              </SecondaryButton>
              {library.localFolders.length > 0 && (
                <SecondaryButton onClick={() => void rescanLocalFolders()}>
                  <ArrowsClockwise size={14} />
                  Yeniden tara
                </SecondaryButton>
              )}
            </Row>
            {library.localFolders.map((folder) => (
              <Row
                key={folder.path}
                icon={<FolderOpen size={18} className="text-asio-muted" />}
                title={folder.path}
                subtitle={`${folder.trackCount} şarkı`}
              >
                <SecondaryButton onClick={() => void removeLocalFolder(folder.path)}>
                  <Trash size={13} />
                  Kaldır
                </SecondaryButton>
              </Row>
            ))}
          </>
        )}
      </Group>
    </>
  );
}

/* ---------------- Gelişmiş ---------------- */

function AdvancedTab() {
  const settings = useAppStore((s) => s.settings);
  const spotifyAuth = useAppStore((s) => s.spotifyAuth);
  const ensureSpotifyPremiumReady = useAppStore((s) => s.ensureSpotifyPremiumReady);
  const showToast = useAppStore((s) => s.showToast);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const clearAudioCache = useAppStore((s) => s.clearAudioCache);

  const setPrimarySource = async (v: PlaybackSource) => {
    if (v === 'spotify' && !settings.demoMode) {
      if (!spotifyAuth.isConnected) {
        showToast('Spotify üzerinden dinlemek için önce Bağlantılar sekmesinden hesabını bağla.');
        return;
      }
      const ok = await ensureSpotifyPremiumReady();
      if (!ok) {
        showToast('Spotify üzerinden dinlemek için Spotify Premium hesabı zorunludur.');
        return;
      }
    }
    void updateSettings({ preferredPrimarySource: v });
  };

  return (
    <>
      <Header title="Gelişmiş" subtitle="Geliştirici araçları, bağlantı, motor ve tanılama ayarları." />

      <DeveloperOptions />
      <DeveloperTools />

      <Label>Bağlantı ayarları</Label>
      <div className="space-y-3">
        <ConnectionSettings />
      </div>

      <Label>Ses ve motor</Label>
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
      </Group>

      <Label>Şarkılar nereden çalınsın</Label>
      <Group>
        <Row
          title="Öncelikli ses kaynağı"
          subtitle="Şarkı her iki kaynakta da varsa önce hangisinden çalınacağını belirler."
        >
          <Segmented<PlaybackSource>
            options={[
              { val: 'local', label: 'Önce Bilgisayarım' },
              { val: 'spotify', label: 'Önce Spotify (Premium)' },
              { val: 'ytmusic', label: 'Önce YouTube Music' }
            ]}
            value={settings.preferredPrimarySource}
            onChange={(v) => void setPrimarySource(v)}
          />
        </Row>
        <Row
          title="Bulunamazsa diğerini dene"
          subtitle="Seçilen kaynakta şarkı yoksa diğer kaynağa geçer. Spotify seçiliyse yalnızca şarkı Spotify'da bulunamazsa geçilir."
        >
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

      <SyncQueue />
      <RuntimeInfo />
    </>
  );
}

const LATENCY_OPTIONS: Array<{ val: DemoLatency; label: string }> = [
  { val: 0, label: '0 ms' },
  { val: 300, label: '300 ms' },
  { val: 1500, label: '1500 ms' }
];

function DeveloperOptions() {
  const settings = useAppStore((s) => s.settings);
  const isElectron = useAppStore((s) => s.isElectron);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const resetDemoData = useAppStore((s) => s.resetDemoData);

  const simulationOff = !settings.developerMode || !settings.demoMode;

  return (
    <>
      <Label>Geliştirici seçenekleri</Label>
      <Group>
        <Row
          title="Geliştirici modu"
          subtitle="Sağ alttaki DEV panelini, sessiz kilidi ve demo araçlarını açar (Ctrl+Shift+G)."
        >
          <Toggle
            label="Geliştirici modu"
            checked={settings.developerMode}
            onChange={() => void updateSettings({ developerMode: !settings.developerMode })}
          />
        </Row>
        <Row title="Sessiz kilit" subtitle="Geliştirici modu açıkken ses çıkışını tamamen kapatır.">
          <Toggle
            label="Sessiz kilit"
            checked={settings.devSilentLock}
            disabled={!settings.developerMode}
            onChange={() => void updateSettings({ devSilentLock: !settings.devSilentLock })}
          />
        </Row>
        <Row
          title="Teknik bilgileri göster"
          subtitle="Listelerde dosya biçimini ve platform ikonlarını gösterir."
        >
          <Toggle
            label="Teknik bilgileri göster"
            checked={settings.showQualityBadge}
            onChange={() => void updateSettings({ showQualityBadge: !settings.showQualityBadge })}
          />
        </Row>
        <Row
          title="Ayrıntılı teknik görünüm"
          subtitle="Şarkı bilgisi ve kaynak menüsünde ayrıntıları gösterir; liste taşımada inceleme adımını zorunlu kılar."
        >
          <Toggle
            label="Ayrıntılı teknik görünüm"
            checked={settings.advancedMode}
            onChange={() => void updateSettings({ advancedMode: !settings.advancedMode })}
          />
        </Row>
        <Row
          title="Demo modu"
          subtitle={
            !isElectron
              ? 'Önizlemede demo daima açık.'
              : settings.developerMode
                ? 'Örnek kitaplık, gerçek şarkı çalınmaz (Ctrl+Shift+D).'
                : 'Önce geliştirici modunu aç.'
          }
        >
          <Toggle
            label="Demo modu"
            checked={settings.demoMode}
            disabled={!isElectron || !settings.developerMode}
            tone="amber"
            onChange={() => void updateSettings({ demoMode: !settings.demoMode })}
          />
        </Row>
      </Group>

      <Label>Demo simülasyonu</Label>
      <Group>
        <Row
          title="Yapay ağ gecikmesi"
          subtitle={
            simulationOff
              ? 'Geliştirici modu ve demo modu açıkken değiştirilebilir.'
              : 'Demo köprüsünün yanıtlarını geciktirir.'
          }
        >
          <Segmented<DemoLatency>
            ariaLabel="Demo gecikmesi"
            options={LATENCY_OPTIONS}
            value={settings.demoLatencyMs}
            disabled={simulationOff}
            onChange={(v) => void updateSettings({ demoLatencyMs: v })}
          />
        </Row>
        <Row title="Çalma hatası simülasyonu">
          <Toggle
            label="Çalma hatası simülasyonu"
            checked={settings.demoFailPlayback}
            disabled={simulationOff}
            tone="amber"
            onChange={() => void updateSettings({ demoFailPlayback: !settings.demoFailPlayback })}
          />
        </Row>
        <Row title="Senkronizasyon hatası simülasyonu">
          <Toggle
            label="Senkronizasyon hatası simülasyonu"
            checked={settings.demoFailSync}
            disabled={simulationOff}
            tone="amber"
            onChange={() => void updateSettings({ demoFailSync: !settings.demoFailSync })}
          />
        </Row>
        <Row title="Demo verisi" subtitle="Örnek kitaplığı ilk haline döndürür.">
          <SecondaryButton disabled={simulationOff} onClick={() => void resetDemoData()}>
            Demo verisini sıfırla
          </SecondaryButton>
        </Row>
      </Group>
    </>
  );
}

function DeveloperTools() {
  const settings = useAppStore((s) => s.settings);
  const isElectron = useAppStore((s) => s.isElectron);
  const currentTrack = useAppStore((s) => s.currentTrack);
  const playbackError = useAppStore((s) => s.playbackError);
  const devLog = useAppStore((s) => s.devLog);
  const clearDevLog = useAppStore((s) => s.clearDevLog);
  const showToast = useAppStore((s) => s.showToast);

  const copyDiagnostics = async () => {
    const memory = isElectron
      ? await getAsioBridge().system.getMemoryUsage().catch(() => null)
      : null;
    try {
      await navigator.clipboard.writeText(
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
    } catch {
      showToast('Panoya kopyalanamadı.');
    }
  };

  return (
    <>
      <Label>Araçlar ve son olaylar</Label>
      <Group>
        <Row
          title="Electron DevTools"
          subtitle={
            !isElectron
              ? 'Yalnızca masaüstü uygulamasında kullanılabilir.'
              : 'Geliştirici modu açıkken kullanılabilir.'
          }
        >
          <SecondaryButton
            disabled={!isElectron || !settings.developerMode}
            onClick={() => void getAsioBridge().window.toggleDevTools()}
          >
            DevTools aç
          </SecondaryButton>
        </Row>
        <Row title="Tanılama bilgisi" subtitle="Ayarları, oynatıcı durumunu ve son olayları kopyalar.">
          <SecondaryButton onClick={() => void copyDiagnostics()}>
            <Copy size={13} />
            Durumu kopyala
          </SecondaryButton>
        </Row>
        <Row title="Son olaylar" subtitle={`${devLog.length} kayıt`}>
          <SecondaryButton disabled={devLog.length === 0} onClick={clearDevLog}>
            Temizle
          </SecondaryButton>
        </Row>
        {devLog.length > 0 && (
          <ol className="max-h-40 space-y-1 overflow-y-auto px-[18px] py-3 font-mono text-[11.5px]">
            {devLog.slice(0, 8).map((entry) => (
              <li
                key={entry.id}
                title={entry.message}
                className={`truncate ${
                  entry.level === 'error'
                    ? 'text-red-400'
                    : entry.level === 'warn'
                      ? 'text-amber-300'
                      : 'text-asio-muted'
                }`}
              >
                {entry.message}
              </li>
            ))}
          </ol>
        )}
      </Group>
    </>
  );
}

function SyncQueue() {
  const syncStatus = useAppStore((s) => s.library.syncStatus);
  const retryFailedSync = useAppStore((s) => s.retryFailedSync);

  return (
    <>
      <Label>Senkronizasyon kuyruğu</Label>
      <div className="space-y-3">
        <Group>
          <Row
            title={`${syncStatus.pendingCount} bekleyen · ${syncStatus.failedCount} başarısız`}
            subtitle={
              syncStatus.lastSyncedAt
                ? `Son eşitleme: ${new Date(syncStatus.lastSyncedAt).toLocaleString('tr-TR')}`
                : 'Henüz eşitleme yapılmadı.'
            }
          >
            <SecondaryButton
              disabled={syncStatus.failedCount === 0}
              onClick={() => void retryFailedSync()}
            >
              Başarısızları dene
            </SecondaryButton>
          </Row>
        </Group>
        <SyncHistory />
      </div>
    </>
  );
}

const ENGINE_LABELS = {
  html5: 'Dahili ses (HTML5)',
  spotify: 'Spotify',
  ytmusic: 'YouTube Music web oynatıcı',
  remote: 'Uzak cihaz'
} as const;

/** Salt okunur ortam özeti. Eşleşme kodu ve yerel ağ adresi burada gösterilmez. */
function RuntimeInfo() {
  const isElectron = useAppStore((s) => s.isElectron);
  const demoMode = useAppStore((s) => s.settings.demoMode);
  const activeEngine = useAppStore((s) => s.activeEngine);
  const streamLabel = useAppStore((s) => s.currentStreamInfo?.formatLabel);
  const remoteDevices = useAppStore((s) => s.remoteDevices);

  const [serverPort, setServerPort] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    void getAsioBridge()
      .devices.getInfo()
      .then((info) => {
        if (active) setServerPort(info?.port ?? null);
      })
      .catch(() => {
        if (active) setServerPort(null);
      });
    return () => {
      active = false;
    };
  }, [demoMode]);

  const paired = remoteDevices.filter((d) => d.isPaired);
  const rows: Array<[string, string]> = [
    ['Çalışma ortamı', isElectron ? 'Electron (masaüstü)' : 'Tarayıcı önizlemesi'],
    ['Köprü', demoMode ? 'Demo köprüsü' : 'Canlı masaüstü köprüsü'],
    ['Etkin oynatma motoru', ENGINE_LABELS[activeEngine]],
    ['Ses akışı', streamLabel ?? 'Çalan şarkı yok'],
    [
      'Cihaz kontrol sunucusu',
      serverPort === null
        ? 'Bilgi alınamadı'
        : `${demoMode ? 'Demo · ' : ''}Port ${serverPort} · ${paired.length} eşleşmiş, ${paired.filter((d) => d.isOnline).length} çevrimiçi`
    ]
  ];

  return (
    <>
      <Label>Çalışma ortamı</Label>
      <Group>
        {rows.map(([title, value]) => (
          <Row key={title} title={title}>
            <span className="text-[12.5px] text-asio-muted">{value}</span>
          </Row>
        ))}
      </Group>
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
      logDev(
        `Apple manuel bağlantı hatası: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
      showToast('Apple Music bağlanamadı. Bilgileri kontrol et.');
    } finally {
      setAppleBusy(false);
    }
  };

  const inputCls =
    'w-full rounded-lg bg-asio-surface px-3 py-2 text-[13px] text-white placeholder-asio-faint outline-none focus:ring-1 focus:ring-white/50';

  return (
    <Disclosure
      title="Özel API bağlantıları"
      subtitle="İsteğe bağlı: Spotify Client ID, Google OAuth istemcisi veya elle Apple token girişi"
    >
      <GoogleClientSetup />
      <div className="space-y-3 px-[18px] py-4">
        <div className="text-[12.5px] font-semibold text-asio-text">Spotify (OAuth PKCE)</div>
        <label className="block text-[12px] text-asio-faint" htmlFor="sp-client">
          Uygulama kimliği (Client ID — boş bırakırsan tek tıkla web girişi kullanılır)
        </label>
        <div className="flex gap-2">
          <input
            id="sp-client"
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            placeholder="İsteğe bağlı Client ID"
            className={inputCls}
          />
          <SecondaryButton
            disabled={clientId.trim() === spotifyAuth.clientId}
            onClick={() => void saveClientId()}
          >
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
        <input
          type="password"
          value={devToken}
          onChange={(e) => setDevToken(e.target.value)}
          placeholder="Developer Token"
          aria-label="Apple Developer Token"
          className={inputCls}
        />
        <div className="grid grid-cols-[1fr_88px] gap-2">
          <input
            type="password"
            value={userToken}
            onChange={(e) => setUserToken(e.target.value)}
            placeholder="Music User Token"
            aria-label="Apple Music User Token"
            className={inputCls}
          />
          <input
            value={storefront}
            onChange={(e) => setStorefront(e.target.value)}
            placeholder="tr"
            aria-label="Bölge"
            className={inputCls}
          />
        </div>
        <SecondaryButton
          disabled={appleBusy || !devToken.trim() || !userToken.trim()}
          onClick={() => void connectManualApple()}
        >
          {appleBusy ? 'Bağlanıyor…' : 'Elle bağlan'}
        </SecondaryButton>
      </div>
    </Disclosure>
  );
}

/** İsteğe bağlı: YouTube Music için resmi Google Cloud OAuth istemcisi. */
function GoogleClientSetup() {
  const isConnected = useAppStore((s) => s.ytMusicAuth.isConnected);
  const connectYouTubeMusicWeb = useAppStore((s) => s.connectYouTubeMusicWeb);
  const logDev = useAppStore((s) => s.logDev);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connectWithFile = async (file: File) => {
    setError(null);
    setBusy(true);
    try {
      const { clientId, clientSecret } = parseGoogleClientFile(await file.text());
      await connectYouTubeMusicWeb(clientId, clientSecret);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logDev(`Hesap bağlantı hatası (ytmusic): ${message}`, 'error');
      setError(
        err instanceof Error
          ? youTubeErrorMessage(err)
          : 'Bağlantı tamamlanamadı. Giriş penceresinden hesabınla oturum açıp tekrar dene.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 px-[18px] py-4 text-[12.5px] text-asio-muted">
      <div className="font-semibold text-asio-text">YouTube Music (Google OAuth istemcisi)</div>
      {isConnected ? (
        <p>
          YouTube Music bağlı. Farklı bir istemci kullanmak için önce Bağlantılar sekmesinden
          bağlantıyı kes.
        </p>
      ) : (
        <>
          <p>
            Yalnızca bir liste eklemek istiyorsan kurulum gerekmez: Bağlantılar sekmesine listenin
            linkini yapıştır. Resmi Google istemcisi kullanmak istersen bir kereye mahsus kurulum
            gerekir:
          </p>
          <ol className="list-decimal space-y-1.5 pl-5">
            {GOOGLE_SETUP_STEPS.map((step) => (
              <li key={step.url}>
                {step.text}{' '}
                <a
                  href={step.url}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-asio-text underline underline-offset-2"
                >
                  Sayfayı aç
                </a>
              </li>
            ))}
          </ol>
          <label
            className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-asio-text px-4 text-[13px] font-medium text-asio-bg focus-within:ring-2 focus-within:ring-white/50 ${
              busy ? 'pointer-events-none opacity-40' : ''
            }`}
          >
            {busy ? 'Giriş bekleniyor…' : 'İndirdiğin JSON dosyasını seç ve giriş yap'}
            <input
              type="file"
              accept=".json,application/json"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void connectWithFile(file);
              }}
            />
          </label>
          {error && (
            <div role="alert" className="flex items-center gap-2 text-amber-300">
              <WarningCircle size={15} />
              {error}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SyncHistory() {
  const jobs = useAppStore((s) => s.library.syncStatus.recentJobs);
  const label = (type: string) =>
    type === 'LIKE'
      ? 'Beğenildi'
      : type === 'UNLIKE'
        ? 'Beğeni kaldırıldı'
        : type === 'ADD_TO_PLAYLIST'
          ? 'Listeye eklendi'
          : 'Listeden çıkarıldı';

  return (
    <Disclosure
      title="Değişiklik geçmişi"
      subtitle="Spotify ve Apple Music'e gönderilen son değişiklikler"
    >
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
    <div
      data-label
      className="mb-2.5 mt-6 text-[11px] font-semibold uppercase tracking-[0.06em] text-asio-faint"
    >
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
  children
}: {
  icon?: ReactNode;
  title: string;
  subtitle?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-[18px] py-[13px]">
      {icon && <div className="shrink-0">{icon}</div>}
      <div className="min-w-0 flex-1">
        <div className="text-[13.5px] font-medium text-asio-text">{title}</div>
        {subtitle && (
          <div className="mt-0.5 text-[12.5px] leading-snug text-asio-faint">{subtitle}</div>
        )}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}

function Disclosure({
  title,
  subtitle,
  children
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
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
        <CaretDown
          size={14}
          className={`text-asio-faint transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && (
        <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">{children}</div>
      )}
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
  onChange,
  ariaLabel,
  disabled = false
}: {
  options: Array<{ val: T; label: string }>;
  value: T;
  onChange: (v: T) => void;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  return (
    <div
      className="flex gap-0.5 rounded-lg bg-white/[0.06] p-[3px]"
      role="radiogroup"
      aria-label={ariaLabel}
    >
      {options.map((opt) => (
        <button
          key={String(opt.val)}
          type="button"
          role="radio"
          aria-checked={value === opt.val}
          disabled={disabled}
          onClick={() => onChange(opt.val)}
          className={`rounded-md px-3 py-1 text-[12.5px] tabular-nums transition-colors disabled:opacity-40 ${
            value === opt.val
              ? 'bg-white/[0.14] text-asio-text'
              : 'text-asio-muted hover:text-asio-text'
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function PrimaryButton({
  children,
  onClick,
  disabled
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-asio-accent px-4 text-[12.5px] font-semibold text-asio-accent-ink transition hover:brightness-110 disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function SecondaryButton({
  children,
  onClick,
  disabled
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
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
