import type { AppSettings, PlaybackSource, Track } from './types';

/**
 * Kaynak seçimi kuralları (arayüz ve Electron ortak kullanır).
 *
 * 1. Bu oturumda şarkı için açıkça yapılan seçim (dosya bağlama, YouTube sürümü) geçerlidir.
 * 2. Genel seçim elle yapılmışsa (Spotify veya otomatik kapalı) o geçerlidir;
 *    şarkıda kalmış eski bir tercih kullanıcının kaynağını değiştiremez.
 * 3. Yalnızca otomatik modda şarkıya kayıtlı tercih uygulanır.
 */
type SourceSettings = Pick<AppSettings, 'autoSourceSelect' | 'preferredPrimarySource'>;

export function isAutoSourceMode(settings: SourceSettings): boolean {
  // Spotify seçiliyken "bulunamazsa diğerini dene" ayarı kaynağı otomatiğe çevirmez
  return settings.autoSourceSelect && settings.preferredPrimarySource !== 'spotify';
}

/** Genel seçimin üzerine yazabilen şarkı tercihi (yoksa undefined). */
export function effectiveTrackPin(
  track: Pick<Track, 'preferredSource'>,
  settings: SourceSettings,
  pinnedThisSession: boolean
): PlaybackSource | undefined {
  return pinnedThisSession || isAutoSourceMode(settings) ? track.preferredSource : undefined;
}

export function resolveRequestedSource(
  track: Pick<Track, 'preferredSource'> | null,
  settings: SourceSettings,
  pinnedThisSession = false
): PlaybackSource | 'auto' {
  const pin = track ? effectiveTrackPin(track, settings, pinnedThisSession) : undefined;
  if (pin) return pin;
  return isAutoSourceMode(settings) ? 'auto' : settings.preferredPrimarySource;
}
