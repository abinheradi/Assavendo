-- Assavendo commerce foundation. Apply to a fresh Supabase project.
create extension if not exists pgcrypto;
create type public.account_role as enum ('customer','admin');
create type public.order_status as enum ('pending','paid','processing','shipped','delivered','cancelled','refunded');

create table public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 email text,
 full_name text,
 role public.account_role not null default 'customer',
 preferred_locale text not null default 'en' check (preferred_locale in ('en','fr')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.categories (
 id uuid primary key default gen_random_uuid(), slug text unique not null,
 name_en text not null, name_fr text not null, active boolean not null default true, sort_order int not null default 0
);
create table public.products (
 id uuid primary key default gen_random_uuid(), slug text unique not null,
 category_id uuid references public.categories(id), title_en text not null, title_fr text not null,
 description_en text not null default '', description_fr text not null default '',
 kind text not null check (kind in ('digital','service','physical')),
 base_price_minor bigint not null check (base_price_minor >= 0), base_currency char(3) not null default 'USD',
 image_url text, active boolean not null default false, inventory_count int, supplier_id uuid,
 metadata jsonb not null default '{}', created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.suppliers (
 id uuid primary key default gen_random_uuid(), name text not null, status text not null default 'pending' check(status in ('pending','active','paused')),
 contact_email text, api_secret_ref text, shipping_regions jsonb not null default '[]', sla_days int,
 created_at timestamptz not null default now()
);
alter table public.products add constraint products_supplier_fk foreign key(supplier_id) references public.suppliers(id) on delete set null;
create table public.shipping_zones (
 id uuid primary key default gen_random_uuid(), supplier_id uuid not null references public.suppliers(id) on delete cascade,
 name text not null check (char_length(name) between 2 and 120),
 -- 'ALL' = worldwide (every destination, including countries added later); otherwise ISO alpha-2 codes.
 country_codes text[] not null check (cardinality(country_codes) between 1 and 100),
 amount_minor bigint not null check (amount_minor >= 0), base_currency char(3) not null default 'USD' check (base_currency ~ '^[A-Z]{3}$'),
 min_delivery_days int not null default 3 check (min_delivery_days between 0 and 365), max_delivery_days int not null default 10 check (max_delivery_days between min_delivery_days and 365),
 active boolean not null default false, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index shipping_zones_active_supplier_idx on public.shipping_zones(supplier_id,active);
create table public.orders (
 id uuid primary key default gen_random_uuid(), customer_id uuid references auth.users(id) on delete set null,
 status public.order_status not null default 'pending', base_currency char(3) not null,
 subtotal_minor bigint not null check(subtotal_minor >= 0), tax_minor bigint not null default 0 check(tax_minor >= 0),
 total_minor bigint not null check(total_minor >= 0), shipping_total_minor bigint not null default 0 check(shipping_total_minor >= 0), shipping_country char(2), display_currency char(3), display_total_minor bigint, fx_rate numeric(18,8), fx_rate_at timestamptz,
 stripe_session_id text unique, stripe_payment_intent_id text unique, shipping_address jsonb,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.order_items (
 id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders(id) on delete cascade,
 product_id uuid references public.products(id) on delete set null, title_snapshot text not null,
 unit_price_minor bigint not null, quantity int not null check(quantity > 0), supplier_order_ref text,
 unique(order_id, product_id)
);
create table public.fulfillment_jobs (
 id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders(id) on delete cascade, supplier_id uuid not null references public.suppliers(id) on delete restrict,
 status text not null default 'pending' check(status in ('pending','submitted','accepted','shipped','delivered','failed','cancelled')),
 supplier_order_ref text, tracking_number text, tracking_url text, last_error text, items_snapshot jsonb not null default '[]'::jsonb check (jsonb_typeof(items_snapshot)='array'),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(order_id,supplier_id)
);
create index fulfillment_jobs_status_created_idx on public.fulfillment_jobs(status,created_at);
create table public.stripe_events (
 id text primary key, event_type text not null, order_id uuid references public.orders(id) on delete set null,
 received_at timestamptz not null default now()
);
create table public.exchange_rates (
 base_currency char(3) not null, quote_currency char(3) not null, rate numeric(18,8) not null check(rate > 0),
 provider text not null, captured_at timestamptz not null, primary key(base_currency,quote_currency,captured_at)
);
create table public.store_settings (
 key text primary key, value jsonb not null, updated_by uuid references auth.users(id), updated_at timestamptz not null default now()
);
create table public.audit_log (
 id bigint generated always as identity primary key, actor_id uuid references auth.users(id) on delete set null,
 action text not null, target_type text not null, target_id text, metadata jsonb not null default '{}', created_at timestamptz not null default now()
);
create or replace function public.audit_sensitive_row_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare before_row jsonb; after_row jsonb; row_id text; changed_keys jsonb;
begin
 if tg_op <> 'INSERT' then before_row := to_jsonb(old); end if;
 if tg_op <> 'DELETE' then after_row := to_jsonb(new); end if;
 row_id := coalesce(after_row->>'id',after_row->>'key',before_row->>'id',before_row->>'key');
 if tg_op = 'INSERT' then
  select coalesce(jsonb_agg(key order by key),'[]'::jsonb) into changed_keys from jsonb_object_keys(after_row) as keys(key) where key <> 'api_secret_ref';
 elsif tg_op = 'DELETE' then
  select coalesce(jsonb_agg(key order by key),'[]'::jsonb) into changed_keys from jsonb_object_keys(before_row) as keys(key) where key <> 'api_secret_ref';
 else
  select coalesce(jsonb_agg(coalesce(n.key,o.key) order by coalesce(n.key,o.key)),'[]'::jsonb) into changed_keys from jsonb_each(after_row) n full join jsonb_each(before_row) o using(key) where n.value is distinct from o.value and coalesce(n.key,o.key) <> 'api_secret_ref';
 end if;
 insert into public.audit_log(actor_id,action,target_type,target_id,metadata) values(auth.uid(),lower(tg_op),tg_table_name,row_id,jsonb_build_object('changed_keys',changed_keys));
 if tg_op = 'DELETE' then return old; end if;
 return new;
end; $$;
revoke all on function public.audit_sensitive_row_change() from public;

create index products_active_created_idx on public.products(active,created_at desc);
create index orders_customer_created_idx on public.orders(customer_id,created_at desc);
create index exchange_rates_latest_idx on public.exchange_rates(base_currency,quote_currency,captured_at desc);

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
 insert into public.profiles(id,email,full_name,role) values (new.id,new.email,coalesce(new.raw_user_meta_data->>'full_name',''),'customer') on conflict (id) do update set email=excluded.email;
 return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();
create trigger audit_products_changes after insert or update or delete on public.products for each row execute function public.audit_sensitive_row_change();
create trigger audit_supplier_changes after insert or update or delete on public.suppliers for each row execute function public.audit_sensitive_row_change();
create trigger audit_store_setting_changes after insert or update or delete on public.store_settings for each row execute function public.audit_sensitive_row_change();
create trigger audit_order_changes after insert or update or delete on public.orders for each row execute function public.audit_sensitive_row_change();
create trigger audit_shipping_zone_changes after insert or update or delete on public.shipping_zones for each row execute function public.audit_sensitive_row_change();
create trigger audit_fulfillment_job_changes after insert or update or delete on public.fulfillment_jobs for each row execute function public.audit_sensitive_row_change();
create or replace function public.pause_supplier_fulfilment() returns trigger language plpgsql security definer set search_path = public as $$
begin
 if new.status <> 'active' and old.status = 'active' then
  update public.products set active=false,updated_at=now() where supplier_id=new.id and kind='physical' and active=true;
  update public.shipping_zones set active=false,updated_at=now() where supplier_id=new.id and active=true;
 end if;
 return new;
end; $$;
revoke all on function public.pause_supplier_fulfilment() from public;
create trigger pause_supplier_fulfilment_after_status_change after update of status on public.suppliers for each row execute function public.pause_supplier_fulfilment();

insert into public.categories(slug,name_en,name_fr,sort_order) values ('digital','Digital goods','Produits numériques',1),('web-services','Web services','Services web',2),('curated-finds','Curated finds','Trouvailles choisies',3) on conflict (slug) do nothing;
insert into public.store_settings(key,value) values ('base_currency','"USD"'::jsonb),('enabled_locales','["en","fr"]'::jsonb),('default_margin_percent','0'::jsonb),('dropshipping_enabled','false'::jsonb),('tax_mode','"manual_review_required"'::jsonb),('checkout_status','"test_mode_until_stripe_configured"'::jsonb) on conflict (key) do nothing;

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.suppliers enable row level security;
alter table public.shipping_zones enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.fulfillment_jobs enable row level security;
alter table public.stripe_events enable row level security;
alter table public.exchange_rates enable row level security;
alter table public.store_settings enable row level security;
alter table public.audit_log enable row level security;
-- Public storefront can read only active catalog data. Writes are server-only until policies are explicitly designed.
create policy "public reads active categories" on public.categories for select using (active);
create policy "public reads active products" on public.products for select using (active);
create policy "public reads active shipping zones" on public.shipping_zones for select using (active);
create policy "public reads exchange rates" on public.exchange_rates for select using (true);
create policy "customers read own profile" on public.profiles for select to authenticated using (auth.uid() = id);
create policy "customers update own profile" on public.profiles for update to authenticated using (auth.uid() = id) with check (auth.uid() = id and role = 'customer');
create policy "customers read own orders" on public.orders for select to authenticated using (auth.uid() = customer_id);
create policy "customers read own order items" on public.order_items for select to authenticated using (exists(select 1 from public.orders o where o.id = order_id and o.customer_id = auth.uid()));
-- No client-side policies for supplier credentials, settings, audit logs, order writes or admin writes.
-- Implement privileged actions on trusted server endpoints, using service role only after verified auth + role checks.
