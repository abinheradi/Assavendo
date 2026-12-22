-- Audit du 22 décembre 2026 — durcissement de la surface Supabase exposée.
--
-- Trois défauts démontrés par l'audit :
--   1. av_create_quote était exécutable par anon/authenticated : n'importe qui pouvait écrire
--      un devis aux montants de son choix (le checkout relisait ce devis pour fixer le prix) ;
--   2. 19 fonctions SECURITY DEFINER étaient exécutables sans être connecté, dont des helpers
--      internes (av_cart_json, av_cart_id, av_cart_merge, triggers) ;
--   3. profiles.role avait pour valeur par défaut 'admin' : tout insert oubliant le rôle créait
--      un administrateur ;
--   4. product_availability ne reprenait pas les filtres de visibilité du catalogue public.
--
-- Le code applicatif correspondant est déployé dans la même livraison : /api/quote et
-- /api/checkout utilisent désormais le rôle serveur, et le payload du devis est signé
-- (lib/commerce/quote-integrity.ts), donc un devis écrit autrement est refusé au paiement.

-- ---------------------------------------------------------------------------
-- 1. Devis : rôle serveur uniquement
-- ---------------------------------------------------------------------------
revoke all on function public.av_create_quote(uuid, jsonb) from public;
revoke all on function public.av_create_quote(uuid, jsonb) from anon, authenticated;
grant execute on function public.av_create_quote(uuid, jsonb) to service_role;

revoke all on function public.av_get_quote(uuid, uuid) from public;
revoke all on function public.av_get_quote(uuid, uuid) from anon, authenticated;
grant execute on function public.av_get_quote(uuid, uuid) to service_role;

comment on function public.av_create_quote(uuid, jsonb) is
  'Serveur uniquement (service_role). Un devis fixe le montant débité : il ne doit jamais être écrit par un visiteur. Payload signé, vérifié au checkout.';
comment on function public.av_get_quote(uuid, uuid) is
  'Serveur uniquement (service_role). La propriété du panier est vérifiée par le jeton avant lecture.';

-- ---------------------------------------------------------------------------
-- 2. Helpers internes retirés de l'API publique
--    Les fonctions panier appelées par la boutique restent ouvertes : av_cart_add,
--    av_cart_get, av_cart_remove, av_cart_clear, av_cart_set_line, av_cart_set_input,
--    av_cart_set_country, av_cart_set_currency, av_cart_set_coupon, av_public_settings.
--    Chacune prend le jeton de panier comme secret et valide le produit/la variante/la quantité.
-- ---------------------------------------------------------------------------
revoke all on function public.av_cart_id(uuid, boolean) from public;
revoke all on function public.av_cart_id(uuid, boolean) from anon, authenticated;
grant execute on function public.av_cart_id(uuid, boolean) to service_role;

revoke all on function public.av_cart_json(uuid) from public;
revoke all on function public.av_cart_json(uuid) from anon, authenticated;
grant execute on function public.av_cart_json(uuid) to service_role;

revoke all on function public.av_cart_merge(uuid) from public;
revoke all on function public.av_cart_merge(uuid) from anon, authenticated;
grant execute on function public.av_cart_merge(uuid) to service_role;

-- Fonctions de trigger et d'administration interne : jamais appelables par un client.
revoke all on function public.audit_sensitive_row_change() from public;
revoke all on function public.audit_sensitive_row_change() from anon, authenticated;

revoke all on function public.handle_new_user() from public;
revoke all on function public.handle_new_user() from anon, authenticated;

do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'rls_auto_enable') then
    execute 'revoke all on function public.rls_auto_enable() from public';
    execute 'revoke all on function public.rls_auto_enable() from anon, authenticated';
  end if;
end $$;

-- is_admin() reste exécutable : les politiques RLS l'évaluent pour chaque rôle.

-- ---------------------------------------------------------------------------
-- 3. Un profil sans rôle explicite n'est jamais administrateur
-- ---------------------------------------------------------------------------
alter table public.profiles alter column role set default 'customer'::public.account_role;

comment on column public.profiles.role is
  'Rôle du compte. Défaut customer : une création de profil qui omet le rôle ne peut pas donner admin. L''attribution admin est explicite.';

-- Aucun profil existant n'est modifié : l'administrateur légitime garde son rôle.

-- ---------------------------------------------------------------------------
-- 4. Disponibilité produit : mêmes filtres que le catalogue public
-- ---------------------------------------------------------------------------
create or replace view public.product_availability
with (security_invoker = on) as
  select p.id as product_id,
         p.inventory_count,
         coalesce(sum(r.quantity) filter (
           where r.status = 'active' and r.expires_at > now()
         ), 0::numeric) as reserved_quantity
    from public.products p
    left join public.stock_reservations r on r.product_id = p.id
   where p.status = 'published'::public.product_status
     and p.visible
     and not p.b2b_only
     and (p.publish_at is null or p.publish_at <= now())
     and (p.unpublish_at is null or p.unpublish_at > now())
   group by p.id, p.inventory_count;

grant select on public.product_availability to anon, authenticated;
