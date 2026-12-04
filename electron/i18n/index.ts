import { TR } from './tr';

export type Language = 'en' | 'tr';

export const LANGUAGE_STORAGE_KEY = 'asio.lang';

// The renderer reads the saved choice before any module calls t(); changing it reloads the window.
let language: Language =
  typeof window !== 'undefined' && window.localStorage?.getItem(LANGUAGE_STORAGE_KEY) === 'tr' ? 'tr' : 'en';

export function setLanguage(next: Language): void {
  language = next;
}

/** Translates English source text; `{0}`, `{1}`… are replaced with `args`. */
export function t(text: string, ...args: unknown[]): string {
  const template = language === 'tr' && Object.hasOwn(TR, text) ? TR[text] : text;
  return args.length ? template.replace(/\{(\d+)\}/g, (match, i) => (Number(i) < args.length ? String(args[Number(i)]) : match)) : template;
}
