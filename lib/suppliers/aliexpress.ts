import { createHash } from 'crypto';
import { cleanImage, dedupeImages, dedupeLabels, extractVideos, SupplierImportError, toMinor, type ImportedProduct, type ImportedVariant } from './types';

/**
 * AliExpress Open Platform (TOP) adapter.
 *
 * Uses `aliexpress.ds.product.get`, the dropshipping endpoint that returns the
 * supplier's real title, images, SKU prices, stock and attributes — the opposite
 * of an LLM guessing from a search result page.
 *
 * Required environment variables:
 *   ALIEXPRESS_APP_KEY, ALIEXPRESS_APP_SECRET, ALIEXPRESS_ACCESS_TOKEN
 * Optional:
 *   ALIEXPRESS_SHIP_TO (ISO country used for shipping quotes, default TZ)
 */

const BASE = 'https://api-sg.aliexpress.com/sync';

export function aliexpressMissingEnv(): string[] {
  return ['ALIEXPRESS_APP_KEY', 'ALIEXPRESS_APP_SECRET', 'ALIEXPRESS_ACCESS_TOKEN'].filter((key) => !process.env[key]?.trim());
}

export function aliexpressProductId(url: string): string | null {
  const direct = url.match(/(?:item\/|product\/)?(\d{8,20})(?:\.html)?/);
  try {
    const parsed = new URL(url);
    const queryId = parsed.searchParams.get('productId') ?? parsed.searchParams.get('product_id');
    if (queryId && /^\d{6,20}$/.test(queryId)) return queryId;
    const pathMatch = parsed.pathname.match(/(\d{8,20})\.html/);
    if (pathMatch) return pathMatch[1];
  } catch {
    /* not a URL: fall through to the loose match */
  }
  return direct && direct[1] && direct[1].length >= 8 ? direct[1] : null;
}

/** TOP signature: md5(secret + sorted(key+value…) + secret) in upper case. */
function sign(params: Record<string, string>, secret: string): string {
  const sorted = Object.keys(params).sort().map((key) => `${key}${params[key]}`).join('');
  return createHash('md5').update(`${secret}${sorted}${secret}`, 'utf8').digest('hex').toUpperCase();
}

interface AliexpressResponse {
  aliexpress_ds_product_get_response?: {
    result?: Record<string, unknown>;
    rsp_code?: number | string;
    rsp_msg?: string;
  };
  error_response?: { code?: number | string; msg?: string; sub_msg?: string };
}

function pickString(source: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return '';
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const record = asRecord(value);
  if (!record) return [];
  /* TOP wraps repeated elements as { "field": [ … ] } or { "field": { … } }. */
  for (const inner of Object.values(record)) {
    if (Array.isArray(inner)) return inner;
    if (asRecord(inner)) return [inner];
  }
  return [];
}

export async function importFromAliexpress(url: string, timeoutMs = 20_000): Promise<ImportedProduct> {
  const missing = aliexpressMissingEnv();
  if (missing.length) {
    throw new SupplierImportError(
      `API AliExpress non configurée : renseignez ${missing.join(', ')} dans les variables d’environnement Vercel.`,
      'aliexpress_not_configured',
      503,
    );
  }
  const productId = aliexpressProductId(url);
  if (!productId) throw new SupplierImportError('Lien AliExpress invalide : identifiant produit introuvable.', 'aliexpress_bad_link');

  const params: Record<string, string> = {
    app_key: process.env.ALIEXPRESS_APP_KEY as string,
    method: 'aliexpress.ds.product.get',
    format: 'json',
    v: '2.0',
    sign_method: 'md5',
    timestamp: String(Date.now()),
    session: process.env.ALIEXPRESS_ACCESS_TOKEN as string,
    product_id: productId,
    ship_to_country: (process.env.ALIEXPRESS_SHIP_TO || 'TZ').toUpperCase(),
    target_currency: 'USD',
    target_language: 'en',
  };
  params.sign = sign(params, process.env.ALIEXPRESS_APP_SECRET as string);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let payload: AliexpressResponse;
  try {
    const res = await fetch(`${BASE}?${new URLSearchParams(params).toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      cache: 'no-store',
    });
    const text = await res.text();
    if (!res.ok) throw new SupplierImportError(`AliExpress a répondu ${res.status}.`, 'aliexpress_http', 502);
    try {
      payload = JSON.parse(text) as AliexpressResponse;
    } catch {
      throw new SupplierImportError('Réponse AliExpress illisible.', 'aliexpress_bad_json', 502);
    }
  } catch (error) {
    if (error instanceof SupplierImportError) throw error;
    const timedOut = error instanceof Error && error.name === 'AbortError';
    throw new SupplierImportError(
      timedOut ? 'AliExpress n’a pas répondu à temps.' : 'Connexion à AliExpress impossible.',
      'aliexpress_network',
      502,
    );
  } finally {
    clearTimeout(timer);
  }

  const errorResponse = payload.error_response;
  if (errorResponse) {
    throw new SupplierImportError(
      `AliExpress : ${errorResponse.sub_msg || errorResponse.msg || 'requête refusée'}.`,
      'aliexpress_api_error',
      502,
    );
  }
  const result = asRecord(payload.aliexpress_ds_product_get_response?.result);
  if (!result) throw new SupplierImportError('AliExpress n’a renvoyé aucun produit.', 'aliexpress_empty', 502);

  const baseInfo = asRecord(result.ae_item_base_info) ?? {};
  const media = asRecord(result.ae_multimedia_info_dto) ?? {};
  const skuInfo = asRecord(result.ae_item_sku_info_dtos) ?? {};
  const properties = asRecord(result.ae_item_properties) ?? {};
  const logistics = asRecord(result.ae_store_info) ?? {};

  const title = pickString(baseInfo, ['subject', 'product_title', 'title']);
  if (!title) throw new SupplierImportError('AliExpress n’a renvoyé aucun titre exploitable.', 'aliexpress_no_title', 502);

  /* The API returns every photo of the listing here; the old code stopped at the first eight. */
  const imageField = pickString(media, ['image_urls', 'image_url']);
  const images = dedupeImages(imageField.split(';').map((part) => cleanImage(part)));
  /* Videos never appear in `image_urls`: they sit in `ae_video_dtos` or in the description payload. */
  const videos = extractVideos(payload, 6);
  /* TOP exposes the category as an id and, on some methods, as a readable path. */
  const categoryHints = dedupeLabels([
    pickString(baseInfo, ['category_name', 'categoryName', 'category_path', 'category']),
    pickString(properties, ['category_name', 'categoryName']),
  ]);

  const specs: Array<{ label: string; value: string }> = [];
  for (const raw of asArray(properties.ae_item_property)) {
    const property = asRecord(raw);
    if (!property) continue;
    const label = pickString(property, ['attr_name', 'attr_name_en', 'name']);
    const value = pickString(property, ['attr_value', 'attr_value_en', 'value']);
    if (label && value) specs.push({ label, value });
  }

  const variants: ImportedVariant[] = [];
  for (const raw of asArray(skuInfo.ae_item_sku_info_d_t_o)) {
    const sku = asRecord(raw);
    if (!sku) continue;
    const skuId = pickString(sku, ['sku_id', 'id']);
    const price = toMinor(pickString(sku, ['sku_price', 'offer_sale_price', 'sku_price_without_discount']));
    const attrs = pickString(sku, ['sku_attr', 'sku_property', 'sku_attr_desc']).replace(/[-;]_?/g, ' ').trim();
    variants.push({
      sku: pickString(sku, ['sku_code', 'sku_id']) || skuId || null,
      name: attrs || `SKU ${skuId || variants.length + 1}`,
      priceMinor: price,
      stock: Number.isFinite(Number(pickString(sku, ['sku_available_stock', 'ipm_sku_stock'])))
        ? Number(pickString(sku, ['sku_available_stock', 'ipm_sku_stock']))
        : null,
    });
  }

  const basePrice = variants.map((v) => v.priceMinor).filter((v): v is number => typeof v === 'number' && v > 0);
  const priceMinor = basePrice.length ? Math.min(...basePrice) : toMinor(pickString(baseInfo, ['sku_price', 'sale_price']));
  const stock = variants.reduce<number | null>((total, v) => (v.stock === null ? total : (total ?? 0) + v.stock), null);
  const minDays = Number(pickString(logistics, ['delivery_time_min', 'shipping_time_min']));
  const maxDays = Number(pickString(logistics, ['delivery_time_max', 'shipping_time_max']));

  return {
    provider: 'aliexpress',
    providerLabel: 'AliExpress',
    sourceUrl: `https://www.aliexpress.com/item/${productId}.html`,
    externalId: productId,
    title,
    description: pickString(baseInfo, ['detail', 'description']) || specs.map((s) => `${s.label}: ${s.value}`).join('\n'),
    images,
    videos,
    categoryHints,
    priceMinor: priceMinor ?? null,
    currency: 'USD',
    moq: Number(pickString(baseInfo, ['moq', 'min_order_quantity'])) || 1,
    specs,
    variants,
    shippingDays: Number.isFinite(minDays) && Number.isFinite(maxDays) && maxDays > 0 ? { min: Math.max(1, minDays), max: Math.max(minDays, maxDays) } : null,
    stock,
    fetchedAt: new Date().toISOString(),
  };
}
