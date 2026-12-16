export type AdminLang = 'en' | 'fr';

const STORAGE_KEY = 'av_admin_lang';

/**
 * Admin interface language: an explicit choice persisted in localStorage
 * wins, otherwise the storefront locale cookie (av_locale) is followed,
 * then the browser language. Always returns 'en' during SSR so the
 * prerendered HTML matches the first client render (the real value is
 * applied in an effect after hydration).
 */
export function readStoredAdminLang(): AdminLang {
  if (typeof window === 'undefined') return 'en';
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'fr' || stored === 'en') return stored;
  } catch { /* private mode */ }
  const m = /(?:^|;\s*)av_locale=(fr|en)(?:;|$)/.exec(document.cookie);
  if (m) return m[1] as AdminLang;
  return (navigator.language || '').toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

export function persistAdminLang(lang: AdminLang): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch { /* private mode */ }
}
