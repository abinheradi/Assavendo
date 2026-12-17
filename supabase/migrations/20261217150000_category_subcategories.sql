-- Subcategories: a category may reference a root parent (one level only — the
-- admin API only accepts roots as parents). NULL parent_id = root category.
alter table categories
  add column if not exists parent_id uuid references categories(id);

create index if not exists categories_parent_id_idx on categories(parent_id);

-- The categories API writes updated_at on every insert/update, but the column
-- never existed, so creating or editing a category failed. Add it now.
alter table categories
  add column if not exists updated_at timestamptz not null default now();
