import { LANGUAGE_STORAGE_KEY, type Language } from '../../electron/i18n';

/** Remembers the saved language and reloads when it differs from the one on screen. */
export function applyLanguage(language: Language): void {
  if ((localStorage.getItem(LANGUAGE_STORAGE_KEY) ?? 'en') === language) return;
  localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  window.location.reload();
}
