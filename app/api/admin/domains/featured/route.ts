import { NextRequest, NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { getAdminContext } from '../../../../../lib/admin';
import { MAX_FEATURED } from '../../../../../lib/domains/catalog';

export const dynamic = 'force-dynamic';

async function guard() {
  const c = await getAdminContext();
  if (!c.user) return { c, r: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) };
  if (!c.isAdmin) return { c, r: NextResponse.json({ error: 'Administrator access required.' }, { status: 403 }) };
  if (!c.aal2) return { c, r: NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 }) };
  return { c, r: null };
}

/**
 * Choisit les extensions vérifiées en une recherche.
 *
 * DNA refuse un lot de plus de 30 noms : la recherche interroge donc une sélection. C'est un
 * réglage commercial (quelles extensions on met en avant), pas une limite technique cachée —
 * et il appartient au commerçant, pas au code. Toutes les autres extensions du compte restent
 * en vente et vérifiables en tapant le nom complet.
 */
export async function POST(request: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;

  let body: { variantId?: unknown; featured?: unknown } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const variantId = typeof body.variantId === 'string' ? body.variantId : '';
  const featured = body.featured === true;
  if (!variantId) return NextResponse.json({ error: 'variantId is required.' }, { status: 400 });

  const { data: variant } = await c.supabase
    .from('product_variants')
    .select('id, product_id, attributes, products!inner(slug)')
    .eq('id', variantId)
    .maybeSingle();
  if (!variant) return NextResponse.json({ error: 'Variant not found.' }, { status: 404 });
  const slug = (variant as unknown as { products?: { slug?: string } }).products?.slug;
  if (slug !== 'nom-de-domaine') return NextResponse.json({ error: 'Not a domain variant.' }, { status: 400 });

  if (featured) {
    const { data: current } = await c.supabase
      .from('product_variants')
      .select('id, attributes')
      .eq('product_id', variant.product_id)
      .eq('active', true);
    const count = (current ?? []).filter((row) => (row.attributes as Record<string, unknown> | null)?.featured === true).length;
    if (count >= MAX_FEATURED) {
      return NextResponse.json(
        { error: `Au maximum ${MAX_FEATURED} extensions peuvent être vérifiées en une recherche (limite DNA). Retirez-en une d’abord.`, code: 'too_many_featured' },
        { status: 409 },
      );
    }
  }

  const attributes = { ...((variant.attributes as Record<string, unknown> | null) ?? {}), featured };
  const { error } = await c.supabase.from('product_variants').update({ attributes, updated_at: new Date().toISOString() }).eq('id', variantId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  revalidateTag('catalog');
  return NextResponse.json({ variantId, featured });
}
