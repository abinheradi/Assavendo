import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronRight, Package } from 'lucide-react';
import { getPublishedCatalog, getStoreCategories, publicProduct } from '../../../../lib/commerce/store';
import { attributeRows, categoryRole, type CategoryNode } from '../../../../lib/commerce/category-roles';
import { createTranslator, isLocale, PRODUCT_TYPE_LABELS } from '../../../../lib/i18n';
import { ProductPurchase } from '../../../../components/shop/product-purchase';
import { ProductCard } from '../../../../components/shop/product-card';
import type { Metadata } from 'next';

export const dynamic = 'force-dynamic';

async function loadProduct(slug: string, locale: 'fr' | 'en') {
  const catalog = await getPublishedCatalog();
  const found = catalog.find((p) => p.slug === slug);
  if (!found) return null;
  return {
    product: publicProduct(found, locale),
    related: catalog.filter((p) => p.id !== found.id).slice(0, 4).map((p) => publicProduct(p, locale)),
  };
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string; slug: string }> }): Promise<Metadata> {
  const { locale: raw, slug } = await params;
  const locale = isLocale(raw) ? raw : 'fr';
  const data = await loadProduct(slug, locale);
  if (!data) return { title: locale === 'fr' ? 'Produit introuvable' : 'Product not found' };
  const p = data.product;
  return {
    title: p.title,
    description: p.shortDescription || p.description.slice(0, 160),
    alternates: { canonical: `/${locale}/product/${p.slug}`, languages: { fr: `/fr/product/${p.slug}`, en: `/en/product/${p.slug}` } },
    openGraph: { title: p.title, description: p.shortDescription, images: p.image ? [p.image] : undefined },
  };
}

export default async function ProductPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale: raw, slug } = await params;
  const locale = isLocale(raw) ? raw : 'fr';
  const t = createTranslator(locale);
  const data = await loadProduct(slug, locale);
  if (!data) notFound();
  const { product, related } = data;
  const label = PRODUCT_TYPE_LABELS[product.type]?.[locale] ?? product.type;
  /* The category decides what a listing must document; the values live in products.specs. */
  const categories = await getStoreCategories();
  const role = categoryRole(categories as unknown as CategoryNode[], product.categoryId ?? null);
  const specRows = attributeRows(product.specs, role.attributes, locale);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.title,
    description: product.shortDescription || product.description,
    sku: product.sku ?? undefined,
    image: product.image ? [product.image] : undefined,
    brand: { '@type': 'Brand', name: 'Assavendo' },
    url: `${(process.env.APP_URL || 'https://assavendo.store').replace(/\/$/, '')}/${locale}/product/${product.slug}`,
    offers: {
      '@type': 'Offer',
      url: `${(process.env.APP_URL || 'https://assavendo.store').replace(/\/$/, '')}/${locale}/product/${product.slug}`,
      priceCurrency: product.baseCurrency,
      price: (product.basePriceMinor / 10 ** currencyExp(product.baseCurrency)).toFixed(2),
      availability: product.availableQuantity !== null && product.availableQuantity <= 0 ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
    },
  };

  return (
    <>
      <div className="container">
        <nav className="breadcrumbs" aria-label={locale === 'fr' ? 'Fil d’Ariane' : 'Breadcrumb'}>
          <Link href={`/${locale}`}>{locale === 'fr' ? 'Accueil' : 'Home'}</Link>
          <ChevronRight size={14} aria-hidden="true" />
          <Link href={`/${locale}/shop`}>{t('navShop')}</Link>
          <ChevronRight size={14} aria-hidden="true" />
          <span aria-current="page">{product.title}</span>
        </nav>
        <div className="product-detail">
          <div>
            <div className="detail-media">
              {product.image ? <img src={product.image} alt={product.title} /> : <span className="product-placeholder"><Package size={54} /></span>}
            </div>
            {product.gallery.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginTop: 10 }}>
                {product.gallery.slice(0, 8).map((src, i) => {
                  const isVideo = /\\.(mp4|webm)(?:$|[?#])/i.test(src);
                  return (
                    <span key={i} className="cart-thumb" style={{ width: '100%', height: 'auto', aspectRatio: '1', overflow: 'hidden', background: 'var(--bg-elevated)' }}>
                      {isVideo
                        ? <video src={src} controls preload="metadata" aria-label={`${product.title} ${i + 1}`} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                        : <img src={src} alt={`${product.title} ${i + 1}`} />}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
          <ProductPurchase product={product} locale={locale} />
        </div>
      </div>

      {specRows.length > 0 && (
        <section className="section" style={{ paddingTop: 0 }}>
          <div className="container">
            <h2 className="display" style={{ fontSize: '1.5rem', marginBottom: 14 }}>
              {locale === 'fr' ? 'Fiche technique' : 'Specifications'}
            </h2>
            <dl className="spec-sheet">
              {specRows.map((row) => (
                <div key={row.key} className="spec-row">
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      )}

      {related.length > 0 && (
        <section className="section" style={{ paddingTop: 0 }}>
          <div className="container">
            <div className="section-head">
              <div>
                <p className="eyebrow">{label}</p>
                <h2 className="display">{t('related')}</h2>
              </div>
              <Link href={`/${locale}/shop`} className="btn btn-ghost">{t('backToShop')}</Link>
            </div>
            <div className="product-grid">
              {related.map((p) => <ProductCard key={p.id} product={p} locale={locale} />)}
            </div>
          </div>
        </section>
      )}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
    </>
  );
}

function currencyExp(code: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}
