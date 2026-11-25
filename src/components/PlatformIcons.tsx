interface IconProps {
  className?: string;
  size?: number;
}

/**
 * Clean 15px Spotify glyph — replaces boxed SaaS pills.
 */
export function SpotifyGlyph({ className = 'text-[#1ed760]', size = 15 }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-label="Spotify"
      className={`shrink-0 ${className}`}
    >
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.59 14.42c-.18.3-.56.39-.86.21-2.36-1.44-5.33-1.77-8.83-.97-.34.08-.68-.13-.75-.47-.08-.34.13-.68.47-.75 3.83-.88 7.12-.5 9.76 1.12.3.18.39.56.21.86zm1.22-2.72c-.23.37-.71.49-1.08.26-2.7-1.66-6.82-2.14-10.02-1.17-.42.13-.86-.11-.99-.52-.13-.42.11-.86.52-.99 3.65-1.11 8.19-.57 11.31 1.34.37.23.49.71.26 1.08zm.11-2.84C14.69 8.95 9.35 8.77 6.26 9.71c-.49.15-1.02-.13-1.17-.62-.15-.49.13-1.02.62-1.17 3.55-1.08 9.45-.87 13.18 1.34.45.27.59.85.33 1.29-.27.45-.85.59-1.3.31z" />
    </svg>
  );
}

/**
 * Clean 15px Apple Music glyph.
 */
export function AppleMusicGlyph({ className = 'text-[#fa243c]', size = 15 }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-label="Apple Music"
      className={`shrink-0 ${className}`}
    >
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.2 13.25c0 1.24-.95 2.05-2.2 2.05-1.02 0-1.8-.63-1.8-1.58 0-1 .82-1.62 2.08-1.74l.72-.08v-3.5l-4.4.96v4.69c0 1.24-.95 2.05-2.2 2.05-1.02 0-1.8-.63-1.8-1.58 0-1 .82-1.62 2.08-1.74l.72-.08V8.4c0-.54.37-.96.9-1.08l5.1-1.14c.46-.1.8.23.8.7v8.37z" />
    </svg>
  );
}

/**
 * Clean 15px YouTube Music glyph (audio stream engine).
 */
export function YouTubeMusicGlyph({ className = 'text-[#ff0033]', size = 15 }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-label="YouTube Music"
      className={`shrink-0 ${className}`}
    >
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 16.5c-3.58 0-6.5-2.92-6.5-6.5S8.42 5.5 12 5.5s6.5 2.92 6.5 6.5-2.92 6.5-6.5 6.5zm0-11.5c-2.76 0-5 2.24-5 5s2.24 5 5 5 5-2.24 5-5-2.24-5-5-5zm-1.8 7.6V9.4l4.6 2.6-4.6 2.6z" />
    </svg>
  );
}
