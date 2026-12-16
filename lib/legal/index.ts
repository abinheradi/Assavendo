import type { Locale } from '../i18n';
import { LEGAL_FR } from './legal-fr';
import { LEGAL_EN } from './legal-en';
import type { LegalDocId, LegalDocContent } from './meta';

export * from './meta';

export function getLegalDoc(doc: LegalDocId, locale: Locale): LegalDocContent {
  const source = locale === 'en' ? LEGAL_EN : LEGAL_FR;
  return source[doc];
}
