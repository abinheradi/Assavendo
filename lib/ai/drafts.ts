/* Converts a validated research candidate into a bilingual product draft row.
   Drafts are always created with status='draft', visible=false, active=false so they
   only reach the storefront after an administrator reviews and publishes them. */

import { currencyExponent } from '../money';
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
    supplier_sku: string | null;
    cost_price: number | null;
    currency: string | null;
    moq: number | null;
    lead_time_days: number | null;
    specs: string;
    category_slug: string | null;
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

/** Keeps only full http(s) gallery URLs, deduplicated, max 8 items. */
function cleanGallery(values: string[], mainImage: string | null): string[] {
  const out: string[] = [];
  for (const value of values) {
    const url = String(value ?? '').trim();
    if (!/^https?:\/\/\S+$/i.test(url)) continue;
    if (url === mainImage || out.includes(url)) continue;
    out.push(url.slice(0, 1000));
    if (out.length >= 8) break;
  }
  return out;
}

/** Appends the source parameters verbatim so the imported listing keeps what the supplier page displays. */
function withSpecs(description: string, specs: string | undefined, heading: string): string {
  const block = String(specs ?? '').trim();
  if (!block || description.includes(block)) return description;
  return `${description}\n\n${heading}\n${block}`.slice(0, 10000);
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
  const gallery = cleanGallery(content.gallery || [], imageUrl);
  const specs = ctx.sourceListing?.specs;
  const unitLabel = (content.unit_label || 'unit').trim().slice(0, 40) || 'unit';
  return {
    slug,
    sku,
    title_en: content.title_en.slice(0, 180),
    title_fr: (content.title_fr || content.title_en).slice(0, 180),
    short_description_en: content.short_description_en.slice(0, 300),
    short_description_fr: (content.short_description_fr || content.short_description_en).slice(0, 300),
    description_en: withSpecs(content.description_en, specs, 'Parameters (as displayed by the supplier):').slice(0, 10000),
    description_fr: withSpecs(content.description_fr || content.description_en, specs, 'Paramètres (tels qu’affichés par le fournisseur) :').slice(0, 10000),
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
    tags,
    unit_label: unitLabel,
    min_order_quantity: 1,
    order_multiple: 1,
    pack_size: 1,
    tax_class: 'standard',
    cost_price_minor: ctx.costMinor,
    pricing_mode: 'manual',
    margin_percent: ctx.marginPercent > 0 ? Math.round(ctx.marginPercent * 1000) / 1000 : null,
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
      suggested_price: content.suggested_price,
      ai_created_at: new Date().toISOString(),
    },
  };
}

export const DRAFT_INSERT_FIELDS = [
  'slug', 'sku', 'title_en', 'title_fr', 'short_description_en', 'short_description_fr',
  'description_en', 'description_fr', 'base_price_minor', 'base_currency', 'product_type', 'status',
  'visible', 'b2b_only', 'category_id', 'supplier_id', 'image_url', 'gallery', 'tags', 'unit_label',
  'min_order_quantity', 'order_multiple', 'pack_size', 'tax_class', 'cost_price_minor', 'pricing_mode',
  'margin_percent', 'metadata',
] as const;
