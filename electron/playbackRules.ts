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

export interface ShuffleState {
  /** Bu turda çalınıp geride bırakılan parçalar (en son çalınan sonda). */
  history: string[];
  /** "Sonra çal" ile istenen parçalar (ilk eleman sıradaki). */
  upNext: string[];
}

/** Karışık çalmada sıradaki parçanın dizini; tur bittiyse ve tekrar kapalıysa null. */
export function shuffleNext(
  ids: string[],
  currentIndex: number,
  state: ShuffleState,
  repeatAll: boolean,
  random: () => number = Math.random
): { index: number | null; state: ShuffleState } {
  const current = ids[currentIndex];
  let history = current === undefined ? state.history : [...state.history, current];
  const upNext = [...state.upNext];
  while (upNext.length > 0) {
    const index = ids.indexOf(upNext.shift()!);
    if (index >= 0) return { index, state: { history, upNext } };
  }
  const others = ids.map((_, i) => i).filter((i) => i !== currentIndex);
  let candidates = others.filter((i) => !history.includes(ids[i]));
  if (candidates.length === 0) {
    if (!repeatAll) return { index: null, state: { history: state.history, upNext } };
    history = current === undefined ? [] : [current];
    candidates = others.length > 0 ? others : [currentIndex];
  }
  return { index: candidates[Math.floor(random() * candidates.length)], state: { history, upNext } };
}

/** Karışık çalmada "Önceki": az önce çalınan parçanın dizini (yoksa null). */
export function shufflePrevious(
  ids: string[],
  state: ShuffleState
): { index: number | null; state: ShuffleState } {
  const history = [...state.history];
  while (history.length > 0) {
    const index = ids.indexOf(history.pop()!);
    if (index >= 0) return { index, state: { ...state, history } };
  }
  return { index: null, state: { ...state, history } };
}
