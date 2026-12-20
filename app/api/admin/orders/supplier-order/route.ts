import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../../lib/admin';
import { createAdminClient } from '../../../../../lib/supabase/admin';
import {
  cjCreateOrder,
  cjFreightQuote,
  cjGetBalance,
  cjOrderingMissingEnv,
  cjPayOrder,
  cjToken,
  cjVariantBySku,
  type CjBalance,
  type CjFreightOption,
} from '../../../../../lib/suppliers/cj-orders';
import { SupplierImportError } from '../../../../../lib/suppliers/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface OrderAddress {
  full_name: string;
  line1: string;
  line2: string | null;
  city: string;
  region: string | null;
  postal_code: string | null;
  country: string;
  phone: string | null;
  company: string | null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
}

/** Shipping address as the checkout stored it, with the order's own columns as fallback. */
function readAddress(order: Record<string, unknown>): OrderAddress {
  const raw = (order.shipping_address ?? order.billing_address ?? null) as Record<string, unknown> | null;
  const pick = (key: string) => text(raw?.[key]);
  const country = (pick('country') || text(order.shipping_country)).toUpperCase();
  return {
    full_name: pick('full_name') || pick('name') || text(order.customer_name),
    line1: pick('line1') || pick('address') || pick('address1'),
    line2: pick('line2') || pick('address2') || null,
    city: pick('city'),
    region: pick('region') || pick('state') || pick('province') || null,
    postal_code: pick('postal_code') || pick('zip') || pick('postcode') || null,
    country,
    phone: pick('phone') || text(order.customer_phone) || null,
    company: pick('company') || null,
  };
}

/** Multi-line block the operator can paste into a supplier back office. */
function addressText(address: OrderAddress, contact: { email: string; orderNumber: string }): string {
  return [
    address.full_name,
    address.company,
    address.line1,
    address.line2,
    [address.postal_code, address.city].filter(Boolean).join(' '),
    address.region,
    address.country,
    address.phone ? `Tél : ${address.phone}` : '',
    contact.email ? `E-mail : ${contact.email}` : '',
    contact.orderNumber ? `Réf. commande : ${contact.orderNumber}` : '',
  ]
    .filter((line) => Boolean(line && String(line).trim()))
    .join('\n');
}

interface PreparedItem {
  id: string;
  title: string;
  quantity: number;
  sku: string;
  vid: string | null;
  productUrl: string | null;
  costMinor: number | null;
  resolved: boolean;
  note: string | null;
  /** Domain (or other value) the buyer asked for: whoever provisions the service needs it. */
  customerInput: string | null;
}

interface Prepared {
  supplier: { id: string; name: string; adapter: string; warehouseCountry: string | null } | null;
  address: OrderAddress;
  contact: { email: string; orderNumber: string };
  items: PreparedItem[];
  freight: CjFreightOption[];
  balance: CjBalance | null;
  warnings: string[];
  apiReady: boolean;
}

/**
 * Everything needed before spending money: the lines with their CJ variant ids, the carriers
 * CJ offers for this destination, the balance and the reasons a step is impossible.
 */
async function prepare(orderId: string): Promise<Prepared> {
  const sb = createAdminClient();
  const { data: order, error } = await sb.from('orders').select('*').eq('id', orderId).maybeSingle();
  if (error || !order) throw new SupplierImportError('Commande introuvable.', 'order_not_found', 404);

  const record = order as Record<string, unknown>;
  const address = readAddress(record);
  const contact = {
    email: text(record.customer_email),
    orderNumber: text(record.order_number) || `#${orderId.slice(0, 8).toUpperCase()}`,
  };
  const warnings: string[] = [];
  const missing: string[] = [];
  if (!address.full_name) missing.push('nom du client');
  if (!address.line1) missing.push('adresse (ligne 1)');
  if (!address.city) missing.push('ville');
  if (!/^[A-Z]{2}$/.test(address.country)) missing.push('pays (code ISO à 2 lettres)');
  if (missing.length) warnings.push(`Adresse incomplète : ${missing.join(', ')}. Complétez la commande avant de commander chez le fournisseur.`);

  const { data: items } = await sb
    .from('order_items')
    .select('id,product_id,title_snapshot,quantity,sku,variant_name,product_type,currency,customer_input')
    .eq('order_id', orderId);

  const productIds = Array.from(new Set(((items ?? []) as Array<Record<string, unknown>>).map((row) => text(row.product_id)).filter(Boolean)));
  const { data: products } = productIds.length
    ? await sb.from('products').select('id,sku,supplier_id,supplier_url,metadata,title_en,title_fr,cost_price_minor,base_currency').in('id', productIds)
    : { data: [] as Array<Record<string, unknown>> };
  const productById = new Map<string, Record<string, unknown>>(
    ((products ?? []) as Array<Record<string, unknown>>).map((row) => [text(row.id), row]),
  );

  /* Which supplier will ship: the ones the products point at, otherwise any active CJ account. */
  const { data: suppliers } = await sb.from('suppliers').select('id,name,adapter,warehouse_country,status');
  const supplierRows = ((suppliers ?? []) as Array<Record<string, unknown>>).filter((row) => row.status === 'active');
  const referenced = ((items ?? []) as Array<Record<string, unknown>>)
    .map((row) => text(productById.get(text(row.product_id))?.supplier_id))
    .find(Boolean);
  const chosen =
    supplierRows.find((row) => text(row.id) === referenced) ??
    supplierRows.find((row) => row.adapter === 'cj') ??
    supplierRows[0] ??
    null;

  const supplier = chosen
    ? { id: text(chosen.id), name: text(chosen.name), adapter: text(chosen.adapter), warehouseCountry: text(chosen.warehouse_country) || null }
    : null;

  const prepared: PreparedItem[] = [];
  for (const raw of (items ?? []) as Array<Record<string, unknown>>) {
    const product = productById.get(text(raw.product_id));
    const metadata = (product?.metadata ?? {}) as Record<string, unknown>;
    const supplierVariants = Array.isArray(metadata.supplier_variants) ? (metadata.supplier_variants as Array<Record<string, unknown>>) : [];
    const sku = text(raw.sku) || text(supplierVariants[0]?.sku) || text(product?.sku);
    let vid = '';

    /* The vid recorded at import is authoritative: it is the id CJ priced for this listing. */
    const exact = supplierVariants.find((entry) => text(entry.sku) && text(entry.sku) === sku);
    if (exact && text(exact.vid)) vid = text(exact.vid);
    if (!vid) {
      const byVid = supplierVariants.find((entry) => text(entry.vid) && text(entry.vid) === sku);
      if (byVid) vid = text(byVid.vid);
    }
    if (!vid && supplierVariants.length === 1 && !text(supplierVariants[0].sku)) vid = text(supplierVariants[0].vid);

    prepared.push({
      id: text(raw.id),
      title: text(raw.title_snapshot) || text(product?.title_fr) || text(product?.title_en) || 'Article',
      quantity: Math.max(1, Math.trunc(Number(raw.quantity ?? 1))),
      sku,
      vid: vid || null,
      productUrl: text(product?.supplier_url) || null,
      costMinor: (() => {
        const value = Number(product?.cost_price_minor ?? NaN);
        return Number.isFinite(value) && value > 0 ? value : null;
      })(),
      resolved: Boolean(vid || sku),
      note: null,
      customerInput: text(raw.customer_input) || null,
    });
  }

  if (!prepared.length) warnings.push('Cette commande ne contient aucun article à commander.');
  for (const item of prepared) {
    if (!item.sku && !item.vid) {
      item.resolved = false;
      item.note = 'Aucune référence fournisseur sur cet article : renseignez le SKU fournisseur sur la fiche produit.';
    }
  }

  const apiReady =
    supplier?.adapter === 'cj' && cjOrderingMissingEnv().length === 0 && missing.length === 0 && prepared.some((item) => item.resolved);
  if (supplier && supplier.adapter !== 'cj') {
    warnings.push(`Le fournisseur « ${supplier.name} » n’expose pas d’API de commande : passez la commande à la main avec l’adresse ci-dessous.`);
  }
  if (supplier?.adapter === 'cj' && cjOrderingMissingEnv().length) {
    warnings.push(`API CJ non configurée : renseignez ${cjOrderingMissingEnv().join(', ')} dans Vercel.`);
  }

  let balance: CjBalance | null = null;
  let freight: CjFreightOption[] = [];
  if (apiReady) {
    try {
      const token = await cjToken();
      /* Freight needs a vid: SKUs that arrived without one are resolved here, once per SKU. */
      for (const item of prepared) {
        if (item.vid || !item.sku) continue;
        try {
          const found = await cjVariantBySku(token, item.sku);
          if (found) item.vid = found.vid;
          else {
            item.resolved = false;
            item.note = 'Cette référence n’existe plus chez CJ.';
          }
        } catch {
          /* a lookup failure must not hide the rest of the quote */
        }
      }
      const quoted = prepared.filter((item) => item.resolved && item.vid);
      const unresolved = prepared.filter((item) => !item.vid);
      if (unresolved.length) {
        warnings.push(`${unresolved.length} article(s) sans identifiant de variante CJ : la commande automatique est impossible pour eux.`);
      }
      if (quoted.length) {
        freight = await cjFreightQuote(token, {
          fromCountry: supplier?.warehouseCountry || 'CN',
          toCountry: address.country,
          zip: address.postal_code,
          items: quoted.map((item) => ({ vid: item.vid as string, quantity: item.quantity })),
        });
        if (!freight.length) warnings.push('Aucun transporteur CJ ne dessert cette destination pour ce panier.');
      }
      balance = await cjGetBalance(token);
    } catch (error) {
      warnings.push(error instanceof SupplierImportError ? error.message : 'CJ n’a pas répondu.');
    }
  }

  return { supplier, address, contact, items: prepared, freight, balance, warnings, apiReady };
}

function quotePayload(prepared: Prepared, orderId: string) {
  const estimatedCost = prepared.items.reduce((total, item) => total + (item.costMinor ?? 0) * item.quantity, 0);
  const freight = prepared.freight.length ? prepared.freight[0] : null;
  return {
    orderId,
    supplier: prepared.supplier,
    address: prepared.address,
    addressText: addressText(prepared.address, prepared.contact),
    contact: prepared.contact,
    items: prepared.items,
    freight: prepared.freight,
    balance: prepared.balance,
    estimated: {
      itemsMinor: estimatedCost,
      freightUsd: freight ? freight.price : null,
      currency: 'USD',
    },
    apiReady: prepared.apiReady,
    warnings: prepared.warnings,
  };
}

export async function GET(request: NextRequest) {
  const ctx = await getAdminContext();
  if (!ctx.user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  if (!ctx.isAdmin) return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 });
  if (!ctx.aal2) return NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 });

  const id = request.nextUrl.searchParams.get('id') ?? '';
  if (!UUID_RE.test(id)) return NextResponse.json({ error: 'Invalid order.' }, { status: 400 });

  try {
    const prepared = await prepare(id);
    return NextResponse.json(quotePayload(prepared, id));
  } catch (error) {
    const status = error instanceof SupplierImportError ? error.status : 500;
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Quote failed.' }, { status });
  }
}

export async function POST(request: NextRequest) {
  const ctx = await getAdminContext();
  if (!ctx.user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  if (!ctx.isAdmin) return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 });
  if (!ctx.aal2) return NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  const id = typeof body.id === 'string' ? body.id : '';
  if (!UUID_RE.test(id)) return NextResponse.json({ error: 'Invalid order.' }, { status: 400 });
  const pay = body.pay === true;
  const requestedLogistic = typeof body.logisticName === 'string' ? body.logisticName.trim().slice(0, 80) : '';

  try {
    const prepared = await prepare(id);
    if (!prepared.apiReady) {
      return NextResponse.json(
        { ...quotePayload(prepared, id), error: 'La commande automatique n’est pas possible pour cette commande.', code: 'not_ready' },
        { status: 409 },
      );
    }
    const lines = prepared.items.filter((item) => item.resolved && (item.vid || item.sku));
    if (!lines.length) return NextResponse.json({ error: 'Aucun article commandable.', code: 'no_items' }, { status: 409 });
    if (!prepared.freight.length) {
      return NextResponse.json({ error: 'Aucun transporteur disponible pour cette destination.', code: 'no_carrier', ...quotePayload(prepared, id) }, { status: 409 });
    }
    const option = requestedLogistic
      ? prepared.freight.find((entry) => entry.logisticName === requestedLogistic) ?? prepared.freight[0]
      : prepared.freight[0];

    /* Paying is only allowed when the balance clearly covers the shipping alone: CJ charges
       product + freight, and an order created unpaid can still be paid from the CJ account. */
    if (pay && prepared.balance && prepared.balance.amount < option.price) {
      return NextResponse.json(
        { error: `Solde CJ insuffisant (${prepared.balance.amount.toFixed(2)} $ pour ${option.price.toFixed(2)} $ de transport). Créez la commande sans la payer, puis réglez-la depuis CJ.`, code: 'insufficient_balance' },
        { status: 409 },
      );
    }

    const token = await cjToken();
    const placed = await cjCreateOrder(token, {
      orderNumber: prepared.contact.orderNumber.replace(/^#/, ''),
      address: {
        fullName: prepared.address.full_name,
        line1: prepared.address.line1,
        line2: prepared.address.line2,
        city: prepared.address.city,
        region: prepared.address.region,
        postalCode: prepared.address.postal_code,
        countryCode: prepared.address.country,
        phone: prepared.address.phone,
        email: prepared.contact.email,
      },
      items: lines.map((item) => ({ vid: item.vid, sku: item.sku, quantity: item.quantity })),
      logisticName: option.logisticName,
      fromCountry: prepared.supplier?.warehouseCountry || 'CN',
      remark: prepared.contact.orderNumber,
      pay,
    });

    let paid = false;
    let paymentError: string | null = null;
    if (pay) {
      try {
        await cjPayOrder(token, placed.orderId);
        paid = true;
      } catch (error) {
        paymentError = error instanceof Error ? error.message : 'Paiement CJ refusé.';
      }
    }

    const sb = createAdminClient();
    const { data: job } = await sb
      .from('fulfillment_jobs')
      .insert({
        order_id: id,
        supplier_id: prepared.supplier?.id ?? null,
        status: paymentError ? 'failed' : 'submitted',
        supplier_order_ref: placed.orderId,
        items_snapshot: lines.map((item) => ({ sku: item.sku, vid: item.vid, quantity: item.quantity, title: item.title })),
        last_error: paymentError,
        updated_at: new Date().toISOString(),
      })
      .select('id,status,supplier_order_ref,last_error')
      .maybeSingle();

    await sb.from('order_events').insert({
      order_id: id,
      type: paid ? 'supplier_order_paid' : 'supplier_order_created',
      message: paid
        ? `Commande ${placed.orderNumber} créée et payée chez ${prepared.supplier?.name ?? 'CJ'} (solde), transporteur ${option.logisticName}.`
        : `Commande ${placed.orderNumber} créée chez ${prepared.supplier?.name ?? 'CJ'} sans paiement (transporteur ${option.logisticName}).`,
      metadata: {
        provider: prepared.supplier?.adapter ?? 'cj',
        supplier_order_ref: placed.orderId,
        logistic: option.logisticName,
        freight_usd: option.price,
        paid,
        payment_error: paymentError,
      },
    });

    return NextResponse.json({
      job,
      placed: { orderId: placed.orderId, orderNumber: placed.orderNumber, logisticName: option.logisticName, freightUsd: option.price, paid },
      balance: prepared.balance,
      warnings: paymentError ? [`Commande créée mais paiement refusé : ${paymentError}`] : [],
    });
  } catch (error) {
    const status = error instanceof SupplierImportError ? error.status : 500;
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Order placement failed.' }, { status });
  }
}
