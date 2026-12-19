import { createAdminClient, createPublicClient } from '../supabase/admin';
import { getFxRate } from '../rates';
import { cjFreightQuote, cjGetBalance, cjOrderingMissingEnv, cjToken } from '../suppliers/cj-orders';
import { expressRateMinor, normalizeStepGrams, shippedWeightGrams } from './rates';
import { expressZonesForCountry } from './express';

/**
 * The two ways a parcel can leave the warehouse.
 *
 *  - `supplier` — the supplier's own carriers, quoted live for the destination with their real
 *    rates and transit times. When the supplier exposes an order API (and the account has the
 *    credit), the order is placed automatically once the customer has paid.
 *  - `express` — the carriers the shop adds itself in Réglages → Livraison. They are third-party
 *    services, so those orders stay manual.
 *
 * Prices always leave this module in the **store base currency** (minor units): the supplier
 * quotes in USD, the shop may sell in anything.
 */

export interface ShipmentCarrier {
  /** Carrier name for the supplier API, or the shipping-zone name for express. */
  name: string;
  priceMinor: number;
  currency: string;
  minDays: number | null;
  maxDays: number | null;
  aging: string | null;
  /** True when this carrier can be booked without a human. */
  auto: boolean;
  /** Set when the carrier is bookable but the account cannot pay for it right now. */
  note: string | null;
  /** Supplier carriers: the local taxes CJ announces on delivery, in base currency minor units. */
  taxesMinor?: number | null;
  /** Express rules: the parcel weight the rate was computed on, and its price per started step. */
  weightGrams?: number | null;
  baseMinor?: number;
  perKgMinor?: number;
  stepGrams?: number;
}

export interface ShipmentOptions {
  country: string | null;
  method: 'supplier' | 'express';
  supplier: {
    available: boolean;
    /** The supplier order can be placed without a human (API configured *and* switch on). */
    automated: boolean;
    /** The operator switched automatic ordering on for this supplier. */
    autoEnabled: boolean;
    balance: number | null;
    currency: string;
    carriers: ShipmentCarrier[];
    reason: string | null;
  };
  express: {
    available: boolean;
    carriers: ShipmentCarrier[];
    reason: string | null;
  };
}

export interface ShipmentLine {
  productId: string;
  sku: string | null;
  quantity: number;
}

interface PreparedLine {
  vid: string | null;
  sku: string | null;
  quantity: number;
  weightGrams: number | null;
}

/** « 7-12 » / « 7~12 » / « 7-12 days » → [7, 12] */
export function parseAging(aging: string | null | undefined): { minDays: number | null; maxDays: number | null } {
  const match = String(aging ?? '').match(/(\d{1,2})\s*[-~à]\s*(\d{1,2})/);
  if (match) return { minDays: Number(match[1]), maxDays: Number(match[2]) };
  const single = String(aging ?? '').match(/(\d{1,2})/);
  return single ? { minDays: Number(single[1]), maxDays: Number(single[1]) } : { minDays: null, maxDays: null };
}

/** The supplier variant id (vid) CJ needs for a freight quote, read from the imported product. */
function vidForSku(metadata: Record<string, unknown>, sku: string | null): string | null {
  const variants = Array.isArray(metadata.supplier_variants) ? (metadata.supplier_variants as Array<Record<string, unknown>>) : [];
  if (!variants.length) return null;
  if (sku) {
    const exact = variants.find((entry) => String(entry.sku ?? '').trim() === sku.trim());
    if (exact && String(exact.vid ?? '').trim()) return String(exact.vid).trim();
  }
  if (variants.length === 1 && String(variants[0].vid ?? '').trim()) return String(variants[0].vid).trim();
  return null;
}

/**
 * What the supplier row says about automation: its warehouse country and whether the operator
 * enabled automatic ordering. Both are needed before a paid order may be sent to the supplier.
 */
async function supplierFacts(supplierId: string | null): Promise<{ warehouseCountry: string | null; autoOrderEnabled: boolean }> {
  if (!supplierId) return { warehouseCountry: null, autoOrderEnabled: false };
  /* `suppliers` is administrator-only under RLS: read it with the service client, else the switch
     would always look off and the warehouse country would be lost. */
  let row: { warehouse_country?: string | null; auto_order_enabled?: boolean | null } = {};
  try {
    const { data } = await createAdminClient()
      .from('suppliers')
      .select('warehouse_country,auto_order_enabled')
      .eq('id', supplierId)
      .maybeSingle();
    row = (data ?? {}) as typeof row;
  } catch {
    row = {};
  }
  const country = String(row.warehouse_country ?? '').trim().toUpperCase();
  return {
    warehouseCountry: /^[A-Z]{2}$/.test(country) ? country : null,
    autoOrderEnabled: row.auto_order_enabled === true,
  };
}

/** Where the supplier ships from: its own warehouse, else the product's first origin. */
async function shippingOrigin(supplierId: string | null, productIds: string[]): Promise<string> {
  if (supplierId) {
    try {
      const { data } = await createAdminClient()
        .from('suppliers')
        .select('warehouse_country')
        .eq('id', supplierId)
        .maybeSingle();
      const country = String((data as { warehouse_country?: string } | null)?.warehouse_country ?? '').trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(country)) return country;
    } catch {
      /* fall through to the product origins */
    }
  }
  const sb = createPublicClient();
  if (productIds.length) {
    const { data } = await sb.from('products').select('metadata').in('id', productIds.slice(0, 10));
    for (const row of (data ?? []) as Array<{ metadata?: Record<string, unknown> }>) {
      const origins = row.metadata?.supplier_shipping_origins;
      if (Array.isArray(origins)) {
        const first = origins.find((code) => typeof code === 'string' && /^[A-Z]{2}$/.test(code));
        if (first) return String(first);
      }
    }
  }
  return 'CN';
}

async function prepareLines(lines: ShipmentLine[]): Promise<PreparedLine[]> {
  const ids = Array.from(new Set(lines.map((line) => line.productId).filter(Boolean)));
  if (!ids.length) return [];
  const sb = createPublicClient();
  const { data } = await sb.from('products').select('id,metadata,sku,weight_grams').in('id', ids);
  const rows = new Map<string, Record<string, unknown>>(
    ((data ?? []) as Array<Record<string, unknown>>).map((row) => [String(row.id), row]),
  );
  return lines.map((line) => {
    const row = rows.get(line.productId);
    const metadata = (row?.metadata ?? {}) as Record<string, unknown>;
    const sku = line.sku ?? (row?.sku ? String(row.sku) : null);
    const weight = Number(row?.weight_grams);
    return {
      vid: vidForSku(metadata, sku),
      sku,
      quantity: Math.max(1, Math.trunc(line.quantity)),
      weightGrams: Number.isFinite(weight) && weight > 0 ? weight : null,
    };
  });
}

/**
 * Carrier options for a cart and a destination.
 *
 * Never throws: a supplier outage must degrade to "express only" instead of blocking the
 * checkout — the buyer can still pay, and the operator can ship manually.
 */
export async function quoteShipments(input: {
  lines: ShipmentLine[];
  country: string | null;
  baseCurrency: string;
  supplierId: string | null;
  locale: 'fr' | 'en';
}): Promise<ShipmentOptions> {
  const fr = input.locale === 'fr';
  const options: ShipmentOptions = {
    country: input.country,
    method: 'supplier',
    supplier: {
      available: false,
      automated: false,
      autoEnabled: false,
      balance: null,
      currency: 'USD',
      carriers: [],
      reason: fr ? 'Destinataire inconnu : choisissez un pays de livraison.' : 'No destination yet: choose a delivery country.',
    },
    express: { available: false, carriers: [], reason: null },
  };

  /* Cart lines carry the variant id CJ needs and the real unit weight the express rules bill. */
  const prepared = await prepareLines(input.lines);
  const weight = shippedWeightGrams(prepared.map((line) => ({ weightGrams: line.weightGrams, quantity: line.quantity })));

  /* Express = the shop's own rules (shipping_zones): fixed fee + price per started kg of parcel. */
  if (input.country) {
    /* Express carriers are the shop's own manual services, listed for this destination. */
    const matches = await expressZonesForCountry(input.country);
    for (const zone of matches) {
      const stepGrams = normalizeStepGrams(zone.billing_step_grams);
      const perKgMinor = Number(zone.price_per_kg_minor ?? 0);
      const baseMinor = Number(zone.amount_minor);
      const priceMinor = expressRateMinor({ baseMinor, pricePerKgMinor: perKgMinor, stepGrams }, weight.grams);
      options.express.carriers.push({
        name: zone.name,
        priceMinor,
        currency: (zone.base_currency || input.baseCurrency).toUpperCase(),
        minDays: zone.min_delivery_days,
        maxDays: zone.max_delivery_days,
        aging: null,
        auto: false,
        weightGrams: weight.grams,
        baseMinor,
        perKgMinor,
        stepGrams,
        note:
          perKgMinor > 0
            ? fr
              ? `Tarif au poids : ${Math.max(1, Math.ceil(weight.grams / stepGrams))} × ${(perKgMinor / 100).toFixed(2)} ${(zone.base_currency || input.baseCurrency).toUpperCase()}${weight.unknownLines ? ' (poids partiel)' : ''}`
              : `Weight rate: ${Math.max(1, Math.ceil(weight.grams / stepGrams))} × ${(perKgMinor / 100).toFixed(2)} ${(zone.base_currency || input.baseCurrency).toUpperCase()}${weight.unknownLines ? ' (partial weight)' : ''}`
            : fr ? 'Expédition manuelle (transporteur tiers)' : 'Manual shipping (third-party carrier)',
      });
    }
    options.express.available = options.express.carriers.length > 0;
    if (!options.express.available) {
      options.express.reason = fr
        ? 'Aucun tarif express n’est configuré pour cette destination.'
        : 'No express rate is configured for this destination.';
    }
  }

  const facts = await supplierFacts(input.supplierId);
  options.supplier.autoEnabled = facts.autoOrderEnabled;
  const missingEnv = cjOrderingMissingEnv();
  const automatedAccount = missingEnv.length === 0;
  if (!automatedAccount) {
    options.supplier.reason = fr
      ? 'API du fournisseur non configurée : les tarifs fournisseur ne peuvent pas être interrogés.'
      : 'Supplier API not configured: supplier rates cannot be quoted.';
    return options;
  }
  if (!input.country) return options;

  const quotable = prepared.filter((line) => line.vid);
  if (!quotable.length) {
    options.supplier.reason = fr
      ? 'Aucune variante fournisseur exploitable sur ce panier.'
      : 'This cart has no usable supplier variant.';
    return options;
  }
  const missingVariants = prepared.length - quotable.length;

  /* Supplier rates are quoted in USD; the shop may sell in another currency. */
  let toBase = 1;
  if (input.baseCurrency.toUpperCase() !== 'USD') {
    try {
      toBase = (await getFxRate('USD', input.baseCurrency)).rate;
    } catch {
      toBase = 1;
    }
  }

  try {
    const token = await cjToken();
    const fromCountry = facts.warehouseCountry
      ?? (await shippingOrigin(input.supplierId, input.lines.map((line) => line.productId)));
    const freight = await cjFreightQuote(token, {
      fromCountry,
      toCountry: input.country,
      items: quotable.map((line) => ({ vid: line.vid as string, quantity: line.quantity })),
    });
    let balance: number | null = null;
    try {
      balance = (await cjGetBalance(token)).amount;
    } catch {
      balance = null;
    }
    options.supplier.balance = balance;
    /* The rates are live, but orders only flow by themselves when the operator said so. */
    options.supplier.automated = facts.autoOrderEnabled;
    for (const option of freight) {
      const priceMinor = Math.round(option.price * toBase * 100);
      const { minDays, maxDays } = parseAging(option.aging);
      options.supplier.carriers.push({
        name: option.logisticName,
        priceMinor,
        currency: input.baseCurrency.toUpperCase(),
        minDays,
        maxDays,
        aging: option.aging || null,
        taxesMinor: option.taxesFee ? Math.round(option.taxesFee * toBase * 100) : null,
        /* Bookable automatically only when the balance clearly covers the shipping alone. */
        auto: facts.autoOrderEnabled && balance !== null && balance >= option.price,
        note:
          !facts.autoOrderEnabled
            ? fr ? 'Automatisation désactivée : la commande fournisseur sera préparée à la main.' : 'Automation off: the supplier order is prepared manually.'
            : balance === null
              ? fr ? 'Crédit fournisseur inconnu : commande à valider à la main.' : 'Supplier credit unknown: order confirmed manually.'
              : balance >= option.price
                ? fr ? 'Commande passée automatiquement chez le fournisseur' : 'Placed automatically with the supplier'
                : fr ? 'Crédit insuffisant : commande à valider à la main' : 'Insufficient credit: order confirmed manually',
      });
    }
    options.supplier.available = options.supplier.carriers.length > 0;
    if (options.supplier.available) {
      /* Rates came back: the "unknown destination" placeholder is no longer true. */
      options.supplier.reason = null;
    } else {
      options.supplier.reason = fr
        ? 'Aucun transporteur du fournisseur ne dessert cette destination.'
        : 'No supplier carrier serves this destination.';
    }
    if (missingVariants > 0) {
      options.supplier.reason = fr
        ? `${missingVariants} article(s) sans variante fournisseur : ils partiront en express.`
        : `${missingVariants} item(s) have no supplier variant: they will ship express.`;
    }
  } catch {
    options.supplier.available = false;
    options.supplier.reason = fr
      ? 'Le fournisseur n’a pas répondu : choisissez l’express, ou réessayez dans un instant.'
      : 'The supplier did not answer: choose express, or try again in a moment.';
  }

  options.method = options.supplier.available ? 'supplier' : 'express';
  return options;
}
