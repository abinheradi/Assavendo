import { NextRequest, NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { getAdminContext } from '../../../../../lib/admin';
import { revalidateStorefront } from '../../../../../lib/revalidate-store';
import { fetchTldCatalogueDetailed, type TldPrice } from '../../../../../lib/domains/dna';
import { netMarginMinor, salePriceMinor } from '../../../../../lib/domains/pricing';
import { lastSyncResult, syncDomainPrices } from '../../../../../lib/domains/catalog';
import { loadDomainDefaults } from '../../../../../lib/domains/settings';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/* Un seul produit porte la grille des extensions. Les prix de vente n'y sont pas devinés :
   ils reprennent la liste de prix revendeur de DomainNameAPI. La marge commerciale se règle
   dans le panneau DNA (Reseller Settings › Price List), pour que le prix affiché ici, celui
   du panier et celui que DNA facture au client final soient le même nombre. Le réglage local
   n'existe que pour un test ponctuel : 0 par défaut. */
const DOMAIN_SLUG = 'nom-de-domaine';
const DEFAULT_MARGIN = 25;

async function guard() {
  const c = await getAdminContext();
  if (!c.user) return { c, r: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) };
  if (!c.isAdmin) return { c, r: NextResponse.json({ error: 'Administrator access required.' }, { status: 403 }) };
  if (!c.aal2) return { c, r: NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 }) };
  return { c, r: null };
}

/* Marge lue dans les réglages de la boutique, comme la synchronisation : l'écran administrateur
   montre exactement le prix qu'elle appliquera au prochain passage. */
async function marginPercent(supabase: Awaited<ReturnType<typeof getAdminContext>>['supabase']): Promise<number> {
  const defaults = await loadDomainDefaults(supabase).catch(() => null);
  if (defaults) return defaults.marginPercent;
  const raw = Number(process.env.DNA_MARGIN_PERCENT);
  return Number.isFinite(raw) && raw >= 0 && raw <= 500 ? raw : DEFAULT_MARGIN;
}

interface VariantRow {
  id: string;
  name_fr: string | null;
  name_en: string | null;
  price_override_minor: number | null;
  attributes: Record<string, unknown> | null;
}

function tldOf(variant: VariantRow): string {
  const attribute = variant.attributes && typeof variant.attributes === 'object' ? variant.attributes.tld : null;
  const raw = typeof attribute === 'string' && attribute ? attribute : variant.name_en || variant.name_fr || '';
  return String(raw).replace(/^\./, '').toLowerCase().trim();
}

async function loadVariants(supabase: Awaited<ReturnType<typeof getAdminContext>>['supabase']) {
  const { data: product } = await supabase
    .from('products')
    .select('id, slug, base_currency, metadata')
    .eq('slug', DOMAIN_SLUG)
    .maybeSingle();
  if (!product) return null;
  const { data: variants } = await supabase
    .from('product_variants')
    .select('id, name_fr, name_en, price_override_minor, attributes, position')
    .eq('product_id', product.id)
    .eq('active', true)
    .order('position');
  return { product, variants: (variants ?? []) as unknown as VariantRow[] };
}

function buildRows(variants: VariantRow[], catalogue: TldPrice[], margin: number) {
  const byName = new Map(catalogue.map((entry) => [String(entry.name).toLowerCase(), entry]));
  return variants.map((variant) => {
    const tld = tldOf(variant);
    const cost = byName.get(tld) ?? null;
    const costRegisterMinor = cost?.registerPrice != null ? Math.round(cost.registerPrice * 100) : null;
    const costRenewMinor = cost?.renewPrice != null ? Math.round(cost.renewPrice * 100) : null;
    const current = variant.price_override_minor === null ? null : Number(variant.price_override_minor);
    const currentRenew = Number(variant.attributes?.renewal_minor ?? NaN);
    return {
      variantId: variant.id,
      tld: `.${tld}`,
      available: Boolean(cost),
      costRegisterMinor,
      costRenewMinor,
      currentMinor: current,
      currentRenewMinor: Number.isFinite(currentRenew) ? currentRenew : null,
      proposedMinor: cost?.registerPrice != null ? salePriceMinor(cost.registerPrice, margin) : null,
      /* Ce qu'il reste vraiment : prix − coût − frais d'encaissement. C'est le chiffre qui
         décide de garder ou non une extension au catalogue. */
      netMinor: cost?.registerPrice != null
        ? netMarginMinor(salePriceMinor(cost.registerPrice, margin), Math.round(Number(cost.registerPrice) * 100))
        : null,
      proposedRenewMinor: cost?.renewPrice != null ? salePriceMinor(cost.renewPrice, margin) : null,
      needsDocuments: cost?.isRequireDocument === true,
      featured: (variant.attributes as Record<string, unknown> | null)?.featured === true,
      unchanged:
        cost?.registerPrice != null
        && current === (cost.registerPrice != null ? salePriceMinor(cost.registerPrice, margin) : null)
        && (cost.renewPrice == null || !Number.isFinite(currentRenew) || currentRenew === salePriceMinor(cost.renewPrice, margin)),
    };
  });
}

export async function GET(request: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;

  /* `?sync=1` force une synchronisation immédiate et renvoie son résultat : c'est le bouton
     « pourquoi mes prix ne se chargent pas » de l'admin. */
  const forced = request.nextUrl.searchParams.get('sync') === '1'
    ? await syncDomainPrices(true)
    : null;

  const loaded = await loadVariants(c.supabase);
  if (!loaded) return NextResponse.json({ error: 'Domain product not found.' }, { status: 404 });

  const currency = String(loaded.product.base_currency || 'USD').toUpperCase();
  const catalogue = await fetchTldCatalogueDetailed(currency);
  if (!catalogue.ok || !catalogue.items) {
    return NextResponse.json(
      {
        error: 'gateway_unavailable',
        configured: Boolean(process.env.DNA_GATEWAY_URL && process.env.DNA_GATEWAY_TOKEN),
        /* Diagnostic : la passerelle Render répond-elle, et que dit-elle ? */
        detail: catalogue.error ?? 'unknown',
        status: catalogue.status ?? null,
        priceGroup: catalogue.priceGroup ?? null,
        accountSuspended: catalogue.accountSuspended === true,
        lastSync: lastSyncResult(),
      },
      { status: 503 },
    );
  }

  const margin = await marginPercent(c.supabase);
  /* Ce que DNA annonce, ce qu'on en garde, et ce qu'on écarte — pour que « 368 chez moi, 736
     chez DNA » ait une réponse chiffrée au lieu d'un doute. */
  const metadata = (loaded.product as unknown as { metadata?: Record<string, unknown> }).metadata ?? {};
  const catalogueInfo = {
    total: typeof metadata.catalogue_total === 'number' ? metadata.catalogue_total : (catalogue.totalCount ?? null),
    returned: typeof metadata.catalogue_returned === 'number' ? metadata.catalogue_returned : (catalogue.items?.length ?? null),
    sellable: typeof metadata.catalogue_sellable === 'number' ? metadata.catalogue_sellable : null,
    excluded: metadata.catalogue_excluded ?? null,
  };

  /* Domaines vendus, les plus proches de l'échéance d'abord : la grille dit combien on gagne,
     cette liste dit ce qu'il ne faut pas laisser expirer. */
  const { data: soldRows } = await c.supabase
    .from('domain_registrations')
    .select('domain_name,state,dna_status,expires_at,management,created_at,orders(order_number,customer_email)')
    .in('state', ['registered', 'pending'])
    .order('expires_at', { ascending: true, nullsFirst: false })
    .limit(40);
  const now = Date.now();
  const renewals = ((soldRows ?? []) as unknown as Array<{
    domain_name: string;
    state: string;
    dna_status: string | null;
    expires_at: string | null;
    management: Record<string, unknown> | null;
    orders: { order_number: string | null; customer_email: string | null } | null;
  }>).map((row) => ({
    domain: row.domain_name,
    state: row.state,
    status: row.dna_status,
    expiresAt: row.expires_at,
    days: row.expires_at ? Math.ceil((new Date(row.expires_at).getTime() - now) / 86_400_000) : null,
    renewalMode: typeof row.management?.renewalMode === 'string' ? row.management.renewalMode : null,
    orderNumber: row.orders?.order_number ?? null,
    customer: row.orders?.customer_email ?? null,
  }));

  /* Journal des renouvellements : ce qui a été débité, ce qui a échoué, ce qui reste à traiter.
     C'est ici qu'on repère un « carte débitée mais registre en échec ». */
  const { data: historyRows } = await c.supabase
    .from('domain_renewals')
    .select('id,domain_name,term_end,amount_minor,currency,status,attempt,error_code,error_message,invoice_hosted_url,invoice_pdf_url,updated_at')
    .order('updated_at', { ascending: false })
    .limit(30);
  const renewalHistory = (historyRows ?? []).map((row) => ({
    domain: row.domain_name,
    termEnd: row.term_end,
    amountMinor: row.amount_minor,
    currency: row.currency,
    status: row.status,
    attempt: row.attempt,
    error: row.error_message ?? row.error_code ?? null,
    invoiceUrl: row.invoice_pdf_url || row.invoice_hosted_url || null,
    updatedAt: row.updated_at,
  }));

  return NextResponse.json({
    currency,
    marginPercent: margin,
    renewals,
    renewalHistory,
    priceGroup: catalogue.priceGroup ?? null,
    catalogue: catalogueInfo,
    /* Les extensions mises en avant d'abord : c'est la sélection que la recherche vérifie. */
    rows: buildRows(loaded.variants, catalogue.items, margin)
      .sort((a, b) => Number(b.featured) - Number(a.featured) || (a.proposedMinor ?? 0) - (b.proposedMinor ?? 0)),
    forced,
    lastSync: lastSyncResult(),
  });
}

export async function POST(request: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;

  let body: { variantIds?: unknown } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    /* Un corps vide applique toute la grille. */
  }
  const wanted = Array.isArray(body.variantIds) ? new Set(body.variantIds.map(String)) : null;

  const loaded = await loadVariants(c.supabase);
  if (!loaded) return NextResponse.json({ error: 'Domain product not found.' }, { status: 404 });

  const currency = String(loaded.product.base_currency || 'USD').toUpperCase();
  const catalogue = await fetchTldCatalogueDetailed(currency);
  if (!catalogue.ok || !catalogue.items) {
    return NextResponse.json({ error: 'gateway_unavailable', detail: catalogue.error ?? 'unknown', status: catalogue.status ?? null }, { status: 503 });
  }

  const margin = await marginPercent(c.supabase);
  const rows = buildRows(loaded.variants, catalogue.items, margin).filter(
    (row) => row.available && row.proposedMinor !== null && (!wanted || wanted.has(row.variantId)),
  );

  let updated = 0;
  for (const row of rows) {
    const variant = loaded.variants.find((entry) => entry.id === row.variantId);
    if (!variant) continue;
    const attributes = { ...(variant.attributes ?? {}) } as Record<string, unknown>;
    if (row.proposedRenewMinor !== null) attributes.renewal_minor = row.proposedRenewMinor;
    if (row.costRegisterMinor !== null) attributes.cost_register_minor = row.costRegisterMinor;
    if (row.costRenewMinor !== null) attributes.cost_renew_minor = row.costRenewMinor;
    attributes.priced_at = new Date().toISOString().slice(0, 10);

    const { error } = await c.supabase
      .from('product_variants')
      .update({ price_override_minor: row.proposedMinor, attributes })
      .eq('id', row.variantId);
    if (error) {
      console.error('Variant price update failed', error.message);
      continue;
    }
    updated += 1;
  }

  /* Le prix affiché le moins cher devient le prix d'appel du produit. */
  const cheapest = rows.reduce<number | null>((min, row) => {
    if (row.proposedMinor === null) return min;
    return min === null || row.proposedMinor < min ? row.proposedMinor : min;
  }, null);
  if (cheapest !== null) {
    await c.supabase.from('products').update({ base_price_minor: cheapest, updated_at: new Date().toISOString() }).eq('id', loaded.product.id);
  }

  revalidateTag('catalog');
  revalidateStorefront();
  return NextResponse.json({ updated, marginPercent: margin, priceGroup: catalogue.priceGroup ?? null });
}
