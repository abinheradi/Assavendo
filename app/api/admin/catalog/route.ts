import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../lib/admin';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Entity = 'variant' | 'tier' | 'file';
const TABLES: Record<Entity, string> = { variant: 'product_variants', tier: 'product_price_tiers', file: 'product_files' };

async function guard() {
  const c = await getAdminContext();
  if (!c.user) return { c, r: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) };
  if (!c.isAdmin) return { c, r: NextResponse.json({ error: 'Administrator access required.' }, { status: 403 }) };
  if (!c.aal2) return { c, r: NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 }) };
  return { c, r: null };
}

function clean(row: Record<string, unknown>, entity: Entity): Record<string, unknown> | null {
  if (entity === 'variant') {
    const out: Record<string, unknown> = {};
    if (typeof row.name_en === 'string' && row.name_en.trim()) out.name_en = row.name_en.trim().slice(0, 160);
    if (typeof row.name_fr === 'string' && row.name_fr.trim()) out.name_fr = row.name_fr.trim().slice(0, 160);
    if (row.sku !== undefined) out.sku = typeof row.sku === 'string' && row.sku.trim() ? row.sku.trim().toUpperCase().slice(0, 60) : null;
    if (row.price_override_minor !== undefined) {
      if (row.price_override_minor === null || row.price_override_minor === '') out.price_override_minor = null;
      else {
        const n = Number(row.price_override_minor);
        if (!Number.isSafeInteger(n) || n < 0) return null;
        out.price_override_minor = n;
      }
    }
    if (row.active !== undefined) out.active = row.active === true;
    if (row.position !== undefined) out.position = Math.max(0, Math.floor(Number(row.position) || 0));
    return out;
  }
  if (entity === 'tier') {
    const min = Number(row.min_quantity);
    const unit = Number(row.unit_price_minor);
    const max = row.max_quantity === null || row.max_quantity === undefined || row.max_quantity === '' ? null : Number(row.max_quantity);
    if (!Number.isFinite(min) || min <= 0 || !Number.isSafeInteger(unit) || unit < 0) return null;
    if (max !== null && (!Number.isFinite(max) || max < min)) return null;
    return {
      variant_id: typeof row.variant_id === 'string' && UUID_RE.test(row.variant_id) ? row.variant_id : null,
      min_quantity: min,
      max_quantity: max,
      unit_price_minor: unit,
    };
  }
  const out: Record<string, unknown> = {};
  if (typeof row.title === 'string' && row.title.trim()) out.title = row.title.trim().slice(0, 200);
  if (typeof row.storage_bucket === 'string' && row.storage_bucket.trim()) out.storage_bucket = row.storage_bucket.trim().slice(0, 80);
  if (typeof row.storage_path === 'string' && row.storage_path.trim()) out.storage_path = row.storage_path.trim().slice(0, 500);
  if (row.variant_id !== undefined) out.variant_id = typeof row.variant_id === 'string' && UUID_RE.test(row.variant_id) ? row.variant_id : null;
  if (row.version !== undefined) out.version = String(row.version ?? '').slice(0, 40);
  if (row.mime_type !== undefined) out.mime_type = String(row.mime_type ?? '').slice(0, 100);
  if (row.size_bytes !== undefined) out.size_bytes = row.size_bytes === null || row.size_bytes === '' ? null : Math.max(0, Math.floor(Number(row.size_bytes) || 0));
  if (row.max_downloads !== undefined) out.max_downloads = row.max_downloads === null || row.max_downloads === '' ? null : Math.max(1, Math.floor(Number(row.max_downloads) || 1));
  if (row.access_days !== undefined) out.access_days = row.access_days === null || row.access_days === '' ? null : Math.max(1, Math.floor(Number(row.access_days) || 1));
  if (row.active !== undefined) out.active = row.active === true;
  return out;
}

export async function GET(req: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;
  const productId = req.nextUrl.searchParams.get('productId');
  if (!UUID_RE.test(productId ?? '')) return NextResponse.json({ error: 'Invalid product.' }, { status: 400 });
  const [variants, tiers, files] = await Promise.all([
    c.supabase.from('product_variants').select('*').eq('product_id', productId).order('position'),
    c.supabase.from('product_price_tiers').select('*').eq('product_id', productId).order('min_quantity'),
    c.supabase.from('product_files').select('*').eq('product_id', productId).order('created_at', { ascending: false }),
  ]);
  return NextResponse.json({ variants: variants.data ?? [], tiers: tiers.data ?? [], files: files.data ?? [] });
}

export async function POST(req: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;
  try {
    const b = await req.json();
    const entity = String(b.entity ?? '') as Entity;
    if (!TABLES[entity]) return NextResponse.json({ error: 'Invalid entity.' }, { status: 400 });
    const productId = String(b.product_id ?? '');
    if (!UUID_RE.test(productId)) return NextResponse.json({ error: 'Invalid product.' }, { status: 400 });
    const cleanRow = clean((b.data ?? {}) as Record<string, unknown>, entity);
    if (!cleanRow) return NextResponse.json({ error: 'Invalid values.' }, { status: 400 });
    if (entity === 'file') {
      if (!cleanRow.title || !cleanRow.storage_path) return NextResponse.json({ error: 'A file needs a title and a storage path.' }, { status: 400 });
      if (!cleanRow.storage_bucket) cleanRow.storage_bucket = 'product-files';
      if (!cleanRow.version) cleanRow.version = 'v1';
    }
    if (entity === 'variant' && (!cleanRow.name_en || !cleanRow.name_fr)) {
      return NextResponse.json({ error: 'A variant needs an English and French name.' }, { status: 400 });
    }
    if (entity === 'tier' && cleanRow.min_quantity === undefined) return NextResponse.json({ error: 'A tier needs a minimum quantity and unit price.' }, { status: 400 });
    const { data, error } = await c.supabase.from(TABLES[entity]).insert({ ...cleanRow, product_id: productId }).select().single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ [entity]: data }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}

export async function PATCH(req: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;
  try {
    const b = await req.json();
    const entity = String(b.entity ?? '') as Entity;
    if (!TABLES[entity] || !UUID_RE.test(String(b.id ?? ''))) return NextResponse.json({ error: 'Invalid update.' }, { status: 400 });
    const changes = clean((b.changes ?? {}) as Record<string, unknown>, entity);
    if (!changes) return NextResponse.json({ error: 'Invalid values.' }, { status: 400 });
    if (entity === 'tier' && (changes.min_quantity === undefined || changes.unit_price_minor === undefined)) {
      const { data: cur } = await c.supabase.from('product_price_tiers').select('min_quantity,unit_price_minor,variant_id').eq('id', b.id).maybeSingle();
      if (!cur) return NextResponse.json({ error: 'Tier not found.' }, { status: 404 });
      changes.min_quantity = changes.min_quantity ?? cur.min_quantity;
      changes.unit_price_minor = changes.unit_price_minor ?? cur.unit_price_minor;
      changes.variant_id = changes.variant_id === undefined ? cur.variant_id : changes.variant_id;
    }
    const { data, error } = await c.supabase.from(TABLES[entity]).update(changes).eq('id', b.id).select().single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ [entity]: data });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;
  try {
    const b = await req.json();
    const entity = String(b.entity ?? '') as Entity;
    if (!TABLES[entity] || !UUID_RE.test(String(b.id ?? ''))) return NextResponse.json({ error: 'Invalid delete.' }, { status: 400 });
    const { error } = await c.supabase.from(TABLES[entity]).delete().eq('id', b.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}

/**
 * Bulk tier helper: replaces the full set of volume price tiers of one product.
 * Body: { mode: 'tiers', productId, tiers: [{ min_quantity, max_quantity, unit_price_minor, variant_id }] }
 */
export async function PUT(req: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;
  try {
    const b = await req.json();
    const productId = String(b.productId ?? '');
    if (b.mode !== 'tiers' || !UUID_RE.test(productId) || !Array.isArray(b.tiers) || b.tiers.length > 50) {
      return NextResponse.json({ error: 'Invalid bulk update.' }, { status: 400 });
    }
    const rows = b.tiers.map((raw: Record<string, unknown>) => clean(raw ?? {}, 'tier'));
    if (rows.some((row: Record<string, unknown> | null) => !row)) {
      return NextResponse.json({ error: 'Check the bulk tiers: quantity, price and ranges must be valid.' }, { status: 400 });
    }
    const sorted = [...rows].sort((a: any, z: any) => Number(a.min_quantity) - Number(z.min_quantity));
    const { error: delError } = await c.supabase.from('product_price_tiers').delete().eq('product_id', productId);
    if (delError) return NextResponse.json({ error: 'Could not replace the existing tiers.' }, { status: 400 });
    if (sorted.length) {
      const { error } = await c.supabase.from('product_price_tiers').insert(sorted.map((row: any) => ({ ...row, product_id: productId })));
      if (error) return NextResponse.json({ error: 'Could not save the new tiers.' }, { status: 400 });
    }
    const { data } = await c.supabase.from('product_price_tiers').select('*').eq('product_id', productId).order('min_quantity');
    return NextResponse.json({ tiers: data ?? [] });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}
