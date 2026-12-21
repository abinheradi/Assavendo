'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, Download, Loader2, Minus, Package, Plus, ShoppingBag, Trash2, Truck, Wrench } from 'lucide-react';
import { useStore, type CartLineClient } from '../../../components/shop/store-provider';
import { countLabel, createTranslator, issueMessage, PRODUCT_TYPE_LABELS, unitLabel, isNeutralUnit } from '../../../lib/i18n';
import { formatMinor, formatQuantity } from '../../../lib/format';
import { useDestinationCountries } from '../../../components/shop/use-destinations';
import { CountryPicker } from '../../../components/shop/country-picker';
import { ShippingChooser } from '../../../components/shop/shipping-chooser';

/**
 * Shipping groups are optional in a cart payload (an empty cart, an older cached
 * response or a pricing failure returns fewer fields). Reading them defensively
 * avoids a blank page on the exact spot that used to crash.
 */
/** Currency exponent (2 for USD, 0 for JPY): the server converts with the same rule. */
function exponentOf(code: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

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

  /* Every amount on this page is shown in the cart's currency: display.* already are, line and
     carrier prices are converted once with the same rate the server used. */
  const currency = pricing?.currency || store.currency;
  const toDisplay = (amountMinor: number, fromCurrency?: string | null) => {
    const src = String(fromCurrency || pricing?.baseCurrency || currency).toUpperCase();
    const dest = String(currency).toUpperCase();
    const value = Number(amountMinor || 0);
    if (src === dest) return Math.round(value);
    const rate = pricing?.appliedRate || 1;
    return Math.round(value * rate * 10 ** (exponentOf(dest) - exponentOf(src)));
  };
  const money = (amountMinor: number, fromCurrency?: string | null) => formatMinor(toDisplay(amountMinor, fromCurrency), currency, locale);
  const blocking = pricing?.issues.filter((i) => i.severity === 'error' && !i.lineKey) ?? [];
  const canCheckout = Boolean(pricing && pricing.lines.length > 0 && !pricing.issues.some((i) => i.severity === 'error'));
  /* The buyer's carrier decides the shipping line: its own quote (in the supplier currency) is
     converted once, here, into the currency the rest of the summary uses. */
  const choice = store.shippingChoice;
  const chosenShippingMinor = choice && typeof choice.priceMinor === 'number' && choice.priceMinor >= 0
    ? toDisplay(choice.priceMinor, choice.currency || pricing?.baseCurrency)
    : null;
  const ruleShippingMinor = pricing?.display.shippingMinor ?? 0;
  /* The window shown is the one of the service the buyer picked, not the cart's fallback rule. */
  const deliveryWindow = (group: { minDays: number | null; maxDays: number | null }) => {
    const min = choice?.minDays ?? group.minDays;
    const max = choice?.maxDays ?? group.maxDays;
    return min !== null && max !== null ? ` · ${t('deliveryEstimate')} ${min}–${max} ${t('days')}` : '';
  };
  const shippingPreviewMinor = chosenShippingMinor ?? ruleShippingMinor;
  const totalPreviewMinor = pricing ? pricing.display.totalMinor - ruleShippingMinor + shippingPreviewMinor : 0;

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
                  {line.image ? <img src={line.image} alt={line.title} width={72} height={72} loading="lazy" decoding="async" /> : <Package size={22} />}
                </span>
                <div className="cart-line-info">
                  <Link href={`/${locale}/product/${line.slug}`} className="cart-line-title">{line.title}</Link>
                  <span className="cart-line-meta">
                    {line.variantName ? `${line.variantName} · ` : ''}
                    {PRODUCT_TYPE_LABELS[line.type]?.[locale] ?? line.type}
                    {line.sku ? ` · ${line.sku}` : ''}
                  </span>
                  {/* Services sold with a value from the buyer (domain name): shown here and
                      editable, so a typo does not force the buyer to redo the whole cart. */}
                  {(line.customerInputKind || line.customerInput) && (
                    <LineInput line={line} locale={locale} />
                  )}
                  <span className="cart-line-meta">
                    {money(line.effectiveUnitPriceMinor, line.currency)}
                    {/* Sans unité renseignée (ou unité neutre), « / unité » n'apporte rien : on
                        n'écrit rien plutôt que d'inventer une unité. */}
                    {line.type === 'digital_download' || line.type === 'digital_license' || line.type === 'digital_subscription' || isNeutralUnit(line.unitLabel)
                      ? ''
                      : ` / ${unitLabel(locale, line.unitLabel)}`}
                    {line.savedMinor > 0 && (
                      <span className="saving-pill" style={{ marginLeft: 8 }}>
                        {t('tierSave')} {money(line.savedMinor, line.currency)}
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
                  <span className="muted" style={{ fontSize: '0.8rem' }}>{formatQuantity(line.quantity, locale)} × {money(line.effectiveUnitPriceMinor, line.currency)}</span>
                  <span className="line-total">{money(line.lineTotalMinor, line.currency)}</span>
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
                      {money(g.subtotalMinor, pricing.baseCurrency)}
                      {' · '}
                      {g.type === 'physical'
                        ? g.destinationCountry
                          ? `${g.destinationCountry}${deliveryWindow(g)}`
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
              <strong>{money(pricing.display.subtotalMinor, currency)}</strong>
            </div>
            {pricing.display.discountMinor > 0 && (
              <div className="summary-row discount">
                <span>{t('discount')}</span>
                <strong>−{money(pricing.display.discountMinor, currency)}</strong>
              </div>
            )}
            <div className="summary-row">
              <span>{t('shipping')}</span>
              <span>
                {chosenShippingMinor !== null
                  ? <>{money(shippingPreviewMinor, currency)}<span className="summary-note" style={{ display: 'block', margin: 0, fontSize: '0.72rem' }}>{choice?.carrier}{choice?.minDays != null && choice?.maxDays != null ? ` · ${choice.minDays}–${choice.maxDays} ${t('days')}` : ''}</span></>
                  : physicalGroups(pricing).length > 0
                    ? pricing.countryCode
                      ? <>{money(ruleShippingMinor, currency)}<span className="summary-note" style={{ display: 'block', margin: 0, fontSize: '0.72rem' }}>{locale === 'fr' ? 'estimation — choisissez un transporteur' : 'estimate — choose a carrier'}</span></>
                      : t('calculatedAtCheckout')
                    : ruleShippingMinor === 0 ? t('free') : money(ruleShippingMinor, currency)}
              </span>
            </div>
            <div className="summary-row">
              <span>{t('tax')}</span>
              <span className="summary-note" style={{ margin: 0 }}>{t('calculatedAtCheckout')}</span>
            </div>
            <div className="summary-row total">
              <span>{t('total')}</span>
              <strong>{money(totalPreviewMinor, currency)}</strong>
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
              {!pricing.fxAvailable
                ? issueMessage(locale, 'fx_unavailable')
                : pricing.baseCurrency.toUpperCase() === currency.toUpperCase()
                  ? (locale === 'fr' ? `Tous les montants sont en ${currency}.` : `All amounts are in ${currency}.`)
                  : `${t('pricesConverted')}: ${pricing.baseCurrency} → ${currency} (${pricing.appliedRate.toFixed(4)})${pricing.fxRateAt ? ` · ${pricing.fxRateAt}` : ''}`}
            </p>
            <Link href={`/${locale}/shop`} className="btn btn-ghost btn-block">{t('continueShopping')}</Link>
          </aside>
        </div>
      )}
    </div>
  );
}


/**
 * The value the buyer supplies for a service line (a domain name). Kept next to the line
 * rather than on the product page only: it can be fixed here, and the server re-validates it.
 */
function LineInput({ line, locale }: { line: CartLineClient; locale: 'fr' | 'en' }) {
  const store = useStore();
  const t = createTranslator(locale);
  const [value, setValue] = useState(line.customerInput ?? '');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { setValue(line.customerInput ?? ''); }, [line.customerInput]);

  if (!line.customerInputKind) {
    return (
      <span className="cart-line-meta" style={{ fontWeight: 500 }}>
        {line.customerInput}
      </span>
    );
  }

  const save = async () => {
    setError(null);
    const result = await store.setLineInput(line.itemId, value.trim());
    if (!result.ok) setError(result.error || t('customerInputInvalidDomain'));
  };

  return (
    <form
      className="cart-line-input"
      onSubmit={(event) => { event.preventDefault(); void save(); }}
    >
      <label htmlFor={`line-input-${line.itemId}`} className="cart-line-meta" style={{ fontWeight: 500 }}>
        {line.customerInputLabel || t('customerInputDefaultLabel')}
      </label>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input
          id={`line-input-${line.itemId}`}
          className="input"
          style={{ maxWidth: 260, fontSize: '0.86rem' }}
          value={value}
          onChange={(event) => { setValue(event.target.value); setError(null); }}
          placeholder={locale === 'fr' ? 'monprojet.com' : 'myproject.com'}
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={253}
        />
        <button type="submit" className="btn btn-sm btn-outline" disabled={store.cartBusy || value.trim() === (line.customerInput ?? '')}>
          {t('customerInputSave')}
        </button>
      </div>
      {error && <p className="field-hint" style={{ color: 'var(--danger)' }}>{error}</p>}
    </form>
  );
}
