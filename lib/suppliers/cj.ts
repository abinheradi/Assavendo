import { cleanImage, dedupeImages, SupplierImportError, toMinor, type ImportedProduct, type ImportedVariant } from './types';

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

export function cjProductId(url: string): string | null {
  try {
    const parsed = new URL(url);
    const pid = parsed.searchParams.get('pid') ?? parsed.searchParams.get('productId');
    if (pid && /^[A-Za-z0-9_-]{6,}$/.test(pid)) return pid;
    const pathMatch = parsed.pathname.match(/(CJ[A-Za-z0-9]+-[A-Za-z0-9]+)/i);
    if (pathMatch) return pathMatch[1];
  } catch {
    const loose = url.match(/(CJ[A-Za-z0-9]+-[A-Za-z0-9]+)/i);
    if (loose) return loose[1];
  }
  return null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function str(source: Record<string, unknown>, key: string): string {
  const value = source[key];
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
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

export async function importFromCj(url: string, timeoutMs = 20_000): Promise<ImportedProduct> {
  const missing = cjMissingEnv();
  if (missing.length) {
    throw new SupplierImportError(
      `API CJ Dropshipping non configurée : renseignez ${missing.join(', ')} dans les variables d’environnement Vercel.`,
      'cj_not_configured',
      503,
    );
  }
  const pid = cjProductId(url);
  if (!pid) {
    throw new SupplierImportError(
      'Identifiant produit CJ introuvable dans ce lien. Dans votre compte CJ Dropshipping, ouvrez la fiche produit : '
      + 'l’identifiant est dans l’adresse, après « ?pid= », sous la forme CJ1234567-1234567890. '
      + 'Collez l’adresse complète, ou seulement cet identifiant.',
      'cj_bad_link',
    );
  }

  const token = await accessToken(timeoutMs);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let json: Record<string, unknown> | null = null;
  try {
    const res = await fetch(`${BASE}/product/query?pid=${encodeURIComponent(pid)}`, {
      headers: { 'CJ-Access-Token': token, Accept: 'application/json' },
      signal: controller.signal,
      cache: 'no-store',
    });
    json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) throw new SupplierImportError(`CJ a répondu ${res.status}.`, 'cj_http', 502);
  } catch (error) {
    if (error instanceof SupplierImportError) throw error;
    const timedOut = error instanceof Error && error.name === 'AbortError';
    throw new SupplierImportError(timedOut ? 'CJ n’a pas répondu à temps.' : 'Connexion à CJ impossible.', 'cj_network', 502);
  } finally {
    clearTimeout(timer);
  }

  const data = asRecord(json?.data);
  if (!json || json.result === false || !data) {
    throw new SupplierImportError(`CJ : ${String(json?.message ?? 'produit introuvable')}.`, 'cj_empty', 502);
  }

  const title = str(data, 'productNameEn') || str(data, 'productName');
  if (!title) throw new SupplierImportError('CJ n’a renvoyé aucun titre exploitable.', 'cj_no_title', 502);

  const images = dedupeImages([
    cleanImage(str(data, 'bigImage')),
    cleanImage(str(data, 'productImage')),
    ...(Array.isArray(data.productImageSet)
      ? (data.productImageSet as unknown[]).map((raw) => cleanImage(asRecord(raw) ? str(asRecord(raw) as Record<string, unknown>, 'imageUrl') : raw))
      : []),
  ]);

  const variants: ImportedVariant[] = [];
  if (Array.isArray(data.variantList)) {
    for (const raw of data.variantList as unknown[]) {
      const variant = asRecord(raw);
      if (!variant) continue;
      variants.push({
        sku: str(variant, 'variantSku') || null,
        name: str(variant, 'variantStandard') || str(variant, 'variantNameEn') || 'Default',
        priceMinor: toMinor(str(variant, 'variantSellPrice') || str(variant, 'variantPrice')),
        stock: Number.isFinite(Number(str(variant, 'variantInventory'))) ? Number(str(variant, 'variantInventory')) : null,
      });
    }
  }

  const specText = str(data, 'description');
  const specs = specText
    .split(/<[^>]+>|\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 40)
    .map((line) => {
      const [label, ...rest] = line.split(':');
      return rest.length ? { label: label.trim(), value: rest.join(':').trim() } : { label: 'Détail', value: line };
    });

  const prices = variants.map((v) => v.priceMinor).filter((v): v is number => typeof v === 'number' && v > 0);

  return {
    provider: 'cj',
    providerLabel: 'CJ Dropshipping',
    sourceUrl: `https://www.cjdropshipping.com/product-detail.html?pid=${encodeURIComponent(pid)}`,
    externalId: pid,
    title,
    description: specText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
    images,
    priceMinor: prices.length ? Math.min(...prices) : toMinor(str(data, 'sellPrice')),
    currency: 'USD',
    moq: 1,
    specs: specs.filter((s) => s.value.length > 0).slice(0, 20),
    variants,
    shippingDays: null,
    stock: variants.reduce<number | null>((total, v) => (v.stock === null ? total : (total ?? 0) + v.stock), null),
    fetchedAt: new Date().toISOString(),
  };
}
