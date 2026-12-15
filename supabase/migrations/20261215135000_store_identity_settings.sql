-- Store identity and launch decisions (validated with the owner):
-- single-entity store, accounting base currency USD, company registered in the United Kingdom,
-- international launch (shipping zones define the serviced countries).
insert into public.store_settings(key, value) values
  ('store_country', '"GB"'::jsonb),
  ('store_legal_name', '""'::jsonb),
  ('store_company_number', '""'::jsonb),
  ('store_registered_address', '""'::jsonb),
  ('store_vat_number', '""'::jsonb),
  ('store_contact_email', '""'::jsonb),
  ('launch_scope', '"international"'::jsonb),
  ('business_model', '"single_entity"'::jsonb)
on conflict (key) do nothing;

update public.store_settings set value = '"GB"'::jsonb where key = 'quote_country_hint';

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
    'business_model', coalesce((select value #>> '{}' from public.store_settings where key = 'business_model'), 'single_entity')
  );
$$;
