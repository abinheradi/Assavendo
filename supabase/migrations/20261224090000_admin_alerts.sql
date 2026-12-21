-- Journal des alertes techniques, affiché dans la console d'administration.
--
-- Jusqu'ici un incident (domaine non enregistré, solde revendeur épuisé, livraison incomplète)
-- n'existait que dans un e-mail. Si la boîte n'était pas configurée, l'information était perdue.
-- Elle est désormais enregistrée ici, avec le détail réel, et lisible dans Admin › Alertes.
--
-- Lecture réservée au service role (l'API admin utilise le client service) : aucune politique
-- RLS n'est créée, donc ni l'anon ni un client connecté ne peut lire ces lignes.

create table if not exists public.admin_alerts (
  id uuid primary key default gen_random_uuid(),
  severity text not null default 'error' check (severity in ('error', 'warning', 'info')),
  kind text not null,
  title text not null,
  body text not null default '',
  fields jsonb not null default '[]'::jsonb,
  action text,
  order_id uuid references public.orders (id) on delete set null,
  email_sent boolean not null default false,
  email_error text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists admin_alerts_created_at_idx on public.admin_alerts (created_at desc);
create index if not exists admin_alerts_unread_idx on public.admin_alerts (created_at desc) where read_at is null;

alter table public.admin_alerts enable row level security;
revoke all on public.admin_alerts from anon, authenticated;
