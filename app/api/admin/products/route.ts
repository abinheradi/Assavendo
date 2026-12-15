import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../lib/admin';
import { PRODUCT_STATUSES, PRODUCT_TYPES } from '../../../../lib/commerce/types';

export const dynamic = 'force-dynamic';

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const types = new Set<string>(PRODUCT_TYPES);
const statuses = new Set<string>(PRODUCT_STATUSES);

async function authorize() {
  const ctx = await getAdminContext();
  if (!ctx.user) return { ctx, response: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) };
  if (!ctx.isAdmin) return { ctx, response: NextResponse.json({ error: 'Administrator access required.' }, { status: 403 }) };
  if (!ctx.aal2) return { ctx, response: NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 }) };
  return { ctx, response: null };
}

function intOrNull(v: unknown, min = 0): number | null | undefined {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min) return undefined;
  return Math.floor(n);
}

export async function POST(request: NextRequest) {
  const { ctx, response } = await authorize();
  if (response) return response;
  try {
    const b = await request.json();
    const slug = String(b.slug ?? '').trim();
    const titleEn = String(b.title_en ?? '').trim();
    const titleFr = String(b.title_fr ?? '').trim();
    const price = Number(b.base_price_minor);
    const currency = String(b.base_currency ?? 'USD').trim().toUpperCase();
    const productType = String(b.product_type ?? '');
    const status = String(b.status ?? 'draft');
    if (
      !slugPattern.test(slug) || !titleEn || !titleFr || titleEn.length > 180 || titleFr.length > 180 ||
      !Number.isSafeInteger(price) || price < 0 || !/^[A-Z]{3}$/.test(currency) ||
      !types.has(productType) || !statuses.has(status)
    ) {
      return NextResponse.json({ error: 'Check the required fields, product type, status and price format.' }, { status: 400 });
    }
    const supplierId = typeof b.supplier_id === 'string' && b.supplier_id ? b.supplier_id : null;
    if (productType === 'physical_dropship' && status === 'published' && !supplierId) {
      return NextResponse.json({ error: 'A physical product must have an active fulfilment supplier before publication.' }, { status: 400 });
    }
    if (supplierId) {
      if (!/^[0-9a-f-]{36}$/i.test(supplierId)) return NextResponse.json({ error: 'Invalid supplier.' }, { status: 400 });
      const { data: supplier } = await ctx.supabase.from('suppliers').select('id,status').eq('id', supplierId).maybeSingle();
      if (!supplier || (status === 'published' && supplier.status !== 'active')) {
        return NextResponse.json({ error: 'Choose an active supplier for a published product.' }, { status: 400 });
      }
    }
    const row: Record<string, unknown> = {
      slug,
      title_en: titleEn,
      title_fr: titleFr,
      short_description_en: String(b.short_description_en ?? '').slice(0, 300),
      short_description_fr: String(b.short_description_fr ?? '').slice(0, 300),
      description_en: String(b.description_en ?? '').slice(0, 10000),
      description_fr: String(b.description_fr ?? '').slice(0, 10000),
      base_price_minor: price,
      compare_at_price_minor: intOrNull(b.compare_at_price_minor) ?? null,
      base_currency: currency,
      product_type: productType,
      status,
      visible: b.visible !== false,
      b2b_only: b.b2b_only === true,
      category_id: b.category_id || null,
      supplier_id: supplierId,
      image_url: b.image_url ? String(b.image_url).slice(0, 1000) : null,
      sku: b.sku ? String(b.sku).trim().slice(0, 60) : null,
      unit_label: b.unit_label ? String(b.unit_label).slice(0, 40) : 'unit',
      min_order_quantity: Number(b.min_order_quantity) > 0 ? Number(b.min_order_quantity) : 1,
      order_multiple: Number(b.order_multiple) > 0 ? Number(b.order_multiple) : 1,
      pack_size: Number(b.pack_size) >= 1 ? Math.floor(Number(b.pack_size)) : 1,
      inventory_count: intOrNull(b.inventory_count) ?? null,
      tax_class: b.tax_class ? String(b.tax_class).slice(0, 40) : 'standard',
    };
    const { data, error } = await ctx.supabase.from('products').insert(row).select().single();
    if (error) {
      console.error('Product insert failed', error.message);
      return NextResponse.json({ error: error.code === '23505' ? 'That product slug or SKU already exists.' : 'Could not create this product.' }, { status: 400 });
    }
    return NextResponse.json({ product: data }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}

export async function PATCH(request: NextRequest) {
  const { ctx, response } = await authorize();
  if (response) return response;
  try {
    const body = await request.json();
    const id = String(body.id ?? '');
    if (!/^[0-9a-f-]{36}$/i.test(id) || !body.changes || typeof body.changes !== 'object') {
      return NextResponse.json({ error: 'Invalid product update.' }, { status: 400 });
    }
    const allowed = [
      'slug', 'sku', 'title_en', 'title_fr', 'short_description_en', 'short_description_fr',
      'description_en', 'description_fr', 'base_price_minor', 'compare_at_price_minor', 'base_currency',
      'product_type', 'status', 'visible', 'b2b_only', 'category_id', 'image_url', 'unit_label',
      'min_order_quantity', 'order_multiple', 'max_order_quantity', 'pack_size', 'inventory_count',
      'track_inventory', 'backorder_allowed', 'supplier_id', 'weight_grams', 'tax_class', 'tags',
      'publish_at', 'unpublish_at',
    ];
    const changes: Record<string, unknown> = {};
    for (const key of allowed) if (Object.hasOwn(body.changes, key)) changes[key] = body.changes[key];
    if (Object.hasOwn(changes, 'slug') && !slugPattern.test(String(changes.slug))) return NextResponse.json({ error: 'Invalid slug.' }, { status: 400 });
    if (Object.hasOwn(changes, 'base_price_minor') && (!Number.isSafeInteger(Number(changes.base_price_minor)) || Number(changes.base_price_minor) < 0)) {
      return NextResponse.json({ error: 'Price must be a non-negative integer in minor currency units.' }, { status: 400 });
    }
    if (Object.hasOwn(changes, 'product_type') && !types.has(String(changes.product_type))) return NextResponse.json({ error: 'Invalid product type.' }, { status: 400 });
    if (Object.hasOwn(changes, 'status') && !statuses.has(String(changes.status))) return NextResponse.json({ error: 'Invalid product status.' }, { status: 400 });
    if (Object.hasOwn(changes, 'base_currency')) changes.base_currency = String(changes.base_currency).toUpperCase();
    if (Object.hasOwn(changes, 'price') || Object.hasOwn(changes, 'kind')) {
      delete changes.kind;
    }
    const { data: current, error: currentError } = await ctx.supabase.from('products').select('product_type,status,supplier_id').eq('id', id).maybeSingle();
    if (currentError || !current) return NextResponse.json({ error: 'Product not found.' }, { status: 404 });
    const nextType = String(changes.product_type ?? current.product_type);
    const nextStatus = String(changes.status ?? current.status);
    const nextSupplier = Object.hasOwn(changes, 'supplier_id') ? changes.supplier_id : current.supplier_id;
    if (nextType === 'physical_dropship' && nextStatus === 'published' && !nextSupplier) {
      return NextResponse.json({ error: 'A physical product must have an active fulfilment supplier before publication.' }, { status: 400 });
    }
    if (nextSupplier) {
      if (typeof nextSupplier !== 'string' || !/^[0-9a-f-]{36}$/i.test(nextSupplier)) return NextResponse.json({ error: 'Invalid supplier.' }, { status: 400 });
      const { data: supplier } = await ctx.supabase.from('suppliers').select('id,status').eq('id', nextSupplier).maybeSingle();
      if (!supplier || (nextStatus === 'published' && supplier.status !== 'active')) {
        return NextResponse.json({ error: 'Choose an active supplier for a published product.' }, { status: 400 });
      }
    }
    if (Object.hasOwn(changes, 'supplier_id') && changes.supplier_id === '') changes.supplier_id = null;
    if (Object.hasOwn(changes, 'category_id') && changes.category_id === '') changes.category_id = null;
    const { data, error } = await ctx.supabase.from('products').update(changes).eq('id', id).select().single();
    if (error) {
      console.error('Product update failed', error.message);
      return NextResponse.json({ error: 'Could not update product.' }, { status: 400 });
    }
    return NextResponse.json({ product: data });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest) {
  const { ctx, response } = await authorize();
  if (response) return response;
  try {
    const { id } = await request.json();
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid product id.' }, { status: 400 });
    const { data: orderItem } = await ctx.supabase.from('order_items').select('id').eq('product_id', id).limit(1).maybeSingle();
    if (orderItem) {
      const { error } = await ctx.supabase.from('products').update({ status: 'archived', visible: false }).eq('id', id);
      if (error) return NextResponse.json({ error: 'Could not archive product.' }, { status: 400 });
      return NextResponse.json({ ok: true, archived: true });
    }
    const { error } = await ctx.supabase.from('products').delete().eq('id', id);
    if (error) return NextResponse.json({ error: 'Could not delete product.' }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}
