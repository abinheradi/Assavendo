import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { syncDomainPrices } from '../../../../lib/domains/catalog';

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
 * Rafraîchissement quotidien de la grille des extensions depuis DomainNameAPI.
 *
 * Sans lui, les prix ne bougeraient qu'au passage d'un visiteur sur la page Domaines. Le tarif
 * revendeur change rarement, mais il change : un prix périmé, c'est une marge fausse.
 */
export async function GET(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const result = await syncDomainPrices(true);
  return NextResponse.json(result, { status: result.ok ? 200 : 503 });
}
