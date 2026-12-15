import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const currencySet = new Set(['usd', 'eur', 'gbp', 'cad', 'aud', 'chf', 'sek', 'nok', 'dkk', 'nzd', 'sgd', 'hkd', 'jpy']);
export async function POST(request: NextRequest) {
  const origin = request.headers.get('origin');
  const appUrl = process.env.APP_URL;
  if (!appUrl || !process.env.STRIPE_SECRET_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return NextResponse.json({ error: 'Checkout is not configured yet.' }, { status: 503 });
  }
  const expected = new URL(appUrl).origin;
  if (origin && origin !== expected) return NextResponse.json({ error: 'Origin not allowed.' }, { status: 403 });
  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== 'object' || !Array.isArray((body as {items?:unknown}).items)) return NextResponse.json({error:'Invalid cart.'},{status:400});
    const items = (body as {items:unknown[]}).items;
    if (items.length < 1 || items.length > 30) return NextResponse.json({error:'Cart must contain 1–30 items.'},{status:400});
    const cart = new Map<string, number>();
    for (const raw of items) {
      if (!raw || typeof raw !== 'object') return NextResponse.json({error:'Invalid cart item.'},{status:400});
      const item = raw as {slug?:unknown; quantity?:unknown};
      if (typeof item.slug !== 'string' || !/^[a-z0-9-]{1,100}$/.test(item.slug) || !Number.isInteger(item.quantity) || Number(item.quantity)<1 || Number(item.quantity)>20) return NextResponse.json({error:'Invalid item or quantity.'},{status:400});
      cart.set(item.slug, (cart.get(item.slug) ?? 0) + Number(item.quantity));
    }
    const slugs=Array.from(cart.keys());
    const supabaseUrl=process.env.NEXT_PUBLIC_SUPABASE_URL;
    const publicKey=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const catalogResponse=await fetch(`${supabaseUrl}/rest/v1/products?select=id,slug,title_en,base_price_minor,base_currency,kind,active&slug=in.(${slugs.join(',')})&active=eq.true`,{headers:{apikey:publicKey!,Authorization:`Bearer ${publicKey!}`},cache:'no-store'});
    if(!catalogResponse.ok)return NextResponse.json({error:'Could not validate items against the live catalog.'},{status:502});
    const products=await catalogResponse.json() as {id:string;slug:string;title_en:string;base_price_minor:number|string;base_currency:string;kind:string;active:boolean}[];
    if(products.length!==slugs.length)return NextResponse.json({error:'One or more products are unavailable.'},{status:400});
    if(products.some(p=>!Number.isSafeInteger(Number(p.base_price_minor))||Number(p.base_price_minor)<0))return NextResponse.json({error:'A catalog price is invalid.'},{status:400});
    const currencies=new Set(products.map(p=>p.base_currency.trim().toLowerCase()));
    if(currencies.size!==1)return NextResponse.json({error:'Cart products must share the store settlement currency.'},{status:400});
    const currency=Array.from(currencies)[0];
    if(!currencySet.has(currency))return NextResponse.json({error:'Settlement currency is not supported by this checkout.'},{status:400});
    const stripe=new Stripe(process.env.STRIPE_SECRET_KEY!);
    const session=await stripe.checkout.sessions.create({
      mode:'payment',
      line_items:products.map(p=>({price_data:{currency,unit_amount:Number(p.base_price_minor),product_data:{name:p.title_en,metadata:{product_id:p.id,kind:p.kind}}},quantity:cart.get(p.slug)!})),
      success_url:`${expected}/?checkout=success`,cancel_url:`${expected}/?checkout=cancelled`,
      billing_address_collection:'required',
      allow_promotion_codes:true,
    },{idempotencyKey:request.headers.get('x-checkout-idempotency-key')?.slice(0,255)});
    return NextResponse.json({url:session.url});
  } catch (error) {
    console.error('Checkout session creation failed', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({error:'Checkout could not be started. Please try again.'},{status:400});
  }
}
