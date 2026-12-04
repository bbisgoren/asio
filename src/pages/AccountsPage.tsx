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
  Desktop,
  Palette,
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
import { ACCENTS } from '../hooks/useAppearance';
import { DeviceControlPopover } from '../components/DeviceControlPopover';
import { useAppStore } from '../store/useAppStore';
import type {
  AccountsTabId,
  AccentColor,
  AudioQuality,
  ThemeMode,
  DemoLatency,
  PlaybackRate,
  PreferredAudioCodec,
  SpotifyFallback
} from '../types/asio';

const ShiftPage = lazy(() => import('./ShiftPage').then((m) => ({ default: m.ShiftPage })));

const QUALITY_OPTIONS: Array<{ val: AudioQuality; label: string }> = [
  { val: 'low', label: 'Low' },
  { val: 'medium', label: 'Normal' },
  { val: 'high', label: 'High' },
  { val: 'best', label: 'Best' }
];

const CODEC_OPTIONS: Array<{ val: PreferredAudioCodec; label: string }> = [
  { val: 'auto', label: 'Auto' },
  { val: 'opus', label: 'Opus' },
  { val: 'aac', label: 'AAC' }
];

const SPEED_OPTIONS: PlaybackRate[] = [0.75, 1, 1.25, 1.5];

const SYNC_OPTIONS = [
  { val: 0, label: 'Off' },
  { val: 2, label: '2 min' },
  { val: 5, label: '5 min' },
  { val: 15, label: '15 min' },
  { val: 30, label: '30 min' }
];

const GOOGLE_SETUP_STEPS = [
  { text: 'Create a project.', url: 'https://console.cloud.google.com/projectcreate' },
  {
    text: 'Click Enable for “YouTube Data API v3”.',
    url: 'https://console.cloud.google.com/apis/library/youtube.googleapis.com'
  },
  {
    text: 'Complete the consent screen (Audience: External).',
    url: 'https://console.cloud.google.com/auth/overview'
  },
  {
    text: 'Click “Publish app”; otherwise sign-in expires every 7 days.',
    url: 'https://console.cloud.google.com/auth/audience'
  },
  {
    text: 'Create a client of type “Desktop app” and download the JSON file.',
    url: 'https://console.cloud.google.com/auth/clients/create'
  }
];

/** Parses the desktop client file downloaded from Google Cloud. */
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
      'This file is not a “Desktop app” client file. Select the client_secret….json file you downloaded.'
    );
  }
  return { clientId, clientSecret };
}

function youTubeErrorMessage(err: Error): string {
  return `YouTube connection could not be completed: ${err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`;
}

/** Settings: Connections / Transfer playlists / Playback / Library / Advanced */
export function AccountsPage({ initialTab }: { initialTab?: AccountsTabId }) {
  const [tab, setTab] = useState<AccountsTabId>(initialTab ?? 'accounts');

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  const tabs: Array<{ id: AccountsTabId; label: string; icon: typeof PlugsConnected }> = [
    { id: 'accounts', label: 'Connections', icon: PlugsConnected },
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'shift', label: 'Transfer playlists', icon: ArrowsLeftRight },
    { id: 'playback', label: 'Playback', icon: Waveform },
    { id: 'library', label: 'Library', icon: Books },
    { id: 'app', label: 'App', icon: Desktop },
    { id: 'advanced', label: 'Advanced', icon: SlidersHorizontal }
  ];

  return (
    <div className="flex min-h-full w-full flex-col sm:grid sm:grid-cols-[220px_minmax(0,1fr)]">
      <nav aria-label="Settings" className="flex flex-col border-white/[0.06] px-3 pt-5 sm:border-r sm:pb-6 sm:pt-8">
        <h1 className="px-2.5 pb-3 text-xl font-semibold tracking-[-0.02em] text-asio-text sm:pb-4">
          Settings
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
        {tab === 'appearance' && <AppearanceTab />}
        {tab === 'app' && <ApplicationTab />}
        {tab === 'advanced' && <AdvancedTab />}
      </div>
    </div>
  );
}

/* ---------------- Connections ---------------- */

type AccountProvider = 'spotify' | 'apple' | 'ytmusic';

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

  const [busy, setBusy] = useState<AccountProvider | null>(null);
  const [busyAction, setBusyAction] = useState<'connect' | 'disconnect' | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState<AccountProvider | null>(null);
  const [accountErrors, setAccountErrors] = useState<Partial<Record<AccountProvider, string>>>({});

  const [playlistUrl, setPlaylistUrl] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const clearAccountError = (which: AccountProvider) => {
    setAccountErrors((prev) => {
      if (!prev[which]) return prev;
      const next = { ...prev };
      delete next[which];
      return next;
    });
  };

  const runConnect = async (which: AccountProvider, fn: () => Promise<void>) => {
    clearAccountError(which);
    setConfirmDisconnect(null);
    setBusy(which);
    setBusyAction('connect');
    try {
      await fn();
    } catch (err) {
      logDev(
        `Account connection error (${which}): ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
      setAccountErrors((prev) => ({
        ...prev,
        [which]:
          which === 'ytmusic' && err instanceof Error
            ? youTubeErrorMessage(err)
            : 'Connection could not be completed. Sign in with your account in the login window and try again.'
      }));
    } finally {
      setBusy(null);
      setBusyAction(null);
    }
  };

  const runDisconnect = async (which: AccountProvider, fn: () => Promise<void>) => {
    clearAccountError(which);
    setBusy(which);
    setBusyAction('disconnect');
    try {
      await fn();
      setConfirmDisconnect(null);
    } catch (err) {
      logDev(
        `Account disconnect error (${which}): ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
      setConfirmDisconnect(null);
      setAccountErrors((prev) => ({
        ...prev,
        [which]: 'Could not disconnect. Try again.'
      }));
    } finally {
      setBusy(null);
      setBusyAction(null);
    }
  };

  const renderAccountAction = (
    which: AccountProvider,
    isConnected: boolean,
    onConnect: () => Promise<void>,
    onDisconnect: () => Promise<void>
  ) => {
    if (!isConnected) {
      return (
        <PrimaryButton
          disabled={busy !== null}
          onClick={() => void runConnect(which, onConnect)}
        >
          {busy === which && busyAction === 'connect' ? 'Waiting for sign-in…' : 'Connect'}
        </PrimaryButton>
      );
    }
    if (confirmDisconnect === which) {
      const disconnecting = busy === which && busyAction === 'disconnect';
      return (
        <>
          <span className="text-[12.5px] text-asio-muted">Are you sure?</span>
          <SecondaryButton
            disabled={busy !== null}
            onClick={() => void runDisconnect(which, onDisconnect)}
          >
            {disconnecting ? 'Disconnecting…' : 'Yes'}
          </SecondaryButton>
          <SecondaryButton
            disabled={busy !== null}
            onClick={() => setConfirmDisconnect(null)}
          >
            Cancel
          </SecondaryButton>
        </>
      );
    }
    return (
      <SecondaryButton
        disabled={busy !== null}
        onClick={() => {
          clearAccountError(which);
          setConfirmDisconnect(which);
        }}
      >
        Disconnect
      </SecondaryButton>
    );
  };

  const renderAccountError = (which: AccountProvider) => {
    const message = accountErrors[which];
    if (!message) return undefined;
    return (
      <div role="alert" className="mt-2.5 flex items-center gap-2 text-[12.5px] text-amber-300">
        <WarningCircle size={15} className="shrink-0" />
        <span>{message}</span>
      </div>
    );
  };

  const handleSpotifyConnect = () => {
    // Client ID is only set if the user saves one in the Advanced tab.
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
      setImportError(err instanceof Error ? err.message : 'Could not read playlist link.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <>
      <Header
        title="Connections"
        subtitle="Connect your account in one click, or add a playlist link without signing in."
      />

      <Label>Add a playlist without signing in</Label>
      <div className="rounded-xl bg-asio-elevated p-4">
        <div className="flex items-center gap-2.5">
          <SpotifyBadge size={28} />
          <YouTubeMusicBadge size={28} />
          <AppleMusicBadge size={28} />
          <div className="text-[13px] font-medium text-asio-text">
            Paste a Spotify, YouTube Music, or Apple Music link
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
              placeholder="https://open.spotify.com/playlist/... or https://music.youtube.com/playlist?list=..."
              className="h-9 w-full rounded-lg bg-asio-surface pl-9 pr-3 text-[13px] text-white placeholder-asio-faint outline-none focus:ring-1 focus:ring-white/50"
            />
          </div>
          <PrimaryButton disabled={importing || !playlistUrl.trim()} onClick={() => void handleImportUrl()}>
            <span>{importing ? 'Adding…' : 'Add to library'}</span>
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

      <Label>Connect your accounts (one-click sign-in)</Label>
      <Group>
        <Row
          icon={<SpotifyBadge size={38} />}
          title="Spotify"
          subtitle={
            spotifyAuth.isConnected
              ? `Connected · ${spotifyAuth.displayName ?? spotifyAuth.userId ?? ''} · ${
                  spotifyAuth.isPremium ? 'Premium' : 'Free (Spotify Premium required for playback)'
                }`
              : spotifyAuth.needsReconnect
                ? 'Session expired, sign in again'
                : 'Your playlists and liked songs sync automatically'
          }
          footer={renderAccountError('spotify')}
        >
          {renderAccountAction('spotify', spotifyAuth.isConnected, handleSpotifyConnect, disconnectSpotify)}
        </Row>

        <Row
          icon={<YouTubeMusicBadge size={38} />}
          title="YouTube Music"
          subtitle={
            ytMusicAuth.isConnected
              ? `Connected · ${ytMusicAuth.accountName ?? 'YouTube Music'} · Syncs your playlists, likes, and Discover picks`
              : 'Sign in with your YouTube Music account in one click · Syncs your playlists, likes, and Discover picks'
          }
          footer={renderAccountError('ytmusic')}
        >
          {renderAccountAction(
            'ytmusic',
            ytMusicAuth.isConnected,
            () => connectYouTubeMusicWeb(),
            disconnectYouTubeMusic
          )}
        </Row>

        <Row
          icon={<AppleMusicBadge size={38} />}
          title="Apple Music"
          subtitle={
            appleAuth.isConnected ? 'Connected' : 'Sign in with your Apple account to import your library'
          }
          footer={renderAccountError('apple')}
        >
          {renderAccountAction(
            'apple',
            appleAuth.isConnected,
            () => connectAppleMusicWeb(appleAuth.storefront || 'tr'),
            disconnectAppleMusic
          )}
        </Row>
      </Group>

      <Label>Cross-platform playlist transfer</Label>
      <Group>
        <Row
          icon={
            <div className="flex h-[38px] w-[38px] items-center justify-center rounded-xl bg-white/[0.06] text-asio-accent">
              <ArrowsLeftRight size={18} weight="bold" />
            </div>
          }
          title="Transfer playlists between platforms"
          subtitle="Transfer Spotify, YouTube Music, and Apple Music playlists in one step."
        >
          <SecondaryButton onClick={onOpenShift}>
            <ArrowsLeftRight size={14} />
            <span>Open transfer</span>
          </SecondaryButton>
        </Row>
      </Group>
    </>
  );
}

/* ---------------- Playback ---------------- */

type SimpleSourceMode = 'auto' | 'spotify' | 'ytmusic' | 'local';

function PlaybackTab() {
  const settings = useAppStore((s) => s.settings);
  const spotifyAuth = useAppStore((s) => s.spotifyAuth);
  const ensureSpotifyPremiumReady = useAppStore((s) => s.ensureSpotifyPremiumReady);
  const showToast = useAppStore((s) => s.showToast);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const setSleepTimer = useAppStore((s) => s.setSleepTimerMinutes);
  const sleepActive = useAppStore((s) => s.sleepTimerEndsAt !== null);
  const spotifyDevices = useAppStore((s) => s.spotifyDevices);
  const selectedDevice = useAppStore((s) => s.selectedSpotifyDeviceId);
  const setSelectedDevice = useAppStore((s) => s.setSelectedSpotifyDevice);
  const refreshSpotifyDevices = useAppStore((s) => s.refreshSpotifyDevices);
  useEffect(() => {
    if (spotifyAuth.isConnected) void refreshSpotifyDevices();
  }, [spotifyAuth.isConnected, refreshSpotifyDevices]);
  const [chosenSleep, setSleepMinutes] = useState(0);
  const sleepMinutes = sleepActive ? chosenSleep : 0;

  const sourceMode: SimpleSourceMode = isAutoSourceMode(settings)
    ? 'auto'
    : settings.preferredPrimarySource;

  const setSourceMode = async (mode: SimpleSourceMode) => {
    if (mode === 'spotify' && !settings.demoMode) {
      if (!spotifyAuth.isConnected) {
        showToast('Connect your account in the Connections tab first to play via Spotify.');
        return;
      }
      const ok = await ensureSpotifyPremiumReady();
      if (!ok) {
        showToast('A Spotify Premium account is required to play via Spotify.');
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
      <Header title="Playback" subtitle="Customize your listening experience and default audio source." />
      <Group>
        <Row
          title="Default audio source"
          subtitle="Auto is recommended; no setup needed."
        >
          <Segmented<SimpleSourceMode>
            ariaLabel="Default audio source"
            options={[
              { val: 'auto', label: 'Auto' },
              { val: 'spotify', label: 'Spotify (Premium)' },
              { val: 'ytmusic', label: 'YouTube Music' },
              { val: 'local', label: 'My Computer' }
            ]}
            value={sourceMode}
            onChange={(m) => void setSourceMode(m)}
          />
        </Row>
        {spotifyAuth.isConnected && sourceMode === 'spotify' && spotifyDevices.length > 0 && (
          <Row title="Spotify device" subtitle="ASIO (Built-in) is recommended; choosing another device routes audio there.">
            <Segmented<string>
              ariaLabel="Spotify device"
              options={spotifyDevices.map((d) => ({ val: d.id, label: d.name }))}
              value={selectedDevice ?? spotifyDevices[0].id}
              onChange={(v) => setSelectedDevice(v)}
            />
          </Row>
        )}
        <Row
          title="If Spotify cannot play inside ASIO"
          subtitle="YouTube Music plays inside ASIO. The Spotify app uses more memory, but your listens count toward Spotify."
        >
          <Segmented<SpotifyFallback>
            ariaLabel="Spotify fallback source"
            options={[
              { val: 'ask', label: 'Ask' },
              { val: 'ytmusic', label: 'YouTube Music' },
              { val: 'app', label: 'Spotify app' }
            ]}
            value={settings.spotifyFallback}
            onChange={(v) => void updateSettings({ spotifyFallback: v })}
          />
        </Row>
        <Row title="Audio quality" subtitle="Higher quality uses more data.">
          <Segmented
            options={QUALITY_OPTIONS}
            value={settings.audioQuality}
            onChange={(v) => void updateSettings({ audioQuality: v })}
          />
        </Row>
        <Row title="Autoplay" subtitle="Keeps playing similar songs when the queue ends.">
          <Toggle
            label="Autoplay"
            checked={settings.autoplay}
            onChange={() => void updateSettings({ autoplay: !settings.autoplay })}
          />
        </Row>
        <Row title="Playback speed" subtitle="Does not apply when playing from Spotify.">
          <Segmented
            ariaLabel="Playback speed"
            options={SPEED_OPTIONS.map((r) => ({ val: r, label: `${r}x` }))}
            value={settings.playbackRate}
            onChange={(v) => void updateSettings({ playbackRate: v })}
          />
        </Row>
        <Row title="Sleep timer" subtitle="Pauses playback when the timer ends.">
          <Segmented<number>
            ariaLabel="Sleep timer duration"
            options={[
              { val: 0, label: 'Off' },
              { val: 15, label: '15 min' },
              { val: 30, label: '30 min' },
              { val: 60, label: '60 min' }
            ]}
            value={sleepMinutes}
            onChange={(v) => {
              setSleepMinutes(v);
              setSleepTimer(v || null);
            }}
          />
        </Row>
        <Row title="Automatically show lyrics" subtitle="Fetches lyrics when available for the current song.">
          <Toggle
            label="Automatically show lyrics"
            checked={settings.autoFetchLyrics}
            onChange={() => void updateSettings({ autoFetchLyrics: !settings.autoFetchLyrics })}
          />
        </Row>
      </Group>
    </>
  );
}

/* ---------------- Library ---------------- */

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
      <Header title="Library" subtitle="Choose which music appears in your library." />

      <Label>Connected accounts</Label>
      <Group>
        <Row
          title="Auto-sync library"
          subtitle="Syncs automatically on launch, when returning to the window, and in the background."
        >
          <Segmented
            options={SYNC_OPTIONS}
            value={library.syncStatus.autoSyncIntervalMinutes}
            onChange={(v) => void setAutoSyncInterval(v)}
          />
        </Row>
        <Row
          title="Auto-write and sync across accounts"
          subtitle="Automatically writes songs you like and playlists you create in ASIO or a connected account to your other connected accounts."
        >
          <Toggle
            label="Auto-write and sync across accounts"
            checked={settings.crossPlatformSync}
            onChange={() => void updateSettings({ crossPlatformSync: !settings.crossPlatformSync })}
          />
        </Row>
        <Row
          title="Sync now"
          subtitle={`${library.playlists.length} ${library.playlists.length === 1 ? 'playlist' : 'playlists'} · ${library.favorites.length} ${library.favorites.length === 1 ? 'like' : 'likes'}`}
        >
          <SecondaryButton
            disabled={!anyConnected || isSyncingAll}
            onClick={() => void syncAllPlatforms()}
          >
            <ArrowsClockwise size={14} className={isSyncingAll ? 'animate-spin' : ''} />
            {isSyncingAll ? 'Syncing…' : 'Sync'}
          </SecondaryButton>
        </Row>
        {failed > 0 && (
          <Row
            title="Some changes could not be saved"
            subtitle={`${failed} ${failed === 1 ? 'change' : 'changes'} could not be sent to other apps.`}
          >
            <SecondaryButton onClick={() => void retryFailedSync()}>Retry</SecondaryButton>
          </Row>
        )}
      </Group>

      <Label>My Computer</Label>
      <Group>
        <Row
          icon={<LocalMusicBadge size={34} />}
          title="Show music from My Computer"
          subtitle="Songs in selected folders are added to your library. Your files stay where they are."
        >
          <Toggle
            label="Show music from My Computer"
            checked={settings.localFilesEnabled}
            onChange={() => void updateSettings({ localFilesEnabled: !settings.localFilesEnabled })}
          />
        </Row>
        {settings.localFilesEnabled && (
          <>
            <Row
              title="Music folders and files"
              subtitle={`${library.localTracks.length} local ${library.localTracks.length === 1 ? 'song' : 'songs'} · ${library.localFolders.length} ${library.localFolders.length === 1 ? 'folder' : 'folders'}`}
            >
              <SecondaryButton onClick={() => void pickLocalFolder()}>
                <FolderOpen size={14} />
                Add folder
              </SecondaryButton>
              <SecondaryButton onClick={() => void pickLocalFiles()}>
                <FileAudio size={14} />
                Choose files
              </SecondaryButton>
              {library.localFolders.length > 0 && (
                <SecondaryButton onClick={() => void rescanLocalFolders()}>
                  <ArrowsClockwise size={14} />
                  Rescan
                </SecondaryButton>
              )}
            </Row>
            {library.localFolders.map((folder) => (
              <Row
                key={folder.path}
                icon={<FolderOpen size={18} className="text-asio-muted" />}
                title={folder.path}
                subtitle={`${folder.trackCount} ${folder.trackCount === 1 ? 'song' : 'songs'}`}
              >
                <SecondaryButton onClick={() => void removeLocalFolder(folder.path)}>
                  <Trash size={13} />
                  Remove
                </SecondaryButton>
              </Row>
            ))}
          </>
        )}
      </Group>
    </>
  );
}

/* ---------------- Advanced ---------------- */

function ApplicationTab() {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const openShortcuts = useAppStore((s) => s.toggleShortcutsModal);
  const rows: Array<{ key: 'closeToTray' | 'launchAtLogin' | 'globalMediaKeys' | 'lanControl'; title: string; subtitle: string }> = [
    { key: 'closeToTray', title: 'Keep playing in tray when closed', subtitle: 'Closing the window keeps ASIO running in the system tray.' },
    { key: 'launchAtLogin', title: 'Launch ASIO when Windows starts', subtitle: 'Available in the installed version.' },
    { key: 'globalMediaKeys', title: 'Keyboard media keys', subtitle: 'Play, next, and previous keys work even when ASIO is in the background.' },
    { key: 'lanControl', title: 'Local network device control', subtitle: 'Allows other ASIO devices on the same network to connect. Connection is unencrypted; turn off if unused.' }
  ];

  return (
    <>
      <Header title="App" subtitle="How ASIO behaves on Windows." />
      <Group>
        {rows.map((row) => (
          <Row key={row.key} title={row.title} subtitle={row.subtitle}>
            <Toggle
              label={row.title}
              checked={settings[row.key]}
              onChange={() => void updateSettings({ [row.key]: !settings[row.key] })}
            />
          </Row>
        ))}
        <Row title="Mini player" subtitle="Small always-on-top window. Also accessible from the top bar button.">
          <SecondaryButton onClick={() => void getAsioBridge().window.toggleMini()}>Toggle</SecondaryButton>
        </Row>
        <Row title="Keyboard shortcuts" subtitle="Full list of shortcuts (? key).">
          <SecondaryButton onClick={() => openShortcuts(true)}>Show</SecondaryButton>
        </Row>
      </Group>

      <Label>Devices</Label>
      {settings.lanControl ? (
        <DeviceControlPopover inline />
      ) : (
        <p className="text-[12.5px] text-asio-faint">Local network device control is off.</p>
      )}
    </>
  );
}

function AppearanceTab() {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);

  return (
    <>
      <Header title="Appearance" subtitle="Make ASIO yours. Changes apply immediately." />
      <Group>
        <Row title="Theme" subtitle="System follows your Windows setting.">
          <Segmented<ThemeMode>
            ariaLabel="Theme"
            options={[
              { val: 'dark', label: 'Dark' },
              { val: 'light', label: 'Light' },
              { val: 'system', label: 'System' }
            ]}
            value={settings.theme}
            onChange={(v) => void updateSettings({ theme: v })}
          />
        </Row>
        <Row title="Accent color" subtitle="Buttons and active items use this color.">
          <div role="radiogroup" aria-label="Accent color" className="flex flex-wrap gap-2">
            {(Object.keys(ACCENTS) as AccentColor[]).map((key) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={settings.accentColor === key}
                aria-label={ACCENTS[key].label}
                title={ACCENTS[key].label}
                onClick={() => void updateSettings({ accentColor: key })}
                style={{ backgroundColor: ACCENTS[key].dark }}
                className={`h-7 w-7 rounded-full transition-transform hover:scale-110 ${
                  settings.accentColor === key ? 'ring-2 ring-asio-text ring-offset-2 ring-offset-asio-surface' : ''
                }`}
              />
            ))}
          </div>
        </Row>
        <Row title="Compact list" subtitle="Shorter song rows so more songs fit on screen.">
          <Toggle
            label="Compact list"
            checked={settings.compactRows}
            onChange={() => void updateSettings({ compactRows: !settings.compactRows })}
          />
        </Row>
        <Row title="Reduce motion" subtitle="Disables transitions for smoother performance on older hardware.">
          <Toggle
            label="Reduce motion"
            checked={settings.reduceMotion}
            onChange={() => void updateSettings({ reduceMotion: !settings.reduceMotion })}
          />
        </Row>
      </Group>
    </>
  );
}

function AdvancedTab() {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const clearAudioCache = useAppStore((s) => s.clearAudioCache);

  return (
    <>
      <Header title="Advanced" subtitle="Connection, engine, diagnostics, and developer settings." />

      <Label>Connection settings</Label>
      <div className="space-y-3">
        <ConnectionSettings />
      </div>

      <Label>Audio and engine</Label>
      <Group>
        <Row title="Preferred audio format" subtitle="Auto is best in most cases.">
          <Segmented
            options={CODEC_OPTIONS}
            value={settings.preferredAudioCodec}
            onChange={(v) => void updateSettings({ preferredAudioCodec: v })}
          />
        </Row>
      </Group>

      <Label>Storage</Label>
      <Group>
        <Row title="Temporary files" subtitle="Cached audio chunks for faster playback startup.">
          <SecondaryButton onClick={() => void clearAudioCache()}>Clear</SecondaryButton>
        </Row>
      </Group>

      <SyncQueue />
      <RuntimeInfo />

      <DeveloperOptions />
      {settings.developerMode && <DeveloperTools />}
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
      <Label>Developer options</Label>
      <Group>
        <Row
          title="Developer mode"
          subtitle="Enables the bottom-right DEV panel, silent lock, and demo tools (Ctrl+Shift+G)."
        >
          <Toggle
            label="Developer mode"
            checked={settings.developerMode}
            onChange={() => void updateSettings({ developerMode: !settings.developerMode })}
          />
        </Row>
        {settings.developerMode && (
          <>
            <Row title="Silent lock" subtitle="Completely mutes audio output while developer mode is on.">
              <Toggle
                label="Silent lock"
                checked={settings.devSilentLock}
                onChange={() => void updateSettings({ devSilentLock: !settings.devSilentLock })}
              />
            </Row>
            <Row
              title="Show technical info"
              subtitle="Shows file format and platform icons in lists."
            >
              <Toggle
                label="Show technical info"
                checked={settings.showQualityBadge}
                onChange={() => void updateSettings({ showQualityBadge: !settings.showQualityBadge })}
              />
            </Row>
            <Row
              title="Detailed technical view"
              subtitle="Shows extra details in song info and source menu; requires the review step when transferring playlists."
            >
              <Toggle
                label="Detailed technical view"
                checked={settings.advancedMode}
                onChange={() => void updateSettings({ advancedMode: !settings.advancedMode })}
              />
            </Row>
            <Row
              title="Demo mode"
              subtitle={
                !isElectron
                  ? 'Demo mode is always on in preview.'
                  : 'Sample library, no real audio plays (Ctrl+Shift+D).'
              }
            >
              <Toggle
                label="Demo mode"
                checked={settings.demoMode}
                disabled={!isElectron}
                tone="amber"
                onChange={() => void updateSettings({ demoMode: !settings.demoMode })}
              />
            </Row>
          </>
        )}
      </Group>

      {settings.developerMode && (
        <>
          <Label>Demo simulation</Label>
          <Group>
            <Row
              title="Simulated network latency"
              subtitle={
                simulationOff
                  ? 'Can be changed when developer mode and demo mode are on.'
                  : 'Delays responses from the demo bridge.'
              }
            >
              <Segmented<DemoLatency>
                ariaLabel="Demo latency"
                options={LATENCY_OPTIONS}
                value={settings.demoLatencyMs}
                disabled={simulationOff}
                onChange={(v) => void updateSettings({ demoLatencyMs: v })}
              />
            </Row>
            <Row title="Simulate playback failure">
              <Toggle
                label="Simulate playback failure"
                checked={settings.demoFailPlayback}
                disabled={simulationOff}
                tone="amber"
                onChange={() => void updateSettings({ demoFailPlayback: !settings.demoFailPlayback })}
              />
            </Row>
            <Row title="Simulate sync failure">
              <Toggle
                label="Simulate sync failure"
                checked={settings.demoFailSync}
                disabled={simulationOff}
                tone="amber"
                onChange={() => void updateSettings({ demoFailSync: !settings.demoFailSync })}
              />
            </Row>
            <Row title="Demo data" subtitle="Resets the sample library to its initial state.">
              <SecondaryButton disabled={simulationOff} onClick={() => void resetDemoData()}>
                Reset demo data
              </SecondaryButton>
            </Row>
          </Group>
        </>
      )}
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
      showToast('Developer diagnostics copied to clipboard');
    } catch {
      showToast('Could not copy to clipboard.');
    }
  };

  return (
    <>
      <Label>Tools and recent events</Label>
      <Group>
        <Row
          title="Electron DevTools"
          subtitle={
            !isElectron
              ? 'Only available in the desktop app.'
              : 'Available when developer mode is on.'
          }
        >
          <SecondaryButton
            disabled={!isElectron || !settings.developerMode}
            onClick={() => void getAsioBridge().window.toggleDevTools()}
          >
            Open DevTools
          </SecondaryButton>
        </Row>
        <Row title="Diagnostics" subtitle="Copies settings, player state, and recent events.">
          <SecondaryButton onClick={() => void copyDiagnostics()}>
            <Copy size={13} />
            Copy diagnostics
          </SecondaryButton>
        </Row>
        <Row title="Recent events" subtitle={`${devLog.length} ${devLog.length === 1 ? 'entry' : 'entries'}`}>
          <SecondaryButton disabled={devLog.length === 0} onClick={clearDevLog}>
            Clear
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
      <Label>Sync queue</Label>
      <div className="space-y-3">
        <Group>
          <Row
            title={`${syncStatus.pendingCount} pending · ${syncStatus.failedCount} failed`}
            subtitle={
              syncStatus.lastSyncedAt
                ? `Last synced: ${new Date(syncStatus.lastSyncedAt).toLocaleString('en-US')}`
                : 'Not synced yet.'
            }
          >
            <SecondaryButton
              disabled={syncStatus.failedCount === 0}
              onClick={() => void retryFailedSync()}
            >
              Retry failed
            </SecondaryButton>
          </Row>
        </Group>
        <SyncHistory />
      </div>
    </>
  );
}

const ENGINE_LABELS = {
  html5: 'Built-in audio (HTML5)',
  spotify: 'Spotify',
  ytmusic: 'YouTube Music web player',
  remote: 'Remote device'
} as const;

/** Read-only runtime summary. Pairing code and local network address are not shown here. */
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
    ['Runtime', isElectron ? 'Electron (desktop)' : 'Browser preview'],
    ['Bridge', demoMode ? 'Demo bridge' : 'Live desktop bridge'],
    ['Active playback engine', ENGINE_LABELS[activeEngine]],
    ['Audio stream', streamLabel ?? 'Nothing playing'],
    [
      'Device control server',
      serverPort === null
        ? 'Unavailable'
        : `${demoMode ? 'Demo · ' : ''}Port ${serverPort} · ${paired.length} paired, ${paired.filter((d) => d.isOnline).length} online`
    ]
  ];

  return (
    <>
      <Label>Runtime</Label>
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
    showToast('Spotify Client ID saved.');
  };

  const connectManualApple = async () => {
    setAppleBusy(true);
    try {
      await connectAppleMusic(devToken, userToken, storefront);
      setDevToken('');
      setUserToken('');
    } catch (err) {
      logDev(
        `Manual Apple connection error: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
      showToast('Could not connect Apple Music. Check your credentials.');
    } finally {
      setAppleBusy(false);
    }
  };

  const inputCls =
    'w-full rounded-lg bg-asio-surface px-3 py-2 text-[13px] text-white placeholder-asio-faint outline-none focus:ring-1 focus:ring-white/50';

  return (
    <Disclosure
      title="Custom API connections"
      subtitle="Optional: Spotify Client ID, Google OAuth client, or manual Apple token entry"
    >
      <GoogleClientSetup />
      <div className="space-y-3 px-[18px] py-4">
        <div className="text-[12.5px] font-semibold text-asio-text">Spotify (OAuth PKCE)</div>
        <label className="block text-[12px] text-asio-faint" htmlFor="sp-client">
          Client ID (leave blank to use one-click web sign-in)
        </label>
        <div className="flex gap-2">
          <input
            id="sp-client"
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            placeholder="Optional Client ID"
            className={inputCls}
          />
          <SecondaryButton
            disabled={clientId.trim() === spotifyAuth.clientId}
            onClick={() => void saveClientId()}
          >
            Save
          </SecondaryButton>
        </div>
        <div className="flex items-center justify-between gap-2 rounded-lg bg-asio-surface px-3 py-2">
          <span className="truncate text-[12px] text-asio-muted">Redirect URI: {redirectUri}</span>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(redirectUri);
              showToast('URI copied');
            }}
            className="flex shrink-0 items-center gap-1 rounded-md bg-white/[0.08] px-2 py-1 text-[11.5px] text-white hover:bg-white/[0.14]"
          >
            <Copy size={12} />
            Copy
          </button>
        </div>

        <div className="pt-2 text-[12.5px] font-semibold text-asio-text">Apple Music (manual entry)</div>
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
            placeholder="us"
            aria-label="Region"
            className={inputCls}
          />
        </div>
        <SecondaryButton
          disabled={appleBusy || !devToken.trim() || !userToken.trim()}
          onClick={() => void connectManualApple()}
        >
          {appleBusy ? 'Connecting…' : 'Connect manually'}
        </SecondaryButton>
      </div>
    </Disclosure>
  );
}

/** Optional: official Google Cloud OAuth client for YouTube Music. */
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
      logDev(`Account connection error (ytmusic): ${message}`, 'error');
      setError(
        err instanceof Error
          ? youTubeErrorMessage(err)
          : 'Connection could not be completed. Sign in with your account in the login window and try again.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 px-[18px] py-4 text-[12.5px] text-asio-muted">
      <div className="font-semibold text-asio-text">YouTube Music (Google OAuth client)</div>
      {isConnected ? (
        <p>
          YouTube Music is connected. To use a different client, disconnect it first from the
          Connections tab.
        </p>
      ) : (
        <>
          <p>
            If you only want to add a playlist, no setup is needed: paste the playlist link in the
            Connections tab. To use an official Google client, a one-time setup is required:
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
                  Open page
                </a>
              </li>
            ))}
          </ol>
          <label
            className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-asio-text px-4 text-[13px] font-medium text-asio-bg focus-within:ring-2 focus-within:ring-white/50 ${
              busy ? 'pointer-events-none opacity-40' : ''
            }`}
          >
            {busy ? 'Waiting for sign-in…' : 'Select downloaded JSON file and sign in'}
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
      ? 'Liked'
      : type === 'UNLIKE'
        ? 'Unliked'
        : type === 'ADD_TO_PLAYLIST'
          ? 'Added to playlist'
          : 'Removed from playlist';

  return (
    <Disclosure
      title="Change history"
      subtitle="Recent changes sent to Spotify and Apple Music"
    >
      <div className="space-y-1 px-[18px] py-3">
        {jobs.length === 0 ? (
          <div className="py-2 text-[12.5px] text-asio-faint">No entries yet.</div>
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

/* ---------------- Shared components ---------------- */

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
  footer,
  children
}: {
  icon?: ReactNode;
  title: string;
  subtitle?: string;
  footer?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="px-[18px] py-[13px]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          {icon && <div className="shrink-0">{icon}</div>}
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-medium text-asio-text">{title}</div>
            {subtitle && (
              <div className="mt-0.5 text-[12.5px] leading-snug text-asio-faint">{subtitle}</div>
            )}
          </div>
        </div>
        {children && (
          <div className="flex max-w-full flex-wrap items-center gap-2 sm:shrink-0">{children}</div>
        )}
      </div>
      {footer}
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
      className="flex max-w-full flex-wrap gap-0.5 rounded-lg bg-white/[0.06] p-[3px]"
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
