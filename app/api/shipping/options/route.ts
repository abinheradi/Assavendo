import { NextRequest, NextResponse } from 'next/server';
import { getCartWithPricing } from '../../../../lib/commerce/store';
import { attachCartCookie, tokenFromRequest } from '../../../../lib/commerce/cookies';
import { quoteShipments } from '../../../../lib/shipping/options';

export const dynamic = 'force-dynamic';
export const maxDuration = 45;

/**
 * Shipping choices for the current cart and destination.
 *
 * Body: { country?, locale? }
 * Answers with the supplier carriers (real rates and transit times, quoted live) and the
 * shop's own express rules, plus the credit state that decides whether the supplier order can
 * be placed without a human.
 */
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
  const supplierId = physical.find((line) => line.supplierId)?.supplierId ?? null;

  const options = await quoteShipments({
    lines: physical.map((line) => ({ productId: line.productId, sku: line.sku, quantity: line.quantity })),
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
