import { NextRequest, NextResponse } from 'next/server';
import { getPublishedCatalog, publicProduct } from '../../../lib/commerce/store';

export const dynamic = 'force-dynamic';

/**
 * Public catalog endpoint. Returns published products with live variants, quantity tiers
 * and availability. The storefront renders prices from base currency + FX on the client,
 * while the cart/quote endpoints always recompute authoritative amounts server-side.
 */
export async function GET(request: NextRequest) {
  const locale = request.nextUrl.searchParams.get('locale') === 'en' ? 'en' : 'fr';
  try {
    const catalog = await getPublishedCatalog();
    return NextResponse.json(
      {
        configured: true,
        locale,
        products: catalog.map((p) => publicProduct(p, locale)),
      },
      { headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' } },
    );
  } catch (error) {
    console.error('Catalog load failed', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ configured: true, products: [], error: 'Catalog temporarily unavailable' }, { status: 502 });
  }
}
