import { NextResponse } from 'next/server';
import { getAdminContext } from '../../../../lib/admin';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { supabase, user, isAdmin, aal2 } = await getAdminContext();
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  if (!isAdmin) return NextResponse.json({ error: 'This account is not assigned the store administrator role.' }, { status: 403 });
  if (!aal2) return NextResponse.json({ error: 'Complete a verified authenticator step before accessing administration.', mfaRequired: true }, { status: 403 });

  const [products, suppliers, shippingZones, fulfillments, settings, orders, categories, coupons, quotes, contactRequests, productCount, orderCount, customerCount, paidOrders] = await Promise.all([
    supabase.from('products').select('id,slug,sku,title_en,title_fr,short_description_en,short_description_fr,product_type,kind,status,visible,b2b_only,base_price_minor,base_currency,compare_at_price_minor,min_order_quantity,order_multiple,pack_size,unit_label,inventory_count,track_inventory,supplier_id,category_id,image_url,created_at').order('created_at', { ascending: false }).limit(200),
    supabase.from('suppliers').select('id,name,status,contact_email,shipping_regions,sla_days,created_at').order('created_at', { ascending: false }).limit(100),
    supabase.from('shipping_zones').select('id,supplier_id,name,country_codes,amount_minor,base_currency,min_delivery_days,max_delivery_days,free_shipping_threshold_minor,active,created_at').order('name').limit(500),
    supabase.from('fulfillment_jobs').select('id,order_id,supplier_id,status,supplier_order_ref,tracking_number,tracking_url,last_error,items_snapshot,created_at,updated_at,suppliers(name),orders(order_number,shipping_country)').order('created_at', { ascending: false }).limit(200),
    supabase.from('store_settings').select('key,value,updated_at').order('key'),
    supabase.from('orders').select('id,order_number,status,payment_status,fulfillment_status,total_minor,base_currency,display_currency,display_total_minor,shipping_total_minor,shipping_country,customer_email,locale,created_at').order('created_at', { ascending: false }).limit(100),
    supabase.from('categories').select('id,slug,name_en,name_fr,active,sort_order').order('sort_order'),
    supabase.from('coupons').select('id,code,description_en,description_fr,kind,value,currency,applies_to,min_subtotal_minor,max_redemptions,max_per_customer,starts_at,ends_at,active').order('created_at', { ascending: false }).limit(100),
    supabase.from('price_quotes').select('id,status,display_currency,total_minor,display_total_minor,country_code,expires_at,created_at').order('created_at', { ascending: false }).limit(20),
    supabase.from('contact_requests').select('id,created_at,locale,name,email,phone,website,problem_slug,problem_title,test_tool,test_target,message,source,status').order('created_at', { ascending: false }).limit(200),
    supabase.from('products').select('id', { count: 'exact', head: true }),
    supabase.from('orders').select('id', { count: 'exact', head: true }),
    supabase.from('profiles').select('id', { count: 'exact', head: true }),
    supabase.from('orders').select('total_minor,base_currency,payment_status,created_at').eq('payment_status', 'paid').order('created_at', { ascending: false }).limit(500),
  ]);

  const error = [products, suppliers, shippingZones, fulfillments, settings, orders, categories].find((r) => r.error)?.error;
  if (error) {
    console.error('Admin dashboard query error', error.message);
    return NextResponse.json({ error: 'Could not load the store dashboard.' }, { status: 500 });
  }

  const paid = (paidOrders.data ?? []) as Array<{ total_minor: number | string; base_currency: string; created_at: string }>;
  const now = Date.now();
  const revenue30 = paid
    .filter((o) => now - new Date(o.created_at).getTime() <= 30 * 86_400_000)
    .reduce((sum, o) => sum + Number(o.total_minor ?? 0), 0);
  const revenueTotal = paid.reduce((sum, o) => sum + Number(o.total_minor ?? 0), 0);

  return NextResponse.json({
    products: products.data,
    suppliers: suppliers.data,
    shippingZones: shippingZones.data,
    fulfillments: fulfillments.data,
    settings: settings.data,
    orders: orders.data,
    categories: categories.data,
    coupons: coupons.data,
    quotes: quotes.data,
    contactRequests: contactRequests.error ? [] : (contactRequests.data ?? []),
    stats: {
      products: productCount.count ?? 0,
      orders: orderCount.count ?? 0,
      customers: customerCount.count ?? 0,
      paidOrders: paid.length,
      revenue30BaseMinor: revenue30,
      revenueTotalBaseMinor: revenueTotal,
    },
    admin: { email: user.email },
  });
}
