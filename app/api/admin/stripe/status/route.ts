import { NextResponse } from 'next/server';
import { getAdminContext } from '../../../../../lib/admin';
import { createAdminClient } from '../../../../../lib/supabase/admin';
import { stripeClient } from '../../../../../lib/commerce/billing';
import { isMissingStripeCustomer } from '../../../../../lib/commerce/stripe-customer';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * « Qu'est-ce qui manque dans mon Stripe ? » — la réponse en un écran.
 *
 * Le diagnostic interroge Stripe avec la clé en place et compare ce qu'il trouve à ce que la
 * boutique attend : mode live, point d'entrée de webhook présent et événements cochés, portail
 * client ouvrable, cartes enregistrées. Aucun secret n'est renvoyé, seulement des états.
 *
 * C'est le seul moyen de savoir si le renouvellement peut fonctionner : une clé de test et un
 * webhook manquant ne produisent aucune erreur visible avant le premier prélèvement.
 */

const REQUIRED_EVENTS = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.expired',
  'checkout.session.async_payment_failed',
  'payment_intent.payment_failed',
  'charge.refunded',
  'charge.dispute.created',
];

async function guard() {
  const c = await getAdminContext();
  if (!c.user) return { r: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) };
  if (!c.isAdmin) return { r: NextResponse.json({ error: 'Administrator access required.' }, { status: 403 }) };
  if (!c.aal2) return { r: NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 }) };
  return { r: null, ctx: c };
}

function normalizeUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname.replace(/\/$/, '')}`;
  } catch {
    return null;
  }
}

export async function GET() {
  const { r } = await guard();
  if (r) return r;

  const secret = process.env.STRIPE_SECRET_KEY || '';
  const publishable = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || '';
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET || '';
  const appUrl = normalizeUrl(process.env.APP_URL);
  const webhookSecretConfigured = webhookSecret.startsWith('whsec_');

  const keyMode = secret.startsWith('sk_live_') ? 'live' : secret.startsWith('sk_test_') ? 'test' : secret ? 'unknown' : 'missing';
  const publishableMode = publishable.startsWith('pk_live_') ? 'live' : publishable.startsWith('pk_test_') ? 'test' : publishable ? 'unknown' : 'missing';

  const stripe = stripeClient();
  if (!stripe) {
    return NextResponse.json({
      ok: false,
      key: { present: false, mode: 'missing', valid: false, livemode: null },
      publishable: { present: Boolean(publishable), mode: publishableMode },
      webhook: { secretConfigured: webhookSecretConfigured, expectedUrl: appUrl ? `${appUrl}/api/stripe/webhook` : null, found: false, missingEvents: REQUIRED_EVENTS },
      portal: { configured: false, error: 'stripe_unconfigured' },
      renewal: { autopilot: false },
    });
  }

  /* 1. La clé fonctionne-t-elle, et dans quel mode ? */
  let balance: { livemode: boolean; currencies: string[] } | null = null;
  let keyError: string | null = null;
  try {
    const result = await stripe.balance.retrieve();
    balance = { livemode: result.livemode, currencies: result.available.map((entry) => entry.currency.toUpperCase()) };
  } catch (error) {
    keyError = error instanceof Error ? error.message : 'key_unreadable';
  }

  /* 2. Le point d'entrée de webhook existe-t-il, avec les bons événements ? */
  let endpointFound = false;
  let endpointUrl: string | null = null;
  let enabledEvents: string[] = [];
  let endpointsError: string | null = null;
  try {
    const endpoints = await stripe.webhookEndpoints.list({ limit: 20 });
    const wanted = appUrl ? `${appUrl}/api/stripe/webhook` : null;
    const match = endpoints.data.find((entry) => entry.url === wanted)
      ?? endpoints.data.find((entry) => entry.url.endsWith('/api/stripe/webhook'))
      ?? null;
    endpointFound = Boolean(match);
    endpointUrl = match?.url ?? null;
    enabledEvents = match?.enabled_events ?? [];
  } catch (error) {
    endpointsError = error instanceof Error ? error.message : 'endpoints_unreadable';
  }

  const missingEvents = REQUIRED_EVENTS.filter(
    (name) => !enabledEvents.includes(name) && !enabledEvents.includes('*'),
  );

  const sb = (() => {
    try {
      return createAdminClient();
    } catch {
      return null;
    }
  })();

  /* 3. La dernière livraison reçue, et l'état du renouvellement. */
  let lastEvent: { type: string; receivedAt: string } | null = null;
  let customers = 0;
  let cards = 0;
  let registeredDomains = 0;
  let autoRenewDomains = 0;
  let dueSoon = 0;

  if (sb) {
    const { data: event } = await sb
      .from('stripe_events')
      .select('event_type,received_at')
      .order('received_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (event) lastEvent = { type: event.event_type, receivedAt: event.received_at };

    customers = (await sb.from('billing_accounts').select('id', { count: 'exact', head: true })).count ?? 0;
    cards = (await sb.from('payment_methods').select('id', { count: 'exact', head: true }).is('detached_at', null)).count ?? 0;
    registeredDomains = (await sb.from('domain_registrations').select('id', { count: 'exact', head: true }).eq('state', 'registered')).count ?? 0;
    const { data: renewing } = await sb
      .from('domain_registrations')
      .select('management,expires_at')
      .eq('state', 'registered');
    for (const row of renewing ?? []) {
      if ((row.management as Record<string, unknown> | null)?.renewalMode === 'AutoRenew') {
        autoRenewDomains += 1;
        const expires = row.expires_at ? new Date(row.expires_at).getTime() : null;
        if (expires && expires - Date.now() <= 14 * 86_400_000) dueSoon += 1;
      }
    }
  }

  /* 4. Le portail client s'ouvre-t-il ? On essaie pour de vrai, avec le dernier client connu. */
  let portalConfigured = false;
  let portalError: string | null = null;
  if (sb) {
    const { data: account } = await sb
      .from('billing_accounts')
      .select('stripe_customer_id')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!account) {
      portalError = 'no_customer_yet';
    } else {
      try {
        await stripe.billingPortal.sessions.create({
          customer: account.stripe_customer_id,
          return_url: appUrl ? `${appUrl}/fr/account` : 'https://www.assavendo.store/fr/account',
        });
        portalConfigured = true;
      } catch (error) {
        /* Client créé avec l'autre clé (test ↔ live) : il sera recréé automatiquement au
           prochain paiement ou à la première ouverture du portail par le client. */
        const message = error instanceof Error ? error.message : '';
        portalError = isMissingStripeCustomer(error)
          ? 'customer_from_other_mode'
          : /default configuration/i.test(message)
            ? 'portal_not_configured'
            : message || 'portal_unavailable';
      }
    }
  }

  const ok = keyMode === 'live' && !keyError && webhookSecretConfigured && endpointFound && missingEvents.length === 0;

  return NextResponse.json({
    ok,
    key: {
      present: Boolean(secret),
      mode: keyMode,
      valid: !keyError,
      livemode: balance?.livemode ?? null,
      error: keyError,
    },
    publishable: { present: Boolean(publishable), mode: publishableMode },
    webhook: {
      secretConfigured: webhookSecretConfigured,
      expectedUrl: appUrl ? `${appUrl}/api/stripe/webhook` : null,
      found: endpointFound,
      url: endpointUrl,
      missingEvents,
      error: endpointsError,
      lastEvent,
    },
    portal: { configured: portalConfigured, error: portalError },
    renewal: {
      autopilot: /^(1|true|yes|on)$/i.test(String(process.env.RENEWALS_AUTOPILOT ?? '')),
      customers,
      cards,
      registeredDomains,
      autoRenewDomains,
      dueSoon,
    },
  });
}
