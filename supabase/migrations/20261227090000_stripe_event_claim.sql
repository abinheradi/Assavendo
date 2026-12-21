-- Webhook Stripe : réclamation atomique de l'événement.
--
-- La déduplication se faisait *à la fin* du traitement : deux livraisons simultanées du même
-- événement passaient toutes les deux le test, puis faisaient le travail deux fois. L'idempotence
-- de `markOrderPaid` amortissait le risque, mais deux appels au registraire pouvaient partir en
-- parallèle pour le même domaine.
--
-- La réclamation se fait maintenant **avant** le traitement : l'insertion dans `stripe_events`
-- est la serrure. Si la ligne existe déjà, l'événement est un doublon. Si le traitement échoue,
-- le code supprime la réclamation pour que la nouvelle tentative de Stripe soit bien traitée —
-- ce qui évite le piège classique du « verrou qui perd l'événement ».
create or replace function public.av_claim_stripe_event(
  p_event_id text,
  p_event_type text,
  p_order_id uuid default null
)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  claimed boolean;
begin
  if p_event_id is null or length(p_event_id) = 0 then
    return false;
  end if;
  insert into public.stripe_events (id, event_type, order_id)
  values (p_event_id, coalesce(p_event_type, 'unknown'), p_order_id)
  on conflict (id) do nothing
  returning true into claimed;
  return coalesce(claimed, false);
end;
$function$;

-- Libération de la réclamation quand le traitement a échoué (Stripe doit pouvoir réessayer).
create or replace function public.av_release_stripe_event(p_event_id text)
returns void
language sql
security definer
set search_path to 'public'
as $function$
  delete from public.stripe_events where id = p_event_id;
$function$;

revoke all on function public.av_claim_stripe_event(text, text, uuid) from public;
revoke all on function public.av_release_stripe_event(text) from public;
grant execute on function public.av_claim_stripe_event(text, text, uuid) to service_role;
grant execute on function public.av_release_stripe_event(text) to service_role;
