-- Facturation du renouvellement des domaines.
--
-- Le client autorise, à l'achat, le débit de sa carte pour le renouvellement de son domaine
-- (mandat enregistré avec la date et la version du texte accepté). Le moyen de paiement est
-- conservé chez Stripe ; on ne garde ici que son identifiant et de quoi l'afficher (marque,
-- quatre derniers chiffres, expiration). Aucun numéro de carte ne touche la base.
--
-- `domain_renewals` est le journal des tentatives : une ligne par domaine et par échéance.
-- La contrainte d'unicité (registration_id, term_end) est ce qui empêche de débiter deux fois
-- pour la même année, même si deux exécutions se chevauchent.

create table if not exists public.billing_accounts (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references auth.users(id) on delete set null,
  email text not null,
  stripe_customer_id text not null unique,
  /* Mandat de renouvellement : présent = le client a accepté le débit hors session. */
  renewal_consent_at timestamptz,
  renewal_consent_version text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists billing_accounts_email_uidx on public.billing_accounts (lower(email));

create table if not exists public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  billing_account_id uuid not null references public.billing_accounts(id) on delete cascade,
  stripe_payment_method_id text not null unique,
  brand text,
  last4 text,
  exp_month int,
  exp_year int,
  is_default boolean not null default true,
  detached_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists payment_methods_account_idx on public.payment_methods (billing_account_id);

create table if not exists public.domain_renewals (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.domain_registrations(id) on delete cascade,
  domain_name text not null,
  /* Date d'expiration visée : la clé de l'année renouvelée. */
  term_end date not null,
  amount_minor int,
  currency char(3) not null default 'USD',
  /* scheduled : à tenter · charging : débit en cours · paid : carte débitée et domaine renouvelé
     failed : refus ou erreur, à retenter · skipped : rien à faire (mode manuel, pas de carte)
     manual : renouvellement fait hors de ce circuit. */
  status text not null default 'scheduled'
    check (status in ('scheduled', 'charging', 'paid', 'failed', 'skipped', 'manual')),
  attempt int not null default 1,
  stripe_payment_intent_id text unique,
  gateway_status text,
  error_code text,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (registration_id, term_end)
);

create index if not exists domain_renewals_domain_idx on public.domain_renewals (domain_name);
create index if not exists domain_renewals_status_idx on public.domain_renewals (status);

alter table public.billing_accounts enable row level security;
alter table public.payment_methods enable row level security;
alter table public.domain_renewals enable row level security;

/* Le client lit son compte de facturation et sa carte ; personne d'autre. */
drop policy if exists "customers read their billing account" on public.billing_accounts;
create policy "customers read their billing account" on public.billing_accounts
  for select using (
    customer_id = auth.uid()
    or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

drop policy if exists "customers read their payment methods" on public.payment_methods;
create policy "customers read their payment methods" on public.payment_methods
  for select using (
    exists (
      select 1 from public.billing_accounts b
      where b.id = billing_account_id
        and (b.customer_id = auth.uid() or lower(b.email) = lower(coalesce(auth.jwt() ->> 'email', '')))
    )
  );

drop policy if exists "admins manage billing accounts" on public.billing_accounts;
create policy "admins manage billing accounts" on public.billing_accounts
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admins manage payment methods" on public.payment_methods;
create policy "admins manage payment methods" on public.payment_methods
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admins read domain renewals" on public.domain_renewals;
create policy "admins read domain renewals" on public.domain_renewals
  for select to authenticated using (public.is_admin());
