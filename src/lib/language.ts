import { currentLanguage, LANGUAGE_STORAGE_KEY, resolveLanguage, type LanguageChoice } from '../../electron/i18n';

/** Remembers the language for the next load and reloads when it differs from the one on screen. */
export function applyLanguage(choice: LanguageChoice): void {
  const next = resolveLanguage(choice, navigator.language);
  localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
  if (currentLanguage() !== next) window.location.reload();
}
