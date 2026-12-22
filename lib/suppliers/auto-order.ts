import { alertAdmin } from '../notify/alerts';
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

/**
 * États d'une tâche fournisseur. Ce vocabulaire est celui de la contrainte SQL
 * `fulfillment_jobs_status_check` : écrire autre chose échoue en base, silencieusement pour
 * supabase-js si l'on ne lit pas `error`. C'est exactement ce qui se passait avant — les états
 * `placed` et `manual_required` étaient refusés, donc la preuve « déjà traité » n'existait
 * jamais, donc l'anti-doublon ne pouvait pas fonctionner.
 */
export type JobStatus = 'pending' | 'submitted' | 'manual_required' | 'failed';

/**
 * Écrit l'état d'une tâche fournisseur — **sur la ligne existante**, jamais en second exemplaire.
 *
 * `markOrderPaid` crée déjà la tâche (`pending`) sur la clé unique (order_id, supplier_id).
 * Insérer à nouveau violait cette contrainte, l'erreur n'était pas lue, et l'état réel restait
 * `pending` : une nouvelle exécution repassait donc la commande. Ici, on met à jour, et si
 * l'écriture échoue on le dit (journal, événement de commande, alerte) au lieu de l'avaler.
 */
async function writeJob(
  sb: ReturnType<typeof createAdminClient>,
  input: { orderId: string; supplierId: string; status: JobStatus; reference?: string | null; error?: string | null; snapshot?: unknown },
): Promise<{ ok: boolean; error?: string }> {
  const patch = {
    status: input.status,
    supplier_order_ref: input.reference ?? null,
    last_error: input.error ?? null,
    items_snapshot: Array.isArray(input.snapshot) ? input.snapshot : input.snapshot ?? undefined,
    attempt_owner: null,
    attempt_expires_at: null,
    updated_at: new Date().toISOString(),
  };

  const { data: updated, error: updateError } = await sb
    .from('fulfillment_jobs')
    .update(patch)
    .eq('order_id', input.orderId)
    .eq('supplier_id', input.supplierId)
    .select('id');

  if (updateError) return noteJobFailure(sb, input, updateError.message);
  if ((updated ?? []).length) return { ok: true };

  const { error: insertError } = await sb.from('fulfillment_jobs').insert({
    order_id: input.orderId,
    supplier_id: input.supplierId,
    status: input.status,
    supplier_order_ref: input.reference ?? null,
    last_error: input.error ?? null,
    items_snapshot: Array.isArray(input.snapshot) ? input.snapshot : [],
  });
  if (insertError) return noteJobFailure(sb, input, insertError.message);
  return { ok: true };
}

/** Un échec d'écriture de tâche ne doit jamais être muet : il cache un risque de double achat. */
async function noteJobFailure(
  sb: ReturnType<typeof createAdminClient>,
  input: { orderId: string; supplierId: string; status: JobStatus; reference?: string | null },
  message: string,
): Promise<{ ok: false; error: string }> {
  console.error('Supplier job write failed', input.orderId, input.status, message);
  try {
    await sb.from('order_events').insert({
      order_id: input.orderId,
      type: 'supplier_job_write_failed',
      message: `État fournisseur non enregistré (${input.status}) : ${message}`,
      metadata: { supplier_id: input.supplierId, status: input.status, supplier_order_ref: input.reference ?? null },
    });
  } catch {
    // l'alerte ci-dessous reste
  }
  await alertAdmin({
    subject: 'Suivi de commande fournisseur incomplet',
    summary: 'L’état d’une tâche fournisseur n’a pas pu être enregistré. Sans cette trace, une nouvelle exécution peut répéter l’achat : à vérifier avant toute relance.',
    fields: [
      ['Commande', input.orderId],
      ['Fournisseur', input.supplierId],
      ['État prévu', input.status],
      ['Erreur base', message],
    ],
    action: 'Vérifier fulfillment_jobs, puis Admin › Commandes (commande fournisseur).',
    kind: 'supplier',
    severity: 'error',
    orderId: input.orderId,
  }).catch(() => undefined);
  return { ok: false, error: message };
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
    /* Pas encore de fournisseur identifié : pas de tâche à écrire (supplier_id est NOT NULL),
       mais l'exploitant doit le savoir — une alerte vaut mieux qu'un échec muet. */
    await logEvent(orderId, `Commande fournisseur non automatisée : API CJ non configurée (${missingEnv.join(', ')}).`, {
      reason: 'supplier_api_not_configured',
    });
    await alertAdmin({
      subject: 'Commande fournisseur à passer à la main',
      summary: 'La commande est payée mais l’API du fournisseur n’est pas configurée : elle ne peut pas être achetée automatiquement.',
      fields: [['Commande', orderId], ['Manquant', missingEnv.join(', ')]],
      action: 'Renseigner CJ_API_EMAIL / CJ_API_KEY, puis Admin › Commandes.',
      kind: 'supplier',
      severity: 'warning',
      orderId,
    }).catch(() => undefined);
    return { ...fallback, status: 'manual_required', reason: 'supplier_api_not_configured' };
  }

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
    await logEvent(orderId, 'Commande fournisseur impossible : aucun fournisseur sur ces articles.', { reason: 'no_supplier' });
    await alertAdmin({
      subject: 'Commande fournisseur à passer à la main',
      summary: 'Aucun fournisseur n’est associé aux articles de cette commande payée.',
      fields: [['Commande', orderId]],
      action: 'Admin › Catalogue : associer un fournisseur aux articles, puis Admin › Commandes.',
      kind: 'supplier',
      severity: 'warning',
      orderId,
    }).catch(() => undefined);
    return { ...fallback, status: 'manual_required', reason: 'no_supplier' };
  }
  const { data: supplierRow } = await sb.from('suppliers').select('id,adapter,status,warehouse_country,auto_order_enabled').eq('id', supplierId).maybeSingle();
  const supplier = asRecord(supplierRow);
  if (!supplier || text(supplier.adapter) !== 'cj') {
    await writeJob(sb, { orderId, supplierId, status: 'manual_required', error: 'Ce fournisseur n’expose pas d’API de commande.' });
    return { ...fallback, status: 'manual_required', reason: 'supplier_not_automatable' };
  }

  /* The operator's switch wins over everything: off means the order is prepared by hand. */
  if (supplier.auto_order_enabled !== true) {
    await writeJob(sb, {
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
    await writeJob(sb, { orderId, supplierId, status: 'manual_required', error: 'Adresse de livraison incomplète (pays).' });
    return { ...fallback, status: 'manual_required', reason: 'address_incomplete' };
  }

  /* Un achat qui échoue techniquement est réessayé (reprise cron). Au-delà de cinq tentatives,
     la panne est considérée comme durable : la tâche passe à un humain, avec une alerte, plutôt
     que de réessayer indéfiniment chaque jour. */
  const { data: jobState } = await sb
    .from('fulfillment_jobs')
    .select('status, attempt_count')
    .eq('order_id', orderId)
    .eq('supplier_id', supplierId)
    .maybeSingle();
  if (jobState?.status === 'failed' && Number(jobState.attempt_count ?? 0) >= 5) {
    await writeJob(sb, {
      orderId,
      supplierId,
      status: 'manual_required',
      error: `Achat automatique abandonné après ${jobState.attempt_count} tentatives.`,
    });
    await alertAdmin({
      subject: 'Achat fournisseur à passer à la main',
      summary: 'L’achat automatique a échoué plusieurs fois de suite : il ne sera plus relancé tout seul.',
      fields: [['Commande', orderId], ['Tentatives', String(jobState.attempt_count)]],
      action: 'Commander chez le fournisseur depuis Admin › Commandes, puis saisir la référence.',
      kind: 'supplier',
      severity: 'error',
      orderId,
    }).catch(() => undefined);
    return { ...fallback, status: 'manual_required', reason: 'attempts_exhausted' };
  }

  /* Le verrou d'exécution. Le webhook, la page de confirmation et la reprise cron peuvent
     arriver ici ensemble : un seul doit appeler l'API du fournisseur. Le bail empêche le double
     achat, et une tâche déjà `submitted` ou `manual_required` n'est jamais reprise. */
  const { data: claimData, error: claimError } = await sb.rpc('av_claim_supplier_job', {
    p_order: orderId,
    p_supplier: supplierId,
    p_lease_seconds: 600,
  });
  if (claimError) {
    /* Sans verrou, on ne commande pas : mieux vaut une tâche à traiter qu'un achat en double. */
    console.error('Supplier job claim failed', orderId, claimError.message);
    await alertAdmin({
      subject: 'Achat fournisseur non tenté (verrou indisponible)',
      summary: 'Le verrou de la tâche fournisseur n’a pas pu être posé : aucun achat automatique n’a été tenté.',
      fields: [['Commande', orderId], ['Erreur', claimError.message]],
      action: 'Vérifier la RPC av_claim_supplier_job, puis Admin › Commandes.',
      kind: 'supplier',
      severity: 'error',
      orderId,
    }).catch(() => undefined);
    return { ...fallback, status: 'failed', reason: 'claim_unavailable' };
  }
  const claim = (claimData ?? {}) as { claimed?: boolean; reason?: string };
  if (claim.claimed !== true) {
    /* Déjà achetée, déjà en cours, ou un humain doit décider : on ne rachète pas. */
    return { ...fallback, status: 'skipped', reason: claim.reason ? `already_${claim.reason}` : 'already_handled' };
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
    await writeJob(sb, { orderId, supplierId, status: 'failed', error: 'Connexion à CJ impossible.' });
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
    await writeJob(sb, { orderId, supplierId, status: 'manual_required', error: 'Certains articles n’ont aucune référence fournisseur.' });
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
    await writeJob(sb, { orderId, supplierId, status: 'manual_required', error: 'Aucun transporteur CJ disponible pour cette destination.' });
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
    await writeJob(sb, { orderId, supplierId, status: 'manual_required', error: 'Solde CJ illisible : commande fournisseur à passer à la main.' });
    return { ...fallback, status: 'manual_required', reason: 'balance_unknown', freightUsd: option.price, balance };
  }
  if (balance < estimatedUsd) {
    const reason = `Crédit CJ insuffisant (${balance.toFixed(2)} $ pour ~${estimatedUsd.toFixed(2)} $) : commande fournisseur à passer à la main.`;
    await writeJob(sb, { orderId, supplierId, status: 'manual_required', error: reason });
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
    } catch (error) {
      /* La commande existe déjà chez CJ : ne jamais réessayer la création.
         On conserve sa référence et on bloque la clôture jusqu'à vérification humaine. */
      const paymentError = error instanceof Error ? error.message : 'Paiement CJ impossible.';
      const paymentReason = `Commande créée chez CJ mais paiement impossible : ${paymentError}`;
      await writeJob(sb, {
        orderId,
        supplierId,
        status: 'manual_required',
        reference: created.orderId,
        error: paymentReason,
        snapshot: [{ carrier: option.logisticName, freight_usd: option.price, payment_status: 'unpaid' }],
      });
      await logEvent(orderId, 'Commande CJ créée mais non payée : intervention manuelle nécessaire.', {
        cj_order_id: created.orderId,
        carrier: option.logisticName,
        freight_usd: option.price,
        reason: 'supplier_payment_failed',
        payment_error: paymentError,
      });
      await alertAdmin({
        subject: 'Commande CJ créée mais non payée',
        summary: 'CJ a créé la commande fournisseur, mais le débit du solde a échoué. La livraison reste ouverte pour éviter de la considérer achetée ou de créer une seconde commande.',
        fields: [
          ['Commande Assavendo', orderId],
          ['Référence CJ', created.orderId],
          ['Erreur de paiement', paymentError],
        ],
        action: 'Vérifier la référence dans le compte CJ, régler cette commande ou corriger le solde, puis marquer la tâche fournisseur comme traitée dans Admin › Commandes.',
        kind: 'supplier',
        severity: 'error',
        orderId,
      }).catch(() => undefined);
      return {
        ...fallback,
        status: 'failed',
        reason: 'supplier_payment_failed',
        cjOrderId: created.orderId,
        freightUsd: option.price,
        balance,
      };
    }
    /* `submitted` : la commande existe chez le fournisseur. C'est cette ligne qui empêchera
       toute nouvelle tentative — elle doit donc être écrite, ou l'incident être signalé. */
    const recorded = await writeJob(sb, {
      orderId,
      supplierId,
      status: 'submitted',
      reference: created.orderId,
      snapshot: [{ carrier: option.logisticName, freight_usd: option.price }],
    });
    if (!recorded.ok) {
      await alertAdmin({
        subject: 'Commande fournisseur créée mais non enregistrée',
        summary: 'La commande existe chez le fournisseur mais son état n’a pas pu être enregistré. Ne relancez pas l’achat : vérifiez d’abord le compte fournisseur.',
        fields: [['Commande', orderId], ['Référence fournisseur', created.orderId]],
        action: 'Vérifier la commande chez CJ, puis Admin › Commandes.',
        kind: 'supplier',
        severity: 'error',
        orderId,
      }).catch(() => undefined);
    }
    await logEvent(orderId, `Commande fournisseur passée automatiquement (${option.logisticName}).`, {
      cj_order_id: created.orderId,
      carrier: option.logisticName,
      freight_usd: option.price,
      balance,
    });
    return { status: 'placed', reason: null, cjOrderId: created.orderId, freightUsd: option.price, balance };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Commande fournisseur impossible.';
    await writeJob(sb, { orderId, supplierId, status: 'failed', error: reason });
    await logEvent(orderId, `Commande fournisseur en échec : ${reason}`, { carrier: option.logisticName });
    return { ...fallback, status: 'failed', reason: 'supplier_error', freightUsd: option.price, balance };
  }
}
