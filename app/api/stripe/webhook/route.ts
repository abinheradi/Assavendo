import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { createAdminClient } from '../../../../lib/supabase/admin';
import {
  cancelPendingOrder,
  recordPaymentAttemptFailure,
  recordRefund,
  type OrderAddress,
} from '../../../../lib/commerce/orders';
import { processPaidOrder } from '../../../../lib/commerce/paid-order';
import { parseWebhookSecrets } from '../../../../lib/commerce/stripe-webhook';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function toAddress(address: Stripe.Address | null | undefined, fullName?: string | null, phone?: string | null): OrderAddress | null {
  if (!address) return null;
  return {
    full_name: fullName ?? undefined,
    line1: address.line1 ?? undefined,
    line2: address.line2 ?? null,
    city: address.city ?? undefined,
    region: address.state ?? null,
    postal_code: address.postal_code ?? null,
    country: address.country ?? undefined,
    phone: phone ?? null,
  };
}

/**
 * Single verified webhook endpoint. Stripe signature is validated before anything runs;
 * every event is deduplicated through the stripe_events table and every state change is
 * idempotent, so retries or out-of-order deliveries converge on the same order state.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.STRIPE_SECRET_KEY;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  const signature = request.headers.get('stripe-signature');
  if (!secret || !webhookSecret || !signature || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ error: 'Webhook is not configured.' }, { status: 503 });
  }

  const stripe = new Stripe(secret, { timeout: 20_000, maxNetworkRetries: 1 });
  /* Un secret de signature est propre à un endpoint. Pendant le temps où deux endpoints live
     coexistent (ancienne URL Vercel + domaine), `STRIPE_WEBHOOK_SECRET` peut en contenir
     plusieurs, séparés par une virgule : chaque signature est essayée, une seule doit passer.
     Sans cela, l'endpoint redondant répondait 400 en boucle et Stripe finissait par le désactiver. */
  const secrets = parseWebhookSecrets(webhookSecret);
  const rawBody = await request.text();
  let event: Stripe.Event | null = null;
  for (const candidate of secrets) {
    try {
      event = stripe.webhooks.constructEvent(rawBody, signature, candidate);
      break;
    } catch {
      /* signature d'un autre endpoint : on essaie le secret suivant */
    }
  }
  if (!event) {
    return NextResponse.json({ error: 'Invalid signature.' }, { status: 400 });
  }

  const sb = createAdminClient();

  /* Réclamation atomique **avant** le travail : l'insertion est la serrure. Deux livraisons
     simultanées du même événement ne peuvent plus traiter toutes les deux. Si le traitement
     échoue plus bas, la réclamation est libérée pour que la nouvelle tentative de Stripe passe. */
  const { data: claimed, error: claimError } = await sb.rpc('av_claim_stripe_event', {
    p_event_id: event.id,
    p_event_type: event.type,
  });
  if (claimError) {
    console.error('Stripe event claim failed', event.type, claimError.message);
    return NextResponse.json({ error: 'Webhook processing failed. Stripe may retry.' }, { status: 500 });
  }
  if (!claimed) return NextResponse.json({ received: true, duplicate: true });

  /* La ligne de réclamation porte l'événement ; l'identifiant de commande y est rattaché dès
     qu'il est connu, pour que la table reste un registre lisible. */
  const linkEvent = async (orderId: string | null) => {
    if (!orderId) return;
    await sb.from('stripe_events').update({ order_id: orderId }).eq('id', event.id);
  };

  try {
    const findOrderBySession = async (sessionId: string) => {
      const { data } = await sb.from('orders').select('id').eq('stripe_session_id', sessionId).maybeSingle();
      return data?.id ?? null;
    };

    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        const session = event.data.object as Stripe.Checkout.Session;
        const orderIdFromMeta = typeof session.metadata?.order_id === 'string' ? session.metadata.order_id : null;
        const orderId = orderIdFromMeta ?? (await findOrderBySession(session.id));
        if (!orderId) {
          return NextResponse.json({ received: true, unmatched: true });
        }
        if (session.payment_status !== 'paid') {
          // Delayed payment methods: keep pending, remember the event so retries work.
          await linkEvent(orderId);
          return NextResponse.json({ received: true, pending: true });
        }
        const details = session.collected_information?.shipping_details;
        const customerDetails = session.customer_details;
        /* Un seul orchestrateur, aussi utilisé par la page de confirmation : réclamation
           atomique du paiement, reprise d'une livraison interrompue, domaine, carte, facture,
           achat fournisseur. Le webhook n'a plus de suite propre. */
        const outcome = await processPaidOrder(orderId, {
          sessionId: session.id,
          paymentIntentId: typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null,
          amountTotalMinor: session.amount_total ?? null,
          currency: session.currency ?? null,
          taxMinor: session.total_details?.amount_tax ?? null,
          billingAddress: toAddress(customerDetails?.address, customerDetails?.name, customerDetails?.phone),
          shippingAddress: toAddress(details?.address ?? customerDetails?.address, details?.name ?? customerDetails?.name),
          stripeEventId: event.id,
          stripeEventType: event.type,
        }, { stripe, session });
        await linkEvent(orderId);
        /* `delivery` dit ce qui s'est réellement passé : exécuté, déjà terminé, en cours ailleurs,
           bail indisponible, ou montant incohérent (incident alerté, rien n'est livré). */
        if (outcome.delivery === 'lease_unavailable' || outcome.delivery === 'amount_mismatch') {
          console.error('Paid order not delivered', orderId, outcome.delivery);
        }
        return NextResponse.json({
          received: true,
          alreadyPaid: outcome.alreadyPaid,
          repaired: outcome.repaired,
          delivery: outcome.delivery,
          fulfilment: outcome.fulfilment,
          supplier: outcome.supplier,
        });
      }
      case 'checkout.session.expired':
      case 'checkout.session.async_payment_failed': {
        const session = event.data.object as Stripe.Checkout.Session;
        const orderIdFromMeta = typeof session.metadata?.order_id === 'string' ? session.metadata.order_id : null;
        const orderId = orderIdFromMeta ?? (await findOrderBySession(session.id));
        if (orderId) {
          await cancelPendingOrder(orderId, event.type === 'checkout.session.expired' ? 'checkout session expired' : 'payment failed');
          await linkEvent(orderId);
        }
        return NextResponse.json({ received: true });
      }
      case 'payment_intent.payment_failed': {
        const intent = event.data.object as Stripe.PaymentIntent;
        const orderId = typeof intent.metadata?.order_id === 'string' ? intent.metadata.order_id : null;
        /* Un refus de tentative n'est pas une fin : le client peut réessayer dans la même
           session. On garde la trace, on ne libère pas le stock, on n'annule pas. L'annulation
           n'arrive qu'avec `checkout.session.expired` / `async_payment_failed`. */
        if (orderId) {
          const outcome = await recordPaymentAttemptFailure(orderId, {
            code: intent.last_payment_error?.code ?? null,
            message: intent.last_payment_error?.message ?? null,
            paymentIntentId: intent.id,
          });
          await linkEvent(orderId);
          return NextResponse.json({ received: true, recorded: outcome.recorded, alreadyPaid: outcome.alreadyPaid });
        }
        return NextResponse.json({ received: true, recorded: false });
      }
      case 'charge.refunded': {
        const charge = event.data.object as Stripe.Charge;
        const refundedAmount = typeof charge.amount_refunded === 'number' ? charge.amount_refunded : 0;
        if (refundedAmount > 0) {
          await recordRefund({
            paymentIntentId: typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id ?? null,
            chargeId: charge.id,
            amountMinor: refundedAmount,
            currency: charge.currency,
            kind: 'refund',
            status: charge.refunded ? 'full' : 'partial',
          });
        }
        return NextResponse.json({ received: true });
      }
      case 'charge.dispute.created': {
        const dispute = event.data.object as Stripe.Dispute;
        await recordRefund({
          paymentIntentId: typeof dispute.payment_intent === 'string' ? dispute.payment_intent : dispute.payment_intent?.id ?? null,
          chargeId: typeof dispute.charge === 'string' ? dispute.charge : dispute.charge?.id ?? null,
          amountMinor: dispute.amount ?? 0,
          currency: dispute.currency,
          kind: 'dispute',
          status: dispute.status,
        });
        return NextResponse.json({ received: true });
      }
      default:
        return NextResponse.json({ received: true, ignored: true });
    }
  } catch (error) {
    console.error('Stripe webhook processing failed', event.type, error instanceof Error ? error.message : 'unknown');
    /* La réclamation est libérée : sans cela, la nouvelle tentative de Stripe serait vue comme un
       doublon et l'événement serait perdu. C'est le piège classique du verrou. */
    try {
      await sb.rpc('av_release_stripe_event', { p_event_id: event.id });
    } catch {
      /* Rien de plus à faire : le prochain passage échouera de la même façon, et l'alerte existe. */
    }
    return NextResponse.json({ error: 'Webhook processing failed. Stripe may retry.' }, { status: 500 });
  }
}
