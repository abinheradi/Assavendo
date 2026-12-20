import { notFound } from 'next/navigation';
import { StoreProvider } from '../../components/shop/store-provider';
import { HtmlLang } from '../../components/shop/html-lang';
import { Header, Footer, TrustStrip, SearchDialog, CartDrawer } from '../../components/shop/shell';
import { isLocale, createTranslator } from '../../lib/i18n';
import { getPublicSettings } from '../../lib/commerce/store';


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
  /* No cookie and no header is read here: this layout is cached and shared by every visitor.
     The visitor's country and currency are resolved on the client (store provider), which is
     also where every price is converted. */
  const settings = await getPublicSettings();
  const t = createTranslator(locale);

  return (
    <StoreProvider locale={locale} initialCurrency={settings.base_currency} initialSettings={settings}>
      <HtmlLang locale={locale} />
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
