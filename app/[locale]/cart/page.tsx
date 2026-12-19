'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, Download, Loader2, Minus, Package, Plus, ShoppingBag, Trash2, Truck, Wrench } from 'lucide-react';
import { useStore } from '../../../components/shop/store-provider';
import { countLabel, createTranslator, issueMessage, PRODUCT_TYPE_LABELS, unitLabel } from '../../../lib/i18n';
import { formatMinor, formatQuantity } from '../../../lib/format';
import { useDestinationCountries } from '../../../components/shop/use-destinations';
import { CountryPicker } from '../../../components/shop/country-picker';
import { ShippingChooser } from '../../../components/shop/shipping-chooser';

/**
 * Shipping groups are optional in a cart payload (an empty cart, an older cached
 * response or a pricing failure returns fewer fields). Reading them defensively
 * avoids a blank page on the exact spot that used to crash.
 */
function physicalGroups(pricing: { shippingGroups?: Array<{ type: string }> } | null): Array<{ type: string }> {
  return Array.isArray(pricing?.shippingGroups) ? pricing.shippingGroups : [];
}

export default function CartPage({ params }: { params: Promise<{ locale: string }> }) {
  const [locale, setLocale] = useState<'fr' | 'en'>('fr');
  useEffect(() => {
    void params.then(({ locale: raw }) => setLocale(raw === 'en' ? 'en' : 'fr'));
  }, [params]);
  const t = createTranslator(locale);
  const store = useStore();
  const destinations = useDestinationCountries(locale);
  const pricing = store.pricing;
  const [coupon, setCoupon] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (pricing !== null || loaded) return;
    const id = setTimeout(() => setLoaded(true), 800);
    return () => clearTimeout(id);
  }, [pricing, loaded]);

  const currency = pricing?.currency || store.currency;
  const blocking = pricing?.issues.filter((i) => i.severity === 'error' && !i.lineKey) ?? [];
  const canCheckout = Boolean(pricing && pricing.lines.length > 0 && !pricing.issues.some((i) => i.severity === 'error'));
  /* The buyer's carrier decides the shipping line: preview it here instead of the fallback rule. */
  const choice = store.shippingChoice;
  const choicePriceMinor = choice && typeof choice.priceMinor === 'number' && (!choice.currency || choice.currency.toUpperCase() === store.baseCurrency.toUpperCase())
    ? store.convertFromBase(choice.priceMinor)
    : null;
  const shippingPreviewMinor = choicePriceMinor !== null ? choicePriceMinor : pricing?.display.shippingMinor ?? 0;
  const totalPreviewMinor = pricing ? pricing.display.totalMinor - pricing.display.shippingMinor + shippingPreviewMinor : 0;

  return (
    <div className="container">
      <div className="page-head">
        <p className="eyebrow">{t('cart')}</p>
        <h1 className="display">{t('cartTitle')}</h1>
        {pricing && <p className="muted">{countLabel(t, pricing.itemCount, 'cartItemOne', 'cartItems')}</p>}
      </div>

      {!pricing && !loaded && (
        <div className="cart-layout">
          <div className="skeleton" style={{ height: 360 }} />
          <div className="skeleton" style={{ height: 260 }} />
        </div>
      )}

      {pricing && pricing.lines.length === 0 && (
        <div className="empty-state" style={{ marginBottom: 64 }}>
          <span className="icon-circle"><ShoppingBag size={24} /></span>
          <h2 className="display" style={{ fontSize: '1.5rem' }}>{t('cartEmpty')}</h2>
          <p className="muted">{t('cartEmptyHint')}</p>
          <Link href={`/${locale}/shop`} className="btn btn-primary">{t('continueShopping')} <ArrowRight size={16} /></Link>
        </div>
      )}

      {pricing && pricing.lines.length > 0 && (
        <div className="cart-layout">
          <section aria-label={t('cartTitle')}>
            {pricing.lines.map((line) => (
              <div key={line.key} className="cart-line">
                <span className="cart-thumb">
                  {line.image ? <img src={line.image} alt="" /> : <Package size={22} />}
                </span>
                <div className="cart-line-info">
                  <Link href={`/${locale}/product/${line.slug}`} className="cart-line-title">{line.title}</Link>
                  <span className="cart-line-meta">
                    {line.variantName ? `${line.variantName} · ` : ''}
                    {PRODUCT_TYPE_LABELS[line.type]?.[locale] ?? line.type}
                    {line.sku ? ` · ${line.sku}` : ''}
                  </span>
                  <span className="cart-line-meta">
                    {formatMinor(line.effectiveUnitPriceMinor, line.currency, locale)}
                    {line.type === 'digital_download' || line.type === 'digital_license' || line.type === 'digital_subscription'
                      ? ''
                      : ` / ${unitLabel(locale, line.unitLabel)}`}
                    {line.savedMinor > 0 && (
                      <span className="saving-pill" style={{ marginLeft: 8 }}>
                        {t('tierSave')} {formatMinor(line.savedMinor, line.currency, locale)}
                      </span>
                    )}
                  </span>
                  <div className="cart-line-actions">
                    <span className="qty-picker sm">
                      <button aria-label="−" disabled={store.cartBusy} onClick={() => void store.updateLine(line.itemId, Math.max(0, line.quantity - Math.max(line.orderMultiple, 1)))}><Minus size={14} /></button>
                      <input
                        type="number"
                        aria-label={t('quantity')}
                        value={line.quantity}
                        min={0}
                        step={line.orderMultiple}
                        onChange={(e) => void store.updateLine(line.itemId, Number(e.target.value))}
                      />
                      <button aria-label="+" disabled={store.cartBusy} onClick={() => void store.updateLine(line.itemId, line.quantity + Math.max(line.orderMultiple, 1))}><Plus size={14} /></button>
                    </span>
                    <button className="text-btn" onClick={() => void store.removeLine(line.itemId)}>
                      <Trash2 size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />{t('remove')}
                    </button>
                  </div>
                  {line.issues.map((issue, i) => (
                    <div key={i} className="alert alert-warning" style={{ marginTop: 8 }}>
                      {issueMessage(locale, issue.code, issue.params)}
                      {issue.params?.suggestion !== undefined && (
                        <button
                          className="btn btn-sm btn-outline"
                          onClick={() => void store.updateLine(line.itemId, Number(issue.params?.suggestion))}
                        >
                          {t('suggestQuantity', { qty: formatQuantity(Number(issue.params.suggestion), locale) })}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <div className="cart-line-price">
                  <span className="muted" style={{ fontSize: '0.8rem' }}>{formatQuantity(line.quantity, locale)} × {formatMinor(line.effectiveUnitPriceMinor, line.currency, locale)}</span>
                  <span className="line-total">{formatMinor(line.lineTotalMinor, line.currency, locale)}</span>
                </div>
              </div>
            ))}

            {pricing.shippingGroups.length > 0 && (
              <div style={{ marginTop: 28 }}>
                <h2 style={{ fontSize: '1rem', fontWeight: 700, marginBottom: 12 }}>{t('shippingGroups')}</h2>
                {pricing.shippingGroups.map((g) => (
                  <div key={g.key} className="group-card">
                    <span className="group-title">
                      {g.type === 'digital' ? <Download size={16} /> : g.type === 'service' ? <Wrench size={16} /> : <Truck size={16} />}
                      {g.type === 'digital' ? t('groupDigital') : g.type === 'service' ? t('groupService') : `${t('groupPhysical')}${g.supplierName ? ` · ${g.supplierName}` : ''}`}
                    </span>
                    <span className="group-meta">
                      {formatMinor(g.subtotalMinor, pricing.baseCurrency, locale)}
                      {' · '}
                      {g.type === 'physical'
                        ? g.destinationCountry
                          ? `${g.destinationCountry}${g.minDays !== null ? ` · ${t('deliveryEstimate')} ${g.minDays}–${g.maxDays} ${t('days')}` : ''} · ${g.freeShipping ? t('free') : formatMinor(g.shippingMinor, pricing.baseCurrency, locale)}`
                          : t('issue_shipping_country_required')
                        : g.type === 'digital' ? t('deliveryDigital') : t('deliveryService')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <aside className="summary-card">
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>{t('orderSummary')}</h2>
            {physicalGroups(pricing).length > 0 && (
              <ShippingChooser title={t('shippingGroups')} />
            )}
            <div className="field">
              <label htmlFor="cart-country">
                {t('country')}
                {store.countryBusy && (
                  <span className="inline-busy" role="status" aria-live="polite">
                    <Loader2 size={13} className="spin" aria-hidden="true" /> {t('updating')}
                  </span>
                )}
              </label>
              <CountryPicker
                id="cart-country"
                countries={destinations}
                locale={locale}
                placeholder={t('countryChoose')}
                emptyLabel={locale === 'fr' ? 'Aucun pays trouvé.' : 'No country found.'}
                disabled={store.countryBusy}
                value={store.countryBusy ? (store.country ?? '') : (pricing.countryCode ?? '')}
                onChange={(code) => void store.setCountry(code || null)}
              />
              {physicalGroups(pricing).length > 0 && !pricing.countryCode && (
                <span className="field-error">{t('issue_shipping_country_required')}</span>
              )}
            </div>

            <div className="field">
              <label htmlFor="cart-coupon">{t('coupon')}</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  id="cart-coupon"
                  className="input"
                  value={coupon}
                  onChange={(e) => setCoupon(e.target.value.toUpperCase())}
                  placeholder={t('couponPlaceholder')}
                />
                <button className="btn btn-outline btn-sm" onClick={() => void store.applyCoupon(coupon || null)}>{t('apply')}</button>
              </div>
              {pricing.appliedCoupon && (
                <div className="alert alert-success" style={{ marginTop: 8 }}>
                  {t('couponApplied')} : {pricing.appliedCoupon.code} — {pricing.appliedCoupon.label}
                  <button className="text-btn" onClick={() => { setCoupon(''); void store.applyCoupon(null); }}>{t('couponRemove')}</button>
                </div>
              )}
              {pricing.couponRejected && (
                <div className="alert alert-warning" style={{ marginTop: 8 }}>
                  {issueMessage(locale, pricing.couponRejected.reason, { code: pricing.couponRejected.code })}
                </div>
              )}
            </div>

            <div className="summary-row">
              <span>{t('subtotal')}</span>
              <strong>{formatMinor(pricing.display.subtotalMinor, currency, locale)}</strong>
            </div>
            {pricing.display.discountMinor > 0 && (
              <div className="summary-row discount">
                <span>{t('discount')}</span>
                <strong>−{formatMinor(pricing.display.discountMinor, currency, locale)}</strong>
              </div>
            )}
            <div className="summary-row">
              <span>{t('shipping')}</span>
              <span>
                {choicePriceMinor !== null
                  ? <>{formatMinor(shippingPreviewMinor, currency, locale)}<span className="summary-note" style={{ display: 'block', margin: 0, fontSize: '0.72rem' }}>{choice?.carrier}</span></>
                  : physicalGroups(pricing).length > 0
                    ? pricing.countryCode ? formatMinor(pricing.display.shippingMinor, currency, locale) : t('calculatedAtCheckout')
                    : pricing.display.shippingMinor === 0 ? t('free') : formatMinor(pricing.display.shippingMinor, currency, locale)}
              </span>
            </div>
            <div className="summary-row">
              <span>{t('tax')}</span>
              <span className="summary-note" style={{ margin: 0 }}>{t('calculatedAtCheckout')}</span>
            </div>
            <div className="summary-row total">
              <span>{t('total')}</span>
              <strong>{formatMinor(totalPreviewMinor, currency, locale)}</strong>
            </div>

            {blocking.length > 0 && (
              <div className="alert alert-error">
                <div>
                  {blocking.map((i, idx) => <div key={idx}>{issueMessage(locale, i.code, i.params)}</div>)}
                </div>
              </div>
            )}

            <Link
              href={canCheckout ? `/${locale}/checkout` : '#'}
              className={`btn btn-primary btn-block btn-lg${canCheckout ? '' : ' disabled'}`}
              aria-disabled={!canCheckout}
              onClick={(e) => { if (!canCheckout) e.preventDefault(); }}
            >
              {t('checkout')} <ArrowRight size={17} />
            </Link>
            <p className="summary-note">
              {pricing.fxAvailable
                ? `${t('pricesConverted')}: ${pricing.baseCurrency} → ${currency} (${pricing.appliedRate.toFixed(4)})${pricing.fxRateAt ? ` · ${pricing.fxRateAt}` : ''}`
                : issueMessage(locale, 'fx_unavailable')}
            </p>
            <Link href={`/${locale}/shop`} className="btn btn-ghost btn-block">{t('continueShopping')}</Link>
          </aside>
        </div>
      )}
    </div>
  );
}

