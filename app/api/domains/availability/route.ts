import { NextRequest, NextResponse } from 'next/server';
import { createPublicClient, isSupabaseConfigured } from '../../../../lib/supabase/admin';
import { bulkCheckDomains, dnaGatewayConfigured } from '../../../../lib/domains/dna';
import { syncDomainPrices } from '../../../../lib/domains/catalog';

export const dynamic = 'force-dynamic';
/* La passerelle gratuite s'endort : on laisse à la fonction le temps de la réveiller. */
export const maxDuration = 60;

const DOMAIN_SLUG = 'nom-de-domaine';

/* Une recherche interroge toutes les extensions en un appel (10 points de quota chez DNA).
   On la limite par adresse et on garde le résultat dix minutes : retaper le même nom ne
   coûte rien. */
const CACHE_TTL_MS = 10 * 60 * 1000;
const PER_IP_WINDOW_MS = 60 * 1000;
const PER_IP_MAX = 10;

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

/** Le client tape « assavendo » ou « assavendo.com » : on ne garde que le label. */
function labelOf(raw: unknown): string {
  const value = String(raw ?? '').trim().toLowerCase();
  const withoutScheme = value.replace(/^https?:\/\//, '').replace(/^www\./, '');
  const label = withoutScheme.split('.')[0].replace(/[^a-z0-9-]/g, '');
  if (!label || label.length < 2 || label.length > 63 || label.startsWith('-') || label.endsWith('-')) return '';
  return label;
}

export async function POST(request: NextRequest) {
  let body: { label?: unknown } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const label = labelOf(body.label);
  if (!label) {
    return NextResponse.json({ error: 'invalid_label', label: '' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({ configured: false, error: 'not_configured', rows: [] }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  }

  /* Les extensions vendues sont celles du produit « nom de domaine » : une variante = un TLD.
     On les lit en base plutôt que de les coder en dur, pour qu'ajouter un TLD dans l'admin
     suffise à le voir apparaître dans la recherche. La grille de prix, elle, est réalignée sur
     DomainNameAPI avant lecture : un prix affiché ici est un prix facturable. */
  /* On attend la grille, mais pas indéfiniment : la recherche elle-même a besoin du temps
     restant (la passerelle gratuite peut mettre une minute à se réveiller). Au-delà de 20 s,
     la synchronisation continue en tâche de fond et la requête répond avec ce qu'elle a. */
  await Promise.race([
    syncDomainPrices().catch(() => null),
    new Promise((resolve) => setTimeout(resolve, 20_000)),
  ]);
  const sb = createPublicClient();
  const { data: product } = await sb
    .from('products')
    .select('id, base_currency')
    .eq('slug', DOMAIN_SLUG)
    .eq('status', 'published')
    .eq('visible', true)
    .maybeSingle();

  if (!product) {
    return NextResponse.json({ configured: false, error: 'domain_product_missing', rows: [] }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  }

  const { data: variants } = await sb
    .from('product_variants')
    .select('id, name_en, name_fr, price_override_minor, attributes, position')
    .eq('product_id', product.id)
    .eq('active', true)
    .order('position');

  const tiers = (variants ?? []).map((variant) => {
    const attributes = (variant.attributes && typeof variant.attributes === 'object' ? variant.attributes : {}) as Record<string, unknown>;
    const tld = String(attributes.tld || variant.name_en || '').toLowerCase().replace(/^\./, '');
    const renewal = Number(attributes.renewal_minor);
    return {
      variantId: String(variant.id),
      tld: `.${tld}`,
      priceMinor: variant.price_override_minor === null ? null : Number(variant.price_override_minor),
      renewalMinor: Number.isFinite(renewal) && renewal > 0 ? renewal : null,
      name: variant.name_en || variant.name_fr || `.${tld}`,
    };
  })
    /* Une extension sans prix reste visible : le client voit qu'elle existe et qu'elle est
       disponible, mais il ne peut pas l'acheter tant que le tarif n'est pas chargé. Masquer la
       ligne laissait croire que nous ne proposons pas l'extension. */
    .filter((tier) => /^\.[a-z0-9-]{2,24}$/.test(tier.tld));

  if (!tiers.length) {
    /* Grille vide = aucun prix DNA disponible. On le dit, on n'invente rien. */
    return NextResponse.json(
      { configured: false, rows: [], currency: product.base_currency, error: 'prices_unavailable' },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const names = tiers.map((tier) => `${label}${tier.tld}`);
  const key = names.join('|');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return NextResponse.json(hit.payload, { headers: { 'Cache-Control': 'no-store' } });
  }

  if (throttled(clientIp(request))) {
    return NextResponse.json({ error: 'rate_limited', code: 'rate_limited' }, { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } });
  }

  /* Sans passerelle, on rend la grille et les prix : le client voit ce qui est vendu, sans
     disponibilité inventée. */
  if (!dnaGatewayConfigured()) {
    const payload = {
      configured: false,
      label,
      currency: product.base_currency,
      rows: tiers.map((tier) => ({ ...tier, domain: `${label}${tier.tld}`, status: 'unknown' as const, premium: false, needsDocuments: false })),
    };
    return NextResponse.json(payload, { headers: { 'Cache-Control': 'no-store' } });
  }

  const checks = await bulkCheckDomains(names);
  if (!checks) {
    return NextResponse.json(
      { configured: true, label, currency: product.base_currency, error: 'registry_unreachable', rows: tiers.map((tier) => ({ ...tier, domain: `${label}${tier.tld}`, status: 'unknown' as const, premium: false, needsDocuments: false })) },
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
      needsDocuments: check?.needsDocuments ?? false,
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

  const payload = { configured: true, label, currency: product.base_currency, rows };
  cache.set(key, { at: Date.now(), payload });
  return NextResponse.json(payload, { headers: { 'Cache-Control': 'no-store' } });
}
