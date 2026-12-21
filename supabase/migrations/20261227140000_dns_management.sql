-- Gestion DNS par le client : zone déléguée au fournisseur DNS + enregistrements.
--
-- Jusqu'ici le client pouvait changer ses serveurs de noms, rien de plus : créer un
-- enregistrement A, un MX ou un TXT de vérification passait par l'exploitant. Ces deux tables
-- portent désormais l'état réel de ce que le client a demandé et de ce que le fournisseur a
-- accepté, pour que l'écran montre le vrai et non l'intention.

create table if not exists public.domain_dns_zones (
  domain_name text primary key,
  provider text not null,
  provider_zone_id text not null,
  /** Serveurs de noms annoncés par le fournisseur pour cette zone. */
  nameservers text[] not null default '{}',
  /** pending = zone créée mais serveurs de noms pas encore basculés ; active = déléguée. */
  status text not null default 'pending',
  activated_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint domain_dns_zones_status_check check (status in ('pending', 'active', 'error'))
);

create table if not exists public.domain_dns_records (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.domain_registrations(id) on delete cascade,
  domain_name text not null,
  record_type text not null,
  /** '@' pour la racine, sinon le sous-domaine seul (www, mail, _dmarc…). */
  host text not null default '@',
  content text not null,
  ttl integer not null default 3600,
  /** Uniquement pour MX et SRV. */
  priority integer,
  /** pending = à appliquer (fournisseur absent ou en échec), active = posé, error = refusé. */
  status text not null default 'pending',
  provider text,
  provider_record_id text,
  error_message text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint domain_dns_records_type_check check (record_type in ('A', 'AAAA', 'CNAME', 'MX', 'TXT', 'CAA')),
  constraint domain_dns_records_status_check check (status in ('pending', 'active', 'error', 'deleted')),
  constraint domain_dns_records_ttl_check check (ttl between 60 and 86400),
  constraint domain_dns_records_priority_check check (priority is null or priority between 0 and 65535)
);

-- Un même enregistrement ne doit pas être créé deux fois (double clic, rejeu de requête).
create unique index if not exists domain_dns_records_unique_live
  on public.domain_dns_records (registration_id, record_type, host, content)
  where status <> 'deleted';

create index if not exists domain_dns_records_registration_idx
  on public.domain_dns_records (registration_id, created_at desc);

alter table public.domain_dns_zones enable row level security;
alter table public.domain_dns_records enable row level security;
-- Aucune policy : lecture et écriture passent par les routes serveur, avec la clé de service.
-- Les tables ne sont donc pas joignables en direct par un client, même authentifié.

insert into public.store_settings (key, value)
values ('dns_provider', '"none"'::jsonb)
on conflict (key) do nothing;

comment on table public.domain_dns_records is
  'Enregistrements DNS demandés par le client. status = pending tant que le fournisseur DNS ne les a pas acceptés ; l''écran client relit l''état réel, il ne suppose jamais le succès.';
