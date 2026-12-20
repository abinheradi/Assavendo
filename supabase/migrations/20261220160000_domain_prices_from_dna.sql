-- Les prix des extensions ne sont plus saisis à la main : ils viennent de DomainNameAPI.
--
-- Jusqu'ici les 8 variantes du produit « nom de domaine » portaient des prix inventés (repris
-- d'une liste tierce). C'est exactement ce qu'il ne faut pas : le client aurait payé un montant
-- sans rapport avec le tarif revendeur. On efface donc ces prix ; la synchronisation
-- (lib/domains/catalog.ts) les réécrit depuis /v1/products/tlds, et une extension que DNA ne
-- tarife pas est retirée de la vente.
--
-- Effet immédiat : tant que la synchronisation n'a pas abouti, aucune extension n'est
-- achetable et la page Domaines l'indique. Aucun prix inventé n'est affiché.

update public.product_variants v
set price_override_minor = null,
    attributes = coalesce(v.attributes, '{}'::jsonb)
      - 'renewal_minor'
      - 'cost_register_minor'
      - 'cost_renew_minor'
      - 'priced_at'
      - 'priced_currency',
    updated_at = now()
from public.products p
where v.product_id = p.id
  and p.slug = 'nom-de-domaine';

-- Le produit reste en base : il porte les variantes (donc les prix) du tunnel de commande.
-- Il n'est plus une fiche boutique — l'achat passe par l'écran Domaines.
update public.products
set base_price_minor = 0,
    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
      'internal', true,
      'catalog_hidden', true,
      'price_source', 'domainnameapi'
    ),
    updated_at = now()
where slug = 'nom-de-domaine';
