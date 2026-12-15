import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export async function GET() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.json({ products: [], configured: false });
  const response = await fetch(`${url}/rest/v1/products?select=id,slug,kind,title_en,title_fr,description_en,description_fr,base_price_minor,base_currency,image_url,metadata,categories(name_en,name_fr,slug)&active=eq.true&order=created_at.desc`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` }, next: { revalidate: 60 },
  });
  if (!response.ok) return NextResponse.json({ error: 'Catalog temporarily unavailable' }, { status: 502 });
  const rows = await response.json();
  return NextResponse.json({ configured: true, products: rows });
}
