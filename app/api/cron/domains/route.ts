import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { domainCatalogueHealth, syncDomainPrices } from '../../../../lib/domains/catalog';
import { alertAdmin } from '../../../../lib/notify/alerts';
import { refreshDomainStates } from '../../../../lib/domains/lifecycle';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = request.headers.get('authorization') ?? '';
  const provided = header.startsWith('Bearer ') ? header.slice(7).trim() : (new URL(request.url).searchParams.get('key') ?? '');
  const a = Buffer.from(provided);
  const b = Buffer.from(secret);
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

/**
 * Travail quotidien des domaines, en deux temps.
 *
 * 1. La grille des extensions : sans elle, les prix ne bougeraient qu'au passage d'un visiteur
 *    sur la page Domaines. Le tarif revendeur change rarement, mais il change — un prix périmé,
 *    c'est une marge fausse.
 * 2. L'état des domaines vendus, du plus proche de l'expiration au plus lointain : c'est ce qui
 *    empêche un domaine payé de disparaître parce que personne ne regardait sa date.
 *
 * `?job=lifecycle` ne fait que le second, `?job=prices` que le premier.
 */
export async function GET(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const job = new URL(request.url).searchParams.get('job') ?? 'all';
  const prices = job === 'lifecycle' ? null : await syncDomainPrices(true);
  const lifecycle = job === 'prices' ? null : await refreshDomainStates({ limit: 30 });

  /* Sonde de catalogue : une passerelle muette ne casse rien (les prix en base restent servis)
     mais une grille périmée vend à perte. On alerte le jour où elle l'est, pas le jour où la
     facture arrive. Une alerte par jour au maximum, c'est la fréquence du cron. */
  const health = await domainCatalogueHealth();
  if (!prices?.ok || health.stale) {
    await alertAdmin({
      subject: health.stale
        ? 'Grille des extensions périmée'
        : 'Synchronisation de la grille des extensions en échec',
      summary: health.stale
        ? 'La grille vendue n’a pas été rafraîchie depuis plus de 72 heures. Les prix affichés restent ceux en base, mais ne suivent plus le tarif revendeur.'
        : 'La passerelle domaine n’a pas répondu : les prix en base sont conservés.',
      fields: [
        ['Dernier prix reçu', health.pricedAt ?? 'jamais'],
        ['Âge', health.ageHours === null ? 'inconnu' : `${Math.round(health.ageHours)} h`],
        ['Erreur', prices?.detail ?? prices?.reason ?? 'aucune'],
        ['Statut HTTP', String(prices?.status ?? '—')],
      ],
      action: 'Vérifier le compte revendeur DNA (identifiants, IP autorisée, quota) puis relancer /api/cron/domains?job=prices.',
      kind: 'domains',
      severity: health.stale ? 'error' : 'warning',
      orderId: null,
    }).catch(() => undefined);
  }

  const ok = (prices?.ok ?? true) && (lifecycle ? lifecycle.failed === 0 : true);
  return NextResponse.json({ prices, lifecycle, catalogue: health }, { status: ok ? 200 : 503 });
}
