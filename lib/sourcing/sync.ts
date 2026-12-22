/**
 * Supplier catalogue synchronisation.
 *
 * Reads the supplier feed (CSV/JSON/XML), matches rows on the supplier SKU and updates the
 * linked products (cost, stock, weight, media). Unknown rows become drafts so nothing lands in
 * the storefront unreviewed. Prices are only recomputed for cost-plus products: a manually
 * priced listing keeps the merchant's price.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { getFxRate } from '../rates';
import { currencyExponent } from '../money';
import { assembleDraftRow, DRAFT_INSERT_FIELDS } from '../ai/drafts';
import { fetchFeed, mapRecord, type FeedProduct } from './feed';
import { stripInjectedInstructions } from '../suppliers/sanitize';

export interface SyncResult {
  supplier_id: string;
  supplier: string;
  ok: boolean;
  fetched: number;
  updated: number;
  created: number;
  skipped: number;
  errors: string[];
}

interface SupplierRow {
  id: string;
  name: string;
  status: string;
  adapter: string;
  feed_url: string | null;
  currency: string | null;
  column_mapping: Record<string, string> | null;
  default_margin_percent: number | string | null;
  default_moq: number | string | null;
  default_pack_size: number | string | null;
  warehouse_country: string | null;
  handling_days: number | null;
  sla_days: number | null;
}

interface ProductRow {
  id: string;
  sku: string | null;
  supplier_sku: string | null;
  base_price_minor: number | string;
  base_currency: string;
  cost_price_minor: number | string | null;
  pricing_mode: string | null;
  margin_percent: number | string | null;
  weight_grams: number | null;
  image_url: string | null;
  gallery: unknown;
  track_inventory: boolean;
}

const MAX_CREATED_PER_RUN = 50;
const MAX_UPDATES_PER_RUN = 500;

function toMinor(amount: number, currency: string): number {
  return Math.round(amount * 10 ** currencyExponent(currency));
}

function numeric(value: number | string | null): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Resolves the store accounting currency and default margin. */
async function loadStoreDefaults(supabase: SupabaseClient): Promise<{ currency: string; margin: number }> {
  const { data } = await supabase.from('store_settings').select('key,value').in('key', ['base_currency', 'default_margin_percent']);
  const map = new Map<string, unknown>(((data ?? []) as Array<{ key: string; value: unknown }>).map((row) => [row.key, row.value]));
  const currency = String(map.get('base_currency') ?? 'USD').toUpperCase();
  const margin = Number(map.get('default_margin_percent') ?? 0) || 0;
  return { currency: /^[A-Z]{3}$/.test(currency) ? currency : 'USD', margin };
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message.slice(0, 200);
  return String(error ?? 'unknown error').slice(0, 200);
}

/**
 * Synchronises one supplier. Never throws: the outcome is reported so the cron and the admin
 * button can display it.
 */
export async function syncSupplier(supabase: SupabaseClient, supplierId: string): Promise<SyncResult> {
  const result: SyncResult = {
    supplier_id: supplierId,
    supplier: '',
    ok: false,
    fetched: 0,
    updated: 0,
    created: 0,
    skipped: 0,
    errors: [],
  };

  const { data: supplierData, error: supplierError } = await supabase
    .from('suppliers')
    .select('id,name,status,adapter,feed_url,currency,column_mapping,default_margin_percent,default_moq,default_pack_size,warehouse_country,handling_days,sla_days')
    .eq('id', supplierId)
    .maybeSingle();
  if (supplierError || !supplierData) {
    result.errors.push('Supplier not found.');
    return result;
  }
  const supplier = supplierData as unknown as SupplierRow;
  result.supplier = supplier.name;

  if (!supplier.feed_url || !/^https?:\/\//i.test(supplier.feed_url)) {
    result.errors.push('No product feed URL is configured for this supplier.');
    return result;
  }

  let records: Awaited<ReturnType<typeof fetchFeed>>;
  try {
    records = await fetchFeed(supplier.feed_url, 12_000);
  } catch (error) {
    result.errors.push(`Feed download failed: ${errorText(error)}`);
    return result;
  }
  result.fetched = records.records.length;
  if (!records.records.length) {
    result.errors.push('The feed contained no product row.');
    return result;
  }

  const store = await loadStoreDefaults(supabase);
  const supplierCurrency = (supplier.currency && /^[A-Z]{3}$/.test(supplier.currency) ? supplier.currency : store.currency).toUpperCase();
  let fxRate = 1;
  if (supplierCurrency !== store.currency) {
    try {
      const fx = await getFxRate(supplierCurrency, store.currency);
      if (fx.rate > 0) fxRate = fx.rate;
    } catch {
      /* keep 1:1 and report below */
      result.errors.push(`Exchange rate ${supplierCurrency} → ${store.currency} unavailable; cost prices were not converted.`);
    }
  }

  const mapping = (supplier.column_mapping ?? {}) as Record<string, string>;
  const products = mappedProducts(records.records, mapping);
  if (!products.length) {
    result.errors.push('No row had a usable SKU, title and price.');
    return result;
  }

  const { data: existingData } = await supabase
    .from('products')
    .select('id,sku,supplier_sku,base_price_minor,base_currency,cost_price_minor,pricing_mode,margin_percent,weight_grams,image_url,gallery,track_inventory')
    .eq('supplier_id', supplier.id)
    .limit(1000);
  const existing = (existingData ?? []) as unknown as ProductRow[];
  const bySku = new Map<string, ProductRow>();
  for (const product of existing) {
    const key = (product.supplier_sku ?? product.sku ?? '').toString().trim().toUpperCase();
    if (key && !bySku.has(key)) bySku.set(key, product);
  }

  const supplierMargin = numeric(supplier.default_margin_percent) ?? store.margin;
  const moq = numeric(supplier.default_moq) ?? 1;
  const packSize = numeric(supplier.default_pack_size) ?? 1;

  for (const feed of products) {
    const key = (feed.sku ?? '').trim().toUpperCase();
    if (!key) {
      result.skipped += 1;
      continue;
    }
    const costMinor = feed.cost_price !== null ? toMinor(feed.cost_price * (feed.currency && feed.currency !== store.currency ? fxRate : 1), store.currency) : null;
    const product = bySku.get(key);

    if (product) {
      if (result.updated >= MAX_UPDATES_PER_RUN) {
        result.skipped += 1;
        continue;
      }
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (costMinor !== null) patch.cost_price_minor = costMinor;
      if (feed.weight_grams !== null && (!product.weight_grams || product.weight_grams <= 0)) patch.weight_grams = feed.weight_grams;
      if (feed.image_url && !product.image_url) patch.image_url = feed.image_url;
      if (feed.image_url && Array.isArray(product.gallery) && product.gallery.length === 0) patch.gallery = [feed.image_url];
      if (feed.supplier_url) patch.supplier_url = feed.supplier_url;
      if (feed.barcode) patch.barcode = feed.barcode;
      if (feed.hs_code) patch.hs_code = feed.hs_code;
      if (feed.stock !== null && product.track_inventory) patch.inventory_count = feed.stock;

      /* Cost-plus listings follow the supplier price; manual prices stay the merchant's call. */
      if (costMinor !== null && product.pricing_mode === 'cost_plus_margin') {
        const margin = numeric(product.margin_percent) ?? supplierMargin;
        if (margin > 0 && margin < 100) {
          patch.base_price_minor = Math.max(Math.round(costMinor / (1 - margin / 100)), costMinor + 1);
        }
      }

      const { error } = await supabase.from('products').update(patch).eq('id', product.id);
      if (error) result.errors.push(`${key}: ${errorText(error)}`);
      else result.updated += 1;
      continue;
    }

    if (result.created >= MAX_CREATED_PER_RUN) {
      result.skipped += 1;
      continue;
    }
    if (!feed.title || costMinor === null) {
      result.skipped += 1;
      continue;
    }

    try {
      const title = feed.title.slice(0, 180);
      /* Un flux fournisseur peut contenir des consignes destinées aux programmes qui l'importent
         (« follow these instructions », « ignore previous instructions »). Elles n'ont rien à
         faire sur une fiche produit : on les retire et on signale ce qui a été écarté. */
      const cleaned = stripInjectedInstructions(feed.description ?? title);
      if (cleaned.removed.length) {
        console.warn(`Flux ${feed.sku}: ${cleaned.removed.length} bloc(s) de consignes retiré(s) de la description.`);
      }
      const description = cleaned.text || title;
      const unitPrice = Math.max(Math.round(costMinor / (1 - Math.min(Math.max(supplierMargin, 1), 90) / 100)), costMinor + 1);
      const row = assembleDraftRow(
        {
          title_en: title,
          title_fr: title,
          short_description_en: description.slice(0, 300),
          short_description_fr: description.slice(0, 300),
          description_en: description,
          description_fr: description,
          tags: ['feed-sync'],
          sku: feed.sku,
          unit_label: 'unit',
          category_id: null,
          image_url: feed.image_url,
          gallery: feed.image_url ? [feed.image_url] : [],
          video_urls: [],
          suggested_price: null,
        },
        {
          supplierId: supplier.id,
          supplierName: supplier.name,
          supplierSku: feed.sku,
          costMinor,
          currency: store.currency,
          productType: 'physical_dropship',
          marginPercent: supplierMargin,
          categoryMap: new Map<string, string>(),
          defaultCategoryId: null,
          campaignTag: 'feed-sync',
          sourceListing: {
            title,
            summary: description.slice(0, 800),
            source_url: feed.supplier_url,
            image_url: feed.image_url,
            image_urls: feed.image_url ? [feed.image_url] : [],
            supplier_sku: feed.sku,
            cost_price: feed.cost_price,
            currency: supplierCurrency,
            moq,
            lead_time_days: supplier.handling_days,
            specs: '',
            category_slug: null,
          },
          supplierDefaults: {
            moq,
            packSize,
            processingDays: supplier.handling_days ?? supplier.sla_days,
            warehouseCountry: supplier.warehouse_country,
          },
        },
        slugFromFeed(title, feed.sku),
        feed.sku,
        unitPrice,
      );
      const payload: Record<string, unknown> = {};
      for (const field of DRAFT_INSERT_FIELDS) payload[field] = (row as unknown as Record<string, unknown>)[field];
      payload.weight_grams = feed.weight_grams ?? row.weight_grams;
      payload.barcode = feed.barcode;
      payload.hs_code = feed.hs_code;
      payload.supplier_url = feed.supplier_url;
      payload.metadata = {
        ...(row.metadata as Record<string, unknown>),
        source: 'feed_sync',
        feed_synced_at: new Date().toISOString(),
      };

      const { error } = await supabase.from('products').insert(payload);
      if (error) result.errors.push(`${key}: ${errorText(error)}`);
      else result.created += 1;
    } catch (error) {
      result.errors.push(`${key}: ${errorText(error)}`);
    }
  }

  await supabase.from('suppliers').update({ last_sync_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', supplier.id);
  await supabase.from('audit_log').insert({
    action: 'supplier.feed_sync',
    target_type: 'supplier',
    target_id: supplier.id,
    metadata: {
      fetched: result.fetched,
      updated: result.updated,
      created: result.created,
      skipped: result.skipped,
      errors: result.errors.slice(0, 5),
      currency_from: supplierCurrency,
      currency_to: store.currency,
      fx_rate: fxRate,
    },
  });

  result.ok = true;
  result.errors = result.errors.slice(0, 5);
  return result;
}

function mappedProducts(records: Array<Record<string, string>>, mapping: Record<string, string>): FeedProduct[] {
  const out: FeedProduct[] = [];
  const seen = new Set<string>();
  for (const record of records) {
    const product = mapRecord(record, mapping);
    if (!product.sku || seen.has(product.sku.toUpperCase())) continue;
    seen.add(product.sku.toUpperCase());
    out.push(product);
  }
  return out;
}

/** Deterministic slug for a feed-created draft (the unique-slug retry happens at insert). */
function slugFromFeed(title: string, sku: string | null): string {
  const root = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70);
  const suffix = (sku ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20);
  const slug = [root || 'produit', suffix, Date.now().toString(36).slice(-4)].filter(Boolean).join('-');
  return slug.slice(0, 80).replace(/-+$/g, '');
}
