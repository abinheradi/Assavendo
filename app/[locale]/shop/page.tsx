import { Suspense } from 'react';
import { getPublishedCatalog, publicProduct } from '../../../lib/commerce/store';
import { createTranslator, isLocale } from '../../../lib/i18n';
import { ShopBrowser } from '../../../components/shop/shop-browser';
import type { Metadata } from 'next';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const fr = locale === 'fr';
  return {
    title: fr ? 'Boutique' : 'Shop',
    description: fr ? 'Tout le catalogue Assavendo : produits numériques, services web et articles expédiés.' : 'The whole Assavendo catalogue: digital products, web services and shipped items.',
    alternates: { canonical: `/${locale}/shop`, languages: { fr: '/fr/shop', en: '/en/shop' } },
  };
}

export const dynamic = 'force-dynamic';

export default async function ShopPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : 'fr';
  const t = createTranslator(locale);
  const catalog = await getPublishedCatalog();
  const products = catalog.map((p) => publicProduct(p, locale));
  const categoryMap = new Map<string, { slug: string; name_en: string; name_fr: string }>();
  for (const p of catalog) {
    const c = Array.isArray(p.categories) ? p.categories[0] : p.categories;
    if (c) categoryMap.set(c.slug, { slug: c.slug, name_en: c.name_en, name_fr: c.name_fr });
  }
  const categories = Array.from(categoryMap.values()).sort((a, b) => (locale === 'fr' ? a.name_fr.localeCompare(b.name_fr) : a.name_en.localeCompare(b.name_en)));

  return (
    <>
      <div className="container page-head">
        <p className="eyebrow">{t('homeEyebrow')}</p>
        <h1 className="display">{t('shopTitle')}</h1>
        <p className="lede">{t('shopSubtitle')}</p>
      </div>
      <div className="container">
        <Suspense fallback={<div className="product-grid">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton skeleton-card" />)}</div>}>
          <ShopBrowser products={products} categories={categories} />
        </Suspense>
      </div>
    </>
  );
}
