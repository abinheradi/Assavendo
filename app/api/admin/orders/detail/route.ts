import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../../lib/admin';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Full order detail: line items, payment rows, supplier jobs and event timeline. */
export async function GET(req: NextRequest) {
  const { user, isAdmin, aal2, supabase } = await getAdminContext();
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  if (!isAdmin) return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 });
  if (!aal2) return NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 });

  const id = req.nextUrl.searchParams.get('id') ?? '';
  if (!UUID_RE.test(id)) return NextResponse.json({ error: 'Invalid order.' }, { status: 400 });

  const [order, items, events, payments, jobs, grants, registrations] = await Promise.all([
    supabase.from('orders').select('*').eq('id', id).maybeSingle(),
    supabase.from('order_items').select('id,title_snapshot,variant_name,quantity,unit_price_minor,list_price_minor,discount_minor,tax_minor,line_total_minor,sku,product_type,supplier_order_ref,currency,product_id,customer_input').eq('order_id', id).order('title_snapshot'),
    supabase.from('order_events').select('id,type,message,actor_id,metadata,created_at').eq('order_id', id).order('created_at', { ascending: false }).limit(100),
    supabase.from('payments').select('id,provider,provider_ref,kind,amount_minor,currency,status,metadata,created_at').eq('order_id', id).order('created_at', { ascending: false }),
    supabase.from('fulfillment_jobs').select('id,status,supplier_id,supplier_order_ref,tracking_number,tracking_url,last_error,created_at,suppliers(name)').eq('order_id', id).order('created_at', { ascending: false }),
    /* Digital delivery: what the buyer can download, how much is left and until when. */
    supabase.from('download_grants').select('id,title,expires_at,max_downloads,download_count,revoked_at,last_download_at,created_at').eq('order_id', id).order('created_at'),
    /* Domaines vendus : statut chez DomainNameAPI, expiration, corrélation. */
    supabase.from('domain_registrations').select('id,order_item_id,domain_name,tld,period,state,dna_status,dna_status_reason,dna_domain_id,expires_at,error_code,error_message,checked_at,created_at').eq('order_id', id).order('created_at'),
  ]);
  if (order.error || !order.data) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });

  return NextResponse.json({
    order: order.data,
    items: items.error ? [] : items.data ?? [],
    events: events.error ? [] : events.data ?? [],
    payments: payments.error ? [] : payments.data ?? [],
    jobs: jobs.error ? [] : jobs.data ?? [],
    downloads: grants.error ? [] : grants.data ?? [],
    registrations: registrations.error ? [] : registrations.data ?? [],
  });
}
