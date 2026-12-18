import { NextResponse } from 'next/server';
import { expandCountryCodes, isWorldwide } from '../../../../lib/commerce/regions';

export const dynamic = 'force-dynamic';

/**
 * Destination countries a customer may choose: the union of the active shipping rules, or the
 * full ISO table when one rule is worldwide ("ALL"). A store with no rule keeps the historical
 * shortlist so a digital-only catalogue is not drowned in 249 options.
 */
export async function GET() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.json({ countries: [], configured: false, worldwide: false });
  try {
    const res = await fetch(`${url}/rest/v1/shipping_zones?select=country_codes&active=eq.true`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      cache: 'no-store',
    });
    if (!res.ok) return NextResponse.json({ error: 'Shipping destinations are unavailable.' }, { status: 502 });
    const rows = (await res.json()) as { country_codes: string[] | null }[];
    const raw = rows.flatMap((row) => (Array.isArray(row.country_codes) ? row.country_codes : []));
    const worldwide = isWorldwide(raw);
    const countries = Array.from(new Set(raw.flatMap((codes) => expandCountryCodes([codes]))))
      .filter((code) => /^[A-Z]{2}$/.test(code))
      .sort();
    return NextResponse.json(
      { countries, worldwide, configured: true },
      { headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' } },
    );
  } catch {
    return NextResponse.json({ error: 'Shipping destinations are unavailable.' }, { status: 502 });
  }
}
