-- Server-side RPC layer for guest carts, price quotes, coupon checks, order lookup
-- and download grants. All privileged tables stay protected by RLS; these security
-- definer functions expose only narrow, validated operations to anonymous/authenticated callers.

-- ---------------------------------------------------------------------------
-- Cart helpers
-- ---------------------------------------------------------------------------
create or replace function public.av_cart_id(p_token uuid, p_create boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_id uuid;
begin
  if v_uid is not null then
    select id into v_id from public.carts where user_id = v_uid and status = 'active' limit 1;
    if v_id is null and p_create then
      begin
        insert into public.carts(user_id) values (v_uid) returning id into v_id;
      exception when unique_violation then
        select id into v_id from public.carts where user_id = v_uid and status = 'active' limit 1;
      end;
    end if;
  else
    if p_token is null then raise exception 'guest_token_required' using errcode = '22023'; end if;
    select id into v_id from public.carts where guest_token = p_token and status = 'active' limit 1;
    if v_id is null and p_create then
      begin
        insert into public.carts(guest_token) values (p_token) returning id into v_id;
      exception when unique_violation then
        select id into v_id from public.carts where guest_token = p_token and status = 'active' limit 1;
      end;
    end if;
  end if;
  return v_id;
end $$;

create or replace function public.av_cart_json(p_cart uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', c.id,
    'currency', c.currency,
    'country_code', c.country_code,
    'coupon_code', c.coupon_code,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'product_id', i.product_id, 'variant_id', i.variant_id,
        'line_key', i.line_key, 'quantity', i.quantity
      ) order by i.created_at, i.id)
      from public.cart_items i where i.cart_id = c.id
    ), '[]'::jsonb)
  ) from public.carts c where c.id = p_cart;
$$;

create or replace function public.av_cart_merge(p_token uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); g public.carts%rowtype; u uuid;
begin
  if v_uid is null or p_token is null then return false; end if;
  select * into g from public.carts where guest_token = p_token and status = 'active' limit 1;
  if not found then return false; end if;
  u := public.av_cart_id(null, true);
  if u is null or u = g.id then return false; end if;
  insert into public.cart_items(cart_id, product_id, variant_id, line_key, quantity)
    select u, product_id, variant_id, line_key, quantity
      from public.cart_items where cart_id = g.id
    on conflict (cart_id, line_key) do update
      set quantity = least(public.cart_items.quantity + excluded.quantity, 100000), updated_at = now();
  update public.carts set status = 'converted', updated_at = now() where id = g.id;
  return true;
end $$;

create or replace function public.av_cart_get(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_merged boolean := false; v_cart uuid;
begin
  if v_uid is not null and p_token is not null then
    v_merged := public.av_cart_merge(p_token);
  end if;
  v_cart := public.av_cart_id(p_token, true);
  return public.av_cart_json(v_cart) || jsonb_build_object('merged', v_merged);
end $$;

create or replace function public.av_cart_add(p_token uuid, p_product_id uuid, p_variant_id uuid, p_quantity numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cart uuid; v_key text; v_status public.product_status; v_visible boolean; v_b2b boolean; v_variant uuid;
begin
  if p_quantity is null or p_quantity <= 0 or p_quantity > 100000 then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;
  select status, visible, b2b_only into v_status, v_visible, v_b2b from public.products where id = p_product_id;
  if not found or v_status <> 'published' or not v_visible or v_b2b then
    raise exception 'product_unavailable' using errcode = 'P0002';
  end if;
  if p_variant_id is not null then
    select id into v_variant from public.product_variants
      where id = p_variant_id and product_id = p_product_id and active;
    if v_variant is null then raise exception 'variant_unavailable' using errcode = 'P0002'; end if;
  end if;
  v_cart := public.av_cart_id(p_token, true);
  v_key := p_product_id::text || ':' || coalesce(p_variant_id::text, 'base');
  insert into public.cart_items(cart_id, product_id, variant_id, line_key, quantity)
    values (v_cart, p_product_id, p_variant_id, v_key, p_quantity)
    on conflict (cart_id, line_key) do update
      set quantity = least(public.cart_items.quantity + excluded.quantity, 100000), updated_at = now();
  return public.av_cart_json(v_cart);
end $$;

create or replace function public.av_cart_set_line(p_token uuid, p_item_id uuid, p_quantity numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cart uuid := public.av_cart_id(p_token, false);
begin
  if v_cart is null then raise exception 'cart_not_found' using errcode = 'P0002'; end if;
  if p_quantity is null or p_quantity > 100000 then raise exception 'invalid_quantity' using errcode = '22023'; end if;
  if p_quantity <= 0 then
    delete from public.cart_items where id = p_item_id and cart_id = v_cart;
  else
    update public.cart_items set quantity = p_quantity, updated_at = now() where id = p_item_id and cart_id = v_cart;
  end if;
  return public.av_cart_json(v_cart);
end $$;

create or replace function public.av_cart_remove(p_token uuid, p_item_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cart uuid := public.av_cart_id(p_token, false);
begin
  if v_cart is null then raise exception 'cart_not_found' using errcode = 'P0002'; end if;
  delete from public.cart_items where id = p_item_id and cart_id = v_cart;
  return public.av_cart_json(v_cart);
end $$;

create or replace function public.av_cart_clear(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cart uuid := public.av_cart_id(p_token, true);
begin
  delete from public.cart_items where cart_id = v_cart;
  update public.carts set coupon_code = null, updated_at = now() where id = v_cart;
  return public.av_cart_json(v_cart);
end $$;

create or replace function public.av_cart_set_currency(p_token uuid, p_currency text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cart uuid;
begin
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then raise exception 'invalid_currency' using errcode = '22023'; end if;
  v_cart := public.av_cart_id(p_token, true);
  update public.carts set currency = p_currency, updated_at = now() where id = v_cart;
  return public.av_cart_json(v_cart);
end $$;

create or replace function public.av_cart_set_country(p_token uuid, p_country text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cart uuid; v_country text := nullif(upper(btrim(coalesce(p_country, ''))), '');
begin
  if v_country is not null and v_country !~ '^[A-Z]{2}$' then raise exception 'invalid_country' using errcode = '22023'; end if;
  v_cart := public.av_cart_id(p_token, true);
  update public.carts set country_code = v_country, updated_at = now() where id = v_cart;
  return public.av_cart_json(v_cart);
end $$;

create or replace function public.av_cart_set_coupon(p_token uuid, p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cart uuid; v_code text := nullif(upper(btrim(coalesce(p_code, ''))), '');
begin
  if v_code is not null and v_code !~ '^[A-Z0-9_-]{3,32}$' then raise exception 'invalid_coupon' using errcode = '22023'; end if;
  v_cart := public.av_cart_id(p_token, true);
  update public.carts set coupon_code = v_code, updated_at = now() where id = v_cart;
  return public.av_cart_json(v_cart);
end $$;

-- ---------------------------------------------------------------------------
-- Coupon helpers (codes are capabilities; full table is never readable publicly)
-- ---------------------------------------------------------------------------
create or replace function public.av_get_coupon(p_code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(c) || jsonb_build_object(
    'redemption_count', (select count(*) from public.coupon_redemptions r where r.coupon_id = c.id)
  )
  from public.coupons c
  where c.code = upper(btrim(coalesce(p_code, '')))
  limit 1;
$$;

create or replace function public.av_coupon_customer_redemptions(p_coupon_id uuid, p_email text)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.coupon_redemptions r
   where r.coupon_id = p_coupon_id and p_email is not null
     and lower(r.customer_email) = lower(btrim(p_email));
$$;

create or replace function public.av_has_prior_paid_order(p_email text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(
    select 1 from public.orders o
     where o.customer_email is not null
       and lower(o.customer_email) = lower(btrim(p_email))
       and o.payment_status in ('paid', 'partially_refunded')
  );
$$;

-- ---------------------------------------------------------------------------
-- Price quotes
-- ---------------------------------------------------------------------------
create or replace function public.av_create_quote(p_token uuid, p_quote jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_ttl int := 15;
  v_exp timestamptz;
  v_setting jsonb;
begin
  if p_quote is null or p_quote->'payload' is null or jsonb_typeof(p_quote->'payload') <> 'object' then
    raise exception 'invalid_quote' using errcode = '22023';
  end if;
  select value into v_setting from public.store_settings where key = 'quote_ttl_minutes';
  if v_setting is not null and (v_setting #>> '{}') ~ '^[0-9]+$' then
    v_ttl := greatest(5, least((v_setting #>> '{}')::int, 240));
  end if;
  v_exp := now() + make_interval(mins => v_ttl);

  insert into public.price_quotes(
    user_id, guest_token, cart_id, base_currency, display_currency,
    fx_rate, fx_source, fx_rate_at, fx_margin_percent, applied_rate, country_code,
    subtotal_minor, discount_minor, shipping_minor, tax_minor, total_minor,
    display_subtotal_minor, display_discount_minor, display_shipping_minor, display_tax_minor, display_total_minor,
    coupon_code, payload, expires_at
  ) values (
    v_uid,
    case when v_uid is null then p_token end,
    nullif(p_quote->>'cart_id', '')::uuid,
    p_quote->>'base_currency', p_quote->>'display_currency',
    (p_quote->>'fx_rate')::numeric, coalesce(p_quote->>'fx_source', 'unknown'),
    nullif(p_quote->>'fx_rate_at', '')::timestamptz,
    coalesce((p_quote->>'fx_margin_percent')::numeric, 0), (p_quote->>'applied_rate')::numeric,
    nullif(p_quote->>'country_code', ''),
    (p_quote->>'subtotal_minor')::bigint, coalesce((p_quote->>'discount_minor')::bigint, 0),
    coalesce((p_quote->>'shipping_minor')::bigint, 0), coalesce((p_quote->>'tax_minor')::bigint, 0),
    (p_quote->>'total_minor')::bigint,
    (p_quote->>'display_subtotal_minor')::bigint, coalesce((p_quote->>'display_discount_minor')::bigint, 0),
    coalesce((p_quote->>'display_shipping_minor')::bigint, 0), coalesce((p_quote->>'display_tax_minor')::bigint, 0),
    (p_quote->>'display_total_minor')::bigint,
    nullif(p_quote->>'coupon_code', ''), p_quote, v_exp
  ) returning id into v_id;

  return jsonb_build_object('id', v_id, 'expires_at', v_exp);
end $$;

create or replace function public.av_get_quote(p_id uuid, p_token uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', q.id,
    'status', case when q.status = 'active' and q.expires_at <= now() then 'expired' else q.status end,
    'expires_at', q.expires_at,
    'base_currency', q.base_currency,
    'display_currency', q.display_currency,
    'fx_rate', q.fx_rate,
    'applied_rate', q.applied_rate,
    'country_code', q.country_code,
    'subtotal_minor', q.subtotal_minor,
    'discount_minor', q.discount_minor,
    'shipping_minor', q.shipping_minor,
    'tax_minor', q.tax_minor,
    'total_minor', q.total_minor,
    'display_subtotal_minor', q.display_subtotal_minor,
    'display_discount_minor', q.display_discount_minor,
    'display_shipping_minor', q.display_shipping_minor,
    'display_tax_minor', q.display_tax_minor,
    'display_total_minor', q.display_total_minor,
    'coupon_code', q.coupon_code,
    'payload', q.payload,
    'created_at', q.created_at
  )
  from public.price_quotes q
  where q.id = p_id
    and (q.user_id = auth.uid() or (auth.uid() is null and q.guest_token = p_token));
$$;

-- ---------------------------------------------------------------------------
-- Order tracking (number + email) and digital download grants
-- ---------------------------------------------------------------------------
create or replace function public.av_lookup_order(p_number text, p_email text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'order', jsonb_build_object(
      'order_number', o.order_number, 'status', o.status, 'payment_status', o.payment_status,
      'fulfillment_status', o.fulfillment_status, 'currency', coalesce(o.display_currency, o.base_currency),
      'total_minor', coalesce(o.display_total_minor, o.total_minor), 'created_at', o.created_at,
      'shipping_country', o.shipping_country
    ),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'title', i.title_snapshot, 'quantity', i.quantity,
        'total_minor', i.line_total_minor, 'type', i.product_type
      )) from public.order_items i where i.order_id = o.id
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('type', e.type, 'created_at', e.created_at) order by e.created_at)
      from public.order_events e where e.order_id = o.id
    ), '[]'::jsonb),
    'shipments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'status', f.status, 'tracking_number', f.tracking_number, 'tracking_url', f.tracking_url
      )) from public.fulfillment_jobs f where f.order_id = o.id
    ), '[]'::jsonb)
  )
  from public.orders o
  where o.order_number is not null
    and upper(o.order_number) = upper(btrim(coalesce(p_number, '')))
    and o.customer_email is not null
    and lower(o.customer_email) = lower(btrim(coalesce(p_email, '')))
  limit 1;
$$;

create or replace function public.av_get_download_grant(p_token uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', g.id, 'title', g.title, 'product_id', g.product_id, 'file_id', g.file_id,
    'expires_at', g.expires_at, 'max_downloads', g.max_downloads,
    'download_count', g.download_count, 'revoked_at', g.revoked_at,
    'storage_bucket', f.storage_bucket, 'storage_path', f.storage_path,
    'file_active', coalesce(f.active, false), 'file_version', f.version
  )
  from public.download_grants g
  left join public.product_files f on f.id = g.file_id
  where g.token = p_token;
$$;

-- ---------------------------------------------------------------------------
-- Permissions: helpers stay internal; narrow RPCs open to anon/authenticated.
-- ---------------------------------------------------------------------------
revoke all on function public.av_cart_id(uuid, boolean) from public;
revoke all on function public.av_cart_json(uuid) from public;
revoke all on function public.av_cart_merge(uuid) from public;

revoke all on function public.av_cart_get(uuid) from public;
revoke all on function public.av_cart_add(uuid, uuid, uuid, numeric) from public;
revoke all on function public.av_cart_set_line(uuid, uuid, numeric) from public;
revoke all on function public.av_cart_remove(uuid, uuid) from public;
revoke all on function public.av_cart_clear(uuid) from public;
revoke all on function public.av_cart_set_currency(uuid, text) from public;
revoke all on function public.av_cart_set_country(uuid, text) from public;
revoke all on function public.av_cart_set_coupon(uuid, text) from public;
revoke all on function public.av_get_coupon(text) from public;
revoke all on function public.av_coupon_customer_redemptions(uuid, text) from public;
revoke all on function public.av_has_prior_paid_order(text) from public;
revoke all on function public.av_create_quote(uuid, jsonb) from public;
revoke all on function public.av_get_quote(uuid, uuid) from public;
revoke all on function public.av_lookup_order(text, text) from public;
revoke all on function public.av_get_download_grant(uuid) from public;

grant execute on function public.av_cart_get(uuid) to anon, authenticated;
grant execute on function public.av_cart_add(uuid, uuid, uuid, numeric) to anon, authenticated;
grant execute on function public.av_cart_set_line(uuid, uuid, numeric) to anon, authenticated;
grant execute on function public.av_cart_remove(uuid, uuid) to anon, authenticated;
grant execute on function public.av_cart_clear(uuid) to anon, authenticated;
grant execute on function public.av_cart_set_currency(uuid, text) to anon, authenticated;
grant execute on function public.av_cart_set_country(uuid, text) to anon, authenticated;
grant execute on function public.av_cart_set_coupon(uuid, text) to anon, authenticated;
grant execute on function public.av_get_coupon(text) to anon, authenticated;
grant execute on function public.av_coupon_customer_redemptions(uuid, text) to anon, authenticated;
grant execute on function public.av_has_prior_paid_order(text) to anon, authenticated;
grant execute on function public.av_create_quote(uuid, jsonb) to anon, authenticated;
grant execute on function public.av_get_quote(uuid, uuid) to anon, authenticated;
grant execute on function public.av_lookup_order(text, text) to anon, authenticated;
grant execute on function public.av_get_download_grant(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Storage policies: private product-files bucket managed by admins only.
-- ---------------------------------------------------------------------------
drop policy if exists "admins manage product files storage" on storage.objects;
create policy "admins manage product files storage" on storage.objects for all to authenticated
  using (bucket_id = 'product-files' and public.is_admin())
  with check (bucket_id = 'product-files' and public.is_admin());
