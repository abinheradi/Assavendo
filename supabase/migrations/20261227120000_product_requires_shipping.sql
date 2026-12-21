-- Un lot (bundle) peut contenir des articles physiques : il doit alors demander une adresse et
-- déclencher une préparation de commande. Jusqu'ici « physique » se déduisait du type de produit,
-- donc un lot partait toujours sans expédition. La colonne rend le fait explicite et modifiable
-- depuis l'admin, pour tous les types de produits.
alter table public.products
  add column if not exists requires_shipping boolean not null default false;

comment on column public.products.requires_shipping is
  'true = une adresse de livraison est obligatoire et une préparation de commande est créée, quel que soit le type de produit (notamment pour les lots d''articles physiques).';

-- Les produits déjà physiques restent physiques : la colonne ne fait qu'ajouter un cas.
update public.products
   set requires_shipping = true
 where product_type::text in ('physical_stock', 'physical_dropship', 'physical')
   and requires_shipping = false;

create index if not exists products_requires_shipping_idx
  on public.products (requires_shipping) where requires_shipping = true;
