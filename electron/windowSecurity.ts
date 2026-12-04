/** Navigation and external link rules for the main window. */

/** Only HTTPS links are opened in the system browser (`file:` and custom protocols are rejected). */
export function isSafeExternalUrl(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * The main window carries the preload bridge, so it must stay within the ASIO UI.
 * `appUrls`: the packaged `index.html` file URL and (in development) the Vite server URL.
 */
export function isAllowedAppNavigation(url: string, appUrls: string[]): boolean {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return false;
  }
  return appUrls.some((appUrl) => {
    const app = new URL(appUrl);
    if (app.protocol === 'file:') {
      return target.protocol === 'file:' && target.host === app.host && target.pathname === app.pathname;
    }
    return target.origin === app.origin;
  });
}
