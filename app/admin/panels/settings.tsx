'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck, Coins, Lock, Receipt, RotateCcw, Save, ShieldCheck, SlidersHorizontal, Store, Truck,
} from 'lucide-react';
import { DISPLAY_CURRENCIES, SHOP_COUNTRIES } from '../../../lib/commerce/options';

const COUNTRY_CODES: string[] = [...SHOP_COUNTRIES];
const CURRENCY_CODES: string[] = [...DISPLAY_CURRENCIES];
import { countryName } from '../../../lib/format';
import { Alert, Btn, Switch, fmtDate } from '../ui';
import type { SettingsState } from '../types';

interface Props {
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
  ['readiness', 'Readiness & guarantees', ShieldCheck],
] as const;

type SectionId = (typeof SECTIONS)[number][0];

export function SettingsPanel({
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
  const [active, setActive] = useState<SectionId>('identity');
  const dirty = dirtyKeys.length > 0;
  const dirtySet = useMemo(() => new Set<string>(dirtyKeys as string[]), [dirtyKeys]);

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
    sections.forEach((s) => observer.observe(s));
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
        return Array.isArray(value) && value.length === 0 ? 'Enable at least one storefront language.' : null;
      case 'default_locale':
        return Array.isArray(settings.enabled_locales) && !settings.enabled_locales.includes(String(value)) ? 'Must be one of the enabled languages.' : null;
      case 'fx_margin_percent': {
        const n = Number(value);
        return !Number.isFinite(n) || n < 0 || n > 50 ? 'Between 0 and 50.' : null;
      }
      case 'quote_ttl_minutes': {
        const n = Number(value);
        return !Number.isInteger(n) || n < 5 || n > 240 ? 'Whole minutes, 5 to 240.' : null;
      }
      case 'reservation_ttl_minutes': {
        const n = Number(value);
        return !Number.isInteger(n) || n < 5 || n > 120 ? 'Whole minutes, 5 to 120.' : null;
      }
      case 'default_margin_percent': {
        const n = Number(value);
        return !Number.isFinite(n) || n < 0 || n > 500 ? 'Between 0 and 500.' : null;
      }
      case 'store_country':
        return /^[A-Z]{2}$/.test(String(value).trim()) ? null : 'Two-letter ISO code.';
      case 'quote_country_hint':
        return /^[A-Z]{2}$/.test(String(value).trim()) ? null : 'Two-letter ISO code.';
      case 'store_legal_name':
        return String(value).trim().length > 200 ? '200 characters maximum.' : null;
      case 'store_company_number':
        return String(value).trim().length > 40 ? '40 characters maximum.' : null;
      case 'store_registered_address':
        return String(value).trim().length > 400 ? '400 characters maximum.' : null;
      case 'store_vat_number':
        return String(value).trim().length > 40 ? '40 characters maximum.' : null;
      case 'store_contact_email': {
        const v = String(value).trim();
        if (!v) return null;
        return v.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? 'Enter a valid email address.' : null;
      }
      default:
        return null;
    }
  };

  const errorCount = dirtyKeys.filter((k) => rowError(k)).length;

  const rowClass = (key: keyof SettingsState) => `adm-setting-row${dirtySet.has(key) ? ' is-dirty' : ''}`;

  const dirtyBadge = (key: keyof SettingsState) => dirtySet.has(key) ? <span className="adm-dirty-dot" title="Unsaved change" aria-label="Unsaved change" /> : null;

  return (
    <>
      <div className="adm-head">
        <div>
          <div className="adm-eyebrow">Business rules</div>
          <h1>Store settings</h1>
          <p>Foundational defaults for pricing, display, checkout, tax and fulfilment. Changes apply to the storefront immediately after saving.</p>
        </div>
        <div className="adm-head-actions">
          {lastUpdate && <span style={{ fontSize: 12.5, color: 'var(--adm-ink-3)' }}>Last saved {fmtDate(lastUpdate, 'en', true)}</span>}
        </div>
      </div>

      <div className="adm-settings-layout">
        <nav className="adm-settings-nav" aria-label="Settings sections">
          {SECTIONS.map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              aria-current={active === id ? 'true' : undefined}
              onClick={() => jumpTo(id)}
            >
              <Icon size={15} aria-hidden="true" /> {label}
            </button>
          ))}
        </nav>

        <div className="adm-settings-panel">
          {/* ------------------------------ Identity ------------------------------ */}
          <section id="set-identity" className="adm-card" aria-labelledby="h-identity">
            <div className="adm-card-head">
              <div><h2 id="h-identity">Identity & legal</h2><p>Published on legal pages, invoices and customer emails.</p></div>
            </div>
            <div className="adm-card-section">
              <div className={rowClass('store_legal_name')}>
                <div className="adm-setting-info"><b>Legal name {dirtyBadge('store_legal_name')}</b><span>Registered company or sole trader name shown in legal notices and invoices.</span></div>
                <div className="adm-setting-control wide">
                  <input className="input" aria-label="Legal name" maxLength={200} value={settings.store_legal_name} onChange={(e) => onChange({ store_legal_name: e.target.value })} />
                </div>
              </div>
              {rowError('store_legal_name') && <span className="field-error err" style={{ display: 'block', fontSize: 12, color: 'var(--adm-danger)', marginTop: -6, marginBottom: 10 }}>{rowError('store_legal_name')}</span>}

              <div className={rowClass('store_company_number')}>
                <div className="adm-setting-info"><b>Company number {dirtyBadge('store_company_number')}</b><span>Companies House registration number (or local equivalent).</span></div>
                <div className="adm-setting-control wide">
                  <input className="input" aria-label="Company number" maxLength={40} value={settings.store_company_number} onChange={(e) => onChange({ store_company_number: e.target.value })} />
                </div>
              </div>

              <div className={rowClass('store_registered_address')}>
                <div className="adm-setting-info"><b>Registered address {dirtyBadge('store_registered_address')}</b><span>Registered office address shown in legal notices.</span></div>
                <div className="adm-setting-control wide">
                  <textarea className="textarea" aria-label="Registered address" rows={2} maxLength={400} style={{ width: 230, minHeight: 64 }} value={settings.store_registered_address} onChange={(e) => onChange({ store_registered_address: e.target.value })} />
                </div>
              </div>

              <div className={rowClass('store_vat_number')}>
                <div className="adm-setting-info"><b>VAT number {dirtyBadge('store_vat_number')}</b><span>Optional; displayed when provided.</span></div>
                <div className="adm-setting-control wide">
                  <input className="input" aria-label="VAT number" maxLength={40} value={settings.store_vat_number} onChange={(e) => onChange({ store_vat_number: e.target.value })} />
                </div>
              </div>

              <div className={rowClass('store_contact_email')}>
                <div className="adm-setting-info"><b>Public contact email {dirtyBadge('store_contact_email')}</b><span>Shown on legal pages and used for customer requests.</span></div>
                <div className="adm-setting-control wide">
                  <input className="input" type="email" aria-label="Public contact email" maxLength={254} placeholder="contact@example.com" value={settings.store_contact_email} onChange={(e) => onChange({ store_contact_email: e.target.value })} />
                </div>
              </div>
              {rowError('store_contact_email') && <span style={{ display: 'block', fontSize: 12, color: 'var(--adm-danger)', marginTop: -6, marginBottom: 10 }}>{rowError('store_contact_email')}</span>}

              <div className={rowClass('store_country')}>
                <div className="adm-setting-info"><b>Store country {dirtyBadge('store_country')}</b><span>Country of establishment for legal and tax purposes (ISO 3166-1 alpha-2).</span></div>
                <div className="adm-setting-control">
                  <select className="select" aria-label="Store country" value={COUNTRY_CODES.includes(settings.store_country) ? settings.store_country : ''} onChange={(e) => onChange({ store_country: e.target.value })}>
                    {!COUNTRY_CODES.includes(settings.store_country) && <option value={settings.store_country}>{settings.store_country || '—'}</option>}
                    {COUNTRY_CODES.map((code) => <option key={code} value={code}>{code} — {countryName(code, 'en')}</option>)}
                  </select>
                </div>
              </div>
            </div>
          </section>

          {/* ------------------------------ Currency & languages ------------------------------ */}
          <section id="set-currency" className="adm-card" aria-labelledby="h-currency">
            <div className="adm-card-head">
              <div><h2 id="h-currency">Currency & languages</h2><p>Accounting currency, display conversion and storefront languages.</p></div>
            </div>
            <div className="adm-card-section">
              <div className="adm-setting-row">
                <div className="adm-setting-info">
                  <b>Accounting base currency</b>
                  <span>All catalogue prices, shipping fees and fixed coupons are stored in this currency. Changing it converts the entire catalogue at once — there is no separate “save” for this field.</span>
                </div>
                <div className="adm-setting-control">
                  <select
                    className="select"
                    aria-label="Accounting base currency"
                    value={CURRENCY_CODES.includes(settings.base_currency) ? settings.base_currency : ''}
                    onChange={(e) => onConvertCurrency(e.target.value)}
                    disabled={converting}
                  >
                    {!CURRENCY_CODES.includes(settings.base_currency) && <option value="">{settings.base_currency}</option>}
                    {CURRENCY_CODES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                  {converting && <span style={{ fontSize: 12.5, color: 'var(--adm-ink-3)' }}>Converting…</span>}
                </div>
              </div>

              <div className={rowClass('enabled_locales')}>
                <div className="adm-setting-info"><b>Enabled storefront languages {dirtyBadge('enabled_locales')}</b><span>Both languages are fully supported; disable one only while its content is being prepared.</span></div>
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
                <div className="adm-setting-info"><b>Default language {dirtyBadge('default_locale')}</b><span>Used when no language preference is detected for a visitor.</span></div>
                <div className="adm-setting-control">
                  <select className="select" aria-label="Default language" value={settings.default_locale} onChange={(e) => onChange({ default_locale: e.target.value })}>
                    {settings.enabled_locales.includes('fr') && <option value="fr">Français</option>}
                    {settings.enabled_locales.includes('en') && <option value="en">English</option>}
                    {!settings.enabled_locales.includes(settings.default_locale) && <option value={settings.default_locale}>{settings.default_locale}</option>}
                  </select>
                </div>
              </div>
              {rowError('default_locale') && <span style={{ display: 'block', fontSize: 12, color: 'var(--adm-danger)', marginBottom: 10 }}>{rowError('default_locale')}</span>}

              <div className={rowClass('fx_margin_percent')}>
                <div className="adm-setting-info"><b>FX margin (%) {dirtyBadge('fx_margin_percent')}</b><span>Added on top of the market exchange rate for display conversion. Accounting stays in the base currency.</span></div>
                <div className="adm-setting-control">
                  <input className="input" aria-label="FX margin percent" type="number" min="0" max="50" step="0.1" value={settings.fx_margin_percent} onChange={(e) => onChange({ fx_margin_percent: e.target.value })} />
                  <span className="unit">%</span>
                </div>
              </div>
              {rowError('fx_margin_percent') && <span style={{ display: 'block', fontSize: 12, color: 'var(--adm-danger)', marginBottom: 10 }}>{rowError('fx_margin_percent')}</span>}

              <div className={rowClass('display_rounding')}>
                <div className="adm-setting-info"><b>Display rounding {dirtyBadge('display_rounding')}</b><span>Cosmetic rounding of converted display prices only; charged amounts remain traceable.</span></div>
                <div className="adm-setting-control">
                  <select className="select" aria-label="Display rounding" value={settings.display_rounding} onChange={(e) => onChange({ display_rounding: e.target.value })}>
                    <option value="none">None</option>
                    <option value="nearest_unit">Nearest unit</option>
                    <option value="ending_99">Ending .99</option>
                  </select>
                </div>
              </div>
            </div>
          </section>

          {/* ------------------------------ Pricing & quotes ------------------------------ */}
          <section id="set-pricing" className="adm-card" aria-labelledby="h-pricing">
            <div className="adm-card-head">
              <div><h2 id="h-pricing">Pricing & quotes</h2><p>Quote validity, stock reservations, default margin and coupon behaviour.</p></div>
            </div>
            <div className="adm-card-section">
              <div className={rowClass('quote_ttl_minutes')}>
                <div className="adm-setting-info"><b>Quote validity {dirtyBadge('quote_ttl_minutes')}</b><span>How long a price quote is locked during checkout before the customer must recalculate.</span></div>
                <div className="adm-setting-control">
                  <input className="input" aria-label="Quote validity in minutes" type="number" min="5" max="240" step="1" value={settings.quote_ttl_minutes} onChange={(e) => onChange({ quote_ttl_minutes: e.target.value })} />
                  <span className="unit">min</span>
                </div>
              </div>
              {rowError('quote_ttl_minutes') && <span style={{ display: 'block', fontSize: 12, color: 'var(--adm-danger)', marginBottom: 10 }}>{rowError('quote_ttl_minutes')}</span>}

              <div className={rowClass('reservation_ttl_minutes')}>
                <div className="adm-setting-info"><b>Stock reservation duration {dirtyBadge('reservation_ttl_minutes')}</b><span>How long stock is held for an unpaid order before the reservation is released.</span></div>
                <div className="adm-setting-control">
                  <input className="input" aria-label="Stock reservation duration in minutes" type="number" min="5" max="120" step="1" value={settings.reservation_ttl_minutes} onChange={(e) => onChange({ reservation_ttl_minutes: e.target.value })} />
                  <span className="unit">min</span>
                </div>
              </div>
              {rowError('reservation_ttl_minutes') && <span style={{ display: 'block', fontSize: 12, color: 'var(--adm-danger)', marginBottom: 10 }}>{rowError('reservation_ttl_minutes')}</span>}

              <div className={rowClass('default_margin_percent')}>
                <div className="adm-setting-info"><b>Default margin (%) {dirtyBadge('default_margin_percent')}</b><span>Suggested margin used by the product editor’s “Apply margin” helper. Never applied automatically to existing prices.</span></div>
                <div className="adm-setting-control">
                  <input className="input" aria-label="Default margin percent" type="number" min="0" max="500" step="0.1" value={settings.default_margin_percent} onChange={(e) => onChange({ default_margin_percent: e.target.value })} />
                  <span className="unit">%</span>
                </div>
              </div>
              {rowError('default_margin_percent') && <span style={{ display: 'block', fontSize: 12, color: 'var(--adm-danger)', marginBottom: 10 }}>{rowError('default_margin_percent')}</span>}

              <div className={rowClass('coupons_stack_with_tiers')}>
                <div className="adm-setting-info"><b>Coupons stack with volume tiers {dirtyBadge('coupons_stack_with_tiers')}</b><span>When disabled, coupons are refused on lines that already received a tier discount.</span></div>
                <div className="adm-setting-control">
                  <Switch checked={settings.coupons_stack_with_tiers} onChange={(v) => onChange({ coupons_stack_with_tiers: v })} label={settings.coupons_stack_with_tiers ? 'Enabled' : 'Disabled'} ariaLabel="Coupons stack with volume tiers" />
                </div>
              </div>
            </div>
          </section>

          {/* ------------------------------ Checkout & tax ------------------------------ */}
          <section id="set-checkout" className="adm-card" aria-labelledby="h-checkout">
            <div className="adm-card-head">
              <div><h2 id="h-checkout">Checkout & tax</h2><p>Checkout readiness, destination default and tax handling.</p></div>
            </div>
            <div className="adm-card-section">
              <div className={rowClass('checkout_status')}>
                <div className="adm-setting-info"><b>Checkout status {dirtyBadge('checkout_status')}</b><span>“Test mode” keeps orders in test/sandbox until live Stripe keys are configured. “Sales paused” blocks new payments without affecting the catalogue.</span></div>
                <div className="adm-setting-control wide">
                  <select className="select" aria-label="Checkout status" value={settings.checkout_status} onChange={(e) => onChange({ checkout_status: e.target.value })}>
                    <option value="test_mode_until_stripe_configured">Test mode until Stripe is configured</option>
                    <option value="live">Live</option>
                    <option value="sales_paused">Sales paused</option>
                    {!['test_mode_until_stripe_configured', 'live', 'sales_paused'].includes(settings.checkout_status) && <option value={settings.checkout_status}>{settings.checkout_status}</option>}
                  </select>
                </div>
              </div>

              <div className={rowClass('quote_country_hint')}>
                <div className="adm-setting-info"><b>Default destination country {dirtyBadge('quote_country_hint')}</b><span>Pre-selected shipping destination on the cart and checkout when the visitor has no preference yet (ISO alpha-2).</span></div>
                <div className="adm-setting-control">
                  <select className="select" aria-label="Default destination country" value={COUNTRY_CODES.includes(settings.quote_country_hint) ? settings.quote_country_hint : ''} onChange={(e) => onChange({ quote_country_hint: e.target.value })}>
                    {!COUNTRY_CODES.includes(settings.quote_country_hint) && <option value={settings.quote_country_hint}>{settings.quote_country_hint || '—'}</option>}
                    {COUNTRY_CODES.map((code) => <option key={code} value={code}>{code} — {countryName(code, 'en')}</option>)}
                  </select>
                </div>
              </div>
              {rowError('quote_country_hint') && <span style={{ display: 'block', fontSize: 12, color: 'var(--adm-danger)', marginBottom: 10 }}>{rowError('quote_country_hint')}</span>}

              <div className={rowClass('tax_mode')}>
                <div className="adm-setting-info"><b>Tax mode {dirtyBadge('tax_mode')}</b><span>“Manual review required” records tax as zero and flags orders for review. “Stripe Tax” delegates calculation when the Stripe tax feature is enabled.</span></div>
                <div className="adm-setting-control wide">
                  <select className="select" aria-label="Tax mode" value={settings.tax_mode} onChange={(e) => onChange({ tax_mode: e.target.value })}>
                    <option value="manual_review_required">Manual review required</option>
                    <option value="stripe_tax">Stripe Tax (when enabled in Stripe)</option>
                  </select>
                </div>
              </div>

              <div className={rowClass('launch_scope')}>
                <div className="adm-setting-info"><b>Launch scope {dirtyBadge('launch_scope')}</b><span>Commercial rollout stage. Informational for now; used to guide readiness checks.</span></div>
                <div className="adm-setting-control wide">
                  <select className="select" aria-label="Launch scope" value={settings.launch_scope} onChange={(e) => onChange({ launch_scope: e.target.value })}>
                    {!['international', 'uk_only', 'regional'].includes(settings.launch_scope) && <option value={settings.launch_scope}>{settings.launch_scope}</option>}
                    <option value="international">International</option>
                    <option value="uk_only">United Kingdom only</option>
                    <option value="regional">Regional</option>
                  </select>
                </div>
              </div>

              <div className={rowClass('business_model')}>
                <div className="adm-setting-info"><b>Business model {dirtyBadge('business_model')}</b><span>Operating structure recorded for tax and legal review.</span></div>
                <div className="adm-setting-control wide">
                  <select className="select" aria-label="Business model" value={settings.business_model} onChange={(e) => onChange({ business_model: e.target.value })}>
                    {!['single_entity', 'marketplace', 'multi_entity'].includes(settings.business_model) && <option value={settings.business_model}>{settings.business_model}</option>}
                    <option value="single_entity">Single entity</option>
                    <option value="marketplace">Marketplace</option>
                    <option value="multi_entity">Multiple entities</option>
                  </select>
                </div>
              </div>
            </div>
          </section>

          {/* ------------------------------ Fulfilment ------------------------------ */}
          <section id="set-fulfilment" className="adm-card" aria-labelledby="h-fulfilment">
            <div className="adm-card-head">
              <div><h2 id="h-fulfilment">Fulfilment</h2><p>Dropshipping readiness and stock behaviour.</p></div>
            </div>
            <div className="adm-card-section">
              <div className={rowClass('dropshipping_enabled')}>
                <div className="adm-setting-info"><b>Allow dropshipping {dirtyBadge('dropshipping_enabled')}</b><span>Keep disabled until a supplier integration, shipping rules and returns process are tested.</span></div>
                <div className="adm-setting-control">
                  <Switch checked={settings.dropshipping_enabled} onChange={(v) => onChange({ dropshipping_enabled: v })} label={settings.dropshipping_enabled ? 'Enabled' : 'Disabled'} ariaLabel="Allow dropshipping" />
                </div>
              </div>
            </div>
          </section>

          {/* ------------------------------ Readiness ------------------------------ */}
          <section id="set-readiness" className="adm-card" aria-labelledby="h-readiness">
            <div className="adm-card-head">
              <div><h2 id="h-readiness">Readiness & guarantees</h2><p>What the console can and cannot switch on by itself.</p></div>
              <BadgeCheck size={18} aria-hidden="true" style={{ color: '#89769b' }} />
            </div>
            <div className="adm-card-section" style={{ display: 'grid', gap: 12 }}>
              <Alert kind="warn">A setting switch does not activate a payment, tax, FX or supplier provider. Those connectors must be configured and tested separately in the deployment environment.</Alert>
              <Alert kind="info">
                Saving settings writes only the fields you changed. Base currency is changed separately through the conversion action above so the catalogue is never half-converted.
              </Alert>
            </div>
          </section>
        </div>
      </div>

      {dirty && (
        <div className="adm-save-bar" role="region" aria-label="Unsaved settings">
          <Lock size={15} aria-hidden="true" />
          <b>{dirtyKeys.length} unsaved change{dirtyKeys.length === 1 ? '' : 's'}{errorCount > 0 ? ` · ${errorCount} to fix` : ''}</b>
          <span className="spacer" />
          <button type="button" className="adm-link-btn" onClick={onReset}>
            <RotateCcw size={13} aria-hidden="true" /> Discard
          </button>
          <Btn variant="secondary" size="sm" onClick={() => onSave(dirtyKeys)} loading={saving} disabled={errorCount > 0} icon={!saving ? <Save size={14} aria-hidden="true" /> : undefined}>
            {saving ? 'Saving…' : 'Save changes'}
          </Btn>
        </div>
      )}
      <span className="sr-only" aria-live="polite">{dirty ? `${dirtyKeys.length} unsaved setting changes` : 'All settings saved'}</span>
    </>
  );
}
