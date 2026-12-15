import { NextResponse } from 'next/server';
import { getAdminContext } from '../../../../lib/admin';
export const dynamic='force-dynamic';
export async function GET(){
 const {supabase,user,isAdmin,aal2}=await getAdminContext();
 if(!user)return NextResponse.json({error:'Sign in required.'},{status:401});
 if(!isAdmin)return NextResponse.json({error:'This account is not assigned the store administrator role.'},{status:403});
 if(!aal2)return NextResponse.json({error:'Complete a verified authenticator step before accessing administration.',mfaRequired:true},{status:403});
  const [products,suppliers,shippingZones,fulfillments,settings,orders,categories,productCount,orderCount,customerCount]=await Promise.all([
  supabase.from('products').select('id,slug,title_en,title_fr,kind,base_price_minor,base_currency,active,inventory_count,supplier_id,created_at').order('created_at',{ascending:false}).limit(100),
  supabase.from('suppliers').select('id,name,status,contact_email,shipping_regions,sla_days,created_at').order('created_at',{ascending:false}).limit(100),
  supabase.from('shipping_zones').select('id,supplier_id,name,country_codes,amount_minor,base_currency,min_delivery_days,max_delivery_days,active,created_at').order('name').limit(500),
  supabase.from('fulfillment_jobs').select('id,order_id,supplier_id,status,supplier_order_ref,tracking_number,tracking_url,last_error,items_snapshot,created_at,updated_at,suppliers(name),orders(shipping_country)').order('created_at',{ascending:false}).limit(200),
  supabase.from('store_settings').select('key,value,updated_at').order('key'),
  supabase.from('orders').select('id,status,total_minor,base_currency,display_total_minor,shipping_total_minor,shipping_country,customer_id,created_at,display_currency,stripe_session_id').order('created_at',{ascending:false}).limit(50),
  supabase.from('categories').select('id,slug,name_en,name_fr,active').order('sort_order'),
  supabase.from('products').select('id',{count:'exact',head:true}),
  supabase.from('orders').select('id',{count:'exact',head:true}),
  supabase.from('profiles').select('id',{count:'exact',head:true}),
 ]);
 const error=[products,suppliers,shippingZones,fulfillments,settings,orders,categories].find(r=>r.error)?.error;
 if(error){console.error('Admin dashboard query error',error.message);return NextResponse.json({error:'Could not load the store dashboard.'},{status:500});}
 return NextResponse.json({products:products.data,suppliers:suppliers.data,shippingZones:shippingZones.data,fulfillments:fulfillments.data,settings:settings.data,orders:orders.data,categories:categories.data,stats:{products:productCount.count??0,orders:orderCount.count??0,customers:customerCount.count??0},admin:{email:user.email}});
}
