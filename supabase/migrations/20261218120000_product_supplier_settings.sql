-- Product parameters that sourcing suppliers expose, plus per-source supplier settings.
-- The scientific/technical parameters (dimensions, compliance, media) were missing from
-- `products`, and `suppliers` had no per-source integration settings at all.

alter table public.products
  add column if not exists length_mm integer,
  add column if not exists width_mm integer,
  add column if not exists height_mm integer,
  add column if not exists hs_code text,
  add column if not exists barcode text,
  add column if not exists origin_country char(2),
  add column if not exists condition text,
  add column if not exists warranty_months integer,
  add column if not exists processing_days integer,
  add column if not exists video_urls jsonb not null default '[]'::jsonb,
  add column if not exists specs jsonb not null default '{}'::jsonb,
  add column if not exists supplier_sku text,
  add column if not exists supplier_url text;

alter table public.products
  drop constraint if exists products_dimensions_positive;
alter table public.products
  add constraint products_dimensions_positive check (
    (length_mm is null or length_mm > 0)
    and (width_mm is null or width_mm > 0)
    and (height_mm is null or height_mm > 0)
    and (warranty_months is null or warranty_months between 0 and 240)
    and (processing_days is null or processing_days between 0 and 365)
  );

alter table public.suppliers
  add column if not exists adapter text not null default 'manual',
  add column if not exists api_base_url text,
  add column if not exists feed_url text,
  add column if not exists api_key_ref text,
  add column if not exists auth_type text not null default 'api_key',
  add column if not exists currency char(3) not null default 'USD',
  add column if not exists default_margin_percent numeric,
  add column if not exists default_moq numeric,
  add column if not exists default_pack_size integer,
  add column if not exists warehouse_country char(2),
  add column if not exists handling_days integer,
  add column if not exists column_mapping jsonb not null default '{}'::jsonb,
  add column if not exists sync_enabled boolean not null default false,
  add column if not exists sync_interval_minutes integer,
  add column if not exists last_sync_at timestamptz,
  add column if not exists payment_terms text,
  add column if not exists returns_policy text,
  add column if not exists notes text,
  add column if not exists updated_at timestamptz not null default now();

alter table public.suppliers
  drop constraint if exists suppliers_adapter_valid;
alter table public.suppliers
  add constraint suppliers_adapter_valid check (adapter in ('manual', 'cj', 'aliexpress', 'feed', 'api'));
alter table public.suppliers
  drop constraint if exists suppliers_auth_type_valid;
alter table public.suppliers
  add constraint suppliers_auth_type_valid check (auth_type in ('api_key', 'bearer', 'basic', 'none'));
alter table public.suppliers
  drop constraint if exists suppliers_settings_ranges;
alter table public.suppliers
  add constraint suppliers_settings_ranges check (
    (default_margin_percent is null or default_margin_percent between 0 and 500)
    and (default_moq is null or default_moq > 0)
    and (default_pack_size is null or default_pack_size >= 1)
    and (handling_days is null or handling_days between 0 and 60)
    and (sync_interval_minutes is null or sync_interval_minutes between 5 and 10080)
  );

-- Fill the extensions for listings imported before they existed.
update public.products
set origin_country = 'CN'
where origin_country is null
  and product_type = 'physical_dropship'
  and coalesce(metadata->'ai_source_listing'->>'specs', '') ~* '(china|chine|fujian|guangdong|shenzhen|zhejiang)';

create index if not exists products_supplier_sku_idx on public.products (supplier_id, supplier_sku);
create index if not exists suppliers_adapter_idx on public.suppliers (adapter);
