import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../../lib/admin';
import { ingestProductImages } from '../../../../../lib/media/ingest';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * Copies supplier images into our own storage, one product at a time.
 * Body: { productId } for a single product, or { all: true, limit } for a batch sweep.
 */
export async function POST(request: NextRequest) {
  const { user, isAdmin, aal2, supabase } = await getAdminContext();
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  if (!isAdmin) return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 });
  if (!aal2) return NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 });

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  const single = typeof body.productId === 'string' && /^[0-9a-f-]{36}$/i.test(body.productId) ? body.productId : null;
  if (single) {
    const result = await ingestProductImages(supabase, single);
    return NextResponse.json({ ok: true, products: 1, ...result }, { status: 200 });
  }

  if (body.all !== true) {
    return NextResponse.json({ error: 'Provide a productId or { all: true }.' }, { status: 400 });
  }

  const limit = Math.min(Math.max(Number(body.limit ?? 12), 1), 25);
  const { data, error } = await supabase
    .from('products')
    .select('id')
    .order('updated_at', { ascending: true })
    .limit(limit);
  if (error) return NextResponse.json({ error: 'Could not read the catalogue.' }, { status: 500 });

  let moved = 0;
  let skipped = 0;
  const failures: string[] = [];
  for (const row of (data ?? []) as Array<{ id: string }>) {
    const result = await ingestProductImages(supabase, row.id);
    moved += result.moved;
    skipped += result.skipped;
    if (result.errors.length) failures.push(`${row.id}: ${result.errors[0]}`);
  }

  return NextResponse.json({ ok: true, products: (data ?? []).length, moved, skipped, failures: failures.slice(0, 5) }, { status: 200 });
}
