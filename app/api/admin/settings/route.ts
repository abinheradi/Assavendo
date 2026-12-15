import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../lib/admin';

export const dynamic = 'force-dynamic';

const STRING_KEYS: Record<string, { max: number; pattern?: RegExp; label: string }> = {
  store_legal_name: { max: 200, label: 'Legal name' },
  store_company_number: { max: 40, label: 'Company number' },
  store_registered_address: { max: 400, label: 'Registered address' },
  store_vat_number: { max: 40, label: 'VAT number' },
  store_contact_email: { max: 254, pattern: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, label: 'Public contact email' },
  store_country: { max: 2, pattern: /^[A-Z]{2}$/, label: 'Store country' },
  launch_scope: { max: 30, pattern: /^[a-z_]+$/, label: 'Launch scope' },
  business_model: { max: 30, pattern: /^[a-z_]+$/, label: 'Business model' },
  tax_mode: { max: 40, pattern: /^[a-z_]+$/, label: 'Tax mode' },
  default_locale: { max: 5, pattern: /^[a-z]{2}$/, label: 'Default locale' },
  display_rounding: { max: 20, pattern: /^(none|nearest_unit|ending_99)$/, label: 'Display rounding' },
};

/** Removes invisible characters and normalises whitespace common in copy/pasted input. */
function cleanString(value: unknown, max: number): string {
  return String(value ?? '')
    .replace(/[\u200B-\u200D\u2060\uFEFF\u00A0]/g, ' ')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, max);
}

const NUMERIC_KEYS: Record<string, { min: number; max: number; integer?: boolean }> = {
  default_margin_percent: { min: 0, max: 500 },
  fx_margin_percent: { min: 0, max: 50 },
  quote_ttl_minutes: { min: 1, max: 240, integer: true },
};

const BOOLEAN_KEYS = new Set(['dropshipping_enabled', 'coupons_stack_with_tiers']);

export async function PUT(request: NextRequest) {
  const { user, isAdmin, aal2, supabase } = await getAdminContext();
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  if (!isAdmin) return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 });
  if (!aal2) return NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 });
  try {
    const body = await request.json();
    if (!body || typeof body !== 'object' || !Array.isArray(body.settings) || body.settings.length > 50) {
      return NextResponse.json({ error: 'Invalid settings payload.' }, { status: 400 });
    }
    const rows: Array<Record<string, unknown>> = [];
    for (const entry of body.settings) {
      if (typeof entry.key !== 'string' || !/^[a-z][a-z0-9_]{1,63}$/.test(entry.key)) {
        return NextResponse.json({ error: 'Invalid setting name.' }, { status: 400 });
      }
      let value = entry.value;
      if (entry.key === 'base_currency') {
        if (!/^[A-Z]{3}$/.test(String(value))) return NextResponse.json({ error: 'Currency must be a three-letter ISO code.' }, { status: 400 });
        value = String(value).toUpperCase();
      } else if (STRING_KEYS[entry.key]) {
        const rule = STRING_KEYS[entry.key];
        value = cleanString(value, rule.max);
        // Emails never contain whitespace: strip any accidental spaces from pasted input.
        if (entry.key === 'store_contact_email') value = String(value).replace(/\s+/g, '');
        if (rule.pattern && value !== '' && !rule.pattern.test(String(value))) {
          return NextResponse.json(
            { error: `Invalid value for ${rule.label}: “${String(value).slice(0, 80)}” does not match the expected format.`, field: entry.key },
            { status: 400 },
          );
        }
      } else if (NUMERIC_KEYS[entry.key]) {
        const rule = NUMERIC_KEYS[entry.key];
        const n = Number(value);
        if (!Number.isFinite(n) || n < rule.min || n > rule.max || (rule.integer && !Number.isInteger(n))) {
          return NextResponse.json({ error: `Invalid value for ${entry.key}: must be between ${rule.min} and ${rule.max}.` }, { status: 400 });
        }
        value = n;
      } else if (BOOLEAN_KEYS.has(entry.key)) {
        value = value === true || value === 'true';
      }
      rows.push({ key: entry.key, value, updated_by: user.id, updated_at: new Date().toISOString() });
    }
    const { data, error } = await supabase.from('store_settings').upsert(rows, { onConflict: 'key' }).select();
    if (error) {
      console.error('Store settings update failed', error.message);
      return NextResponse.json({ error: 'Could not save store settings.' }, { status: 400 });
    }
    return NextResponse.json({ settings: data });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}
