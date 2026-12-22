import type Stripe from 'stripe';
import { createAdminClient } from '../supabase/admin';
import { isDigitalType, isPhysicalType, type ProductType } from './types';
import { ensureDownloadGrants, downloadUrl } from './downloads';

export interface QuoteLine {
  key: string;
  productId: string;
  variantId: string | null;
  slug: string;
  sku: string | null;
  title: string;
  variantName: string | null;
  type: ProductType;
  image: string | null;
  categoryId: string | null;
  quantity: number;
  unitLabel: string;
  listUnitPriceMinor: number;
  effectiveUnitPriceMinor: number;
  lineTotalMinor: number;
  savedMinor: number;
  tierApplied: boolean;
  physical: boolean;
  supplierId: string | null;
  currency: string;
  /** Buyer-supplied value carried from the cart line (domain name for a service). */
  customerInput?: string | null;
}

export interface QuotePayload {
  lines: QuoteLine[];
  shippingGroups: Array<{
    key: string;
    type: 'digital' | 'service' | 'physical';
    supplierId: string | null;
    supplierName: string | null;
    lineKeys: string[];
    subtotalMinor: number;
    shippingMinor: number;
    freeShipping: boolean;
    minDays: number | null;
    maxDays: number | null;
    destinationCountry: string | null;
  }>;
  subtotalMinor: number;
  discountMinor: number;
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
  display: {
    subtotalMinor: number;
    discountMinor: number;
    shippingMinor: number;
    taxMinor: number;
    totalMinor: number;
  };
  appliedCoupon: { code: string; kind: string; label: string } | null;
  couponCode: string | null;
  fxRate: number;
  appliedRate: number;
  fxSource: string;
  fxRateAt: string | null;
  fxMarginPercent: number;
  countryCode: string | null;
  currency: string;
  baseCurrency: string;
  taxMode: string;
  /** Carrier the buyer chose, with the price it was quoted at and whether it can be automated. */
  shipping?: {
    method: 'supplier' | 'express';
    carrier: string | null;
    priceMinor: number;
    minDays: number | null;
    maxDays: number | null;
    auto: boolean;
    note: string | null;
  } | null;
}

export interface StoredQuote {
  id: string;
  status: 'active' | 'converted' | 'expired' | 'void';
  expires_at: string;
  base_currency: string;
  display_currency: string;
  fx_rate: number | string;
  applied_rate: number | string;
  country_code: string | null;
  subtotal_minor: number | string;
  discount_minor: number | string;
  shipping_minor: number | string;
  tax_minor: number | string;
  total_minor: number | string;
  display_subtotal_minor: number | string;
  display_discount_minor: number | string;
  display_shipping_minor: number | string;
  display_tax_minor: number | string;
  display_total_minor: number | string;
  coupon_code: string | null;
  payload: QuotePayload;
  user_id?: string | null;
  cart_id?: string | null;
}

export interface OrderAddress {
  full_name?: string;
  line1?: string;
  line2?: string | null;
  city?: string;
  region?: string | null;
  postal_code?: string | null;
  country?: string;
  phone?: string | null;
  company?: string | null;
}

export interface CreateOrderInput {
  quoteId: string | null;
  payload: QuotePayload;
  customerEmail: string;
  customerName?: string | null;
  customerId?: string | null;
  locale: 'fr' | 'en';
  shippingAddress: OrderAddress | null;
  billingAddress: OrderAddress | null;
  metadata?: Record<string, unknown>;
}

/**
 * `av_create_quote` stores the priced payload nested under its own `payload`
 * key (`payload.payload.lines`), while older rows stored it flat. Reading the
 * nested shape as if it were flat made every checkout crash before the order
 * was created — accept both shapes and report an unusable quote explicitly.
 */
export function unwrapQuotePayload(raw: unknown): QuotePayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const outer = raw as Record<string, unknown>;
  const inner = outer.payload && typeof outer.payload === 'object' ? (outer.payload as Record<string, unknown>) : outer;
  const lines = inner.lines;
  if (!Array.isArray(lines) || lines.length === 0) return null;
  return inner as unknown as QuotePayload;
}

export type StoredQuoteProblem = 'missing' | 'malformed';

/** Reads a quote and its priced payload, saying precisely why it is unusable. */
export async function readStoredQuote(
  id: string,
): Promise<{ quote: StoredQuote | null; problem: StoredQuoteProblem | null }> {
  const sb = createAdminClient();
  const { data, error } = await sb.from('price_quotes').select('*').eq('id', id).maybeSingle();
  if (error) return { quote: null, problem: 'missing' };
  if (!data) return { quote: null, problem: 'missing' };
  const payload = unwrapQuotePayload((data as { payload?: unknown }).payload);
  if (!payload) return { quote: null, problem: 'malformed' };
  return { quote: { ...(data as unknown as StoredQuote), payload }, problem: null };
}

export async function getStoredQuote(id: string): Promise<StoredQuote | null> {
  const { quote } = await readStoredQuote(id);
  return quote;
}

export function quoteIsExpired(quote: Pick<StoredQuote, 'expires_at'>): boolean {
  return new Date(quote.expires_at).getTime() <= Date.now();
}

/** Creates a pending order with immutable line snapshots and reserves inventory. */
export async function createPendingOrder(input: CreateOrderInput): Promise<{ orderId: string; orderNumber: string }> {
  const sb = createAdminClient();
  const payload = input.payload;
  const { data: numberData, error: numberError } = await sb.rpc('next_order_number');
  if (numberError || !numberData) throw new Error('Could not allocate order number');
  const orderNumber = String(numberData);

  const { data: order, error: orderError } = await sb
    .from('orders')
    .insert({
      order_number: orderNumber,
      customer_id: input.customerId ?? null,
      customer_email: input.customerEmail,
      status: 'pending',
      payment_status: 'pending',
      fulfillment_status: 'unfulfilled',
      base_currency: payload.baseCurrency,
      display_currency: payload.currency,
      subtotal_minor: payload.subtotalMinor,
      discount_minor: payload.discountMinor,
      shipping_total_minor: payload.shippingMinor,
      tax_minor: payload.taxMinor,
      total_minor: payload.totalMinor,
      display_total_minor: payload.display.totalMinor,
      fx_rate: payload.fxRate,
      fx_rate_at: payload.fxRateAt ? new Date(payload.fxRateAt).toISOString() : new Date().toISOString(),
      shipping_country: payload.countryCode ?? input.shippingAddress?.country ?? null,
      shipping_address: input.shippingAddress ?? null,
      billing_address: input.billingAddress ?? input.shippingAddress ?? null,
      locale: input.locale,
      metadata: {
        ...(input.metadata ?? {}),
        quote_id: input.quoteId,
        fx_source: payload.fxSource,
        applied_rate: payload.appliedRate,
        fx_margin_percent: payload.fxMarginPercent,
        coupon_code: payload.couponCode,
        shipping_groups: payload.shippingGroups,
        /* The carrier choice drives fulfilment: supplier carriers may be booked automatically,
           express ones are always a manual, third-party shipment. */
        shipping_method: payload.shipping?.method ?? null,
        shipping_carrier: payload.shipping?.carrier ?? null,
        shipping_auto: payload.shipping?.auto ?? false,
        shipping_note: payload.shipping?.note ?? null,
        shipping_eta: payload.shipping
          ? { min_days: payload.shipping.minDays, max_days: payload.shipping.maxDays }
          : null,
        customer_name: input.customerName ?? null,
      },
    })
    .select('id, order_number')
    .single();
  if (orderError || !order) throw new Error(`Could not create order: ${orderError?.message ?? 'unknown'}`);

  const items = payload.lines.map((line) => ({
    order_id: order.id,
    product_id: line.productId,
    line_key: line.key,
    sku: line.sku,
    product_type: line.type,
    variant_id: line.variantId,
    variant_name: line.variantName,
    title_snapshot: line.title,
    unit_price_minor: line.effectiveUnitPriceMinor,
    list_price_minor: line.listUnitPriceMinor,
    quantity: Math.max(1, Math.round(line.quantity)),
    discount_minor: Math.max(0, line.savedMinor),
    line_total_minor: line.lineTotalMinor,
    currency: line.currency,
    customer_input: line.customerInput ?? null,
    supplier_order_ref: null,
    snapshot: {
      slug: line.slug,
      type: line.type,
      image: line.image,
      quantity: line.quantity,
      unit_label: line.unitLabel,
      variant_name: line.variantName,
      tier_applied: line.tierApplied,
      effective_unit_price_minor: line.effectiveUnitPriceMinor,
      line_total_minor: line.lineTotalMinor,
      supplier_id: line.supplierId,
      /* Le type ne suffit plus : un lot d'articles physiques doit lui aussi partir en préparation. */
      requires_shipping: line.physical === true,
      customer_input: line.customerInput ?? null,
    },
  }));
  const { error: itemsError } = await sb.from('order_items').insert(items);
  if (itemsError) {
    await sb.from('orders').delete().eq('id', order.id);
    throw new Error(`Could not create order items: ${itemsError.message}`);
  }

  // Reserve tracked inventory atomically; oversell attempts fail the whole order.
  const trackedProductIds = payload.lines.filter((l) => !isDigitalType(l.type) || l.type === 'bundle').map((l) => l.productId);
  if (trackedProductIds.length) {
    /* supabase-js resolves with { error } instead of throwing, so the rejection
       has to be read explicitly, otherwise an oversold cart silently created an
       order with no stock reservation at all. */
    const { error: reserveError } = await sb.rpc('av_reserve_inventory', {
      p_order: order.id,
      p_items: payload.lines.map((l) => ({ product_id: l.productId, quantity: l.quantity })),
    });
    if (reserveError) {
      await sb.from('orders').delete().eq('id', order.id);
      throw new Error(reserveError.message || 'insufficient_stock');
    }
  }

  await sb.from('order_events').insert([
    {
      order_id: order.id,
      type: 'created',
      message: input.locale === 'fr' ? 'Commande créée, en attente du paiement.' : 'Order created, awaiting payment.',
      metadata: { quote_id: input.quoteId, total_minor: payload.totalMinor, currency: payload.currency },
    },
    {
      order_id: order.id,
      type: 'checkout_consent',
      message: input.locale === 'fr'
        ? 'Conditions de vente acceptées ; consentement à la livraison immédiate des contenus numériques enregistré.'
        : 'Terms of sale accepted; consent to immediate delivery of digital content recorded.',
      metadata: {
        terms_accepted_at: input.metadata?.terms_accepted_at ?? new Date().toISOString(),
        immediate_digital_delivery_consent: input.metadata?.immediate_digital_delivery_consent === true,
        terms_version: input.metadata?.terms_version ?? null,
      },
    },
  ]);

  if (input.quoteId) {
    await sb.from('price_quotes').update({ status: 'converted' }).eq('id', input.quoteId).eq('status', 'active');
  }

  return { orderId: order.id, orderNumber: order.order_number };
}

export async function attachStripeSession(orderId: string, sessionId: string): Promise<void> {
  const sb = createAdminClient();
  await sb.from('orders').update({ stripe_session_id: sessionId, updated_at: new Date().toISOString() }).eq('id', orderId);
}

/** Cancels a pending order (payment failure or expiry) and releases its stock reservations. */
export async function cancelPendingOrder(orderId: string, reason: string, locale: 'fr' | 'en' = 'en'): Promise<void> {
  const sb = createAdminClient();
  const { data: order } = await sb.from('orders').select('id, status, payment_status').eq('id', orderId).maybeSingle();
  if (!order || order.payment_status === 'paid') return;
  await sb.rpc('av_release_order_stock', { p_order: orderId });
  await sb
    .from('orders')
    .update({ status: 'cancelled', payment_status: 'failed', updated_at: new Date().toISOString() })
    .eq('id', orderId)
    .neq('payment_status', 'paid');
  await sb.from('order_events').insert({
    order_id: orderId,
    type: 'cancelled',
    message: locale === 'fr' ? `Commande annulée : ${reason}` : `Order cancelled: ${reason}`,
  });
}

/**
 * Enregistre une **tentative** de paiement refusée, sans toucher à la commande ni au stock.
 *
 * `payment_intent.payment_failed` décrit un essai, pas la fin du parcours : le client peut
 * réessayer avec une autre carte dans la même session Checkout. Annuler la commande et libérer
 * le stock à cet instant laissait la porte ouverte à une réussite ultérieure sur une commande
 * déjà annulée — et à une vente sans stock. Seuls les événements terminaux (`checkout.session.
 * expired`, `async_payment_failed`) annulent.
 */
export async function recordPaymentAttemptFailure(
  orderId: string,
  details: { code?: string | null; message?: string | null; paymentIntentId?: string | null },
): Promise<{ recorded: boolean; alreadyPaid: boolean }> {
  const sb = createAdminClient();
  const { data: order } = await sb
    .from('orders')
    .select('id, status, payment_status')
    .eq('id', orderId)
    .maybeSingle();
  if (!order) return { recorded: false, alreadyPaid: false };
  if (order.payment_status === 'paid') return { recorded: false, alreadyPaid: true };

  await sb.from('order_events').insert({
    order_id: orderId,
    type: 'payment_attempt_failed',
    message: `Tentative de paiement refusée : ${details.code ?? 'sans code'}${details.message ? ` — ${details.message.slice(0, 200)}` : ''}`,
    metadata: {
      code: details.code ?? null,
      payment_intent_id: details.paymentIntentId ?? null,
    },
  });
  return { recorded: true, alreadyPaid: false };
}

export interface PaidSessionDetails {
  sessionId: string;
  paymentIntentId: string | null;
  amountTotalMinor: number | null;
  currency: string | null;
  taxMinor: number | null;
  stripeCustomerId?: string | null;
  billingAddress?: OrderAddress | null;
  shippingAddress?: OrderAddress | null;
  stripeEventId?: string | null;
  stripeEventType?: string | null;
}

/**
 * Compare le montant et la devise encaissés à ceux de la commande.
 *
 * Bloque si la devise diffère, ou si le montant diffère de plus de deux unités mineures (tolérance
 * d'arrondi de conversion). Consigne l'incident et alerte l'exploitant : une commande payée d'un
 * montant inattendu ne doit être ni livrée automatiquement, ni silencieusement.
 */
async function verifyPaidAmount(
  sb: ReturnType<typeof createAdminClient>,
  orderId: string,
  details: PaidSessionDetails,
): Promise<{ blocked: boolean }> {
  const collected = details.amountTotalMinor;
  if (collected === null || collected === undefined || collected <= 0) return { blocked: false };

  const { data: order } = await sb
    .from('orders')
    .select('id, order_number, display_total_minor, total_minor, base_currency, display_currency')
    .eq('id', orderId)
    .maybeSingle();
  if (!order) return { blocked: false };

  const expected = Number(order.display_total_minor ?? order.total_minor ?? 0);
  if (!Number.isFinite(expected) || expected <= 0) return { blocked: false };

  const expectedCurrency = String(order.display_currency || order.base_currency || 'EUR').toUpperCase();
  const collectedCurrency = String(details.currency || '').toUpperCase();
  const taxedMinor = Math.max(0, Number(details.taxMinor ?? 0));
  const difference = Math.abs(collected - expected);

  const currencyMismatch = Boolean(collectedCurrency) && collectedCurrency !== expectedCurrency;
  /* Soit la taxe n'est pas ajoutée (montant = total), soit Stripe l'ajoute par-dessus. */
  const amountMismatch = difference > 2 && Math.abs(collected - (expected + taxedMinor)) > 2;

  if (currencyMismatch || amountMismatch) {
    await sb.from('order_events').insert({
      order_id: orderId,
      type: 'payment_amount_mismatch',
      message: `Paiement incohérent avec la commande : encaissé ${collected} ${collectedCurrency || '—'}, attendu ${expected} ${expectedCurrency}.`,
      metadata: {
        collected_minor: collected,
        collected_currency: collectedCurrency || null,
        expected_minor: expected,
        expected_currency: expectedCurrency,
        tax_minor: taxedMinor,
        session_id: details.sessionId ?? null,
        event_id: details.stripeEventId ?? null,
      },
    });
    const { alertAdmin } = await import('../notify/alerts');
    await alertAdmin({
      subject: `Montant encaissé incohérent, commande ${order.order_number ?? orderId}`,
      summary: 'Le montant ou la devise encaissés ne correspondent pas à la commande. Rien n’a été livré automatiquement et la commande n’est pas marquée payée.',
      fields: [
        ['Commande', String(order.order_number ?? orderId)],
        ['Encaissé', `${collected} ${collectedCurrency || '—'}`],
        ['Attendu', `${expected} ${expectedCurrency}`],
        ['Session Stripe', details.sessionId ?? '—'],
      ],
      action: 'Vérifier la session Stripe, puis décider d’un remboursement ou d’une validation manuelle depuis Admin › Commandes.',
      kind: 'fulfilment',
      severity: 'error',
      orderId,
    }).catch(() => undefined);
    return { blocked: true };
  }

  if (difference > 0) {
    await sb.from('order_events').insert({
      order_id: orderId,
      type: 'payment_amount_rounding',
      message: `Écart de ${difference} unité(s) mineure(s) entre le montant encaissé et la commande (arrondi de conversion).`,
      metadata: { collected_minor: collected, expected_minor: expected, tax_minor: taxedMinor },
    });
  }

  return { blocked: false };
}

/** Un événement de ce type existe-t-il déjà pour la commande ? Sert à ne pas renvoyer un e-mail. */
async function hasOrderEvent(
  sb: ReturnType<typeof createAdminClient>,
  orderId: string,
  types: string[],
): Promise<boolean> {
  const { count } = await sb
    .from('order_events')
    .select('id', { count: 'exact', head: true })
    .eq('order_id', orderId)
    .in('type', types);
  return (count ?? 0) > 0;
}

/**
 * Marque une commande payée, puis exécute ses effets secondaires (stock, liens de
 * téléchargement, tâches fournisseur, coupon, paiement, e-mails).
 *
 * La transition elle-même est **réclamée atomiquement** en base (`av_claim_order_payment`) :
 * le webhook et la page de confirmation peuvent constater le même paiement au même instant,
 * un seul des deux obtient la commande. Un test `payment_status` en JavaScript suivi d'une
 * écriture plus loin ne protégeait rien — les deux appels lisaient « non payé ».
 *
 * `repair` sert à reprendre une commande dont la livraison s'est interrompue : les effets
 * secondaires sont tous idempotents (stock, liens, tâches, coupon, ligne de paiement, e-mails
 * déjà journalisés), donc les rejouer est sans danger.
 */
export async function markOrderPaid(
  orderId: string,
  details: PaidSessionDetails,
  options: { repair?: boolean } = {},
): Promise<{ alreadyPaid: boolean; amountMismatch?: boolean }> {
  const sb = createAdminClient();

  /* Le montant encaissé doit correspondre à la commande **avant** de la déclarer payée.
     Sans ce contrôle, une session Stripe créée sur un autre panier (ou un montant modifié côté
     Stripe) livrait la commande pour un montant qui n'a rien à voir. La taxe automatique de
     Stripe s'ajoute au total : les deux formes sont acceptées. Une différence de quelques
     centimes (arrondi de conversion) n'est pas bloquante mais doit être journalisée. */
  const amountCheck = await verifyPaidAmount(sb, orderId, details);
  if (amountCheck.blocked) {
    return { alreadyPaid: false, amountMismatch: true };
  }

  if (!options.repair) {
    const { data: claim, error: claimError } = await sb.rpc('av_claim_order_payment', {
      p_order: orderId,
      p_session: details.sessionId ?? null,
      p_payment_intent: details.paymentIntentId ?? null,
    });
    if (claimError) throw new Error(`Could not claim paid order: ${claimError.message}`);
    if ((claim as { claimed?: boolean } | null)?.claimed !== true) {
      return { alreadyPaid: true };
    }
  }

  const { data: order, error } = await sb.from('orders').select('*').eq('id', orderId).maybeSingle();
  if (error || !order) throw new Error('Order not found');

  const now = new Date().toISOString();
  const metadata = (order.metadata ?? {}) as Record<string, unknown>;
  const events: Array<{ type: string; message: string; metadata?: Record<string, unknown> }> = [];

  // Tax from Stripe automatic tax is recorded in accounting currency when supplied.
  let taxBaseMinor = Number(order.tax_minor ?? 0);
  const taxDetails: Record<string, unknown> = { ...(order.tax_details ?? {}) };
  if (details.taxMinor !== null && details.taxMinor !== undefined && details.taxMinor > 0) {
    const fxRate = Number(order.fx_rate ?? 1) || 1;
    const { currencyExponent } = await import('../money');
    const displayCurrency = String(order.display_currency || order.base_currency).toUpperCase();
    const baseCurrency = String(order.base_currency).toUpperCase();
    const conversion = fxRate * 10 ** (currencyExponent(displayCurrency) - currencyExponent(baseCurrency));
    taxBaseMinor = conversion > 0 ? Math.round(details.taxMinor / conversion) : 0;
    taxDetails.stripe_tax_display_minor = details.taxMinor;
    taxDetails.tax_currency = details.currency ?? displayCurrency;
  }

  /* Consommation du stock. Cette RPC peut échouer (verrou, contrainte, base indisponible) et
     supabase-js renvoie alors `error` sans lever : continuer revenait à marquer la commande
     payée et à livrer sans savoir si les réservations avaient été consommées. On s'arrête ici,
     on trace, on alerte — et la reprise (page de confirmation, webhook suivant, cron) reprendra,
     puisque la livraison n'est pas marquée terminée. */
  const { error: stockError } = await sb.rpc('av_commit_order_stock', { p_order: orderId });
  if (stockError) {
    console.error('Stock commit failed', orderId, stockError.message);
    await sb.from('order_events').insert({
      order_id: orderId,
      type: 'stock_commit_failed',
      message: `Consommation du stock refusée par la base : ${stockError.message}`,
      metadata: { error: stockError.message },
    });
    const { alertAdmin } = await import('../notify/alerts');
    await alertAdmin({
      subject: 'Stock non consommé sur une commande payée',
      summary: 'Le paiement est enregistré mais la consommation du stock a échoué. La livraison est suspendue et sera reprise ; rien n’est perdu.',
      fields: [['Commande', orderId], ['Erreur', stockError.message]],
      action: 'Vérifier les réservations de cette commande, puis Admin › Commandes (relancer la livraison).',
      kind: 'fulfilment',
      severity: 'error',
      orderId,
    }).catch(() => undefined);
    throw new Error(`Stock commit failed: ${stockError.message}`);
  }

  const { data: items } = await sb
    .from('order_items')
    .select('id, product_id, line_key, sku, product_type, variant_id, variant_name, title_snapshot, quantity, unit_price_minor, line_total_minor, currency, snapshot')
    .eq('order_id', orderId);

  const orderItems = (items ?? []) as Array<{
    id: string; product_id: string | null; line_key: string | null; sku: string | null; product_type: ProductType | null;
    variant_id: string | null; variant_name: string | null; title_snapshot: string; quantity: number;
    unit_price_minor: number | string; line_total_minor: number | string | null; currency: string | null;
    snapshot: Record<string, unknown> | null;
  }>;

  // Digital delivery: grants for published files of digital products.
  type DownloadLink = { token: string; title: string; expiresAt: string | null; maxDownloads: number | null; remaining: number | null };
  const downloadLinks: DownloadLink[] = [];
  /* Digital delivery: one grant per purchased line and file, created idempotently. The grant id
     is the capability the buyer downloads with, and it is what the e-mail carries. */
  const digitalItems = orderItems.filter((item) => item.product_type && isDigitalType(item.product_type));
  const delivery = digitalItems.length ? await ensureDownloadGrants(orderId) : null;
  if (delivery) {
    for (const grant of delivery.grants) {
      if (grant.revokedAt) continue;
      downloadLinks.push({
        token: grant.token,
        title: grant.title,
        expiresAt: grant.expiresAt,
        maxDownloads: grant.maxDownloads,
        remaining: grant.maxDownloads === null ? null : Math.max(0, grant.maxDownloads - grant.downloadCount),
      });
    }
    if (delivery.grants.length) {
      events.push({ type: 'digital_delivered', message: `Digital access prepared for ${delivery.grants.length} file(s).` });
    } else {
      events.push({ type: 'digital_pending', message: 'Digital files are not attached yet; deliver manually.' });
    }
  }

  // Physical dropshipping: one fulfilment job per supplier, idempotent via unique(order_id, supplier_id).
  const physicalItems = orderItems.filter((item) => item.snapshot?.requires_shipping === true
    || (item.product_type ? isPhysicalType(item.product_type) : false));
  const bySupplier = new Map<string, Array<Record<string, unknown>>>();
  for (const item of physicalItems) {
    const supplierId = typeof item.snapshot?.supplier_id === 'string' ? item.snapshot.supplier_id : null;
    if (!supplierId) {
      events.push({ type: 'fulfillment_missing_supplier', message: `Item ${item.title_snapshot} has no supplier assigned.` });
      continue;
    }
    const list = bySupplier.get(supplierId) ?? [];
    list.push({
      product_id: item.product_id,
      line_key: item.line_key,
      sku: item.sku,
      title: item.title_snapshot,
      quantity: item.quantity,
      unit_price_minor: Number(item.unit_price_minor ?? 0),
      variant_name: item.variant_name,
    });
    bySupplier.set(supplierId, list);
  }
  if (bySupplier.size) {
    const jobs = Array.from(bySupplier.entries()).map(([supplierId, snapshot]) => ({
      order_id: orderId,
      supplier_id: supplierId,
      status: 'pending',
      items_snapshot: snapshot,
    }));
    const { error: jobsError } = await sb.from('fulfillment_jobs').upsert(jobs, { onConflict: 'order_id,supplier_id', ignoreDuplicates: true });
    if (jobsError) console.error('Fulfilment job creation failed', jobsError.message);
    events.push({ type: 'fulfillment_queued', message: `Supplier fulfilment queued for ${bySupplier.size} supplier(s).` });
  }

  /* Coupon : la place est décidée et écrite dans la même transaction, sous verrou du coupon
     (`av_redeem_coupon`). Avant, on insérait la ligne après coup sans contrainte : une livraison
     rejouée comptait deux fois, et deux paiements simultanés pouvaient dépasser la limite. */
  if (order.discount_minor > 0 && metadata.coupon_code) {
    const { data: verdict, error: couponError } = await sb.rpc('av_redeem_coupon', {
      p_code: String(metadata.coupon_code),
      p_order_id: orderId,
      p_customer_id: order.customer_id ?? null,
      p_email: order.customer_email ?? null,
      p_amount_minor: Number(order.discount_minor),
      p_currency: String(order.base_currency ?? 'EUR'),
    });
    if (couponError) {
      console.error('Coupon redemption failed', couponError.message);
    } else if (verdict === 'limit_reached') {
      /* Le client a payé avec la remise : on ne la retire pas, mais l'exploitant doit le savoir
        , soit la limite était trop basse, soit deux paniers ont couru ensemble. */
      events.push({
        type: 'coupon_limit_exceeded',
        message: `Coupon ${String(metadata.coupon_code)} : limite d'utilisation atteinte au moment de la livraison.`,
      });
    }
  }

  // Payment record.
  const { data: existingPayment } = await sb
    .from('payments')
    .select('id')
    .eq('order_id', orderId)
    .eq('provider', 'stripe')
    .eq('kind', 'payment')
    .maybeSingle();
  if (!existingPayment) {
    await sb.from('payments').insert({
      order_id: orderId,
      provider: 'stripe',
      provider_ref: details.paymentIntentId ?? details.sessionId,
      kind: 'payment',
      amount_minor: details.amountTotalMinor ?? Number(order.display_total_minor ?? order.total_minor),
      currency: (details.currency ?? order.display_currency ?? order.base_currency).toUpperCase(),
      status: 'succeeded',
      metadata: { session_id: details.sessionId, event_type: details.stripeEventType ?? null },
    });
  }

  await sb
    .from('orders')
    .update({
      /* Only advance the order status: a merchant may already have marked the
         parcel shipped/delivered before the payment was recorded. */
      ...(order.status === 'pending' || order.status === 'cancelled' ? { status: 'paid' } : {}),
      payment_status: 'paid',
      tax_minor: taxBaseMinor,
      tax_details: taxDetails,
      total_minor: Math.max(0, Number(order.subtotal_minor) - Number(order.discount_minor) + Number(order.shipping_total_minor) + taxBaseMinor),
      display_total_minor: details.amountTotalMinor ?? order.display_total_minor,
      stripe_session_id: details.sessionId,
      stripe_payment_intent_id: details.paymentIntentId,
      billing_address: details.billingAddress ?? order.billing_address,
      updated_at: now,
    })
    .eq('id', orderId);

  await sb.from('order_events').insert({
    order_id: orderId,
    type: 'paid',
    message: 'Payment confirmed by Stripe webhook.',
    metadata: { session_id: details.sessionId, amount_total: details.amountTotalMinor, currency: details.currency },
  });
  if (events.length) {
    await sb.from('order_events').insert(events.map((e) => ({ order_id: orderId, type: e.type, message: e.message, metadata: e.metadata ?? {} })));
  }

  /* Confirmation e-mail: best effort, and its real outcome is recorded so the
     storefront never claims an e-mail was sent when none was. */
  if (order.customer_email && !(await hasOrderEvent(sb, orderId, ['email_sent', 'email_skipped']))) {
    const { sendOrderPaidEmail } = await import('../notify/email');
    const { formatMinor } = await import('../format');
    const currency = String(order.display_currency || order.base_currency).toUpperCase();
    const mail = await sendOrderPaidEmail({
      to: order.customer_email,
      orderNumber: order.order_number,
      totalLabel: formatMinor(Number(order.total_minor), currency, 'fr'),
      itemLines: orderItems.map((item) => ({
        /* The requested domain is part of what was bought: it belongs in the confirmation. */
        title: (item as { customer_input?: string | null }).customer_input
          ? `${item.title_snapshot}, ${(item as { customer_input?: string | null }).customer_input}`
          : item.title_snapshot,
        quantity: Number(item.quantity),
        totalLabel: formatMinor(Number(item.line_total_minor ?? item.unit_price_minor ?? 0), currency, 'fr'),
      })),
      /* The public order page is opened with the Stripe session as its capability; without
         it the button in the e-mail would land on an empty page. */
      orderUrl: `${(process.env.APP_URL ?? '').replace(/\/$/, '')}/${String(order.locale ?? 'fr')}/order/${order.order_number}${details.sessionId ? `?session_id=${encodeURIComponent(details.sessionId)}` : ''}`,
      locale: order.locale === 'en' ? 'en' : 'fr',
      hasDownloads: orderItems.some((item) => item.product_type && isDigitalType(item.product_type)),
      downloads: downloadLinks.map((link) => ({
        url: downloadUrl(link.token, String(order.locale ?? 'fr')),
        title: link.title,
        expiresAt: link.expiresAt,
        maxDownloads: link.maxDownloads,
      })),
    });
    await sb.from('order_events').insert({
      order_id: orderId,
      type: mail.sent ? 'email_sent' : 'email_skipped',
      message: mail.sent
        ? `Confirmation e-mail sent to ${order.customer_email}.`
        : mail.reason === 'not_configured'
          ? 'Confirmation e-mail not sent: no e-mail provider is configured (RESEND_API_KEY / EMAIL_FROM).'
          : `Confirmation e-mail failed: ${mail.detail ?? 'unknown error'}.`,
      metadata: { reason: mail.reason },
    });
  }

  /* The files, in their own message. A receipt is easy to skim past; a buyer who paid for a
     download should receive one e-mail whose only job is the button. Resent alone from the
     order screen when a link is lost or a file is attached after the sale. */
  if (
    order.customer_email
    && downloadLinks.length
    && !(await hasOrderEvent(sb, orderId, ['email_download_sent', 'email_download_skipped']))
  ) {
    const { sendDownloadEmail } = await import('../notify/email');
    const mail = await sendDownloadEmail({
      to: order.customer_email,
      orderNumber: order.order_number,
      locale: order.locale === 'en' ? 'en' : 'fr',
      orderUrl: `${(process.env.APP_URL ?? '').replace(/\/$/, '')}/${String(order.locale ?? 'fr')}/order/${order.order_number}${details.sessionId ? `?session_id=${encodeURIComponent(details.sessionId)}` : ''}`,
      downloads: downloadLinks.map((link) => ({
        url: downloadUrl(link.token, String(order.locale ?? 'fr')),
        title: link.title,
        expiresAt: link.expiresAt,
        maxDownloads: link.maxDownloads,
        remaining: link.remaining,
      })),
    });
    await sb.from('order_events').insert({
      order_id: orderId,
      type: mail.sent ? 'email_download_sent' : 'email_download_skipped',
      message: mail.sent
        ? `Delivery e-mail sent to ${order.customer_email} with ${downloadLinks.length} link(s).`
        : mail.reason === 'not_configured'
          ? 'Delivery e-mail not sent: no e-mail provider is configured (RESEND_API_KEY / EMAIL_FROM).'
          : `Delivery e-mail failed: ${mail.detail ?? 'unknown error'}.`,
      metadata: { reason: mail.reason, links: downloadLinks.length },
    });
  }

  return { alreadyPaid: false };
}

/** Records a refund/dispute webhook and revokes digital grants when fully refunded. */
export async function recordRefund(params: {
  paymentIntentId: string | null;
  chargeId: string | null;
  amountMinor: number;
  currency: string;
  kind: 'refund' | 'dispute';
  status: string;
}): Promise<void> {
  const sb = createAdminClient();
  type RefundOrder = { id: string; payment_status: string; refunded_minor: number; total_minor: number; base_currency: string };
  let order: RefundOrder | null = null;
  if (params.paymentIntentId) {
    const { data } = await sb
      .from('orders')
      .select('id, payment_status, refunded_minor, total_minor, base_currency')
      .eq('stripe_payment_intent_id', params.paymentIntentId)
      .maybeSingle();
    order = (data as RefundOrder | null) ?? null;
  }
  if (!order) return;

  const amount = Math.max(0, Math.round(params.amountMinor));
  /* Stripe réémet `charge.refunded` avec un montant **cumulé**, et peut rejouer un événement.
     On enregistre donc le montant tel que Stripe le donne (jamais une addition), et on ignore un
     remboursement déjà écrit : sans cela, un remboursement de 20 € sur 100 € finissait à 40 €
     dans les comptes. */
  if (params.kind === 'refund') {
    const previous = Number(order.refunded_minor ?? 0);
    if (amount < previous) return;
    if (amount === previous && params.status !== 'full') {
      const { data: existing } = await sb
        .from('payments')
        .select('id')
        .eq('order_id', order.id)
        .eq('provider_ref', params.chargeId ?? '')
        .eq('kind', 'refund')
        .eq('amount_minor', amount)
        .maybeSingle();
      if (existing) return;
    }
  } else {
    const { data: existing } = await sb
      .from('payments')
      .select('id')
      .eq('order_id', order.id)
      .eq('provider_ref', params.chargeId ?? '')
      .eq('kind', 'dispute')
      .eq('status', params.status)
      .maybeSingle();
    if (existing) return;
  }

  const total = Number(order.total_minor ?? 0);
  const refunded = params.kind === 'refund'
    ? Math.max(Number(order.refunded_minor ?? 0), amount)
    : Number(order.refunded_minor ?? 0);
  const fullyRefunded = params.kind === 'refund' && total > 0 && refunded >= total;
  const paymentStatus = params.kind === 'dispute' ? 'disputed' : fullyRefunded ? 'refunded' : 'partially_refunded';

  await sb.from('orders').update({ refunded_minor: refunded, payment_status: paymentStatus, updated_at: new Date().toISOString() }).eq('id', order.id);
  await sb.from('payments').insert({
    order_id: order.id,
    provider: 'stripe',
    provider_ref: params.chargeId,
    kind: params.kind,
    amount_minor: amount,
    currency: params.currency.toUpperCase(),
    status: params.status,
  });
  await sb.from('order_events').insert({
    order_id: order.id,
    type: params.kind === 'dispute' ? 'dispute_opened' : 'refunded',
    message: params.kind === 'dispute'
      ? 'Dispute opened with payment provider.'
      : fullyRefunded ? 'Full refund recorded.' : 'Partial refund recorded.',
    metadata: { amount_minor: amount, currency: params.currency, refunded_minor: refunded, total_minor: total },
  });
  /* Les fichiers achetés sont retirés uniquement quand la commande est intégralement remboursée :
     un remboursement partiel (frais de port, geste commercial) ne doit pas couper l'accès. */
  if (fullyRefunded) {
    await sb.from('download_grants').update({ revoked_at: new Date().toISOString() }).eq('order_id', order.id).is('revoked_at', null);
  }
}

export async function stripeEventAlreadyProcessed(eventId: string): Promise<boolean> {
  const { data } = await createAdminClient().from('stripe_events').select('id').eq('id', eventId).maybeSingle();
  return Boolean(data);
}

export function recordStripeEvent(eventId: string, eventType: string, orderId: string | null) {
  return createAdminClient()
    .from('stripe_events')
    .upsert({ id: eventId, event_type: eventType, order_id: orderId }, { onConflict: 'id', ignoreDuplicates: true });
}

export function createIdempotencyKey(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

export type { Stripe };
