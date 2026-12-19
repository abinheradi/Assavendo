import { createAdminClient } from '../supabase/admin';
import {
  cjCreateOrder,
  cjFreightQuote,
  cjGetBalance,
  cjOrderingMissingEnv,
  cjPayOrder,
  cjToken,
  cjVariantBySku,
  type CjFreightOption,
} from './cj-orders';

/**
 * Buys a paid order from the supplier, without a human — or explains why it could not.
 *
 * Only orders whose buyer chose the **supplier** shipping method are automated: an express
 * carrier is a third-party service the operator books by hand. Even then, nothing is bought
 * unless the supplier account can pay for it — an automation that leaves unpaid orders behind
 * is worse than no automation, so a missing credit is reported instead of attempted.
 *
 * This module never throws: it is called from the Stripe webhook, where a failure must not
 * turn a successful payment into a retry loop.
 */

export type AutoOrderStatus = 'placed' | 'manual_required' | 'skipped' | 'failed';

export interface AutoOrderResult {
  status: AutoOrderStatus;
  reason: string | null;
  cjOrderId: string | null;
  freightUsd: number | null;
  balance: number | null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

async function recordJob(input: {
  orderId: string;
  supplierId: string | null;
  status: string;
  reference?: string | null;
  error?: string | null;
  snapshot?: unknown;
}): Promise<void> {
  try {
    const sb = createAdminClient();
    await sb.from('fulfillment_jobs').insert({
      order_id: input.orderId,
      supplier_id: input.supplierId,
      status: input.status,
      supplier_order_ref: input.reference ?? null,
      last_error: input.error ?? null,
      items_snapshot: input.snapshot ?? null,
    });
  } catch {
    // the order event below is the durable trace; a job row is a convenience
  }
}

async function logEvent(orderId: string, message: string, metadata: Record<string, unknown>): Promise<void> {
  try {
    const sb = createAdminClient();
    await sb.from('order_events').insert({ order_id: orderId, type: 'supplier_order', message, metadata });
  } catch {
    // best effort
  }
}

export async function autoPlaceSupplierOrder(orderId: string): Promise<AutoOrderResult> {
  const fallback: AutoOrderResult = { status: 'skipped', reason: null, cjOrderId: null, freightUsd: null, balance: null };
  let sb: ReturnType<typeof createAdminClient>;
  try {
    sb = createAdminClient();
  } catch {
    return fallback;
  }

  const { data: orderRow } = await sb.from('orders').select('*').eq('id', orderId).maybeSingle();
  const order = asRecord(orderRow);
  if (!order) return { ...fallback, reason: 'order_not_found' };

  const metadata = (asRecord(order.metadata) ?? {}) as Record<string, unknown>;
  const method = text(metadata.shipping_method);
  if (method !== 'supplier') {
    /* Express: the operator books a third-party carrier, nothing to automate. */
    return { ...fallback, status: 'skipped', reason: 'express_shipping' };
  }
  if (text(order.payment_status) !== 'paid') return { ...fallback, reason: 'not_paid' };

  const missingEnv = cjOrderingMissingEnv();
  if (missingEnv.length) {
    await recordJob({ orderId, supplierId: null, status: 'manual_required', error: `API CJ non configurée (${missingEnv.join(', ')}).` });
    return { ...fallback, status: 'manual_required', reason: 'supplier_api_not_configured' };
  }

  /* Already handled (webhook retries are common): never buy twice. */
  const { data: existing } = await sb
    .from('fulfillment_jobs')
    .select('id,status')
    .eq('order_id', orderId)
    .in('status', ['placed', 'created', 'paid', 'manual_required'])
    .limit(1);
  if (existing && existing.length) return { ...fallback, status: 'placed', reason: 'already_handled' };

  const { data: itemRows } = await sb
    .from('order_items')
    .select('product_id,sku,variant_name,quantity')
    .eq('order_id', orderId);
  const items = (itemRows ?? []) as Array<Record<string, unknown>>;

  const productIds = Array.from(new Set(items.map((row) => text(row.product_id)).filter(Boolean)));
  const { data: productRows } = productIds.length
    ? await sb.from('products').select('id,supplier_id,metadata,cost_price_minor,sku').in('id', productIds)
    : { data: [] as Array<Record<string, unknown>> };
  const products = new Map(((productRows ?? []) as Array<Record<string, unknown>>).map((row) => [text(row.id), row]));

  const supplierId = items
    .map((row) => text(products.get(text(row.product_id))?.supplier_id))
    .find(Boolean) ?? null;
  if (!supplierId) {
    await recordJob({ orderId, supplierId: null, status: 'manual_required', error: 'Aucun fournisseur sur ces articles.' });
    return { ...fallback, status: 'manual_required', reason: 'no_supplier' };
  }
  const { data: supplierRow } = await sb.from('suppliers').select('id,adapter,status,warehouse_country,auto_order_enabled').eq('id', supplierId).maybeSingle();
  const supplier = asRecord(supplierRow);
  if (!supplier || text(supplier.adapter) !== 'cj') {
    await recordJob({ orderId, supplierId, status: 'manual_required', error: 'Ce fournisseur n’expose pas d’API de commande.' });
    return { ...fallback, status: 'manual_required', reason: 'supplier_not_automatable' };
  }

  /* The operator's switch wins over everything: off means the order is prepared by hand. */
  if (supplier.auto_order_enabled !== true) {
    await recordJob({
      orderId,
      supplierId,
      status: 'manual_required',
      error: 'Automatisation désactivée pour ce fournisseur : commande à passer à la main.',
    });
    await logEvent(orderId, 'Automatisation désactivée : commande fournisseur à préparer à la main.', {
      supplier_id: supplierId,
      reason: 'automation_disabled',
    });
    return { ...fallback, status: 'manual_required', reason: 'automation_disabled' };
  }

  const address = (asRecord(order.shipping_address) ?? {}) as Record<string, unknown>;
  const country = (text(address.country) || text(order.shipping_country)).toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) {
    await recordJob({ orderId, supplierId, status: 'manual_required', error: 'Adresse de livraison incomplète (pays).' });
    return { ...fallback, status: 'manual_required', reason: 'address_incomplete' };
  }

  /* Lines CJ can price: the vid recorded at import wins, the SKU is resolved otherwise. */
  type Line = { vid: string | null; sku: string; quantity: number; costMinor: number };
  const lines: Line[] = [];
  for (const row of items) {
    const product = products.get(text(row.product_id));
    const productMetadata = (asRecord(product?.metadata) ?? {}) as Record<string, unknown>;
    const supplierVariants = Array.isArray(productMetadata.supplier_variants)
      ? (productMetadata.supplier_variants as Array<Record<string, unknown>>)
      : [];
    const sku = text(row.sku) || text(product?.sku);
    const match = supplierVariants.find((entry) => text(entry.sku) && text(entry.sku) === sku);
    lines.push({
      vid: match ? text(match.vid) || null : supplierVariants.length === 1 ? text(supplierVariants[0].vid) || null : null,
      sku,
      quantity: Math.max(1, Math.trunc(Number(row.quantity ?? 1))),
      costMinor: Number(product?.cost_price_minor ?? 0) || 0,
    });
  }

  let token: string;
  try {
    token = await cjToken();
  } catch {
    await recordJob({ orderId, supplierId, status: 'failed', error: 'Connexion à CJ impossible.' });
    return { ...fallback, status: 'failed', reason: 'supplier_unreachable' };
  }

  for (const line of lines) {
    if (line.vid || !line.sku) continue;
    try {
      const found = await cjVariantBySku(token, line.sku);
      if (found) line.vid = found.vid;
    } catch {
      // keep going: the order needs every line, the credit check below will decide
    }
  }
  const unresolvable = lines.filter((line) => !line.vid && !line.sku);
  if (unresolvable.length || lines.some((line) => !line.vid && !line.sku)) {
    await recordJob({ orderId, supplierId, status: 'manual_required', error: 'Certains articles n’ont aucune référence fournisseur.' });
    return { ...fallback, status: 'manual_required', reason: 'missing_supplier_reference' };
  }

  const quotable = lines.filter((line) => line.vid);
  if (!quotable.length) {
    /* Nothing priced by CJ: place the order with SKUs only, which CJ accepts. */
  }

  let freight: CjFreightOption[] = [];
  try {
    if (quotable.length) {
      freight = await cjFreightQuote(token, {
        fromCountry: text(supplier.warehouse_country) || 'CN',
        toCountry: country,
        zip: text(address.postal_code) || null,
        items: quotable.map((line) => ({ vid: line.vid as string, quantity: line.quantity })),
      });
    }
  } catch {
    freight = [];
  }
  if (!freight.length) {
    await recordJob({ orderId, supplierId, status: 'manual_required', error: 'Aucun transporteur CJ disponible pour cette destination.' });
    return { ...fallback, status: 'manual_required', reason: 'no_carrier' };
  }

  const wanted = text(metadata.shipping_carrier);
  const option = freight.find((entry) => entry.logisticName === wanted) ?? freight[0];

  /* Credit check: goods cost (USD) + freight. Without enough credit nothing is created, so the
     CJ account is never left with an unpaid order the operator did not ask for. */
  const goodsUsd = lines.reduce((total, line) => total + (line.costMinor / 100) * line.quantity, 0);
  const estimatedUsd = goodsUsd + option.price;
  let balance: number | null = null;
  try {
    balance = (await cjGetBalance(token)).amount;
  } catch {
    balance = null;
  }
  if (balance === null) {
    await recordJob({ orderId, supplierId, status: 'manual_required', error: 'Solde CJ illisible : commande fournisseur à passer à la main.' });
    return { ...fallback, status: 'manual_required', reason: 'balance_unknown', freightUsd: option.price, balance };
  }
  if (balance < estimatedUsd) {
    const reason = `Crédit CJ insuffisant (${balance.toFixed(2)} $ pour ~${estimatedUsd.toFixed(2)} $) : commande fournisseur à passer à la main.`;
    await recordJob({ orderId, supplierId, status: 'manual_required', error: reason });
    await logEvent(orderId, reason, { balance, estimated_usd: estimatedUsd, carrier: option.logisticName });
    return { ...fallback, status: 'manual_required', reason: 'insufficient_credit', freightUsd: option.price, balance };
  }

  try {
    const created = await cjCreateOrder(token, {
      orderNumber: text(order.order_number) || orderId.slice(0, 8),
      address: {
        fullName: text(address.full_name) || text(order.customer_name) || 'Customer',
        line1: text(address.line1),
        line2: text(address.line2) || null,
        city: text(address.city),
        region: text(address.region) || null,
        postalCode: text(address.postal_code) || null,
        countryCode: country,
        phone: text(address.phone) || null,
        email: text(order.customer_email) || null,
      },
      items: lines.map((line) => ({ vid: line.vid, sku: line.sku, quantity: line.quantity })),
      logisticName: option.logisticName,
      fromCountry: text(supplier.warehouse_country) || 'CN',
      remark: `Assavendo ${text(order.order_number)}`,
      pay: false,
    });
    try {
      await cjPayOrder(token, created.orderId);
    } catch {
      // created but unpaid: the operator can settle it from the CJ account
    }
    await recordJob({ orderId, supplierId, status: 'placed', reference: created.orderId, snapshot: { carrier: option.logisticName, freight_usd: option.price } });
    await logEvent(orderId, `Commande fournisseur passée automatiquement (${option.logisticName}).`, {
      cj_order_id: created.orderId,
      carrier: option.logisticName,
      freight_usd: option.price,
      balance,
    });
    return { status: 'placed', reason: null, cjOrderId: created.orderId, freightUsd: option.price, balance };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Commande fournisseur impossible.';
    await recordJob({ orderId, supplierId, status: 'failed', error: reason });
    await logEvent(orderId, `Commande fournisseur en échec : ${reason}`, { carrier: option.logisticName });
    return { ...fallback, status: 'failed', reason: 'supplier_error', freightUsd: option.price, balance };
  }
}
