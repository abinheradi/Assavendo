import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../lib/admin';
import { MAPPABLE_FIELDS } from '../../../../lib/ai/specs';
import { normalizeCountryCodes } from '../../../../lib/commerce/regions';

export const dynamic = 'force-dynamic';

const SUPPLIER_ADAPTERS = ['manual', 'cj', 'aliexpress', 'feed', 'api'] as const;
const SUPPLIER_AUTH_TYPES = ['api_key', 'bearer', 'basic', 'none'] as const;

async function guard() {
  const c = await getAdminContext();
  if (!c.user) return { c, r: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) };
  if (!c.isAdmin) return { c, r: NextResponse.json({ error: 'Administrator access required.' }, { status: 403 }) };
  if (!c.aal2) return { c, r: NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 }) };
  return { c, r: null };
}

function nullNumber(value: unknown, min: number, max: number, integer = false): { value: number | null; error?: string } {
  if (value === null || value === undefined || value === '') return { value: null };
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) return { value: null, error: `between ${min} and ${max}` };
  return { value: integer ? Math.floor(n) : n };
}

function envRef(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Z][A-Z0-9_]{2,63}$/.test(value.trim()) ? value.trim() : null;
}

function urlOrNull(value: unknown): string | null {
  const raw = typeof value === 'string' ? value.trim() : '';
  return /^https?:\/\/\S+$/i.test(raw) ? raw.slice(0, 500) : null;
}

/**
 * Normalises the per-source settings sent by the admin form.
 * Returns a French/English-neutral error string on invalid input.
 */
function buildSettings(b: Record<string, unknown>): { row?: Record<string, unknown>; error?: string } {
  const row: Record<string, unknown> = {};

  if (b.contact_email !== undefined) {
    const email = String(b.contact_email ?? '').trim();
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: 'Enter a valid contact email.' };
    row.contact_email = email.slice(0, 254) || null;
  }
  if (b.adapter !== undefined) {
    const adapter = String(b.adapter ?? '').trim().toLowerCase();
    if (!(SUPPLIER_ADAPTERS as readonly string[]).includes(adapter)) return { error: 'Choose a supported adapter.' };
    row.adapter = adapter;
  }
  if (b.auth_type !== undefined) {
    const auth = String(b.auth_type ?? '').trim().toLowerCase();
    if (!(SUPPLIER_AUTH_TYPES as readonly string[]).includes(auth)) return { error: 'Choose a supported authentication type.' };
    row.auth_type = auth;
  }
  if (b.api_base_url !== undefined) row.api_base_url = urlOrNull(b.api_base_url);
  if (b.feed_url !== undefined) row.feed_url = urlOrNull(b.feed_url);
  if (b.api_secret_ref !== undefined) row.api_secret_ref = envRef(b.api_secret_ref);
  if (b.api_key_ref !== undefined) row.api_key_ref = envRef(b.api_key_ref);
  if (b.currency !== undefined) {
    const currency = String(b.currency ?? '').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) return { error: 'Billing currency must be a 3-letter ISO code.' };
    row.currency = currency;
  }
  if (b.warehouse_country !== undefined) {
    const country = String(b.warehouse_country ?? '').trim().toUpperCase();
    if (country && !/^[A-Z]{2}$/.test(country)) return { error: 'Warehouse country must be a 2-letter ISO code.' };
    row.warehouse_country = country || null;
  }
  if (b.auto_order_enabled !== undefined) {
    row.auto_order_enabled = b.auto_order_enabled === true;
  }
  if (b.status !== undefined) {
    const status = String(b.status);
    if (!['pending', 'active', 'paused'].includes(status)) return { error: 'Invalid status.' };
    row.status = status;
  }
  if (b.shipping_regions !== undefined) {
    /* "ALL" (or MONDE / WORLD) means the supplier ships everywhere. */
    row.shipping_regions = normalizeCountryCodes(b.shipping_regions as string[] | string | null).slice(0, 100);
  }
  if (b.sla_days !== undefined) {
    const sla = nullNumber(b.sla_days, 0, 365, true);
    if (sla.error) return { error: 'SLA must be between 0 and 365 days.' };
    row.sla_days = sla.value;
  }
  if (b.handling_days !== undefined) {
    const handling = nullNumber(b.handling_days, 0, 60, true);
    if (handling.error) return { error: 'Handling time must be between 0 and 60 days.' };
    row.handling_days = handling.value;
  }
  if (b.default_margin_percent !== undefined) {
    const margin = nullNumber(b.default_margin_percent, 0, 500);
    if (margin.error) return { error: 'Default margin must be between 0 and 500 percent.' };
    row.default_margin_percent = margin.value;
  }
  if (b.default_moq !== undefined) {
    const moq = nullNumber(b.default_moq, 1, 100000);
    if (moq.error) return { error: 'Default minimum order quantity must be between 1 and 100000.' };
    row.default_moq = moq.value;
  }
  if (b.default_pack_size !== undefined) {
    const pack = nullNumber(b.default_pack_size, 1, 1000, true);
    if (pack.error) return { error: 'Default pack size must be between 1 and 1000.' };
    row.default_pack_size = pack.value;
  }
  if (b.sync_enabled !== undefined) row.sync_enabled = b.sync_enabled === true;
  if (b.sync_interval_minutes !== undefined) {
    const interval = nullNumber(b.sync_interval_minutes, 5, 10080, true);
    if (interval.error) return { error: 'Sync interval must be between 5 minutes and 7 days.' };
    row.sync_interval_minutes = interval.value;
  }
  if (b.payment_terms !== undefined) row.payment_terms = String(b.payment_terms ?? '').trim().slice(0, 500) || null;
  if (b.returns_policy !== undefined) row.returns_policy = String(b.returns_policy ?? '').trim().slice(0, 500) || null;
  if (b.notes !== undefined) row.notes = String(b.notes ?? '').trim().slice(0, 1000) || null;
  if (b.parameter_mapping !== undefined) {
    const raw = b.parameter_mapping;
    if (raw === null) row.parameter_mapping = {};
    else if (typeof raw === 'object' && !Array.isArray(raw)) {
      const entries = Object.entries(raw as Record<string, unknown>).slice(0, MAPPABLE_FIELDS.length);
      const mapping: Record<string, string[]> = {};
      for (const [field, value] of entries) {
        if (!MAPPABLE_FIELDS.includes(field as (typeof MAPPABLE_FIELDS)[number])) continue;
        const labels = (Array.isArray(value) ? value : typeof value === 'string' ? String(value).split('|') : [])
          .map((label) => String(label ?? '').trim())
          .filter((label) => label.length >= 2 && label.length <= 60)
          .slice(0, 12);
        if (labels.length) mapping[field] = labels;
      }
      row.parameter_mapping = mapping;
    } else return { error: 'Parameter mapping must be an object of field/labels.' };
  }
  if (b.column_mapping !== undefined) {
    const raw = b.column_mapping;
    if (raw === null) row.column_mapping = {};
    else if (typeof raw === 'object' && !Array.isArray(raw)) {
      const entries = Object.entries(raw as Record<string, unknown>).slice(0, 60);
      row.column_mapping = Object.fromEntries(
        entries
          .map(([key, value]) => [String(key).trim().slice(0, 60), String(value ?? '').trim().slice(0, 80)])
          .filter(([key, value]) => key && value),
      );
    } else return { error: 'Column mapping must be an object of field/source-column pairs.' };
  }
  if (b.name !== undefined) {
    const name = String(b.name ?? '').trim();
    if (name.length < 2 || name.length > 160) return { error: 'Enter a supplier name (2 to 160 characters).' };
    row.name = name;
  }
  if (Object.keys(row).length) row.updated_at = new Date().toISOString();
  return { row };
}

export async function POST(req: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const built = buildSettings(body);
    if (!built.row) return NextResponse.json({ error: built.error ?? 'Invalid supplier.' }, { status: 400 });
    if (!built.row.name) return NextResponse.json({ error: 'Enter a supplier name (2 to 160 characters).' }, { status: 400 });
    const row = {
      status: 'pending',
      shipping_regions: [],
      adapter: 'manual',
      auth_type: 'api_key',
      currency: 'USD',
      ...built.row,
    };
    const { data, error } = await c.supabase.from('suppliers').insert(row).select().single();
    if (error) {
      console.error('Supplier insert failed', error.message);
      return NextResponse.json({ error: 'Could not add supplier.' }, { status: 400 });
    }
    return NextResponse.json({ supplier: data }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}

export async function PATCH(req: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const id = typeof body.id === 'string' ? body.id : '';
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid supplier update.' }, { status: 400 });
    const built = buildSettings(body);
    if (!built.row) return NextResponse.json({ error: built.error ?? 'Invalid supplier update.' }, { status: 400 });
    if (!Object.keys(built.row).length) return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 });
    const { data, error } = await c.supabase.from('suppliers').update(built.row).eq('id', id).select().single();
    if (error) {
      console.error('Supplier update failed', error.message);
      return NextResponse.json({ error: 'Could not update supplier.' }, { status: 400 });
    }
    return NextResponse.json({ supplier: data });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}
