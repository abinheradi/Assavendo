import { revalidateTag } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { revalidateStorefront } from '../../../../lib/revalidate-store';
import { getAdminContext } from '../../../../lib/admin';
import { createAdminClient } from '../../../../lib/supabase/admin';
import { getFxRate } from '../../../../lib/rates';
import { convertMinor } from '../../../../lib/commerce/pricing';

export const dynamic = 'force-dynamic';

interface StringRule { max: number; pattern?: RegExp; label: string; required?: boolean }

const STRING_KEYS: Record<string, StringRule> = {
  store_legal_name: { max: 200, label: 'Legal name' },
  store_company_number: { max: 40, label: 'Company number' },
  store_registered_address: { max: 400, label: 'Registered address' },
  store_vat_number: { max: 40, label: 'VAT number' },
  store_contact_email: { max: 254, pattern: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, label: 'Public contact email' },
  store_country: { max: 2, pattern: /^[A-Z]{2}$/, label: 'Store country', required: true },
  quote_country_hint: { max: 2, pattern: /^[A-Z]{2}$/, label: 'Default destination country', required: true },
  launch_scope: { max: 30, pattern: /^[a-z][a-z0-9_]{1,29}$/, label: 'Launch scope', required: true },
  business_model: { max: 30, pattern: /^[a-z][a-z0-9_]{1,29}$/, label: 'Business model', required: true },
  tax_mode: { max: 40, pattern: /^(manual_review_required|stripe_tax)$/, label: 'Tax mode', required: true },
  checkout_status: { max: 40, pattern: /^(test_mode_until_stripe_configured|live|sales_paused)$/, label: 'Checkout status', required: true },
  default_locale: { max: 5, pattern: /^[a-z]{2}$/, label: 'Default language', required: true },
  display_rounding: { max: 20, pattern: /^(none|nearest_unit|ending_99)$/, label: 'Display rounding', required: true },
  domain_nameservers: { max: 200, pattern: /^[a-z0-9.-]+(\s*,\s*[a-z0-9.-]+)*$/, label: 'Domain name servers', required: true },
  /* Fournisseur DNS des domaines vendus. La valeur par défaut ('none') garde l'application
     manuelle : rien ne change tant que l'exploitant ne branche pas un fournisseur. */
  dns_provider: { max: 20, pattern: /^(none|cloudflare)$/, label: 'DNS provider', required: false },
};

const SUPPORTED_LOCALES = ['fr', 'en'];

/** Removes invisible characters and normalises whitespace common in copy/pasted input. */
function cleanString(value: unknown, max: number): string {
  return String(value ?? '')
    .replace(/[\u200B-\u200D\u2060\uFEFF\u00A0]/g, ' ')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, max);
}

const NUMERIC_KEYS: Record<string, { min: number; max: number; integer?: boolean; label: string }> = {
  default_margin_percent: { min: 0, max: 500, label: 'Default margin' },
  fx_margin_percent: { min: 0, max: 50, label: 'FX margin' },
  quote_ttl_minutes: { min: 5, max: 240, integer: true, label: 'Quote validity' },
  reservation_ttl_minutes: { min: 5, max: 120, integer: true, label: 'Stock reservation duration' },
  domain_default_period: { min: 1, max: 10, integer: true, label: 'Default registration period' },
  domain_renewal_horizon_days: { min: 3, max: 60, integer: true, label: 'Renewal window' },
  /* Marge sur le tarif revendeur des extensions : en dessous des frais d'encaissement
     (2,9 % + 0,30 $), une extension se vend à perte. 25 % par défaut. */
  domain_margin_percent: { min: 0, max: 200, label: 'Domain margin (%)' },
  /* TVA applicable aux renouvellements de domaine (les commandes passent par Stripe Tax).
     0 par défaut : tant que l'exploitant ne renseigne pas son taux, rien ne change. */
  store_vat_rate: { min: 0, max: 30, label: 'VAT rate on renewals (%)' },
};

const BOOLEAN_KEYS = new Set(['dropshipping_enabled', 'coupons_stack_with_tiers', 'domain_lock_after_register', 'domain_privacy_after_register']);

const ALLOWED_KEYS = new Set([
  'base_currency',
  'enabled_locales',
  ...Object.keys(STRING_KEYS),
  ...Object.keys(NUMERIC_KEYS),
  ...Array.from(BOOLEAN_KEYS),
]);

async function guard() {
  const ctx = await getAdminContext();
  if (!ctx.user) return { ctx, response: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) };
  if (!ctx.isAdmin) return { ctx, response: NextResponse.json({ error: 'Administrator access required.' }, { status: 403 }) };
  if (!ctx.aal2) return { ctx, response: NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 }) };
  return { ctx, response: null };
}

export async function PUT(request: NextRequest) {
  const { ctx, response } = await guard();
  if (response) return response;
  const { user, supabase } = ctx;
  try {
    const body = await request.json();
    if (!body || typeof body !== 'object' || !Array.isArray(body.settings) || body.settings.length > 50) {
      return NextResponse.json({ error: 'Invalid settings payload.' }, { status: 400 });
    }
    const rows: Array<Record<string, unknown>> = [];
    const provided: Record<string, unknown> = {};
    for (const entry of body.settings) {
      if (typeof entry.key !== 'string' || !/^[a-z][a-z0-9_]{1,63}$/.test(entry.key)) {
        return NextResponse.json({ error: 'Invalid setting name.' }, { status: 400 });
      }
      if (!ALLOWED_KEYS.has(entry.key)) {
        return NextResponse.json({ error: `Setting “${entry.key}” is not editable from the console.` }, { status: 400 });
      }
      let value = entry.value;
      if (entry.key === 'base_currency') {
        if (!/^[A-Z]{3}$/.test(String(value))) return NextResponse.json({ error: 'Currency must be a three-letter ISO code.' }, { status: 400 });
        value = String(value).toUpperCase();
      } else if (entry.key === 'enabled_locales') {
        if (!Array.isArray(value)) return NextResponse.json({ error: 'Enabled languages must be a list.', field: 'enabled_locales' }, { status: 400 });
        const list = Array.from(new Set(value.map((v) => String(v).toLowerCase()).filter((v) => SUPPORTED_LOCALES.includes(v))));
        if (!list.length) return NextResponse.json({ error: 'Enable at least one storefront language.', field: 'enabled_locales' }, { status: 400 });
        value = list;
      } else if (STRING_KEYS[entry.key]) {
        const rule = STRING_KEYS[entry.key];
        let cleaned = cleanString(value, rule.max);
        // Emails never contain whitespace: strip any accidental spaces from pasted input.
        if (entry.key === 'store_contact_email') cleaned = cleaned.replace(/\s+/g, '');
        if (rule.required && cleaned === '') {
          return NextResponse.json({ error: `${rule.label} is required.`, field: entry.key }, { status: 400 });
        }
        if (rule.pattern && cleaned !== '' && !rule.pattern.test(cleaned)) {
          return NextResponse.json(
            { error: `Invalid value for ${rule.label}: “${cleaned.slice(0, 80)}” does not match the expected format.`, field: entry.key },
            { status: 400 },
          );
        }
        value = cleaned;
      } else if (NUMERIC_KEYS[entry.key]) {
        const rule = NUMERIC_KEYS[entry.key];
        const n = Number(value);
        if (!Number.isFinite(n) || n < rule.min || n > rule.max || (rule.integer && !Number.isInteger(n))) {
          return NextResponse.json(
            { error: `${rule.label} must be ${rule.integer ? 'a whole number' : 'a number'} between ${rule.min} and ${rule.max}.`, field: entry.key },
            { status: 400 },
          );
        }
        value = n;
      } else if (BOOLEAN_KEYS.has(entry.key)) {
        value = value === true || value === 'true';
      }
      provided[entry.key] = value;
      rows.push({ key: entry.key, value, updated_by: user.id, updated_at: new Date().toISOString() });
    }

    // Cross-key check: the default language must be one of the enabled languages.
    if (provided.default_locale !== undefined) {
      let locales = provided.enabled_locales as string[] | undefined;
      if (!locales) {
        const { data } = await supabase.from('store_settings').select('value').eq('key', 'enabled_locales').maybeSingle();
        locales = Array.isArray(data?.value) ? (data.value as string[]) : ['fr', 'en'];
      }
      if (!locales.includes(String(provided.default_locale))) {
        return NextResponse.json({ error: 'The default language must be one of the enabled storefront languages.', field: 'default_locale' }, { status: 400 });
      }
    }

    const { data, error } = await supabase.from('store_settings').upsert(rows, { onConflict: 'key' }).select();
    if (error) {
      console.error('Store settings update failed', error.message);
      return NextResponse.json({ error: 'Could not save store settings.' }, { status: 400 });
    }
    revalidateTag('settings');
    revalidateTag('catalog');
    revalidateStorefront();
    return NextResponse.json({ settings: data });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}

/**
 * Converts the accounting base currency. Every product price, shipping fee,
 * free-shipping threshold and fixed-amount coupon is converted in one atomic
 * database call so the catalogue is never half-converted.
 * Body: { base_currency: "EUR" }
 */
export async function POST(request: NextRequest) {
  const { ctx, response } = await guard();
  if (response) return response;
  const { supabase } = ctx;
  try {
    const body = await request.json().catch(() => ({}));
    const next = String(body.base_currency ?? '').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(next)) return NextResponse.json({ error: 'Currency must be a three-letter ISO code.' }, { status: 400 });

    const { data: rows, error: settingsError } = await supabase.from('store_settings').select('key,value').in('key', ['base_currency']);
    if (settingsError) return NextResponse.json({ error: 'Could not read store settings.' }, { status: 500 });
    const currentRaw = (rows ?? []).find((r: { key: string }) => r.key === 'base_currency')?.value;
    const current = String(typeof currentRaw === 'string' ? currentRaw : 'USD').toUpperCase();
    if (next === current) return NextResponse.json({ error: `The accounting currency is already ${current}.` }, { status: 400 });

    const [productsRes, zonesRes, couponsRes] = await Promise.all([
      supabase.from('products').select('id,base_price_minor,compare_at_price_minor,cost_price_minor,base_currency'),
      supabase.from('shipping_zones').select('id,amount_minor,free_shipping_threshold_minor,base_currency'),
      supabase.from('coupons').select('id,value,currency').eq('kind', 'fixed_amount'),
    ]);
    if (productsRes.error || zonesRes.error || couponsRes.error) {
      return NextResponse.json({ error: 'Could not read the catalogue for conversion.' }, { status: 500 });
    }
    const products = productsRes.data ?? [];
    const zones = zonesRes.data ?? [];
    const coupons = couponsRes.data ?? [];

    const mismatched =
      products.some((p: { base_currency: string }) => String(p.base_currency).toUpperCase() !== current) ||
      zones.some((z: { base_currency: string }) => String(z.base_currency).toUpperCase() !== current);
    if (mismatched) {
      return NextResponse.json(
        { error: `Some catalogue rows do not use the current accounting currency (${current}). Align them before converting.` },
        { status: 409 },
      );
    }

    let fx: { rate: number; source: string; rateAt: string | null };
    try {
      fx = await getFxRate(current, next);
    } catch {
      return NextResponse.json({ error: `No exchange rate is available for ${current} → ${next} right now. Try again shortly.` }, { status: 503 });
    }
    if (!Number.isFinite(fx.rate) || fx.rate <= 0) {
      return NextResponse.json({ error: `No exchange rate is available for ${current} → ${next} right now.` }, { status: 503 });
    }

    const conv = (amountMinor: number | string | null | undefined) => {
      if (amountMinor === null || amountMinor === undefined || amountMinor === '') return null;
      const n = Number(amountMinor);
      if (!Number.isFinite(n)) return null;
      return convertMinor(Math.round(n), current, next, fx.rate);
    };
    const productUpdates = products.map((p: any) => ({
      id: p.id,
      base_price_minor: conv(p.base_price_minor) ?? 0,
      compare_at_price_minor: conv(p.compare_at_price_minor),
      cost_price_minor: conv(p.cost_price_minor),
    }));
    const zoneUpdates = zones.map((z: any) => ({
      id: z.id,
      amount_minor: conv(z.amount_minor) ?? 0,
      free_shipping_threshold_minor: conv(z.free_shipping_threshold_minor),
    }));
    const couponUpdates = coupons.map((c: any) => ({
      id: c.id,
      value: conv(c.value) ?? 0,
    }));

    /* Rôle serveur : la conversion réécrit tous les prix, toutes les zones et tous les coupons.
       Exécutable par `authenticated`, elle était joignable en direct par n'importe quel compte
       connecté, sans passer par le contrôle administrateur + second facteur de cette route. */
    const { data: result, error: rpcError } = await createAdminClient().rpc('admin_convert_accounting_currency', {
      p_currency: next,
      p_products: productUpdates,
      p_zones: zoneUpdates,
      p_coupons: couponUpdates,
    });
    if (rpcError) {
      console.error('Accounting currency conversion failed', rpcError.message);
      const conflict = /changed during|Product set|Shipping zones|Coupons changed/i.test(rpcError.message);
      return NextResponse.json(
        { error: conflict ? 'The catalogue changed during conversion. Nothing was modified; try again.' : 'Could not convert the accounting currency.' },
        { status: conflict ? 409 : 400 },
      );
    }

    revalidateTag('settings');
    revalidateTag('catalog');
    return NextResponse.json({
      base_currency: next,
      previous_currency: current,
      rate: fx.rate,
      source: fx.source,
      rateAt: fx.rateAt,
      converted: result,
    });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}
