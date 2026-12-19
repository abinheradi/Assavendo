/* Normalised shape produced by every supplier API adapter. */

export type SupplierKey = 'aliexpress' | 'cj';

export interface ImportedVariant {
  sku: string | null;
  /** Supplier-side variant id (CJ `vid`); required to quote freight and place an order. */
  vid?: string | null;
  name: string;
  /** Parsed supplier options (colour, size…) when the supplier names them explicitly. */
  options?: Record<string, string>;
  priceMinor: number | null;
  stock: number | null;
}

export interface ImportedProduct {
  provider: SupplierKey;
  providerLabel: string;
  sourceUrl: string;
  /** The page the operator pasted, when it is more precise than the API link. */
  pageUrl?: string | null;
  externalId: string;
  title: string;
  description: string;
  images: string[];
  videos: string[];
  /** Raw supplier video records (id, cover, duration) when the API exposes them. */
  videoRecords?: Array<{ id: string; url: string; cover: string | null; duration: number | null; free: boolean }>;
  /** Clips the supplier sells: reported so an empty gallery is understood, never imported. */
  videosSkippedPaid?: number;
  /** Category labels as the supplier names them, most specific first. */
  categoryHints: string[];
  priceMinor: number | null;
  currency: string;
  moq: number | null;
  specs: Array<{ label: string; value: string }>;
  variants: ImportedVariant[];
  shippingDays: { min: number; max: number } | null;
  stock: number | null;
  fetchedAt: string;
  /** Supplier logistics facts, written straight onto the product columns at import. */
  weightGrams?: number | null;
  lengthMm?: number | null;
  widthMm?: number | null;
  heightMm?: number | null;
  /** ISO-2 country the parcel actually leaves from, and every warehouse that can ship it. */
  originCountry?: string | null;
  shippingOrigins?: string[];
  hsCode?: string | null;
  supplierSku?: string | null;
  supplierName?: string | null;
  customsName?: string | null;
  material?: string | null;
  packing?: string | null;
  /** Logistics property keywords (COMMON, BATTERY, LIQUID…). */
  logistics?: string[];
  warrantyMonths?: number | null;
  /** Handling time before dispatch, in days. */
  processingDays?: number | null;
  /** Supplier category path, parents first. */
  categoryPath?: string | null;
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

export function dedupeLabels(list: Array<string | null | undefined>): string[] {
  const out: string[] = [];
  for (const item of list) {
    const label = typeof item === 'string' ? item.replace(/\s+/g, ' ').trim() : '';
    if (label.length < 2 || label.length > 80 || !/[a-z]/i.test(label)) continue;
    if (!out.includes(label)) out.push(label);
  }
  return out.slice(0, 6);
}

const VIDEO_URL = /https?:\/\/[^\s"'<>\\]+\.(?:mp4|webm|mov|m4v)(?:\?[^\s"'<>\\]*)?/gi;

/**
 * Supplier payloads bury their videos in different shapes (`videoList`, `ae_video_dtos`,
 * description HTML…). Walking the whole response and keeping every playable URL is the only
 * reliable way to stop losing them, which is why imported products used to arrive without video.
 */
export function extractVideos(payload: unknown, max = 6): string[] {
  const found: string[] = [];
  const walk = (node: unknown, depth: number) => {
    if (depth > 8 || found.length >= max) return;
    if (typeof node === 'string') {
      const clean = node.replace(/\\\//g, '/').replace(/&amp;/g, '&');
      for (const match of clean.match(VIDEO_URL) ?? []) {
        const url = match.trim();
        if (!found.includes(url)) found.push(url);
        if (found.length >= max) return;
      }
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }
    if (node && typeof node === 'object') {
      for (const value of Object.values(node as Record<string, unknown>)) walk(value, depth + 1);
    }
  };
  walk(payload, 0);
  return found.slice(0, max);
}

export function dedupeImages(list: Array<string | null>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (!item || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out.slice(0, 20);
}
