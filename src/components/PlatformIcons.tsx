import { t } from '../../electron/i18n';
interface IconProps {
  className?: string;
  size?: number;
  /** Hides the icon from screen readers when a visible label sits next to it. */
  decorative?: boolean;
}

/**
 * ASIO brand logo (rounded square + coral equalizer matching public/icon.svg).
 */
export function AsioLogo({ className = '', size = 26, decorative }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 256 256"
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : 'ASIO'}
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id="asio-logo-bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#1e1e24" />
          <stop offset="100%" stopColor="#09090b" />
        </linearGradient>
        <linearGradient id="asio-logo-accent" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ff9478" />
          <stop offset="100%" stopColor="#ff6b47" />
        </linearGradient>
      </defs>
      <rect
        x="8"
        y="8"
        width="240"
        height="240"
        rx="58"
        fill="url(#asio-logo-bg)"
        stroke="#ffffff"
        strokeOpacity="0.12"
        strokeWidth="6"
      />
      <rect x="62" y="102" width="22" height="52" rx="11" fill="url(#asio-logo-accent)" />
      <rect x="98" y="68" width="22" height="120" rx="11" fill="url(#asio-logo-accent)" />
      <rect x="134" y="84" width="22" height="88" rx="11" fill="#f4f4f5" />
      <rect x="170" y="108" width="22" height="40" rx="11" fill="url(#asio-logo-accent)" />
    </svg>
  );
}

/**
 * Spotify vector icon.
 */
export function SpotifyGlyph({ className = 'text-[#1ed760]', size = 15, decorative }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : 'Spotify'}
      className={`shrink-0 ${className}`}
    >
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.59 14.42c-.18.3-.56.39-.86.21-2.36-1.44-5.33-1.77-8.83-.97-.34.08-.68-.13-.75-.47-.08-.34.13-.68.47-.75 3.83-.88 7.12-.5 9.76 1.12.3.18.39.56.21.86zm1.22-2.72c-.23.37-.71.49-1.08.26-2.7-1.66-6.82-2.14-10.02-1.17-.42.13-.86-.11-.99-.52-.13-.42.11-.86.52-.99 3.65-1.11 8.19-.57 11.31 1.34.37.23.49.71.26 1.08zm.11-2.84C14.69 8.95 9.35 8.77 6.26 9.71c-.49.15-1.02-.13-1.17-.62-.15-.49.13-1.02.62-1.17 3.55-1.08 9.45-.87 13.18 1.34.45.27.59.85.33 1.29-.27.45-.85.59-1.3.31z" />
    </svg>
  );
}

/**
 * Apple Music vector icon.
 */
export function AppleMusicGlyph({ className = 'text-[#fa243c]', size = 15, decorative }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : 'Apple Music'}
      className={`shrink-0 ${className}`}
    >
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.2 13.25c0 1.24-.95 2.05-2.2 2.05-1.02 0-1.8-.63-1.8-1.58 0-1 .82-1.62 2.08-1.74l.72-.08v-3.5l-4.4.96v4.69c0 1.24-.95 2.05-2.2 2.05-1.02 0-1.8-.63-1.8-1.58 0-1 .82-1.62 2.08-1.74l.72-.08V8.4c0-.54.37-.96.9-1.08l5.1-1.14c.46-.1.8.23.8.7v8.37z" />
    </svg>
  );
}

/**
 * YouTube Music vector icon.
 */
export function YouTubeMusicGlyph({ className = 'text-[#ff0033]', size = 15, decorative }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : 'YouTube Music'}
      className={`shrink-0 ${className}`}
    >
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 16.5c-3.58 0-6.5-2.92-6.5-6.5S8.42 5.5 12 5.5s6.5 2.92 6.5 6.5-2.92 6.5-6.5 6.5zm0-11.5c-2.76 0-5 2.24-5 5s2.24 5 5 5 5-2.24 5-5-2.24-5-5-5zm-1.8 7.6V9.4l4.6 2.6-4.6 2.6z" />
    </svg>
  );
}

/**
 * My Computer (local music files) icon.
 */
export function LocalMusicGlyph({ className = 'text-emerald-400', size = 15, decorative }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : t('My Computer')}
      className={`shrink-0 ${className}`}
    >
      <rect x="2.5" y="4" width="19" height="13" rx="2.5" stroke="currentColor" strokeWidth="2" />
      <path d="M8 20h8M12 17v3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path
        d="M9 12.5V9.2l5-1.1v3.7"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="8.2" cy="12.7" r="1.2" fill="currentColor" />
      <circle cx="13.2" cy="11.9" r="1.2" fill="currentColor" />
    </svg>
  );
}

export function SpotifyBadge({ size = 36, className = '' }: IconProps) {
  const iconSize = Math.round(size * 0.56);
  return (
    <div
      style={{ width: size, height: size }}
      className={`flex shrink-0 items-center justify-center rounded-xl bg-[#1db954]/15 ring-1 ring-inset ring-[#1db954]/25 ${className}`}
    >
      <SpotifyGlyph size={iconSize} className="text-[#1ed760]" />
    </div>
  );
}

export function AppleMusicBadge({ size = 36, className = '' }: IconProps) {
  const iconSize = Math.round(size * 0.56);
  return (
    <div
      style={{ width: size, height: size }}
      className={`flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#fa233b]/25 to-[#fb5c74]/15 ring-1 ring-inset ring-[#fa243c]/30 ${className}`}
    >
      <AppleMusicGlyph size={iconSize} className="text-[#ff3b52]" />
    </div>
  );
}

export function YouTubeMusicBadge({ size = 36, className = '' }: IconProps) {
  const iconSize = Math.round(size * 0.56);
  return (
    <div
      style={{ width: size, height: size }}
      className={`flex shrink-0 items-center justify-center rounded-xl bg-[#ff0033]/15 ring-1 ring-inset ring-[#ff0033]/25 ${className}`}
    >
      <YouTubeMusicGlyph size={iconSize} className="text-[#ff274f]" />
    </div>
  );
}

export function LocalMusicBadge({ size = 36, className = '' }: IconProps) {
  const iconSize = Math.round(size * 0.56);
  return (
    <div
      style={{ width: size, height: size }}
      className={`flex shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 ring-1 ring-inset ring-emerald-400/25 ${className}`}
    >
      <LocalMusicGlyph size={iconSize} className="text-emerald-400" />
    </div>
  );
}

export function AsioBadge({ size = 36, className = '' }: IconProps) {
  return <AsioLogo size={size} className={className} />;
}
