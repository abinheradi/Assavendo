import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { createAdminClient } from '../../../../lib/supabase/admin';
import {
  cancelPendingOrder,
  markOrderPaid,
  recordRefund,
  recordStripeEvent,
  type OrderAddress,
} from '../../../../lib/commerce/orders';
import { autoPlaceSupplierOrder } from '../../../../lib/suppliers/auto-order';
import { autoRegisterOrderDomains } from '../../../../lib/domains/registration';
import { savePaymentMethodFromSession } from '../../../../lib/commerce/billing';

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
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(await request.text(), signature, webhookSecret);
  } catch {
    return NextResponse.json({ error: 'Invalid signature.' }, { status: 400 });
  }

  const sb = createAdminClient();

  try {
    // Fast path: deduplicate by Stripe event id.
    const { data: seen } = await sb.from('stripe_events').select('id, order_id').eq('id', event.id).maybeSingle();
    if (seen) return NextResponse.json({ received: true, duplicate: true });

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
          await recordStripeEvent(event.id, event.type, null);
          return NextResponse.json({ received: true, unmatched: true });
        }
        if (session.payment_status !== 'paid') {
          // Delayed payment methods: keep pending, remember the event so retries work.
          await recordStripeEvent(event.id, event.type, orderId);
          return NextResponse.json({ received: true, pending: true });
        }
        const details = session.collected_information?.shipping_details;
        const customerDetails = session.customer_details;
        const result = await markOrderPaid(orderId, {
          sessionId: session.id,
          paymentIntentId: typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null,
          amountTotalMinor: session.amount_total ?? null,
          currency: session.currency ?? null,
          taxMinor: session.total_details?.amount_tax ?? null,
          billingAddress: toAddress(customerDetails?.address, customerDetails?.name, customerDetails?.phone),
          shippingAddress: toAddress(details?.address ?? customerDetails?.address, details?.name ?? customerDetails?.name),
          stripeEventId: event.id,
          stripeEventType: event.type,
        });
        /* Un domaine payé est enregistré ici, tout de suite : le client ne doit jamais attendre
           qu'un opérateur clique. Si le registraire refuse (solde épuisé, IP bloquée), la ligne
           reste en échec avec sa raison dans le panneau commande — et le webhook répond quand
           même, pour que Stripe ne réessaie pas indéfiniment. */
        let domains: Awaited<ReturnType<typeof autoRegisterOrderDomains>> | null = null;
        try {
          domains = await autoRegisterOrderDomains(sb, orderId);
        } catch (error) {
          console.error('Domain auto-registration failed', orderId, error instanceof Error ? error.message : 'unknown');
          domains = null;
        }
        /* A supplier-shipped order is bought here, once the money is in. It never throws and
           never blocks the answer: without credit it leaves a task for the operator instead. */
        let supplier: Awaited<ReturnType<typeof autoPlaceSupplierOrder>> | null = null;
        try {
          supplier = await autoPlaceSupplierOrder(orderId);
        } catch {
          supplier = null;
        }
        /* Le moyen de paiement du renouvellement est enregistré ici : après un paiement réussi,
           et seulement si le client a coché l'autorisation. Un échec de cette étape ne doit pas
           faire échouer le webhook — la commande est payée, c'est l'essentiel. */
        let billing: Awaited<ReturnType<typeof savePaymentMethodFromSession>> | null = null;
        if (session.metadata?.renewal_consent === '1' && session.payment_status === 'paid') {
          try {
            billing = await savePaymentMethodFromSession(session, {
              stripe,
              consent: true,
              consentVersion: typeof session.metadata?.renewal_consent_version === 'string'
                ? session.metadata.renewal_consent_version
                : null,
            });
          } catch (error) {
            console.error('Payment method save failed', error instanceof Error ? error.message : 'unknown');
            billing = null;
          }
        }
        await recordStripeEvent(event.id, event.type, orderId);
        return NextResponse.json({ received: true, alreadyPaid: result.alreadyPaid, domains, supplier, billing });
      }
      case 'checkout.session.expired':
      case 'checkout.session.async_payment_failed': {
        const session = event.data.object as Stripe.Checkout.Session;
        const orderIdFromMeta = typeof session.metadata?.order_id === 'string' ? session.metadata.order_id : null;
        const orderId = orderIdFromMeta ?? (await findOrderBySession(session.id));
        if (orderId) {
          await cancelPendingOrder(orderId, event.type === 'checkout.session.expired' ? 'checkout session expired' : 'payment failed');
          await recordStripeEvent(event.id, event.type, orderId);
        } else {
          await recordStripeEvent(event.id, event.type, null);
        }
        return NextResponse.json({ received: true });
      }
      case 'payment_intent.payment_failed': {
        const intent = event.data.object as Stripe.PaymentIntent;
        const orderId = typeof intent.metadata?.order_id === 'string' ? intent.metadata.order_id : null;
        if (orderId) {
          await cancelPendingOrder(orderId, 'payment failed');
          await recordStripeEvent(event.id, event.type, orderId);
        } else {
          await recordStripeEvent(event.id, event.type, null);
        }
        return NextResponse.json({ received: true });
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
        await recordStripeEvent(event.id, event.type, null);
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
        await recordStripeEvent(event.id, event.type, null);
        return NextResponse.json({ received: true });
      }
      default:
        await recordStripeEvent(event.id, event.type, null);
        return NextResponse.json({ received: true, ignored: true });
    }
  } catch (error) {
    console.error('Stripe webhook processing failed', event.type, error instanceof Error ? error.message : 'unknown');
    // Returning 500 lets Stripe retry; processing is idempotent.
    return NextResponse.json({ error: 'Webhook processing failed. Stripe may retry.' }, { status: 500 });
  }
}
