'use client';

import Link from 'next/link';
import { useStore } from './store-provider';
import { PRODUCT_TYPE_LABELS, createTranslator } from '../../lib/i18n';
import { formatMinor } from '../../lib/format';
import { Package } from 'lucide-react';
import type { CatalogCard } from './shell';

export function ProductCard({ product, locale, priority = false }: { product: CatalogCard; locale: 'fr' | 'en'; priority?: boolean }) {
  const store = useStore();
  const t = createTranslator(locale);
  const outOfStock = product.availableQuantity !== null && product.availableQuantity <= 0 && !product.backorderAllowed;
  const hasTiers = product.tiers.length > 0;
  const compareMinor = product.compareAtPriceMinor;
  const label = PRODUCT_TYPE_LABELS[product.type]?.[locale] ?? product.type;

  return (
    <article className="product-card">
      <Link href={`/${locale}/product/${product.slug}`} className="product-media" aria-label={product.title}>
        {product.image ? (
          <img
            src={product.image}
            alt={product.title}
            width={480}
            height={480}
            loading={priority ? 'eager' : 'lazy'}
            decoding={priority ? 'sync' : 'async'}
          />
        ) : (
          <span className="product-placeholder"><Package size={36} /></span>
        )}
        <span className="product-badges">
          <span className="badge badge-brand" style={{ background: 'var(--bg-elevated)' }}>{label}</span>
          {outOfStock && <span className="badge badge-danger">{t('outOfStock')}</span>}
          {hasTiers && <span className="badge badge-info">{locale === 'fr' ? 'Tarifs dégressifs' : 'Volume pricing'}</span>}
        </span>
      </Link>
      <div className="product-body">
        <span className="product-type">{product.category ? (locale === 'fr' ? product.category.name_fr : product.category.name_en) : label}</span>
        <Link href={`/${locale}/product/${product.slug}`}>
          <h3 className="product-title">{product.title}</h3>
        </Link>
        {product.shortDescription && <p className="product-desc">{product.shortDescription}</p>}
        <div className="product-footer">
          <div>
            <span className="price">{store.formatPrice(product.basePriceMinor, product.baseCurrency)}</span>
            {compareMinor && compareMinor > product.basePriceMinor && (
              <span className="price-compare">{store.formatPrice(compareMinor, product.baseCurrency)}</span>
            )}
            {product.tiers.length > 0 && (
              <div className="price-note">
                {t('priceFrom')} {store.formatPrice(product.tiers[0].unitPriceMinor, product.baseCurrency)} · {product.minOrderQuantity > 1 ? `${product.minOrderQuantity} min` : `${product.tiers[0].min}+`}
              </div>
            )}
          </div>
          <Link href={`/${locale}/product/${product.slug}`} className="btn btn-sm btn-dark">
            {locale === 'fr' ? 'Voir' : 'View'}
          </Link>
        </div>
      </div>
    </article>
  );
}

export function formatPriceStatic(minor: number, currency: string, locale: 'fr' | 'en') {
  return formatMinor(minor, currency, locale);
}
