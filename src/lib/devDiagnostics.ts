import type { DevLogEntry } from '../store/useAppStore';
import type { AppSettings, SystemMemoryUsage } from '../types/asio';

const MASK = '[redacted]';

/** Order matters: broader rules (URL credentials, cookies) run first. */
const REDACTIONS: Array<[RegExp, string]> = [
  // Username/password inside a URL
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\/\s?#"']+@/gi, `$1${MASK}@`],
  // Cookie / Set-Cookie value: rest of the line
  [/([\w-]*cookies?["']?\s*[:=]\s*)[^\r\n]+/gi, `$1${MASK}`],
  // Authorization schemes
  [/\b(Bearer|Basic|SAPISID(?:1P|3P)?HASH)\s+[^\s"',;]+/gi, `$1 ${MASK}`],
  // Standalone JWT
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, MASK],
  // token=..., client_secret: "...", Spotify cookie names, etc.
  [
    /([\w-]*(?:token|secret|password|passwd|api[_-]?key|authorization|sapisid|sp_dc|sp_key)["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s&,;}"']+)/gi,
    `$1${MASK}`
  ],
  // Keys, OAuth codes, and stream signatures in URL query params
  [/([?&](?:key|code|sig|signature|lsig|pot)=)[^&\s"']+/gi, `$1${MASK}`],
  // 6-digit pairing code (label before or after)
  [/(\b(?:pin|pairing code|eşle(?:şme|ştirme) kodu)(?![a-z])\D{0,12})\d{6}(?!\d)/gi, `$1${MASK}`],
  [/(?<!\d)\d{6}(?=\s*pin\b)/gi, MASK],
  // Local network IPv4 address and port (127.0.0.1 is kept for diagnostics)
  [
    /\b(?:10(?:\.\d{1,3}){3}|(?:192\.168|169\.254|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d{1,3}){2})(?::\d{1,5})?\b/g,
    '[local-network]'
  ]
];

/** Redacts likely sensitive patterns from free-form text. */
export function redactSensitive(text: string): string {
  return REDACTIONS.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), text);
}

/**
 * Output for "Copy state". Account state, token fields, and pairing codes are never included.
 * Error and log text are redacted; because redaction is pattern-based, review before sharing.
 */
export function buildDevDiagnostics(input: {
  isElectron: boolean;
  memory: SystemMemoryUsage | null;
  settings: AppSettings;
  currentTrackId: string | null;
  playbackError: string | null;
  devLog: DevLogEntry[];
}): string {
  const payload = {
    runtime: input.isElectron ? 'electron' : 'browser',
    memory: input.memory,
    settings: input.settings,
    currentTrack: input.currentTrackId,
    playbackError: input.playbackError === null ? null : redactSensitive(input.playbackError),
    log: input.devLog
      .slice(0, 20)
      .map((entry) => ({ ...entry, message: redactSensitive(entry.message) }))
  };
  return JSON.stringify(payload, null, 2);
}
