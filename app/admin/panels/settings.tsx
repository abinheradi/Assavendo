'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck, Coins, Globe2, Lock, Receipt, RotateCcw, Save, ShieldCheck, SlidersHorizontal, Store, Truck,
} from 'lucide-react';
import { DomainsSettingsPanel } from './domains-settings';
import { DnsSettingsPanel } from './dns-settings';
import { EnvSettingsPanel } from './env-settings';
import { DISPLAY_CURRENCIES, SHOP_COUNTRIES } from '../../../lib/commerce/options';
import type { AdminLang } from '../i18n';
import { SETTINGS_TEXT } from './settings-i18n';

const COUNTRY_CODES: string[] = [...SHOP_COUNTRIES];
const CURRENCY_CODES: string[] = [...DISPLAY_CURRENCIES];
import { countryName } from '../../../lib/format';
import { Alert, Btn, Switch, fmtDate } from '../ui';
import type { SettingsState } from '../types';

interface Props {
  lang: AdminLang;
  settings: SettingsState;
  dirtyKeys: Array<keyof SettingsState>;
  lastUpdate: string | null;
  saving: boolean;
  converting: boolean;
  onChange: (patch: Partial<SettingsState>) => void;
  onReset: () => void;
  onSave: (keys: Array<keyof SettingsState>) => void;
  onConvertCurrency: (next: string) => void;
}

const SECTIONS = [
  ['identity', 'Identity & legal', Store],
  ['currency', 'Currency & languages', Coins],
  ['pricing', 'Pricing & quotes', SlidersHorizontal],
  ['checkout', 'Checkout & tax', Receipt],
  ['fulfilment', 'Fulfilment', Truck],
  ['domains', 'Domain names', Globe2],
  ['readiness', 'Readiness & guarantees', ShieldCheck],
] as const;

type SectionId = (typeof SECTIONS)[number][0];

const SECTION_LABEL_KEYS: Record<SectionId, [string, string]> = {
  domains: ['domainsLabel', 'domainsLede'],
  identity: ['identityLabel', 'identityLede'],
  currency: ['currencyLabel', 'currencyLede'],
  pricing: ['pricingLabel', 'pricingLede'],
  checkout: ['checkoutLabel', 'checkoutLede'],
  fulfilment: ['fulfilmentLabel', 'fulfilmentLede'],
  readiness: ['readinessLabel', 'readinessLede'],
};

export function SettingsPanel({
  lang,
  settings,
  dirtyKeys,
  lastUpdate,
  saving,
  converting,
  onChange,
  onReset,
  onSave,
  onConvertCurrency,
}: Props) {
  const s = SETTINGS_TEXT[lang];
  const [active, setActive] = useState<SectionId>('identity');
  const dirty = dirtyKeys.length > 0;
  const dirtySet = useMemo(() => new Set(dirtyKeys.map(String)), [dirtyKeys]);

  useEffect(() => {
    const sections = SECTIONS.map(([id]) => document.getElementById(`set-${id}`)).filter(Boolean) as HTMLElement[];
    if (!sections.length || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) {
          const id = visible[0].target.id.replace('set-', '') as SectionId;
          setActive(id);
        }
      },
      { rootMargin: '-80px 0px -65% 0px', threshold: 0 },
    );
    sections.forEach((x) => observer.observe(x));
    return () => observer.disconnect();
  }, []);

  function jumpTo(id: SectionId) {
    setActive(id);
    document.getElementById(`set-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const rowError = (key: keyof SettingsState): string | null => {
    const value = settings[key];
    switch (key) {
      case 'enabled_locales':
        return Array.isArray(value) && value.length === 0 ? s.errLocales : null;
      case 'default_locale':
        return Array.isArray(settings.enabled_locales) && !settings.enabled_locales.includes(String(value)) ? s.errDefaultLocale : null;
      case 'fx_margin_percent': {
        const n = Number(value);
        return !Number.isFinite(n) || n < 0 || n > 50 ? s.errFx : null;
      }
      case 'quote_ttl_minutes': {
        const n = Number(value);
        return !Number.isInteger(n) || n < 5 || n > 240 ? s.errQuote : null;
      }
      case 'reservation_ttl_minutes': {
        const n = Number(value);
        return !Number.isInteger(n) || n < 5 || n > 120 ? s.errReserve : null;
      }
      case 'default_margin_percent': {
        const n = Number(value);
        return !Number.isFinite(n) || n < 0 || n > 500 ? s.errMargin : null;
      }
      case 'store_country':
        return /^[A-Z]{2}$/.test(String(value).trim()) ? null : s.errIso;
      case 'quote_country_hint':
        return /^[A-Z]{2}$/.test(String(value).trim()) ? null : s.errIso;
      case 'store_legal_name':
        return String(value).trim().length > 200 ? s.errMax200 : null;
      case 'store_company_number':
        return String(value).trim().length > 40 ? s.errMax40 : null;
      case 'store_registered_address':
        return String(value).trim().length > 400 ? s.errMax400 : null;
      case 'store_vat_number':
        return String(value).trim().length > 40 ? s.errMax40 : null;
      case 'store_vat_rate': {
        const n = Number(value);
        return !Number.isFinite(n) || n < 0 || n > 30 ? s.errVatRate : null;
      }
      case 'store_contact_email': {
        const v = String(value).trim();
        if (!v) return null;
        return v.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? s.errEmail : null;
      }
      default:
        return null;
    }
  };

  const errorCount = dirtyKeys.filter((k) => rowError(k)).length;

  const rowClass = (key: keyof SettingsState) => `adm-setting-row${dirtySet.has(key) ? ' is-dirty' : ''}`;

  const dirtyBadge = (key: keyof SettingsState) => dirtySet.has(key) ? <span className="adm-dirty-dot" title={s.dirtyAria} aria-label={s.dirtyAria} /> : null;

  const dirtyCountLabel = lang === 'fr'
    ? `${dirtyKeys.length} modification${dirtyKeys.length === 1 ? '' : 's'} non enregistrée${dirtyKeys.length === 1 ? '' : 's'}`
    : `${dirtyKeys.length} unsaved change${dirtyKeys.length === 1 ? '' : 's'}`;
  const fixCountLabel = errorCount > 0
    ? (lang === 'fr' ? ` · ${errorCount} à corriger` : ` · ${errorCount} to fix`)
    : '';

  return (
    <>
      <div className="adm-head">
        <div>
          <div className="adm-eyebrow">{s.eyebrow}</div>
          <h1>{s.title}</h1>
          <p>{s.lede}</p>
        </div>
        <div className="adm-head-actions">
          {lastUpdate && <span style={{ fontSize: 12.5, color: 'var(--adm-ink-3)' }}>{s.lastSaved} {fmtDate(lastUpdate, lang, true)}</span>}
        </div>
      </div>

      <div className="adm-settings-layout">
        <nav className="adm-settings-nav" aria-label={s.sectionsAria}>
          {SECTIONS.map(([id, fallbackLabel, Icon]) => (
            <button
              key={id}
              type="button"
              aria-current={active === id ? 'true' : undefined}
              onClick={() => jumpTo(id)}
            >
              <Icon size={15} aria-hidden="true" /> {s[SECTION_LABEL_KEYS[id][0] as keyof typeof s] || fallbackLabel}
            </button>
          ))}
        </nav>

        <div className="adm-settings-panel">
          {/* ------------------------------ Identity ------------------------------ */}
          <section id="set-identity" className="adm-card" aria-labelledby="h-identity">
            <div className="adm-card-head">
              <div><h2 id="h-identity">{s.identityLabel}</h2><p>{s.identityLede}</p></div>
            </div>
            <div className="adm-card-section">
              <div className={rowClass('store_legal_name')}>
                <div className="adm-setting-info"><b>{s.legalNameLabel} {dirtyBadge('store_legal_name')}</b><span>{s.legalNameHelp}</span></div>
                <div className="adm-setting-control wide">
                  <input className="input" aria-label={s.legalNameLabel} maxLength={200} value={settings.store_legal_name} onChange={(e) => onChange({ store_legal_name: e.target.value })} />
                </div>
              </div>
              {rowError('store_legal_name') && <span className="field-error err" style={{ display: 'block', fontSize: 12, color: 'var(--adm-danger)', marginTop: -6, marginBottom: 10 }}>{rowError('store_legal_name')}</span>}

              <div className={rowClass('store_company_number')}>
                <div className="adm-setting-info"><b>{s.companyNumberLabel} {dirtyBadge('store_company_number')}</b><span>{s.companyNumberHelp}</span></div>
                <div className="adm-setting-control wide">
                  <input className="input" aria-label={s.companyNumberLabel} maxLength={40} value={settings.store_company_number} onChange={(e) => onChange({ store_company_number: e.target.value })} />
                </div>
              </div>

              <div className={rowClass('store_registered_address')}>
                <div className="adm-setting-info"><b>{s.addressLabel} {dirtyBadge('store_registered_address')}</b><span>{s.addressHelp}</span></div>
                <div className="adm-setting-control wide">
                  <textarea className="textarea" aria-label={s.addressLabel} rows={3} maxLength={400} value={settings.store_registered_address} onChange={(e) => onChange({ store_registered_address: e.target.value })} />
                </div>
              </div>

              <div className={rowClass('store_vat_number')}>
                <div className="adm-setting-info"><b>{s.vatLabel} {dirtyBadge('store_vat_number')}</b><span>{s.vatHelp}</span></div>
                <div className="adm-setting-control wide">
                  <input className="input" aria-label={s.vatLabel} maxLength={40} value={settings.store_vat_number} onChange={(e) => onChange({ store_vat_number: e.target.value })} />
                </div>
              </div>

              <div className={rowClass('store_vat_rate')}>
                <div className="adm-setting-info"><b>{s.vatRateLabel} {dirtyBadge('store_vat_rate')}</b><span>{s.vatRateHelp}</span></div>
                <div className="adm-setting-control wide">
                  <input className="input" aria-label={s.vatRateLabel} type="number" min="0" max="30" step="0.1" value={settings.store_vat_rate} onChange={(e) => onChange({ store_vat_rate: e.target.value })} />
                </div>
              </div>

              <div className={rowClass('store_contact_email')}>
                <div className="adm-setting-info"><b>{s.contactEmailLabel} {dirtyBadge('store_contact_email')}</b><span>{s.contactEmailHelp}</span></div>
                <div className="adm-setting-control wide">
                  <input className="input" type="email" aria-label={s.contactEmailLabel} maxLength={254} placeholder="contact@example.com" value={settings.store_contact_email} onChange={(e) => onChange({ store_contact_email: e.target.value })} />
                </div>
              </div>
              {rowError('store_contact_email') && <span style={{ display: 'block', fontSize: 12, color: 'var(--adm-danger)', marginTop: -6, marginBottom: 10 }}>{rowError('store_contact_email')}</span>}

              <div className={rowClass('store_country')}>
                <div className="adm-setting-info"><b>{s.countryLabel} {dirtyBadge('store_country')}</b><span>{s.countryHelp}</span></div>
                <div className="adm-setting-control">
                  <select className="select" aria-label={s.countryLabel} value={COUNTRY_CODES.includes(settings.store_country) ? settings.store_country : ''} onChange={(e) => onChange({ store_country: e.target.value })}>
                    {!COUNTRY_CODES.includes(settings.store_country) && <option value={settings.store_country}>{settings.store_country || '—'}</option>}
                    {COUNTRY_CODES.map((code) => <option key={code} value={code}>{code}, {countryName(code, lang)}</option>)}
                  </select>
                </div>
              </div>
            </div>
          </section>

          {/* ------------------------------ Currency & languages ------------------------------ */}
          <section id="set-currency" className="adm-card" aria-labelledby="h-currency">
            <div className="adm-card-head">
              <div><h2 id="h-currency">{s.currencyLabel}</h2><p>{s.currencyLede}</p></div>
            </div>
            <div className="adm-card-section">
              <div className="adm-setting-row">
                <div className="adm-setting-info">
                  <b>{s.baseCurrencyLabel}</b>
                  <span>{s.baseCurrencyHelp}</span>
                </div>
                <div className="adm-setting-control">
                  <select
                    className="select"
                    aria-label={s.baseCurrencyLabel}
                    value={CURRENCY_CODES.includes(settings.base_currency) ? settings.base_currency : ''}
                    onChange={(e) => onConvertCurrency(e.target.value)}
                    disabled={converting}
                  >
                    {!CURRENCY_CODES.includes(settings.base_currency) && <option value="">{settings.base_currency}</option>}
                    {CURRENCY_CODES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                  {converting && <span style={{ fontSize: 12.5, color: 'var(--adm-ink-3)' }}>{s.converting}</span>}
                </div>
              </div>

              <div className={rowClass('enabled_locales')}>
                <div className="adm-setting-info"><b>{s.localesLabel} {dirtyBadge('enabled_locales')}</b><span>{s.localesHelp}</span></div>
                <div className="adm-setting-control" style={{ gap: 14 }}>
                  {(['fr', 'en'] as const).map((loc) => (
                    <label key={loc} className="adm-check" style={{ alignItems: 'center' }}>
                      <input
                        type="checkbox"
                        checked={settings.enabled_locales.includes(loc)}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? Array.from(new Set([...settings.enabled_locales, loc]))
                            : settings.enabled_locales.filter((x) => x !== loc);
                          onChange({ enabled_locales: next });
                        }}
                      />
                      <span>{loc === 'fr' ? 'Français' : 'English'}</span>
                    </label>
                  ))}
                </div>
              </div>
              {rowError('enabled_locales') && <span style={{ display: 'block', fontSize: 12, color: 'var(--adm-danger)', marginBottom: 10 }}>{rowError('enabled_locales')}</span>}

              <div className={rowClass('default_locale')}>
                <div className="adm-setting-info"><b>{s.defaultLocaleLabel} {dirtyBadge('default_locale')}</b><span>{s.defaultLocaleHelp}</span></div>
                <div className="adm-setting-control">
                  <select className="select" aria-label={s.defaultLocaleLabel} value={settings.default_locale} onChange={(e) => onChange({ default_locale: e.target.value })}>
                    {settings.enabled_locales.includes('fr') && <option value="fr">Français</option>}
                    {settings.enabled_locales.includes('en') && <option value="en">English</option>}
                    {!settings.enabled_locales.includes(settings.default_locale) && <option value={settings.default_locale}>{settings.default_locale}</option>}
                  </select>
                </div>
              </div>
              {rowError('default_locale') && <span style={{ display: 'block', fontSize: 12, color: 'var(--adm-danger)', marginBottom: 10 }}>{rowError('default_locale')}</span>}

              <div className={rowClass('fx_margin_percent')}>
                <div className="adm-setting-info"><b>{s.fxLabel} {dirtyBadge('fx_margin_percent')}</b><span>{s.fxHelp}</span></div>
                <div className="adm-setting-control">
                  <input className="input" aria-label={s.fxLabel} type="number" min="0" max="50" step="0.1" value={settings.fx_margin_percent} onChange={(e) => onChange({ fx_margin_percent: e.target.value })} />
                  <span className="unit">%</span>
                </div>
              </div>
              {rowError('fx_margin_percent') && <span style={{ display: 'block', fontSize: 12, color: 'var(--adm-danger)', marginBottom: 10 }}>{rowError('fx_margin_percent')}</span>}

              <div className={rowClass('display_rounding')}>
                <div className="adm-setting-info"><b>{s.roundingLabel} {dirtyBadge('display_rounding')}</b><span>{s.roundingHelp}</span></div>
                <div className="adm-setting-control">
                  <select className="select" aria-label={s.roundingLabel} value={settings.display_rounding} onChange={(e) => onChange({ display_rounding: e.target.value })}>
                    <option value="none">{s.optNone}</option>
                    <option value="nearest_unit">{s.optNearest}</option>
                    <option value="ending_99">{s.optEnding99}</option>
                  </select>
                </div>
              </div>
            </div>
          </section>

          {/* ------------------------------ Pricing & quotes ------------------------------ */}
          <section id="set-pricing" className="adm-card" aria-labelledby="h-pricing">
            <div className="adm-card-head">
              <div><h2 id="h-pricing">{s.pricingLabel}</h2><p>{s.pricingLede}</p></div>
            </div>
            <div className="adm-card-section">
              <div className={rowClass('quote_ttl_minutes')}>
                <div className="adm-setting-info"><b>{s.quoteLabel} {dirtyBadge('quote_ttl_minutes')}</b><span>{s.quoteHelp}</span></div>
                <div className="adm-setting-control">
                  <input className="input" aria-label={s.quoteLabel} type="number" min="5" max="240" step="1" value={settings.quote_ttl_minutes} onChange={(e) => onChange({ quote_ttl_minutes: e.target.value })} />
                  <span className="unit">min</span>
                </div>
              </div>
              {rowError('quote_ttl_minutes') && <span style={{ display: 'block', fontSize: 12, color: 'var(--adm-danger)', marginBottom: 10 }}>{rowError('quote_ttl_minutes')}</span>}

              <div className={rowClass('reservation_ttl_minutes')}>
                <div className="adm-setting-info"><b>{s.reservationLabel} {dirtyBadge('reservation_ttl_minutes')}</b><span>{s.reservationHelp}</span></div>
                <div className="adm-setting-control">
                  <input className="input" aria-label={s.reservationLabel} type="number" min="5" max="120" step="1" value={settings.reservation_ttl_minutes} onChange={(e) => onChange({ reservation_ttl_minutes: e.target.value })} />
                  <span className="unit">min</span>
                </div>
              </div>
              {rowError('reservation_ttl_minutes') && <span style={{ display: 'block', fontSize: 12, color: 'var(--adm-danger)', marginBottom: 10 }}>{rowError('reservation_ttl_minutes')}</span>}

              <div className={rowClass('default_margin_percent')}>
                <div className="adm-setting-info"><b>{s.marginLabel} {dirtyBadge('default_margin_percent')}</b><span>{s.marginHelp}</span></div>
                <div className="adm-setting-control">
                  <input className="input" aria-label={s.marginLabel} type="number" min="0" max="500" step="0.1" value={settings.default_margin_percent} onChange={(e) => onChange({ default_margin_percent: e.target.value })} />
                  <span className="unit">%</span>
                </div>
              </div>
              {rowError('default_margin_percent') && <span style={{ display: 'block', fontSize: 12, color: 'var(--adm-danger)', marginBottom: 10 }}>{rowError('default_margin_percent')}</span>}

              <div className={rowClass('coupons_stack_with_tiers')}>
                <div className="adm-setting-info"><b>{s.stackLabel} {dirtyBadge('coupons_stack_with_tiers')}</b><span>{s.stackHelp}</span></div>
                <div className="adm-setting-control">
                  <Switch checked={settings.coupons_stack_with_tiers} onChange={(v) => onChange({ coupons_stack_with_tiers: v })} label={settings.coupons_stack_with_tiers ? s.enabled : s.disabled} ariaLabel={s.stackLabel} />
                </div>
              </div>
            </div>
          </section>

          {/* ------------------------------ Checkout & tax ------------------------------ */}
          <section id="set-checkout" className="adm-card" aria-labelledby="h-checkout">
            <div className="adm-card-head">
              <div><h2 id="h-checkout">{s.checkoutLabel}</h2><p>{s.checkoutLede}</p></div>
            </div>
            <div className="adm-card-section">
              <div className={rowClass('checkout_status')}>
                <div className="adm-setting-info"><b>{s.checkoutStatusLabel} {dirtyBadge('checkout_status')}</b><span>{s.checkoutStatusHelp}</span></div>
                <div className="adm-setting-control wide">
                  <select className="select" aria-label={s.checkoutStatusLabel} value={settings.checkout_status} onChange={(e) => onChange({ checkout_status: e.target.value })}>
                    <option value="test_mode_until_stripe_configured">{s.optTestMode}</option>
                    <option value="live">{s.optLive}</option>
                    <option value="sales_paused">{s.optSalesPaused}</option>
                    {!['test_mode_until_stripe_configured', 'live', 'sales_paused'].includes(settings.checkout_status) && <option value={settings.checkout_status}>{settings.checkout_status}</option>}
                  </select>
                </div>
              </div>

              <div className={rowClass('quote_country_hint')}>
                <div className="adm-setting-info"><b>{s.destCountryLabel} {dirtyBadge('quote_country_hint')}</b><span>{s.destCountryHelp}</span></div>
                <div className="adm-setting-control">
                  <select className="select" aria-label={s.destCountryLabel} value={COUNTRY_CODES.includes(settings.quote_country_hint) ? settings.quote_country_hint : ''} onChange={(e) => onChange({ quote_country_hint: e.target.value })}>
                    {!COUNTRY_CODES.includes(settings.quote_country_hint) && <option value={settings.quote_country_hint}>{settings.quote_country_hint || '—'}</option>}
                    {COUNTRY_CODES.map((code) => <option key={code} value={code}>{code}, {countryName(code, lang)}</option>)}
                  </select>
                </div>
              </div>
              {rowError('quote_country_hint') && <span style={{ display: 'block', fontSize: 12, color: 'var(--adm-danger)', marginBottom: 10 }}>{rowError('quote_country_hint')}</span>}

              <div className={rowClass('tax_mode')}>
                <div className="adm-setting-info"><b>{s.taxModeLabel} {dirtyBadge('tax_mode')}</b><span>{s.taxModeHelp}</span></div>
                <div className="adm-setting-control wide">
                  <select className="select" aria-label={s.taxModeLabel} value={settings.tax_mode} onChange={(e) => onChange({ tax_mode: e.target.value })}>
                    <option value="manual_review_required">{s.optTaxManual}</option>
                    <option value="stripe_tax">{s.optTaxStripe}</option>
                  </select>
                </div>
              </div>

              <div className={rowClass('launch_scope')}>
                <div className="adm-setting-info"><b>{s.launchLabel} {dirtyBadge('launch_scope')}</b><span>{s.launchHelp}</span></div>
                <div className="adm-setting-control wide">
                  <select className="select" aria-label={s.launchLabel} value={settings.launch_scope} onChange={(e) => onChange({ launch_scope: e.target.value })}>
                    {!['international', 'uk_only', 'regional'].includes(settings.launch_scope) && <option value={settings.launch_scope}>{settings.launch_scope}</option>}
                    <option value="international">International</option>
                    <option value="uk_only">{s.optUkOnly}</option>
                    <option value="regional">{s.optRegional}</option>
                  </select>
                </div>
              </div>

              <div className={rowClass('business_model')}>
                <div className="adm-setting-info"><b>{s.businessLabel} {dirtyBadge('business_model')}</b><span>{s.businessHelp}</span></div>
                <div className="adm-setting-control wide">
                  <select className="select" aria-label={s.businessLabel} value={settings.business_model} onChange={(e) => onChange({ business_model: e.target.value })}>
                    {!['single_entity', 'marketplace', 'multi_entity'].includes(settings.business_model) && <option value={settings.business_model}>{settings.business_model}</option>}
                    <option value="single_entity">{s.optSingleEntity}</option>
                    <option value="marketplace">{s.optMarketplace}</option>
                    <option value="multi_entity">{s.optMultiEntity}</option>
                  </select>
                </div>
              </div>
            </div>
          </section>

          {/* ------------------------------ Fulfilment ------------------------------ */}
          <section id="set-fulfilment" className="adm-card" aria-labelledby="h-fulfilment">
            <div className="adm-card-head">
              <div><h2 id="h-fulfilment">{s.fulfilmentLabel}</h2><p>{s.fulfilmentLede}</p></div>
            </div>
            <div className="adm-card-section">
              <div className={rowClass('dropshipping_enabled')}>
                <div className="adm-setting-info"><b>{s.dropshipLabel} {dirtyBadge('dropshipping_enabled')}</b><span>{s.dropshipHelp}</span></div>
                <div className="adm-setting-control">
                  <Switch checked={settings.dropshipping_enabled} onChange={(v) => onChange({ dropshipping_enabled: v })} label={settings.dropshipping_enabled ? s.enabled : s.disabled} ariaLabel={s.dropshipLabel} />
                </div>
              </div>
            </div>
          </section>

          {/* ------------------------------ Readiness ------------------------------ */}
          <DomainsSettingsPanel lang={lang} settings={settings} dirtyKeys={dirtyKeys} onChange={onChange} />

          {/* Gestion DNS par le client : fournisseur, test de connexion, file d'attente. */}
          <DnsSettingsPanel lang={lang} />

          <EnvSettingsPanel lang={lang} />

          <section id="set-readiness" className="adm-card" aria-labelledby="h-readiness">
            <div className="adm-card-head">
              <div><h2 id="h-readiness">{s.readinessLabel}</h2><p>{s.readinessLede}</p></div>
              <BadgeCheck size={18} aria-hidden="true" style={{ color: '#89769b' }} />
            </div>
            <div className="adm-card-section" style={{ display: 'grid', gap: 12 }}>
              <Alert kind="warn">{s.alertWarn}</Alert>
              <Alert kind="info">{s.alertInfo}</Alert>
            </div>
          </section>
        </div>
      </div>

      {dirty && (
        <div className="adm-save-bar" role="region" aria-label={s.dirtyAria}>
          <Lock size={15} aria-hidden="true" />
          <b>{dirtyCountLabel}{fixCountLabel}</b>
          <span className="spacer" />
          <button type="button" className="adm-link-btn" onClick={onReset}>
            <RotateCcw size={13} aria-hidden="true" /> {s.discard}
          </button>
          <Btn variant="secondary" size="sm" onClick={() => onSave(dirtyKeys)} loading={saving} disabled={errorCount > 0} icon={!saving ? <Save size={14} aria-hidden="true" /> : undefined}>
            {saving ? s.saving : s.saveChanges}
          </Btn>
        </div>
      )}
      <span className="sr-only" aria-live="polite">{dirty ? `${dirtyKeys.length} ${s.srUnsaved}` : s.srSaved}</span>
    </>
  );
}
