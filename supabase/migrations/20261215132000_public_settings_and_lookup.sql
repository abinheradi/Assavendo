-- Public-safe settings reader and order lookup including digital delivery links.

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
    'dropshipping_enabled', coalesce((select (value #>> '{}')::boolean from public.store_settings where key = 'dropshipping_enabled'), false)
  );
$$;
revoke all on function public.av_public_settings() from public;
grant execute on function public.av_public_settings() to anon, authenticated;

create or replace function public.av_lookup_order(p_number text, p_email text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'order', jsonb_build_object(
      'id', o.id,
      'order_number', o.order_number, 'status', o.status, 'payment_status', o.payment_status,
      'fulfillment_status', o.fulfillment_status, 'currency', coalesce(o.display_currency, o.base_currency),
      'subtotal_minor', coalesce(o.display_total_minor, o.total_minor),
      'total_minor', coalesce(o.display_total_minor, o.total_minor),
      'created_at', o.created_at, 'shipping_country', o.shipping_country
    ),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'title', i.title_snapshot, 'quantity', i.quantity,
        'total_minor', i.line_total_minor, 'type', i.product_type
      )) from public.order_items i where i.order_id = o.id
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('type', e.type, 'message', e.message, 'created_at', e.created_at) order by e.created_at)
      from public.order_events e where e.order_id = o.id
    ), '[]'::jsonb),
    'shipments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'status', f.status, 'tracking_number', f.tracking_number, 'tracking_url', f.tracking_url
      )) from public.fulfillment_jobs f where f.order_id = o.id
    ), '[]'::jsonb),
    'downloads', coalesce((
      select jsonb_agg(jsonb_build_object('token', g.token, 'title', g.title, 'expires_at', g.expires_at))
      from public.download_grants g
      where g.order_id = o.id and g.revoked_at is null
    ), '[]'::jsonb)
  )
  from public.orders o
  where o.order_number is not null
    and upper(o.order_number) = upper(btrim(coalesce(p_number, '')))
    and o.customer_email is not null
    and lower(o.customer_email) = lower(btrim(coalesce(p_email, '')))
  limit 1;
$$;
revoke all on function public.av_lookup_order(text, text) from public;
grant execute on function public.av_lookup_order(text, text) to anon, authenticated;

-- Download grants reference an order whose id is already exposed through lookup above.
-- The grant token itself is the capability; nothing else is readable.
