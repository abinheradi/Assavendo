-- Per-source parameter vocabulary.
-- Each supplier names the same parameter differently ("net weight", "Poids net",
-- "Gewicht", "Dimension" / "Size" / "Afmetingen"). The mapping tells the importer how
-- to read *this* source, so an import adapts to the supplier instead of the reverse.

alter table public.suppliers
  add column if not exists parameter_mapping jsonb not null default '{}'::jsonb;

comment on column public.suppliers.parameter_mapping is
  'Canonical product field → labels used by this source, e.g. {"weight_grams": ["net weight", "Poids net"], "dimensions": ["Size", "Dimension"]}';
