import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../lib/admin';

export const dynamic = 'force-dynamic';

const STATUSES = ['new', 'read', 'answered', 'archived'];

async function guard() {
  const c = await getAdminContext();
  if (!c.user) return { c, r: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) };
  if (!c.isAdmin) return { c, r: NextResponse.json({ error: 'Administrator access required.' }, { status: 403 }) };
  if (!c.aal2) return { c, r: NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 }) };
  return { c, r: null };
}

/** Lists contact requests, newest first. Optional ?status=new|read|answered|archived filter. */
export async function GET(req: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;
  const status = req.nextUrl.searchParams.get('status') ?? '';
  let query = c.supabase
    .from('contact_requests')
    .select('id,created_at,updated_at,locale,name,email,phone,website,problem_slug,problem_title,test_tool,test_target,message,source,status,admin_note')
    .order('created_at', { ascending: false })
    .limit(300);
  if (STATUSES.includes(status)) query = query.eq('status', status);
  const { data, error } = await query;
  if (error) {
    console.error('contact requests query failed', error.message);
    return NextResponse.json({ error: 'Could not load contact requests.' }, { status: 500 });
  }
  return NextResponse.json({ requests: data ?? [], statuses: STATUSES }, { headers: { 'cache-control': 'no-store' } });
}

/** Updates one request: { id, status?, adminNote? }. */
export async function PATCH(req: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;
  try {
    const b = await req.json();
    const id = String(b.id ?? '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid request id.' }, { status: 400 });
    const changes: Record<string, unknown> = {};
    if (b.status !== undefined) {
      if (!STATUSES.includes(String(b.status))) return NextResponse.json({ error: 'Invalid status.' }, { status: 400 });
      changes.status = String(b.status);
    }
    if (b.adminNote !== undefined) {
      changes.admin_note = String(b.adminNote ?? '').slice(0, 2000);
    }
    if (!Object.keys(changes).length) return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 });
    const { data, error } = await c.supabase.from('contact_requests').update(changes).eq('id', id).select().single();
    if (error) {
      console.error('contact request update failed', error.message);
      return NextResponse.json({ error: 'Could not update contact request.' }, { status: 400 });
    }
    return NextResponse.json({ request: data });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}

/** Deletes one request: { id }. */
export async function DELETE(req: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;
  try {
    const b = await req.json();
    const id = String(b.id ?? '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid request id.' }, { status: 400 });
    const { error } = await c.supabase.from('contact_requests').delete().eq('id', id);
    if (error) {
      console.error('contact request delete failed', error.message);
      return NextResponse.json({ error: 'Could not delete contact request.' }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}
