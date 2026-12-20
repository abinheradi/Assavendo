import { NextRequest, NextResponse } from 'next/server';
import { checkDomainAvailability, dnaGatewayConfigured, isDomainName } from '../../../../lib/domains/dna';

export const dynamic = 'force-dynamic';
/* Le réveil de l'instance gratuite Render peut prendre une minute : on laisse à la fonction
   le temps d'attendre au lieu de rendre une erreur que l'utilisateur lirait comme un bug. */
export const maxDuration = 60;

/* Chaque vérification coûte un point de quota chez le revendeur : on la garde manuelle côté
   interface, on met les réponses en cache 10 minutes et on limite les appels par adresse. */
const CACHE_TTL_MS = 10 * 60 * 1000;
const PER_IP_WINDOW_MS = 60 * 1000;
const PER_IP_MAX = 12;

const cache = new Map<string, { at: number; payload: unknown }>();
const calls = new Map<string, { count: number; resetAt: number }>();

function clientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for') || '';
  return forwarded.split(',')[0].trim() || request.headers.get('x-real-ip') || 'unknown';
}

function throttled(ip: string): boolean {
  const now = Date.now();
  const entry = calls.get(ip);
  if (!entry || entry.resetAt < now) {
    calls.set(ip, { count: 1, resetAt: now + PER_IP_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > PER_IP_MAX;
}

export async function POST(request: NextRequest) {
  /* Sans passerelle configurée, l'interface n'affiche pas le bouton : on répond simplement
     que la vérification n'est pas disponible plutôt que d'inventer un résultat. */
  if (!dnaGatewayConfigured()) {
    return NextResponse.json({ configured: false, status: 'unknown' }, { headers: { 'Cache-Control': 'no-store' } });
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }

  const domain = String(body.domain ?? '').trim().toLowerCase();
  if (!isDomainName(domain)) {
    return NextResponse.json({ configured: true, domain, status: 'invalid' }, { headers: { 'Cache-Control': 'no-store' } });
  }

  const hit = cache.get(domain);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return NextResponse.json(hit.payload, { headers: { 'Cache-Control': 'no-store' } });
  }

  if (throttled(clientIp(request))) {
    return NextResponse.json(
      { configured: true, domain, status: 'unknown', error: 'rate_limited' },
      { status: 429, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const check = await checkDomainAvailability(domain);
  const payload = { configured: true, ...(check ?? { domain, status: 'unknown' as const }) };
  cache.set(domain, { at: Date.now(), payload });
  if (cache.size > 500) {
    const stale: string[] = [];
    cache.forEach((value, key) => { if (Date.now() - value.at > CACHE_TTL_MS) stale.push(key); });
    for (const key of stale) cache.delete(key);
  }
  return NextResponse.json(payload, { headers: { 'Cache-Control': 'no-store' } });
}
