-- Le suivi public ignorait l'état des domaines.
--
-- `av_lookup_order` (page `/track`, accessible sans compte) ne rendait que la commande, les
-- articles et le journal. Un client qui avait payé un domaine dont l'inscription avait échoué
-- ne voyait donc rien : le bouton « Résoudre » n'existe que sur la page de commande, derrière
-- un lien de session Stripe. Il faut que le suivi dise la vérité, avec un chemin de sortie.
--
-- On ajoute `domains` : nom, état, et si l'incident est résoluble. Aucun message du registraire
-- n'est exposé — seulement un état.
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
    'domains', coalesce((
      select jsonb_agg(jsonb_build_object(
        'domain', d.domain_name,
        'state', d.state,
        'expires_at', d.expires_at,
        'resolvable', d.state = 'failed'
      ) order by d.domain_name)
      from public.domain_registrations d where d.order_id = o.id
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
