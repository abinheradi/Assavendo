-- Seconde passe d'audit (22 décembre 2026) — recommandations Supabase : search_path, surface
-- publique d'`is_admin`, index dupliqués et policies qui réévaluent `auth.uid()` par ligne.
--
-- Aucun changement de comportement visible : mêmes règles d'accès, même résultat, moins de travail
-- par ligne et moins de surface exposée.

-- ---------------------------------------------------------------------------
-- 1. search_path fixe sur les fonctions signalées
-- ---------------------------------------------------------------------------
-- Une fonction sans search_path hérite de celui de l'appelant : un schéma placé devant `public`
-- peut détourner un nom d'opérateur ou de fonction. Le chemin est figé.
alter function public.av_normalize_customer_input(text, text) set search_path = public, pg_temp;
alter function public.touch_updated_at() set search_path = public, pg_temp;

-- ---------------------------------------------------------------------------
-- 2. is_admin() n'est plus exécutable sans être connecté
-- ---------------------------------------------------------------------------
-- Elle ne renvoie qu'un booléen et ne confère aucun droit, mais elle n'a aucune raison d'être
-- appelable par un visiteur. Les policies d'administration s'appliquent au rôle `authenticated` :
-- cette révocation ne les concerne pas.
revoke all on function public.is_admin() from public;
revoke all on function public.is_admin() from anon;
grant execute on function public.is_admin() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Index dupliqués (paires strictement identiques, l'un étant unique)
-- ---------------------------------------------------------------------------
drop index if exists public.billing_accounts_email_lower_idx;
drop index if exists public.domain_registrations_expiry_idx;
drop index if exists public.domain_registrations_order_id_idx;
drop index if exists public.payment_methods_account_idx;
drop index if exists public.payment_methods_customer_idx;

-- ---------------------------------------------------------------------------
-- 4. Policies : `auth.uid()` évalué une fois par requête, pas une fois par ligne
-- ---------------------------------------------------------------------------
-- `(select auth.uid())` est calculé une seule fois (InitPlan) au lieu d'être réévalué pour chaque
-- ligne candidate. Les règles sont identiques, mot pour mot.

alter policy "customers manage own addresses" on public.addresses
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

alter policy "customers manage own carts" on public.carts
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

alter policy "customers manage own cart items" on public.cart_items
  using (exists (select 1 from public.carts c where c.id = cart_items.cart_id and c.user_id = (select auth.uid())))
  with check (exists (select 1 from public.carts c where c.id = cart_items.cart_id and c.user_id = (select auth.uid())));

alter policy "customers read own download grants" on public.download_grants
  using (user_id = (select auth.uid()));

alter policy "customers read own order events" on public.order_events
  using (exists (select 1 from public.orders o where o.id = order_events.order_id and o.customer_id = (select auth.uid())));

alter policy "customers read own order items" on public.order_items
  using (exists (select 1 from public.orders o where o.id = order_items.order_id and o.customer_id = (select auth.uid())));

alter policy "customers read own orders" on public.orders
  using ((select auth.uid()) = customer_id);

alter policy "customers read own quotes" on public.price_quotes
  using (user_id = (select auth.uid()));

alter policy "customers read own profile" on public.profiles
  using ((select auth.uid()) = id);

alter policy "customers update own profile" on public.profiles
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id and role = 'customer'::public.account_role);

alter policy "customers read their billing account" on public.billing_accounts
  using (
    (select auth.uid()) is not null
    and (
      customer_id = (select auth.uid())
      or lower(email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
    )
  );

alter policy "customers read their payment methods" on public.payment_methods
  using (
    (select auth.uid()) is not null
    and exists (
      select 1 from public.billing_accounts b
       where b.id = payment_methods.billing_account_id
         and (
           b.customer_id = (select auth.uid())
           or lower(b.email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
         )
    )
  );
