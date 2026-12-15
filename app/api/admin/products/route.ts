import { NextRequest,NextResponse } from 'next/server';
import { getAdminContext } from '../../../../lib/admin';
export const dynamic='force-dynamic';
const slugPattern=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const kinds=new Set(['digital','service','physical']);
async function authorize(){const ctx=await getAdminContext();if(!ctx.user)return {ctx,response:NextResponse.json({error:'Sign in required.'},{status:401})};if(!ctx.isAdmin)return {ctx,response:NextResponse.json({error:'Administrator access required.'},{status:403})};if(!ctx.aal2)return {ctx,response:NextResponse.json({error:'MFA verification required.',mfaRequired:true},{status:403})};return {ctx,response:null};}
export async function POST(request:NextRequest){
 const {ctx,response}=await authorize();if(response)return response;
 try{const body=await request.json();const slug=String(body.slug??'');const titleEn=String(body.title_en??'').trim(),titleFr=String(body.title_fr??'').trim();const price=Number(body.base_price_minor);const currency=String(body.base_currency??'USD').toUpperCase();const kind=String(body.kind??'');
 if(!slugPattern.test(slug)||!titleEn||!titleFr||titleEn.length>180||titleFr.length>180||!Number.isSafeInteger(price)||price<0||! /^[A-Z]{3}$/.test(currency)||!kinds.has(kind))return NextResponse.json({error:'Check the required fields and price format.'},{status:400});
 const row={slug,title_en:titleEn,title_fr:titleFr,description_en:String(body.description_en??'').slice(0,10000),description_fr:String(body.description_fr??'').slice(0,10000),base_price_minor:price,base_currency:currency,kind,category_id:body.category_id||null,image_url:body.image_url?String(body.image_url).slice(0,1000):null,active:body.active===true,inventory_count:body.inventory_count===null||body.inventory_count===''?null:Math.max(0,Math.floor(Number(body.inventory_count)||0)),supplier_id:body.supplier_id||null};
 const {data,error}=await ctx.supabase.from('products').insert(row).select().single();if(error){console.error('Product insert failed',error.message);return NextResponse.json({error:error.code==='23505'?'That product slug already exists.':'Could not create this product.'},{status:400});}return NextResponse.json({product:data},{status:201});
 }catch{return NextResponse.json({error:'Invalid request body.'},{status:400});}
}
export async function PATCH(request:NextRequest){
 const {ctx,response}=await authorize();if(response)return response;
 try{const body=await request.json();const id=String(body.id??'');if(!/^[0-9a-f-]{36}$/i.test(id)||!body.changes||typeof body.changes!=='object')return NextResponse.json({error:'Invalid product update.'},{status:400});
 const allowed=['slug','title_en','title_fr','description_en','description_fr','base_price_minor','base_currency','kind','category_id','image_url','active','inventory_count','supplier_id'];const changes:Record<string,unknown>={};for(const key of allowed)if(Object.hasOwn(body.changes,key))changes[key]=body.changes[key];
 if(Object.hasOwn(changes,'slug')&&!slugPattern.test(String(changes.slug)))return NextResponse.json({error:'Invalid slug.'},{status:400});if(Object.hasOwn(changes,'base_price_minor')&&(!Number.isSafeInteger(Number(changes.base_price_minor))||Number(changes.base_price_minor)<0))return NextResponse.json({error:'Price must be a non-negative integer in minor currency units.'},{status:400});if(Object.hasOwn(changes,'kind')&&!kinds.has(String(changes.kind)))return NextResponse.json({error:'Invalid product type.'},{status:400});if(Object.hasOwn(changes,'base_currency'))changes.base_currency=String(changes.base_currency).toUpperCase();
 const {data,error}=await ctx.supabase.from('products').update(changes).eq('id',id).select().single();if(error){console.error('Product update failed',error.message);return NextResponse.json({error:'Could not update product.'},{status:400});}return NextResponse.json({product:data});
 }catch{return NextResponse.json({error:'Invalid request body.'},{status:400});}
}
export async function DELETE(request:NextRequest){const {ctx,response}=await authorize();if(response)return response;try{const {id}=await request.json();if(typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id))return NextResponse.json({error:'Invalid product id.'},{status:400});const {error}=await ctx.supabase.from('products').delete().eq('id',id);if(error)return NextResponse.json({error:'Could not delete product.'},{status:400});return NextResponse.json({ok:true});}catch{return NextResponse.json({error:'Invalid request body.'},{status:400});}}
