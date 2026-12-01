import type { DevLogEntry } from '../store/useAppStore';
import type { AppSettings, SystemMemoryUsage } from '../types/asio';

const MASK = '[gizli]';

/** Sıra önemli: geniş kapsamlı kurallar (URL kimliği, çerez) önce uygulanır. */
const REDACTIONS: Array<[RegExp, string]> = [
  // URL içindeki kullanıcı adı/parola
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\/\s?#"']+@/gi, `$1${MASK}@`],
  // Cookie / Set-Cookie değeri: satırın kalanı
  [/([\w-]*cookies?["']?\s*[:=]\s*)[^\r\n]+/gi, `$1${MASK}`],
  // Yetkilendirme şemaları
  [/\b(Bearer|Basic|SAPISID(?:1P|3P)?HASH)\s+[^\s"',;]+/gi, `$1 ${MASK}`],
  // Tek başına geçen JWT
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, MASK],
  // token=..., client_secret: "...", Spotify çerez adları vb.
  [
    /([\w-]*(?:token|secret|password|passwd|api[_-]?key|authorization|sapisid|sp_dc|sp_key)["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s&,;}"']+)/gi,
    `$1${MASK}`
  ],
  // URL sorgusundaki anahtar, OAuth kodu ve akış imzaları
  [/([?&](?:key|code|sig|signature|lsig|pot)=)[^&\s"']+/gi, `$1${MASK}`],
  // 6 haneli eşleşme kodu (etiket önde veya arkada)
  [/(\b(?:pin|eşle(?:şme|ştirme) kodu)(?![a-z])\D{0,12})\d{6}(?!\d)/gi, `$1${MASK}`],
  [/(?<!\d)\d{6}(?=\s*pin\b)/gi, MASK],
  // Yerel ağ IPv4 adresi ve portu (127.0.0.1 tanılama için korunur)
  [
    /\b(?:10(?:\.\d{1,3}){3}|(?:192\.168|169\.254|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d{1,3}){2})(?::\d{1,5})?\b/g,
    '[yerel-ağ]'
  ]
];

/** Serbest metindeki olası hassas örüntüleri maskeler. */
export function redactSensitive(text: string): string {
  return REDACTIONS.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), text);
}

/**
 * "Durumu kopyala" çıktısı. Hesap durumu, token alanları ve eşleşme kodu ayrıca eklenmez.
 * Hata ve günlük metinleri maskelenir; örüntü tabanlı olduğu için paylaşmadan önce gözden geçirilmeli.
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
