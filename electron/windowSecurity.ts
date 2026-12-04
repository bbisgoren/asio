/** Ana pencerenin gezinme ve dış bağlantı kuralları. */

/** Sistem tarayıcısına yalnız HTTPS bağlantıları verilir (`file:`, özel protokoller reddedilir). */
export function isSafeExternalUrl(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Ana pencere preload köprüsünü taşıdığı için yalnız ASIO arayüzünde kalabilir.
 * `appUrls`: paketli `index.html` dosya adresi ve (geliştirmede) Vite sunucu adresi.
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
