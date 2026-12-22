import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '../../../../lib/supabase/admin';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Ménage quotidien des tables qui grossissent toutes seules.
 *
 * Sans purge, `checkout_events` (une ligne par tentative de paiement) et `price_quotes`
 * (un devis par calcul de panier) finissent par peser plus lourd que les commandes elles-mêmes,
 * et chaque requête d'administration devient lente. Les durées de conservation sont choisies
 * pour rester utiles au diagnostic :
 *  - diagnostic de paiement : 180 jours (assez pour une réclamation de carte) ;
 *  - devis : 7 jours après expiration, ils ne servent plus qu'à expliquer un abandon ;
 *  - identifiants d'événements Stripe : 60 jours, très au-delà des reprises de Stripe (3 jours) ;
 *  - alertes admin : 365 jours.
 */
const RETENTION = {
  checkoutEventsDays: 180,
  priceQuotesDays: 7,
  stripeEventsDays: 60,
  adminAlertsDays: 365,
} as const;

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = request.headers.get('authorization') ?? '';
  const provided = header.startsWith('Bearer ') ? header.slice(7).trim() : (new URL(request.url).searchParams.get('key') ?? '');
  const a = Buffer.from(provided);
  const b = Buffer.from(secret);
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

function daysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

export async function GET(request: NextRequest) {
  if (!process.env.CRON_SECRET) {
    return NextResponse.json({ error: 'Cron is not configured (CRON_SECRET missing).' }, { status: 503 });
  }
  if (!authorized(request)) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });

  const sb = createAdminClient();
  const dryRun = new URL(request.url).searchParams.get('dry_run') === '1';
  const deleted: Record<string, number | string> = {};

  async function purge(table: string, column: string, value: string) {
    if (dryRun) {
      const { count } = await sb.from(table).select('id', { count: 'exact', head: true }).lt(column, value);
      deleted[table] = count ?? 0;
      return;
    }
    const { error, count } = await sb.from(table).delete({ count: 'exact' }).lt(column, value);
    if (error) {
      deleted[table] = `erreur : ${error.message}`;
      return;
    }
    deleted[table] = count ?? 0;
  }

  try {
    await purge('checkout_events', 'created_at', daysAgo(RETENTION.checkoutEventsDays));
    await purge('price_quotes', 'expires_at', daysAgo(RETENTION.priceQuotesDays));
    await purge('stripe_events', 'received_at', daysAgo(RETENTION.stripeEventsDays));
    await purge('admin_alerts', 'created_at', daysAgo(RETENTION.adminAlertsDays));
  } catch (error) {
    return NextResponse.json(
      { error: 'Maintenance failed.', detail: error instanceof Error ? error.message : 'unknown', deleted },
      { status: 500 },
    );
  }

  /* Reprise des livraisons interrompues.
     Une commande payée dont la livraison s'est arrêtée (fonction coupée en plein milieu) porte
     `fulfilment_completed_at = null`. Le webhook ne reviendra pas et la page de confirmation ne
     sera peut-être jamais rouverte : ce passage quotidien termine le travail. Chaque étape est
     idempotente, donc reprendre ne double rien. */
  const repaired: Array<{ order: string; ok: boolean; detail?: string }> = [];
  if (!dryRun) {
    const { data: pending } = await sb
      .from('orders')
      .select('id, order_number, stripe_session_id, stripe_payment_intent_id, display_total_minor, total_minor, display_currency, base_currency, tax_minor')
      .eq('payment_status', 'paid')
      .is('fulfilment_completed_at', null)
      .lt('updated_at', new Date(Date.now() - 10 * 60_000).toISOString())
      .order('updated_at', { ascending: true })
      .limit(10);
    for (const order of pending ?? []) {
      try {
        const { processPaidOrder } = await import('../../../../lib/commerce/paid-order');
        await processPaidOrder(order.id as string, {
          sessionId: String(order.stripe_session_id ?? `repair:${order.id}`),
          paymentIntentId: (order.stripe_payment_intent_id as string | null) ?? null,
          amountTotalMinor: (order.display_total_minor as number | null) ?? (order.total_minor as number | null),
          currency: (order.display_currency as string | null) ?? (order.base_currency as string | null),
          taxMinor: (order.tax_minor as number | null) ?? null,
          stripeEventType: 'cron_repair',
        });
        repaired.push({ order: String(order.order_number ?? order.id), ok: true });
      } catch (error) {
        repaired.push({
          order: String(order.order_number ?? order.id),
          ok: false,
          detail: error instanceof Error ? error.message : 'unknown',
        });
      }
    }
  }

  return NextResponse.json({
    ok: true,
    dryRun,
    retentionDays: RETENTION,
    deleted,
    repaired,
    at: new Date().toISOString(),
  });
}
