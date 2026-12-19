-- Express carriers are billed by shipped weight; the supplier automation gets a real switch.
alter table shipping_zones
  add column if not exists price_per_kg_minor integer not null default 0,
  add column if not exists billing_step_grams integer not null default 1000;

alter table suppliers
  add column if not exists auto_order_enabled boolean not null default false;

comment on column shipping_zones.amount_minor is 'Fixed handling fee of the rule (base currency minor units)';
comment on column shipping_zones.price_per_kg_minor is 'Price per started billing step of shipped weight (0 = flat rate rule)';
comment on column shipping_zones.billing_step_grams is 'Weights are billed per started step, default 1000 g (per kg)';
comment on column suppliers.auto_order_enabled is 'When true and the supplier API is configured, paid orders are placed automatically with the supplier';
