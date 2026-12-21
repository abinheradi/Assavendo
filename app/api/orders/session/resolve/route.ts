import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { createAdminClient } from '../../../../../lib/supabase/admin';
import { alertAdmin } from '../../../../../lib/notify/alerts';
import { limitRequest } from '../../../../../lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * « Résoudre ce problème » côté client.
 *
 * Le client ne peut pas réparer un incident d'infrastructure — mais il doit pouvoir agir plutôt
 * que subir. Ce point d'entrée enregistre sa demande, prévient l'exploitant immédiatement avec le
 * détail technique réel, et ne renvoie au client qu'une confirmation neutre.
 *
 * L'identifiant de session Stripe sert de capacité : il est impossible à deviner et prouve que
 * l'appelant a bien payé cette commande.
 */
export async function POST(request: NextRequest) {
  /* Le clic « Résoudre » envoie un e-mail : il ne doit pas devenir une machine à spam. */
  const limited = await limitRequest(request, 'order-resolve', { max: 6, windowMs: 15 * 60 * 1000 },
    { fr: 'Trop de demandes. Réessayez dans quelques minutes.', en: 'Too many requests. Try again in a few minutes.' });
  if (limited) return limited;

  let body: { session_id?: string } = {};
  try {
    body = (await request.json()) as { session_id?: string };
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  const sessionId = String(body.session_id ?? '');
  if (!/^cs_(test|live)_[A-Za-z0-9_]+$/.test(sessionId)) {
    return NextResponse.json({ error: 'Invalid session.' }, { status: 400 });
  }
  const secret = process.env.STRIPE_SECRET_KEY;
  if (!secret) return NextResponse.json({ error: 'Unavailable.' }, { status: 503 });

  try {
    const stripe = new Stripe(secret, { timeout: 15_000, maxNetworkRetries: 1 });
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const sb = createAdminClient();
    const orderId = typeof session.metadata?.order_id === 'string' ? session.metadata.order_id : null;
    const { data: order } = orderId
      ? await sb.from('orders').select('id, order_number, customer_email, payment_status').eq('id', orderId).maybeSingle()
      : await sb.from('orders').select('id, order_number, customer_email, payment_status').eq('stripe_session_id', sessionId).maybeSingle();
    if (!order || order.payment_status !== 'paid') {
      return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
    }

    const { data: registrations } = await sb
      .from('domain_registrations')
      .select('domain_name, state, error_code, error_message, correlation_id')
      .eq('order_id', order.id);
    const failed = (registrations ?? []).filter((r) => r.state === 'failed');

    /* Anti-doublon : un client impatient clique trois fois. Une seule alerte par quart d'heure. */
    const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { data: recent } = await sb
      .from('order_events')
      .select('id')
      .eq('order_id', order.id)
      .eq('type', 'customer_resolution_requested')
      .gte('created_at', since)
      .limit(1);
    if (recent && recent.length > 0) {
      return NextResponse.json({ ok: true, duplicate: true }, { headers: { 'Cache-Control': 'no-store' } });
    }

    await sb.from('order_events').insert({
      order_id: order.id,
      type: 'customer_resolution_requested',
      message: 'Le client a demandé une résolution depuis sa page de commande.',
      metadata: {
        source: 'confirmation_page',
        domains: failed.map((r) => r.domain_name),
        error_codes: failed.map((r) => r.error_code ?? null),
      },
    });

    await alertAdmin({
      subject: `Client demande une résolution, ${order.order_number}`,
      summary: failed.length
        ? `Le client a cliqué sur « Résoudre » depuis sa page de commande. ${failed.length} enregistrement(s) de domaine bloqué(s).`
        : 'Le client a cliqué sur « Résoudre » depuis sa page de commande (aucun domaine en échec détecté).',
      fields: [
        ['Commande', order.order_number],
        ['Client', order.customer_email ?? '—'],
        ...failed.flatMap((r) => [
          ['Domaine', r.domain_name] as [string, string],
          ['Code registraire', r.error_code ?? '—'] as [string, string],
          ['Message registraire', r.error_message ?? '—'] as [string, string],
          ['Corrélation', r.correlation_id ?? '—'] as [string, string],
        ]),
      ],
      action: 'Recharger le solde revendeur si nécessaire, puis Admin › Commandes › domaine › « Enregistrer ».',
      kind: 'customer_request',
      severity: 'warning',
      orderId: order.id,
    });

    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Resolve request failed', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'Unavailable.' }, { status: 502 });
  }
}
