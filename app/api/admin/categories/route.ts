import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../lib/admin';

export const dynamic = 'force-dynamic';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UUID_RE = /^[0-9a-f-]{36}$/i;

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
  return { slug, name_en: nameEn, name_fr: nameFr, sort_order: sortOrder, active: b.active !== false, parent_id: parentId, updated_at: new Date().toISOString() };
}

/** A parent must be an existing root category (one nesting level) and never the category itself. */
async function parentIsValid(c: Awaited<ReturnType<typeof getAdminContext>>, parentId: string, selfId?: string) {
  if (parentId === selfId) return false;
  const { data } = await c.supabase.from('categories').select('id, parent_id').eq('id', parentId).maybeSingle();
  return data != null && data.parent_id === null;
}

export async function POST(req: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;
  try {
    const body = await req.json();
    const row = cleanCategory(body);
    if (!row) return NextResponse.json({ error: 'Check the category slug (lowercase words separated by hyphens), the two names and the sort order.' }, { status: 400 });
    if (row.parent_id && !(await parentIsValid(c, row.parent_id))) {
      return NextResponse.json({ error: 'A subcategory must be attached to an existing root category.' }, { status: 400 });
    }
    const { data, error } = await c.supabase.from('categories').insert(row).select().single();
    if (error) return NextResponse.json({ error: error.code === '23505' ? 'That category slug already exists.' : 'Could not create the category.' }, { status: 400 });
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
    if (row.parent_id && !(await parentIsValid(c, row.parent_id, id))) {
      return NextResponse.json({ error: 'A subcategory must be attached to an existing root category.' }, { status: 400 });
    }
    if (row.parent_id) {
      const { count } = await c.supabase.from('categories').select('id', { count: 'exact', head: true }).eq('parent_id', id);
      if ((count ?? 0) > 0) {
        return NextResponse.json({ error: 'This category has subcategories, so it must stay a root category.' }, { status: 409 });
      }
    }
    const { data, error } = await c.supabase.from('categories').update(row).eq('id', id).select().single();
    if (error) return NextResponse.json({ error: error.code === '23505' ? 'That category slug already exists.' : 'Could not update the category.' }, { status: 400 });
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
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}
