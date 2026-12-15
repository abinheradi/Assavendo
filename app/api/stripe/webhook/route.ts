import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import {currencyExponent} from '../../../../lib/money';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function POST(request:NextRequest){
 const secret=process.env.STRIPE_SECRET_KEY, webhookSecret=process.env.STRIPE_WEBHOOK_SECRET;
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL, serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
 const signature=request.headers.get('stripe-signature');
 if(!secret||!webhookSecret||!url||!serviceKey||!signature)return NextResponse.json({error:'Webhook is not configured.'},{status:503});
 const stripe=new Stripe(secret);
 let event:Stripe.Event;
 try{event=stripe.webhooks.constructEvent(await request.text(),signature,webhookSecret)}catch{return NextResponse.json({error:'Invalid signature.'},{status:400});}
 if(event.type!=='checkout.session.completed'&&event.type!=='checkout.session.async_payment_succeeded')return NextResponse.json({received:true});
 const session=event.data.object as Stripe.Checkout.Session;
 if(session.payment_status!=='paid')return NextResponse.json({error:'Payment is not settled.'},{status:409});
 const headers={apikey:serviceKey,Authorization:`Bearer ${serviceKey}`,'Content-Type':'application/json',Prefer:'return=representation,resolution=ignore-duplicates'};
 try{
   const found=await fetch(`${url}/rest/v1/orders?select=id&stripe_session_id=eq.${encodeURIComponent(session.id)}`,{headers:{apikey:serviceKey,Authorization:`Bearer ${serviceKey}`},cache:'no-store'});
   if(!found.ok)throw new Error('Could not query order');
   let rows=await found.json() as {id:string}[];
   if(!rows.length){
     const meta=session.metadata??{};
     const currency=(meta.base_currency||session.currency||'usd').toUpperCase();
     const baseSubtotal=Number(meta.base_subtotal_minor),shippingBase=Number(meta.shipping_total_minor??0);
     const fxRate=Number(meta.fx_rate);
     const displayCurrency=(meta.display_currency||session.currency||currency).toUpperCase();
     const expectedCountry=meta.shipping_country?.toUpperCase()||null,actualCountry=session.collected_information?.shipping_details?.address?.country?.toUpperCase()||null;
     const taxDisplay=Number(session.total_details?.amount_tax??0),conversion=fxRate*10**(currencyExponent(displayCurrency)-currencyExponent(currency)),taxBase=Math.round(taxDisplay/conversion);
     if(!Number.isSafeInteger(baseSubtotal)||baseSubtotal<0||!Number.isSafeInteger(shippingBase)||shippingBase<0||!Number.isSafeInteger(taxDisplay)||taxDisplay<0||!Number.isSafeInteger(taxBase)||taxBase<0||!Number.isFinite(fxRate)||fxRate<=0||expectedCountry&&expectedCountry!==actualCountry)return NextResponse.json({error:'Invalid order metadata or shipping destination.'},{status:400});
     const orderRes=await fetch(`${url}/rest/v1/orders`,{method:'POST',headers,body:JSON.stringify({customer_id:null,status:'paid',base_currency:currency,subtotal_minor:baseSubtotal,tax_minor:taxBase,total_minor:baseSubtotal+shippingBase+taxBase,shipping_total_minor:shippingBase,shipping_country:actualCountry,display_currency:displayCurrency,display_total_minor:session.amount_total??0,fx_rate:fxRate,fx_rate_at:meta.fx_rate_date?new Date(meta.fx_rate_date).toISOString():new Date().toISOString(),stripe_session_id:session.id,stripe_payment_intent_id:typeof session.payment_intent==='string'?session.payment_intent:null,shipping_address:session.collected_information?.shipping_details?.address??session.customer_details?.address??null})});
     if(!orderRes.ok)throw new Error('Could not save paid order');
     rows=await orderRes.json() as {id:string}[];
   }
   if(!rows[0])throw new Error('Order id missing');
   const full=await stripe.checkout.sessions.retrieve(session.id,{expand:['line_items.data.price.product']});
   const lineItems=full.line_items?.data??[];
   const items=lineItems.map(line=>{
     const product=line.price?.product;
     const safeProduct=product&&typeof product!=='string'&&!product.deleted?product:null;
     const productId=safeProduct?.metadata?.product_id;
     return productId?{order_id:rows[0].id,product_id:productId,title_snapshot:line.description??'Store item',unit_price_minor:Number(safeProduct?.metadata?.base_unit_minor??line.price?.unit_amount??0),quantity:line.quantity??1}:null;
   }).filter(Boolean);
   if(items.length){const itemResponse=await fetch(`${url}/rest/v1/order_items`,{method:'POST',headers,body:JSON.stringify(items)});if(!itemResponse.ok)throw new Error('Could not save order items');}
   const bySupplier=new Map<string,{order_id:string;supplier_id:string;items_snapshot:{product_id:string;title:string;quantity:number;unit_price_minor:number}[]}>();
   for(const line of lineItems){const product=line.price?.product;const safeProduct=product&&typeof product!=='string'&&!product.deleted?product:null;const metadata=safeProduct?.metadata;if(metadata?.kind!=='physical')continue;const supplierId=metadata.supplier_id;if(!supplierId||!/^[0-9a-f-]{36}$/i.test(supplierId))throw new Error('Paid physical line has no valid supplier');const job=bySupplier.get(supplierId)||{order_id:rows[0].id,supplier_id:supplierId,items_snapshot:[]};job.items_snapshot.push({product_id:metadata.product_id,title:line.description??'Physical item',quantity:line.quantity??1,unit_price_minor:Number(metadata.base_unit_minor??0)});bySupplier.set(supplierId,job)}
   const fulfillmentRows=Array.from(bySupplier.values());if(fulfillmentRows.length){const fulfillmentResponse=await fetch(`${url}/rest/v1/fulfillment_jobs`,{method:'POST',headers,body:JSON.stringify(fulfillmentRows)});if(!fulfillmentResponse.ok)throw new Error('Could not queue supplier fulfilment');}
   const eventRecord=await fetch(`${url}/rest/v1/stripe_events`,{method:'POST',headers,body:JSON.stringify({id:event.id,event_type:event.type,order_id:rows[0].id})});
   if(!eventRecord.ok&&eventRecord.status!==409)throw new Error('Could not record webhook event');
   return NextResponse.json({received:true});
 }catch(error){console.error('Stripe webhook processing failed',error instanceof Error?error.message:'unknown');return NextResponse.json({error:'Webhook processing failed. Stripe may retry.'},{status:500});}
}
