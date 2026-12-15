import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../lib/admin';

export const dynamic = 'force-dynamic';

const ORDER_STATUSES = ['pending', 'paid', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded'];
const FULFILLMENT_STATUSES = ['unfulfilled', 'partial', 'fulfilled', 'cancelled'];
const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'refunded', 'partial_refund', 'disputed'];

export async function PATCH(req: NextRequest) {
  const { user, isAdmin, aal2, supabase } = await getAdminContext();
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  if (!isAdmin) return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 });
  if (!aal2) return NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 });
  try {
    const b = await req.json();
    const id = String(b.id ?? '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid order.' }, { status: 400 });
    const { data: current, error: readError } = await supabase
      .from('orders')
      .select('id,status,payment_status,fulfillment_status,notes')
      .eq('id', id)
      .maybeSingle();
    if (readError || !current) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
    const changes: Record<string, unknown> = {};
    if (typeof b.status === 'string') {
      if (!ORDER_STATUSES.includes(b.status)) return NextResponse.json({ error: 'Invalid order status.' }, { status: 400 });
      if (b.status === 'paid' && current.payment_status !== 'paid') {
        return NextResponse.json({ error: 'Use payment actions to mark an order paid.' }, { status: 409 });
      }
      changes.status = b.status;
    }
    if (typeof b.fulfillmentStatus === 'string') {
      if (!FULFILLMENT_STATUSES.includes(b.fulfillmentStatus)) return NextResponse.json({ error: 'Invalid fulfillment status.' }, { status: 400 });
      changes.fulfillment_status = b.fulfillmentStatus;
    }
    if (typeof b.paymentStatus === 'string') {
      if (!PAYMENT_STATUSES.includes(b.paymentStatus)) return NextResponse.json({ error: 'Invalid payment status.' }, { status: 400 });
      changes.payment_status = b.paymentStatus;
    }
    if (typeof b.notes === 'string') changes.notes = b.notes.slice(0, 4000);
    if (!Object.keys(changes).length) return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 });
    changes.updated_at = new Date().toISOString();
    const { data, error } = await supabase.from('orders').update(changes).eq('id', id).select('id,status,payment_status,fulfillment_status').single();
    if (error) return NextResponse.json({ error: 'Could not update order.' }, { status: 400 });
    await supabase.from('order_events').insert({
      order_id: id,
      type: 'admin_update',
      message: `Admin ${user.email ?? ''} updated: ${Object.keys(changes).filter((k) => k !== 'updated_at').join(', ')}`,
      actor_id: user.id,
      metadata: { changes },
    });
    return NextResponse.json({ order: data });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}
