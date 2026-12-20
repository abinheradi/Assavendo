import { Suspense } from 'react';
import { getPublishedCatalog, getStoreCategories, publicProduct, type StoreCategory } from '../../../lib/commerce/store';
import { createTranslator, isLocale } from '../../../lib/i18n';
import { ShopBrowser } from '../../../components/shop/shop-browser';
import type { Metadata } from 'next';
import { pageMetadata } from '../../../lib/seo';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = raw === 'en' ? 'en' : 'fr';
  return pageMetadata({
    locale,
    path: `/${locale}/shop`,
    title: locale === 'fr' ? 'Boutique' : 'Shop',
    description: locale === 'fr'
      ? 'Tout le catalogue Assavendo : produits numériques, services web et articles expédiés.'
      : 'The whole Assavendo catalogue: digital products, web services and shipped items.',
  });
}

/* Public catalogue pages: rendered once, cached by the CDN, refreshed every five minutes. The
   admin also revalidates them on save, so a new product never waits for the timer. */
export const revalidate = 300;

export function generateStaticParams() {
  return [{ locale: 'fr' }, { locale: 'en' }];
}

export default async function ShopPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : 'fr';
  const t = createTranslator(locale);
  const catalog = await getPublishedCatalog();
  const products = catalog.map((p) => publicProduct(p, locale));
  const allCategories = await getStoreCategories();

  /* Categories that actually hold published products (at any level). */
  const present = new Set<string>();
  for (const p of catalog) {
    const c = Array.isArray(p.categories) ? p.categories[0] : p.categories;
    if (c) present.add(c.slug);
  }

  /* Build the visible tree: a category shows when it — or any of its
     descendants — holds published products, and then it exposes all of its
     active subcategories, even those without direct products yet. */
  const byId = new Map(allCategories.map((c) => [c.id, c]));
  const childrenOf = new Map<string, StoreCategory[]>();
  const tops: StoreCategory[] = [];
  for (const c of allCategories) {
    if (c.parent_id && byId.has(c.parent_id)) {
      const list = childrenOf.get(c.parent_id) ?? [];
      list.push(c);
      childrenOf.set(c.parent_id, list);
    } else {
      tops.push(c); /* root, or subcategory whose parent is hidden/missing */
    }
  }
  const nameOf = (c: StoreCategory) => ({ slug: c.slug, name_en: c.name_en, name_fr: c.name_fr });
  const sortedKids = (id: string) => (childrenOf.get(id) ?? []).slice().sort((a, b) => a.sort_order - b.sort_order || a.name_en.localeCompare(b.name_en));
  interface ShopNode { slug: string; name_en: string; name_fr: string; children: ShopNode[]; }
  const build = (c: StoreCategory): ShopNode => ({ ...nameOf(c), children: sortedKids(c.id).map(build) });
  const holds = (n: ShopNode): boolean => present.has(n.slug) || n.children.some(holds);
  const expand = (n: ShopNode): ShopNode => ({ ...n, children: n.children.map(expand) });
  /* While no product is categorised yet, the whole taxonomy stays visible so the
     navigation is never empty; afterwards only populated branches are shown. */
  const anyPresent = present.size > 0;
  const categories: ShopNode[] = tops
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order || a.name_en.localeCompare(b.name_en))
    .map(build)
    .filter((n) => !anyPresent || holds(n))
    .map(expand);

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
