'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight, Globe2, Heart, Menu, Moon, Package, Search, ShoppingBag, Sparkles, Sun, X, Download,
} from 'lucide-react';
import { useStore } from './store-provider';
import { countLabel, createTranslator, issueMessage, PRODUCT_TYPE_LABELS } from '../../lib/i18n';
import { formatMinor, formatQuantity, countryName, currencyName } from '../../lib/format';
import { SHOP_COUNTRIES, DISPLAY_CURRENCIES } from '../../lib/commerce/options';

/**
 * Brand lockup: the gold badge next to the name. The image is decorative (the link already says
 * "Assavendo" for screen readers), so the alt stays empty.
 */
export function Wordmark({ locale }: { locale: 'fr' | 'en' }) {
  return (
    <Link href={`/${locale}`} className="wordmark" aria-label={locale === 'fr' ? 'Assavendo, accueil' : 'Assavendo, home'}>
      <img className="wordmark-mark" src="/brand/logo-128.png" alt="" width={36} height={36} />
      assa<span>vendo</span>
    </Link>
  );
}

export function Header() {
  const store = useStore();
  const { locale } = store;
  const t = createTranslator(locale);
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [domainQuery, setDomainQuery] = useState('');
  const router = useRouter();
  const count = store.pricing?.itemCount ?? 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        store.setSearchOpen(true);
      }
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store]);

  // Close the mobile menu when navigating to another page (back/forward, redirects).
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Lock background scrolling while the mobile drawer is open.
  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [mobileOpen]);

  return (
    <>
    <header className="site-header">
      <div className="header-bar">
        <button
          type="button"
          className="icon-btn mobile-toggle"
          aria-label={mobileOpen ? t('close') : t('menu')}
          aria-expanded={mobileOpen}
          aria-controls="mobile-nav"
          onClick={() => setMobileOpen((v) => !v)}
        >
          {mobileOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
        </button>
        <Wordmark locale={locale} />
        <nav className="nav-main" aria-label={locale === 'fr' ? 'Navigation principale' : 'Main navigation'}>
          <Link className="nav-link" href={`/${locale}/domaines`}>{locale === 'fr' ? 'Domaines' : 'Domains'}</Link>
          <Link className="nav-link" href={`/${locale}/shop`}>{t('navShop')}</Link>
          <Link className="nav-link" href={`/${locale}/shop?family=digital`}>{t('navDigital')}</Link>
          <Link className="nav-link" href={`/${locale}/shop?family=services`}>{t('navServices')}</Link>
          <Link className="nav-link" href={`/${locale}/services`}>{t('navDiagnostics')}</Link>
          <Link className="nav-link" href={`/${locale}/shop?family=physical`}>{t('navPhysical')}</Link>
          <Link className="nav-link" href={`/${locale}/track`}>{t('navTrack')}</Link>
          <Link className="nav-link" href={`/${locale}/contact`}>{t('navContact')}</Link>
        </nav>
        {/* Recherche de domaine permanente : le client n'a pas à ouvrir une page pour savoir
            si son nom est libre. La recherche de produits garde son raccourci séparé. */}
        <form
          className="header-domain-search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            const value = domainQuery.trim().toLowerCase();
            if (!value) return;
            router.push(`/${locale}/domaines?name=${encodeURIComponent(value)}`);
            setDomainQuery('');
          }}
        >
          <Globe2 size={15} aria-hidden="true" />
          <input
            value={domainQuery}
            onChange={(e) => setDomainQuery(e.target.value)}
            placeholder={locale === 'fr' ? 'Votre nom de domaine' : 'Your domain name'}
            aria-label={locale === 'fr' ? 'Rechercher un nom de domaine disponible' : 'Search an available domain name'}
            autoComplete="off"
            spellCheck={false}
          />
          <button type="submit" className="icon-btn" aria-label={locale === 'fr' ? 'Rechercher ce domaine' : 'Search this domain'}>
            <Search size={15} aria-hidden="true" />
          </button>
        </form>
        <div className="header-actions">
          <button className="icon-btn" aria-label={t('search')} onClick={() => store.setSearchOpen(true)}>
            <Search size={19} />
          </button>
          <Link className="icon-btn header-desktop-only" href={`/${locale}/account`} aria-label={t('navAccount')}>
            <Heart size={19} />
          </Link>
          <button className="icon-btn" aria-label={t('openCart')} onClick={() => store.setCartOpen(true)}>
            <ShoppingBag size={19} />
            {count > 0 && <span className="cart-count" aria-hidden="true">{count}</span>}
            <span className="sr-only">{countLabel(t, count, 'cartItemOne', 'cartItems')}</span>
          </button>
          <button className="icon-btn" aria-label={store.theme === 'dark' ? t('themeLight') : t('themeDark')} onClick={() => store.setTheme(store.theme === 'dark' ? 'light' : 'dark')}>
            {store.theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
          </button>
        </div>
      </div>
    </header>
    {mobileOpen && (
      <div className="mobile-nav-layer">
        <div className="mobile-nav-backdrop" onClick={() => setMobileOpen(false)} aria-hidden="true" />
        <div className="mobile-nav open" id="mobile-nav" role="dialog" aria-modal="true" aria-label={t('menu')}>
          <div className="mobile-nav-head">
            <Wordmark locale={locale} />
            <button type="button" className="icon-btn" onClick={() => setMobileOpen(false)} aria-label={t('close')}>
              <X size={20} aria-hidden="true" />
            </button>
          </div>
          <form
            className="mobile-domain-search"
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              const value = domainQuery.trim().toLowerCase();
              if (!value) return;
              setMobileOpen(false);
              router.push(`/${locale}/domaines?name=${encodeURIComponent(value)}`);
              setDomainQuery('');
            }}
          >
            <Globe2 size={16} aria-hidden="true" />
            <input
              value={domainQuery}
              onChange={(e) => setDomainQuery(e.target.value)}
              placeholder={locale === 'fr' ? 'Rechercher un nom de domaine' : 'Search a domain name'}
              aria-label={locale === 'fr' ? 'Rechercher un nom de domaine disponible' : 'Search an available domain name'}
              autoComplete="off"
              spellCheck={false}
            />
            <button type="submit" className="icon-btn" aria-label={locale === 'fr' ? 'Rechercher ce domaine' : 'Search this domain'}>
              <Search size={17} aria-hidden="true" />
            </button>
          </form>
          <Link href={`/${locale}/domaines`} onClick={() => setMobileOpen(false)}>{locale === 'fr' ? 'Domaines' : 'Domains'}</Link>
          <Link href={`/${locale}/shop`} onClick={() => setMobileOpen(false)}>{t('navShop')}</Link>
          <Link href={`/${locale}/shop?family=digital`} onClick={() => setMobileOpen(false)}>{t('navDigital')}</Link>
          <Link href={`/${locale}/shop?family=services`} onClick={() => setMobileOpen(false)}>{t('navServices')}</Link>
          <Link href={`/${locale}/services`} onClick={() => setMobileOpen(false)}>{t('navDiagnostics')}</Link>
          <Link href={`/${locale}/shop?family=physical`} onClick={() => setMobileOpen(false)}>{t('navPhysical')}</Link>
          <Link href={`/${locale}/track`} onClick={() => setMobileOpen(false)}>{t('navTrack')}</Link>
          <Link href={`/${locale}/contact`} onClick={() => setMobileOpen(false)}>{t('navContact')}</Link>
          <Link href={`/${locale}/account`} onClick={() => setMobileOpen(false)}>{t('navAccount')}</Link>
          <div className="mobile-nav-controls">
            <select
              className="select"
              style={{ maxWidth: 140 }}
              aria-label={t('language')}
              value={locale}
              onChange={(e) => { window.location.href = `/${e.target.value}${window.location.pathname.replace(/^\/(fr|en)/, '')}${window.location.search}`; }}
            >
              <option value="fr">Français</option>
              <option value="en">English</option>
            </select>
            <select
              className="select"
              style={{ maxWidth: 130 }}
              aria-label={t('currency')}
              value={store.currency}
              onChange={(e) => void store.setCurrency(e.target.value)}
            >
              {DISPLAY_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>
      </div>
    )}
    </>
  );
}


export function TrustStrip() {
  const { locale } = useStore();
  const t = createTranslator(locale);
  return (
    <div className="trust-strip">
      <div className="container">
        <span><Sparkles size={13} /> {t('homeTrustSecureTitle')}</span>
        <span><Globe2 size={13} /> {locale === 'fr' ? 'Livraison internationale' : 'International delivery'}</span>
        <span><Package size={13} /> {locale === 'fr' ? 'Suivi de commande' : 'Order tracking'}</span>
      </div>
    </div>
  );
}

export function Footer() {
  const { locale } = useStore();
  const t = createTranslator(locale);
  return (
    <footer className="site-footer">
      <div className="container">
        <div className="footer-grid">
          <div className="footer-brand">
            <Wordmark locale={locale} />
            <p>{t('footerNote')}</p>
          </div>
          <div className="footer-col">
            <h3>{t('footerShop')}</h3>
            <Link href={`/${locale}/shop`}>{t('navShop')}</Link>
            <Link href={`/${locale}/shop?family=digital`}>{t('navDigital')}</Link>
            <Link href={`/${locale}/shop?family=services`}>{t('navServices')}</Link>
            <Link href={`/${locale}/services`}>{t('navDiagnostics')}</Link>
            <Link href={`/${locale}/shop?family=physical`}>{t('navPhysical')}</Link>
          </div>
          <div className="footer-col">
            <h3>{t('footerHelp')}</h3>
            <Link href={`/${locale}/track`}>{t('footerTrack')}</Link>
            <Link href={`/${locale}/account`}>{t('footerAccount')}</Link>
            <Link href={`/${locale}/contact`}>{t('footerContact')}</Link>
          </div>
          <div className="footer-col">
            <h3>{t('footerLegal')}</h3>
            <Link href={`/${locale}/legal/terms`}>{t('footerTerms')}</Link>
            <Link href={`/${locale}/legal/privacy`}>{t('footerPrivacy')}</Link>
            <Link href={`/${locale}/legal/shipping`}>{t('footerShipping')}</Link>
            <Link href={`/${locale}/legal/returns`}>{t('footerReturns')}</Link>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} Assavendo. {t('footerRights')}</span>
          <span>{t('brandTagline')}</span>
        </div>
      </div>
    </footer>
  );
}

export function SearchDialog() {
  const store = useStore();
  const { locale } = store;
  const t = createTranslator(locale);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CatalogCard[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!store.searchOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') store.setSearchOpen(false); };
    window.addEventListener('keydown', onKey);
    if (!loaded) {
      setLoading(true);
      fetch(`/api/catalog?locale=${locale}`, { cache: 'no-store' })
        .then((r) => r.json())
        .then((data) => {
          if (Array.isArray(data.products)) setResults(data.products);
          setLoaded(true);
        })
        .catch(() => setLoaded(true))
        .finally(() => setLoading(false));
    }
    return () => window.removeEventListener('keydown', onKey);
  }, [store, locale, loaded]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return results.slice(0, 6);
    return results
      .filter((p) => `${p.title} ${p.shortDescription} ${p.sku ?? ''} ${p.tags.join(' ')} ${PRODUCT_TYPE_LABELS[p.type]?.[locale] ?? ''}`.toLowerCase().includes(q))
      .slice(0, 8);
  }, [results, query, locale]);

  if (!store.searchOpen) return null;
  return (
    <>
      <div className="overlay" onClick={() => store.setSearchOpen(false)} aria-hidden="true" />
      <div className="search-dialog" role="dialog" aria-modal="true" aria-label={t('search')}>
        <div className="search-input-row">
          <Search size={18} aria-hidden="true" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('searchPlaceholder')}
            aria-label={t('search')}
          />
          <button className="icon-btn" onClick={() => store.setSearchOpen(false)} aria-label={t('close')}><X size={18} /></button>
        </div>
        <div className="search-results">
          {loading ? (
            <div className="search-empty">{t('loading')}</div>
          ) : filtered.length === 0 ? (
            <div className="search-empty">{query ? t('searchEmpty') : t('searchHint')}</div>
          ) : (
            filtered.map((p) => (
              <Link key={p.id} className="search-result" href={`/${locale}/product/${p.slug}`} onClick={() => store.setSearchOpen(false)}>
                <span className="search-result-thumb">
                  {p.image ? <img src={p.image} alt={p.title ?? ''} width={44} height={44} loading="lazy" decoding="async" /> : <Package size={18} />}
                </span>
                <span className="search-result-body">
                  <span className="search-result-title">{p.title}</span>
                  <span className="search-result-meta">{PRODUCT_TYPE_LABELS[p.type]?.[locale] ?? p.type}</span>
                </span>
                <strong className="price">{store.formatPrice(p.basePriceMinor, p.baseCurrency)}</strong>
              </Link>
            ))
          )}
        </div>
      </div>
    </>
  );
}

export interface CatalogCard {
  id: string;
  slug: string;
  sku: string | null;
  type: string;
  title: string;
  shortDescription: string;
  description: string;
  category: { slug: string; name_en: string; name_fr: string } | null;
  image: string | null;
  gallery: string[];
  basePriceMinor: number;
  compareAtPriceMinor: number | null;
  baseCurrency: string;
  unitLabel: string;
  minOrderQuantity: number;
  orderMultiple: number;
  maxOrderQuantity: number | null;
  allowFractional: boolean;
  packSize: number;
  tierMode: string;
  tiers: Array<{ min: number; max: number | null; unitPriceMinor: number }>;
  variants: Array<{ id: string; name: string; sku: string | null; priceMinor: number | null; renewalMinor?: number | null; currency: string }>;
  trackInventory: boolean;
  availableQuantity: number | null;
  backorderAllowed: boolean;
  taxClass: string;
  tags: string[];
  createdAt: string;
  /** Supplier shipping facts (present on product pages, absent from list payloads). */
  supplierId?: string | null;
  weightGrams?: number | null;
  dimensions?: { lengthMm: number | null; widthMm: number | null; heightMm: number | null } | null;
  originCountry?: string | null;
  shippingOrigins?: string[];
  warrantyMonths?: number | null;
  processingDays?: number | null;
  /** Set when the buyer must supply a value (a domain name) to buy this listing. */
  customerInputKind?: 'domain' | 'text' | null;
  customerInputLabel?: string;
  customerInputHelp?: string;
}

export function CartDrawer() {
  const store = useStore();
  const { locale, pricing } = store;
  const t = createTranslator(locale);

  useEffect(() => {
    if (!store.cartOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') store.setCartOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store]);

  if (!store.cartOpen) return null;
  const currency = pricing?.currency || store.currency;
  return (
    <>
      <div className="overlay" onClick={() => store.setCartOpen(false)} aria-hidden="true" />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={t('cartTitle')}>
        <div className="drawer-head">
          <h2>{t('cartTitle')} {pricing && pricing.itemCount > 0 ? <span className="muted">({pricing.itemCount})</span> : null}</h2>
          <button className="icon-btn" onClick={() => store.setCartOpen(false)} aria-label={t('close')}><X size={19} /></button>
        </div>
        <div className="drawer-body">
          {!pricing || pricing.lines.length === 0 ? (
            <div className="empty-state" style={{ border: 0 }}>
              <span className="icon-circle"><ShoppingBag size={22} /></span>
              <h3>{t('cartEmpty')}</h3>
              <p className="muted">{t('cartEmptyHint')}</p>
              <Link href={`/${locale}/shop`} className="btn btn-primary" onClick={() => store.setCartOpen(false)}>
                {t('navShop')} <ArrowRight size={16} />
              </Link>
            </div>
          ) : (
            <>
              {pricing.lines.map((line) => (
                <div key={line.key} style={{ padding: '12px 0', borderBottom: '1px solid var(--line)', display: 'flex', gap: 12 }}>
                  <span className="cart-thumb" style={{ width: 56, height: 56 }}>
                    {line.image ? <img src={line.image} alt={line.title} width={44} height={44} loading="lazy" decoding="async" /> : <Package size={18} />}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Link href={`/${locale}/product/${line.slug}`} onClick={() => store.setCartOpen(false)} style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                      {line.title}
                    </Link>
                    <div className="cart-line-meta">
                      {line.variantName ? `${line.variantName} · ` : ''}
                      {PRODUCT_TYPE_LABELS[line.type]?.[locale] ?? line.type}
                    </div>
                    {line.customerInput && (
                      <div className="cart-line-meta" style={{ fontWeight: 500 }}>{line.customerInput}</div>
                    )}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 6 }}>
                      <span className="qty-picker sm">
                        <button aria-label="−" onClick={() => void store.updateLine(line.itemId, Math.max(0, line.quantity - Math.max(line.orderMultiple, 1)))} disabled={store.cartBusy}>−</button>
                        <input
                          type="number"
                          aria-label={t('quantity')}
                          value={line.quantity}
                          min={0}
                          step={line.orderMultiple}
                          onChange={(e) => void store.updateLine(line.itemId, Number(e.target.value))}
                        />
                        <button aria-label="+" onClick={() => void store.updateLine(line.itemId, line.quantity + Math.max(line.orderMultiple, 1))} disabled={store.cartBusy}>+</button>
                      </span>
                      <button className="text-btn" onClick={() => void store.removeLine(line.itemId)}>{t('remove')}</button>
                    </div>
                    {line.issues.map((issue, i) => (
                      <div key={i} className="field-error" style={{ marginTop: 4 }}>{issueMessage(locale, issue.code, issue.params)}</div>
                    ))}
                  </div>
                  <strong style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{formatMinor(line.lineTotalMinor, line.currency, locale)}</strong>
                </div>
              ))}
            </>
          )}
        </div>
        {pricing && pricing.lines.length > 0 && (
          <div className="drawer-foot">
            <div className="summary-row">
              <span>{t('subtotal')}</span>
              <strong>{formatMinor(pricing.display.subtotalMinor, pricing.currency, locale)}</strong>
            </div>
            {pricing.discountMinor > 0 && (
              <div className="summary-row discount">
                <span>{t('discount')} {pricing.appliedCoupon ? `(${pricing.appliedCoupon.code})` : ''}</span>
                <strong>−{formatMinor(pricing.display.discountMinor, currency, locale)}</strong>
              </div>
            )}
            {store.shippingChoice && (
              <div className="summary-row" style={{ fontSize: '0.82rem' }}>
                <span>{locale === 'fr' ? 'Livraison' : 'Shipping'}</span>
                <span style={{ textAlign: 'right' }}>
                  <b style={{ fontWeight: 600 }}>{store.shippingChoice.carrier}</b>
                  {typeof store.shippingChoice.priceMinor === 'number' && (
                    <> · {store.formatPrice(store.shippingChoice.priceMinor, store.shippingChoice.currency)}</>
                  )}
                </span>
              </div>
            )}
            <p className="summary-note">{t('calculatedAtCheckout')}</p>
            <Link href={`/${locale}/cart`} className="btn btn-outline btn-block" onClick={() => store.setCartOpen(false)}>{t('viewCart')}</Link>
            <Link href={`/${locale}/checkout`} className="btn btn-primary btn-block" onClick={() => store.setCartOpen(false)}>
              {t('checkout')} <ArrowRight size={16} />
            </Link>
          </div>
        )}
      </aside>
    </>
  );
}
