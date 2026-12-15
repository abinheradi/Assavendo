import { NextRequest, NextResponse } from 'next/server';
import { countryCurrency, supportedCurrencies } from '../../../lib/geo';
import { getFxRate } from '../../../lib/rates';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const base = (params.get('base') || 'USD').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(base)) {
    return NextResponse.json({ error: 'Invalid base currency.' }, { status: 400 });
  }

  const explicitCurrency = params.get('currency')?.trim().toUpperCase();
  const country = request.headers.get('x-vercel-ip-country')
    || request.headers.get('cf-ipcountry')
    || request.headers.get('x-country-code');
  const language = (request.headers.get('accept-language') || '').split(',')[0]?.split(';')[0] || '';
  const region = language.split('-')[1]?.toUpperCase();
  const detectedCountry = country || region || null;
  const currency = explicitCurrency || countryCurrency(country) || countryCurrency(region) || base;

  if (!supportedCurrencies.has(currency)) {
    return NextResponse.json({ error: 'Unsupported currency.' }, { status: 400 });
  }

  try {
    const result = await getFxRate(base, currency);
    return NextResponse.json(
      {
        currency,
        base,
        rate: result.rate,
        rateDate: result.rateAt,
        provider: result.source,
        detectedCountry,
      },
      { headers: { 'Cache-Control': explicitCurrency ? 'public, s-maxage=1800, stale-while-revalidate=86400' : 'private, no-store' } },
    );
  } catch {
    // Never mislabel an unconverted amount: fall back to the accounting currency.
    return NextResponse.json(
      { currency: base, base, rate: 1, rateDate: null, provider: 'base-currency-fallback', detectedCountry, unavailable: true },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
