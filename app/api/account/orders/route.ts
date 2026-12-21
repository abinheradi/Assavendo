import { NextResponse } from 'next/server';
import { createClient } from '../../../../lib/supabase/server';
import { createAdminClient } from '../../../../lib/supabase/admin';

export const dynamic = 'force-dynamic';

/** Signed-in customer order + digital grant list (RLS also enforces ownership). */
export async function GET() {
  try {
    const supabase = await createClient();
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData?.user) {
      return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
    }
    const user = userData.user;
    const { data: orders, error: orderError } = await supabase
      .from('orders')
      .select('id,order_number,status,payment_status,fulfillment_status,display_currency,base_currency,display_total_minor,total_minor,created_at,metadata')
      .eq('customer_id', user.id)
      .order('created_at', { ascending: false })
      .limit(50);
    if (orderError) return NextResponse.json({ error: 'Could not load orders.' }, { status: 500 });

    // Orders placed as a guest with the same verified email are part of the customer history.
    let byEmail: typeof orders = [];
    if (user.email) {
      const sb = createAdminClient();
      const { data } = await sb
        .from('orders')
        .select('id,order_number,status,payment_status,fulfillment_status,display_currency,base_currency,display_total_minor,total_minor,created_at,metadata')
        .is('customer_id', null)
        .eq('customer_email', user.email.toLowerCase())
        .order('created_at', { ascending: false })
        .limit(50);
      byEmail = data ?? [];
      if (byEmail.length) {
        const ids = byEmail.map((o) => o.id);
        await sb.from('orders').update({ customer_id: user.id }).in('id', ids).is('customer_id', null);
      }
    }
    const merged = new Map<string, NonNullable<typeof orders>[number]>();
    for (const o of [...(orders ?? []), ...byEmail]) merged.set(o.id, o);

    const orderIds = Array.from(merged.keys());
    const { data: grants } = orderIds.length
      ? await supabase
          .from('download_grants')
          .select('token,title,expires_at,max_downloads,download_count,order_id,created_at')
          .in('order_id', orderIds)
          .is('revoked_at', null)
          .order('created_at', { ascending: false })
      : { data: [] };

    /* Le détail d'une commande, côté client : ce qui a été acheté, combien, et où en est la
       livraison. Aucune donnée d'administration (coûts, fournisseurs, notes internes). */
    const ordered = Array.from(merged.values()).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    /* Lecture serveur : les commandes ont déjà été filtrées sur le client connecté, et la RLS
       des lignes de commande ne laisse pas toujours passer la lecture directe. */
    const adminSb = createAdminClient();
    const { data: items } = orderIds.length
      ? await adminSb
          .from('order_items')
          .select('order_id,title_snapshot,quantity,line_total_minor,currency,product_type,customer_input')
          .in('order_id', orderIds)
      : { data: [] as Array<Record<string, unknown>> };

    const itemsByOrder = new Map<string, Array<{ title: string; quantity: number; totalMinor: number; currency: string; type: string | null; domain: string | null }>>();
    for (const item of items ?? []) {
      const key = String(item.order_id);
      const list = itemsByOrder.get(key) ?? [];
      list.push({
        title: String(item.title_snapshot ?? ''),
        quantity: Number(item.quantity ?? 1),
        totalMinor: Number(item.line_total_minor ?? 0),
        currency: String(item.currency ?? 'USD'),
        type: item.product_type ? String(item.product_type) : null,
        domain: item.customer_input ? String(item.customer_input) : null,
      });
      itemsByOrder.set(key, list);
    }

    return NextResponse.json({
      email: user.email,
      orders: ordered.map((order) => {
        /* La facture est un document dû au client : il doit pouvoir la télécharger des années
           plus tard, pas seulement le jour de l'achat depuis un e-mail. */
        const metadata = (order.metadata ?? {}) as Record<string, unknown>;
        const invoiceUrl = typeof metadata.invoice_pdf_url === 'string'
          ? metadata.invoice_pdf_url
          : typeof metadata.invoice_hosted_url === 'string' ? metadata.invoice_hosted_url : null;
        const { metadata: _metadata, ...rest } = order;
        return {
          ...rest,
          items: itemsByOrder.get(order.id) ?? [],
          invoice: invoiceUrl
            ? {
                url: invoiceUrl,
                hostedUrl: typeof metadata.invoice_hosted_url === 'string' ? metadata.invoice_hosted_url : null,
                number: typeof metadata.invoice_number === 'string' ? metadata.invoice_number : order.order_number,
                date: typeof metadata.invoice_created_at === 'string' ? metadata.invoice_created_at : order.created_at,
              }
            : null,
        };
      }),
      downloads: grants ?? [],
    });
  } catch (error) {
    console.error('Account orders failed', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'Could not load account.' }, { status: 500 });
  }
}
