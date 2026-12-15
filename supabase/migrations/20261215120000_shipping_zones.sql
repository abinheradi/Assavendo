create table public.shipping_zones (
 id uuid primary key default gen_random_uuid(),
 supplier_id uuid not null references public.suppliers(id) on delete cascade,
 name text not null check (char_length(name) between 2 and 120),
 country_codes text[] not null check (cardinality(country_codes) between 1 and 100),
 amount_minor bigint not null check (amount_minor >= 0),
 base_currency char(3) not null default 'USD' check (base_currency ~ '^[A-Z]{3}$'),
 min_delivery_days int not null default 3 check (min_delivery_days between 0 and 365),
 max_delivery_days int not null default 10 check (max_delivery_days between min_delivery_days and 365),
 active boolean not null default false,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index shipping_zones_active_supplier_idx on public.shipping_zones(supplier_id, active);
alter table public.shipping_zones enable row level security;
create policy "public reads active shipping zones" on public.shipping_zones for select using (active);
create policy "admins manage shipping zones" on public.shipping_zones for all to authenticated using (public.is_admin()) with check (public.is_admin());
create trigger audit_shipping_zone_changes after insert or update or delete on public.shipping_zones for each row execute function public.audit_sensitive_row_change();
alter table public.orders add column shipping_total_minor bigint not null default 0 check (shipping_total_minor >= 0);
alter table public.orders add column shipping_country char(2);
