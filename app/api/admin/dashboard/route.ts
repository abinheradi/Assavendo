import { NextResponse } from 'next/server';
import { getAdminContext } from '../../../../lib/admin';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { supabase, user, isAdmin, aal2 } = await getAdminContext();
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  if (!isAdmin) return NextResponse.json({ error: 'This account is not assigned the store administrator role.' }, { status: 403 });
  if (!aal2) return NextResponse.json({ error: 'Complete a verified authenticator step before accessing administration.', mfaRequired: true }, { status: 403 });

  const [
    products, suppliers, shippingZones, fulfillments, settings, orders, categories, coupons, quotes,
    contactRequests, profiles, audit, productCount, orderCount, customerCount, paidOrders,
  ] = await Promise.all([
    supabase.from('products').select('id,slug,sku,title_en,title_fr,short_description_en,short_description_fr,product_type,kind,status,visible,b2b_only,base_price_minor,base_currency,compare_at_price_minor,min_order_quantity,order_multiple,max_order_quantity,pack_size,tier_mode,unit_label,inventory_count,track_inventory,backorder_allowed,supplier_id,category_id,image_url,weight_grams,cost_price_minor,margin_percent,tax_class,tags,gallery,video_urls,length_mm,width_mm,height_mm,hs_code,barcode,origin_country,condition,warranty_months,processing_days,specs,supplier_sku,supplier_url,description_en,description_fr,metadata,publish_at,unpublish_at,created_at').order('created_at', { ascending: false }).limit(500),
    supabase.from('suppliers').select('id,name,status,contact_email,shipping_regions,sla_days,api_secret_ref,created_at,adapter,auth_type,api_base_url,api_key_ref,feed_url,currency,default_margin_percent,default_moq,default_pack_size,warehouse_country,handling_days,column_mapping,parameter_mapping,sync_enabled,auto_order_enabled,sync_interval_minutes,last_sync_at,payment_terms,returns_policy,notes,updated_at').order('created_at', { ascending: false }).limit(200),
    supabase.from('shipping_zones').select('id,supplier_id,name,country_codes,amount_minor,price_per_kg_minor,billing_step_grams,base_currency,min_delivery_days,max_delivery_days,free_shipping_threshold_minor,active,created_at').order('name').limit(500),
    supabase.from('fulfillment_jobs').select('id,order_id,supplier_id,status,supplier_order_ref,tracking_number,tracking_url,last_error,items_snapshot,created_at,updated_at,suppliers(name),orders(order_number,shipping_country)').order('created_at', { ascending: false }).limit(300),
    supabase.from('store_settings').select('key,value,updated_at').order('key'),
    supabase.from('orders').select('id,order_number,status,payment_status,fulfillment_status,total_minor,base_currency,display_currency,display_total_minor,shipping_total_minor,shipping_country,shipping_address,billing_address,discount_minor,refunded_minor,tax_minor,customer_email,locale,created_at').order('created_at', { ascending: false }).limit(300),
    /* product_type, unit_label and attribute_schema are the category *role*: the product form and
       the category table read them to decide what a listing in that category asks for. */
    supabase.from('categories').select('id,slug,name_en,name_fr,active,sort_order,parent_id,product_type,unit_label,attribute_schema').order('sort_order'),
    supabase.from('coupons').select('id,code,description_en,description_fr,kind,value,currency,applies_to,product_types,category_ids,product_ids,min_subtotal_minor,max_discount_minor,stackable_with_tiers,first_order_only,max_redemptions,max_per_customer,starts_at,ends_at,active').order('created_at', { ascending: false }).limit(200),
    supabase.from('price_quotes').select('id,status,display_currency,total_minor,display_total_minor,country_code,expires_at,created_at').order('created_at', { ascending: false }).limit(30),
    supabase.from('contact_requests').select('id,created_at,updated_at,locale,name,email,phone,website,problem_slug,problem_title,test_tool,test_target,message,source,status,admin_note').order('created_at', { ascending: false }).limit(300),
    supabase.from('profiles').select('id,email,full_name,role,preferred_locale,created_at').order('created_at', { ascending: false }).limit(500),
    supabase.from('audit_log').select('id,actor_id,action,target_type,target_id,metadata,created_at').order('created_at', { ascending: false }).limit(60),
    supabase.from('products').select('id', { count: 'exact', head: true }),
    supabase.from('orders').select('id', { count: 'exact', head: true }),
    supabase.from('profiles').select('id', { count: 'exact', head: true }),
    supabase.from('orders').select('total_minor,base_currency,payment_status,created_at').eq('payment_status', 'paid').order('created_at', { ascending: false }).limit(1000),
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

  const orderRows = (orders.data ?? []) as Array<{ customer_email: string | null; payment_status: string; total_minor: number | string; created_at: string }>;
  const byEmail = new Map<string, { count: number; paidTotal: number; last: string }>();
  for (const o of orderRows) {
    const key = (o.customer_email || '').trim().toLowerCase();
    if (!key) continue;
    const entry = byEmail.get(key) ?? { count: 0, paidTotal: 0, last: o.created_at };
    entry.count += 1;
    if (o.payment_status === 'paid') entry.paidTotal += Number(o.total_minor ?? 0);
    if (!entry.last || o.created_at > entry.last) entry.last = o.created_at;
    byEmail.set(key, entry);
  }

  const profileRows = (profiles.error ? [] : profiles.data ?? []) as Array<{ id: string; email: string | null; full_name: string | null; role: string; preferred_locale: string | null; created_at: string }>;
  const registeredEmails = new Set(profileRows.map((p) => (p.email || '').trim().toLowerCase()).filter(Boolean));
  const customers = [
    ...profileRows.map((p) => {
      const stats = byEmail.get((p.email || '').trim().toLowerCase());
      return {
        id: p.id,
        email: p.email,
        full_name: p.full_name,
        role: p.role,
        preferred_locale: p.preferred_locale,
        created_at: p.created_at,
        orders_count: stats?.count ?? 0,
        paid_total_minor: stats?.paidTotal ?? 0,
        last_order_at: stats?.last ?? null,
      };
    }),
    ...Array.from(byEmail.entries())
      .filter(([email]) => !registeredEmails.has(email))
      .map(([email, stats]) => ({
        id: `guest:${email}`,
        email,
        full_name: null,
        role: 'guest',
        preferred_locale: null,
        created_at: stats.last,
        orders_count: stats.count,
        paid_total_minor: stats.paidTotal,
        last_order_at: stats.last,
      })),
  ].sort((a, b) => Number(b.paid_total_minor) - Number(a.paid_total_minor) || Number(b.orders_count) - Number(a.orders_count));

  const productRows = (products.data ?? []) as Array<{ status: string }>;
  const orderList = (orders.data ?? []) as Array<{ payment_status: string; fulfillment_status: string }>;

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
    customers,
    audit: audit.error ? [] : (audit.data ?? []),
    stats: {
      products: productCount.count ?? 0,
      publishedProducts: productRows.filter((p) => p.status === 'published').length,
      orders: orderCount.count ?? 0,
      customers: customerCount.count ?? 0,
      paidOrders: paid.length,
      revenue30BaseMinor: revenue30,
      revenueTotalBaseMinor: revenueTotal,
      pendingFulfilment: orderList.filter((o) => o.payment_status === 'paid' && (o.fulfillment_status === 'unfulfilled' || o.fulfillment_status === 'partial')).length,
      newMessages: contactRequests.error ? 0 : ((contactRequests.data ?? []) as Array<{ status: string }>).filter((r) => r.status === 'new').length,
      activeSuppliers: ((suppliers.data ?? []) as Array<{ status: string }>).filter((s) => s.status === 'active').length,
      activeZones: ((shippingZones.data ?? []) as Array<{ active: boolean }>).filter((z) => z.active).length,
    },
    admin: { email: user.email },
  });
}
