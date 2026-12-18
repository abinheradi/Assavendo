/**
 * Product-feed reading for supplier synchronisation.
 *
 * A supplier exposes its catalogue as a CSV, JSON or XML feed. Only public data is read
 * (SKU, price, stock, weight, image, description); the mapping from feed columns to product
 * fields is configured per supplier (`suppliers.column_mapping`).
 */

export type FeedFormat = 'csv' | 'json' | 'xml';

export interface FeedRecord {
  [column: string]: string;
}

export interface FeedProduct {
  sku: string | null;
  title: string | null;
  cost_price: number | null;
  currency: string | null;
  stock: number | null;
  weight_grams: number | null;
  image_url: string | null;
  description: string | null;
  barcode: string | null;
  hs_code: string | null;
  supplier_url: string | null;
}

/** Columns tried when the supplier has no explicit mapping. */
const DEFAULT_COLUMNS: Record<keyof Omit<FeedProduct, 'sku'>, string[]> = {
  title: ['title', 'name', 'product_name', 'product_title', 'nom', 'libelle'],
  cost_price: ['cost_price', 'price', 'cost', 'unit_price', 'prix', 'price_eur', 'regular_price'],
  currency: ['currency', 'devise', 'price_currency'],
  stock: ['stock', 'quantity', 'qty', 'inventory', 'inventory_count', 'stock_quantity'],
  weight_grams: ['weight_grams', 'weight_g', 'weight', 'poids', 'net_weight'],
  image_url: ['image_url', 'image', 'image_link', 'picture', 'photo', 'main_image'],
  description: ['description', 'desc', 'long_description', 'details', 'specs', 'specifications'],
  barcode: ['barcode', 'ean', 'gtin', 'upc'],
  hs_code: ['hs_code', 'hs', 'customs_code', 'tariff_code'],
  supplier_url: ['supplier_url', 'url', 'link', 'product_url'],
};

const SKU_COLUMNS = ['sku', 'supplier_sku', 'reference', 'ref', 'id', 'product_id', 'code'];

function pick(record: FeedRecord, candidates: string[]): string | null {
  for (const key of candidates) {
    const direct = record[key];
    if (typeof direct === 'string' && direct.trim()) return direct.trim();
    const lower = Object.keys(record).find((k) => k.toLowerCase() === key.toLowerCase());
    if (lower && record[lower].trim()) return record[lower].trim();
  }
  return null;
}

/** Maps one feed row to product fields, honouring the configured column mapping. */
export function mapRecord(record: FeedRecord, mapping: Record<string, string> = {}): FeedProduct {
  const mapped = (field: keyof Omit<FeedProduct, 'sku'>, fallback: string[]): string | null => {
    const column = mapping[field];
    if (column && record[column] !== undefined && String(record[column]).trim()) return String(record[column]).trim();
    return pick(record, fallback);
  };
  const skuColumn = mapping.sku;
  const sku = (skuColumn ? pick(record, [skuColumn]) : null) ?? pick(record, SKU_COLUMNS);
  const priceRaw = mapped('cost_price', DEFAULT_COLUMNS.cost_price);
  const price = priceRaw ? Number(String(priceRaw).replace(/[^\d.,-]/g, '').replace(/,(\d{1,2})$/, '.$1').replace(/,/g, '')) : NaN;
  const stockRaw = mapped('stock', DEFAULT_COLUMNS.stock);
  const stock = stockRaw !== null ? Number(String(stockRaw).replace(/[^\d-]/g, '')) : NaN;
  const weightRaw = mapped('weight_grams', DEFAULT_COLUMNS.weight_grams);
  let weight = weightRaw !== null ? Number(String(weightRaw).replace(/[^\d.,]/g, '').replace(',', '.')) : NaN;
  /* Feeds mix grams and kilograms: "0.294", "1,2 kg" and "294" must all become grams. */
  if (Number.isFinite(weight) && weight > 0) {
    const raw = String(weightRaw);
    if (/kg|kilo/i.test(raw)) weight *= 1000;
    else if (!Number.isInteger(weight) && weight < 20) weight *= 1000;
  }
  const currency = mapped('currency', DEFAULT_COLUMNS.currency);
  const image = mapped('image_url', DEFAULT_COLUMNS.image_url);
  const supplierUrl = mapped('supplier_url', DEFAULT_COLUMNS.supplier_url);
  return {
    sku: sku ? sku.slice(0, 60) : null,
    title: mapped('title', DEFAULT_COLUMNS.title)?.slice(0, 180) ?? null,
    cost_price: Number.isFinite(price) && price > 0 ? Math.round(price * 100) / 100 : null,
    currency: currency && /^[A-Za-z]{3}$/.test(currency) ? currency.toUpperCase() : null,
    stock: Number.isFinite(stock) ? Math.max(0, Math.floor(stock)) : null,
    weight_grams: Number.isFinite(weight) && weight > 0 ? Math.round(weight) : null,
    image_url: image && /^https?:\/\//i.test(image) ? image.slice(0, 1000) : null,
    description: mapped('description', DEFAULT_COLUMNS.description)?.slice(0, 4000) ?? null,
    barcode: mapped('barcode', DEFAULT_COLUMNS.barcode)?.replace(/\D/g, '').slice(0, 14) || null,
    hs_code: mapped('hs_code', DEFAULT_COLUMNS.hs_code)?.replace(/\D/g, '').slice(0, 12) || null,
    supplier_url: supplierUrl && /^https?:\/\//i.test(supplierUrl) ? supplierUrl.slice(0, 2000) : null,
  };
}

/* -------------------------------------------------------------------------- */
/* Parsers                                                                    */
/* -------------------------------------------------------------------------- */

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let value = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        value += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        value += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      out.push(value.trim());
      value = '';
    } else {
      value += char;
    }
  }
  out.push(value.trim());
  return out;
}

export function parseCsv(text: string): FeedRecord[] {
  const clean = text.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).filter((line) => line.trim().length);
  if (lines.length < 2) return [];
  const headerLine = lines[0];
  const delimiter = [',', ';', '\t', '|'].reduce((best, candidate) => {
    const count = headerLine.split(candidate).length;
    return count > headerLine.split(best).length ? candidate : best;
  }, ',');
  const header = splitCsvLine(headerLine, delimiter).map((h) => h.trim().replace(/^"|"$/g, ''));
  const records: FeedRecord[] = [];
  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line, delimiter);
    if (cells.length < 2) continue;
    const record: FeedRecord = {};
    header.forEach((key, index) => {
      if (key) record[key] = (cells[index] ?? '').slice(0, 4000);
    });
    records.push(record);
  }
  return records;
}

function flattenJson(value: unknown, out: FeedRecord[], depth = 0): void {
  if (out.length >= 5000 || depth > 3) return;
  if (Array.isArray(value)) {
    for (const item of value) flattenJson(item, out, depth + 1);
    return;
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const nested = ['products', 'items', 'data', 'results', 'records', 'catalog'];
    const key = nested.find((k) => Array.isArray(record[k]));
    if (key) {
      flattenJson(record[key], out, depth + 1);
      return;
    }
    const flat: FeedRecord = {};
    for (const [field, raw] of Object.entries(record)) {
      if (raw === null || raw === undefined) continue;
      if (typeof raw === 'object') continue;
      flat[field] = String(raw).slice(0, 4000);
    }
    if (Object.keys(flat).length) out.push(flat);
  }
}

export function parseJsonFeed(text: string): FeedRecord[] {
  const out: FeedRecord[] = [];
  try {
    flattenJson(JSON.parse(text), out);
  } catch {
    return [];
  }
  return out;
}

export function parseXmlFeed(text: string): FeedRecord[] {
  const records: FeedRecord[] = [];
  for (const match of Array.from(text.matchAll(/<(item|product|entry)>([\s\S]*?)<\/\1>/gi))) {
    const body = match[2];
    const record: FeedRecord = {};
    for (const field of Array.from(body.matchAll(/<([A-Za-z0-9_:.-]+)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g))) {
      const key = field[1].replace(/^.*:/, '');
      const value = field[2]
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .trim();
      if (key && value) record[key] = value.slice(0, 4000);
    }
    if (Object.keys(record).length) records.push(record);
    if (records.length >= 5000) break;
  }
  return records;
}

/** Detects the format from the payload and returns one record per product. */
export function parseFeed(text: string, contentType = ''): { records: FeedRecord[]; format: FeedFormat } {
  const head = text.slice(0, 400).trim().toLowerCase();
  if (contentType.includes('json') || head.startsWith('[') || head.startsWith('{')) {
    return { records: parseJsonFeed(text), format: 'json' };
  }
  if (contentType.includes('xml') || head.startsWith('<?xml') || head.startsWith('<rss') || head.startsWith('<feed')) {
    return { records: parseXmlFeed(text), format: 'xml' };
  }
  return { records: parseCsv(text), format: 'csv' };
}

/** Downloads and parses a supplier feed (public URL, no credentials). */
export async function fetchFeed(url: string, timeoutMs = 20_000): Promise<{ records: FeedRecord[]; format: FeedFormat }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      cache: 'no-store',
      headers: {
        accept: 'text/csv, application/json, application/xml, text/xml;q=0.9, */*;q=0.8',
        'user-agent': 'AssavendoFeedSync/1.0 (+https://assavendo.store)',
      },
    });
    if (!response.ok) throw new Error(`Feed responded ${response.status}.`);
    const text = (await response.text()).slice(0, 8_000_000);
    return parseFeed(text, response.headers.get('content-type') ?? '');
  } finally {
    clearTimeout(timer);
  }
}
