-- Journal des messages de renouvellement, et trace des factures.
--
-- Chaque message envoyé au client (rappel avant échéance, reçu de renouvellement, échec de
-- paiement) est inscrit ici avant d'être envoyé, et une seule fois par domaine, par échéance et
-- par type. Un cron qui tourne deux fois dans la journée ne peut donc pas envoyer deux rappels.

create table if not exists public.domain_notices (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.domain_registrations(id) on delete cascade,
  domain_name text not null,
  term_end date not null,
  /* reminder_30 / reminder_7 : avant échéance · renewed : reçu · payment_failed : carte refusée
     expired : échéance passée sans renouvellement · manual_action : à traiter par la boutique */
  kind text not null check (kind in ('reminder_30', 'reminder_7', 'renewed', 'payment_failed', 'expired', 'manual_action')),
  channel text not null default 'email',
  status text not null default 'sent' check (status in ('sent', 'skipped', 'failed')),
  detail text,
  sent_at timestamptz not null default now(),
  unique (registration_id, term_end, kind, channel)
);

create index if not exists domain_notices_domain_idx on public.domain_notices (domain_name);

alter table public.domain_notices enable row level security;

drop policy if exists "admins read domain notices" on public.domain_notices;
create policy "admins read domain notices" on public.domain_notices
  for select to authenticated using (public.is_admin());

-- La facture du renouvellement : Stripe émet le document (PDF + page hébergée), on n'en garde
-- que les liens. Le montant est déjà encaissé par le débit hors session.
alter table public.domain_renewals
  add column if not exists invoice_id text,
  add column if not exists invoice_pdf_url text,
  add column if not exists invoice_hosted_url text,
  add column if not exists receipt_sent_at timestamptz;

comment on column public.domain_renewals.invoice_pdf_url is
  'Facture du renouvellement émise par Stripe (document PDF). Le paiement reste le PaymentIntent enregistré à côté.';
