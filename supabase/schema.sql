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
create table public.orders (
 id uuid primary key default gen_random_uuid(), customer_id uuid references auth.users(id) on delete set null,
 status public.order_status not null default 'pending', base_currency char(3) not null,
 subtotal_minor bigint not null check(subtotal_minor >= 0), tax_minor bigint not null default 0 check(tax_minor >= 0),
 total_minor bigint not null check(total_minor >= 0), display_currency char(3), fx_rate numeric(18,8), fx_rate_at timestamptz,
 stripe_session_id text unique, stripe_payment_intent_id text unique, shipping_address jsonb,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.order_items (
 id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders(id) on delete cascade,
 product_id uuid references public.products(id) on delete set null, title_snapshot text not null,
 unit_price_minor bigint not null, quantity int not null check(quantity > 0), supplier_order_ref text,
 unique(order_id, product_id)
);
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

insert into public.categories(slug,name_en,name_fr,sort_order) values ('digital','Digital goods','Produits numériques',1),('web-services','Web services','Services web',2),('curated-finds','Curated finds','Trouvailles choisies',3) on conflict (slug) do nothing;
insert into public.store_settings(key,value) values ('base_currency','"USD"'::jsonb),('enabled_locales','["en","fr"]'::jsonb),('default_margin_percent','0'::jsonb),('dropshipping_enabled','false'::jsonb),('tax_mode','"manual_review_required"'::jsonb),('checkout_status','"test_mode_until_stripe_configured"'::jsonb) on conflict (key) do nothing;

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.suppliers enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.stripe_events enable row level security;
alter table public.exchange_rates enable row level security;
alter table public.store_settings enable row level security;
alter table public.audit_log enable row level security;
-- Public storefront can read only active catalog data. Writes are server-only until policies are explicitly designed.
create policy "public reads active categories" on public.categories for select using (active);
create policy "public reads active products" on public.products for select using (active);
create policy "public reads exchange rates" on public.exchange_rates for select using (true);
create policy "customers read own profile" on public.profiles for select to authenticated using (auth.uid() = id);
create policy "customers update own profile" on public.profiles for update to authenticated using (auth.uid() = id) with check (auth.uid() = id and role = 'customer');
create policy "customers read own orders" on public.orders for select to authenticated using (auth.uid() = customer_id);
create policy "customers read own order items" on public.order_items for select to authenticated using (exists(select 1 from public.orders o where o.id = order_id and o.customer_id = auth.uid()));
-- No client-side policies for supplier credentials, settings, audit logs, order writes or admin writes.
-- Implement privileged actions on trusted server endpoints, using service role only after verified auth + role checks.
