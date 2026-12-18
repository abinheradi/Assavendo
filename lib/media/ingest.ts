import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Copies supplier images into our own storage.
 *
 * A product photo hotlinked from a marketplace CDN disappears the day the supplier
 * renames the file or blocks the referrer — the listing then shows an empty frame. Every
 * image is therefore fetched once, checked, stored in the public `product-media` bucket and
 * the product keeps our URL, not theirs.
 */

const BUCKET = 'product-media';
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 12_000;

const ALLOWED: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
};

export interface IngestResult {
  /** Our stored URLs, in the order the candidates were accepted. */
  stored: string[];
  /** Candidates that were already ours, unreachable or not an image. */
  skipped: number;
  errors: string[];
}

function isManaged(url: string): boolean {
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(/\/$/, '');
  return Boolean(base) && url.startsWith(`${base}/storage/v1/object/public/${BUCKET}/`);
}

function extensionFrom(url: string, contentType: string): string {
  const byType = ALLOWED[contentType.split(';')[0].trim().toLowerCase()];
  if (byType) return byType;
  const byPath = url.split('?')[0].match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase();
  return byPath && ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'].includes(byPath) ? (byPath === 'jpeg' ? 'jpg' : byPath) : 'jpg';
}

/** Downloads one image and returns our public URL, or null when it cannot be trusted. */
async function ingestOne(
  supabase: SupabaseClient,
  productId: string,
  sourceUrl: string,
  index: number,
): Promise<string | null> {
  if (isManaged(sourceUrl)) return sourceUrl;
  let parsed: URL;
  try {
    parsed = new URL(sourceUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;

  const response = await fetch(parsed.toString(), {
    redirect: 'follow',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: {
      /* Some CDNs answer 403 to a bare request; a normal browser UA keeps them honest. */
      'User-Agent': 'Mozilla/5.0 (compatible; AssavendoCatalog/1.0)',
      Accept: 'image/avif,image/webp,image/*;q=0.9,*/*;q=0.5',
    },
  });
  if (!response.ok) throw new Error(`Image responded ${response.status}`);
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  if (!ALLOWED[contentType.split(';')[0].trim()]) throw new Error(`Unsupported image type: ${contentType || 'unknown'}`);

  const declared = Number(response.headers.get('content-length') ?? 0);
  if (declared && declared > MAX_IMAGE_BYTES) throw new Error('Image too large');

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.byteLength) throw new Error('Empty image');
  if (bytes.byteLength > MAX_IMAGE_BYTES) throw new Error('Image too large');

  const ext = extensionFrom(parsed.toString(), contentType);
  const path = `${productId}/source-${index + 1}-${Date.now().toString(36)}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, {
    contentType: contentType.split(';')[0].trim(),
    cacheControl: '31536000',
    upsert: false,
  });
  if (error) throw new Error(error.message);
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/**
 * Ingests a list of remote images for one product. Returns the stored URLs; unreachable
 * or non-image candidates are counted, never thrown — a broken supplier photo must not
 * fail a product creation.
 */
export async function ingestImages(
  supabase: SupabaseClient,
  productId: string,
  urls: Array<string | null | undefined>,
  limit = 8,
): Promise<IngestResult> {
  const candidates = Array.from(
    new Set(urls.filter((url): url is string => typeof url === 'string' && /^https?:\/\//i.test(url.trim())).map((url) => url.trim())),
  ).slice(0, limit);

  const stored: string[] = [];
  const errors: string[] = [];
  let skipped = 0;

  for (let index = 0; index < candidates.length; index++) {
    const url = candidates[index];
    try {
      const publicUrl = await ingestOne(supabase, productId, url, index);
      if (publicUrl) stored.push(publicUrl);
      else skipped += 1;
    } catch (error) {
      skipped += 1;
      errors.push(`${url.slice(0, 80)}: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }

  return { stored, skipped, errors };
}

/** Product columns that carry images: the main one, the gallery and the video posters. */
export function productImageSources(row: {
  image_url?: string | null;
  gallery?: unknown;
  video_urls?: unknown;
}): string[] {
  const out: string[] = [];
  const push = (value: unknown) => {
    if (typeof value === 'string' && /^https?:\/\//i.test(value)) out.push(value);
    else if (value && typeof value === 'object' && !Array.isArray(value)) {
      const record = value as Record<string, unknown>;
      for (const key of ['url', 'src', 'image', 'poster']) push(record[key]);
    }
  };
  push(row.image_url);
  if (Array.isArray(row.gallery)) row.gallery.forEach(push);
  if (Array.isArray(row.video_urls)) row.video_urls.forEach(push);
  return Array.from(new Set(out));
}

/**
 * Copies the images of one existing product and rewrites its columns. Returns how many
 * images now live in our storage; `moved: 0` means the product was already self-hosted.
 */
export async function ingestProductImages(
  supabase: SupabaseClient,
  productId: string,
): Promise<{ moved: number; total: number; skipped: number; errors: string[] }> {
  const { data, error } = await supabase
    .from('products')
    .select('id,image_url,gallery,video_urls')
    .eq('id', productId)
    .maybeSingle();
  if (error || !data) return { moved: 0, total: 0, skipped: 0, errors: [error?.message ?? 'Product not found'] };

  const sources = productImageSources(data as { image_url?: string | null; gallery?: unknown; video_urls?: unknown });
  const remote = sources.filter((url) => !isManaged(url));
  if (!remote.length) return { moved: 0, total: sources.length, skipped: 0, errors: [] };

  const result = await ingestImages(supabase, productId, remote, 12);
  if (!result.stored.length) return { moved: 0, total: sources.length, skipped: result.skipped, errors: result.errors };

  /* Keep the original order: the main image first, then the gallery. */
  const replacement = new Map<string, string>();
  remote.forEach((url, index) => {
    const stored = result.stored[index];
    if (stored) replacement.set(url, stored);
  });
  const mapUrl = (url: string) => replacement.get(url) ?? url;
  const row = data as { image_url?: string | null; gallery?: unknown; video_urls?: unknown };
  const nextGallery = Array.isArray(row.gallery) ? row.gallery.map((value) => (typeof value === 'string' ? mapUrl(value) : value)) : row.gallery;
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (row.image_url && replacement.has(row.image_url)) patch.image_url = mapUrl(row.image_url);
  if (nextGallery !== row.gallery) patch.gallery = nextGallery;
  await supabase.from('products').update(patch).eq('id', productId);

  return { moved: result.stored.length, total: sources.length, skipped: result.skipped, errors: result.errors };
}

/**
 * Sweep for listings that still point at a supplier CDN. An import can fail to copy its
 * photos (CDN refusing the request, timeout, quota), and a product that is already live
 * would then keep a borrowed image until someone notices. The scheduled run calls this so
 * the repair happens on its own, a few products per day, within the function's time budget.
 */
export async function ingestPendingProductImages(
  supabase: SupabaseClient,
  options: { limit?: number; timeBudgetMs?: number } = {},
): Promise<{ checked: number; moved: number; failures: string[] }> {
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 4), 1), 10);
  const budget = Math.max(options.timeBudgetMs ?? 15_000, 3_000);
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(/\/$/, '');
  if (!base) return { checked: 0, moved: 0, failures: [] };

  const { data, error } = await supabase
    .from('products')
    .select('id,image_url')
    .not('image_url', 'is', null)
    .not('image_url', 'like', `${base}/storage/v1/object/public/${BUCKET}/%`)
    .order('updated_at', { ascending: false })
    .limit(limit);
  if (error) return { checked: 0, moved: 0, failures: [error.message] };

  const started = Date.now();
  let moved = 0;
  const failures: string[] = [];
  for (const row of (data ?? []) as Array<{ id: string; image_url: string | null }>) {
    if (Date.now() - started > budget) break;
    if (!row.image_url || isManaged(row.image_url)) continue;
    const result = await ingestProductImages(supabase, row.id);
    moved += result.moved;
    if (result.errors.length) failures.push(`${row.id}: ${result.errors[0]}`);
  }

  return { checked: (data ?? []).length, moved, failures };
}
