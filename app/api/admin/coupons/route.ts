import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../lib/admin';

export const dynamic = 'force-dynamic';

const KINDS = ['percentage', 'fixed_amount'];
const APPLIES = ['all', 'product_types', 'categories', 'products'];

async function guard() {
  const c = await getAdminContext();
  if (!c.user) return { c, r: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) };
  if (!c.isAdmin) return { c, r: NextResponse.json({ error: 'Administrator access required.' }, { status: 403 }) };
  if (!c.aal2) return { c, r: NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 }) };
  return { c, r: null };
}

function idList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x)).slice(0, 200);
}

function typeList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const allowed = new Set(['digital_download', 'digital_license', 'digital_subscription', 'web_service', 'physical_dropship', 'bundle']);
  return v.filter((x): x is string => typeof x === 'string' && allowed.has(x));
}

export async function POST(req: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;
  try {
    const b = await req.json();
    const code = String(b.code ?? '').trim().toUpperCase();
    const kind = String(b.kind ?? 'percentage');
    const appliesTo = String(b.applies_to ?? 'all');
    const value = Number(b.value);
    if (!/^[A-Z0-9_-]{3,32}$/.test(code) || !KINDS.includes(kind) || !APPLIES.includes(appliesTo)) {
      return NextResponse.json({ error: 'Invalid coupon code, kind or scope.' }, { status: 400 });
    }
    if (!Number.isFinite(value) || value <= 0) return NextResponse.json({ error: 'Coupon value must be a positive number.' }, { status: 400 });
    if (kind === 'percentage' && value > 100) return NextResponse.json({ error: 'Percentage coupons cannot exceed 100.' }, { status: 400 });
    const row = {
      code,
      description_en: String(b.description_en ?? '').slice(0, 200),
      description_fr: String(b.description_fr ?? '').slice(0, 200),
      kind,
      value: kind === 'percentage' ? value : Math.round(value),
      currency: kind === 'fixed_amount' && typeof b.currency === 'string' && /^[A-Z]{3}$/.test(b.currency.toUpperCase()) ? b.currency.toUpperCase() : null,
      applies_to: appliesTo,
      product_types: typeList(b.product_types),
      category_ids: idList(b.category_ids),
      product_ids: idList(b.product_ids),
      min_subtotal_minor: b.min_subtotal_minor ? Math.max(0, Math.floor(Number(b.min_subtotal_minor))) : 0,
      max_discount_minor: b.max_discount_minor ? Math.max(0, Math.floor(Number(b.max_discount_minor))) : null,
      stackable_with_tiers: b.stackable_with_tiers === true,
      first_order_only: b.first_order_only === true,
      max_redemptions: b.max_redemptions ? Math.floor(Number(b.max_redemptions)) : null,
      max_per_customer: b.max_per_customer ? Math.floor(Number(b.max_per_customer)) : null,
      starts_at: b.starts_at ? new Date(b.starts_at).toISOString() : null,
      ends_at: b.ends_at ? new Date(b.ends_at).toISOString() : null,
      active: b.active !== false,
    };
    const { data, error } = await c.supabase.from('coupons').insert(row).select().single();
    if (error) {
      console.error('Coupon insert failed', error.message);
      return NextResponse.json({ error: error.code === '23505' ? 'That coupon code already exists.' : 'Could not create coupon.' }, { status: 400 });
    }
    return NextResponse.json({ coupon: data }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}

export async function PATCH(req: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;
  try {
    const b = await req.json();
    const id = String(b.id ?? '');
    if (!/^[0-9a-f-]{36}$/i.test(id) || !b.changes || typeof b.changes !== 'object') {
      return NextResponse.json({ error: 'Invalid coupon update.' }, { status: 400 });
    }
    const allowed = ['description_en', 'description_fr', 'kind', 'value', 'currency', 'applies_to', 'product_types', 'category_ids', 'product_ids', 'min_subtotal_minor', 'max_discount_minor', 'stackable_with_tiers', 'first_order_only', 'max_redemptions', 'max_per_customer', 'starts_at', 'ends_at', 'active'];
    const changes: Record<string, unknown> = {};
    for (const key of allowed) if (Object.hasOwn(b.changes, key)) changes[key] = b.changes[key];
    if (changes.kind !== undefined && !KINDS.includes(String(changes.kind))) return NextResponse.json({ error: 'Invalid coupon kind.' }, { status: 400 });
    if (changes.applies_to !== undefined && !APPLIES.includes(String(changes.applies_to))) return NextResponse.json({ error: 'Invalid coupon scope.' }, { status: 400 });
    if (changes.product_types !== undefined) changes.product_types = typeList(changes.product_types);
    if (changes.category_ids !== undefined) changes.category_ids = idList(changes.category_ids);
    if (changes.product_ids !== undefined) changes.product_ids = idList(changes.product_ids);
    changes.updated_at = new Date().toISOString();
    const { data, error } = await c.supabase.from('coupons').update(changes).eq('id', id).select().single();
    if (error) return NextResponse.json({ error: 'Could not update coupon.' }, { status: 400 });
    return NextResponse.json({ coupon: data });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;
  try {
    const { id } = await req.json();
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid coupon.' }, { status: 400 });
    const { error } = await c.supabase.from('coupons').delete().eq('id', id);
    if (error) return NextResponse.json({ error: 'Could not delete coupon. Disable it instead if it has redemptions.' }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}
