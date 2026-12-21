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

  return NextResponse.json({ ok: true, dryRun, retentionDays: RETENTION, deleted, at: new Date().toISOString() });
}
