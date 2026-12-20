import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { getListedCatalog, getStoreCategories, publicProduct } from '../../../../lib/commerce/store';
import { expressZones } from '../../../../lib/shipping/express';
import { countryName, isWorldwide } from '../../../../lib/commerce/regions';
import { absoluteUrl } from '../../../../lib/media/public-image';
import { formatMoney } from '../../../../lib/money';
import { attributeRows, categoryRole, type CategoryNode } from '../../../../lib/commerce/category-roles';
import { createTranslator, isLocale, PRODUCT_TYPE_LABELS } from '../../../../lib/i18n';
import { ProductPurchase } from '../../../../components/shop/product-purchase';
import { ProductCard } from '../../../../components/shop/product-card';
import { ProductGallery } from '../../../../components/shop/product-gallery';
import { SITE_URL, pageMetadata, shortenTitle } from '../../../../lib/seo';
import { JsonLd } from '../../../../components/seo/json-ld';
import type { Metadata } from 'next';

/* Public page: rendered once, kept in the cache, refreshed every five minutes. The admin also
   revalidates it on save, so a published product never waits for the timer. */
export const revalidate = 300;

async function loadProduct(slug: string, locale: 'fr' | 'en') {
  const catalog = await getListedCatalog();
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
  /* Next serves this render with a 200 (the not-found screen is streamed), so the page must at
     least tell search engines to drop it. */
  if (!data) {
    return {
      title: locale === 'fr' ? 'Produit introuvable' : 'Product not found',
      robots: { index: false, follow: true },
    };
  }
  const p = data.product;
  return pageMetadata({
    locale,
    path: `/${locale}/product/${p.slug}`,
    title: shortenTitle(p.title, 58),
    description: (p.shortDescription || p.description || '').slice(0, 160),
    type: 'product',
    absoluteTitle: true,
    image: p.image ? absoluteUrl(p.image) : null,
  });
}

/**
 * Published products are rendered once for both languages; any other slug is rendered on demand
 * and kept by the same window (the admin invalidates it on save).
 */
export async function generateStaticParams() {
  try {
    const catalog = await getListedCatalog();
    return catalog.flatMap((product) => [{ locale: 'fr', slug: product.slug }, { locale: 'en', slug: product.slug }]);
  } catch {
    return [];
  }
}

export default async function ProductPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale: raw, slug } = await params;
  const locale = isLocale(raw) ? raw : 'fr';
  /* Le nom de domaine n'a plus de fiche produit : il s'achète depuis l'écran de recherche.
     Les anciens liens et les résultats de recherche renvoient donc au bon endroit. */
  if (slug === 'nom-de-domaine') redirect(`/${locale}/domaines`);
  const t = createTranslator(locale);
  const data = await loadProduct(slug, locale);
  if (!data) notFound();
  const { product, related } = data;
  const label = PRODUCT_TYPE_LABELS[product.type]?.[locale] ?? product.type;
  /* The category decides what a listing must document; the values live in products.specs. */
  const categories = await getStoreCategories();
  const role = categoryRole(categories as unknown as CategoryNode[], product.categoryId ?? null);
  const specRows = attributeRows(product.specs, role.attributes, locale);

  /* Delivery facts: the shop's express rules (per country, billed by weight). The supplier's own
     carriers are quoted live at checkout, for the address the buyer actually types. */
  const zones = product.type === 'physical_dropship' ? await expressZones() : [];
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.title,
    description: product.shortDescription || product.description,
    sku: product.sku ?? undefined,
    image: product.image ? [absoluteUrl(product.image)!] : undefined,
    brand: { '@type': 'Brand', name: 'Assavendo' },
    url: `${SITE_URL}/${locale}/product/${product.slug}`,
    offers: {
      '@type': 'Offer',
      url: `${SITE_URL}/${locale}/product/${product.slug}`,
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
            <ProductGallery title={product.title} image={product.image} gallery={product.gallery} locale={locale} />
          </div>
          <ProductPurchase product={product} locale={locale} />
        </div>
      </div>

      {zones.length > 0 && (
        <section className="section" style={{ paddingTop: 0 }}>
          <div className="container">
            <h2 className="display" style={{ fontSize: '1.5rem', marginBottom: 6 }}>
              {locale === 'fr' ? 'Délais et frais de livraison par destination' : 'Delivery times and costs per destination'}
            </h2>
            <p className="muted" style={{ marginBottom: 14, fontSize: '0.9rem' }}>
              {locale === 'fr'
                ? `Express, facturé au poids du colis (prix par kilo). Délai total estimé, préparation${product.processingDays ? ` (${product.processingDays} j)` : ''} incluse.`
                : `Express, billed on the parcel weight (price per kg). Estimated total time, handling${product.processingDays ? ` (${product.processingDays} d)` : ''} included.`}
              {' '}
              {locale === 'fr'
                ? 'Au paiement, vous pouvez aussi choisir le transporteur réel du fournisseur : son prix et ses délais sont alors calculés pour votre adresse exacte.'
                : 'At checkout you may also choose the supplier’s real carrier: its price and transit time are then quoted for your exact address.'}
            </p>
            {zones.length > 0 && (
              <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
                <table className="adm-table adm-table-compact">
                  <thead>
                    <tr>
                      <th>{locale === 'fr' ? 'Destination' : 'Destination'}</th>
                      <th>{locale === 'fr' ? 'Délai estimé' : 'Estimated time'}</th>
                      <th className="cell-num">{locale === 'fr' ? 'Frais de port' : 'Shipping'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {zones.map((zone) => {
                      const handling = product.processingDays ?? 0;
                      const days = zone.min_delivery_days && zone.max_delivery_days
                        ? (locale === 'fr'
                          ? `${zone.min_delivery_days + handling}–${zone.max_delivery_days + handling} jours ouvrés`
                          : `${zone.min_delivery_days + handling}–${zone.max_delivery_days + handling} business days`)
                        : (locale === 'fr' ? 'Communiqué au paiement' : 'Shown at checkout');
                      const destination = isWorldwide(zone.country_codes)
                        ? (locale === 'fr' ? 'Monde entier' : 'Worldwide')
                        : (zone.country_codes ?? []).map((code) => countryName(code, locale)).join(', ');
                      /* Express rules are billed on the parcel weight: show the price of one unit,
                         and say so, instead of a flat fee that the checkout would then exceed. */
                      const stepGrams = zone.billing_step_grams || 1000;
                      const perKg = Number(zone.price_per_kg_minor || 0);
                      const unitGrams = product.weightGrams ?? 0;
                      const steps = Math.max(1, Math.ceil((unitGrams || 0) / stepGrams));
                      const unitAmount = perKg > 0 ? zone.amount_minor + steps * perKg : zone.amount_minor;
                      const rateNote = perKg > 0
                        ? (locale === 'fr'
                          ? ` (${formatMoney(perKg, zone.base_currency)}/${stepGrams === 1000 ? 'kg' : `${stepGrams} g`}${unitGrams ? `, ${unitGrams >= 1000 ? `${(unitGrams / 1000).toFixed(2).replace('.', ',')} kg` : `${unitGrams} g`}` : ''} pour 1 unité)`
                          : ` (${formatMoney(perKg, zone.base_currency)}/${stepGrams === 1000 ? 'kg' : `${stepGrams} g`}${unitGrams ? `, ${unitGrams >= 1000 ? `${(unitGrams / 1000).toFixed(2)} kg` : `${unitGrams} g`}` : ''} for 1 unit)`)
                        : '';
                      const free = zone.free_shipping_threshold_minor
                        ? (locale === 'fr'
                          ? `${formatMoney(zone.amount_minor, zone.base_currency)} · gratuit dès ${formatMoney(zone.free_shipping_threshold_minor, zone.base_currency)}`
                          : `${formatMoney(zone.amount_minor, zone.base_currency)} · free from ${formatMoney(zone.free_shipping_threshold_minor, zone.base_currency)}`)
                        : `${formatMoney(unitAmount, zone.base_currency)}${rateNote}`;
                      return (
                        <tr key={zone.id}>
                          <td>{destination || zone.name}</td>
                          <td>{days}</td>
                          <td className="cell-num">{free}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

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
      <JsonLd data={jsonLd} />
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
