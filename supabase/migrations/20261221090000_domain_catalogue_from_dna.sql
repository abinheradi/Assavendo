-- Les extensions vendues sont celles du compte DNA, plus une liste écrite à la main.
--
-- Jusqu'ici huit variantes (fr, africa, org, com, net, dev, co, io) étaient créées à la main :
-- c'était une sélection arbitraire, pas le catalogue du compte. Désormais la synchronisation
-- (lib/domains/catalog.ts) crée une variante par extension tarifée par DNA, met à jour les prix
-- et désactive celles qui ne sont plus proposées.
--
-- Deux réglages restent nécessaires, et ils sont commerciaux :
--   * `featured` : les extensions vérifiées en une seule recherche. DNA refuse un lot de plus de
--     30 noms, la recherche interroge donc une sélection. Toutes les autres extensions restent
--     en vente et vérifiables en tapant le nom complet.
--   * `DNA_MARGIN_PERCENT` : marge appliquée au tarif revendeur (0 par défaut).
--
-- On conserve donc la sélection actuelle comme sélection de départ, le temps que le commerçant
-- la règle dans la fiche produit (admin › catalogue › prix des extensions).

update public.product_variants v
set attributes = coalesce(v.attributes, '{}'::jsonb) || jsonb_build_object('featured', true),
    updated_at = now()
from public.products p
where v.product_id = p.id
  and p.slug = 'nom-de-domaine'
  and v.active
  and v.price_override_minor is not null
  and coalesce(v.attributes, '{}'::jsonb) ->> 'featured' is null;
