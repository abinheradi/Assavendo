import type { Metadata } from 'next';
import { createTranslator, isLocale } from '../../../lib/i18n';

/** Private page: a title for the tab, and no indexing even if the URL is shared. */
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : 'fr';
  const t = createTranslator(locale);
  return {
    title: t('accountTitle'),
    robots: { index: false, follow: true },
  };
}

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return children;
}
