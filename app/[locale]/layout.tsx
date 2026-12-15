import { notFound } from 'next/navigation';
import { headers, cookies } from 'next/headers';
import { StoreProvider } from '../../components/shop/store-provider';
import { Header, Footer, TrustStrip, SearchDialog, CartDrawer } from '../../components/shop/shell';
import { isLocale, createTranslator } from '../../lib/i18n';
import { getPublicSettings } from '../../lib/commerce/store';

export const dynamic = 'force-dynamic';


export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw;
  const [headerList, store, settings] = await Promise.all([headers(), cookies(), getPublicSettings()]);
  const headerCountry = headerList.get('x-vercel-ip-country') || null;
  const cookieCountry = store.get('av_country')?.value || null;
  const initialCountry = /^[A-Z]{2}$/.test(cookieCountry ?? '')
    ? cookieCountry
    : /^[A-Z]{2}$/.test(headerCountry ?? '')
      ? headerCountry
      : /^[A-Z]{2}$/.test(settings.quote_country_hint ?? '')
        ? settings.quote_country_hint
        : null;
  const t = createTranslator(locale);

  return (
    <StoreProvider locale={locale} initialCurrency={settings.base_currency} initialCountry={initialCountry} initialSettings={settings}>
      <a className="skip-link" href="#main">{t('skipToContent')}</a>
      <Header />
      <TrustStrip />
      <main id="main">{children}</main>
      <Footer />
      <SearchDialog />
      <CartDrawer />
    </StoreProvider>
  );
}
