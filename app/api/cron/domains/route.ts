import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { syncDomainPrices } from '../../../../lib/domains/catalog';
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

  const ok = (prices?.ok ?? true) && (lifecycle ? lifecycle.failed === 0 : true);
  return NextResponse.json({ prices, lifecycle }, { status: ok ? 200 : 503 });
}
