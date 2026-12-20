import { revalidateTag } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { revalidateStorefront } from '../../../../lib/revalidate-store';
import { getAdminContext } from '../../../../lib/admin';
import { normalizeAttributes } from '../../../../lib/commerce/category-roles';

export const dynamic = 'force-dynamic';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UUID_RE = /^[0-9a-f-]{36}$/i;
const PRODUCT_TYPES = new Set([
  'digital_download', 'digital_license', 'digital_subscription', 'web_service', 'physical_dropship', 'bundle',
]);

async function guard() {
  const c = await getAdminContext();
  if (!c.user) return { c, r: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) };
  if (!c.isAdmin) return { c, r: NextResponse.json({ error: 'Administrator access required.' }, { status: 403 }) };
  if (!c.aal2) return { c, r: NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 }) };
  return { c, r: null };
}

function cleanCategory(b: Record<string, unknown>) {
  const slug = String(b.slug ?? '').trim().toLowerCase();
  const nameEn = String(b.name_en ?? '').trim();
  const nameFr = String(b.name_fr ?? '').trim();
  const sortOrder = Number(b.sort_order ?? 0);
  if (!SLUG_RE.test(slug) || slug.length > 80 || !nameEn || !nameFr || nameEn.length > 120 || nameFr.length > 120 || !Number.isInteger(sortOrder) || Math.abs(sortOrder) > 100000) {
    return null;
  }
  const rawParent = b.parent_id;
  const parentId = rawParent === null || rawParent === undefined || rawParent === '' ? null : String(rawParent);
  if (parentId !== null && !UUID_RE.test(parentId)) return null;
  const rawType = b.product_type === null || b.product_type === undefined || b.product_type === '' ? null : String(b.product_type);
  if (rawType !== null && !PRODUCT_TYPES.has(rawType)) return null;
  const unitLabel = b.unit_label === null || b.unit_label === undefined || String(b.unit_label).trim() === ''
    ? null
    : String(b.unit_label).trim().slice(0, 40);
  return {
    slug, name_en: nameEn, name_fr: nameFr, sort_order: sortOrder, active: b.active !== false, parent_id: parentId,
    product_type: rawType, unit_label: unitLabel,
    attribute_schema: normalizeAttributes(b.attribute_schema),
    updated_at: new Date().toISOString(),
  };
}

/** Nesting depth: 0 = family/root, 1 = category, 2 = subcategory. Walks up to 3 levels. */
async function categoryDepth(c: Awaited<ReturnType<typeof getAdminContext>>, id: string): Promise<number | null> {
  let current: string | null = id;
  let depth = 0;
  while (current && depth <= 2) {
    const res: { data: { parent_id: string | null } | null } = await c.supabase
      .from('categories')
      .select('parent_id')
      .eq('id', current)
      .maybeSingle();
    const data = res.data;
    if (!data) return depth === 0 ? null : depth;
    if (!data.parent_id) return depth;
    current = data.parent_id;
    depth += 1;
  }
  return depth;
}

export async function POST(req: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;
  try {
    const body = await req.json();
    const row = cleanCategory(body);
    if (!row) return NextResponse.json({ error: 'Check the category slug (lowercase words separated by hyphens), the two names and the sort order.' }, { status: 400 });
    if (row.parent_id) {
      const parentDepth = await categoryDepth(c, row.parent_id);
      if (parentDepth === null || parentDepth > 1) {
        return NextResponse.json({ error: 'A category can only be nested under a family or a category (three levels maximum).' }, { status: 400 });
      }
    }
    const { data, error } = await c.supabase.from('categories').insert(row).select().single();
    if (error) return NextResponse.json({ error: error.code === '23505' ? 'That category slug already exists.' : 'Could not create the category.' }, { status: 400 });
    revalidateTag('categories');
    revalidateTag('catalog');
    return NextResponse.json({ category: data }, { status: 201 });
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
    if (!UUID_RE.test(id)) return NextResponse.json({ error: 'Invalid category.' }, { status: 400 });
    const row = cleanCategory((b.changes ?? {}) as Record<string, unknown>);
    if (!row) return NextResponse.json({ error: 'Check the category slug, the two names and the sort order.' }, { status: 400 });
    if (row.parent_id) {
      if (row.parent_id === id) return NextResponse.json({ error: 'A category cannot be its own parent.' }, { status: 400 });
      const parentDepth = await categoryDepth(c, row.parent_id);
      if (parentDepth === null || parentDepth > 1) {
        return NextResponse.json({ error: 'A category can only be nested under a family or a category (three levels maximum).' }, { status: 400 });
      }
      /* A node that already has subcategories may only sit at depth 0, so its
         children stay within the three-level limit. */
      const { count: children } = await c.supabase.from('categories').select('id', { count: 'exact', head: true }).eq('parent_id', id);
      if ((children ?? 0) > 0 && parentDepth > 0) {
        return NextResponse.json({ error: 'This category has subcategories: it can only stay at the top level.' }, { status: 409 });
      }
    }
    const { data, error } = await c.supabase.from('categories').update(row).eq('id', id).select().single();
    if (error) return NextResponse.json({ error: error.code === '23505' ? 'That category slug already exists.' : 'Could not update the category.' }, { status: 400 });
    revalidateTag('categories');
    revalidateTag('catalog');
    return NextResponse.json({ category: data });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;
  try {
    const { id } = await req.json();
    if (typeof id !== 'string' || !UUID_RE.test(id)) return NextResponse.json({ error: 'Invalid category.' }, { status: 400 });
    const { count } = await c.supabase.from('products').select('id', { count: 'exact', head: true }).eq('category_id', id);
    if ((count ?? 0) > 0) {
      return NextResponse.json({ error: 'Products still use this category. Move them first or deactivate the category instead.' }, { status: 409 });
    }
    const { count: children } = await c.supabase.from('categories').select('id', { count: 'exact', head: true }).eq('parent_id', id);
    if ((children ?? 0) > 0) {
      return NextResponse.json({ error: 'This category still has subcategories. Delete or move them first.' }, { status: 409 });
    }
    const { error } = await c.supabase.from('categories').delete().eq('id', id);
    if (error) return NextResponse.json({ error: 'Could not delete the category.' }, { status: 400 });
    revalidateTag('categories');
    revalidateTag('catalog');
    revalidateStorefront();
      return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}
