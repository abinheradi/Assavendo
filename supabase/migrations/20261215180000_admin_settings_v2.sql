-- Admin settings v2: seed every operational setting, expose the two extra public
-- flags the storefront needs (checkout status, default destination hint) and add a
-- safe, atomic accounting-currency conversion RPC that converts products, shipping
-- zones (fees + free-shipping thresholds) and fixed-amount coupons together.

-- Compatibility: these columns were added by an earlier production migration whose file is
-- not in this repository; keep fresh installs working.
alter table public.products add column if not exists cost_price_minor bigint;
alter table public.products add column if not exists pricing_mode text not null default 'manual';
alter table public.products add column if not exists margin_percent numeric(7,3);

insert into public.store_settings(key, value) values
  ('enabled_locales', '["fr","en"]'::jsonb),
  ('reservation_ttl_minutes', '15'::jsonb),
  ('default_margin_percent', '0'::jsonb),
  ('checkout_status', '"test_mode_until_stripe_configured"'::jsonb),
  ('quote_country_hint', '"GB"'::jsonb)
on conflict (key) do nothing;

create or replace function public.av_public_settings()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'base_currency', coalesce((select value #>> '{}' from public.store_settings where key = 'base_currency'), 'USD'),
    'default_locale', coalesce((select value #>> '{}' from public.store_settings where key = 'default_locale'), 'fr'),
    'enabled_locales', coalesce((select value from public.store_settings where key = 'enabled_locales'), '["fr","en"]'::jsonb),
    'quote_ttl_minutes', coalesce((select (value #>> '{}')::int from public.store_settings where key = 'quote_ttl_minutes'), 15),
    'fx_margin_percent', coalesce((select (value #>> '{}')::numeric from public.store_settings where key = 'fx_margin_percent'), 0),
    'display_rounding', coalesce((select value #>> '{}' from public.store_settings where key = 'display_rounding'), 'none'),
    'tax_mode', coalesce((select value #>> '{}' from public.store_settings where key = 'tax_mode'), 'manual_review_required'),
    'coupons_stack_with_tiers', coalesce((select (value #>> '{}')::boolean from public.store_settings where key = 'coupons_stack_with_tiers'), false),
    'dropshipping_enabled', coalesce((select (value #>> '{}')::boolean from public.store_settings where key = 'dropshipping_enabled'), false),
    'store_country', coalesce((select value #>> '{}' from public.store_settings where key = 'store_country'), 'GB'),
    'legal_name', coalesce((select value #>> '{}' from public.store_settings where key = 'store_legal_name'), ''),
    'company_number', coalesce((select value #>> '{}' from public.store_settings where key = 'store_company_number'), ''),
    'registered_address', coalesce((select value #>> '{}' from public.store_settings where key = 'store_registered_address'), ''),
    'vat_number', coalesce((select value #>> '{}' from public.store_settings where key = 'store_vat_number'), ''),
    'contact_email', coalesce((select value #>> '{}' from public.store_settings where key = 'store_contact_email'), ''),
    'launch_scope', coalesce((select value #>> '{}' from public.store_settings where key = 'launch_scope'), 'international'),
    'business_model', coalesce((select value #>> '{}' from public.store_settings where key = 'business_model'), 'single_entity'),
    'checkout_status', coalesce((select value #>> '{}' from public.store_settings where key = 'checkout_status'), 'test_mode_until_stripe_configured'),
    'quote_country_hint', coalesce((select value #>> '{}' from public.store_settings where key = 'quote_country_hint'), 'GB')
  );
$$;
revoke all on function public.av_public_settings() from public;
grant execute on function public.av_public_settings() to anon, authenticated;

-- Atomic accounting-currency conversion. Amounts are pre-computed by the server
-- (market FX rate, currency exponents) and applied only if the catalog snapshot
-- still matches, so a concurrent edit aborts the whole change.
create or replace function public.admin_convert_accounting_currency(
  p_currency text,
  p_products jsonb,
  p_zones jsonb,
  p_coupons jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  updated_count int;
  n_products int := 0;
  n_zones int := 0;
  n_coupons int := 0;
begin
  if not public.is_admin() then raise exception 'Administrator access required'; end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then raise exception 'Invalid currency'; end if;
  if jsonb_typeof(p_products) <> 'array' or jsonb_typeof(p_zones) <> 'array' or jsonb_typeof(p_coupons) <> 'array' then
    raise exception 'Invalid conversion payload';
  end if;

  lock table public.products, public.shipping_zones, public.coupons in share row exclusive mode;

  if jsonb_array_length(p_products) <> (select count(*) from public.products)
     or jsonb_array_length(p_zones) <> (select count(*) from public.shipping_zones)
     or jsonb_array_length(p_coupons) <> (select count(*) from public.coupons where kind = 'fixed_amount') then
    raise exception 'Catalog changed during currency conversion';
  end if;

  update public.products p
     set base_price_minor = x.base_price_minor,
         compare_at_price_minor = x.compare_at_price_minor,
         cost_price_minor = x.cost_price_minor,
         base_currency = p_currency,
         updated_at = now()
    from jsonb_to_recordset(p_products) as x(id uuid, base_price_minor bigint, compare_at_price_minor bigint, cost_price_minor bigint)
   where p.id = x.id;
  get diagnostics updated_count = row_count;
  n_products := updated_count;
  if updated_count <> jsonb_array_length(p_products) then raise exception 'Product set changed during currency update'; end if;

  update public.shipping_zones z
     set amount_minor = x.amount_minor,
         free_shipping_threshold_minor = x.free_shipping_threshold_minor,
         base_currency = p_currency,
         updated_at = now()
    from jsonb_to_recordset(p_zones) as x(id uuid, amount_minor bigint, free_shipping_threshold_minor bigint)
   where z.id = x.id;
  get diagnostics updated_count = row_count;
  n_zones := updated_count;
  if updated_count <> jsonb_array_length(p_zones) then raise exception 'Shipping zones changed during currency update'; end if;

  update public.coupons c
     set value = x.value,
         currency = p_currency,
         updated_at = now()
    from jsonb_to_recordset(p_coupons) as x(id uuid, value numeric)
   where c.id = x.id and c.kind = 'fixed_amount';
  get diagnostics updated_count = row_count;
  n_coupons := updated_count;
  if updated_count <> jsonb_array_length(p_coupons) then raise exception 'Coupons changed during currency update'; end if;

  insert into public.store_settings(key, value, updated_by, updated_at)
  values ('base_currency', to_jsonb(p_currency), auth.uid(), now())
  on conflict (key) do update
    set value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at;

  return jsonb_build_object('currency', p_currency, 'products', n_products, 'shipping_zones', n_zones, 'coupons', n_coupons);
end $$;

revoke all on function public.admin_convert_accounting_currency(text, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.admin_convert_accounting_currency(text, jsonb, jsonb, jsonb) to authenticated;

-- The legacy helper converted fees but left free-shipping thresholds and coupons in the old
-- currency; it is replaced by the version above.
drop function if exists public.admin_change_accounting_currency(text, jsonb, jsonb);
