import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../../lib/admin';
import { syncSupplier } from '../../../../../lib/sourcing/sync';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Manual "synchronise now" action for one supplier, run from the admin supplier table. */
export async function POST(request: NextRequest) {
  const { user, isAdmin, aal2, supabase } = await getAdminContext();
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  if (!isAdmin) return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 });
  if (!aal2) return NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 });

  try {
    const body = (await request.json()) as { id?: unknown };
    const id = typeof body.id === 'string' ? body.id : '';
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid supplier.' }, { status: 400 });

    const { data: supplier } = await supabase.from('suppliers').select('id,status,feed_url').eq('id', id).maybeSingle();
    if (!supplier) return NextResponse.json({ error: 'Supplier not found.' }, { status: 404 });
    if (!(supplier as { feed_url: string | null }).feed_url) {
      return NextResponse.json({ error: 'No product feed URL is configured for this supplier.' }, { status: 400 });
    }

    const result = await syncSupplier(supabase, id);
    return NextResponse.json({ result });
  } catch (error) {
    console.error('Manual supplier sync failed', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'Could not synchronise this supplier.' }, { status: 500 });
  }
}
