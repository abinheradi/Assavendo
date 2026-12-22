-- Seconde passe d'audit (22 décembre 2026) — P0 commerce : atomicité, publication, disponibilité.
--
-- Quatre défauts démontrés :
--   1. la consommation du stock n'était pas sérialisée : deux traitements simultanés du même
--      paiement (webhook + page de confirmation) pouvaient lire la même réservation `active`
--      avant que l'un ne la marque `committed`, et décrémenter le stock deux fois ;
--   2. `markOrderPaid` testait `payment_status` côté JavaScript puis écrivait plus tard : le test
--      et l'écriture n'étaient pas atomiques, donc deux appels pouvaient tous deux « gagner » ;
--   3. les policies des variantes et des paliers ne reprenaient pas `b2b_only` ni les fenêtres de
--      publication ; `av_cart_add` ne vérifiait pas les dates ;
--   4. `product_availability`, en `security_invoker`, ne voyait pas `stock_reservations` sous RLS :
--      elle renvoyait donc `reserved_quantity = 0` à un visiteur, et affichait plus de stock
--      disponible qu'il n'y en avait.

-- ---------------------------------------------------------------------------
-- 1. Consommation du stock : verrou explicite, une seule fois
-- ---------------------------------------------------------------------------
create or replace function public.av_commit_order_stock(p_order uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; n int := 0;
begin
  /* `for update` sérialise les deux transactions concurrentes : la seconde attend le verrou,
     puis, en READ COMMITTED, réévalue sa qualification et ne voit plus la réservation comme
     `active`. Sans ce verrou, deux appels décrementaient le même stock. */
  for r in
    select product_id, quantity
      from public.stock_reservations
     where order_id = p_order and status = 'active'
     for update
  loop
    update public.products
       set inventory_count = greatest(coalesce(inventory_count, 0) - ceil(r.quantity)::int, 0),
           updated_at = now()
     where id = r.product_id and track_inventory = true;
    n := n + 1;
  end loop;
  update public.stock_reservations set status = 'committed'
   where order_id = p_order and status = 'active';
  return jsonb_build_object('committed', n);
end $$;

revoke all on function public.av_commit_order_stock(uuid) from public;
revoke all on function public.av_commit_order_stock(uuid) from anon, authenticated;
grant execute on function public.av_commit_order_stock(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Transition « payé » : réclamation atomique
-- ---------------------------------------------------------------------------
-- Le webhook et la page de confirmation peuvent constater le même paiement. Un test en
-- JavaScript puis une écriture plus loin ne protège pas : les deux peuvent lire « non payé ».
-- Cette instruction unique décide qui traite la commande. Le perdant reçoit `claimed = false`
-- et ne réexécute aucun effet secondaire.
create or replace function public.av_claim_order_payment(
  p_order uuid,
  p_session text default null,
  p_payment_intent text default null
)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_status text;
begin
  update public.orders o
     set payment_status = 'paid',
         status = case when o.status in ('pending', 'cancelled') then 'paid' else o.status end,
         stripe_session_id = coalesce(nullif(p_session, ''), o.stripe_session_id),
         stripe_payment_intent_id = coalesce(nullif(p_payment_intent, ''), o.stripe_payment_intent_id),
         updated_at = now()
   where o.id = p_order
     and o.payment_status <> 'paid'
  returning o.status into v_status;

  if v_status is null then
    return jsonb_build_object('claimed', false);
  end if;
  return jsonb_build_object('claimed', true, 'status', v_status);
end $$;

revoke all on function public.av_claim_order_payment(uuid, text, text) from public;
revoke all on function public.av_claim_order_payment(uuid, text, text) from anon, authenticated;
grant execute on function public.av_claim_order_payment(uuid, text, text) to service_role;

comment on function public.av_claim_order_payment(uuid, text, text) is
  'Réclame atomiquement le traitement d''une commande payée (webhook ou page de confirmation). Le second appelant reçoit claimed=false.';

-- Marque la fin de la livraison : une commande payée dont ce champ est vide est reprise.
alter table public.orders add column if not exists fulfilment_completed_at timestamptz;

create index if not exists orders_fulfilment_pending_idx
  on public.orders (fulfilment_completed_at)
  where payment_status = 'paid' and fulfilment_completed_at is null;

comment on column public.orders.fulfilment_completed_at is
  'Renseigné quand domaine, facture, achat fournisseur et e-mails ont été exécutés (ou déclarés impossibles). Vide sur une commande payée = livraison à reprendre.';

-- ---------------------------------------------------------------------------
-- 3. Publication : mêmes règles pour les produits, les variantes et les paliers
-- ---------------------------------------------------------------------------
drop policy if exists "public reads active variants" on public.product_variants;
create policy "public reads active variants" on public.product_variants
  for select to public
  using (
    active
    and exists (
      select 1 from public.products p
       where p.id = product_variants.product_id
         and p.status = 'published'
         and p.visible
         and not p.b2b_only
         and (p.publish_at is null or p.publish_at <= now())
         and (p.unpublish_at is null or p.unpublish_at > now())
    )
  );

drop policy if exists "public reads price tiers" on public.product_price_tiers;
create policy "public reads price tiers" on public.product_price_tiers
  for select to public
  using (
    exists (
      select 1 from public.products p
       where p.id = product_price_tiers.product_id
         and p.status = 'published'
         and p.visible
         and not p.b2b_only
         and (p.publish_at is null or p.publish_at <= now())
         and (p.unpublish_at is null or p.unpublish_at > now())
    )
  );

-- Le panier applique les mêmes règles que la vitrine : un identifiant de produit connu ne suffit
-- pas à acheter un produit futur, expiré ou réservé aux professionnels.
create or replace function public.av_cart_add(
  p_token uuid,
  p_product_id uuid,
  p_variant_id uuid,
  p_quantity numeric,
  p_customer_input text default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_cart uuid; v_key text; v_ok boolean := false; v_kind text; v_variant uuid; v_input text;
begin
  if p_quantity is null or p_quantity <= 0 or p_quantity > 100000 then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;
  select true, customer_input_kind into v_ok, v_kind
    from public.products p
   where p.id = p_product_id
     and p.status = 'published'
     and p.visible
     and not p.b2b_only
     and (p.publish_at is null or p.publish_at <= now())
     and (p.unpublish_at is null or p.unpublish_at > now());
  if not coalesce(v_ok, false) then
    raise exception 'product_unavailable' using errcode = 'P0002';
  end if;
  if p_variant_id is not null then
    select id into v_variant from public.product_variants
      where id = p_variant_id and product_id = p_product_id and active;
    if v_variant is null then raise exception 'variant_unavailable' using errcode = 'P0002'; end if;
  end if;
  v_input := public.av_normalize_customer_input(v_kind, p_customer_input);
  if v_kind is not null and v_input is null then
    raise exception 'customer_input_required' using errcode = '22023';
  end if;
  v_cart := public.av_cart_id(p_token, true);
  v_key := p_product_id::text || ':' || coalesce(p_variant_id::text, 'base')
    || case when v_input is null then '' else ':' || md5(v_input) end;
  insert into public.cart_items(cart_id, product_id, variant_id, line_key, quantity, customer_input)
    values (v_cart, p_product_id, p_variant_id, v_key, p_quantity, v_input)
    on conflict (cart_id, line_key) do update
      set quantity = least(public.cart_items.quantity + excluded.quantity, 100000), updated_at = now();
  return public.av_cart_json(v_cart);
end $$;

revoke all on function public.av_cart_add(uuid, uuid, uuid, numeric, text) from public;
revoke all on function public.av_cart_add(uuid, uuid, uuid, numeric, text) from anon, authenticated;
grant execute on function public.av_cart_add(uuid, uuid, uuid, numeric, text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Disponibilité : agrégat calculé par une fonction, réservations jamais exposées
-- ---------------------------------------------------------------------------
-- Sous `security_invoker`, la vue ne voyait pas `stock_reservations` (aucune policy de lecture
-- publique) et annonçait zéro réservation. La fonction ci-dessous lit les réservations avec les
-- droits de son propriétaire mais ne renvoie qu'un agrégat, pour les produits réellement publics.
create or replace function public.av_product_availability(p_ids uuid[] default null)
returns table (product_id uuid, inventory_count integer, reserved_quantity numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  select p.id,
         p.inventory_count,
         coalesce(sum(r.quantity) filter (where r.status = 'active' and r.expires_at > now()), 0)::numeric
    from public.products p
    left join public.stock_reservations r on r.product_id = p.id
   where p.status = 'published'
     and p.visible
     and not p.b2b_only
     and (p.publish_at is null or p.publish_at <= now())
     and (p.unpublish_at is null or p.unpublish_at > now())
     and (p_ids is null or p.id = any (p_ids))
   group by p.id, p.inventory_count;
$$;

revoke all on function public.av_product_availability(uuid[]) from public;
revoke all on function public.av_product_availability(uuid[]) from anon, authenticated;
grant execute on function public.av_product_availability(uuid[]) to anon, authenticated, service_role;

comment on function public.av_product_availability(uuid[]) is
  'Stock disponible agrégé des produits publics (inventaire moins réservations actives). Les lignes de réservation ne sortent jamais.';

/* La vue reste pour les lecteurs existants, mais elle délègue à la fonction : une seule règle. */
create or replace view public.product_availability
with (security_invoker = on) as
  select product_id, inventory_count, reserved_quantity
    from public.av_product_availability(null::uuid[]);

grant select on public.product_availability to anon, authenticated, service_role;

-- Les commandes payées avant l'existence de ce champ ont été livrées par l'ancien chemin : on
-- les marque comme livrées plutôt que de les laisser apparaître comme « à reprendre ». Sans ce
-- marquage, la reprise automatique aurait rouvert des commandes anciennes (et pu relancer un
-- achat fournisseur) au premier passage du cron.
update public.orders
   set fulfilment_completed_at = coalesce(updated_at, created_at, now())
 where payment_status = 'paid'
   and fulfilment_completed_at is null;
