import { WEB_REMOTE_ACTIONS, webRemotePage, webRemoteState } from './webRemote';
import { t } from '../i18n';
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import NodeWebSocket, { WebSocketServer } from 'ws';
import type {
  AsioRemoteDevice,
  DeviceControlLocalInfo,
  LanLibraryBundle,
  PairedDeviceRecord,
  RemoteCommandPayload,
  RemoteDevicePlatform,
  RemotePlaybackState,
  Track
} from '../types';
import { isLocalNetworkAddress } from './lanGuard';
import { getAudioMimeType } from './localMusic';
import { sanitizePeerTrack, stripLanTrackTransport, type LocalDataStore } from './store';

const UDP_PORT = 43824;
const MULTICAST_ADDR = '239.255.65.83';
const HTTP_PORT_START = 43825;
const HTTP_PORT_END = 43835;
const DISCOVER_INTERVAL_MS = 10_000;
const PEER_STALE_MS = 35_000;
const PAIR_MAX_ATTEMPTS = 5;
const PAIR_WINDOW_MS = 60_000;
// Shared limit across devices to prevent attempts from being made by changing IPs.
const PAIR_GLOBAL_MAX_ATTEMPTS = 20;
const PAIR_GLOBAL_WINDOW_MS = 10 * 60_000;
const PAIR_BODY_LIMIT = 8 * 1024;
const BODY_LIMIT = 8 * 1024 * 1024;

interface DiscoveredPeer {
  deviceId: string;
  deviceName: string;
  platform: RemoteDevicePlatform;
  host: string;
  port: number;
  lastSeenAt: number;
}

interface OutboundPeerSocket {
  ws: NodeWebSocket | null;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  host: string;
  port: number;
  token: string;
}

function constantTimePinEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a.trim(), 'utf8');
  const bufB = Buffer.from(b.trim(), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** Command received from a paired device; file paths on tracks are discarded. */
function sanitizePeerCommand(command: RemoteCommandPayload): RemoteCommandPayload {
  const { track, tracks, ...rest } = command;
  return {
    ...rest,
    ...(track ? { track: sanitizePeerTrack(track) } : {}),
    ...(Array.isArray(tracks) ? { tracks: tracks.filter(Boolean).map(sanitizePeerTrack) } : {})
  };
}

/** Playback state reported by a paired device; clear tracks because the UI can save them. */
function sanitizePeerState(state: RemotePlaybackState): RemotePlaybackState {
  return {
    ...state,
    currentTrack: state.currentTrack ? sanitizePeerTrack(state.currentTrack) : null,
    queue: Array.isArray(state.queue) ? state.queue.filter(Boolean).map(sanitizePeerTrack) : []
  };
}

/**
 * ASIO clients do not send `Origin`; requests with an origin come from a webpage.
 * Addresses outside the local network are also rejected.
 */
function isAllowedLanClient(req: http.IncomingMessage): boolean {
  return !req.headers.origin && isLocalNetworkAddress(req.socket.remoteAddress ?? '');
}

/**
 * The browser remote sends an Origin header on POST. Accept it only when it is this server addressed by
 * IP, so a website (including a DNS-rebinding one) cannot reach these routes.
 */
function isAllowedWebRemote(req: http.IncomingMessage): boolean {
  const host = req.headers.host ?? '';
  if (!/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(host)) return false;
  if (req.headers.origin && req.headers.origin !== `http://${host}`) return false;
  return isLocalNetworkAddress(req.socket.remoteAddress ?? '');
}

function isShortText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 200;
}

function getLocalIpv4Addresses(): Array<{ address: string; netmask: string; broadcast: string }> {
  const result: Array<{ address: string; netmask: string; broadcast: string }> = [];
  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    for (const info of entries ?? []) {
      if (info.family !== 'IPv4' || info.internal) continue;
      const ipParts = info.address.split('.').map(Number);
      const maskParts = info.netmask.split('.').map(Number);
      if (ipParts.length === 4 && maskParts.length === 4) {
        const bcast = ipParts.map((p, i) => (p | (~maskParts[i] & 255)) & 255).join('.');
        result.push({ address: info.address, netmask: info.netmask, broadcast: bcast });
      } else {
        result.push({ address: info.address, netmask: info.netmask, broadcast: '255.255.255.255' });
      }
    }
  }
  const rank = (ip: string) =>
    ip.startsWith('192.168.') ? 0 : /^(10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip) ? 1 : ip.startsWith('169.254.') ? 3 : 2;
  return result.sort((a, b) => rank(a.address) - rank(b.address));
}

function pickLocalIpForPeer(peerHost: string): string {
  const addrs = getLocalIpv4Addresses();
  if (addrs.length === 0) return '127.0.0.1';
  const peerPrefix = peerHost.split('.').slice(0, 3).join('.');
  const sameSubnet = addrs.find((a) => a.address.startsWith(`${peerPrefix}.`));
  return (sameSubnet ?? addrs[0]).address;
}

export class DeviceControlService {
  private httpServer: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private udpSocket: dgram.Socket | null = null;
  private discoverTimer: ReturnType<typeof setInterval> | null = null;
  private httpPort = HTTP_PORT_START;
  /** Browser remote logins; cleared when the code changes or the app restarts. */
  private readonly webSessions = new Set<string>();

  private readonly discovered = new Map<string, DiscoveredPeer>();
  private readonly peerStates = new Map<string, RemotePlaybackState>();
  private readonly outboundSockets = new Map<string, OutboundPeerSocket>();
  private readonly inboundClients = new Map<NodeWebSocket, PairedDeviceRecord>();
  private readonly pairAttempts = new Map<string, { count: number; resetAt: number }>();
  private globalPairFailures = { count: 0, resetAt: 0 };

  private localState: RemotePlaybackState | null = null;
  private onDevicesUpdated?: (devices: AsioRemoteDevice[]) => void;
  private onIncomingCommand?: (command: RemoteCommandPayload, fromDeviceId?: string) => void;
  private onLibraryMerged?: () => void;

  constructor(private readonly store: LocalDataStore) {}

  async start(callbacks: {
    onDevicesUpdated?: (devices: AsioRemoteDevice[]) => void;
    onIncomingCommand?: (command: RemoteCommandPayload, fromDeviceId?: string) => void;
    onLibraryMerged?: () => void;
  }): Promise<void> {
    this.onDevicesUpdated = callbacks.onDevicesUpdated;
    this.onIncomingCommand = callbacks.onIncomingCommand;
    this.onLibraryMerged = callbacks.onLibraryMerged;

    const id = this.store.getDeviceControlIdentity();
    this.localState = {
      deviceId: id.deviceId,
      deviceName: id.deviceName,
      platform: 'desktop',
      currentTrack: null,
      queue: [],
      currentIndex: -1,
      isPlaying: false,
      isBuffering: false,
      currentTimeMs: 0,
      durationMs: 0,
      volume: this.store.getSettings().volume,
      isMuted: this.store.getSettings().isMuted,
      isShuffled: this.store.getSettings().isShuffled,
      repeatMode: this.store.getSettings().repeatMode,
      activeSource: 'ytmusic',
      updatedAt: Date.now()
    };

    await this.startHttpAndWsServer();
    this.startUdpDiscovery();
    this.connectAllPairedPeers();
    this.emitDevicesUpdated();
  }

  dispose(): void {
    if (this.discoverTimer) {
      clearInterval(this.discoverTimer);
      this.discoverTimer = null;
    }
    for (const sock of this.outboundSockets.values()) {
      if (sock.reconnectTimer) clearTimeout(sock.reconnectTimer);
      try {
        sock.ws?.close();
      } catch {
        // ignore
      }
    }
    this.outboundSockets.clear();
    for (const ws of this.inboundClients.keys()) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
    this.inboundClients.clear();
    try {
      this.wss?.close();
    } catch {
      // ignore
    }
    this.wss = null;
    try {
      this.httpServer?.close();
    } catch {
      // ignore
    }
    this.httpServer = null;
    try {
      this.udpSocket?.close();
    } catch {
      // ignore
    }
    this.udpSocket = null;
  }

  getLocalInfo(): DeviceControlLocalInfo {
    const id = this.store.getDeviceControlIdentity();
    return {
      deviceId: id.deviceId,
      deviceName: id.deviceName,
      platform: 'desktop',
      port: this.httpPort,
      pin: id.pin,
      addresses: getLocalIpv4Addresses().map((a) => a.address)
    };
  }

  regeneratePin(): DeviceControlLocalInfo {
    this.webSessions.clear();
    this.store.regenerateDeviceControlPin();
    return this.getLocalInfo();
  }

  getDevices(): AsioRemoteDevice[] {
    const now = Date.now();
    const pairedMap = new Map(this.store.getPairedDevices().map((p) => [p.deviceId, p]));
    const result = new Map<string, AsioRemoteDevice>();

    for (const [deviceId, peer] of this.discovered.entries()) {
      const paired = pairedMap.get(deviceId);
      const isFresh = now - peer.lastSeenAt < PEER_STALE_MS;
      const wsConnected = this.outboundSockets.get(deviceId)?.ws?.readyState === NodeWebSocket.OPEN;
      result.set(deviceId, {
        deviceId,
        deviceName: peer.deviceName,
        platform: peer.platform,
        host: peer.host,
        port: peer.port,
        isPaired: Boolean(paired),
        isOnline: isFresh || wsConnected,
        lastSeenAt: peer.lastSeenAt,
        playbackState: this.peerStates.get(deviceId) ?? null
      });
    }

    for (const paired of pairedMap.values()) {
      if (result.has(paired.deviceId)) continue;
      const wsConnected =
        this.outboundSockets.get(paired.deviceId)?.ws?.readyState === NodeWebSocket.OPEN;
      result.set(paired.deviceId, {
        deviceId: paired.deviceId,
        deviceName: paired.deviceName,
        platform: paired.platform,
        host: paired.host,
        port: paired.port,
        isPaired: true,
        isOnline: wsConnected,
        lastSeenAt: paired.pairedAt,
        playbackState: this.peerStates.get(paired.deviceId) ?? null
      });
    }

    return Array.from(result.values()).sort((a, b) => {
      if (a.isPaired !== b.isPaired) return a.isPaired ? -1 : 1;
      if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
      return a.deviceName.localeCompare(b.deviceName, 'tr');
    });
  }

  refreshDiscovery(): AsioRemoteDevice[] {
    this.broadcastUdp('ASIO_DISCOVER');
    for (const paired of this.store.getPairedDevices()) {
      this.ensureOutboundSocket(paired);
    }
    return this.getDevices();
  }

  reportLocalState(patch: Partial<RemotePlaybackState>): void {
    const id = this.store.getDeviceControlIdentity();
    const base: RemotePlaybackState = this.localState ?? {
      deviceId: id.deviceId,
      deviceName: id.deviceName,
      platform: 'desktop',
      currentTrack: null,
      queue: [],
      currentIndex: -1,
      isPlaying: false,
      isBuffering: false,
      currentTimeMs: 0,
      durationMs: 0,
      volume: 0.85,
      isMuted: false,
      isShuffled: false,
      repeatMode: 'off',
      activeSource: 'ytmusic',
      updatedAt: Date.now()
    };
    this.localState = {
      ...base,
      ...patch,
      deviceId: id.deviceId,
      deviceName: id.deviceName,
      platform: 'desktop',
      updatedAt: Date.now()
    };
    this.broadcastStateToInboundClients();
  }

  async pairWithPeer(host: string, port: number, pin: string): Promise<AsioRemoteDevice> {
    const cleanHost = host.trim();
    const cleanPin = pin.trim();
    if (!cleanHost || !/^\d{6}$/.test(cleanPin)) {
      throw new Error(t('Enter a valid IP address and 6-digit pairing code.'));
    }

    const identity = this.store.getDeviceControlIdentity();
    const reverseToken = crypto.randomBytes(32).toString('hex');
    const resp = await fetch(`http://${cleanHost}:${port}/api/pair`, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: identity.deviceId,
        deviceName: identity.deviceName,
        platform: 'desktop',
        httpPort: this.httpPort,
        pin: cleanPin,
        reverseToken
      }),
      signal: AbortSignal.timeout(8_000)
    });

    if (!resp.ok) {
      const errBody = (await resp.json().catch(() => ({}))) as { error?: string };
      throw new Error(errBody.error || t('Pairing failed (HTTP {0}).', resp.status));
    }

    const data = (await resp.json()) as {
      ok: boolean;
      deviceId: string;
      deviceName: string;
      platform: RemoteDevicePlatform;
      httpPort: number;
      token: string;
    };

    const record: PairedDeviceRecord = {
      deviceId: data.deviceId,
      deviceName: data.deviceName,
      platform: data.platform,
      host: cleanHost,
      port: data.httpPort || port,
      incomingToken: reverseToken,
      outgoingToken: data.token,
      pairedAt: Date.now()
    };
    this.store.upsertPairedDevice(record);
    this.discovered.set(data.deviceId, {
      deviceId: data.deviceId,
      deviceName: data.deviceName,
      platform: data.platform,
      host: cleanHost,
      port: record.port,
      lastSeenAt: Date.now()
    });
    this.ensureOutboundSocket(record);
    await this.fetchPeerState(record).catch(() => null);
    this.emitDevicesUpdated();

    return (
      this.getDevices().find((d) => d.deviceId === data.deviceId) ?? {
        deviceId: record.deviceId,
        deviceName: record.deviceName,
        platform: record.platform,
        host: record.host,
        port: record.port,
        isPaired: true,
        isOnline: true,
        lastSeenAt: Date.now(),
        playbackState: this.peerStates.get(record.deviceId) ?? null
      }
    );
  }

  unpairDevice(deviceId: string): AsioRemoteDevice[] {
    this.store.removePairedDevice(deviceId);
    for (const [ws, peer] of this.inboundClients) {
      if (peer.deviceId === deviceId) {
        this.inboundClients.delete(ws);
        ws.terminate();
      }
    }
    const sock = this.outboundSockets.get(deviceId);
    if (sock) {
      if (sock.reconnectTimer) clearTimeout(sock.reconnectTimer);
      try {
        sock.ws?.close();
      } catch {
        // ignore
      }
      this.outboundSockets.delete(deviceId);
    }
    this.peerStates.delete(deviceId);
    this.emitDevicesUpdated();
    return this.getDevices();
  }

  async sendCommand(deviceId: string, command: RemoteCommandPayload): Promise<RemotePlaybackState | null> {
    const paired = this.store.getPairedDevices().find((d) => d.deviceId === deviceId);
    if (!paired) {
      throw new Error(t('This device has not been paired yet.'));
    }

    const preparedCommand = this.prepareCommandTracksForPeer(paired, command);
    const resp = await fetch(`http://${paired.host}:${paired.port}/api/command`, {
      redirect: 'error',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${paired.outgoingToken}`
      },
      body: JSON.stringify(preparedCommand),
      signal: AbortSignal.timeout(8_000)
    });

    if (!resp.ok) {
      throw new Error(t('Could not send device command (HTTP {0}).', resp.status));
    }

    const data = (await resp.json()) as { ok: boolean; state?: RemotePlaybackState };
    if (data.state) {
      const state = sanitizePeerState(data.state);
      this.peerStates.set(deviceId, state);
      this.emitDevicesUpdated();
      return state;
    }
    return null;
  }

  async syncLibraryWithPeer(deviceId: string): Promise<{ favoriteCount: number; playlistCount: number }> {
    const paired = this.store.getPairedDevices().find((d) => d.deviceId === deviceId);
    if (!paired) {
      throw new Error(t('This device has not been paired yet.'));
    }

    const pullResp = await fetch(`http://${paired.host}:${paired.port}/api/library`, {
      redirect: 'error',
      headers: { Authorization: `Bearer ${paired.outgoingToken}` },
      signal: AbortSignal.timeout(15_000)
    });
    if (!pullResp.ok) {
      throw new Error(t('Could not retrieve the paired device\'s library (HTTP {0}).', pullResp.status));
    }
    const peerBundle = (await pullResp.json()) as LanLibraryBundle;
    const localMerged = this.store.mergeLanLibraryBundle(peerBundle);

    const localBundle = this.store.exportLanLibraryBundle();
    await fetch(`http://${paired.host}:${paired.port}/api/library/merge`, {
      redirect: 'error',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${paired.outgoingToken}`
      },
      body: JSON.stringify(localBundle),
      signal: AbortSignal.timeout(15_000)
    }).catch(() => null);

    this.onLibraryMerged?.();
    return localMerged;
  }

  private prepareCommandTracksForPeer(
    paired: PairedDeviceRecord,
    command: RemoteCommandPayload
  ): RemoteCommandPayload {
    const mapTrack = (track: Track) =>
      this.shareTrackWithPeer(this.store.getTrack(track.canonicalId) ?? track, paired);

    return {
      ...command,
      ...(command.track ? { track: mapTrack(command.track) } : {}),
      ...(command.tracks ? { tracks: command.tracks.map(mapTrack) } : {})
    };
  }

  private shareTrackWithPeer(track: Track, peer: PairedDeviceRecord): Track {
    const metadata = stripLanTrackTransport(track);
    if (!this.store.getShareableLocalPath(track.canonicalId)) return metadata;
    const query = new URLSearchParams({
      id: track.canonicalId,
      token: this.streamToken(peer, track.canonicalId)
    });
    const host = pickLocalIpForPeer(peer.host);
    const remoteStreamUrl = `http://${host}:${this.httpPort}/api/stream?${query}`;
    return { ...metadata, remoteStreamUrl };
  }

  private streamToken(peer: PairedDeviceRecord, canonicalId: string): string {
    return crypto.createHmac('sha256', peer.incomingToken)
      .update('asio:stream:v1\0')
      .update(canonicalId)
      .digest('hex');
  }

  private sanitizeStateForPeer(state: RemotePlaybackState, peer: PairedDeviceRecord): RemotePlaybackState {
    return {
      ...state,
      currentTrack: state.currentTrack ? this.shareTrackWithPeer(state.currentTrack, peer) : null,
      queue: state.queue.map((track) => this.shareTrackWithPeer(track, peer))
    };
  }

  private async startHttpAndWsServer(): Promise<void> {
    for (let port = HTTP_PORT_START; port <= HTTP_PORT_END; port++) {
      const bound = await new Promise<boolean>((resolve) => {
        const server = http.createServer((req, res) => {
          void this.handleHttpRequest(req, res);
        });
        server.once('error', () => resolve(false));
        server.listen(port, '0.0.0.0', () => {
          this.httpServer = server;
          this.httpPort = port;
          resolve(true);
        });
      });
      if (bound) break;
    }

    if (!this.httpServer) {
      throw new Error(t('Could not open the Device Control System HTTP port.'));
    }

    this.wss = new WebSocketServer({ noServer: true });
    this.httpServer.on('upgrade', (req, socket, head) => {
      try {
        const url = new URL(req.url ?? '/', `http://127.0.0.1:${this.httpPort}`);
        if (url.pathname !== '/ws' || !isAllowedLanClient(req)) {
          socket.destroy();
          return;
        }
        const token = url.searchParams.get('token') ?? '';
        const peer = this.findPeerByIncomingToken(token);
        if (!peer) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        this.wss!.handleUpgrade(req, socket, head, (ws) => {
          this.inboundClients.set(ws, peer);
          if (this.localState) {
            ws.send(
              JSON.stringify({
                type: 'STATE',
                state: this.sanitizeStateForPeer(this.localState, peer)
              })
            );
          }
          ws.on('message', (raw) => {
            if (!this.isCurrentPeer(peer)) {
              ws.terminate();
              return;
            }
            try {
              const msg = JSON.parse(String(raw)) as {
                type?: string;
                command?: RemoteCommandPayload;
              };
              if (msg.type === 'PING') {
                ws.send(JSON.stringify({ type: 'PONG' }));
              } else if (msg.type === 'COMMAND' && msg.command) {
                this.onIncomingCommand?.(sanitizePeerCommand(msg.command), peer.deviceId);
              }
            } catch {
              // ignore malformed WS frames
            }
          });
          ws.on('close', () => {
            this.inboundClients.delete(ws);
          });
        });
      } catch {
        socket.destroy();
      }
    });
  }

  private findPeerByIncomingToken(token: string): PairedDeviceRecord | undefined {
    if (!token) return undefined;
    return this.store.getPairedDevices().find((p) => p.incomingToken === token);
  }

  private isCurrentPeer(peer: PairedDeviceRecord): boolean {
    return this.findPeerByIncomingToken(peer.incomingToken)?.deviceId === peer.deviceId;
  }

  private authenticateRequest(req: http.IncomingMessage, url: URL): PairedDeviceRecord | null {
    const auth = req.headers.authorization;
    const bearer = auth?.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (bearer) return this.findPeerByIncomingToken(bearer) ?? null;
    if (req.method !== 'GET' || url.pathname !== '/api/stream') return null;
    const token = url.searchParams.get('token') ?? '';
    if (!/^[a-f0-9]{64}$/.test(token)) return null;
    const received = Buffer.from(token, 'hex');
    const canonicalId = url.searchParams.get('id') ?? '';
    return this.store.getPairedDevices().find((peer) =>
      crypto.timingSafeEqual(received, Buffer.from(this.streamToken(peer, canonicalId), 'hex'))
    ) ?? null;
  }

  /** Counts failed codes per address and overall; the app and the browser remote share the limit. */
  private checkPin(remoteIp: string, pin: unknown): 'ok' | 'wrong' | 'limited' {
    const now = Date.now();
    const attempt = this.pairAttempts.get(remoteIp);
    const globalFailures = now < this.globalPairFailures.resetAt ? this.globalPairFailures.count : 0;
    if (
      globalFailures >= PAIR_GLOBAL_MAX_ATTEMPTS ||
      (attempt && now < attempt.resetAt && attempt.count >= PAIR_MAX_ATTEMPTS)
    ) {
      return 'limited';
    }
    if (typeof pin !== 'string' || !constantTimePinEqual(pin, this.store.getDeviceControlIdentity().pin)) {
      const prevCount = attempt && now < attempt.resetAt ? attempt.count : 0;
      this.pairAttempts.set(remoteIp, { count: prevCount + 1, resetAt: now + PAIR_WINDOW_MS });
      this.globalPairFailures = {
        count: globalFailures + 1,
        resetAt: globalFailures ? this.globalPairFailures.resetAt : now + PAIR_GLOBAL_WINDOW_MS
      };
      return 'wrong';
    }
    this.pairAttempts.delete(remoteIp);
    return 'ok';
  }

  private isCurrentFavorite(): boolean {
    const id = this.localState?.currentTrack?.canonicalId;
    return Boolean(id) && this.store.getLibrarySnapshot().favorites.some((track) => track.canonicalId === id);
  }

  private async handleWebRemote(req: http.IncomingMessage, res: http.ServerResponse, path: string): Promise<void> {
    if (!isAllowedWebRemote(req)) {
      this.sendJson(res, 403, { error: t('This request is not allowed.') });
      return;
    }
    if (req.method === 'GET' && path === '/') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src https:; connect-src 'self'; form-action 'none'; frame-ancestors 'none'"
      });
      res.end(webRemotePage());
      return;
    }
    if (req.method === 'POST' && path === '/api/web/login') {
      const body = (await this.readJsonBody(req, PAIR_BODY_LIMIT)) as { pin?: unknown };
      const result = this.checkPin((req.socket.remoteAddress ?? '').replace(/^::ffff:/, ''), body.pin);
      if (result !== 'ok') {
        this.sendJson(res, result === 'limited' ? 429 : 403, { error: t('Incorrect pairing code.') });
        return;
      }
      const token = crypto.randomBytes(32).toString('hex');
      this.webSessions.add(token);
      this.sendJson(res, 200, { token });
      return;
    }
    const token = req.headers.authorization?.slice('Bearer '.length) ?? '';
    if (!this.webSessions.has(token)) {
      this.sendJson(res, 401, { error: t('Unauthorized device access.') });
      return;
    }
    if (req.method === 'GET' && path === '/api/web/state') {
      this.sendJson(res, 200, webRemoteState(this.localState, this.isCurrentFavorite()));
      return;
    }
    if (req.method === 'POST' && path === '/api/web/command') {
      const { action, positionMs, volume } = (await this.readJsonBody(req, PAIR_BODY_LIMIT)) as RemoteCommandPayload;
      if (!WEB_REMOTE_ACTIONS.has(action)) {
        this.sendJson(res, 400, { error: t('Missing command.') });
        return;
      }
      this.onIncomingCommand?.({ action, positionMs, volume }, 'web-remote');
      this.sendJson(res, 200, { ok: true });
      return;
    }
    res.writeHead(404);
    res.end();
  }

  private async handleHttpRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): Promise<void> {
    const path = (req.url ?? '/').split('?')[0];
    if (path === '/' || path.startsWith('/api/web/')) {
      await this.handleWebRemote(req, res, path).catch(() => this.sendJson(res, 500, { error: t('Server error') }));
      return;
    }

    if (!isAllowedLanClient(req)) {
      this.sendJson(res, 403, { error: t('This request is not allowed.') });
      return;
    }

    let url: URL;
    try {
      url = new URL(req.url ?? '/', `http://127.0.0.1:${this.httpPort}`);
    } catch {
      this.sendJson(res, 400, { error: 'Bad request.' });
      return;
    }
    const remoteIp = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');

    try {
      if (req.method === 'GET' && url.pathname === '/api/info') {
        const id = this.store.getDeviceControlIdentity();
        this.sendJson(res, 200, {
          v: 1,
          deviceId: id.deviceId,
          deviceName: id.deviceName,
          platform: 'desktop',
          httpPort: this.httpPort,
          requiresPin: true
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/pair') {
        const body = (await this.readJsonBody(req, PAIR_BODY_LIMIT)) as {
          deviceId?: string;
          deviceName?: string;
          platform?: RemoteDevicePlatform;
          httpPort?: number;
          pin?: string;
          reverseToken?: string;
        };
        const pinResult = this.checkPin(remoteIp, body.pin);
        if (pinResult !== 'ok') {
          this.sendJson(res, pinResult === 'limited' ? 429 : 403, {
            error: pinResult === 'limited' ? t('Too many failed attempts. Try again later.') : t('Incorrect pairing code.')
          });
          return;
        }
        const identity = this.store.getDeviceControlIdentity();

        if (!isShortText(body.deviceId) || !isShortText(body.reverseToken)) {
          this.sendJson(res, 400, { error: t('Missing device information.') });
          return;
        }

        const incomingToken = crypto.randomBytes(32).toString('hex');
        const record: PairedDeviceRecord = {
          deviceId: body.deviceId,
          deviceName: isShortText(body.deviceName) ? body.deviceName : t('ASIO device'),
          platform: body.platform === 'android' ? 'android' : 'desktop',
          host: remoteIp || '127.0.0.1',
          port: Number(body.httpPort) || HTTP_PORT_START,
          incomingToken,
          outgoingToken: body.reverseToken,
          pairedAt: Date.now()
        };
        this.store.upsertPairedDevice(record);
        this.discovered.set(record.deviceId, {
          deviceId: record.deviceId,
          deviceName: record.deviceName,
          platform: record.platform,
          host: record.host,
          port: record.port,
          lastSeenAt: Date.now()
        });
        this.ensureOutboundSocket(record);
        this.emitDevicesUpdated();

        this.sendJson(res, 200, {
          ok: true,
          deviceId: identity.deviceId,
          deviceName: identity.deviceName,
          platform: 'desktop',
          httpPort: this.httpPort,
          token: incomingToken
        });
        return;
      }

      const peer = this.authenticateRequest(req, url);
      if (!peer) {
        this.sendJson(res, 401, { error: t('Unauthorized device access.') });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/state') {
        this.sendJson(
          res,
          200,
          this.localState ? this.sanitizeStateForPeer(this.localState, peer) : {}
        );
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/command') {
        const command = (await this.readJsonBody(req)) as RemoteCommandPayload;
        if (!this.isCurrentPeer(peer)) {
          this.sendJson(res, 401, { error: t('Unauthorized device access.') });
          return;
        }
        if (!command?.action) {
          this.sendJson(res, 400, { error: t('Missing command.') });
          return;
        }
        this.onIncomingCommand?.(sanitizePeerCommand(command), peer.deviceId);
        this.sendJson(res, 200, {
          ok: true,
          state: this.localState ? this.sanitizeStateForPeer(this.localState, peer) : null
        });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/library') {
        this.sendJson(res, 200, this.store.exportLanLibraryBundle());
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/library/merge') {
        const bundle = (await this.readJsonBody(req)) as LanLibraryBundle;
        if (!this.isCurrentPeer(peer)) {
          this.sendJson(res, 401, { error: t('Unauthorized device access.') });
          return;
        }
        const result = this.store.mergeLanLibraryBundle(bundle);
        this.onLibraryMerged?.();
        this.sendJson(res, 200, { ok: true, ...result });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/stream') {
        const canonicalId = url.searchParams.get('id') ?? '';
        const filePath = this.store.getShareableLocalPath(canonicalId);
        if (!filePath) {
          res.writeHead(404);
          res.end('Track not found');
          return;
        }
        this.serveLocalFileWithRange(filePath, req, res);
        return;
      }

      res.writeHead(404);
      res.end();
    } catch {
      // Omit details because the error message may contain a file path.
      this.sendJson(res, 500, { error: t('Server error') });
    }
  }

  private serveLocalFileWithRange(
    filePath: string,
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): void {
    const stat = fs.statSync(filePath);
    const total = stat.size;
    const mimeType = getAudioMimeType(filePath);
    const range = req.headers.range;

    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/i.exec(range);
      if (m) {
        const start = m[1] ? Number.parseInt(m[1], 10) : 0;
        const end = m[2] ? Math.min(Number.parseInt(m[2], 10), total - 1) : total - 1;
        if (start >= total || start > end) {
          res.writeHead(416, { 'Content-Range': `bytes */${total}` });
          res.end();
          return;
        }
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(end - start + 1),
          'Content-Type': mimeType
        });
        const stream = fs.createReadStream(filePath, { start, end });
        stream.on('error', () => res.destroy());
        req.on('close', () => stream.destroy());
        stream.pipe(res);
        return;
      }
    }

    res.writeHead(200, {
      'Accept-Ranges': 'bytes',
      'Content-Length': String(total),
      'Content-Type': mimeType
    });
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => res.destroy());
    req.on('close', () => stream.destroy());
    stream.pipe(res);
  }

  private startUdpDiscovery(): void {
    try {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      this.udpSocket = sock;

      sock.on('message', (msg, rinfo) => {
        try {
          const data = JSON.parse(msg.toString('utf8')) as {
            type?: string;
            deviceId?: string;
            deviceName?: string;
            platform?: RemoteDevicePlatform;
            httpPort?: number;
          };
          const selfId = this.store.getDeviceControlIdentity().deviceId;
          if (!data.deviceId || data.deviceId === selfId) return;

          if (data.type === 'ASIO_DISCOVER' || data.type === 'ASIO_HERE') {
            const port = Number(data.httpPort) || HTTP_PORT_START;
            this.recordDiscovery({
              deviceId: data.deviceId,
              deviceName: data.deviceName || t('ASIO device'),
              platform: data.platform === 'android' ? 'android' : 'desktop',
              host: rinfo.address,
              port,
              lastSeenAt: Date.now()
            });

            if (data.type === 'ASIO_DISCOVER') {
              this.sendUdpReply(rinfo.address, rinfo.port);
            }
          }
        } catch {
          // ignore malformed UDP packet
        }
      });

      sock.on('error', () => {
        // Non-fatal if UDP port is busy
      });

      sock.bind(UDP_PORT, () => {
        try {
          sock.setBroadcast(true);
          sock.addMembership(MULTICAST_ADDR);
        } catch {
          // ignore multicast join failure on restricted interfaces
        }
        this.broadcastUdp('ASIO_DISCOVER');
        this.discoverTimer = setInterval(() => {
          this.broadcastUdp('ASIO_DISCOVER');
        }, DISCOVER_INTERVAL_MS);
      });
    } catch {
      // Non-fatal outside LAN
    }
  }

  private recordDiscovery(peer: DiscoveredPeer): void {
    const paired = this.store.getPairedDevices().find((device) => device.deviceId === peer.deviceId);
    if (paired && (paired.host !== peer.host || paired.port !== peer.port)) return;
    const previous = this.discovered.get(peer.deviceId);
    const discovered = paired ? { ...peer, deviceName: paired.deviceName, platform: paired.platform } : peer;
    this.discovered.set(peer.deviceId, discovered);
    if (paired) this.ensureOutboundSocket(paired);
    if (!previous || previous.host !== discovered.host || previous.port !== discovered.port ||
        previous.deviceName !== discovered.deviceName ||
        discovered.lastSeenAt - previous.lastSeenAt >= PEER_STALE_MS) {
      this.emitDevicesUpdated();
    }
  }

  private buildUdpPacket(type: 'ASIO_DISCOVER' | 'ASIO_HERE'): Buffer {
    const id = this.store.getDeviceControlIdentity();
    return Buffer.from(
      JSON.stringify({
        type,
        v: 1,
        deviceId: id.deviceId,
        deviceName: id.deviceName,
        platform: 'desktop',
        httpPort: this.httpPort
      }),
      'utf8'
    );
  }

  private broadcastUdp(type: 'ASIO_DISCOVER' | 'ASIO_HERE'): void {
    if (!this.udpSocket) return;
    const pkt = this.buildUdpPacket(type);
    const targets = new Set<string>(['255.255.255.255', MULTICAST_ADDR]);
    for (const addr of getLocalIpv4Addresses()) {
      targets.add(addr.broadcast);
    }
    for (const target of targets) {
      try {
        this.udpSocket.send(pkt, UDP_PORT, target);
      } catch {
        // ignore individual interface send failures
      }
    }
  }

  private sendUdpReply(address: string, port: number): void {
    if (!this.udpSocket) return;
    const pkt = this.buildUdpPacket('ASIO_HERE');
    try {
      this.udpSocket.send(pkt, port, address);
    } catch {
      // ignore
    }
  }

  private connectAllPairedPeers(): void {
    for (const paired of this.store.getPairedDevices()) {
      this.ensureOutboundSocket(paired);
      void this.fetchPeerState(paired).catch(() => null);
    }
  }

  private async fetchPeerState(paired: PairedDeviceRecord): Promise<void> {
    const resp = await fetch(`http://${paired.host}:${paired.port}/api/state`, {
      redirect: 'error',
      headers: { Authorization: `Bearer ${paired.outgoingToken}` },
      signal: AbortSignal.timeout(4_000)
    });
    if (!resp.ok) return;
    const state = (await resp.json()) as RemotePlaybackState;
    if (state?.deviceId) {
      this.peerStates.set(paired.deviceId, sanitizePeerState(state));
      this.emitDevicesUpdated();
    }
  }

  private ensureOutboundSocket(paired: PairedDeviceRecord): void {
    const existing = this.outboundSockets.get(paired.deviceId);
    if (
      existing &&
      existing.host === paired.host &&
      existing.port === paired.port &&
      existing.token === paired.outgoingToken &&
      (existing.ws?.readyState === NodeWebSocket.OPEN ||
        existing.ws?.readyState === NodeWebSocket.CONNECTING)
    ) {
      return;
    }

    if (existing?.reconnectTimer) clearTimeout(existing.reconnectTimer);
    try {
      existing?.ws?.close();
    } catch {
      // ignore
    }

    const entry: OutboundPeerSocket = {
      ws: null,
      reconnectTimer: null,
      host: paired.host,
      port: paired.port,
      token: paired.outgoingToken
    };
    this.outboundSockets.set(paired.deviceId, entry);

    const selfId = this.store.getDeviceControlIdentity().deviceId;
    try {
      const ws = new NodeWebSocket(
        `ws://${paired.host}:${paired.port}/ws?token=${encodeURIComponent(paired.outgoingToken)}&deviceId=${encodeURIComponent(selfId)}`
      );
      entry.ws = ws;

      ws.on('open', () => {
        this.emitDevicesUpdated();
      });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(String(raw)) as { type?: string; state?: RemotePlaybackState };
          if (msg.type === 'STATE' && msg.state) {
            this.peerStates.set(paired.deviceId, sanitizePeerState(msg.state));
            this.emitDevicesUpdated();
          }
        } catch {
          // ignore
        }
      });

      ws.on('close', () => {
        if (this.outboundSockets.get(paired.deviceId) === entry) {
          this.emitDevicesUpdated();
          entry.reconnectTimer = setTimeout(() => {
            const stillPaired = this.store
              .getPairedDevices()
              .find((p) => p.deviceId === paired.deviceId);
            if (stillPaired) this.ensureOutboundSocket(stillPaired);
          }, 5_000);
        }
      });

      ws.on('error', () => {
        // close handler schedules reconnect
      });
    } catch {
      // ignore invalid WS URL
    }
  }

  private broadcastStateToInboundClients(): void {
    if (!this.localState || this.inboundClients.size === 0) return;
    for (const [ws, peer] of this.inboundClients) {
      if (!this.isCurrentPeer(peer)) {
        this.inboundClients.delete(ws);
        ws.terminate();
        continue;
      }
      if (ws.readyState !== NodeWebSocket.OPEN) continue;
      try {
        ws.send(
          JSON.stringify({
            type: 'STATE',
            state: this.sanitizeStateForPeer(this.localState, peer)
          })
        );
      } catch {
        // ignore
      }
    }
  }

  private emitDevicesUpdated(): void {
    this.onDevicesUpdated?.(this.getDevices());
  }

  private sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(payload));
  }

  private readJsonBody(req: http.IncomingMessage, limit = BODY_LIMIT): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let total = 0;
      req.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > limit) {
          reject(new Error(t('Request body is too large.')));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve(text ? JSON.parse(text) : {});
        } catch {
          reject(new Error(t('Invalid JSON body.')));
        }
      });
      req.on('error', reject);
    });
  }
}
