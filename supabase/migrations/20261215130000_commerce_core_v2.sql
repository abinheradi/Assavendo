-- Assavendo commerce core v2
-- Typed catalog (6 product families), variants, quantity price tiers, server-side carts,
-- expiring price quotes, coupons, digital delivery grants, order events and payments.
-- Aligned with Cahier des charges v1.1 sections 3, 4, 5, 7, 8, 10, 11, 12.

-- ---------------------------------------------------------------------------
-- 1. Enums
-- ---------------------------------------------------------------------------
do $$ begin
  create type public.product_type as enum (
    'digital_download','digital_license','digital_subscription','web_service','physical_dropship','bundle'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.product_status as enum ('draft','pending_review','published','suspended','archived');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- 2. Catalog extensions
-- ---------------------------------------------------------------------------
alter table public.products
  add column if not exists product_type public.product_type,
  add column if not exists sku text,
  add column if not exists short_description_en text not null default '',
  add column if not exists short_description_fr text not null default '',
  add column if not exists status public.product_status not null default 'draft',
  add column if not exists visible boolean not null default true,
  add column if not exists publish_at timestamptz,
  add column if not exists unpublish_at timestamptz,
  add column if not exists compare_at_price_minor bigint check (compare_at_price_minor is null or compare_at_price_minor >= 0),
  add column if not exists unit_label text not null default 'unit',
  add column if not exists allow_fractional boolean not null default false,
  add column if not exists min_order_quantity numeric(12,3) not null default 1 check (min_order_quantity > 0),
  add column if not exists order_multiple numeric(12,3) not null default 1 check (order_multiple > 0),
  add column if not exists max_order_quantity numeric(12,3) check (max_order_quantity is null or max_order_quantity >= min_order_quantity),
  add column if not exists pack_size int not null default 1 check (pack_size >= 1),
  add column if not exists tier_mode text not null default 'all_units' check (tier_mode in ('all_units','progressive')),
  add column if not exists track_inventory boolean not null default false,
  add column if not exists backorder_allowed boolean not null default false,
  add column if not exists weight_grams int check (weight_grams is null or weight_grams >= 0),
  add column if not exists cost_price_minor bigint check (cost_price_minor is null or cost_price_minor >= 0),
  add column if not exists sale_channels text[] not null default array['b2c'],
  add column if not exists b2b_only boolean not null default false,
  add column if not exists tax_class text not null default 'standard',
  add column if not exists tags text[] not null default '{}',
  add column if not exists gallery jsonb not null default '[]'::jsonb check (jsonb_typeof(gallery) = 'array');

update public.products
   set product_type = case kind
         when 'digital' then 'digital_download'::public.product_type
         when 'service' then 'web_service'::public.product_type
         else 'physical_dropship'::public.product_type
       end
 where product_type is null;

alter table public.products alter column product_type set not null;
alter table public.products alter column base_currency set default 'USD';

update public.products
   set status = case when active then 'published'::public.product_status else 'draft'::public.product_status end
 where status = 'draft' and active = true;

create unique index if not exists products_sku_uidx on public.products(upper(sku)) where sku is not null and length(sku) > 0;

-- Legacy `kind`/`active` columns stay in sync with product_type/status so older code and
-- the historical fulfillment metadata contract continue to behave predictably.
create or replace function public.sync_product_compat()
returns trigger language plpgsql set search_path = public as $$
begin
  new.kind := case
    when new.product_type in ('digital_download','digital_license','digital_subscription','bundle') then 'digital'
    when new.product_type = 'web_service' then 'service'
    else 'physical'
  end;
  if tg_op = 'INSERT' then
    if new.status = 'draft' and new.active then new.status := 'published'; end if;
    new.active := (new.status = 'published');
  else
    if new.status is distinct from old.status then
      new.active := (new.status = 'published');
    elsif new.active is distinct from old.active then
      new.status := case when new.active then 'published'::public.product_status else 'draft'::public.product_status end;
    end if;
  end if;
  if new.sku is not null and length(btrim(new.sku)) = 0 then new.sku := null; end if;
  if new.sku is not null then new.sku := upper(btrim(new.sku)); end if;
  new.updated_at := now();
  return new;
end; $$;

drop trigger if exists sync_product_compat_trigger on public.products;
create trigger sync_product_compat_trigger
  before insert or update on public.products
  for each row execute function public.sync_product_compat();

-- ---------------------------------------------------------------------------
-- 3. Variants, quantity price tiers, digital files, license keys
-- ---------------------------------------------------------------------------
create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  name_en text not null,
  name_fr text not null,
  sku text,
  price_override_minor bigint check (price_override_minor is null or price_override_minor >= 0),
  active boolean not null default true,
  position int not null default 0,
  attributes jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists product_variants_sku_uidx on public.product_variants(product_id, upper(sku)) where sku is not null;
create index if not exists product_variants_product_idx on public.product_variants(product_id, position);

create table if not exists public.product_price_tiers (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete cascade,
  min_quantity numeric(12,3) not null check (min_quantity > 0),
  max_quantity numeric(12,3) check (max_quantity is null or max_quantity >= min_quantity),
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists product_price_tiers_scope_uidx
  on public.product_price_tiers(product_id, coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid), min_quantity);

create table if not exists public.product_files (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete set null,
  title text not null,
  storage_bucket text not null default 'product-files',
  storage_path text not null,
  version text not null default '1.0',
  mime_type text,
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  max_downloads int check (max_downloads is null or max_downloads > 0),
  access_days int check (access_days is null or access_days > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists product_files_product_idx on public.product_files(product_id);

create table if not exists public.license_keys (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  license_key text not null,
  status text not null default 'available' check (status in ('available','assigned','revoked')),
  assigned_order_id uuid references public.orders(id) on delete set null,
  assigned_email text,
  assigned_at timestamptz,
  created_at timestamptz not null default now(),
  unique(product_id, license_key)
);

-- ---------------------------------------------------------------------------
-- 4. Orders extensions, order events, payments
-- ---------------------------------------------------------------------------
create sequence if not exists public.order_number_seq;
create or replace function public.next_order_number()
returns text language sql volatile set search_path = public as $$
  select 'AV-' || to_char(now() at time zone 'UTC','YYYYMMDD') || '-' || lpad(nextval('public.order_number_seq')::text, 5, '0');
$$;
revoke all on function public.next_order_number() from public;
grant execute on function public.next_order_number() to authenticated, service_role;

alter table public.orders
  add column if not exists order_number text,
  add column if not exists customer_email text,
  add column if not exists locale char(2) not null default 'en',
  add column if not exists discount_minor bigint not null default 0 check (discount_minor >= 0),
  add column if not exists refunded_minor bigint not null default 0 check (refunded_minor >= 0),
  add column if not exists payment_status text not null default 'pending'
    check (payment_status in ('pending','paid','failed','refunded','partially_refunded','disputed')),
  add column if not exists fulfillment_status text not null default 'unfulfilled'
    check (fulfillment_status in ('unfulfilled','partially_fulfilled','fulfilled','returned')),
  add column if not exists billing_address jsonb,
  add column if not exists notes text,
  add column if not exists metadata jsonb not null default '{}'::jsonb,
  add column if not exists tax_details jsonb not null default '{}'::jsonb;
create unique index if not exists orders_order_number_uidx on public.orders(order_number) where order_number is not null;

alter table public.order_items
  add column if not exists line_key text,
  add column if not exists sku text,
  add column if not exists product_type public.product_type,
  add column if not exists variant_id uuid,
  add column if not exists variant_name text,
  add column if not exists discount_minor bigint not null default 0,
  add column if not exists tax_minor bigint not null default 0,
  add column if not exists line_total_minor bigint,
  add column if not exists currency char(3),
  add column if not exists snapshot jsonb not null default '{}'::jsonb;

do $$ declare c record; begin
  for c in
    select conname from pg_constraint
     where conrelid = 'public.order_items'::regclass and contype = 'u'
       and pg_get_constraintdef(oid) ilike '%order_id%product_id%'
  loop
    execute format('alter table public.order_items drop constraint %I', c.conname);
  end loop;
end $$;
create unique index if not exists order_items_order_line_uidx on public.order_items(order_id, line_key) where line_key is not null;

create table if not exists public.order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  type text not null,
  message text,
  actor_id uuid references auth.users(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists order_events_order_idx on public.order_events(order_id, created_at);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  provider text not null default 'stripe',
  provider_ref text,
  kind text not null default 'payment' check (kind in ('payment','refund','dispute')),
  amount_minor bigint not null,
  currency char(3) not null,
  status text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists payments_order_idx on public.payments(order_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 5. Shipping zones extension
-- ---------------------------------------------------------------------------
alter table public.shipping_zones
  add column if not exists free_shipping_threshold_minor bigint
    check (free_shipping_threshold_minor is null or free_shipping_threshold_minor >= 0);

-- ---------------------------------------------------------------------------
-- 6. Customer addresses, carts, cart items
-- ---------------------------------------------------------------------------
create table if not exists public.addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'shipping' check (kind in ('shipping','billing')),
  full_name text not null,
  company text,
  line1 text not null,
  line2 text,
  city text not null,
  region text,
  postal_code text,
  country_code char(2) not null check (country_code ~ '^[A-Z]{2}$'),
  phone text,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists addresses_user_idx on public.addresses(user_id, kind);

create table if not exists public.carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  guest_token uuid,
  currency char(3) not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  country_code char(2) check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  coupon_code text,
  status text not null default 'active' check (status in ('active','converted','abandoned')),
  expires_at timestamptz not null default (now() + interval '60 days'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (user_id is not null or guest_token is not null)
);
create unique index if not exists carts_user_active_uidx on public.carts(user_id) where user_id is not null and status = 'active';
create unique index if not exists carts_guest_active_uidx on public.carts(guest_token) where guest_token is not null and status = 'active';

create table if not exists public.cart_items (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references public.carts(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete cascade,
  line_key text not null,
  quantity numeric(12,3) not null check (quantity > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(cart_id, line_key)
);
create index if not exists cart_items_cart_idx on public.cart_items(cart_id);

-- ---------------------------------------------------------------------------
-- 7. Coupons, coupon redemptions, price quotes
-- ---------------------------------------------------------------------------
create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code = upper(code) and code ~ '^[A-Z0-9_-]{3,32}$'),
  description_en text not null default '',
  description_fr text not null default '',
  kind text not null check (kind in ('percentage','fixed_amount')),
  value numeric(12,2) not null check (value > 0),
  currency char(3) check (currency is null or currency ~ '^[A-Z]{3}$'),
  applies_to text not null default 'all' check (applies_to in ('all','product_types','categories','products')),
  product_types text[] not null default '{}',
  category_ids uuid[] not null default '{}',
  product_ids uuid[] not null default '{}',
  min_subtotal_minor bigint not null default 0 check (min_subtotal_minor >= 0),
  max_discount_minor bigint check (max_discount_minor is null or max_discount_minor >= 0),
  stackable_with_tiers boolean not null default false,
  first_order_only boolean not null default false,
  max_redemptions int check (max_redemptions is null or max_redemptions > 0),
  max_per_customer int check (max_per_customer is null or max_per_customer > 0),
  starts_at timestamptz,
  ends_at timestamptz,
  active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.coupons(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  customer_id uuid references auth.users(id) on delete set null,
  customer_email text,
  amount_minor bigint not null check (amount_minor >= 0),
  currency char(3) not null,
  created_at timestamptz not null default now()
);
create index if not exists coupon_redemptions_coupon_idx on public.coupon_redemptions(coupon_id);
create index if not exists coupon_redemptions_email_idx on public.coupon_redemptions(lower(customer_email));

create table if not exists public.price_quotes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  guest_token uuid,
  cart_id uuid references public.carts(id) on delete set null,
  status text not null default 'active' check (status in ('active','converted','expired','void')),
  base_currency char(3) not null check (base_currency ~ '^[A-Z]{3}$'),
  display_currency char(3) not null check (display_currency ~ '^[A-Z]{3}$'),
  fx_rate numeric(18,8) not null check (fx_rate > 0),
  fx_source text not null,
  fx_rate_at timestamptz,
  fx_margin_percent numeric(6,3) not null default 0,
  applied_rate numeric(18,8) not null check (applied_rate > 0),
  country_code char(2) check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  subtotal_minor bigint not null check (subtotal_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0),
  shipping_minor bigint not null default 0 check (shipping_minor >= 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  total_minor bigint not null check (total_minor >= 0),
  display_subtotal_minor bigint not null,
  display_discount_minor bigint not null default 0,
  display_shipping_minor bigint not null default 0,
  display_tax_minor bigint not null default 0,
  display_total_minor bigint not null,
  coupon_code text,
  payload jsonb not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists price_quotes_expires_idx on public.price_quotes(expires_at);
create index if not exists price_quotes_user_idx on public.price_quotes(user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 8. Digital delivery grants and download journal
-- ---------------------------------------------------------------------------
create table if not exists public.download_grants (
  id uuid primary key default gen_random_uuid(),
  token uuid not null default gen_random_uuid() unique,
  order_id uuid not null references public.orders(id) on delete cascade,
  order_item_id uuid references public.order_items(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  email text,
  product_id uuid references public.products(id) on delete set null,
  file_id uuid references public.product_files(id) on delete set null,
  title text not null,
  expires_at timestamptz,
  max_downloads int check (max_downloads is null or max_downloads > 0),
  download_count int not null default 0 check (download_count >= 0),
  revoked_at timestamptz,
  last_download_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists download_grants_order_idx on public.download_grants(order_id);
create index if not exists download_grants_user_idx on public.download_grants(user_id);

create table if not exists public.download_events (
  id bigint generated always as identity primary key,
  grant_id uuid not null references public.download_grants(id) on delete cascade,
  ip_hash text,
  user_agent text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 9. updated_at helper + triggers
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end; $$;
revoke all on function public.touch_updated_at() from public;

do $$ declare t text; begin
  foreach t in array array['product_variants','product_price_tiers','product_files','addresses','carts','cart_items','coupons','payments'] loop
    execute format('drop trigger if exists touch_%1$s on public.%1$s', t);
    execute format('create trigger touch_%1$s before update on public.%1$s for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 10. Row Level Security for new tables and updated catalog visibility
-- ---------------------------------------------------------------------------
alter table public.product_variants enable row level security;
alter table public.product_price_tiers enable row level security;
alter table public.product_files enable row level security;
alter table public.license_keys enable row level security;
alter table public.addresses enable row level security;
alter table public.carts enable row level security;
alter table public.cart_items enable row level security;
alter table public.coupons enable row level security;
alter table public.coupon_redemptions enable row level security;
alter table public.price_quotes enable row level security;
alter table public.download_grants enable row level security;
alter table public.download_events enable row level security;
alter table public.order_events enable row level security;
alter table public.payments enable row level security;

drop policy if exists "public reads active products" on public.products;
drop policy if exists "public reads published products" on public.products;
create policy "public reads published products" on public.products for select
  using (
    status = 'published' and visible and not b2b_only
    and (publish_at is null or publish_at <= now())
    and (unpublish_at is null or unpublish_at > now())
  );

drop policy if exists "public reads active variants" on public.product_variants;
create policy "public reads active variants" on public.product_variants for select
  using (active and exists (
    select 1 from public.products p where p.id = product_id
      and p.status = 'published' and p.visible and (p.publish_at is null or p.publish_at <= now())
      and (p.unpublish_at is null or p.unpublish_at > now())
  ));
drop policy if exists "admins manage variants" on public.product_variants;
create policy "admins manage variants" on public.product_variants for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "public reads price tiers" on public.product_price_tiers;
create policy "public reads price tiers" on public.product_price_tiers for select
  using (exists (select 1 from public.products p where p.id = product_id and p.status = 'published' and p.visible));
drop policy if exists "admins manage price tiers" on public.product_price_tiers;
create policy "admins manage price tiers" on public.product_price_tiers for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Product files & license keys: never public. Admin can manage through server APIs.
drop policy if exists "admins manage product files" on public.product_files;
create policy "admins manage product files" on public.product_files for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admins manage license keys" on public.license_keys;
create policy "admins manage license keys" on public.license_keys for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "customers manage own addresses" on public.addresses;
create policy "customers manage own addresses" on public.addresses for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "admins read addresses" on public.addresses;
create policy "admins read addresses" on public.addresses for select to authenticated using (public.is_admin());

drop policy if exists "customers manage own carts" on public.carts;
create policy "customers manage own carts" on public.carts for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "admins read carts" on public.carts;
create policy "admins read carts" on public.carts for select to authenticated using (public.is_admin());

drop policy if exists "customers manage own cart items" on public.cart_items;
create policy "customers manage own cart items" on public.cart_items for all to authenticated
  using (exists (select 1 from public.carts c where c.id = cart_id and c.user_id = auth.uid()))
  with check (exists (select 1 from public.carts c where c.id = cart_id and c.user_id = auth.uid()));
drop policy if exists "admins read cart items" on public.cart_items;
create policy "admins read cart items" on public.cart_items for select to authenticated using (public.is_admin());

drop policy if exists "admins manage coupons" on public.coupons;
create policy "admins manage coupons" on public.coupons for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admins read coupon redemptions" on public.coupon_redemptions;
create policy "admins read coupon redemptions" on public.coupon_redemptions for select to authenticated using (public.is_admin());

drop policy if exists "customers read own quotes" on public.price_quotes;
create policy "customers read own quotes" on public.price_quotes for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "admins read quotes" on public.price_quotes;
create policy "admins read quotes" on public.price_quotes for select to authenticated using (public.is_admin());

drop policy if exists "customers read own download grants" on public.download_grants;
create policy "customers read own download grants" on public.download_grants for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "admins manage download grants" on public.download_grants;
create policy "admins manage download grants" on public.download_grants for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admins read download events" on public.download_events;
create policy "admins read download events" on public.download_events for select to authenticated using (public.is_admin());

drop policy if exists "customers read own order events" on public.order_events;
create policy "customers read own order events" on public.order_events for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.customer_id = auth.uid()));
drop policy if exists "admins read order events" on public.order_events;
create policy "admins read order events" on public.order_events for select to authenticated using (public.is_admin());

drop policy if exists "admins read payments" on public.payments;
create policy "admins read payments" on public.payments for select to authenticated using (public.is_admin());

-- Orders: keep customer read; add customer insert/update policies are intentionally omitted
-- (orders are created server-side with service role only).

-- ---------------------------------------------------------------------------
-- 11. Private storage bucket for licensed files (created by server only)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('product-files', 'product-files', false, 524288000)
on conflict (id) do update set public = false;

-- ---------------------------------------------------------------------------
-- 12. Default settings for the new commerce services
-- ---------------------------------------------------------------------------
insert into public.store_settings(key, value) values
  ('default_locale', '"fr"'::jsonb),
  ('quote_ttl_minutes', '15'::jsonb),
  ('fx_margin_percent', '0'::jsonb),
  ('coupons_stack_with_tiers', 'false'::jsonb),
  ('display_rounding', '"none"'::jsonb),
  ('quote_country_hint', '"FR"'::jsonb)
on conflict (key) do nothing;
