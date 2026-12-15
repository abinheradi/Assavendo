import { NextRequest, NextResponse } from 'next/server';
import { getPublicSettings } from '../../../lib/commerce/store';
import { getFxRate } from '../../../lib/rates';
import { countryCurrency, supportedCurrencies } from '../../../lib/geo';

export const dynamic = 'force-dynamic';

/**
 * Storefront bootstrap config: public settings + display-currency FX.
 * Never returns secrets. Display prices on product cards are converted from base
 * currency with the same rate and FX margin the server uses for cart quotes.
 */
export async function GET(request: NextRequest) {
  const settings = await getPublicSettings();
  const params = request.nextUrl.searchParams;
  const requested = params.get('currency')?.trim().toUpperCase();
  const country = params.get('country')?.trim().toUpperCase()
    || request.headers.get('x-vercel-ip-country')
    || request.headers.get('cf-ipcountry')
    || null;
  const autoCurrency = requested && /^[A-Z]{3}$/.test(requested)
    ? requested
    : countryCurrency(country) || settings.base_currency;
  const currency = supportedCurrencies.has(autoCurrency) ? autoCurrency : settings.base_currency;

  let rate = 1;
  let rateAt: string | null = null;
  let source = 'same-currency';
  let fxAvailable = true;
  if (currency !== settings.base_currency) {
    try {
      const fx = await getFxRate(settings.base_currency, currency);
      rate = fx.rate;
      rateAt = fx.rateAt;
      source = fx.source;
    } catch {
      fxAvailable = false;
      source = 'unavailable';
    }
  }
  return NextResponse.json(
    {
      settings,
      currency: fxAvailable ? currency : settings.base_currency,
      baseCurrency: settings.base_currency,
      rate: fxAvailable ? rate : 1,
      appliedRate: fxAvailable ? rate * (1 + Number(settings.fx_margin_percent || 0) / 100) : 1,
      rateAt,
      source,
      fxAvailable,
      country: /^[A-Z]{2}$/.test(country ?? '') ? country : null,
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
