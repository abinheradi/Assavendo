-- A click that ends in a failed browser download must not cost the buyer a download.
--
-- Mobile Firefox, in particular, sometimes aborts the transfer after the redirect to the signed
-- storage URL. The grant was already counted, so the buyer paid with one of their five attempts
-- for nothing. A retry inside the 90-second window now reuses the same count; the attempt is
-- still journaled in download_events, and every rule (revocation, expiry, quota, active file) is
-- still checked before anything is served.
create or replace function public.av_consume_download(p_token uuid, p_ip_hash text default null, p_user_agent text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  g public.download_grants%rowtype;
  f public.product_files%rowtype;
  counts boolean;
begin
  select * into g from public.download_grants where token = p_token for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if g.revoked_at is not null then return jsonb_build_object('ok', false, 'reason', 'revoked'); end if;
  if g.expires_at is not null and g.expires_at <= now() then return jsonb_build_object('ok', false, 'reason', 'expired'); end if;
  if g.max_downloads is not null and g.download_count >= g.max_downloads then return jsonb_build_object('ok', false, 'reason', 'limit_reached'); end if;
  select * into f from public.product_files where id = g.file_id;
  if not found or not f.active then return jsonb_build_object('ok', false, 'reason', 'file_unavailable'); end if;

  counts := g.last_download_at is null or g.last_download_at < now() - interval '90 seconds';

  update public.download_grants
    set download_count = download_count + case when counts then 1 else 0 end,
        last_download_at = now()
    where id = g.id;

  insert into public.download_events(grant_id, ip_hash, user_agent) values (g.id, p_ip_hash, left(p_user_agent, 300));
  return jsonb_build_object('ok', true, 'bucket', f.storage_bucket, 'path', f.storage_path, 'title', g.title, 'version', f.version, 'counted', counts);
end $function$;
