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
    /* An order cannot be shipped/delivered while the supplier hand-off is still pending:
       that produced "delivered + fulfilled" orders whose fulfilment job never left pending. */
    const claimsDelivery = changes.status === 'delivered' || changes.status === 'shipped' || changes.fulfillment_status === 'fulfilled';
    if (claimsDelivery) {
      const { data: jobs } = await supabase
        .from('fulfillment_jobs')
        .select('id,status,tracking_number')
        .eq('order_id', id);
      const rows = (jobs ?? []) as Array<{ status: string; tracking_number: string | null }>;
      const shipped = rows.filter((j) => ['shipped', 'delivered'].includes(j.status));
      const tracked = rows.filter((j) => j.tracking_number && j.tracking_number.trim());
      if (rows.length && !shipped.length && !tracked.length) {
        return NextResponse.json(
          {
            error:
              'Impossible : la transmission fournisseur est encore « en attente » et aucun numéro de suivi n’est enregistré. '
              + 'Renseignez le suivi (onglet Expédition) ou marquez le job comme expédié avant de valider la livraison.',
            fulfillmentBlocked: true,
          },
          { status: 409 },
        );
      }
      if (!rows.length && !current.payment_status.startsWith('paid')) {
        return NextResponse.json({ error: 'An unpaid order cannot be marked as shipped or delivered.' }, { status: 409 });
      }

      /* Un domaine vendu n'est livré que s'il est réellement enregistré. Sans cette vérification,
         une commande dont l'inscription a été refusée par le registraire pouvait être marquée
         « livrée » — le client lisait « livrée » pour un domaine qui n'existait pas. */
      const { data: domainItems } = await supabase
        .from('order_items')
        .select('customer_input, title_snapshot')
        .eq('order_id', id);
      const domainLines = (domainItems ?? [])
        .map((item) => String(item.customer_input ?? '').trim().toLowerCase())
        .filter((value) => value.includes('.'));
      if (domainLines.length) {
        const { data: registrations } = await supabase
          .from('domain_registrations')
          .select('domain_name, state')
          .eq('order_id', id);
        const registered = new Set(
          (registrations ?? [])
            .filter((row) => row.state === 'registered')
            .map((row) => String(row.domain_name).toLowerCase()),
        );
        const missing = domainLines.filter((line) => !registered.has(line));
        if (missing.length) {
          return NextResponse.json(
            {
              error:
                `Impossible : ${missing.join(', ')} n’est pas enregistré chez le registraire. `
                + 'Enregistrez ou vérifiez le domaine (onglet Domaine) avant de valider la livraison.',
              domainBlocked: true,
              domains: missing,
            },
            { status: 409 },
          );
        }
      }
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
