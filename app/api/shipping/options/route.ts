import { NextRequest, NextResponse } from 'next/server';
import { getCartWithPricing } from '../../../../lib/commerce/store';
import { attachCartCookie, tokenFromRequest } from '../../../../lib/commerce/cookies';
import { quoteShipments } from '../../../../lib/shipping/options';
import { createAdminClient, createPublicClient } from '../../../../lib/supabase/admin';

export const dynamic = 'force-dynamic';
export const maxDuration = 45;

/**
 * Shipping choices for the current cart and destination.
 *
 * Body: { country?, locale?, preview? }
 *
 * `preview` ({ productId, variantId?, quantity? }) quotes a single product that is **not** in the
 * cart yet: the product page shows the two shipping modes, and their real prices, before the
 * buyer adds anything.
 * Answers with the supplier carriers (real rates and transit times, quoted live) and the
 * shop's own express rules, plus the credit state that decides whether the supplier order can
 * be placed without a human.
 */
interface Preview {
  productId: string;
  variantId: string | null;
  quantity: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readPreview(value: unknown): Preview | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const productId = String(raw.productId ?? '');
  if (!UUID.test(productId)) return null;
  const variantId = typeof raw.variantId === 'string' && UUID.test(raw.variantId) ? raw.variantId : null;
  const quantity = Math.min(999, Math.max(1, Math.trunc(Number(raw.quantity ?? 1)) || 1));
  return { productId, variantId, quantity };
}

/** A product that is not in the cart yet: only the supplier SKU and the variant reference matter. */
async function resolvePreview(preview: Preview): Promise<{ line: { productId: string; sku: string | null; quantity: number }; supplierId: string | null } | null> {
  for (const factory of [createAdminClient, createPublicClient]) {
    try {
      const sb = factory();
      const { data: product } = await sb
        .from('products')
        .select('id,supplier_id,sku')
        .eq('id', preview.productId)
        .maybeSingle();
      if (!product) continue;
      let sku = (product as { sku: string | null }).sku ?? null;
      if (preview.variantId) {
        const { data: variant } = await sb.from('product_variants').select('sku').eq('id', preview.variantId).maybeSingle();
        const variantSku = (variant as { sku: string | null } | null)?.sku ?? null;
        if (variantSku) sku = variantSku;
      }
      return {
        line: { productId: preview.productId, sku, quantity: preview.quantity },
        supplierId: (product as { supplier_id: string | null }).supplier_id ?? null,
      };
    } catch {
      continue;
    }
  }
  return null;
}

export async function POST(request: NextRequest) {
  const { token, fresh } = tokenFromRequest(request);
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    // an empty body simply quotes the cart as it stands
  }
  const locale = String(body.locale ?? 'fr') === 'en' ? 'en' : 'fr';

  const result = await getCartWithPricing(token, locale);
  if (!result) {
    return attachCartCookie(
      NextResponse.json({ error: locale === 'fr' ? 'La boutique n’est pas encore configurée.' : 'The store is not configured yet.' }, { status: 503 }),
      token,
      fresh,
    );
  }
  const { pricing } = result;

  const requested = typeof body.country === 'string' && /^[A-Za-z]{2}$/.test(body.country.trim())
    ? body.country.trim().toUpperCase()
    : pricing.countryCode;
  const country = requested ?? null;

  const physical = pricing.lines.filter((line) => line.physical);
  let supplierId = physical.find((line) => line.supplierId)?.supplierId ?? null;
  let lines = physical.map((line) => ({ productId: line.productId, sku: line.sku, quantity: line.quantity }));

  const preview = readPreview(body.preview);
  if (preview) {
    const resolved = await resolvePreview(preview);
    if (!resolved) {
      return attachCartCookie(
        NextResponse.json({ error: locale === 'fr' ? 'Produit introuvable.' : 'Product not found.' }, { status: 404 }),
        token,
        fresh,
      );
    }
    lines = [resolved.line];
    supplierId = resolved.supplierId;
  }

  const options = await quoteShipments({
    lines,
    country,
    baseCurrency: pricing.baseCurrency,
    supplierId,
    locale,
  });

  return attachCartCookie(
    NextResponse.json({ options, display: pricing.display, currency: pricing.currency }, { headers: { 'Cache-Control': 'private, no-store' } }),
    token,
    fresh,
  );
}
