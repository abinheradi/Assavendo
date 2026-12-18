/* Converts a validated research candidate into a bilingual product draft row.
   Drafts are always created with status='draft', visible=false, active=false so they
   only reach the storefront after an administrator reviews and publishes them. */

import { currencyExponent } from '../money';
import { extractSpecs } from './specs';
import type { SupabaseClient } from '@supabase/supabase-js';

const SLUG_MAX = 80;

export function slugify(value: string, fallback = 'product'): string {
  const base = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, '');
  return base || fallback;
}

export function toMinor(amount: number | null | undefined, currency: string): number | null {
  if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) return null;
  const value = Number(amount);
  if (value <= 0) return null;
  return Math.round(value * 10 ** currencyExponent(currency));
}

export interface DraftContent {
  title_en: string;
  title_fr: string;
  short_description_en: string;
  short_description_fr: string;
  description_en: string;
  description_fr: string;
  tags: string[];
  sku: string | null;
  unit_label: string;
  category_id: string | null;
  image_url: string | null;
  gallery: string[];
  video_urls?: string[];
  suggested_price: number | null;
}

export interface DraftBuildContext {
  supplierId: string | null;
  supplierName: string;
  supplierSku: string | null;
  costMinor: number | null;
  currency: string;
  productType: string;
  marginPercent: number;
  categoryMap: Map<string, string>;
  defaultCategoryId: string | null;
  campaignTag: string;
  sourceListing?: {
    title: string;
    summary: string;
    source_url: string | null;
    image_url: string | null;
    image_urls?: string[];
    video_urls?: string[];
    supplier_sku: string | null;
    cost_price: number | null;
    currency: string | null;
    moq: number | null;
    lead_time_days: number | null;
    specs: string;
    category_slug: string | null;
  };
  /** Vocabulary of the source: canonical field → labels (suppliers.parameter_mapping). */
  specMapping?: Record<string, string[] | string>;
  /** Defaults configured on the source supplier (multi-supplier settings). */
  supplierDefaults?: {
    moq?: number | null;
    packSize?: number | null;
    processingDays?: number | null;
    warehouseCountry?: string | null;
    warrantyMonths?: number | null;
  };
}

export interface DraftProductRow {
  slug: string;
  sku: string | null;
  title_en: string;
  title_fr: string;
  short_description_en: string;
  short_description_fr: string;
  description_en: string;
  description_fr: string;
  base_price_minor: number;
  base_currency: string;
  product_type: string;
  status: 'draft';
  visible: boolean;
  b2b_only: boolean;
  category_id: string | null;
  supplier_id: string | null;
  image_url: string | null;
  gallery: string[];
  tags: string[];
  unit_label: string;
  min_order_quantity: number;
  order_multiple: number;
  pack_size: number;
  tax_class: string;
  cost_price_minor: number | null;
  pricing_mode: 'manual';
  margin_percent: number | null;
  metadata: Record<string, unknown>;
  weight_grams: number | null;
  length_mm: number | null;
  width_mm: number | null;
  height_mm: number | null;
  hs_code: string | null;
  barcode: string | null;
  origin_country: string | null;
  condition: string | null;
  warranty_months: number | null;
  processing_days: number | null;
  video_urls: string[];
  specs: Record<string, string>;
  supplier_sku: string | null;
  supplier_url: string | null;
}

/** Computes the draft selling price: cost + margin when a cost is known, else the model's suggestion. */
export function computeDraftPrice(
  costMinor: number | null,
  suggested: number | null,
  currency: string,
  marginPercent: number,
  defaultMarginPercent: number,
): number {
  if (costMinor !== null && costMinor > 0) {
    const margin = Math.min(Math.max(marginPercent || defaultMarginPercent || 30, 1), 90);
    return Math.max(Math.round(costMinor / (1 - margin / 100)), costMinor + 1);
  }
  const suggestedMinor = toMinor(suggested, currency);
  return suggestedMinor ?? 0;
}

export function cleanSku(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const value = String(raw).trim().toUpperCase().replace(/[^A-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return value || null;
}

export async function uniqueSlug(supabase: SupabaseClient, base: string): Promise<string> {
  const root = slugify(base);
  let candidate = root;
  for (let i = 2; i <= 50; i++) {
    const { data, error } = await supabase.from('products').select('id').eq('slug', candidate).limit(1).maybeSingle();
    if (error && error.code !== 'PGRST116') {
      // On lookup failure, disambiguate anyway so a duplicate constraint cannot fire.
      return `${root}-${Date.now().toString(36).slice(-4)}`;
    }
    if (!data) return candidate;
    candidate = `${root}-${i}`.slice(0, SLUG_MAX);
  }
  return `${root}-${Date.now().toString(36).slice(-5)}`;
}

export async function uniqueSku(supabase: SupabaseClient, raw: string | null, fallbackPrefix: string): Promise<string | null> {
  let base = cleanSku(raw);
  if (!base) {
    const rand = Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5) || 'AI01';
    base = cleanSku(`${fallbackPrefix}-${rand}`);
  }
  if (!base) return null;
  let candidate = base;
  for (let i = 2; i <= 30; i++) {
    const { data } = await supabase.from('products').select('id').ilike('sku', candidate).limit(1).maybeSingle();
    if (!data) return candidate;
    candidate = `${base.slice(0, 50)}-${i}`;
  }
  return `${base.slice(0, 50)}-${Date.now().toString(36).toUpperCase().slice(-4)}`;
}

/** Keeps only full http(s) media URLs, deduplicated, max `max` items. */
function cleanMedia(values: unknown[], max: number, exclude: string | null): string[] {
  const out: string[] = [];
  for (const value of values) {
    const url = String(value ?? '').trim();
    if (!/^https?:\/\/\S+$/i.test(url)) continue;
    if (exclude && url === exclude) continue;
    if (out.includes(url)) continue;
    out.push(url.slice(0, 1000));
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Removes the supplier's own pricing from customer-facing copy. A published page must never
 * show what we pay: it exposes the margin and confuses the buyer with a currency and a
 * quantity ladder that belong to the source, not to the store.
 */
export function stripSupplierPricing(text: string): string {
  if (!text) return text;
  const sentences = text.split(/(?<=[.!?])\s+/);
  const keep = sentences.filter((sentence) => {
    const mentionsMoney = /(\d[\d\s.,]*)\s*(€|\$|USD|EUR|CNY|RMB|¥|£)/i.test(sentence) || /(€|\$|¥|£)\s?\d/i.test(sentence);
    if (!mentionsMoney) return true;
    /* Keep a sentence about OUR price or a deposit; drop the wholesale ladder. */
    return /(frais de port|shipping|livraison|delivery|acompte|deposit|rembours|refund)/i.test(sentence) === false
      && !/(unité|unit|pièce|piece|pcs|à partir de|from \d|minimum order|commande minimum|moq)/i.test(sentence);
  });
  return keep.join(' ').replace(/\s{2,}/g, ' ').trim();
}

/** Appends the source parameters verbatim so the imported listing keeps what the supplier page displays. */
function withSpecs(description: string, specs: string | undefined, heading: string): string {
  const block = String(specs ?? '').trim();
  if (!block || description.includes(block)) return description;
  return `${description}\n\n${heading}\n${block}`.slice(0, 10000);
}

/**
 * A published product must always carry a long description. The copywriting provider
 * regularly fails (JSON truncation, provider outage) and the fallback used to keep only the
 * one-line summary, which reached the storefront as an empty description. This rebuilds a
 * usable body from the listing itself whenever the model copy is missing or too short.
 */
export function buildDescription(
  primary: string,
  title: string,
  summary: string,
  specs: string | undefined,
  heading: string,
  minimum = 240,
): string {
  let body = String(primary ?? '').trim();
  const fallback = [String(title ?? '').trim(), String(summary ?? '').trim()].filter(Boolean).join('\n\n');
  if (body.length < minimum) {
    body = body ? `${body}\n\n${fallback}`.trim() : fallback;
  }
  if (!body) body = String(title ?? '').trim();
  return withSpecs(stripSupplierPricing(body), specs, heading).slice(0, 10000);
}

export function assembleDraftRow(
  content: DraftContent,
  ctx: DraftBuildContext,
  slug: string,
  sku: string | null,
  basePriceMinor: number,
): DraftProductRow {
  const categoryId = (content.category_id && ctx.categoryMap.has(content.category_id) ? content.category_id : null)
    ?? (content.category_id ? ctx.categoryMap.get(content.category_id) ?? null : null)
    ?? ctx.defaultCategoryId;
  const tags = Array.from(new Set([...(content.tags || []), ctx.campaignTag].map((t) => String(t).trim().toLowerCase().replace(/\s+/g, '-').slice(0, 40)).filter(Boolean))).slice(0, 20);
  const imageUrl = content.image_url && /^https?:\/\/\S+$/i.test(content.image_url) ? content.image_url.slice(0, 1000) : null;
  const listing = ctx.sourceListing;
  const specsText = listing?.specs ?? '';
  const extracted = extractSpecs(specsText, listing?.summary ?? content.short_description_en, ctx.specMapping);
  /* Every image the source page displayed, plus whatever the copy contains. */
  const gallery = cleanMedia([...(content.gallery ?? []), ...(listing?.image_urls ?? [])], 20, imageUrl);
  const videoUrls = cleanMedia([...(content.video_urls ?? []), ...(listing?.video_urls ?? [])], 4, null);
  const unitLabel = (content.unit_label || 'unit').trim().slice(0, 40) || 'unit';
  const defaults = ctx.supplierDefaults;
  const moq = Math.max(1, Math.round(Number(listing?.moq ?? extracted.moq ?? defaults?.moq ?? 1) || 1));
  const packSize = Math.max(1, Math.round(Number(extracted.pack_size ?? defaults?.packSize ?? 1) || 1));
  const processingDays = listing?.lead_time_days ?? defaults?.processingDays ?? null;
  const warrantyMonths = extracted.warranty_months ?? defaults?.warrantyMonths ?? null;
  const originCountry = extracted.origin_country ?? defaults?.warehouseCountry ?? null;
  return {
    slug,
    sku,
    title_en: content.title_en.slice(0, 180),
    title_fr: (content.title_fr || content.title_en).slice(0, 180),
    short_description_en: content.short_description_en.slice(0, 300),
    short_description_fr: (content.short_description_fr || content.short_description_en).slice(0, 300),
    description_en: buildDescription(content.description_en, content.title_en, listing?.summary ?? content.short_description_en, specsText, 'Technical specifications'),
    description_fr: buildDescription(content.description_fr, content.title_fr || content.title_en, listing?.summary ?? content.short_description_fr ?? content.short_description_en, specsText, 'Caractéristiques techniques'),
    base_price_minor: Math.max(0, Math.round(basePriceMinor)),
    base_currency: ctx.currency,
    product_type: ctx.productType,
    status: 'draft',
    visible: false,
    b2b_only: false,
    category_id: categoryId,
    supplier_id: ctx.supplierId,
    image_url: imageUrl,
    gallery,
    video_urls: videoUrls,
    tags,
    unit_label: unitLabel,
    min_order_quantity: moq,
    order_multiple: packSize,
    pack_size: packSize,
    tax_class: 'standard',
    cost_price_minor: ctx.costMinor,
    pricing_mode: 'manual',
    margin_percent: ctx.marginPercent > 0 ? Math.round(ctx.marginPercent * 1000) / 1000 : null,
    weight_grams: extracted.weight_grams,
    length_mm: extracted.length_mm,
    width_mm: extracted.width_mm,
    height_mm: extracted.height_mm,
    hs_code: extracted.hs_code,
    barcode: extracted.barcode,
    origin_country: originCountry,
    condition: 'new',
    warranty_months: warrantyMonths,
    processing_days: processingDays,
    specs: extracted.attributes,
    supplier_sku: listing?.supplier_sku ?? ctx.supplierSku ?? null,
    supplier_url: listing?.source_url && /^https?:\/\//i.test(listing.source_url) ? listing.source_url.slice(0, 2000) : null,
    metadata: {
      source: 'ai_automation',
      draft: true,
      supplier_name: ctx.supplierName,
      supplier_sku: ctx.supplierSku,
      ai_source_listing: ctx.sourceListing ? {
        ...ctx.sourceListing,
        verification_status: 'unverified_ai_research',
        source_url: ctx.sourceListing.source_url && /^https?:\/\//i.test(ctx.sourceListing.source_url) ? ctx.sourceListing.source_url.slice(0, 2000) : null,
        image_url: ctx.sourceListing.image_url && /^https?:\/\//i.test(ctx.sourceListing.image_url) ? ctx.sourceListing.image_url.slice(0, 2000) : null,
      } : null,
      extracted_parameters: {
        weight_grams: extracted.weight_grams,
        dimensions_mm: [extracted.length_mm, extracted.width_mm, extracted.height_mm],
        origin_country: extracted.origin_country,
        warranty_months: extracted.warranty_months,
        moq: extracted.moq,
        pack_size: extracted.pack_size,
      },
      suggested_price: content.suggested_price,
      ai_created_at: new Date().toISOString(),
    },
  };
}

export const DRAFT_INSERT_FIELDS = [
  'slug', 'sku', 'title_en', 'title_fr', 'short_description_en', 'short_description_fr',
  'description_en', 'description_fr', 'base_price_minor', 'base_currency', 'product_type', 'status',
  'visible', 'b2b_only', 'category_id', 'supplier_id', 'image_url', 'gallery', 'video_urls', 'tags', 'unit_label',
  'min_order_quantity', 'order_multiple', 'pack_size', 'tax_class', 'cost_price_minor', 'pricing_mode',
  'margin_percent', 'metadata', 'weight_grams', 'length_mm', 'width_mm', 'height_mm', 'hs_code',
  'barcode', 'origin_country', 'condition', 'warranty_months', 'processing_days', 'specs',
  'supplier_sku', 'supplier_url',
] as const;

/* -------------------------------------------------------------------------- */
/* Volume price tiers & variants                                              */
/* -------------------------------------------------------------------------- */

export interface TierRow {
  min_quantity: number;
  max_quantity: number | null;
  unit_price_minor: number;
}

export interface VariantRow {
  name_en: string;
  name_fr: string;
  sku: string | null;
  position: number;
  attributes: Record<string, string>;
}

const WORD_FR: Record<string, string> = {
  black: 'noir', white: 'blanc', grey: 'gris', gray: 'gris', silver: 'argent', gold: 'or',
  blue: 'bleu', red: 'rouge', green: 'vert', pink: 'rose', purple: 'violet', orange: 'orange',
  yellow: 'jaune', brown: 'marron', beige: 'beige', transparent: 'transparent', clear: 'transparent',
  small: 'petit', medium: 'moyen', large: 'grand', mini: 'mini', short: 'court', long: 'long',
  usb: 'USB', wireless: 'sans fil', wired: 'filaire', rechargeable: 'rechargeable',
};

/** Best-effort French label for common variant values (colour, size, connection). */
export function frenchVariantName(name: string): string {
  const words = name.split(/\s+/).map((word) => {
    const key = word.toLowerCase().replace(/[^a-z]/g, '');
    const translated = WORD_FR[key];
    if (!translated) return word;
    return translated === 'USB' ? 'USB' : translated;
  });
  return words.join(' ');
}

/**
 * Keeps a usable volume ladder from the supplier listing.
 * A tier is only kept when it is *below* the single-unit price and stays above half of it:
 * publishing a wrong volume price would sell at a loss, so doubtful ladders are dropped.
 */
export function buildTierRows(
  raw: Array<{ min_quantity: number; max_quantity: number | null; unit_price: number }> | undefined,
  options: { unitPriceMinor: number; fxRate: number; currency: string; minOrderQuantity?: number },
): TierRow[] {
  if (!raw?.length || options.unitPriceMinor <= 0) return [];
  const exponent = currencyExponent(options.currency);
  const rows: TierRow[] = [];
  for (const tier of raw.slice(0, 5)) {
    const min = Math.floor(Number(tier.min_quantity));
    const price = Number(tier.unit_price);
    if (!Number.isFinite(min) || !Number.isFinite(price) || min < 2 || price <= 0) continue;
    if (options.minOrderQuantity !== undefined && min <= options.minOrderQuantity) continue;
    const minor = Math.round(price * (options.fxRate > 0 ? options.fxRate : 1) * 10 ** exponent);
    if (minor <= 0) continue;
    if (minor >= options.unitPriceMinor) continue;
    if (minor < Math.round(options.unitPriceMinor * 0.5)) continue;
    const max = tier.max_quantity === null || tier.max_quantity === undefined ? null : Math.floor(Number(tier.max_quantity));
    rows.push({ min_quantity: min, max_quantity: max !== null && max >= min ? max : null, unit_price_minor: minor });
  }
  rows.sort((a, b) => a.min_quantity - b.min_quantity);
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].unit_price_minor >= rows[i - 1].unit_price_minor) return [];
  }
  return rows;
}

/** Normalises supplier options into storefront variants (max 12, deduplicated, French label). */
export function buildVariantRows(
  raw: Array<{ name: string; sku?: string | null; price?: number | null }> | undefined,
  supplierSku: string | null,
): VariantRow[] {
  if (!raw?.length) return [];
  const rows: VariantRow[] = [];
  const seen = new Set<string>();
  for (const variant of raw) {
    const name = String(variant.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    rows.push({
      name_en: name,
      name_fr: frenchVariantName(name).slice(0, 120),
      sku: cleanSku(variant.sku) ?? (supplierSku ? cleanSku(`${supplierSku}-${name}`) : null),
      position: rows.length,
      attributes: {},
    });
    if (rows.length >= 12) break;
  }
  return rows;
}
