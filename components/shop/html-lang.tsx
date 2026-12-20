'use client';

import { useEffect } from 'react';

/**
 * The cached document shell declares French; this sets the real language of the page (and keeps
 * `lang` in sync when the visitor switches locale). Screen readers and search engines pick it up
 * immediately, and hreflang alternates remain the canonical signal for indexing.
 */
export function HtmlLang({ locale }: { locale: 'fr' | 'en' }) {
  useEffect(() => {
    if (document.documentElement.lang !== locale) document.documentElement.lang = locale;
  }, [locale]);
  return null;
}
