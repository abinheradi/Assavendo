import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { createAdminClient } from '../../../../lib/supabase/admin';
import { PUBLIC_EVENT_TYPES } from '../../../../lib/orders/labels';
import { limitRequest } from '../../../../lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Public order confirmation endpoint. A Stripe Checkout Session ID is an unguessable
 * capability; the session is retrieved from Stripe (never trusted from the browser)
 * and matched to our order. Returns only customer-safe order data and download links.
 */
export async function GET(request: NextRequest) {
  /* Cette route interroge Stripe à chaque appel : sans plafond, quelques onglets ouverts ou un
     script suffisent à épuiser le quota d'API. */
  const limited = await limitRequest(request, 'order-session', { max: 30, windowMs: 5 * 60 * 1000 },
    { fr: 'Trop de vérifications. Patientez quelques minutes.', en: 'Too many checks. Please wait a few minutes.' });
  if (limited) return limited;

  const sessionId = request.nextUrl.searchParams.get('session_id') || '';
  if (!/^cs_(test|live)_[A-Za-z0-9_]+$/.test(sessionId)) {
    return NextResponse.json({ error: 'Invalid session.' }, { status: 400 });
  }
  const secret = process.env.STRIPE_SECRET_KEY;
  if (!secret) {
    return NextResponse.json({ error: 'Payment provider is not configured.' }, { status: 503 });
  }
  try {
    const stripe = new Stripe(secret, { timeout: 20_000, maxNetworkRetries: 1 });
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const orderId = typeof session.metadata?.order_id === 'string' ? session.metadata.order_id : null;
    const sb = createAdminClient();
    let { data: order } = orderId
      ? await sb.from('orders').select('*').eq('id', orderId).maybeSingle()
      : await sb.from('orders').select('*').eq('stripe_session_id', sessionId).maybeSingle();
    if (!order) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });

    /* Self-healing payment reconciliation. A webhook can be misconfigured or
       delayed; Stripe is the source of truth, so a paid session marks the order
       paid here too (markOrderPaid is idempotent). Without this the confirmation
       page could stay on "payment pending" forever even after a real payment. */
    /* On reprend aussi une commande payée dont la livraison s'est arrêtée : c'est le seul
       rattrapage disponible quand le webhook ne revient pas. */
    if (
      session.payment_status === 'paid'
      && (order.payment_status !== 'paid' || !(order as { fulfilment_completed_at?: string | null }).fulfilment_completed_at)
    ) {
      try {
        const { recordStripeEvent } = await import('../../../../lib/commerce/orders');
        const { processPaidOrder } = await import('../../../../lib/commerce/paid-order');
        const details = session.collected_information?.shipping_details;
        const customer = session.customer_details;
        /* Même orchestrateur que le webhook : domaine, carte, facture **et achat fournisseur**.
           Ce chemin ne doit dépendre d'aucun webhook pour terminer la livraison. */
        await processPaidOrder(order.id, {
          sessionId: session.id,
          paymentIntentId: typeof session.payment_intent === 'string' ? session.payment_intent : null,
          amountTotalMinor: session.amount_total ?? null,
          currency: session.currency ?? null,
          taxMinor: session.total_details?.amount_tax ?? null,
          stripeCustomerId: typeof session.customer === 'string' ? session.customer : null,
          shippingAddress: details
            ? { full_name: details.name ?? undefined, line1: details.address?.line1 ?? undefined, city: details.address?.city ?? undefined, country: details.address?.country ?? undefined, postal_code: details.address?.postal_code ?? null, phone: customer?.phone ?? null }
            : null,
          billingAddress: customer?.address
            ? { full_name: customer.name ?? undefined, line1: customer.address.line1 ?? undefined, city: customer.address.city ?? undefined, country: customer.address.country ?? undefined, postal_code: customer.address.postal_code ?? null, phone: customer.phone ?? null }
            : null,
          stripeEventType: 'reconciled_from_success_page',
        }, { stripe, session });
        /* Le registre `stripe_events` ne contenait que les événements reçus par le webhook : un
           paiement constaté ici n'y laissait aucune trace. On inscrit donc la réconciliation. */
        await recordStripeEvent(`reconcile:${session.id}`, 'checkout.session.reconciled', order.id);

        const { data: refreshed } = await sb.from('orders').select('*').eq('id', order.id).maybeSingle();
        if (refreshed) order = refreshed;
      } catch (reconcileError) {
        console.error('Payment reconciliation failed', reconcileError instanceof Error ? reconcileError.message : 'unknown');
      }
    }

    const [{ data: items }, { data: events }, { data: grants }, { data: jobs }, { data: registrations }] = await Promise.all([
      sb.from('order_items').select('title_snapshot,quantity,line_total_minor,product_type,currency,snapshot,customer_input').eq('order_id', order.id),
      /* Pas de `message` dans la requête : la colonne ne doit même pas quitter la base. */
      sb.from('order_events').select('type,created_at').eq('order_id', order.id).order('created_at'),
      sb.from('download_grants').select('token,title,expires_at,max_downloads,download_count,revoked_at').eq('order_id', order.id).order('created_at'),
      sb.from('fulfillment_jobs').select('status,tracking_number,tracking_url').eq('order_id', order.id),
      sb.from('domain_registrations').select('domain_name,state,error_code,created_at').eq('order_id', order.id),
    ]);

    /* Un client ne lit jamais le journal technique. Les types internes sont filtrés ici, pas
       seulement masqués à l'écran : le message du registraire (« Insufficient balance ») ne doit
       pas circuler dans la réponse HTTP. */
    /* La liste vient de lib/orders/labels.ts : une copie locale avait oublié `shipped` et
       `delivered`, donc un colis expédié n'apparaissait pas sur la page de confirmation. */
    const PUBLIC_EVENTS = new Set<string>(PUBLIC_EVENT_TYPES);
    const publicEvents = (events ?? [])
      .filter((e) => PUBLIC_EVENTS.has(String(e.type)))
      .map((e) => ({ type: e.type, created_at: e.created_at }));

    const failedRegistration = (registrations ?? []).find((r) => r.state === 'failed');
    const pendingRegistration = (registrations ?? []).find((r) => r.state === 'pending');

    return NextResponse.json(
      {
        order: {
          orderNumber: order.order_number,
          status: order.status,
          paymentStatus: order.payment_status,
          fulfillmentStatus: order.fulfillment_status,
          currency: order.display_currency || order.base_currency,
          totalMinor: order.display_total_minor ?? order.total_minor,
          createdAt: order.created_at,
          email: order.customer_email,
        },
        items: (items ?? []).map((i) => ({
          title: i.title_snapshot,
          quantity: i.quantity,
          totalMinor: i.line_total_minor,
          type: i.product_type,
          currency: i.currency,
          customerInput: (i as { customer_input?: string | null }).customer_input ?? null,
        })),
        events: publicEvents,
        issue: failedRegistration
          ? { kind: 'domain_registration', domain: failedRegistration.domain_name, status: 'failed', resolvable: true }
          : pendingRegistration
            ? { kind: 'domain_registration', domain: pendingRegistration.domain_name, status: 'pending', resolvable: false }
            : null,
        downloads: (grants ?? [])
          .filter((g) => !g.revoked_at)
          .map((g) => ({
            token: g.token,
            title: g.title,
            expiresAt: g.expires_at,
            maxDownloads: g.max_downloads,
            downloadCount: g.download_count,
          })),
        shipments: jobs ?? [],
        sessionStatus: session.payment_status,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('Session lookup failed', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'Order lookup unavailable.' }, { status: 502 });
  }
}
