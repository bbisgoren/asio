import { TR } from './tr';

export type Language = 'en' | 'tr';
/** The saved setting: follow the operating system, or a fixed language. */
export type LanguageChoice = Language | 'system';

/** Turkish systems get Turkish; every other system language gets English. */
export function resolveLanguage(choice: LanguageChoice, systemLocale: string | undefined): Language {
  if (choice !== 'system') return choice;
  return /^tr(-|$)/i.test(systemLocale ?? '') ? 'tr' : 'en';
}

export const LANGUAGE_STORAGE_KEY = 'asio.lang';

// The renderer starts with the last used language (or the system's on first run); changing it reloads the window.
let language: Language =
  typeof window !== 'undefined'
    ? ((window.localStorage?.getItem(LANGUAGE_STORAGE_KEY) as Language | null) ?? resolveLanguage('system', window.navigator.language))
    : 'en';

export function currentLanguage(): Language {
  return language;
}

export function setLanguage(next: Language): void {
  language = next;
}

/** Translates English source text; `{0}`, `{1}`… are replaced with `args`. */
export function t(text: string, ...args: unknown[]): string {
  const template = language === 'tr' && Object.hasOwn(TR, text) ? TR[text] : text;
  return args.length ? template.replace(/\{(\d+)\}/g, (match, i) => (Number(i) < args.length ? String(args[Number(i)]) : match)) : template;
}
