import { NextRequest, NextResponse } from 'next/server';
import { bulkCheckDetailed, checkDomainDetailed, dnaGatewayConfigured, type DomainBulkResult } from '../../../../lib/domains/dna';
import { featuredTiers, loadDomainOffer, syncDomainPrices, type DomainTier } from '../../../../lib/domains/catalog';
import { limitRequest } from '../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';
/* La passerelle gratuite s'endort : on laisse à la fonction le temps de la réveiller. */
export const maxDuration = 60;

/* Une recherche interroge plusieurs extensions en un appel. On la limite par adresse et on
   garde le résultat dix minutes : retaper le même nom ne coûte rien. */
const CACHE_TTL_MS = 10 * 60 * 1000;
const PER_IP_WINDOW_MS = 60 * 1000;
const PER_IP_MAX = 10;
/* DNA refuse un lot de plus de 30 noms. */
const MAX_NAMES = 30;

const cache = new Map<string, { at: number; payload: unknown }>();

/** Le client tape « assavendo » ou « assavendo.com » : on garde le label, et l'extension s'il y en a une. */
function parseTerm(raw: unknown): { label: string; tld: string } {
  const value = String(raw ?? '').trim().toLowerCase();
  const withoutScheme = value.replace(/^https?:\/\//, '').replace(/^www\./, '');
  const [labelRaw, ...rest] = withoutScheme.split('.');
  const label = labelRaw.replace(/[^a-z0-9-]/g, '');
  const tld = rest.join('.').replace(/[^a-z0-9.-]/g, '');
  const validLabel = label.length >= 2 && label.length <= 63 && !label.startsWith('-') && !label.endsWith('-');
  return { label: validLabel ? label : '', tld: /^[a-z0-9-]{2,24}(\.[a-z0-9-]{2,24})?$/.test(tld) ? tld : '' };
}

export async function POST(request: NextRequest) {
  let body: { label?: unknown } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const { label, tld: hintedTld } = parseTerm(body.label);
  if (!label) {
    return NextResponse.json({ error: 'invalid_label', label: '' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }

  /* On attend la grille, mais pas indéfiniment : la recherche elle-même a besoin du temps
     restant (la passerelle gratuite peut mettre une minute à se réveiller). Au-delà de 20 s,
     la synchronisation continue en tâche de fond et la requête répond avec ce qu'elle a. */
  await Promise.race([
    syncDomainPrices().catch(() => null),
    new Promise((resolve) => setTimeout(resolve, 20_000)),
  ]);

  const offer = await loadDomainOffer();
  if (!offer.productId) {
    return NextResponse.json({ configured: false, error: 'domain_product_missing', rows: [] }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  }

  /* Les extensions vendues viennent de la grille DNA : rien n'est listé ici qui ne soit pas
     enregistrable. Celles qui ont un prix sont les seules proposées. */
  const sellable = offer.tiers;
  if (!sellable.length) {
    return NextResponse.json(
      { configured: false, rows: [], currency: offer.currency, error: 'prices_unavailable' },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  /* Une recherche vérifie les extensions mises en avant (30 au plus, limite DNA) plus celle
     que le client a explicitement tapée, même si elle n'est pas mise en avant. */
  const shortlist = new Map<string, DomainTier>();
  for (const tier of featuredTiers(sellable)) shortlist.set(tier.tld, tier);
  if (hintedTld) {
    const exact = sellable.find((tier) => tier.tld === `.${hintedTld}`);
    if (exact) shortlist.set(exact.tld, exact);
  }
  const tiers = Array.from(shortlist.values()).slice(0, MAX_NAMES);

  const names = tiers.map((tier) => `${label}${tier.tld}`);
  const key = names.join('|');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return NextResponse.json(hit.payload, { headers: { 'Cache-Control': 'no-store' } });
  }

  const limited = await limitRequest(request, 'domain-availability', { max: PER_IP_MAX, windowMs: PER_IP_WINDOW_MS, failClosed: true },
    { fr: 'Trop de recherches de disponibilité. Patientez une minute.', en: 'Too many availability checks. Wait a minute.' });
  if (limited) return limited;

  const unknownRows = () => tiers.map((tier) => ({ ...tier, domain: `${label}${tier.tld}`, status: 'unknown' as const, premium: false, needsDocuments: false }));

  /* Sans passerelle, on rend la grille et les prix : le client voit ce qui est vendu, sans
     disponibilité inventée. */
  if (!dnaGatewayConfigured()) {
    return NextResponse.json(
      { configured: false, label, currency: offer.currency, rows: unknownRows() },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const bulk = await bulkCheckDetailed(names);
  let checks: DomainBulkResult[] | null = bulk.results;

  /* La vérification groupée peut tomber (passerelle endormie, quota, IP refusée) alors que la
     vérification d'un seul nom passe. On sauve la ligne que le client a explicitement demandée
     — c'est celle qu'il veut acheter — puis on rend les autres « à vérifier » sans rien inventer.
     Sans cette reprise, un incident groupé fermait la vente : plus aucun bouton d'achat. */
  const priority = hintedTld
    ? `${label}.${hintedTld}`
    : (tiers[0] ? `${label}${tiers[0].tld}` : null);
  const allUnknown = checks !== null && checks.every((entry) => entry.status === 'unknown');
  let singleFailure: { error: string | null; status: number | null } | null = null;

  if ((!checks || allUnknown) && priority) {
    const single = await checkDomainDetailed(priority);
    if (single.check && single.check.status !== 'unknown') {
      const found = single.check;
      checks = [{
        domainName: found.domain,
        tld: found.domain.includes('.') ? found.domain.slice(found.domain.indexOf('.')) : '',
        status: found.status,
        premium: found.premium,
        needsDocuments: found.needsDocuments,
      }];
    } else if (!checks) {
      singleFailure = { error: single.error, status: single.status };
    }
  }

  if (!checks) {
    return NextResponse.json(
      {
        configured: true,
        label,
        currency: offer.currency,
        error: 'registry_unreachable',
        registry: { bulk: { error: bulk.error, status: bulk.status, message: bulk.message }, single: singleFailure },
        rows: unknownRows(),
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const rows = tiers.map((tier) => {
    const domain = `${label}${tier.tld}`;
    const check = checks.find((entry) => entry.domainName === domain);
    return {
      ...tier,
      domain,
      status: check?.status ?? 'unknown',
      premium: check?.premium ?? false,
      needsDocuments: check?.needsDocuments ?? tier.needsDocuments,
    };
  });

  /* Les extensions libres d'abord, puis les prix croissants : c'est l'ordre dans lequel un
     client choisit. */
  rows.sort((a, b) => {
    const rank = (row: typeof rows[number]) => (row.status === 'available' && !row.premium ? 0 : row.status === 'unknown' ? 2 : 1);
    const delta = rank(a) - rank(b);
    if (delta !== 0) return delta;
    return (a.priceMinor ?? Number.MAX_SAFE_INTEGER) - (b.priceMinor ?? Number.MAX_SAFE_INTEGER);
  });

  /* `partial` : la vérification groupée a échoué, seules les lignes retrouvées sont fiables.
     L'écran le dit et propose de revérifier, plutôt que d'afficher des « à vérifier » muets. */
  const partial = bulk.results === null || allUnknown;
  const payload = {
    configured: true,
    label,
    currency: offer.currency,
    rows,
    partial,
    ...(partial ? { registry: { bulk: { error: bulk.error, status: bulk.status, message: bulk.message }, single: singleFailure } } : {}),
  };
  /* Un résultat partiel n'est pas mis en cache : l'incident dure peut-être quelques secondes, et
     garder « à vérifier » dix minutes fermerait la vente bien plus longtemps que la panne. */
  if (!partial) cache.set(key, { at: Date.now(), payload });
  return NextResponse.json(payload, { headers: { 'Cache-Control': 'no-store' } });
}
