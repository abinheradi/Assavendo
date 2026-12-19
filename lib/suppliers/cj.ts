import { cleanImage, dedupeImages, dedupeLabels, extractVideos, SupplierImportError, toMinor, type ImportedProduct, type ImportedVariant } from './types';
import { measurementsFromSpecs, parseDeliveryCycle, parseWarrantyMonths } from './measurements';
import { variantLabel } from './variant-label';

/**
 * CJ Dropshipping API v2 adapter.
 *
 * Auth: POST /authentication/getAccessToken with the account email + API key,
 * then send `CJ-Access-Token` on every call. Product ids look like
 * `CJABCDE-1234567` and appear in the storefront URL as `?pid=…`.
 *
 * Required environment variables: CJ_API_EMAIL, CJ_API_KEY
 */

const BASE = 'https://developers.cjdropshipping.com/api2.0/v1';

export function cjMissingEnv(): string[] {
  return ['CJ_API_EMAIL', 'CJ_API_KEY'].filter((key) => !process.env[key]?.trim());
}

const GUID = /[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/i;

/** A link can carry the API id (`?pid=…`) or only the storefront id (`…-p-2611171026511612600.html`). */
export interface CjRef {
  pid: string | null;
  storefrontId: string | null;
}

export function cjProductRef(rawUrl: string): CjRef {
  const raw = rawUrl.trim();
  try {
    const parsed = new URL(raw);
    const pid = parsed.searchParams.get('pid') ?? parsed.searchParams.get('productId');
    if (pid && /^[A-Za-z0-9-]{6,}$/.test(pid.trim())) return { pid: pid.trim(), storefrontId: null };
    const guid = GUID.exec(parsed.pathname);
    if (guid) return { pid: guid[0], storefrontId: null };
    /* Storefront address: /product/<slug>-p-2611171026511612600.html */
    const storefront = parsed.pathname.match(/-p-(\d{6,25})(?:\.html)?/i) ?? parsed.pathname.match(/(\d{10,25})/);
    if (storefront) return { pid: null, storefrontId: storefront[1] };
  } catch {
    /* not a URL: fall through */
  }
  const guid = GUID.exec(raw);
  if (guid) return { pid: guid[0], storefrontId: null };
  /* Bare CJ product code, e.g. CJABCDE-1234567890 */
  if (/^CJ[A-Za-z0-9]+-[A-Za-z0-9-]{4,}$/i.test(raw)) return { pid: raw, storefrontId: null };
  /* Bare storefront number, e.g. 2611171026511612600 */
  if (/^\d{8,25}$/.test(raw)) return { pid: null, storefrontId: raw };
  return { pid: null, storefrontId: null };
}

export function cjProductId(url: string): string | null {
  return cjProductRef(url).pid;
}

/**
 * CJ's storefront addresses end with a numeric id that the API does not always accept. The page
 * itself embeds the API id, so it is read from there instead of telling the operator to hunt for
 * another link.
 */
async function resolvePidFromPage(link: string, storefrontId: string, timeoutMs: number): Promise<string | null> {
  const candidates = [
    /^https?:\/\/\S*cjdropshipping\.com/i.test(link) ? link : null,
    `https://www.cjdropshipping.com/product/x-p-${storefrontId}.html`,
    `https://cjdropshipping.com/product/x-p-${storefrontId}.html`,
  ].filter((value): value is string => Boolean(value));

  for (const candidate of candidates) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, 10_000));
    try {
      const res = await fetch(candidate, {
        signal: controller.signal,
        redirect: 'follow',
        headers: {
          'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125 Safari/537.36',
          accept: 'text/html,application/xhtml+xml',
        },
        cache: 'no-store',
      });
      if (!res.ok) continue;
      const html = (await res.text()).slice(0, 2_000_000).replace(/&quot;/g, '"').replace(/\\\//g, '/');
      const stored = /"pid"\s*:\s*"([0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12})"/i.exec(html);
      if (stored) return stored[1];
      const loose = GUID.exec(html);
      if (loose) return loose[0];
    } catch {
      /* try the next candidate */
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** CJ returns some lists as JSON-encoded strings ("[\"COMMON\"]") and some as arrays. */
function strList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean);
  if (typeof value === 'string' && value.trim()) {
    const raw = value.trim();
    if (raw.startsWith('[')) {
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) return parsed.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean);
      } catch {
        /* fall through to the plain string */
      }
    }
    return [raw];
  }
  return [];
}

function num(source: Record<string, unknown>, key: string): number | null {
  const value = source[key];
  const parsed = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[^\d.-]/g, ''));
  return Number.isFinite(parsed) && parsed !== 0 ? parsed : null;
}

function str(source: Record<string, unknown>, key: string): string {
  const value = source[key];
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

export async function cjAccessToken(timeoutMs = 20_000): Promise<string> {
  return accessToken(timeoutMs);
}

async function accessToken(timeoutMs: number): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}/authentication/getAccessToken`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email: process.env.CJ_API_EMAIL, password: process.env.CJ_API_KEY }),
      signal: controller.signal,
      cache: 'no-store',
    });
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    const data = asRecord(json?.data);
    const token = data ? str(data, 'accessToken') : '';
    if (!res.ok || !token) {
      throw new SupplierImportError(`CJ : authentification refusée (${json?.message ?? res.status}).`, 'cj_auth', 502);
    }
    return token;
  } finally {
    clearTimeout(timer);
  }
}

export interface CjVideo {
  id: string;
  url: string;
  cover: string | null;
  duration: number | null;
  free: boolean;
}

/**
 * Videos are not part of the product response: `/product/query` only returns ids. This endpoint
 * hands back the playable URL, the poster and the licence flags, so paid clips can be skipped
 * instead of being published without the right to use them.
 */
export interface CjVideoResult {
  videos: CjVideo[];
  /** Clips CJ sells: they are reported but never imported without a licence. */
  skippedPaid: number;
}


/**
 * Where the goods can actually be shipped from.
 *
 * `/product/query` returns the variant list but **no inventory**: `inventories` is always empty
 * there (CJ documents the feature set as description/category/combine/video only). The warehouse
 * table only exists on the stock endpoints, so the origins ("CN", "FR", …) were never imported and
 * every listing claimed to ship from the first default country.
 *
 * Both shapes are harvested defensively — CJ answers with nested lists whose wrapper names change —
 * by collecting every object that carries a two-letter `countryCode` plus a quantity.
 */
export interface CjWarehouseStock {
  countryCode: string;
  name: string;
  quantity: number | null;
  variantId: string | null;
}

/**
 * The supplier names a variant after the product itself; the shop needs the model instead.
 * `variantStandard` / `variantKey` carry the structured « Color:Red;Size:M » description, which is
 * a far better label than the repeated title.
 */
function variantNameOf(variant: Record<string, unknown>, title: string): { name: string; options?: Record<string, string> } {
  const raw =
    str(variant, 'variantNameEn') ||
    str(variant, 'variantName') ||
    str(variant, 'variantStandard') ||
    str(variant, 'variantKey') ||
    '';
  const parsed = variantLabel(raw, title);
  return parsed.options && Object.keys(parsed.options).length
    ? { name: parsed.label, options: parsed.options }
    : { name: parsed.label };
}

const QUANTITY_KEYS = ['totalInventoryNum', 'totalInventory', 'inventory', 'stock', 'quantity', 'inventoryNum'];
const COUNTRY_KEYS = ['countryCode', 'countryCodeEn', 'areaCode', 'country'];

function harvestWarehouses(node: unknown, out: CjWarehouseStock[], depth = 0): void {
  if (!node || depth > 6) return;
  if (Array.isArray(node)) {
    for (const entry of node) harvestWarehouses(entry, out, depth + 1);
    return;
  }
  if (typeof node !== 'object') return;
  const record = node as Record<string, unknown>;
  let code = '';
  for (const key of COUNTRY_KEYS) {
    const value = record[key];
    if (typeof value === 'string' && /^[A-Za-z]{2}$/.test(value.trim())) {
      code = value.trim().toUpperCase();
      break;
    }
  }
  if (code) {
    let quantity: number | null = null;
    for (const key of QUANTITY_KEYS) {
      const value = Number(record[key]);
      if (Number.isFinite(value) && value >= 0) {
        quantity = value;
        break;
      }
    }
    const name = ['areaEn', 'warehouseName', 'countryName', 'name'].map((key) => record[key]).find((value) => typeof value === 'string' && (value as string).trim());
    const variantId = ['vid', 'variantId'].map((key) => record[key]).find((value) => typeof value === 'string' && (value as string).trim());
    out.push({
      countryCode: code,
      name: typeof name === 'string' ? name.trim() : code,
      quantity,
      variantId: typeof variantId === 'string' ? variantId.trim() : null,
    });
  }
  for (const value of Object.values(record)) {
    if (value && typeof value === 'object') harvestWarehouses(value, out, depth + 1);
  }
}

async function cjGetJson(path: string, token: string, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, 12_000));
  try {
    const res = await fetch(`${BASE}${path}`, {
      headers: { 'CJ-Access-Token': token, Accept: 'application/json' },
      signal: controller.signal,
      cache: 'no-store',
    });
    const payload = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok || !payload || payload.result === false) return null;
    return payload.data;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Warehouse stock for a product. One call on the product endpoint, then (only when it answers
 * nothing) at most four variant calls: CJ bills 10 points per call and a listing rarely holds
 * more than a handful of warehouses.
 */
async function queryWarehouseStock(token: string, pid: string, vids: string[], timeoutMs: number): Promise<CjWarehouseStock[]> {
  const rows: CjWarehouseStock[] = [];
  const byProduct = await cjGetJson(`/product/stock/getInventoryByPid?pid=${encodeURIComponent(pid)}`, token, timeoutMs);
  harvestWarehouses(byProduct, rows);
  if (!rows.length) {
    for (const vid of vids.filter(Boolean).slice(0, 4)) {
      const byVariant = await cjGetJson(`/product/stock/queryByVid?vid=${encodeURIComponent(vid)}`, token, timeoutMs);
      const harvested: CjWarehouseStock[] = [];
      harvestWarehouses(byVariant, harvested);
      for (const row of harvested) rows.push({ ...row, variantId: row.variantId ?? vid });
      if (rows.length) break;
    }
  }
  /* Same warehouse seen twice (product call + variant objects): keep the best quantity. */
  const merged = new Map<string, CjWarehouseStock>();
  for (const row of rows) {
    const key = `${row.countryCode}|${row.variantId ?? ''}`;
    const previous = merged.get(key);
    if (!previous || (previous.quantity === null && row.quantity !== null)) merged.set(key, row);
  }
  return Array.from(merged.values());
}

async function queryVideos(ids: string[], token: string, timeoutMs: number): Promise<CjVideoResult> {
  let paid = 0;
  for (const id of ids.filter(Boolean)) {
    const found = await queryVideosFor(id, token, timeoutMs);
    paid = Math.max(paid, found.skippedPaid);
    if (found.videos.length) return found;
  }
  return { videos: [], skippedPaid: paid };
}

async function queryVideosFor(pid: string, token: string, timeoutMs: number): Promise<CjVideoResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, 15_000));
  try {
    const res = await fetch(`${BASE}/product/queryVideosByProductId`, {
      method: 'POST',
      headers: { 'CJ-Access-Token': token, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ productId: pid }),
      signal: controller.signal,
      cache: 'no-store',
    });
    const payload = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    const rows = Array.isArray(payload?.data) ? (payload?.data as unknown[]) : [];
    const out: CjVideo[] = [];
    let skippedPaid = 0;
    for (const raw of rows) {
      const row = asRecord(raw);
      if (!row) continue;
      if (str(row, 'videoState') && str(row, 'videoState') !== 'ON_STATE') continue;
      const url = str(row, 'videoUrl');
      if (!/^https?:\/\//i.test(url)) continue;
      const free = str(row, 'isFree') === '1' || row.isBuy === true;
      /* A paid clip stays out of the listing: publishing it would use a licence we did not buy. */
      if (!free) {
        skippedPaid += 1;
        continue;
      }
      out.push({
        id: str(row, 'id') || str(row, 'videoId') || url,
        url,
        cover: str(row, 'coverURL') || null,
        duration: Number.isFinite(Number(row.duration)) ? Number(row.duration) : null,
        free,
      });
    }
    return { videos: out, skippedPaid };
  } catch {
    /* A video lookup must never fail the whole import. */
    return { videos: [], skippedPaid: 0 };
  } finally {
    clearTimeout(timer);
  }
}

export async function importFromCj(url: string, timeoutMs = 20_000): Promise<ImportedProduct> {
  const missing = cjMissingEnv();
  if (missing.length) {
    throw new SupplierImportError(
      `API CJ Dropshipping non configurée : renseignez ${missing.join(', ')} dans les variables d’environnement Vercel.`,
      'cj_not_configured',
      503,
    );
  }
  const ref = cjProductRef(url);
  if (!ref.pid && !ref.storefrontId) {
    throw new SupplierImportError(
      'Aucun identifiant produit CJ dans ce lien. Sur cjdropshipping.com, ouvrez la fiche du produit puis copiez '
      + 'l’adresse complète de la page : elle contient l’identifiant, qui est extrait automatiquement. '
      + 'Exemple accepté : https://cjdropshipping.com/product/mon-produit-p-2611171026511612600.html',
      'cj_bad_link',
    );
  }

  const token = await accessToken(timeoutMs);

  const query = async (pid: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${BASE}/product/query?pid=${encodeURIComponent(pid)}&features=enable_video`, {
        headers: { 'CJ-Access-Token': token, Accept: 'application/json' },
        signal: controller.signal,
        cache: 'no-store',
      });
      const payload = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!res.ok) throw new SupplierImportError(`CJ a répondu ${res.status}.`, 'cj_http', 502);
      return payload;
    } catch (error) {
      if (error instanceof SupplierImportError) throw error;
      const timedOut = error instanceof Error && error.name === 'AbortError';
      throw new SupplierImportError(timedOut ? 'CJ n’a pas répondu à temps.' : 'Connexion à CJ impossible.', 'cj_network', 502);
    } finally {
      clearTimeout(timer);
    }
  };

  /* Two ids can work: the API id when the link carries it, otherwise the storefront number — tried
     as-is first, then resolved through the product page when CJ rejects it. */
  let pid = ref.pid ?? (ref.storefrontId as string);
  let json = await query(pid);
  if ((!json || json.result === false || !asRecord(json.data)) && ref.storefrontId) {
    const fromPage = await resolvePidFromPage(url, ref.storefrontId, timeoutMs);
    if (fromPage && fromPage !== pid) {
      pid = fromPage;
      json = await query(pid);
    }
  }

  const data = asRecord(json?.data);
  if (!json || json.result === false || !data) {
    throw new SupplierImportError(
      `CJ : ${String(json?.message ?? 'produit introuvable')}. Vérifiez que la fiche est publique et vendable, `
      + 'puis recollez l’adresse complète de la page produit.',
      'cj_empty',
      502,
    );
  }

  const title = str(data, 'productNameEn') || str(data, 'productName');
  if (!title) throw new SupplierImportError('CJ n’a renvoyé aucun titre exploitable.', 'cj_no_title', 502);

  /* `productVideo` only carries ids: the playable URLs come from the dedicated endpoint. */
  const videoLookup = await queryVideos([pid, ref.storefrontId ?? ''], token, timeoutMs);
  const videos = dedupeImages([...videoLookup.videos.map((video) => video.url), ...extractVideos(json, 6)]).slice(0, 6);
  /* CJ names the last level of its own tree; the parents are only present on some endpoints. */
  const categoryHints = dedupeLabels([
    str(data, 'categoryName'),
    str(data, 'threeCategoryName'),
    str(data, 'categorySecondName'),
    str(data, 'twoCategoryName'),
    str(data, 'categoryFirstName'),
    str(data, 'oneCategoryName'),
  ]);

  const images = dedupeImages([
    cleanImage(str(data, 'bigImage')),
    cleanImage(str(data, 'productImage')),
    ...(Array.isArray(data.productImageSet)
      ? (data.productImageSet as unknown[]).map((raw) => cleanImage(asRecord(raw) ? str(asRecord(raw) as Record<string, unknown>, 'imageUrl') : raw))
      : []),
  ]);

  /* CJ names this list `variants` on /product/query (older responses used `variantList`): reading
     the wrong key is why imported products used to arrive with no variant, no price and no vid. */
  const variantList = Array.isArray(data.variants)
    ? (data.variants as unknown[])
    : Array.isArray(data.variantList)
      ? (data.variantList as unknown[])
      : [];
  const variants: ImportedVariant[] = [];
  const shippingOrigins: string[] = [];
  let variantDims: { lengthMm: number; widthMm: number; heightMm: number } | null = null;
  for (const raw of variantList) {
    const variant = asRecord(raw);
    if (!variant) continue;
    /* Every warehouse holding the variant is a country the parcel can be sent from. */
    if (Array.isArray(variant.inventories)) {
      for (const entry of variant.inventories as unknown[]) {
        const record = asRecord(entry);
        const code = record ? str(record, 'countryCode').toUpperCase() : '';
        if (/^[A-Z]{2}$/.test(code) && !shippingOrigins.includes(code)) shippingOrigins.push(code);
      }
    }
    if (!variantDims) {
      const length = num(variant, 'variantLength');
      const width = num(variant, 'variantWidth');
      const height = num(variant, 'variantHeight');
      if (length && width && height) variantDims = { lengthMm: Math.round(length), widthMm: Math.round(width), heightMm: Math.round(height) };
    }
    const inventories = Array.isArray(variant.inventories) ? (variant.inventories as unknown[]) : [];
    const inventory = inventories.reduce<number | null>((total, entry) => {
      const record = asRecord(entry);
      if (!record) return total;
      const value = Number(str(record, 'totalInventory'));
      return Number.isFinite(value) ? (total ?? 0) + value : total;
    }, null);
    const declared = Number(str(variant, 'variantInventory'));
    variants.push({
      sku: str(variant, 'variantSku') || null,
      vid: str(variant, 'vid') || null,
      ...variantNameOf(variant, title),
      priceMinor: toMinor(str(variant, 'variantSellPrice') || str(variant, 'variantPrice') || str(variant, 'sellPrice')),
      stock: inventory ?? (Number.isFinite(declared) ? declared : null),
    });
  }

  /* Origins and stock are not on /product/query: they come from the stock endpoints. */
  const warehouses = await queryWarehouseStock(
    token,
    pid,
    variants.map((variant) => variant.vid).filter((vid): vid is string => Boolean(vid)),
    timeoutMs,
  );
  for (const row of warehouses) {
    if (!shippingOrigins.includes(row.countryCode)) shippingOrigins.push(row.countryCode);
  }
  for (const variant of variants) {
    if (variant.stock !== null) continue;
    const rows = warehouses.filter((row) => row.variantId === variant.vid && row.quantity !== null);
    if (rows.length) variant.stock = rows.reduce((total, row) => total + (row.quantity as number), 0);
  }

  const specText = str(data, 'description');
  /* Only real « label: value » lines are kept: a description paragraph is not a specification,
     and turning it into « Détail : … » rows filled the spec sheet with the whole description. */
  const specLines: Array<{ label: string; value: string }> = [];
  const seenSpecs = new Set<string>();
  for (const raw of specText.split(/<[^>]+>|\n+/)) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (line.length < 4 || line.length > 200) continue;
    const separator = line.indexOf(':');
    if (separator < 1 || separator > 40) continue;
    const label = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (!label || !value || !/[a-z]/i.test(label)) continue;
    const key = label.toLowerCase();
    if (seenSpecs.has(key)) continue;
    seenSpecs.add(key);
    specLines.push({ label: label.slice(0, 60), value: value.slice(0, 300) });
    if (specLines.length >= 20) break;
  }
  const specs = specLines;

  const prices = variants.map((v) => v.priceMinor).filter((v): v is number => typeof v === 'number' && v > 0);

  /* Logistics facts CJ publishes on the product itself: they drive the shipping weight, the
     "ships from" country and the handling time shown on the listing. */
  const descriptionText = specText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const productWeight = num(data, 'productWeight');
  const variantWeight = (Array.isArray(data.variants) ? data.variants : []).reduce<number | null>((total, raw) => {
    if (total !== null) return total;
    const record = asRecord(raw);
    return record ? num(record, 'variantWeight') : null;
  }, null);
  const deliveryCycle = parseDeliveryCycle(str(data, 'deliveryCycle'));
  const specMeasurements = measurementsFromSpecs(specs, { assumeCm: false });
  const measuredDims = variantDims ?? specMeasurements;
  const warranty = parseWarrantyMonths(descriptionText) ?? parseWarrantyMonths(specs.map((row) => `${row.label} ${row.value}`).join(' '));

  return {
    provider: 'cj',
    providerLabel: 'CJ Dropshipping',
    sourceUrl: `https://www.cjdropshipping.com/product-detail.html?pid=${encodeURIComponent(pid)}`,
    pageUrl: url,
    externalId: pid,
    title,
    description: specText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
    images,
    videos,
    videoRecords: videoLookup.videos.slice(0, 6),
    videosSkippedPaid: videoLookup.skippedPaid,
    categoryHints,
    priceMinor: prices.length
      ? Math.min(...prices)
      : toMinor(str(data, 'sellPrice')) ?? toMinor(str(data, 'nowPrice')) ?? toMinor(str(data, 'discountPrice')),
    currency: 'USD',
    moq: 1,
    specs: specs.filter((s) => s.value.length > 0).slice(0, 20),
    variants,
    shippingDays: deliveryCycle,
    stock: variants.reduce<number | null>((total, v) => (v.stock === null ? total : (total ?? 0) + v.stock), null),
    fetchedAt: new Date().toISOString(),
    weightGrams: productWeight ?? variantWeight ?? specMeasurements.weightGrams,
    lengthMm: measuredDims.lengthMm,
    widthMm: measuredDims.widthMm,
    heightMm: measuredDims.heightMm,
    originCountry: shippingOrigins[0] ?? null,
    shippingOrigins,
    hsCode: str(data, 'entryCode') || null,
    supplierSku: str(data, 'productSku') || variants.find((variant) => variant.sku)?.sku || null,
    supplierName: str(data, 'supplierName') || null,
    customsName: str(data, 'entryNameEn') || null,
    material: strList(data.materialNameEnSet).join(', ') || null,
    packing: strList(data.packingNameEnSet).join(', ') || null,
    logistics: [...strList(data.productProEnSet), ...strList(data.productProEn)].filter(Boolean).slice(0, 6),
    warrantyMonths: warranty,
    processingDays: deliveryCycle ? deliveryCycle.min : null,
    categoryPath: str(data, 'categoryName') || null,
  };
}
