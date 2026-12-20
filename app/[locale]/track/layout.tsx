import type { Metadata } from 'next';
import { pageMetadata } from '../../../lib/seo';
import { createTranslator, isLocale } from '../../../lib/i18n';

/**
 * The tracking page is a client form: its metadata lives here so the tab, the search result and
 * the share card say "Order tracking" instead of falling back to the home page title.
 */
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : 'fr';
  const t = createTranslator(locale);
  return pageMetadata({
    locale,
    path: '/track',
    title: t('trackingTitle'),
    description: t('trackingText'),
  });
}

export default function TrackLayout({ children }: { children: React.ReactNode }) {
  return children;
}
