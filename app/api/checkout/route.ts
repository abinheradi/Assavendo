import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { attachCartCookie, tokenFromRequest } from '../../../lib/commerce/cookies';
import { buildDnaContacts } from '../../../lib/domains/contacts';
import { checkDomainAvailability } from '../../../lib/domains/dna';
import { createAdminClient, createPublicClient } from '../../../lib/supabase/admin';
import {
  attachStripeSession,
  cancelPendingOrder,
  createIdempotencyKey,
  createPendingOrder,
  readStoredQuote,
  quoteIsExpired,
  type OrderAddress,
  type QuotePayload,
} from '../../../lib/commerce/orders';
import { currencyExponent } from '../../../lib/money';
import { isUuid } from '../../../lib/commerce/store';
import { LEGAL_VERSION } from '../../../lib/legal/meta';
import { logCheckoutEvent } from '../../../lib/commerce/checkout-log';
import { ensureBillingAccount } from '../../../lib/commerce/billing';
import { verifyQuotePayload } from '../../../lib/commerce/quote-integrity';
import { limitRequest } from '../../../lib/rate-limit';
import { alertAdmin } from '../../../lib/notify/alerts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function cleanAddress(raw: unknown): OrderAddress | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Record<string, unknown>;
  const str = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
  const country = str(a.country, 2)?.toUpperCase();
  const address: OrderAddress = {
    full_name: str(a.full_name),
    line1: str(a.line1),
    line2: str(a.line2),
    city: str(a.city),
    region: str(a.region),
    postal_code: str(a.postal_code, 32),
    country,
    phone: str(a.phone, 40),
    company: str(a.company),
  };
  const missing = !address.full_name || !address.line1 || !address.city || !country || !/^[A-Z]{2}$/.test(country);
  return missing ? null : address;
}

/** Converts a base-minor amount into display-currency minor units using the quote's rate. */
function toDisplayMinor(baseMinor: number, baseCurrency: string, displayCurrency: string, appliedRate: number): number {
  return Math.round(baseMinor * appliedRate * 10 ** (currencyExponent(displayCurrency) - currencyExponent(baseCurrency)));
}

const CRASH_FR = 'Le paiement n’a pas pu démarrer. Aucun montant n’a été débité : réessayez dans un instant.';
const CRASH_EN = 'Checkout could not start. You have not been charged: please try again in a moment.';

/**
 * Always answers JSON: an unexpected crash used to surface as an HTML platform
 * error page, which the checkout screen reported as a vague “connection failed”.
 */
export async function POST(request: NextRequest) {
  try {
    return await handleCheckout(request);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown error';
    console.error('Checkout crashed', message);
    await logCheckoutEvent({ stage: 'unhandled', ok: false, message, detail: { stack: error instanceof Error ? error.stack?.slice(0, 1200) : null } });
    let locale = 'fr';
    try {
      const body = (await request.clone().json()) as Record<string, unknown>;
      if (String(body?.locale ?? '') === 'en') locale = 'en';
    } catch { /* keep the default */ }
    return NextResponse.json({ error: locale === 'fr' ? CRASH_FR : CRASH_EN, code: 'checkout_crashed' }, { status: 500 });
  }
}

async function handleCheckout(request: NextRequest) {
  /* Créer une session Stripe à chaque clic coûte des appels API : on borne par adresse. */
  const limited = await limitRequest(request, 'checkout', { max: 20, windowMs: 10 * 60 * 1000, failClosed: true },
    { fr: 'Trop de tentatives de paiement. Patientez un instant puis réessayez.', en: 'Too many payment attempts. Wait a moment and try again.' });
  if (limited) return limited;

  const { token, fresh } = tokenFromRequest(request);
  const fail = (body: Record<string, unknown>, status: number) =>
    attachCartCookie(NextResponse.json(body, { status }), token, fresh);

  const appUrl = process.env.APP_URL;
  const stripeKey = process.env.STRIPE_SECRET_KEY;
  const stripeConfigured = Boolean(appUrl && stripeKey);
  let expectedOrigin: string | null = null;
  if (appUrl) {
    try {
      expectedOrigin = new URL(appUrl).origin;
    } catch {
      return fail({ error: 'Checkout origin is misconfigured.' }, 503);
    }
  }

  /* The store is reachable on several hostnames (custom domain, preview alias,
     vercel.app). Trusting APP_URL alone rejected every payment made from the
     custom domain with "Origin not allowed". */
  const allowedOrigins = (() => {
    const set = new Set<string>();
    if (expectedOrigin) set.add(expectedOrigin);
    for (const raw of (process.env.ALLOWED_ORIGINS ?? '').split(',')) {
      const value = raw.trim();
      if (!value) continue;
      try { set.add(new URL(value).origin); } catch { /* ignore malformed entry */ }
    }
    const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
    if (host) {
      const proto = request.headers.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
      set.add(`${proto}://${host}`);
      set.add(`https://${host}`);
    }
    return Array.from(set);
  })();

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return fail({ error: 'Invalid request.' }, 400);
  }

  const locale: 'fr' | 'en' = String(body.locale ?? 'fr') === 'en' ? 'en' : 'fr';
  const quoteId = body.quoteId;
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 160) : '';
  if (!isUuid(quoteId)) return fail({ error: locale === 'fr' ? 'Devis manquant.' : 'Missing quote.' }, 400);
  if (!EMAIL_RE.test(email)) return fail({ error: locale === 'fr' ? 'Adresse e-mail invalide.' : 'Invalid email address.', code: 'invalid_email' }, 400);
  if (body.acceptTerms !== true) {
    return fail({ error: locale === 'fr' ? 'Veuillez accepter les conditions de vente.' : 'Please accept the terms of sale.', code: 'terms_required' }, 400);
  }

  // The quote must belong to this cart session or signed-in account. La RPC n'est exécutable
  // que par le rôle serveur : un visiteur ne peut pas fabriquer de devis, ni lire celui d'un autre.
  const quoteSb = createAdminClient();
  const { data: quoteData, error: quoteError } = await quoteSb.rpc('av_get_quote', { p_id: quoteId, p_token: token });
  if (quoteError || !quoteData) return fail({ error: locale === 'fr' ? 'Devis introuvable.' : 'Quote not found.', code: 'quote_not_found' }, 404);
  const quoteMeta = quoteData as { status: string; expires_at: string };
  if (quoteMeta.status === 'converted') {
    return fail({ error: locale === 'fr' ? 'Ce devis a déjà été utilisé.' : 'This quote has already been used.', code: 'quote_used' }, 409);
  }
  if (quoteMeta.status !== 'active' || quoteIsExpired({ expires_at: quoteMeta.expires_at })) {
    return fail(
      {
        error: locale === 'fr' ? 'Le devis a expiré, les prix doivent être confirmés à nouveau.' : 'The quote has expired; prices must be confirmed again.',
        code: 'quote_expired',
      },
      409,
    );
  }
  const { quote: stored, problem } = await readStoredQuote(quoteId);
  if (!stored) {
    await logCheckoutEvent({ stage: problem === 'malformed' ? 'quote_malformed' : 'quote_missing', ok: false, quoteId, locale });
    if (problem === 'malformed') {
      return fail(
        {
          error: locale === 'fr'
            ? 'Le devis enregistré est incomplet. Recalculez le panier : rien n’a été débité.'
            : 'The stored quote is incomplete. Recalculate the cart: nothing was charged.',
          code: 'quote_malformed',
        },
        409,
      );
    }
    return fail({ error: locale === 'fr' ? 'Devis introuvable.' : 'Quote not found.' }, 404);
  }
  const payload = stored.payload;

  /* Le devis doit prouver qu'il vient de la boutique. Sans cette vérification, un devis écrit
     directement en base (RPC, erreur de droit, console) fixerait le montant débité. */
  const integrity = verifyQuotePayload(stored.payload);
  if (!integrity.ok && integrity.reason !== 'unkeyed') {
    await logCheckoutEvent({
      stage: 'quote_untrusted',
      ok: false,
      quoteId,
      locale,
      message: integrity.reason,
    });
    /* Signature présente mais fausse : c'est une tentative, l'exploitant doit le savoir.
       Une simple absence (devis antérieur au déploiement) demande juste de recalculer. */
    if (integrity.reason === 'invalid') {
      await alertAdmin({
        subject: 'Devis falsifié refusé au checkout',
        summary: 'Un devis dont la signature ne correspond pas a été présenté au paiement. Rien n’a été débité : le client a été invité à recalculer son panier.',
        fields: [['Devis', quoteId], ['Adresse', request.headers.get('x-forwarded-for') ?? 'inconnue']],
        action: 'Vérifier les traces checkout_events (stage quote_untrusted) et l’accès direct aux RPC de devis.',
        kind: 'checkout_integrity',
        severity: 'error',
        orderId: null,
      }).catch(() => undefined);
    }
    return fail(
      {
        error: locale === 'fr'
          ? 'Le prix n’a pas pu être confirmé. Recalculez le panier : rien n’a été débité.'
          : 'The price could not be confirmed. Recalculate the cart: nothing was charged.',
        code: 'quote_untrusted',
      },
      409,
    );
  }

  // Shipping destination must be supplied and match the quoted country.
  const hasPhysical = payload.lines.some((l) => l.physical);
  const shippingAddress = cleanAddress(body.shippingAddress);
  if (hasPhysical && !shippingAddress) {
    return fail({ error: locale === 'fr' ? 'Adresse de livraison incomplète.' : 'Shipping address is incomplete.', code: 'shipping_address_required' }, 400);
  }
  if (hasPhysical && payload.countryCode && shippingAddress && shippingAddress.country !== payload.countryCode) {
    return fail(
      {
        error: locale === 'fr' ? 'Le pays de livraison ne correspond pas au devis. Relancez le calcul.' : 'Shipping country does not match the quote. Recalculate the order.',
        code: 'country_mismatch',
      },
      409,
    );
  }
  const billingAddress = cleanAddress(body.billingAddress) ?? shippingAddress ?? null;

  /* Un domaine vendu doit porter les coordonnées de son titulaire : le registre les exige
     et refuse l'inscription sans elles. On les valide avec les règles de DomainNameAPI
     avant d'encaisser, pour ne jamais prendre un paiement qu'on ne peut pas livrer. */
  const hasDomainLines = payload.lines.some((line) => Boolean(line.customerInput));
  let registrant: Record<string, string> | null = null;
  if (hasDomainLines) {
    const raw = (body.registrant ?? {}) as Record<string, unknown>;
    const text = (key: string) => (typeof raw[key] === 'string' ? (raw[key] as string).trim().slice(0, 256) : '');
    const candidate = {
      fullName: text('fullName') || name,
      company: text('company'),
      email,
      address: text('address'),
      address2: text('address2'),
      city: text('city'),
      state: text('state'),
      postalCode: text('postalCode'),
      country: text('country').toUpperCase(),
      phoneCountryCode: text('phoneCountryCode').replace(/\D/g, ''),
      phone: text('phone').replace(/\D/g, ''),
    };
    const built = buildDnaContacts(candidate);
    if (!built.ok) {
      /* Le champ fautif est nommé en clair : `built.problem` est un jeton interne (`postalCode`,
         `phone`) et le client lisait « invalides (postalCode) » au milieu d'une phrase française. */
      const FIELD_NAMES: Record<string, { fr: string; en: string }> = {
        name: { fr: 'nom complet', en: 'full name' },
        email: { fr: 'adresse e-mail', en: 'e-mail address' },
        address: { fr: 'adresse postale', en: 'postal address' },
        city: { fr: 'ville', en: 'city' },
        state: { fr: 'région', en: 'state or region' },
        postalCode: { fr: 'code postal', en: 'postal code' },
        country: { fr: 'pays', en: 'country' },
        phone: { fr: 'téléphone', en: 'phone' },
      };
      const named = built.problem ? FIELD_NAMES[built.problem] : undefined;
      return fail(
        {
          error: locale === 'fr'
            ? `Coordonnées du titulaire incomplètes ou invalides${named ? ` : ${named.fr}` : ''}. Le registre exige un nom complet, une adresse postale, une ville, un code postal, un pays et un téléphone.`
            : `Domain holder details are incomplete or invalid${named ? `: ${named.en}` : ''}. The registry requires a full name, postal address, city, postal code, country and phone.`,
          code: 'registrant_invalid',
          field: built.problem,
        },
        400,
      );
    }
    registrant = candidate as unknown as Record<string, string>;

    /* L'extension vendue doit être celle du nom saisi : un `.store` payé au prix d'un `.com`
       serait soit refusé par le registre, soit livré à un autre tarif. */
    const tldOf = (value: string) => {
      const match = String(value).trim().toLowerCase().match(/\.([a-z0-9-]{2,24})$/);
      return match ? match[1] : '';
    };
    const mismatch = payload.lines.find(
      (line) => line.customerInput && line.variantName && tldOf(line.variantName) !== tldOf(line.customerInput),
    );
    if (mismatch) {
      return fail(
        {
          error: locale === 'fr'
            ? `L’extension choisie ne correspond pas à ${mismatch.customerInput}. Retirez la ligne du panier et reprenez la recherche : le prix dépend de l’extension.`
            : `The selected extension does not match ${mismatch.customerInput}. Remove the line and search again: the price depends on the extension.`,
          code: 'domain_variant_mismatch',
        },
        409,
      );
    }

    /* Dernière vérification avant l'encaissement : un nom déjà pris, invalide ou premium ne
       doit pas être payé au tarif de son extension. On ne bloque pas si le registre ne
       répond pas (`unknown`) : la passerelle gratuite dort parfois, et l'inscription reste
       confirmée par un humain avant tout débit. */
    const names = payload.lines.map((line) => line.customerInput).filter((value): value is string => Boolean(value));
    for (const name of names) {
      const check = await checkDomainAvailability(name);
      if (!check) break;
      if (check.status === 'taken' || check.status === 'invalid' || check.status === 'unsupported') {
        return fail(
          {
            error: locale === 'fr'
              ? `Le domaine ${name} n’est plus disponible. Retirez-le du panier et choisissez un autre nom.`
              : `${name} is no longer available. Remove it from the cart and pick another name.`,
            code: 'domain_unavailable',
            domain: name,
          },
          409,
        );
      }
      if (check.status === 'available' && check.premium) {
        return fail(
          {
            error: locale === 'fr'
              ? `${name} est un nom premium : le registre le facture bien au-delà du prix de l’extension. Il ne peut pas être payé à ce tarif, écrivez-nous pour un devis.`
              : `${name} is a premium name: the registry charges far more than the extension price. It cannot be sold at this price, contact us for a quote.`,
            code: 'domain_premium',
            domain: name,
          },
          409,
        );
      }
    }
  }

  /* Renouvellement : le domaine acheté ici sera renouvelé avec la carte du client, et
     seulement avec son accord écrit. Le mandat est enregistré avec la date et la version des
     textes ; sans lui, aucune carte n'est conservée pour un débit futur. */
  const renewalConsent = hasDomainLines && body.renewalConsent === true;
  if (hasDomainLines && body.renewalConsent !== true) {
    return fail(
      {
        error: locale === 'fr'
          ? "Autorisez le renouvellement de votre domaine pour continuer : sans cette autorisation, nous ne conservons pas votre moyen de paiement et votre domaine pourrait expirer."
          : 'Authorise the renewal of your domain to continue: without it we do not keep your payment method, and your domain could expire.',
        code: 'renewal_consent_required',
      },
      400,
    );
  }

  // Create the order in pending state; stock reservations happen atomically here.
  let order: { orderId: string; orderNumber: string };
  try {
    order = await createPendingOrder({
      quoteId,
      payload: payload as QuotePayload,
      customerEmail: email,
      customerName: name || shippingAddress?.full_name || null,
      locale,
      shippingAddress: hasPhysical ? shippingAddress : null,
      billingAddress,
      metadata: {
        ...(registrant ? { registrant, registrant_kind: 'domain' } : {}),
        stripe_mode: stripeConfigured ? 'live_or_test' : 'unconfigured',
        terms_accepted_at: new Date().toISOString(),
        immediate_digital_delivery_consent: hasPhysical ? undefined : true,
        terms_version: LEGAL_VERSION,
        renewal_consent: renewalConsent || undefined,
        renewal_consent_at: renewalConsent ? new Date().toISOString() : undefined,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not create order';
    if (message.startsWith('insufficient_stock')) {
      return fail(
        { error: locale === 'fr' ? 'Stock insuffisant pour un article de votre panier.' : 'Insufficient stock for an item in your cart.', code: 'insufficient_stock' },
        409,
      );
    }
    console.error('Order creation failed', message);
    await logCheckoutEvent({ stage: 'order_create', ok: false, quoteId, locale, message });
    return fail({ error: locale === 'fr' ? 'Impossible de créer la commande.' : 'Could not create the order.' }, 500);
  }

  if (!stripeConfigured) {
    await logCheckoutEvent({ stage: 'stripe_config', ok: false, quoteId, orderId: order.orderId, locale, message: 'STRIPE_SECRET_KEY or APP_URL is missing' });
    await cancelPendingOrder(order.orderId, 'payment provider not configured', locale);
    return fail(
      {
        error: locale === 'fr'
          ? 'Le paiement en ligne n’est pas encore configuré. Votre commande n’a pas été débitée.'
          : 'Online payment is not configured yet. You have not been charged.',
        code: 'payment_not_configured',
      },
      503,
    );
  }

  try {
    const origin = request.headers.get('origin');
    if (origin && !allowedOrigins.includes(origin)) {
      await cancelPendingOrder(order.orderId, 'origin rejected', locale);
      await logCheckoutEvent({
        stage: 'origin_rejected',
        ok: false,
        quoteId,
        orderId: order.orderId,
        locale,
        message: `origin ${origin} not in ${allowedOrigins.join(', ')}`,
      });
      return fail({ error: 'Origin not allowed.', code: 'origin_not_allowed' }, 403);
    }
    /* Send the buyer back to the host they actually used (custom domain included). */
    const siteOrigin = origin && allowedOrigins.includes(origin) ? origin : (expectedOrigin ?? allowedOrigins[0]);

    /* The SDK waits 80 s by default: longer than the serverless budget, which used
       to kill the function mid-call and hand an HTML error page to the buyer.
       A 20 s timeout + one retry turns a hung provider into a clean 502. */
    const stripe = new Stripe(stripeKey as string, { timeout: 20_000, maxNetworkRetries: 1 });
    await logCheckoutEvent({ stage: 'stripe_start', ok: true, quoteId, orderId: order.orderId, locale });
    const displayCurrency = payload.currency;
    const baseCurrency = payload.baseCurrency;
    const appliedRate = payload.appliedRate;

    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = payload.lines.map((line) => {
      const converted = toDisplayMinor(line.lineTotalMinor, baseCurrency, displayCurrency, appliedRate);
      const qtyLabel = line.quantity === 1 ? '' : ` × ${line.quantity}${line.variantName ? ` (${line.variantName})` : ''}`;
      return {
        quantity: 1,
        price_data: {
          currency: displayCurrency.toLowerCase(),
          unit_amount: Math.max(1, converted),
          product_data: {
            name: `${line.title}${line.customerInput ? `, ${line.customerInput}` : ''}${qtyLabel}`.slice(0, 250),
            metadata: { line_key: line.key, product_id: line.productId, type: line.type },
          },
        },
      };
    });

    const displayShipping = payload.display.shippingMinor;
    const physicalGroups = payload.shippingGroups.filter((g) => g.type === 'physical');
    const deliveryMin = physicalGroups.reduce((max, g) => Math.max(max, g.minDays ?? 0), 0);
    const deliveryMax = physicalGroups.reduce((max, g) => Math.max(max, g.maxDays ?? 0), 0);
    const shippingOption =
      physicalGroups.length > 0
        ? [
            {
              shipping_rate_data: {
                type: 'fixed_amount' as const,
                fixed_amount: { amount: displayShipping, currency: displayCurrency.toLowerCase() },
                display_name: payload.countryCode ? `Delivery · ${payload.countryCode}` : 'Delivery',
                ...(deliveryMin > 0
                  ? { delivery_estimate: { minimum: { unit: 'business_day' as const, value: Math.max(1, deliveryMin) }, maximum: { unit: 'business_day' as const, value: Math.max(1, deliveryMax) } } }
                  : {}),
              },
            },
          ]
        : undefined;

    /* The buyer must be charged exactly the total the quote displayed. Line
       conversions are rounded per line, so absorb any minor drift instead of
       silently charging a different amount; a real drift aborts the attempt. */
    const lineSum = payload.lines.reduce(
      (sum, line) => sum + toDisplayMinor(line.lineTotalMinor, baseCurrency, displayCurrency, appliedRate),
      0,
    );
    const quotedTotal = payload.display.totalMinor;
    const countedTotal = lineSum + (physicalGroups.length > 0 ? displayShipping : 0) - payload.display.discountMinor;
    const drift = quotedTotal - countedTotal;
    /* Le devis arrondit le sous-total global (« arrondi au ,99 »), pas chaque ligne : l'écart
       légitime peut atteindre une unité de la devise affichée. Au-delà, le panier a réellement
       changé depuis le devis et il faut le recalculer. */
    const tolerance = Math.max(10, 10 ** currencyExponent(displayCurrency));
    /* Écart positif : le devis affichait un peu plus (arrondi) — on l'ajoute pour que le client
       paie exactement ce qu'il a vu. Écart négatif : on facturerait plus que l'affiché, on
       s'arrête. */
    if (drift < 0 || drift > tolerance) {
      await cancelPendingOrder(order.orderId, 'quote total mismatch', locale);
      await logCheckoutEvent({
        stage: 'total_mismatch',
        ok: false,
        quoteId,
        orderId: order.orderId,
        locale,
        message: `quoted ${quotedTotal} vs computed ${countedTotal} (${displayCurrency})`,
      });
      return fail(
        {
          error: locale === 'fr'
            ? 'Le total du panier a changé. Recalculez le panier : rien n’a été débité.'
            : 'The cart total changed. Recalculate the cart: nothing was charged.',
          code: 'total_mismatch',
        },
        409,
      );
    }
    if (drift > 0) {
      lineItems.push({
        quantity: 1,
        price_data: {
          currency: displayCurrency.toLowerCase(),
          unit_amount: drift,
          product_data: { name: locale === 'fr' ? 'Ajustement d’arrondi' : 'Rounding adjustment' },
        },
      });
    }
    const discountAmount = payload.display.discountMinor + Math.max(0, -drift);

    let discounts: Stripe.Checkout.SessionCreateParams.Discount[] | undefined;
    if (discountAmount > 0) {
      const coupon = await stripe.coupons.create(
        {
          amount_off: discountAmount,
          currency: displayCurrency.toLowerCase(),
          duration: 'once',
          name: payload.appliedCoupon?.code ? `Coupon ${payload.appliedCoupon.code}` : 'Discount',
          metadata: { order_id: order.orderId },
        },
        { idempotencyKey: createIdempotencyKey(`coupon_${order.orderId}`) },
      );
      discounts = [{ coupon: coupon.id }];
    }

    const taxEnabled = process.env.STRIPE_TAX_ENABLED === 'true';
    const clientKey = request.headers.get('x-checkout-idempotency-key');
    const idempotencyKey =
      clientKey && /^[0-9a-f-]{36}$/i.test(clientKey) ? `checkout_${clientKey}` : createIdempotencyKey(`checkout_${order.orderId}`);

    /* Un compte de facturation par e-mail : c'est lui qui portera la carte utilisée pour le
       renouvellement. S'il ne peut pas être créé, la vente continue sans carte enregistrée —
       on ne bloque jamais un paiement pour une fonction de confort. */
    const billing = hasDomainLines ? await ensureBillingAccount(email, { stripe }) : null;

    const session = await stripe.checkout.sessions.create(
      {
        mode: 'payment',
        ...(billing ? { customer: billing.stripe_customer_id, customer_update: { address: 'auto' as const, name: 'auto' as const } } : { customer_email: email }),
        line_items: lineItems,
        discounts,
        automatic_tax: taxEnabled ? { enabled: true } : undefined,
        shipping_options: shippingOption,
        ...(hasPhysical
          ? {
              shipping_address_collection: {
                allowed_countries: [shippingAddress!.country as Stripe.Checkout.SessionCreateParams.ShippingAddressCollection.AllowedCountry],
              },
            }
          : {}),
        billing_address_collection: 'required',
        success_url: `${siteOrigin}/order/${order.orderNumber}?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${siteOrigin}/checkout?cancelled=1&order=${encodeURIComponent(order.orderNumber)}`,
        metadata: {
          order_id: order.orderId,
          order_number: order.orderNumber,
          base_currency: baseCurrency,
          display_currency: displayCurrency,
          applied_rate: appliedRate.toPrecision(12),
          quote_id: quoteId,
          renewal_consent: renewalConsent ? '1' : '0',
          renewal_consent_version: LEGAL_VERSION,
        },
        payment_intent_data: {
          metadata: { order_id: order.orderId, order_number: order.orderNumber },
          /* La carte est conservée pour un débit hors session : c'est la base du
             renouvellement, et Stripe l'exige pour pouvoir la redébiter plus tard. */
          ...(renewalConsent ? { setup_future_usage: 'off_session' as const } : {}),
        },
      },
      { idempotencyKey },
    );

    await attachStripeSession(order.orderId, session.id);
    await logCheckoutEvent({ stage: 'session_created', ok: true, quoteId, orderId: order.orderId, locale, detail: { session_id: session.id } });
    return attachCartCookie(
      NextResponse.json({ url: session.url, orderNumber: order.orderNumber, orderId: order.orderId }),
      token,
      fresh,
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error('Checkout session creation failed', detail);
    await logCheckoutEvent({ stage: 'session_create', ok: false, quoteId, orderId: order.orderId, locale, message: detail });
    /* Le client, lui, ne voit qu'une phrase : « Le paiement sécurisé n'a pas pu démarrer ». Sans
       cette alerte, l'échec restait invisible côté boutique — c'est exactement ce qui s'est
       produit le 21 décembre (client Stripe de test conservé après la bascule en live). */
    await alertAdmin({
      subject: `Paiement impossible, ${order.orderNumber}`,
      summary: 'La session de paiement Stripe n’a pas pu être créée : le client a vu « Le paiement sécurisé n’a pas pu démarrer ». Aucun montant n’a été prélevé.',
      fields: [
        ['Commande', order.orderNumber],
        ['Client', email],
        ['Erreur Stripe', detail],
      ],
      action: 'Corriger la cause (souvent un client Stripe ou une carte de l’autre mode, test ↔ live), puis demander au client de réessayer.',
      kind: 'checkout_failure',
      severity: 'error',
      orderId: order.orderId,
    }).catch(() => undefined);
    await cancelPendingOrder(order.orderId, 'checkout session creation failed', locale).catch(() => undefined);
    return fail({ error: locale === 'fr' ? 'Le paiement sécurisé n’a pas pu démarrer. Réessayez.' : 'Secure checkout could not be started. Please try again.' }, 502);
  }
}
