/* Prompt builders, JSON schemas and tolerant result normalisers for AI runs. */

import { asNumber, asString, asStringList, asUrl } from './json';
import { describeCountries } from '../commerce/regions';
import type { ChatMessage } from './adapters';
import type { DraftItem, ResearchCandidate } from './types';

export interface SupplierProfile {
  id: string | null;
  name: string;
  regions: string[];
  sla_days: number | null;
  website?: string | null;
  /** Per-source integration settings (see supabase/migrations/20261218120000_product_supplier_settings.sql). */
  adapter?: string | null;
  currency?: string | null;
  default_margin_percent?: number | null;
  default_moq?: number | null;
  default_pack_size?: number | null;
  warehouse_country?: string | null;
  handling_days?: number | null;
  /** Canonical field → labels used by this source (suppliers.parameter_mapping). */
  parameter_mapping?: Record<string, string[]> | null;
}

export interface CategoryOption {
  id: string;
  slug: string;
  name_en: string;
  name_fr: string;
  /** Role of the category: it decides what a listing in it actually is. */
  product_type?: string | null;
  unit_label?: string | null;
}

export interface ResearchPromptInput {
  supplier: SupplierProfile | null;
  otherSuppliers: SupplierProfile[];
  categories: CategoryOption[];
  brief: string;
  count: number;
  productType: string;
  currency: string;
  storeCountry: string;
  language: 'fr' | 'en';
}

const RESEARCH_JSON_SHAPE =
  '{"summary": string, "candidates": [{"title": string, "summary": string, "source_url": string|null, "image_url": string|null, "image_urls": [string], "video_urls": [string], "supplier_sku": string|null, "cost_price": number|null, "currency": string|null, "moq": integer|null, "lead_time_days": integer|null, "specs": string, "category_slug": string|null, "price_tiers": [{"min_quantity": integer, "max_quantity": integer|null, "unit_price": number}], "variants": [{"name": string, "sku": string|null, "price": number|null}]}]}';

function supplierBlock(s: SupplierProfile): string {
  const parts = [`- ${s.name}`];
  if (s.regions.length) parts.push(`ships to: ${describeCountries(s.regions, 'en', 12)}`);
  if (s.sla_days !== null && s.sla_days !== undefined) parts.push(`fulfilment SLA: ${s.sla_days} days`);
  if (s.website) parts.push(`website/catalogue: ${s.website}`);
  if (s.warehouse_country) parts.push(`ships from: ${s.warehouse_country}`);
  if (s.currency) parts.push(`billing currency: ${s.currency}`);
  if (s.default_moq && s.default_moq > 1) parts.push(`minimum order: ${s.default_moq}`);
  return parts.join(' — ');
}

function categoryBlock(categories: CategoryOption[]): string {
  if (!categories.length) return '(no categories configured — use null)';
  return categories.map((c) => `- ${c.slug} (${c.name_en} / ${c.name_fr})`).join('\n');
}

function productTypeLabel(type: string): string {
  switch (type) {
    case 'physical_dropship': return 'physical product dropshipped by the supplier';
    case 'digital_download': return 'digital download';
    case 'digital_license': return 'digital licence';
    case 'digital_subscription': return 'digital subscription';
    case 'web_service': return 'web service';
    case 'bundle': return 'bundle';
    default: return type;
  }
}

export function buildResearchMessages(input: ResearchPromptInput): ChatMessage[] {
  const fr = input.language === 'fr';
  const system = [
    'You are the product sourcing assistant for Assavendo, an international e-commerce store selling digital products, web services and dropshipped physical goods.',
    `The store is based in ${input.storeCountry}; its accounting currency is ${input.currency}; its storefront is bilingual French/English.`,
    'Your task: propose product candidates that match the supplier profile and the merchant brief you receive.',
    'Rules:',
    '- Never invent supplier SKUs, prices or URLs. Use null whenever a value is not known with confidence.',
    '- cost_price is the supplier unit cost as a number in the supplier currency (e.g. 12.5). currency is a 3-letter ISO code.',
    '- source_url and image_url must be full http(s) URLs or null.',
    '- image_url is the main product image; image_urls lists EVERY product image shown on the source page (up to 8, main image first, full http(s) URLs); video_urls lists every product video shown on the page (mp4/webm URLs), [] when there is none.',
    '- specs must reproduce the product parameters exactly as the source page displays them: one "name: value" line per parameter, same order, no summarising, no translation, no invented values. An empty string only when the page shows no parameters.',
    '- price_tiers reproduces the volume price ladder published on the page (min_quantity, max_quantity or null, unit_price in the same currency as cost_price). Use [] when the page shows no ladder, never invent a discount.',
    '- variants lists the options the page actually offers (colour, size, capacity…), with sku and price when displayed. Use [] for a product sold in a single version.',
    '- category_slug must be one of the slugs provided, or null.',
    `- Return between 1 and ${input.count} candidates, the most relevant first.`,
    `- Titles and summaries must be written in ${fr ? 'French' : 'English'}.`,
    '- Reply with ONE JSON object and nothing else (no markdown, no commentary, no code fence) using exactly this shape:',
    RESEARCH_JSON_SHAPE,
    '- The reply must be valid JSON parseable by JSON.parse: double quotes only, no trailing comma.',
  ].join('\n');

  const lines: string[] = [];
  lines.push(`Merchant brief: ${input.brief || '(none — base the selection on the supplier profile)'}`);
  lines.push(`Requested product type: ${productTypeLabel(input.productType)}`);
  lines.push(`Number of candidates requested: ${input.count}`);
  if (input.supplier) {
    lines.push('Selected supplier:');
    lines.push(supplierBlock(input.supplier));
  } else if (input.otherSuppliers.length) {
    lines.push('Configured suppliers (choose products that fit one of them; mention the supplier name in specs):');
    lines.push(input.otherSuppliers.map(supplierBlock).join('\n'));
  } else {
    lines.push('No supplier is configured; propose generic product candidates that fit the brief.');
  }
  lines.push('Available categories (slug — English / French):');
  lines.push(categoryBlock(input.categories));
  lines.push(`Answer in ${fr ? 'French' : 'English'} fields.`);
  return [
    { role: 'system', content: system },
    { role: 'user', content: lines.join('\n\n') },
  ];
}

/**
 * Manus accepts only a strict JSON Schema subset: every object must declare
 * `additionalProperties: false` and list *all* its properties in `required`
 * (optional fields use nullable types). One forgotten key made every task.create
 * fail with a generic "unexpected error from node server", so the rule is now
 * enforced mechanically instead of by hand.
 */
function strictSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const node: Record<string, unknown> = { ...schema };
  const props = node.properties as Record<string, Record<string, unknown>> | undefined;
  if (props && typeof props === 'object') {
    const nextProps: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(props)) {
      nextProps[key] = value && typeof value === 'object' && !Array.isArray(value)
        ? strictSchema(value as Record<string, unknown>)
        : value;
    }
    node.properties = nextProps;
    node.required = Object.keys(nextProps);
    node.additionalProperties = false;
  }
  const items = node.items as Record<string, unknown> | undefined;
  if (items && typeof items === 'object' && !Array.isArray(items)) node.items = strictSchema(items);
  return node;
}

function manusSchemaCandidate(): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      title: { type: 'string' },
      summary: { type: 'string' },
      source_url: { type: ['string', 'null'] },
      image_url: { type: ['string', 'null'] },
      image_urls: { type: 'array', items: { type: 'string' } },
      video_urls: { type: 'array', items: { type: 'string' } },
      supplier_sku: { type: ['string', 'null'] },
      cost_price: { type: ['number', 'null'] },
      currency: { type: ['string', 'null'] },
      moq: { type: ['integer', 'null'] },
      lead_time_days: { type: ['integer', 'null'] },
      specs: { type: 'string' },
      category_slug: { type: ['string', 'null'] },
      price_tiers: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            min_quantity: { type: 'integer' },
            max_quantity: { type: ['integer', 'null'] },
            unit_price: { type: 'number' },
          },
        },
      },
      variants: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            sku: { type: ['string', 'null'] },
            price: { type: ['number', 'null'] },
          },
        },
      },
    },
  };
}

export function researchStructuredSchema(): Record<string, unknown> {
  return strictSchema({
    type: 'object',
    properties: {
      summary: { type: ['string', 'null'] },
      candidates: { type: 'array', items: manusSchemaCandidate() },
    },
  });
}

export function buildManusResearchPrompt(input: ResearchPromptInput): string {
  const fr = input.language === 'fr';
  const lines: string[] = [];
  lines.push('You are researching products for Assavendo, an international e-commerce store (digital products, web services, dropshipped physical goods).');
  lines.push(`Store country: ${input.storeCountry}. Accounting currency: ${input.currency}. Storefront languages: French and English.`);
  lines.push('');
  lines.push(`Merchant brief: ${input.brief || '(none — base the selection on the supplier profile)'}`);
  lines.push(`Requested product type: ${productTypeLabel(input.productType)}`);
  lines.push(`Find exactly ${input.count} realistic product candidates (or fewer if the catalogue is small).`);
  if (input.supplier) {
    lines.push('');
    lines.push(`Selected supplier: ${supplierBlock(input.supplier)}`);
    lines.push('Browse the web for this supplier\'s public catalogue or product pages, using any URL or domain name mentioned in the brief.');
  } else if (input.otherSuppliers.length) {
    lines.push('');
    lines.push('Configured suppliers:');
    lines.push(input.otherSuppliers.map(supplierBlock).join('\n'));
  }
  lines.push('');
  lines.push('Available categories (slug — English / French):');
  lines.push(categoryBlock(input.categories));
  lines.push('');
  lines.push('Instructions:');
  lines.push('- Only read public pages. Do not log in, purchase, subscribe, send messages or submit any form.');
  lines.push('- Every candidate must be a real product you found; quote its public product page in source_url when available and its supplier SKU when visible.');
  lines.push('- cost_price is the supplier unit price as a number in the supplier currency (3-letter ISO code). Use null when the price is not public.');
  lines.push('- moq is the minimum order quantity if stated, else null. lead_time_days is the fulfilment time in days if stated, else null.');
  lines.push(`- Write title and summary in ${fr ? 'French' : 'English'}.`);
  lines.push('- image_url is the main product image; image_urls lists EVERY product image shown on the source page (up to 8, main image first, full http(s) URLs); video_urls lists every product video shown on the page (mp4/webm URLs).');
  lines.push('- specs must reproduce the product parameters exactly as the source page displays them: one "name: value" line per parameter, same order, no summarising, no translation, no invented values.');
  lines.push('- price_tiers reproduces the volume price ladder of the page (min_quantity, max_quantity, unit_price in the cost_price currency); [] when there is none.');
  lines.push('- variants lists the options the page actually sells (colour, size…); [] for a single-version product.');
  lines.push('- Work fully autonomously: never request confirmation, never ask the user a question, never wait for approval. If a detail is missing, use null and finish.');
  lines.push('- Budget: aim to finish in under 5 minutes; the task is abandoned after that and the merchant is charged for nothing.');
  lines.push('- Finish with the structured output result once your candidate list is complete.');
  lines.push('- If structured output is not available, end with ONE JSON object {"summary":"…","candidates":[…]} as the final message, with no markdown fence.');
  return lines.join('\n');
}

export function buildDraftMessages(
  candidates: ResearchCandidate[],
  ctx: { supplierName: string | null; currency: string; categories: CategoryOption[]; language: 'fr' | 'en' },
): ChatMessage[] {
  const fr = ctx.language === 'fr';
  const system = [
    'You are the bilingual copywriter for Assavendo, an international e-commerce store (French/English).',
    'You receive product candidates from supplier research and must prepare a complete product draft for each one.',
    'Rules:',
    '- title_en and title_fr: at most 90 characters, natural and commercial, no keyword stuffing, no ALL CAPS.',
    '- short_description_en / short_description_fr: one sentence, at most 160 characters.',
    '- description_en / description_fr: 60 to 100 words in a neutral professional tone, 2 short paragraphs separated by a blank line. No HTML, no markdown.',
    '- title_fr must be a real French title: never copy title_en, never leave both identical.',
    '- Never invent certifications, warranties, brand claims or measurements that are not in the candidate.',
    '- Never quote the supplier price, the wholesale ladder or the minimum order quantity in the title or the descriptions: the buyer reads our retail page, not the supplier listing. Write about use, materials, dimensions and compatibility only.',
    '- Write like a shop owner describing the object once, for a buyer who is deciding: concrete facts, plain sentences, no marketing superlatives ("revolutionary", "must-have", "perfect for everyone"), no lists of adjectives, no exclamation marks.',
    '- tags: 3 to 5 lowercase keywords, ASCII only, single words or joined with hyphens.',
    '- sku: short uppercase code (letters, digits, hyphens) or null. unit_label: "unit", "piece", "pack", "license" or "hour".',
    `- suggested_price: retail price suggestion as a number in ${ctx.currency}, only if the cost is unknown; otherwise null.`,
    '- category_slug must be one of the provided slugs or null.',
    '- Keep the exact same order and 1-based "index" as the candidates.',
    '- French copy uses proper French typography (apostrophes, accents). Do not translate brand names.',
    '- Keep the reply compact: the whole JSON must fit in the response budget, so favour short sentences over long ones.',
    '- Reply with ONE JSON object and nothing else (no markdown, no commentary, no code fence):',
    '{"drafts": [{"index": 1, "title_en": "", "title_fr": "", "short_description_en": "", "short_description_fr": "", "description_en": "", "description_fr": "", "tags": [""], "sku": null, "unit_label": "unit", "category_slug": null, "suggested_price": null, "image_url": null}]}',
  ].join('\n');
  const payload = candidates.map((c, i) => ({
    index: i + 1,
    title: c.title,
    summary: c.summary,
    specs: c.specs,
    supplier: ctx.supplierName,
    supplier_sku: c.supplier_sku,
    cost_price: c.cost_price,
    currency: c.currency,
    moq: c.moq,
    lead_time_days: c.lead_time_days,
    category_slug: c.category_slug,
    source_url: c.source_url,
    image_url: c.image_url,
    image_urls: c.image_urls ?? [],
  }));
  const user = [
    `Write the drafts in English and French (the storefront is bilingual); the merchant's working language is ${fr ? 'French' : 'English'}.`,
    'Available categories (slug — English / French):',
    categoryBlock(ctx.categories),
    `Candidates (JSON): ${JSON.stringify(payload)}`,
  ].join('\n\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export interface AuditCandidate {
  title: string;
  summary: string;
  specs: string;
  cost_price: number | null;
  currency: string | null;
  moq: number | null;
  source_url: string | null;
  supplier_name?: string | null;
}

export interface AuditDraft {
  index: number;
  title_en: string;
  title_fr: string;
  short_description_en: string;
  short_description_fr: string;
  description_en: string;
  description_fr: string;
  tags: string[];
  sku: string | null;
  unit_label: string;
  suggested_price: number | null;
  category_slug: string | null;
  image_url: string | null;
  raw: Record<string, unknown>;
}

/** Self-review prompt: a second provider checks the drafts before rows are created. */
export function buildAuditMessages(
  candidates: Array<{ candidate: ResearchCandidate; draft: DraftItem }>,
  ctx: { currency: string; categories: CategoryOption[] },
): ChatMessage[] {
  const system = [
    'You are the quality reviewer for Assavendo, a bilingual (French/English) e-commerce store.',
    'You receive research candidates and the product drafts prepared from them. Check every draft for:',
    '- factual claims, certifications, warranties, measurements or brand names that are NOT supported by the candidate (hallucinations) — remove them;',
    '- a missing or wrong translation between the English and French fields;',
    '- HTML or markdown markup, keyword stuffing, ALL CAPS titles, empty or duplicated copy;',
    '- tags or a category that do not match the product;',
    '- a missing title_en/title_fr/short_description_en/fr/description_en/fr.',
    'Rewrite only what is needed; keep good copy untouched and never add new facts.',
    'Rules:',
    `- suggested_price is a retail price in ${ctx.currency} (number) or null when the cost is known.`,
    '- category_slug must be one of the provided slugs or null.',
    '- Keep the exact same 1-based "index" as the drafts you receive, same order, same count.',
    '- Reply with ONE JSON object and nothing else (no markdown, no commentary, no code fence):',
    '{"drafts": [{"index": 1, "title_en": "", "title_fr": "", "short_description_en": "", "short_description_fr": "", "description_en": "", "description_fr": "", "tags": [""], "sku": null, "unit_label": "unit", "category_slug": null, "suggested_price": null, "image_url": null, "changes": "short note or empty"}]}',
  ].join('\n');
  const payload = candidates.map((entry, i) => ({
    index: i + 1,
    candidate: {
      title: entry.candidate.title,
      summary: entry.candidate.summary,
      specs: entry.candidate.specs,
      cost_price: entry.candidate.cost_price,
      currency: entry.candidate.currency,
      moq: entry.candidate.moq,
      source_url: entry.candidate.source_url,
    },
    draft: {
      title_en: entry.draft.title_en,
      title_fr: entry.draft.title_fr,
      short_description_en: entry.draft.short_description_en,
      short_description_fr: entry.draft.short_description_fr,
      description_en: entry.draft.description_en,
      description_fr: entry.draft.description_fr,
      tags: entry.draft.tags,
      sku: entry.draft.sku,
      unit_label: entry.draft.unit_label,
      category_slug: entry.draft.category_slug,
      suggested_price: entry.draft.suggested_price,
      image_url: entry.draft.image_url,
    },
  }));
  const user = [
    'Available categories (slug — English / French):',
    categoryBlock(ctx.categories),
    `Items to review (JSON): ${JSON.stringify(payload)}`,
  ].join('\n\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export interface AuditResult {
  drafts: AuditDraft[];
  changes: string[];
}

/** Tolerant audit parsing: invalid fields fall back to the original draft value. */
export function normalizeAuditResult(raw: Record<string, unknown> | null, originals: DraftItem[]): AuditResult | null {
  if (!raw) return null;
  const list = pickArray(raw, ['drafts', 'products', 'items', 'results']);
  if (!list.length) return null;
  const byIndex = new Map<number, Record<string, unknown>>();
  const positional: Record<string, unknown>[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    positional.push(item);
    const idx = asNumber(item.index ?? item.id);
    if (idx !== null && idx >= 1) byIndex.set(Math.floor(idx), item);
  }
  const changes: string[] = [];
  const drafts: AuditDraft[] = originals.map((orig, i) => {
    const item = (byIndex.get(i + 1) ?? positional[i] ?? {}) as Record<string, unknown>;
    const change = plainText(item.changes ?? item.change ?? item.note, 200);
    if (change) changes.push(`${orig.title_en.slice(0, 60)}: ${change}`);
    const titleEn = plainText(item.title_en, 90) || orig.title_en;
    const titleFr = plainText(item.title_fr, 90) || orig.title_fr;
    const shortEn = plainText(item.short_description_en, 160) || orig.short_description_en;
    const shortFr = plainText(item.short_description_fr, 160) || orig.short_description_fr;
    const descEn = plainText(item.description_en, 4000) || orig.description_en;
    const descFr = plainText(item.description_fr, 4000) || orig.description_fr;
    const tags = asStringList(item.tags, 8, 40);
    const unitRaw = asString(item.unit_label ?? item.unit, 20).toLowerCase().replace(/[^a-z]/g, '');
    const UNITS = ['unit', 'piece', 'pack', 'set', 'license', 'month', 'hour', 'project', 'download', 'bundle'];
    const suggested = asNumber(item.suggested_price ?? item.price);
    return {
      index: i + 1,
      title_en: titleEn,
      title_fr: titleFr,
      short_description_en: shortEn,
      short_description_fr: shortFr,
      description_en: descEn,
      description_fr: descFr,
      tags: tags.length ? tags : orig.tags,
      sku: asString(item.sku, 60) || orig.sku,
      unit_label: UNITS.includes(unitRaw) ? unitRaw : orig.unit_label,
      suggested_price: suggested !== null && suggested > 0 ? Math.round(suggested * 100) / 100 : orig.suggested_price,
      category_slug: cleanSlug(item.category_slug ?? item.category, 80) ?? orig.category_slug,
      image_url: asUrl(item.image_url ?? item.image) ?? orig.image_url,
      raw: item,
    };
  });
  return { drafts, changes };
}


/* -------------------------------------------------------------------------- */
/* Normalisers                                                                */
/* -------------------------------------------------------------------------- */

/** Strips HTML tags/entities that some models wrap around plain-text copy. */
function plainText(value: unknown, max = 4000): string {
  const s = asString(value, max * 2);
  if (!s) return '';
  if (!/[<&]/.test(s)) return s.slice(0, max);
  return s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

function cleanSlug(value: unknown, max = 80): string | null {
  const raw = asString(value, max);
  if (!raw) return null;
  const slug = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max);
  return slug || null;
}

function pickArray(raw: Record<string, unknown>, keys: string[]): unknown[] {
  for (const key of keys) {
    const value = raw[key];
    if (Array.isArray(value)) return value;
  }
  return [];
}

export function normalizeResearchResult(raw: Record<string, unknown> | null, limit: number): { summary: string; candidates: ResearchCandidate[] } {
  if (!raw) return { summary: '', candidates: [] };
  const list = pickArray(raw, ['candidates', 'products', 'items', 'results']);
  const candidates: ResearchCandidate[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const title = asString(item.title ?? item.name ?? item.product, 180);
    if (!title) continue;
    const currencyRaw = asString(item.currency, 3).toUpperCase();
    const cost = asNumber(item.cost_price ?? item.cost ?? item.price);
    const moqRaw = asNumber(item.moq ?? item.min_order_quantity);
    const leadRaw = asNumber(item.lead_time_days ?? item.lead_time ?? item.delivery_days);
    const mainImage = asUrl(item.image_url ?? item.image ?? item.imageUrl);
    const rawImages = pickArray(item, ['image_urls', 'images', 'image_list']);
    const rawVideos = pickArray(item, ['video_urls', 'videos', 'video_list']);
    const imageUrls: string[] = [];
    if (mainImage) imageUrls.push(mainImage);
    for (const entry of rawImages) {
      const url = asUrl(entry);
      if (url && !imageUrls.includes(url) && imageUrls.length < 6) imageUrls.push(url);
    }
    const videoUrls: string[] = [];
    for (const entry of rawVideos) {
      const url = asUrl(entry);
      if (!url || !/^https?:\/\//i.test(url)) continue;
      if (videoUrls.includes(url) || videoUrls.length >= 4) continue;
      if (!/mp4|webm|m3u8|mov|video/i.test(url)) continue;
      videoUrls.push(url);
    }
    /* Volume ladder: ordered, bounded and never negative — a bad tier would change the selling price. */
    const priceTiers: Array<{ min_quantity: number; max_quantity: number | null; unit_price: number }> = [];
    for (const entry of pickArray(item, ['price_tiers', 'tiers', 'price_breaks', 'quantity_prices'])) {
      if (!entry || typeof entry !== 'object') continue;
      const tier = entry as Record<string, unknown>;
      const min = asNumber(tier.min_quantity ?? tier.min ?? tier.from);
      const max = asNumber(tier.max_quantity ?? tier.max ?? tier.to);
      const unit = asNumber(tier.unit_price ?? tier.price ?? tier.value);
      if (min === null || unit === null) continue;
      if (min < 1 || min > 100_000 || unit <= 0 || unit > 1_000_000) continue;
      if (max !== null && (max < min || max > 100_000)) continue;
      priceTiers.push({ min_quantity: Math.floor(min), max_quantity: max === null ? null : Math.floor(max), unit_price: Math.round(unit * 100) / 100 });
      if (priceTiers.length >= 5) break;
    }
    priceTiers.sort((a, b) => a.min_quantity - b.min_quantity);

    const variants: Array<{ name: string; sku: string | null; price: number | null }> = [];
    const seenVariants = new Set<string>();
    for (const entry of pickArray(item, ['variants', 'options', 'variant_list'])) {
      if (!entry || typeof entry !== 'object') continue;
      const variant = entry as Record<string, unknown>;
      const name = plainText(variant.name ?? variant.title ?? variant.value, 120).replace(/\s+/g, ' ').trim();
      if (!name || seenVariants.has(name.toLowerCase())) continue;
      seenVariants.add(name.toLowerCase());
      const price = asNumber(variant.price ?? variant.unit_price);
      variants.push({
        name: name.slice(0, 120),
        sku: asString(variant.sku, 60) || null,
        price: price !== null && price > 0 && price <= 1_000_000 ? Math.round(price * 100) / 100 : null,
      });
      if (variants.length >= 20) break;
    }

    candidates.push({
      title,
      summary: plainText(item.summary ?? item.description ?? item.short_description, 800),
      source_url: asUrl(item.source_url ?? item.url ?? item.link),
      image_url: mainImage,
      image_urls: imageUrls,
      video_urls: videoUrls,
      supplier_sku: asString(item.supplier_sku ?? item.sku, 60) || null,
      cost_price: cost !== null && cost > 0 ? Math.round(cost * 100) / 100 : null,
      currency: /^[A-Z]{3}$/.test(currencyRaw) ? currencyRaw : null,
      moq: moqRaw !== null && moqRaw > 0 ? Math.floor(moqRaw) : null,
      lead_time_days: leadRaw !== null && leadRaw >= 0 && leadRaw <= 365 ? Math.floor(leadRaw) : null,
      specs: plainText(item.specs ?? item.specifications ?? item.details, 1200),
      category_slug: cleanSlug(item.category_slug ?? item.category, 80),
      price_tiers: priceTiers,
      variants,
    });
    if (candidates.length >= limit) break;
  }
  return { summary: asString(raw.summary ?? raw.notes ?? raw.answer, 1500), candidates };
}

export function normalizeDraftResult(raw: Record<string, unknown> | null, candidates: ResearchCandidate[]): DraftItem[] {
  const list = raw ? pickArray(raw, ['drafts', 'products', 'items', 'results']) : [];
  const byIndex = new Map<number, Record<string, unknown>>();
  const positional: Record<string, unknown>[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    positional.push(item);
    const idx = asNumber(item.index ?? item.id);
    if (idx !== null && idx >= 1) byIndex.set(Math.floor(idx), item);
  }
  const UNITS = ['unit', 'piece', 'pack', 'set', 'license', 'month', 'hour', 'project', 'download', 'bundle'];
  return candidates.map((candidate, i) => {
    const item = (byIndex.get(i + 1) ?? positional[i] ?? {}) as Record<string, unknown>;
    const titleEn = plainText(item.title_en ?? item.title, 90) || candidate.title.slice(0, 90);
    const titleFr = plainText(item.title_fr, 90) || titleEn;
    const shortEn = plainText(item.short_description_en ?? item.short_description, 160) || candidate.summary.slice(0, 160);
    const shortFr = plainText(item.short_description_fr, 160) || shortEn;
    const descEn = plainText(item.description_en ?? item.description, 4000) || [candidate.summary, candidate.specs].filter(Boolean).join('\n\n').slice(0, 4000) || titleEn;
    const descFr = plainText(item.description_fr, 4000) || descEn;
    const unitRaw = asString(item.unit_label ?? item.unit, 20).toLowerCase().replace(/[^a-z]/g, '');
    const suggested = asNumber(item.suggested_price ?? item.price);
    return {
      index: i + 1,
      title_en: titleEn,
      title_fr: titleFr,
      short_description_en: shortEn,
      short_description_fr: shortFr,
      description_en: descEn,
      description_fr: descFr,
      tags: asStringList(item.tags, 8, 40),
      sku: asString(item.sku, 60) || null,
      unit_label: UNITS.includes(unitRaw) ? unitRaw : 'unit',
      category_slug: cleanSlug(item.category_slug ?? item.category, 80) ?? candidate.category_slug,
      suggested_price: suggested !== null && suggested > 0 ? Math.round(suggested * 100) / 100 : null,
      image_url: asUrl(item.image_url ?? item.image) ?? candidate.image_url,
    };
  });
}

const TAG_STOPWORDS = new Set(['the', 'and', 'for', 'with', 'from', 'les', 'des', 'une', 'pour', 'avec', 'dans', 'sur', 'par', 'lot', 'set', 'pack', 'new', 'plus', 'pro', 'de', 'du', 'la', 'le', 'et', 'en', 'a', 'of', 'to', 'in', 'on']);

function tagsFromTitle(title: string): string[] {
  const words = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^-+|-+$/g, ''))
    .filter((w) => w.length >= 3 && !TAG_STOPWORDS.has(w) && !/^\d+$/.test(w));
  return Array.from(new Set(words)).slice(0, 4);
}

/** Deterministic fallback draft when no drafting provider could produce copy. */
export function fallbackDrafts(candidates: ResearchCandidate[]): DraftItem[] {
  return candidates.map((c, i) => {
    const desc = [c.summary, c.specs].filter(Boolean).join('\n\n') || c.title;
    return {
      index: i + 1,
      title_en: c.title.slice(0, 90),
      title_fr: c.title.slice(0, 90),
      short_description_en: c.summary.slice(0, 160),
      short_description_fr: c.summary.slice(0, 160),
      description_en: desc.slice(0, 4000),
      description_fr: desc.slice(0, 4000),
      tags: tagsFromTitle(c.title),
      sku: c.supplier_sku,
      unit_label: 'unit',
      category_slug: c.category_slug,
      suggested_price: null,
      image_url: c.image_url,
    };
  });
}
