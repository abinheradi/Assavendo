/* Normalised shape produced by every supplier API adapter. */

export type SupplierKey = 'aliexpress' | 'cj';

export interface ImportedVariant {
  sku: string | null;
  name: string;
  priceMinor: number | null;
  stock: number | null;
}

export interface ImportedProduct {
  provider: SupplierKey;
  providerLabel: string;
  sourceUrl: string;
  externalId: string;
  title: string;
  description: string;
  images: string[];
  priceMinor: number | null;
  currency: string;
  moq: number | null;
  specs: Array<{ label: string; value: string }>;
  variants: ImportedVariant[];
  shippingDays: { min: number; max: number } | null;
  stock: number | null;
  fetchedAt: string;
}

export interface SupplierConfig {
  key: SupplierKey;
  label: string;
  configured: boolean;
  missing: string[];
}

export class SupplierImportError extends Error {
  status: number;
  code: string;
  constructor(message: string, code: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/** Minor units from a decimal string/number in the given currency. */
export function toMinor(value: unknown, exponent = 2): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === 'number' ? value : Number(String(value).replace(/[^\d.,-]/g, '').replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 10 ** exponent);
}

/** Strips tracking noise from a CDN image URL and keeps only http(s) links. */
export function cleanImage(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim().replace(/^\/\//, 'https://');
  if (!/^https?:\/\//i.test(trimmed)) return null;
  /* AliExpress thumbnails are 50x50 when the filename ends in _50x50.jpg. */
  return trimmed.replace(/_\d+x\d+(?=\.(?:jpg|jpeg|png|webp))/i, '');
}

export function dedupeImages(list: Array<string | null>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (!item || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out.slice(0, 12);
}
