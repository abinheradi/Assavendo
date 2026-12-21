import { NextRequest, NextResponse } from 'next/server';
import { getCartWithPricing, isUuid, cartMutation, type CartWithPricing } from '../../../lib/commerce/store';
import { attachCartCookie, tokenFromRequest } from '../../../lib/commerce/cookies';
import { limitRequest } from '../../../lib/rate-limit';

export const dynamic = 'force-dynamic';

function serialize(result: CartWithPricing, locale: string) {
  const { pricing } = result;
  return {
    locale,
    pricing: {
      currency: pricing.currency,
      baseCurrency: pricing.baseCurrency,
      countryCode: pricing.countryCode,
      fxRate: pricing.fxRate,
      appliedRate: pricing.appliedRate,
      fxSource: pricing.fxSource,
      fxRateAt: pricing.fxRateAt,
      fxAvailable: pricing.fxAvailable,
      merged: pricing.merged,
      lines: pricing.lines,
      issues: pricing.issues,
      shippingGroups: pricing.shippingGroups,
      subtotalMinor: pricing.subtotalMinor,
      discountMinor: pricing.discountMinor,
      shippingMinor: pricing.shippingMinor,
      taxMinor: pricing.taxMinor,
      totalMinor: pricing.totalMinor,
      display: pricing.display,
      appliedCoupon: pricing.appliedCoupon,
      couponRejected: pricing.couponRejected,
      itemCount: pricing.itemCount,
    },
  };
}

const MUTATION_ERRORS: Record<string, { en: string; fr: string }> = {
  invalid_quantity: { en: 'That quantity is not valid.', fr: 'Cette quantité n’est pas valide.' },
  product_unavailable: { en: 'This product is no longer available.', fr: 'Ce produit n’est plus disponible.' },
  variant_unavailable: { en: 'This option is no longer available.', fr: 'Cette option n’est plus disponible.' },
  cart_not_found: { en: 'Your cart could not be found.', fr: 'Votre panier est introuvable.' },
  invalid_currency: { en: 'Unsupported currency.', fr: 'Devise non prise en charge.' },
  invalid_country: { en: 'Invalid country code.', fr: 'Code pays invalide.' },
  invalid_coupon: { en: 'That coupon code is not valid.', fr: 'Ce code promo n’est pas valide.' },
  customer_input_required: { en: 'Enter the domain name for this item.', fr: 'Indiquez le nom de domaine de cet article.' },
  invalid_domain_name: { en: 'That is not a valid domain name.', fr: 'Ce nom de domaine n’est pas valide.' },
  customer_input_too_long: { en: 'That value is too long.', fr: 'Cette valeur est trop longue.' },
  cart_token_required: { en: 'Cart session missing.', fr: 'Session de panier manquante.' },
  not_configured: { en: 'The store is not configured yet.', fr: 'La boutique n’est pas encore configurée.' },
};

function localizedError(code: string, locale: string): string {
  const entry = MUTATION_ERRORS[code];
  if (!entry) return locale === 'fr' ? 'Opération impossible.' : 'Operation failed.';
  return locale === 'fr' ? entry.fr : entry.en;
}

export async function GET(request: NextRequest) {
  const locale = request.nextUrl.searchParams.get('locale') === 'fr' ? 'fr' : 'en';
  const { token, fresh } = tokenFromRequest(request);
  const result = await getCartWithPricing(token, locale);
  if (!result) {
    return attachCartCookie(NextResponse.json({ locale, pricing: null, error: localizedError('not_configured', locale) }, { status: 503 }), token, fresh);
  }
  return attachCartCookie(NextResponse.json(serialize(result, locale)), token, fresh);
}

export async function POST(request: NextRequest) {
  /* Chaque écriture relit le catalogue et recalcule les prix : une limite large arrête les
     boucles automatiques sans gêner un acheteur qui remplit son panier. */
  const limited = await limitRequest(request, 'cart', { max: 60, windowMs: 60 * 1000 },
    { fr: 'Trop d’actions sur le panier. Patientez une minute.', en: 'Too many cart actions. Wait a minute.' });
  if (limited) return limited;

  const locale = request.nextUrl.searchParams.get('locale') === 'fr' ? 'fr' : 'en';
  const { token, fresh } = tokenFromRequest(request);
  const fail = (body: Record<string, unknown>, status: number) =>
    attachCartCookie(NextResponse.json(body, { status }), token, fresh);

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return fail({ error: locale === 'fr' ? 'Requête invalide.' : 'Invalid request.' }, 400);
  }

  const action = String(body.action ?? '');
  const productId = body.productId;
  const variantId = body.variantId ?? null;
  const quantity = Number(body.quantity ?? 0);
  const customerInput = typeof body.customerInput === 'string' ? body.customerInput.slice(0, 300) : null;
  let mutation: { cart?: unknown; error?: string };

  switch (action) {
    case 'add':
      if (!isUuid(productId) || (variantId !== null && !isUuid(variantId)) || !Number.isFinite(quantity) || quantity <= 0) {
        return fail({ error: localizedError('invalid_quantity', locale) }, 400);
      }
      mutation = await cartMutation('add', token, { productId, variantId, quantity, customerInput });
      break;
    case 'input':
      if (!isUuid(body.itemId)) {
        return fail({ error: locale === 'fr' ? 'Ligne introuvable.' : 'Line not found.' }, 400);
      }
      mutation = await cartMutation('input', token, { itemId: body.itemId, customerInput });
      break;
    case 'set':
      if (!isUuid(body.itemId) || !Number.isFinite(quantity)) {
        return fail({ error: localizedError('invalid_quantity', locale) }, 400);
      }
      mutation = await cartMutation('set', token, { itemId: body.itemId, quantity });
      break;
    case 'remove':
      if (!isUuid(body.itemId)) {
        return fail({ error: locale === 'fr' ? 'Ligne introuvable.' : 'Line not found.' }, 400);
      }
      mutation = await cartMutation('remove', token, { itemId: body.itemId });
      break;
    case 'clear':
      mutation = await cartMutation('clear', token, {});
      break;
    case 'currency':
      if (!/^[A-Z]{3}$/.test(String(body.currency ?? '').toUpperCase())) {
        return fail({ error: localizedError('invalid_currency', locale) }, 400);
      }
      mutation = await cartMutation('currency', token, { currency: String(body.currency).toUpperCase() });
      break;
    case 'country': {
      const country = body.country === null || body.country === undefined ? null : String(body.country).toUpperCase();
      if (country !== null && !/^[A-Z]{2}$/.test(country)) {
        return fail({ error: localizedError('invalid_country', locale) }, 400);
      }
      mutation = await cartMutation('country', token, { country });
      break;
    }
    case 'coupon':
      mutation = await cartMutation('coupon', token, { code: body.code ? String(body.code).toUpperCase() : null });
      break;
    default:
      return fail({ error: locale === 'fr' ? 'Action inconnue.' : 'Unknown action.' }, 400);
  }

  if (mutation.error) {
    const status = mutation.error === 'product_unavailable' || mutation.error === 'cart_not_found' ? 404 : 400;
    return fail({ error: localizedError(mutation.error, locale), code: mutation.error }, status);
  }

  const priced = await getCartWithPricing(token, locale);
  if (!priced) return fail({ error: localizedError('not_configured', locale) }, 503);
  return attachCartCookie(NextResponse.json(serialize(priced, locale)), token, fresh);
}
