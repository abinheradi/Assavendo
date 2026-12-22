import { NextRequest, NextResponse } from 'next/server';
import { cartMutation, getCartWithPricing, isUuid, type ShippingOverride } from '../../../lib/commerce/store';
import { attachCartCookie, tokenFromRequest } from '../../../lib/commerce/cookies';
import { createAdminClient } from '../../../lib/supabase/admin';
import { signQuotePayload } from '../../../lib/commerce/quote-integrity';
import { quoteShipments, type ShipmentOptions } from '../../../lib/shipping/options';
import { expressRateMinor, normalizeStepGrams, shippedWeightGrams } from '../../../lib/shipping/rates';
import { expressZonesForCountry } from '../../../lib/shipping/express';
import { limitRequest } from '../../../lib/rate-limit';

export const dynamic = 'force-dynamic';

/**
 * Creates a server-side, expiring price quote for the current cart.
 * Body: { currency?, country?, couponCode?, locale? }
 * The quote freezes prices, FX rate, tiers, coupon, shipping and total for quote_ttl_minutes.
 */
export async function POST(request: NextRequest) {
  /* Un devis recalcule des prix et peut appeler le taux de change : on plafonne par adresse. */
  const limited = await limitRequest(request, 'quote', { max: 30, windowMs: 5 * 60 * 1000, failClosed: true },
    { fr: 'Trop de demandes de prix. Patientez un instant.', en: 'Too many price requests. Please wait a moment.' });
  if (limited) return limited;
  const { token, fresh } = tokenFromRequest(request);
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    // empty body is allowed: quote the cart as currently configured
  }
  const locale = String(body.locale ?? 'fr') === 'en' ? 'en' : 'fr';

  if (typeof body.currency === 'string' && /^[A-Z]{3}$/.test(body.currency.toUpperCase())) {
    await cartMutation('currency', token, { currency: body.currency.toUpperCase() });
  }
  if (body.country !== undefined) {
    const country = body.country === null || body.country === '' ? null : String(body.country).toUpperCase();
    if (country === null || /^[A-Z]{2}$/.test(country)) {
      await cartMutation('country', token, { country });
    }
  }
  if (body.couponCode !== undefined) {
    await cartMutation('coupon', token, { code: body.couponCode ? String(body.couponCode).toUpperCase() : null });
  }

  const baseResult = await getCartWithPricing(token, locale);
  if (!baseResult) {
    return attachCartCookie(
      NextResponse.json({ error: locale === 'fr' ? 'La boutique n’est pas encore configurée.' : 'The store is not configured yet.' }, { status: 503 }),
      token,
      fresh,
    );
  }
  /* Shipping choice: the buyer either takes the supplier's own carrier or one of the shop's
     express rules. The chosen price is frozen into the quote, never read from the browser. */
  const requestedMethod = body.shippingMethod === 'express' ? 'express' : body.shippingMethod === 'supplier' ? 'supplier' : null;
  const requestedCarrier = typeof body.shippingCarrier === 'string' ? body.shippingCarrier.trim().slice(0, 120) : null;
  let shipmentOptions: ShipmentOptions | null = null;
  let shippingOverride: ShippingOverride | null = null;
  const physical = baseResult.pricing.lines.filter((line) => line.physical);
  const supplierId = physical.find((line) => line.supplierId)?.supplierId ?? null;
  if (requestedMethod && physical.length && baseResult.pricing.countryCode) {
    if (requestedMethod === 'express') {
      /* Express never calls the supplier: the shop's own rules already carry the price. */
      /* Express is the shop's own manual service: its carriers are listed for this destination. */
      const matches = await expressZonesForCountry(baseResult.pricing.countryCode);
      const zone = matches.find((entry) => entry.name === requestedCarrier) ?? matches[0] ?? null;
      if (zone) {
        /* Express rules bill the real parcel weight, counted with every cart quantity. */
        const weight = shippedWeightGrams(
          physical.map((line) => ({ weightGrams: line.weightGrams, quantity: line.quantity })),
        );
        shippingOverride = {
          supplierId,
          amountMinor: expressRateMinor(
            {
              baseMinor: Number(zone.amount_minor),
              pricePerKgMinor: Number(zone.price_per_kg_minor ?? 0),
              stepGrams: normalizeStepGrams(zone.billing_step_grams),
            },
            weight.grams,
          ),
          minDays: zone.min_delivery_days,
          maxDays: zone.max_delivery_days,
          carrier: zone.name,
          method: 'express',
        };
      }
    } else {
      shipmentOptions = await quoteShipments({
        lines: physical.map((line) => ({ productId: line.productId, sku: line.sku, quantity: line.quantity })),
        country: baseResult.pricing.countryCode,
        baseCurrency: baseResult.pricing.baseCurrency,
        supplierId,
        locale,
      });
      const pool = shipmentOptions.supplier.carriers;
      const carrier = pool.find((entry) => entry.name === requestedCarrier) ?? pool[0] ?? null;
      if (carrier) {
        shippingOverride = {
          supplierId,
          amountMinor: carrier.priceMinor,
          minDays: carrier.minDays,
          maxDays: carrier.maxDays,
          carrier: carrier.name,
          method: 'supplier',
        };
      }
    }
  }

  const result = shippingOverride ? await getCartWithPricing(token, locale, { shippingOverride }) : baseResult;
  if (!result) {
    return attachCartCookie(
      NextResponse.json({ error: locale === 'fr' ? 'La boutique n’est pas encore configurée.' : 'The store is not configured yet.' }, { status: 503 }),
      token,
      fresh,
    );
  }
  const { cart, pricing, settings } = result;

  if (!pricing.lines.length) {
    return attachCartCookie(
      NextResponse.json({ error: locale === 'fr' ? 'Votre panier est vide.' : 'Your cart is empty.', code: 'empty_cart' }, { status: 400 }),
      token,
      fresh,
    );
  }

  const blocking = pricing.issues.filter((i) => i.severity === 'error');
  if (blocking.length) {
    return attachCartCookie(
      NextResponse.json(
        {
          error: locale === 'fr' ? 'Le panier doit être corrigé avant de continuer.' : 'Please resolve the cart issues before continuing.',
          code: 'cart_invalid',
          issues: pricing.issues,
        },
        { status: 409 },
      ),
      token,
      fresh,
    );
  }

  const payload = {
    lines: pricing.lines.map((l) => ({
      key: l.key,
      productId: l.productId,
      variantId: l.variantId,
      slug: l.slug,
      sku: l.sku,
      title: l.title,
      variantName: l.variantName,
      type: l.type,
      image: l.image,
      categoryId: l.categoryId,
      quantity: l.quantity,
      unitLabel: l.unitLabel,
      listUnitPriceMinor: l.listUnitPriceMinor,
      effectiveUnitPriceMinor: l.effectiveUnitPriceMinor,
      lineTotalMinor: l.lineTotalMinor,
      savedMinor: l.savedMinor,
      tierApplied: l.tierApplied,
      appliedTier: l.appliedTier,
      physical: l.physical,
      supplierId: l.supplierId,
      currency: l.currency,
      customerInput: l.customerInput,
    })),
    shippingGroups: pricing.shippingGroups,
    subtotalMinor: pricing.subtotalMinor,
    discountMinor: pricing.discountMinor,
    shippingMinor: pricing.shippingMinor,
    taxMinor: pricing.taxMinor,
    totalMinor: pricing.totalMinor,
    display: pricing.display,
    appliedCoupon: pricing.appliedCoupon,
    couponCode: pricing.appliedCoupon?.code ?? null,
    fxRate: pricing.fxRate,
    appliedRate: pricing.appliedRate,
    fxSource: pricing.fxSource,
    fxRateAt: pricing.fxRateAt,
    fxMarginPercent: pricing.fxMarginPercent,
    countryCode: pricing.countryCode,
    currency: pricing.currency,
    baseCurrency: pricing.baseCurrency,
    taxMode: settings.tax_mode,
    /* Shipping choice and the automation decision travel with the quote: the order stores them
       and the payment webhook reads them to decide whether to buy from the supplier. */
    shipping: shippingOverride
      ? {
        method: shippingOverride.method,
        carrier: shippingOverride.carrier,
        priceMinor: shippingOverride.amountMinor,
        minDays: shippingOverride.minDays,
        maxDays: shippingOverride.maxDays,
        auto: Boolean(
          shipmentOptions?.supplier.carriers.find((entry) => entry.name === shippingOverride?.carrier)?.auto,
        ),
        note:
          shipmentOptions?.supplier.carriers.find((entry) => entry.name === shippingOverride?.carrier)?.note
          ?? (shippingOverride.method === 'express'
            ? (locale === 'fr' ? 'Expédition manuelle (transporteur tiers)' : 'Manual shipping (third-party carrier)')
            : null),
      }
      : null,
  };

  /* Création de devis : rôle serveur uniquement. La RPC n'est plus exécutable par un visiteur,
     sinon n'importe qui pouvait fabriquer un devis aux montants de son choix (l'audit du
     22 décembre 2026 l'a démontré). Le payload est de plus signé : le checkout refuse un devis
     qui ne vient pas d'ici, même écrit autrement. */
  const sb = createAdminClient();
  const { data, error } = await sb.rpc('av_create_quote', {
    p_token: token,
    p_quote: {
      cart_id: cart.id,
      base_currency: pricing.baseCurrency,
      display_currency: pricing.currency,
      fx_rate: pricing.fxRate,
      applied_rate: pricing.appliedRate,
      fx_source: pricing.fxSource,
      fx_rate_at: pricing.fxRateAt,
      fx_margin_percent: pricing.fxMarginPercent,
      country_code: pricing.countryCode,
      subtotal_minor: pricing.subtotalMinor,
      discount_minor: pricing.discountMinor,
      shipping_minor: pricing.shippingMinor,
      tax_minor: pricing.taxMinor,
      total_minor: pricing.totalMinor,
      display_subtotal_minor: pricing.display.subtotalMinor,
      display_discount_minor: pricing.display.discountMinor,
      display_shipping_minor: pricing.display.shippingMinor,
      display_tax_minor: pricing.display.taxMinor,
      display_total_minor: pricing.display.totalMinor,
      coupon_code: pricing.appliedCoupon?.code ?? null,
      payload: signQuotePayload(payload as unknown as Record<string, unknown>),
    },
  });
  if (error || !data) {
    console.error('Quote creation failed', error?.message ?? 'unknown');
    return attachCartCookie(
      NextResponse.json({ error: locale === 'fr' ? 'Impossible de préparer le devis.' : 'Could not prepare the quote.' }, { status: 500 }),
      token,
      fresh,
    );
  }
  const created = data as { id: string; expires_at: string };
  return attachCartCookie(
    NextResponse.json(
      {
        quote: {
          id: created.id,
          expiresAt: created.expires_at,
          currency: pricing.currency,
          baseCurrency: pricing.baseCurrency,
          display: pricing.display,
          appliedCoupon: pricing.appliedCoupon,
          issues: pricing.issues,
          shipping: payload.shipping,
        },
        pricing: {
          lines: payload.lines,
          shippingGroups: payload.shippingGroups,
          display: pricing.display,
          appliedCoupon: pricing.appliedCoupon,
          fxRate: pricing.fxRate,
          fxRateAt: pricing.fxRateAt,
          fxSource: pricing.fxSource,
        },
      },
      { status: 201 },
    ),
    token,
    fresh,
  );
}

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get('id');
  if (!isUuid(id)) return NextResponse.json({ error: 'Invalid quote.' }, { status: 400 });
  const { token } = tokenFromRequest(request);
  const sb = createAdminClient();
  const { data, error } = await sb.rpc('av_get_quote', { p_id: id, p_token: token });
  if (error || !data) return NextResponse.json({ error: 'Quote not found.' }, { status: 404 });
  return NextResponse.json({ quote: data });
}
