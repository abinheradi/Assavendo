/* Prompt builders, JSON schemas and tolerant result normalisers for AI runs. */

import { asNumber, asString, asStringList, asUrl } from './json';
import type { ChatMessage } from './adapters';
import type { DraftItem, ResearchCandidate } from './types';

export interface SupplierProfile {
  id: string | null;
  name: string;
  regions: string[];
  sla_days: number | null;
  website?: string | null;
}

export interface CategoryOption {
  id: string;
  slug: string;
  name_en: string;
  name_fr: string;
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
  '{"summary": string, "candidates": [{"title": string, "summary": string, "source_url": string|null, "image_url": string|null, "supplier_sku": string|null, "cost_price": number|null, "currency": string|null, "moq": integer|null, "lead_time_days": integer|null, "specs": string, "category_slug": string|null}]}';

function supplierBlock(s: SupplierProfile): string {
  const parts = [`- ${s.name}`];
  if (s.regions.length) parts.push(`ships to: ${s.regions.join(', ')}`);
  if (s.sla_days !== null && s.sla_days !== undefined) parts.push(`fulfilment SLA: ${s.sla_days} days`);
  if (s.website) parts.push(`website/catalogue: ${s.website}`);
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
    '- category_slug must be one of the slugs provided, or null.',
    `- Return between 1 and ${input.count} candidates, the most relevant first.`,
    `- Titles and summaries must be written in ${fr ? 'French' : 'English'}.`,
    '- Reply with ONE JSON object and nothing else (no markdown, no commentary) using exactly this shape:',
    RESEARCH_JSON_SHAPE,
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

function manusSchemaCandidate(): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      title: { type: 'string' },
      summary: { type: 'string' },
      source_url: { type: ['string', 'null'] },
      image_url: { type: ['string', 'null'] },
      supplier_sku: { type: ['string', 'null'] },
      cost_price: { type: ['number', 'null'] },
      currency: { type: ['string', 'null'] },
      moq: { type: ['integer', 'null'] },
      lead_time_days: { type: ['integer', 'null'] },
      specs: { type: 'string' },
      category_slug: { type: ['string', 'null'] },
    },
    required: ['title', 'summary', 'source_url', 'image_url', 'supplier_sku', 'cost_price', 'currency', 'moq', 'lead_time_days', 'specs', 'category_slug'],
    additionalProperties: false,
  };
}

export function researchStructuredSchema(): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      summary: { type: ['string', 'null'] },
      candidates: { type: 'array', items: manusSchemaCandidate() },
    },
    required: ['summary', 'candidates'],
    additionalProperties: false,
  };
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
  lines.push(`- Write title and summary in ${fr ? 'French' : 'English'}; specs is a short list of technical/commercial details.`);
  lines.push('- Do not ask the user questions: if a detail is missing, use null and finish the task.');
  lines.push('- Finish with the structured output result once your candidate list is complete.');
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
    '- description_en / description_fr: 90 to 160 words in a neutral professional tone, structured in 2-3 short paragraphs separated by a blank line. No HTML, no markdown.',
    '- Never invent certifications, warranties, brand claims or measurements that are not in the candidate.',
    '- tags: 3 to 5 lowercase keywords, ASCII only, single words or joined with hyphens.',
    '- sku: short uppercase code (letters, digits, hyphens) or null. unit_label: "unit", "piece", "pack", "license" or "hour".',
    `- suggested_price: retail price suggestion as a number in ${ctx.currency}, only if the cost is unknown; otherwise null.`,
    '- category_slug must be one of the provided slugs or null.',
    '- Keep the exact same order and 1-based "index" as the candidates.',
    '- Reply with ONE JSON object and nothing else (no markdown, no commentary):',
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

/* -------------------------------------------------------------------------- */
/* Normalisers                                                                */
/* -------------------------------------------------------------------------- */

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
    candidates.push({
      title,
      summary: asString(item.summary ?? item.description ?? item.short_description, 800),
      source_url: asUrl(item.source_url ?? item.url ?? item.link),
      image_url: asUrl(item.image_url ?? item.image ?? item.imageUrl),
      supplier_sku: asString(item.supplier_sku ?? item.sku, 60) || null,
      cost_price: cost !== null && cost > 0 ? Math.round(cost * 100) / 100 : null,
      currency: /^[A-Z]{3}$/.test(currencyRaw) ? currencyRaw : null,
      moq: moqRaw !== null && moqRaw > 0 ? Math.floor(moqRaw) : null,
      lead_time_days: leadRaw !== null && leadRaw >= 0 && leadRaw <= 365 ? Math.floor(leadRaw) : null,
      specs: asString(item.specs ?? item.specifications ?? item.details, 1200),
      category_slug: asString(item.category_slug ?? item.category, 80).toLowerCase().replace(/\s+/g, '-') || null,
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
  return candidates.map((candidate, i) => {
    const item = (byIndex.get(i + 1) ?? positional[i] ?? {}) as Record<string, unknown>;
    const titleEn = asString(item.title_en ?? item.title, 90) || candidate.title.slice(0, 90);
    const titleFr = asString(item.title_fr, 90) || titleEn;
    const shortEn = asString(item.short_description_en ?? item.short_description, 160) || candidate.summary.slice(0, 160);
    const shortFr = asString(item.short_description_fr, 160) || shortEn;
    const descEn = asString(item.description_en ?? item.description, 4000) || [candidate.summary, candidate.specs].filter(Boolean).join('\n\n').slice(0, 4000) || titleEn;
    const descFr = asString(item.description_fr, 4000) || descEn;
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
      unit_label: asString(item.unit_label ?? item.unit, 20).toLowerCase() || 'unit',
      category_slug: asString(item.category_slug ?? item.category, 80).toLowerCase().replace(/\s+/g, '-') || candidate.category_slug,
      suggested_price: asNumber(item.suggested_price ?? item.price),
      image_url: asUrl(item.image_url ?? item.image) ?? candidate.image_url,
    };
  });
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
      tags: [],
      sku: c.supplier_sku,
      unit_label: 'unit',
      category_slug: c.category_slug,
      suggested_price: null,
      image_url: c.image_url,
    };
  });
}
