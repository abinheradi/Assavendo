-- Durcissement issu de l'audit du 2026-12-21.
--
-- Trois sujets, tous invisibles à l'écran mais mesurables :
--   1. index manquants sur les chemins de lecture les plus fréquents (suivi de commande,
--      tableau de bord, relances de renouvellement, webhook Stripe) ;
--   2. policies trop larges sur `billing_accounts` et `payment_methods` : elles visaient le
--      rôle `public` et s'appuyaient sur l'e-mail du JWT ;
--   3. `av_lookup_order` exposait le champ `message` des événements — messages internes et
--      retours de registraire compris. La fonction est réécrite pour ne rendre que des types
--      publics, sans texte libre (voir aussi lib/orders/labels.ts côté site).

-- 1. Index -------------------------------------------------------------------------------

-- Le suivi client cherche par numéro + e-mail, toujours en minuscules.
create index if not exists orders_customer_email_lower_idx on public.orders (lower(customer_email));
-- Listes admin et portail client : tri par date décroissante.
create index if not exists orders_created_at_desc_idx on public.orders (created_at desc);
create index if not exists orders_status_idx on public.orders (status);
create index if not exists orders_payment_status_idx on public.orders (payment_status);
-- Journal d'une commande : le filtre est `order_id`, le tri `created_at`.
create index if not exists order_events_order_id_created_at_idx on public.order_events (order_id, created_at desc);
-- Purge et supervision du webhook.
create index if not exists stripe_events_received_at_idx on public.stripe_events (received_at desc);
-- Relances de renouvellement : balayage quotidien par échéance.
create index if not exists domain_registrations_renewal_idx on public.domain_registrations (expires_at);
create index if not exists domain_registrations_state_idx on public.domain_registrations (state);
-- Abonnements Stripe : retrouver un client par e-mail ou par customer.
create index if not exists billing_accounts_email_lower_idx on public.billing_accounts (lower(email));
create index if not exists payment_methods_stripe_id_idx on public.payment_methods (stripe_payment_method_id);
create index if not exists payment_methods_billing_account_idx on public.payment_methods (billing_account_id);

-- 2. Policies ---------------------------------------------------------------------------

-- Les deux policies visaient le rôle `public`, donc les requêtes anonymes : une session sans
-- JWT pouvait tenter l'accès par e-mail. On les restreint au rôle `authenticated` et on exige
-- un utilisateur identifié. Le repli par e-mail est conservé — les comptes de facturation créés
-- au paiement n'ont pas encore de `customer_id` — mais il ne s'applique plus qu'à une session
-- authentifiée, avec l'e-mail vérifié du JWT.
drop policy if exists "customers read their billing account" on public.billing_accounts;
create policy "customers read their billing account" on public.billing_accounts
  for select to authenticated
  using (
    auth.uid() is not null
    and (
      customer_id = auth.uid()
      or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    )
  );

drop policy if exists "customers read their payment methods" on public.payment_methods;
create policy "customers read their payment methods" on public.payment_methods
  for select to authenticated
  using (
    auth.uid() is not null
    and exists (
      select 1 from public.billing_accounts b
      where b.id = payment_methods.billing_account_id
        and (
          b.customer_id = auth.uid()
          or lower(b.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
        )
    )
  );

-- 3. RPC de suivi ------------------------------------------------------------------------

create or replace function public.av_lookup_order(p_number text, p_email text)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  select jsonb_build_object(
    'order', jsonb_build_object(
      'id', o.id,
      'order_number', o.order_number,
      'status', o.status,
      'payment_status', o.payment_status,
      'fulfillment_status', o.fulfillment_status,
      'currency', coalesce(o.display_currency, o.base_currency),
      'subtotal_minor', coalesce(o.display_total_minor, o.total_minor),
      'total_minor', coalesce(o.display_total_minor, o.total_minor),
      'created_at', o.created_at,
      'shipping_country', o.shipping_country
    ),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'title', i.title_snapshot,
        'quantity', i.quantity,
        'total_minor', i.line_total_minor,
        'type', i.product_type
      ))
      from public.order_items i where i.order_id = o.id
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('type', e.type, 'created_at', e.created_at) order by e.created_at)
      from public.order_events e
      where e.order_id = o.id
        and e.type in (
          'created', 'checkout_consent', 'paid', 'payment_received', 'email_sent', 'email_skipped',
          'domain_registered', 'domain_registration_pending', 'domain_registration_failed',
          'customer_resolution_requested', 'refunded', 'cancelled', 'shipped', 'delivered'
        )
    ), '[]'::jsonb),
    'shipments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'status', f.status, 'tracking_number', f.tracking_number, 'tracking_url', f.tracking_url
      )) from public.fulfillment_jobs f where f.order_id = o.id
    ), '[]'::jsonb),
    'downloads', coalesce((
      select jsonb_agg(jsonb_build_object('token', g.token, 'title', g.title, 'expires_at', g.expires_at))
      from public.download_grants g
      where g.order_id = o.id and g.revoked_at is null
    ), '[]'::jsonb)
  )
  from public.orders o
  where o.order_number is not null
    and upper(o.order_number) = upper(btrim(coalesce(p_number, '')))
    and o.customer_email is not null
    and lower(o.customer_email) = lower(btrim(coalesce(p_email, '')))
  limit 1;
$function$;
