'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, Download, Globe2, Loader2, Minus, Plus, Search, ShieldCheck, Truck, Wrench } from 'lucide-react';
import { useStore } from './store-provider';
import { collapseRepeatedParagraphs } from '../../lib/text';
import { PRODUCT_TYPE_LABELS, createTranslator, isNeutralUnit, issueMessage, unitLabel } from '../../lib/i18n';
import { formatMinor, formatQuantity } from '../../lib/format';
import type { CatalogCard } from './shell';
import { countryName } from '../../lib/commerce/regions';
import { ShippingChooser } from './shipping-chooser';

/** Pure client-side preview of tier pricing. The authoritative amount is always recomputed server-side. */
function previewTier(base: number, tiers: CatalogCard['tiers'], qty: number, mode: string) {
  if (!Array.isArray(tiers) || !tiers.length || qty <= 0) return { unit: base, total: base * qty };
  if (mode === 'progressive') {
    let amount = 0; let cursor = 0; let price = base;
    for (const tier of tiers) {
      if (cursor >= qty) break;
      if (cursor < tier.min) {
        const gap = Math.min(tier.min, qty) - cursor;
        amount += gap * price;
        cursor += gap;
      }
      const end = tier.max === null ? qty : Math.min(tier.max, qty);
      if (end > cursor) { amount += (end - cursor) * tier.unitPriceMinor; cursor = end; }
      price = tier.unitPriceMinor;
    }
    if (cursor < qty) amount += (qty - cursor) * price;
    return { unit: Math.round(amount / qty), total: Math.round(amount) };
  }
  let applied: CatalogCard['tiers'][number] | null = null;
  for (const tier of tiers) {
    if (qty < tier.min) break;
    if (tier.max !== null && qty > tier.max) continue;
    applied = tier;
  }
  if (!applied) {
    const reached = (Array.isArray(tiers) ? tiers : []).filter((t) => t.min <= qty);
    applied = reached.length ? reached[reached.length - 1] : null;
  }
  const unit = applied ? applied.unitPriceMinor : base;
  return { unit, total: unit * qty };
}

/**
 * A supplier sometimes names its variant after the product itself. Showing that would print the
 * title once per option, so such a name falls back to a numbered model.
 */
/** Same shape the database accepts: a bare hostname, no scheme, no path. */
function isDomainLike(value: string): boolean {
  return /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i.test(value.trim());
}

function variantDisplayName(name: string, title: string, index: number, locale: 'fr' | 'en'): string {
  const key = (value: string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '');
  const clean = String(name ?? '').trim();
  if (!clean || /^(default|model|mod[eè]le|variant|variante)$/i.test(clean)) {
    return `${locale === 'fr' ? 'Modèle' : 'Model'} ${index + 1}`;
  }
  const nameKey = key(clean);
  const titleKey = key(String(title ?? ''));
  if (titleKey && nameKey && (nameKey === titleKey || (titleKey.length > 8 && nameKey.startsWith(titleKey)))) {
    const rest = clean.slice(String(title).length).replace(/^[\s\-–—:;,/|·()]+/, '').trim();
    return rest || `${locale === 'fr' ? 'Modèle' : 'Model'} ${index + 1}`;
  }
  return clean;
}

export function ProductPurchase({ product, locale }: { product: CatalogCard; locale: 'fr' | 'en' }) {
  const store = useStore();
  const t = createTranslator(locale);
  const variants = useMemo(() => (Array.isArray(product.variants) ? product.variants : []), [product.variants]);
  const multiVariant = variants.length > 1;
  const [variantId, setVariantId] = useState<string>(variants.length === 1 ? variants[0].id : '');
  /* One quantity per model: a buyer can take « Noir × 2 » and « Blanc × 1 » in the same order. */
  const [picks, setPicks] = useState<Record<string, number>>({});
  const [variantQuery, setVariantQuery] = useState('');
  const [modelsOpen, setModelsOpen] = useState(variants.length <= 6);
  const [quantity, setQuantity] = useState<number>(Math.max(1, product.minOrderQuantity));
  /* Services such as domain names only make sense with a value the buyer supplies. */
  const needsInput = Boolean(product.customerInputKind);
  const [customerInput, setCustomerInput] = useState('');
  /* Vérification de disponibilité : bouton explicite, jamais à la frappe — chaque appel
     consomme du quota chez le revendeur. Masqué si la passerelle n'est pas configurée. */
  const [checking, setChecking] = useState(false);
  /* L'instance gratuite Render peut mettre une minute à se réveiller : au bout de 4 secondes on
     le dit, plutôt que de laisser un bouton qui tourne sans explication. */
  const [checkSlow, setCheckSlow] = useState(false);
  const [checkHidden, setCheckHidden] = useState(false);
  const [availability, setAvailability] = useState<{ status: string; premium: boolean; needsDocuments: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(false);

  const variant = variants.find((v) => v.id === variantId) ?? null;
  /* Le prix dépend de l'extension : un domaine doit être vendu avec la variante de SON
     extension, sinon un `.store` saisi pendant qu'un `.com` est sélectionné part au prix du
     `.com` — et le registre refuse ou facture autre chose. */
  const isDomainProduct = product.customerInputKind === 'domain';
  /* « assavendo.co.uk » → « .co.uk » : une extension peut avoir plusieurs étiquettes. */
  const tldOf = (value: string) => {
    const clean = String(value).trim().toLowerCase().replace(/^www\./, '');
    const match = clean.match(/^[a-z0-9-]{2,63}(\.[a-z0-9-]{2,24}(\.[a-z0-9-]{2,24})?)$/);
    return match ? match[1] : '';
  };
  const variantTld = (name: string) => `.${String(name).trim().toLowerCase().replace(/^\./, '')}`;
  const typedTld = tldOf(customerInput);
  const matchingVariant = typedTld ? variants.find((entry) => variantTld(entry.name) === typedTld) ?? null : null;
  const tldNotSold = Boolean(isDomainProduct && typedTld && variants.length > 0 && !matchingVariant);
  const chosenCount = Object.values(picks).filter((value) => value > 0).length;
  /* The shipping preview quotes what would leave the warehouse if the buyer added this page. */
  const shippingPreviewQuantity = multiVariant
    ? Math.max(1, Object.values(picks).reduce((total, value) => total + Math.max(0, value), 0))
    : quantity;
  const shippingPreviewVariant = multiVariant
    ? (Object.entries(picks).find(([, value]) => value > 0)?.[0] ?? null)
    : (variantId || null);
  const visibleVariants = useMemo(() => {
    const needle = variantQuery.trim().toLowerCase();
    return variants
      .map((entry, index) => ({ v: entry, index }))
      .filter(({ v, index }) => !needle || variantDisplayName(v.name, product.title, index, locale).toLowerCase().includes(needle));
  }, [variants, variantQuery, product.title, locale]);
  const baseUnit = variant?.priceMinor ?? product.basePriceMinor;
  const multiple = Math.max(1, product.orderMultiple);
  const min = Math.max(1, product.minOrderQuantity);
  const max = product.maxOrderQuantity;
  const outOfStock = product.availableQuantity !== null && product.availableQuantity <= 0 && !product.backorderAllowed;
  const effectiveMax = product.availableQuantity !== null && !product.backorderAllowed
    ? Math.min(max ?? Number.MAX_SAFE_INTEGER, product.availableQuantity)
    : max;

  /* "par unité" adds nothing to a download, where the price is simply the price. It stays
     for physical and service listings, and for any unit that carries meaning (lot, heure). */
  const unit = unitLabel(locale, product.unitLabel);
  const digital = product.type === 'digital_download' || product.type === 'digital_license' || product.type === 'digital_subscription';
  const showUnit = !(digital && isNeutralUnit(product.unitLabel));

  const preview = useMemo(() => previewTier(baseUnit, product.tiers, quantity, product.tierMode), [baseUnit, product.tiers, quantity, product.tierMode]);
  const saved = Math.max(0, baseUnit * quantity - preview.total);
  const nextTier = (Array.isArray(product.tiers) ? product.tiers : []).find((tier) => tier.min > quantity) ?? null;

  const normalize = (value: number) => {
    let q = Number.isFinite(value) ? Math.max(min, value) : min;
    if (multiple > 1) {
      const steps = Math.ceil((q - min) / multiple - 1e-9);
      q = min + Math.max(0, steps) * multiple;
    }
    if (!product.allowFractional) q = Math.round(q);
    if (effectiveMax !== null && q > effectiveMax) {
      if (multiple > 1) {
        const down = Math.floor((effectiveMax - min) / multiple + 1e-9);
        q = min + Math.max(0, down) * multiple;
      } else {
        q = effectiveMax;
      }
    }
    return q;
  };

  const changeQuantity = (next: number) => {
    setQuantity(normalize(next));
    setAdded(false);
  };

  const setPick = (id: string, value: number) => {
    const next = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
    setPicks((prev) => ({ ...prev, [id]: next }));
    setVariantId(id);
    setAdded(false);
  };

  const verifyDomain = async () => {
    const value = customerInput.trim();
    if (!value || checking) return;
    setChecking(true);
    setCheckSlow(false);
    setAvailability(null);
    const slowTimer = setTimeout(() => setCheckSlow(true), 4000);
    try {
      const response = await fetch('/api/domains/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: value }),
      });
      const data = (await response.json()) as { configured?: boolean; status?: string; premium?: boolean; needsDocuments?: boolean };
      if (data.configured === false) {
        setCheckHidden(true);
        return;
      }
      setAvailability({
        status: data.status || 'unknown',
        premium: data.premium === true,
        needsDocuments: data.needsDocuments === true,
      });
    } catch {
      setAvailability({ status: 'unknown', premium: false, needsDocuments: false });
    } finally {
      clearTimeout(slowTimer);
      setChecking(false);
      setCheckSlow(false);
    }
  };

  /* Un nom premium ne coûte pas le prix de son extension : le registre le facture à part,
     parfois plusieurs centaines d'euros. Le vendre au tarif standard ferait payer la boutique.
     On refuse l'ajout et on renvoie vers un devis. */
  const premiumBlocked = availability?.status === 'available' && availability.premium;

  useEffect(() => {
    if (!isDomainProduct || !matchingVariant) return;
    setVariantId((current) => (current === matchingVariant.id ? current : matchingVariant.id));
  }, [isDomainProduct, matchingVariant]);

  const handleAdd = async () => {
    setError(null);
    if (tldNotSold) {
      setError(t('domainTldNotSold'));
      return;
    }
    if (premiumBlocked) {
      setError(t('domainPremiumBlocked'));
      return;
    }
    if (needsInput) {
      const value = customerInput.trim();
      if (!value) {
        setError(t('customerInputRequired'));
        return;
      }
      if (product.customerInputKind === 'domain' && !isDomainLike(value)) {
        setError(t('customerInputInvalidDomain'));
        return;
      }
    }
    const input = needsInput ? customerInput.trim() : null;
    if (multiVariant) {
      /* Every chosen model becomes its own cart line, with its own quantity. */
      const chosen = variants.filter((entry) => (picks[entry.id] ?? 0) > 0);
      if (!chosen.length) {
        setError(t('chooseVariant'));
        return;
      }
      setBusy(true);
      for (const entry of chosen) {
        const result = await store.addToCart(product.id, normalize(picks[entry.id] ?? 0), entry.id, input);
        if (!result.ok) {
          setBusy(false);
          setError(result.error || t('errorGeneric'));
          return;
        }
      }
      setBusy(false);
      setPicks({});
      setAdded(true);
      return;
    }
    setBusy(true);
    const result = await store.addToCart(product.id, quantity, variantId || null, input);
    setBusy(false);
    if (!result.ok) {
      setError(result.error || t('errorGeneric'));
      return;
    }
    setAdded(true);
    setCustomerInput('');
  };

  const label = PRODUCT_TYPE_LABELS[product.type]?.[locale] ?? product.type;
  const delivery = product.type === 'physical_dropship'
    ? { icon: <Truck size={17} />, title: t('deliveryPhysical'), text: t('deliveryPhysicalText') }
    : isDomainProduct
      ? { icon: <Globe2 size={17} />, title: t('deliveryDomain'), text: t('deliveryDomainText') }
      : product.type === 'web_service'
        ? { icon: <Wrench size={17} />, title: t('deliveryService'), text: t('deliveryServiceText') }
      : { icon: <Download size={17} />, title: t('deliveryDigital'), text: t('deliveryDigitalText') };

  return (
    <div className="detail-info">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <span className="badge badge-brand">{label}</span>
        {product.category && <span className="badge">{locale === 'fr' ? product.category.name_fr : product.category.name_en}</span>}
        {outOfStock ? (
          <span className="badge badge-danger">{t('outOfStock')}</span>
        ) : product.availableQuantity !== null && product.availableQuantity > 0 ? (
          <span className="badge badge-success">{product.availableQuantity} {t('stockLeft')}</span>
        ) : product.backorderAllowed ? (
          <span className="badge badge-info">{locale === 'fr' ? 'Précommande possible' : 'Backorder available'}</span>
        ) : null}
      </div>

      {/* Shipping facts at a glance: weight and size decide the carrier price, the origin and the
          handling time decide the delay the buyer is promised. */}
      {(product.weightGrams || product.dimensions || product.originCountry || product.warrantyMonths || product.processingDays) && (
        <ul className="detail-facts">
          {(product.originCountry || (product.shippingOrigins?.length ?? 0) > 0) && (
            <li>
              <b>{locale === 'fr' ? 'Expédié depuis' : 'Ships from'}</b>
              <span>
                {(() => {
                  /* Every warehouse holding the item is a valid departure point (CN, FR, US…):
                     showing only the first one hid the closer warehouse from the buyer. */
                  const codes: string[] = product.shippingOrigins?.length
                    ? product.shippingOrigins
                    : product.originCountry
                      ? [product.originCountry]
                      : [];
                  return codes.map((code) => countryName(code, locale)).join(', ');
                })()}
              </span>
            </li>
          )}
          {product.weightGrams ? (
            <li><b>{locale === 'fr' ? 'Poids' : 'Weight'}</b><span>{product.weightGrams >= 1000 ? `${(product.weightGrams / 1000).toFixed(2)} kg` : `${product.weightGrams} g`}</span></li>
          ) : null}
          {product.dimensions?.lengthMm && product.dimensions?.widthMm && product.dimensions?.heightMm ? (
            <li>
              <b>{locale === 'fr' ? 'Dimensions' : 'Size'}</b>
              <span>{`${product.dimensions.lengthMm}×${product.dimensions.widthMm}×${product.dimensions.heightMm} mm`}</span>
            </li>
          ) : null}
          {product.processingDays ? (
            <li><b>{locale === 'fr' ? 'Préparation' : 'Handling'}</b><span>{locale === 'fr' ? `${product.processingDays} j` : `${product.processingDays} d`}</span></li>
          ) : null}
          {product.warrantyMonths ? (
            <li><b>{locale === 'fr' ? 'Garantie' : 'Warranty'}</b><span>{locale === 'fr' ? `${product.warrantyMonths} mois` : `${product.warrantyMonths} mo`}</span></li>
          ) : null}
        </ul>
      )}

      <h1 className="detail-title">{product.title}</h1>
      {product.shortDescription && <p className="lede" style={{ fontSize: '1rem' }}>{product.shortDescription}</p>}

      <div className="detail-price">
        <span className="price">{store.formatPrice(preview.unit, product.baseCurrency)}</span>
        {product.compareAtPriceMinor && product.compareAtPriceMinor > baseUnit && (
          <span className="price-compare">{store.formatPrice(product.compareAtPriceMinor, product.baseCurrency)}</span>
        )}
        {showUnit && (
          <span className="muted" style={{ fontSize: '0.86rem' }}>
            {locale === 'fr' ? 'par' : 'per'} {unit}
            {product.tierMode === 'progressive' ? (locale === 'fr' ? ' · tarif par tranches' : ' · progressive tiers') : ''}
          </span>
        )}
        {saved > 0 && <span className="saving-pill">{t('tierSave')} {store.formatPrice(saved, product.baseCurrency)}</span>}
      </div>

      {multiVariant && (
        <details
          className="variant-block"
          open={modelsOpen}
          onToggle={(event) => setModelsOpen((event.currentTarget as HTMLDetailsElement).open)}
        >
          <summary>
            <span>
              {isDomainProduct ? (locale === 'fr' ? 'Extensions' : 'Extensions') : (locale === 'fr' ? 'Modèles' : 'Models')}
              <span className="variant-count"> · {variants.length}</span>
              {chosenCount > 0 && <span className="variant-count"> · {chosenCount} {locale === 'fr' ? 'choisi(s)' : 'selected'}</span>}
            </span>
            <ChevronDown size={15} className="chev" aria-hidden="true" />
          </summary>
          {variants.length > 10 && (
            <div className="variant-tools">
              <input
                className="input"
                type="search"
                value={variantQuery}
                onChange={(event) => setVariantQuery(event.target.value)}
                placeholder={locale === 'fr' ? 'Rechercher un modèle, une taille, une couleur…' : 'Search a model, size or colour…'}
                aria-label={locale === 'fr' ? 'Rechercher un modèle' : 'Search a model'}
              />
            </div>
          )}
          <div className="variant-list" role="group" aria-label={t('variant')}>
            {visibleVariants.map(({ v: entry, index }) => {
              const picked = picks[entry.id] ?? 0;
              const label = variantDisplayName(entry.name, product.title, index, locale);
              return (
                <div key={entry.id} className={`variant-row${picked > 0 ? ' is-selected' : ''}`}>
                  <span className="variant-name">
                    <b title={label}>{label}</b>
                    {entry.priceMinor !== null && (
                      <small>
                        {store.formatPrice(entry.priceMinor, entry.currency)}
                        {entry.renewalMinor
                          ? ` · ${locale === 'fr' ? 'renouv.' : 'renewal'} ${store.formatPrice(entry.renewalMinor, entry.currency)}`
                          : ''}
                      </small>
                    )}
                  </span>
                  <div className="qty-picker sm">
                    <button
                      type="button"
                      aria-label={`− ${label}`}
                      disabled={picked <= 0}
                      onClick={() => setPick(entry.id, Math.max(0, picked - Math.max(1, multiple)))}
                    >
                      <Minus size={13} />
                    </button>
                    <input
                      type="number"
                      aria-label={`${locale === 'fr' ? 'Quantité' : 'Quantity'} ${label}`}
                      value={picked}
                      min={0}
                      max={effectiveMax ?? undefined}
                      step={Math.max(1, multiple)}
                      onChange={(event) => setPick(entry.id, Number(event.target.value))}
                    />
                    <button
                      type="button"
                      aria-label={`+ ${label}`}
                      disabled={effectiveMax !== null && picked + Math.max(1, multiple) > effectiveMax}
                      onClick={() => setPick(entry.id, picked + Math.max(1, multiple))}
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
            {visibleVariants.length === 0 && (
              <p className="variant-empty">{locale === 'fr' ? 'Aucun modèle ne correspond.' : 'No model matches.'}</p>
            )}
          </div>
        </details>
      )}

      {(Array.isArray(product.tiers) ? product.tiers : []).length > 0 && (
        <div className="detail-block">
          <h2>{t('quantityTiers')}</h2>
          <table className="tier-table">
            <thead>
              <tr>
                <th>{t('tierQty')}</th>
                <th className="num">{t('tierUnit')}</th>
                <th className="num">{t('tierSave')}</th>
              </tr>
            </thead>
            <tbody>
              {(Array.isArray(product.tiers) ? product.tiers : []).map((tier) => {
                const active = tier.min <= quantity && (tier.max === null || quantity <= tier.max);
                const savingPct = baseUnit > 0 ? Math.round(((baseUnit - tier.unitPriceMinor) / baseUnit) * 100) : 0;
                return (
                  <tr key={tier.min} className={active ? 'tier-active' : undefined}>
                    <td>{tier.max === null ? `${tier.min}+` : `${tier.min}–${tier.max}`} {unit}</td>
                    <td className="num">{formatMinor(tier.unitPriceMinor, product.baseCurrency, locale)}</td>
                    <td className="num">{savingPct > 0 ? `−${savingPct}%` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {nextTier && (
            <p className="field-hint">
              {t('nextTier', { qty: formatQuantity(nextTier.min, locale), unit })} → {formatMinor(nextTier.unitPriceMinor, product.baseCurrency, locale)}
            </p>
          )}
        </div>
      )}

      <div className="rule-chips">
        {min > 1 && <span className="rule-chip">{t('minOrder', { qty: formatQuantity(min, locale), unit })}</span>}
        {multiple > 1 && <span className="rule-chip">{t('orderMultiple', { qty: formatQuantity(multiple, locale) })}</span>}
        {max !== null && <span className="rule-chip">{t('maxOrder', { qty: formatQuantity(max, locale), unit })}</span>}
        {product.allowFractional && <span className="rule-chip">{t('fractionalAllowed')}</span>}
      </div>

      {needsInput && (
        <div className="detail-block" style={{ marginBottom: 0 }}>
          <label htmlFor="customer-input" style={{ display: 'block', fontWeight: 600, fontSize: '0.9rem', marginBottom: 6 }}>
            {product.customerInputLabel || t('customerInputDefaultLabel')}
            <span aria-hidden="true"> *</span>
          </label>
          <input
            id="customer-input"
            className="input"
            value={customerInput}
            onChange={(event) => { setCustomerInput(event.target.value); setAdded(false); }}
            placeholder={locale === 'fr' ? 'monprojet.com' : 'myproject.com'}
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={253}
            required
            aria-describedby={product.customerInputHelp ? 'customer-input-help' : undefined}
          />
          {product.customerInputHelp && (
            <p className="field-hint" id="customer-input-help">{product.customerInputHelp}</p>
          )}
          {product.customerInputKind === 'domain' && !checkHidden && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 8 }}>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => void verifyDomain()}
                disabled={checking || !customerInput.trim()}
              >
                {checking ? <Loader2 size={13} className="spin" aria-hidden="true" /> : <Search size={13} aria-hidden="true" />}
                {t('checkAvailability')}
              </button>
              {checking && checkSlow && (
                <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  {t('domainCheckWaking')}
                </span>
              )}
              {availability && (
                <span
                  role="status"
                  style={{
                    fontSize: '0.84rem',
                    fontWeight: 600,
                    color: availability.status === 'available'
                      ? 'var(--success, #067647)'
                      : availability.status === 'unknown'
                        ? 'var(--text-muted)'
                        : 'var(--danger, #b42318)',
                  }}
                >
                  {availability.status === 'available' && t('domainAvailable')}
                  {availability.status === 'taken' && t('domainTaken')}
                  {availability.status === 'unsupported' && t('domainUnsupported')}
                  {availability.status === 'invalid' && t('domainInvalid')}
                  {availability.status === 'unknown' && t('domainCheckUnknown')}
                  {availability.premium && availability.status === 'available' ? ` · ${t('domainPremium')}` : ''}
                  {premiumBlocked ? (
                    <span style={{ display: 'block', fontWeight: 500, color: 'var(--text-muted)', marginTop: 4 }}>
                      {t('domainPremiumBlocked')}
                    </span>
                  ) : null}
                  {availability.needsDocuments && availability.status === 'available' ? ` · ${t('domainDocuments')}` : ''}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
        {/* One domain, one certificate: a quantity stepper would only suggest a choice that
            does not exist. It stays for everything that can genuinely be bought twice. */}
        {!multiVariant && effectiveMax !== 1 && <div className="qty-picker">
          <button type="button" aria-label="−" disabled={quantity <= min} onClick={() => changeQuantity(quantity - multiple)}><Minus size={15} /></button>
          <input
            type="number"
            aria-label={t('quantity')}
            value={quantity}
            min={min}
            max={effectiveMax ?? undefined}
            step={product.allowFractional ? 0.1 : multiple}
            onChange={(e) => changeQuantity(Number(e.target.value))}
          />
          <button type="button" aria-label="+" disabled={effectiveMax !== null && quantity + multiple > effectiveMax} onClick={() => changeQuantity(quantity + multiple)}><Plus size={15} /></button>
        </div>}
        <button className="btn btn-primary btn-lg" onClick={handleAdd} disabled={busy || outOfStock || premiumBlocked} aria-busy={busy}>
          {outOfStock
            ? t('outOfStock')
            : busy
              ? <><span className="spinner" aria-hidden="true" /> {t('adding')}</>
              : added
                ? <><Check size={17} /> {t('added')}</>
                : t('addToCart')}
        </button>
      </div>
      {effectiveMax !== null && effectiveMax <= 0 && !product.backorderAllowed && (
        <div className="alert alert-warning">{t('outOfStock')}</div>
      )}
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      {/* The delivery modes are visible here, before the cart: same carriers, same prices. */}
      {product.type === 'physical_dropship' && (
        <ShippingChooser
          preview={{ productId: product.id, variantId: shippingPreviewVariant, quantity: shippingPreviewQuantity }}
          title={locale === 'fr' ? 'Mode de livraison' : 'Delivery method'}
        />
      )}

      <p className="field-hint">
        {locale === 'fr'
          ? 'Le montant définitif (remises, change, livraison) est recalculé et figé côté serveur dans le devis avant paiement.'
          : 'The final amount (discounts, FX, shipping) is recomputed and locked server-side in the quote before payment.'}
      </p>

      <div className="delivery-note">
        {delivery.icon}
        <div>
          <b>{delivery.title}</b>
          <span>{delivery.text}</span>
        </div>
      </div>

      <div className="detail-block">
        <h2>{t('productDetails')}</h2>
        <p style={{ whiteSpace: 'pre-line', color: 'var(--text-muted)', fontSize: '0.92rem' }}>
          {collapseRepeatedParagraphs(product.description || product.shortDescription)}
        </p>
      </div>

      <div className="delivery-note" style={{ background: 'transparent', border: '1px solid var(--line)' }}>
        <ShieldCheck size={17} />
        <div>
          <b>{t('homeTrustSecureTitle')}</b>
          <span>{t('homeTrustSecureText')}</span>
        </div>
      </div>
    </div>
  );
}
