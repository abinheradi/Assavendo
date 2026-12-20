-- Per-line customer input.
--
-- Some services only make sense with a value the buyer supplies: the domain name to
-- register, the domain a certificate must secure. That value is part of the line, not of
-- the product, so it lives on the cart line and is copied to the order snapshot. The
-- catalogue decides the shape (products.customer_input_kind) and the wording of the field
-- (labels/help), the database validates and normalises it before it is ever stored.

alter table public.products
  add column if not exists customer_input_kind text,
  add column if not exists customer_input_label_fr text not null default '',
  add column if not exists customer_input_label_en text not null default '',
  add column if not exists customer_input_help_fr text not null default '',
  add column if not exists customer_input_help_en text not null default '';

alter table public.products drop constraint if exists products_customer_input_kind_check;
alter table public.products add constraint products_customer_input_kind_check
  check (customer_input_kind is null or customer_input_kind in ('domain', 'text'));

alter table public.cart_items add column if not exists customer_input text;
alter table public.order_items add column if not exists customer_input text;

-- A domain is stored as a bare hostname: no scheme, no path, no leading www, lower case.
-- Anything else is rejected rather than silently cleaned into a different domain.
create or replace function public.av_normalize_customer_input(p_kind text, p_value text)
returns text language plpgsql immutable as $$
declare v text;
begin
  v := btrim(coalesce(p_value, ''));
  if v = '' then return null; end if;
  if length(v) > 253 then raise exception 'customer_input_too_long' using errcode = '22023'; end if;
  /* Only a domain is rewritten into a canonical form. Free text keeps its case and its
     spacing: "Cabinet Martin" is not the same string as "cabinetmartin". */
  if p_kind = 'domain' then
    v := lower(regexp_replace(v, '[\s\u00a0]+', '', 'g'));
    v := regexp_replace(v, '^[a-z][a-z0-9+.-]*://', '');
    v := regexp_replace(v, '/.*$', '');
    v := regexp_replace(v, '^www\.', '');
    v := rtrim(v, '.');
    if v !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$' then
      raise exception 'invalid_domain_name' using errcode = '22023';
    end if;
  end if;
  return v;
end $$;

revoke all on function public.av_normalize_customer_input(text, text) from public;

-- Every cart response now carries the value, so the drawer and the cart page can show it.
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
        'line_key', i.line_key, 'quantity', i.quantity, 'customer_input', i.customer_input
      ) order by i.created_at, i.id)
      from public.cart_items i where i.cart_id = c.id
    ), '[]'::jsonb)
  ) from public.carts c where c.id = p_cart;
$$;

-- Anonymous carts are merged into the account cart at sign-in: the value travels with them.
create or replace function public.av_cart_merge(p_token uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); g public.carts%rowtype; u uuid;
begin
  if v_uid is null or p_token is null then return false; end if;
  select * into g from public.carts where guest_token = p_token and status = 'active' limit 1;
  if not found then return false; end if;
  u := public.av_cart_id(null, true);
  if u is null or u = g.id then return false; end if;
  insert into public.cart_items(cart_id, product_id, variant_id, line_key, quantity, customer_input)
    select u, product_id, variant_id, line_key, quantity, customer_input
      from public.cart_items where cart_id = g.id
    on conflict (cart_id, line_key) do update
      set quantity = least(public.cart_items.quantity + excluded.quantity, 100000), updated_at = now();
  update public.carts set status = 'converted', updated_at = now() where id = g.id;
  return true;
end $$;

-- Adding a line: the value is required as soon as the product declares one, and two
-- different valuations of the same product/variant are two distinct lines.
drop function if exists public.av_cart_add(uuid, uuid, uuid, numeric);

create or replace function public.av_cart_add(
  p_token uuid, p_product_id uuid, p_variant_id uuid, p_quantity numeric, p_customer_input text default null
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cart uuid; v_key text; v_status public.product_status; v_visible boolean; v_b2b boolean;
  v_variant uuid; v_kind text; v_input text;
begin
  if p_quantity is null or p_quantity <= 0 or p_quantity > 100000 then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;
  select status, visible, b2b_only, customer_input_kind into v_status, v_visible, v_b2b, v_kind
    from public.products where id = p_product_id;
  if not found or v_status <> 'published' or not v_visible or v_b2b then
    raise exception 'product_unavailable' using errcode = 'P0002';
  end if;
  if p_variant_id is not null then
    select id into v_variant from public.product_variants
      where id = p_variant_id and product_id = p_product_id and active;
    if v_variant is null then raise exception 'variant_unavailable' using errcode = 'P0002'; end if;
  end if;
  v_input := public.av_normalize_customer_input(v_kind, p_customer_input);
  if v_kind is not null and v_input is null then
    raise exception 'customer_input_required' using errcode = '22023';
  end if;
  v_cart := public.av_cart_id(p_token, true);
  v_key := p_product_id::text || ':' || coalesce(p_variant_id::text, 'base')
    || case when v_input is null then '' else ':' || md5(v_input) end;
  insert into public.cart_items(cart_id, product_id, variant_id, line_key, quantity, customer_input)
    values (v_cart, p_product_id, p_variant_id, v_key, p_quantity, v_input)
    on conflict (cart_id, line_key) do update
      set quantity = least(public.cart_items.quantity + excluded.quantity, 100000), updated_at = now();
  return public.av_cart_json(v_cart);
end $$;

-- Editing the value of an existing line. Changing it can turn the line into one that is
-- already in the cart: the quantities are then merged instead of failing on the unique key.
create or replace function public.av_cart_set_input(p_token uuid, p_item_id uuid, p_input text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cart uuid := public.av_cart_id(p_token, false);
  v_product uuid; v_variant uuid; v_kind text; v_input text; v_key text;
begin
  if v_cart is null then raise exception 'cart_not_found' using errcode = 'P0002'; end if;
  select product_id, variant_id into v_product, v_variant from public.cart_items
    where id = p_item_id and cart_id = v_cart;
  if v_product is null then raise exception 'cart_not_found' using errcode = 'P0002'; end if;
  select customer_input_kind into v_kind from public.products where id = v_product;
  v_input := public.av_normalize_customer_input(v_kind, p_input);
  if v_kind is not null and v_input is null then
    raise exception 'customer_input_required' using errcode = '22023';
  end if;
  v_key := v_product::text || ':' || coalesce(v_variant::text, 'base')
    || case when v_input is null then '' else ':' || md5(v_input) end;
  begin
    update public.cart_items set customer_input = v_input, line_key = v_key, updated_at = now()
      where id = p_item_id and cart_id = v_cart;
  exception when unique_violation then
    update public.cart_items t
      set quantity = least(t.quantity + s.quantity, 100000), updated_at = now()
      from (select quantity from public.cart_items where id = p_item_id and cart_id = v_cart) s
      where t.cart_id = v_cart and t.line_key = v_key and t.id <> p_item_id;
    delete from public.cart_items where id = p_item_id and cart_id = v_cart;
  end;
  return public.av_cart_json(v_cart);
end $$;

revoke all on function public.av_cart_add(uuid, uuid, uuid, numeric, text) from public;
revoke all on function public.av_cart_set_input(uuid, uuid, text) from public;
grant execute on function public.av_cart_add(uuid, uuid, uuid, numeric, text) to anon, authenticated;
grant execute on function public.av_cart_set_input(uuid, uuid, text) to anon, authenticated;
