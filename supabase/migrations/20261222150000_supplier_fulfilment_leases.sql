-- Vérification finale (22 décembre 2026) — statuts fournisseur, verrous de livraison, quotas.
--
-- Trois défauts démontrés :
--   1. `fulfillment_jobs.status` n'autorisait pas `manual_required` ni `placed`, alors que le
--      code écrivait ces statuts : chaque écriture échouait, l'erreur n'était pas lue, et la
--      preuve « déjà traité » n'existait donc jamais. Le contrôle anti-doublon ne reconnaissait
--      pas non plus `pending`, le statut réellement présent après création de la commande ;
--   2. rien ne sérialisait la **livraison** elle-même : le verrou de paiement protégeait la
--      transition « payé », pas l'enregistrement du domaine, l'achat fournisseur ni la facture.
--      Deux appels simultanés (webhook + page de confirmation) pouvaient exécuter les effets
--      externes deux fois ;
--   3. `av_product_availability` exposait `inventory_count` et `reserved_quantity` au public et
--      acceptait `p_ids = null`, donc tout le catalogue en un appel.

-- ---------------------------------------------------------------------------
-- 1. États des commandes fournisseur : un seul vocabulaire
-- ---------------------------------------------------------------------------
-- `pending`      : tâche créée avec la commande, rien n'a été tenté
-- `submitted`    : commande créée chez le fournisseur (référence connue)
-- `manual_required` : un humain doit agir (crédit insuffisant, API absente, référence manquante)
-- `failed`       : échec technique, réessayable
-- `accepted`/`shipped`/`delivered`/`cancelled` : suivi du fournisseur
alter table public.fulfillment_jobs drop constraint if exists fulfillment_jobs_status_check;
alter table public.fulfillment_jobs add constraint fulfillment_jobs_status_check
  check (status = any (array[
    'pending', 'submitted', 'manual_required', 'failed',
    'accepted', 'shipped', 'delivered', 'cancelled'
  ]));

alter table public.fulfillment_jobs
  add column if not exists attempt_owner uuid,
  add column if not exists attempt_expires_at timestamptz,
  add column if not exists attempt_count integer not null default 0,
  add column if not exists last_attempt_at timestamptz;

comment on column public.fulfillment_jobs.attempt_expires_at is
  'Bail de l''exécution en cours. Expiré ou nul, un nouvel appel peut réclamer la tâche.';
comment on column public.fulfillment_jobs.status is
  'pending → submitted (créée chez le fournisseur) | manual_required (humain) | failed (réessayable).';

/**
 * Réclame l'exécution d'une tâche fournisseur, une seule fois à la fois.
 *
 * La ligne est créée si elle n'existe pas (même clé que `markOrderPaid` : order_id + supplier_id),
 * puis réclamée par un bail. Un statut `manual_required` ou déjà `submitted` n'est jamais repris :
 * une commande passée ne se repasse pas, et un humain doit d'abord décider.
 */
create or replace function public.av_claim_supplier_job(
  p_order uuid,
  p_supplier uuid,
  p_lease_seconds integer default 300
)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := gen_random_uuid();
  v_job public.fulfillment_jobs;
begin
  if p_order is null or p_supplier is null then
    return jsonb_build_object('claimed', false, 'reason', 'missing_key');
  end if;

  insert into public.fulfillment_jobs (order_id, supplier_id, status, items_snapshot)
  values (p_order, p_supplier, 'pending', '[]'::jsonb)
  on conflict (order_id, supplier_id) do nothing;

  update public.fulfillment_jobs j
     set attempt_owner = v_owner,
         last_attempt_at = now(),
         attempt_expires_at = now() + make_interval(secs => greatest(p_lease_seconds, 60)),
         attempt_count = j.attempt_count + 1
   where j.order_id = p_order
     and j.supplier_id = p_supplier
     and j.status in ('pending', 'failed')
     and (j.attempt_expires_at is null or j.attempt_expires_at < now())
  returning * into v_job;

  if v_job.id is null then
    select * into v_job from public.fulfillment_jobs
     where order_id = p_order and supplier_id = p_supplier;
    return jsonb_build_object(
      'claimed', false,
      'reason', coalesce(v_job.status, 'unknown'),
      'attempts', coalesce(v_job.attempt_count, 0)
    );
  end if;

  return jsonb_build_object(
    'claimed', true,
    'job_id', v_job.id,
    'owner', v_owner,
    'attempts', v_job.attempt_count
  );
end $$;

revoke all on function public.av_claim_supplier_job(uuid, uuid, integer) from public;
revoke all on function public.av_claim_supplier_job(uuid, uuid, integer) from anon, authenticated;
grant execute on function public.av_claim_supplier_job(uuid, uuid, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Bail de livraison par commande
-- ---------------------------------------------------------------------------
-- Le verrou de paiement dit « qui a le droit de traiter la commande ». Ce bail dit « qui a le
-- droit d'exécuter les effets externes maintenant » : un seul chemin à la fois, avec une durée
-- de vie, pour qu'une exécution morte ne bloque rien définitivement.
alter table public.orders
  add column if not exists fulfilment_lease_until timestamptz,
  add column if not exists fulfilment_lease_owner uuid;

create or replace function public.av_claim_order_fulfilment(p_order uuid, p_lease_seconds integer default 300)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := gen_random_uuid();
  v_until timestamptz;
begin
  update public.orders o
     set fulfilment_lease_owner = v_owner,
         fulfilment_lease_until = now() + make_interval(secs => greatest(p_lease_seconds, 60))
   where o.id = p_order
     and o.payment_status = 'paid'
     and (o.fulfilment_lease_until is null or o.fulfilment_lease_until < now())
  returning o.fulfilment_lease_until into v_until;

  if v_until is null then
    return jsonb_build_object('claimed', false);
  end if;
  return jsonb_build_object('claimed', true, 'owner', v_owner, 'until', v_until);
end $$;

create or replace function public.av_release_order_fulfilment(p_order uuid, p_owner uuid)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.orders
     set fulfilment_lease_until = null,
         fulfilment_lease_owner = null
   where id = p_order
     and (p_owner is null or fulfilment_lease_owner = p_owner);
$$;

revoke all on function public.av_claim_order_fulfilment(uuid, integer) from public;
revoke all on function public.av_claim_order_fulfilment(uuid, integer) from anon, authenticated;
grant execute on function public.av_claim_order_fulfilment(uuid, integer) to service_role;

revoke all on function public.av_release_order_fulfilment(uuid, uuid) from public;
revoke all on function public.av_release_order_fulfilment(uuid, uuid) from anon, authenticated;
grant execute on function public.av_release_order_fulfilment(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Inscription de domaine : état intermédiaire exclusif
-- ---------------------------------------------------------------------------
alter table public.domain_registrations drop constraint if exists domain_registrations_state_check;
alter table public.domain_registrations add constraint domain_registrations_state_check
  check (state = any (array['pending', 'registering', 'registered', 'failed', 'test']));

comment on column public.domain_registrations.state is
  'pending → registering (une seule demande en vol) → registered | failed. `registering` expiré est reprenable.';

-- ---------------------------------------------------------------------------
-- 4. Disponibilité : la quantité commerciale, rien d'autre
-- ---------------------------------------------------------------------------
-- Un visiteur n'a pas besoin de connaître le stock interne ni le nombre de réservations en
-- cours : seulement ce qu'il peut acheter. Le nombre d'identifiants est plafonné pour qu'un seul
-- appel ne puisse pas aspirer tout le catalogue.
drop view if exists public.product_availability;

drop function if exists public.av_product_availability(uuid[]);

create function public.av_product_availability(p_ids uuid[])
returns table (product_id uuid, available_quantity integer)
language sql stable security definer set search_path = public, pg_temp as $$
  select p.id,
         case
           when p.inventory_count is null then null
           else greatest(
             p.inventory_count - coalesce(
               sum(r.quantity) filter (where r.status = 'active' and r.expires_at > now()),
               0
             )::integer,
             0
           )
         end as available_quantity
    from public.products p
    left join public.stock_reservations r on r.product_id = p.id
   where p.status = 'published'
     and p.visible
     and not p.b2b_only
     and (p.publish_at is null or p.publish_at <= now())
     and (p.unpublish_at is null or p.unpublish_at > now())
     and p_ids is not null
     and p.id = any (p_ids[1:200])
   group by p.id, p.inventory_count;
$$;

revoke all on function public.av_product_availability(uuid[]) from public;
revoke all on function public.av_product_availability(uuid[]) from anon, authenticated;
grant execute on function public.av_product_availability(uuid[]) to anon, authenticated, service_role;

comment on function public.av_product_availability(uuid[]) is
  'Quantité achetable par produit public (inventaire moins réservations actives). Aucun stock interne, aucune ligne de réservation, 200 identifiants au plus.';

-- ---------------------------------------------------------------------------
-- 5. Quota au point d'entrée du panier
-- ---------------------------------------------------------------------------
-- Toutes les RPC du panier résolvent le panier par `av_cart_id` : c'est le point d'entrée
-- commun, donc le bon endroit pour un plafond. 300 opérations par minute et par panier : très
-- au-dessus d'un usage humain, très en dessous d'un script.
create or replace function public.av_cart_id(p_token uuid, p_create boolean default true)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_id uuid; v_allowed boolean;
begin
  if p_token is not null then
    select allowed into v_allowed
      from public.av_rate_limit_hit('cart:' || p_token::text, 60000, 300);
    if not coalesce(v_allowed, true) then
      raise exception 'rate_limited' using errcode = 'P0001';
    end if;
  end if;

  if v_uid is not null then
    select id into v_id from public.carts where user_id = v_uid and status = 'active' limit 1;
    if v_id is null and p_create then
      begin
        insert into public.carts(user_id) values (v_uid) returning id into v_id;
      exception when unique_violation then
        select id into v_id from public.carts where user_id = v_uid and status = 'active' limit 1;
      end;
    end if;
  else
    if p_token is null then raise exception 'guest_token_required' using errcode = '22023'; end if;
    select id into v_id from public.carts where guest_token = p_token and status = 'active' limit 1;
    if v_id is null and p_create then
      begin
        insert into public.carts(guest_token) values (p_token) returning id into v_id;
      exception when unique_violation then
        select id into v_id from public.carts where guest_token = p_token and status = 'active' limit 1;
      end;
    end if;
  end if;
  return v_id;
end $$;

revoke all on function public.av_cart_id(uuid, boolean) from public;
revoke all on function public.av_cart_id(uuid, boolean) from anon, authenticated;
grant execute on function public.av_cart_id(uuid, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 6. Clés étrangères sans index (les 12 qui coûtent réellement)
-- ---------------------------------------------------------------------------
-- Seules les colonnes filtrées ou parcourues en grand volume sont indexées. Ajouter un index sur
-- une colonne jamais interrogée coûte de l'écriture et ne sert à rien.
create index if not exists orders_customer_id_idx on public.orders (customer_id);
create index if not exists order_items_product_id_idx on public.order_items (product_id);
create index if not exists stripe_events_order_id_idx on public.stripe_events (order_id);
create index if not exists price_quotes_cart_id_idx on public.price_quotes (cart_id);
create index if not exists coupon_redemptions_order_id_idx on public.coupon_redemptions (order_id);
create index if not exists coupon_redemptions_customer_id_idx on public.coupon_redemptions (customer_id);
create index if not exists download_events_grant_id_idx on public.download_events (grant_id);
create index if not exists admin_alerts_order_id_idx on public.admin_alerts (order_id);
create index if not exists billing_accounts_customer_id_idx on public.billing_accounts (customer_id);
create index if not exists fulfillment_jobs_supplier_id_idx on public.fulfillment_jobs (supplier_id);
create index if not exists license_keys_assigned_order_id_idx on public.license_keys (assigned_order_id);
create index if not exists domain_registrations_order_item_id_idx on public.domain_registrations (order_item_id);
