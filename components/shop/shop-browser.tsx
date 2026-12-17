'use client';

import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Filter, Package, SearchX } from 'lucide-react';
import { useStore } from './store-provider';
import { ProductCard } from './product-card';
import { createTranslator, PRODUCT_TYPE_FAMILIES, PRODUCT_TYPE_LABELS } from '../../lib/i18n';
import type { CatalogCard } from './shell';

interface ShopCategoryNode {
  slug: string;
  name_en: string;
  name_fr: string;
  children: Array<{ slug: string; name_en: string; name_fr: string }>;
}

/** Slug of the selected category plus all of its subcategories (a parent filter includes its children). */
function categorySlugs(categories: ShopCategoryNode[], slug: string): string[] {
  for (const c of categories) {
    if (c.slug === slug) return [c.slug, ...c.children.map((ch) => ch.slug)];
    if (c.children.some((ch) => ch.slug === slug)) return [slug];
  }
  return [slug];
}

export function ShopBrowser({ products, categories }: { products: CatalogCard[]; categories: ShopCategoryNode[] }) {
  const store = useStore();
  const { locale } = store;
  const t = createTranslator(locale);
  const searchParams = useSearchParams();
  const initialFamily = searchParams.get('family') ?? '';
  const initialQuery = searchParams.get('q') ?? '';
  const [family, setFamily] = useState(initialFamily);
  const [category, setCategory] = useState(searchParams.get('category') ?? '');
  const [query, setQuery] = useState(initialQuery);
  const [sort, setSort] = useState('newest');
  const [filtersOpen, setFiltersOpen] = useState(false);

  useEffect(() => {
    setFamily(searchParams.get('family') ?? '');
    setCategory(searchParams.get('category') ?? '');
    setQuery(searchParams.get('q') ?? '');
  }, [searchParams]);

  const filtered = useMemo(() => {
    let list = products.slice();
    if (family) {
      const def = PRODUCT_TYPE_FAMILIES.find((f) => f.id === family);
      if (def) list = list.filter((p) => def.types.includes(p.type));
    }
    if (category) {
      const slugs = new Set(categorySlugs(categories, category));
      list = list.filter((p) => p.category && slugs.has(p.category.slug));
    }
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter((p) =>
        `${p.title} ${p.shortDescription} ${p.description} ${p.sku ?? ''} ${p.tags.join(' ')} ${PRODUCT_TYPE_LABELS[p.type]?.[locale] ?? ''}`.toLowerCase().includes(q),
      );
    }
    const priceOf = (p: CatalogCard) => p.variants[0]?.priceMinor ?? p.basePriceMinor;
    switch (sort) {
      case 'price_asc': list.sort((a, b) => priceOf(a) - priceOf(b)); break;
      case 'price_desc': list.sort((a, b) => priceOf(b) - priceOf(a)); break;
      case 'name': list.sort((a, b) => a.title.localeCompare(b.title, locale)); break;
      default: list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    }
    return list;
  }, [products, family, category, categories, query, sort, locale]);

  const hasFilters = Boolean(family || category || query);
  const clearFilters = () => { setFamily(''); setCategory(''); setQuery(''); };

  return (
    <div className="shop-layout">
      <aside className={`filter-panel ${filtersOpen ? 'open' : ''}`} aria-label={t('filters')}>
        <div className="filter-group">
          <h3>{t('filters')}</h3>
          <label className="field">
            <span className="sr-only">{t('search')}</span>
            <input className="input" type="search" placeholder={t('searchPlaceholder')} value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        </div>
        <div className="filter-group">
          <h3>{t('allFamilies')}</h3>
          <label className="filter-option">
            <input type="radio" name="family" checked={family === ''} onChange={() => setFamily('')} />
            {t('allFamilies')}
          </label>
          {PRODUCT_TYPE_FAMILIES.map((f) => (
            <label key={f.id} className="filter-option">
              <input type="radio" name="family" checked={family === f.id} onChange={() => setFamily(f.id)} />
              {locale === 'fr' ? f.fr : f.en}
            </label>
          ))}
        </div>
        {categories.length > 0 && (
          <div className="filter-group">
            <h3>{t('allCategories')}</h3>
            <label className="filter-option">
              <input type="radio" name="category" checked={category === ''} onChange={() => setCategory('')} />
              {t('allCategories')}
            </label>
            {categories.map((c) => (
              <div key={c.slug}>
                <label className="filter-option">
                  <input type="radio" name="category" checked={category === c.slug} onChange={() => setCategory(c.slug)} />
                  {locale === 'fr' ? c.name_fr : c.name_en}
                </label>
                {c.children.map((ch) => (
                  <label key={ch.slug} className="filter-option" style={{ paddingLeft: 30 }}>
                    <input type="radio" name="category" checked={category === ch.slug} onChange={() => setCategory(ch.slug)} />
                    <span aria-hidden="true" style={{ color: 'var(--text-muted, #8a857c)', marginRight: 2 }}>└</span>
                    {locale === 'fr' ? ch.name_fr : ch.name_en}
                  </label>
                ))}
              </div>
            ))}
          </div>
        )}
        {hasFilters && (
          <button className="btn btn-outline btn-sm" onClick={clearFilters}>{t('clearFilters')}</button>
        )}
      </aside>

      <div>
        <div className="shop-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn btn-outline btn-sm filter-toggle" onClick={() => setFiltersOpen((v) => !v)}>
              <Filter size={15} /> {t('filters')}
            </button>
            <span className="muted" aria-live="polite">{filtered.length} {t('results')}</span>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="label">{t('sortBy')}</span>
            <select className="select" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="newest">{t('sortNewest')}</option>
              <option value="price_asc">{t('sortPriceAsc')}</option>
              <option value="price_desc">{t('sortPriceDesc')}</option>
              <option value="name">{t('sortName')}</option>
            </select>
          </label>
        </div>
        {filtered.length === 0 ? (
          <div className="empty-state">
            <span className="icon-circle">{hasFilters ? <SearchX size={24} /> : <Package size={24} />}</span>
            <h3 className="display" style={{ fontSize: '1.35rem' }}>{t('shopEmpty')}</h3>
            {hasFilters && <button className="btn btn-primary" onClick={clearFilters}>{t('shopEmptyCta')}</button>}
          </div>
        ) : (
          <div className="product-grid">
            {filtered.map((p, i) => <ProductCard key={p.id} product={p} locale={locale} priority={i < 4} />)}
          </div>
        )}
      </div>
    </div>
  );
}
