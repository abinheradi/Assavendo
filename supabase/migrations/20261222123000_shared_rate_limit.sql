-- Audit du 22 décembre 2026 — limite de débit partagée sans dépendance externe.
--
-- En production, `limitRequest` ne comptait que dans la mémoire de l'instance Vercel : la même
-- adresse obtenait N appels par instance, et le compteur repartait à zéro à chaque démarrage à
-- froid. Upstash n'est pas configuré ; la base est déjà là et répond en quelques millisecondes.
-- Ce compteur devient le mode partagé par défaut, Upstash restant prioritaire s'il est un jour
-- configuré.

create table if not exists public.rate_limit_counters (
  key text primary key,
  window_start timestamptz not null default now(),
  hits integer not null default 0
);

alter table public.rate_limit_counters enable row level security;
revoke all on public.rate_limit_counters from anon, authenticated;
revoke all on public.rate_limit_counters from public;

comment on table public.rate_limit_counters is
  'Compteurs de limitation de débit, une ligne par clé (portée + adresse). Écrits uniquement par av_rate_limit_hit.';

create or replace function public.av_rate_limit_hit(
  p_key text,
  p_window_ms integer,
  p_max integer
)
returns table (allowed boolean, hits integer, retry_after_seconds integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_window interval := make_interval(secs => greatest(p_window_ms, 1000)::double precision / 1000);
  v_row public.rate_limit_counters;
begin
  if p_key is null or length(p_key) = 0 or length(p_key) > 300 then
    raise exception 'invalid rate-limit key';
  end if;

  insert into public.rate_limit_counters (key, window_start, hits)
  values (p_key, v_now, 1)
  on conflict (key) do update
     set hits = case
                  when public.rate_limit_counters.window_start + v_window <= v_now then 1
                  else public.rate_limit_counters.hits + 1
                end,
         window_start = case
                          when public.rate_limit_counters.window_start + v_window <= v_now then v_now
                          else public.rate_limit_counters.window_start
                        end
  returning * into v_row;

  /* Ménage opportuniste : une clé périmée depuis une heure ne protège plus personne. */
  if random() < 0.01 then
    delete from public.rate_limit_counters where window_start < v_now - interval '1 hour';
  end if;

  return query
    select v_row.hits <= p_max,
           v_row.hits,
           greatest(1, ceil(extract(epoch from (v_row.window_start + v_window - v_now)))::integer);
end;
$$;

revoke all on function public.av_rate_limit_hit(text, integer, integer) from public;
revoke all on function public.av_rate_limit_hit(text, integer, integer) from anon, authenticated;
grant execute on function public.av_rate_limit_hit(text, integer, integer) to service_role;

comment on function public.av_rate_limit_hit(text, integer, integer) is
  'Compteur de débit atomique et partagé entre instances. Serveur uniquement.';
