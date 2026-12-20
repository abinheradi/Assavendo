-- Inscriptions de noms de domaine chez DomainNameAPI.
--
-- Une commande peut contenir plusieurs domaines : une ligne par domaine, rattachée à la
-- ligne de commande qui l'a vendue. La table garde ce que DNA répond, parce qu'une
-- inscription acceptée n'est pas une inscription terminée (`Active`, `WaitingForDocument`,
-- `WaitingForRegistration`…) et parce qu'un domaine payé doit rester traçable même si
-- l'appel a échoué : on écrit donc aussi les erreurs.

create table if not exists public.domain_registrations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete set null,
  order_item_id uuid references public.order_items(id) on delete set null,
  domain_name text not null,
  tld text,
  period int not null default 1 check (period between 1 and 10),
  /* pending : tentative en cours · registered : DNA a accepté · failed : refusé.
     `dna_status` porte le statut DNA tel quel (Active, WaitingForDocument, …). */
  state text not null default 'pending' check (state in ('pending', 'registered', 'failed')),
  dna_status text,
  dna_status_reason text,
  dna_domain_id text,
  expires_at timestamptz,
  registrant jsonb not null default '{}'::jsonb,
  nameservers text[] not null default '{}'::text[],
  correlation_id text,
  error_code text,
  error_message text,
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists domain_registrations_domain_uidx on public.domain_registrations (lower(domain_name));
create index if not exists domain_registrations_order_idx on public.domain_registrations (order_id);
create index if not exists domain_registrations_expiry_idx on public.domain_registrations (expires_at);

alter table public.domain_registrations enable row level security;

drop policy if exists "admins manage domain registrations" on public.domain_registrations;
create policy "admins manage domain registrations" on public.domain_registrations
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

comment on table public.domain_registrations is
  'Domaines vendus et leur inscription chez DomainNameAPI (statut, expiration, contacts envoyés).';
comment on column public.domain_registrations.registrant is
  'Contact expédié à DNA (billing_address au moment de la commande). Jamais affiché au client.';
