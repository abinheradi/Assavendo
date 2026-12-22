/**
 * Grille de vente des extensions.
 *
 * Deux règles, et rien d'autre :
 *
 * 1. **Les extensions vendues sont celles du compte DNA**, pas une liste écrite à la main. La
 *    synchronisation crée une variante par extension tarifée par le compte, met à jour les
 *    prix, et retire celles qui ne sont plus proposées. Ajouter une extension ne demande donc
 *    aucun code.
 * 2. **Le prix vient de DNA** : tarif du groupe de prix du compte, plus la marge éventuelle.
 *    Une extension non tarifée n'est jamais affichée à un prix inventé : elle disparaît.
 *
 * Le produit « nom de domaine » reste une ligne technique (il porte les variantes, donc les
 * prix, et le tunnel de commande existant), mais il n'est plus listé dans la boutique : le
 * client achète depuis l'écran « Domaines ».
 */
import { createAdminClient, createPublicClient, isSupabaseConfigured } from '../supabase/admin';
import { fetchTldCatalogueDetailed, type TldPrice } from './dna';
import { salePriceMinor } from './pricing';
import { loadDomainDefaults } from './settings';

export const DOMAIN_SLUG = 'nom-de-domaine';
/** DNA plafonne `bulk-search` à 30 noms : on ne met pas plus d'extensions en avant. */
export const MAX_FEATURED = 30;

/** Repli utilisé seulement si la base est injoignable : même valeur que le réglage par défaut. */
const DEFAULT_MARGIN = 25;
/* Une grille de prix ne bouge pas d'une minute à l'autre ; inutile d'interroger DNA à chaque
   recherche. La passerelle garde elle-même la liste une heure. */
const SYNC_TTL_MS = 10 * 60 * 1000;
const UPSERT_CHUNK = 120;

export function marginPercent(): number {
  const raw = Number(process.env.DNA_MARGIN_PERCENT);
  return Number.isFinite(raw) && raw >= 0 && raw <= 500 ? raw : DEFAULT_MARGIN;
}

export interface DomainTier {
  variantId: string;
  tld: string;
  name: string;
  priceMinor: number | null;
  renewalMinor: number | null;
  currency: string;
  needsDocuments: boolean;
  featured: boolean;
}

export interface DomainOffer {
  productId: string | null;
  currency: string;
  pricedAt: string | null;
  tiers: DomainTier[];
  /** Nombre d'extensions annoncé par DNA, pour ne pas faire passer notre filtrage pour un oubli. */
  catalogueTotal: number | null;
}

export interface SyncResult {
  ok: boolean;
  reason?: 'not_configured' | 'product_missing' | 'gateway_unavailable' | 'write_failed';
  /** Raison précise de l'échec : code renvoyé par la passerelle, statut HTTP, suspension. */
  detail?: string;
  status?: number;
  priceGroup?: string | null;
  accountSuspended?: boolean;
  currency?: string;
  created?: number;
  updated?: number;
  dropped?: number;
  /** Ce que DNA annonce au total, et ce qui est réellement vendable ici. */
  catalogueTotal?: number | null;
  catalogueReturned?: number;
  excludedNoPrice?: number;
  excludedNoYear?: number;
  excludedUnsupported?: number;
  /** Variantes réellement vendables en base après écriture. */
  activeVariants?: number | null;
  /** Écritures refusées par la base, une entrée par paquet : lisible dans l'écran admin. */
  writeErrors?: string[];
}

function tldOfName(name: string | null | undefined, attributes: Record<string, unknown> | null): string {
  const attribute = attributes && typeof attributes === 'object' ? attributes.tld : null;
  const raw = typeof attribute === 'string' && attribute ? attribute : name || '';
  return String(raw).replace(/^\./, '').toLowerCase().trim();
}

/** Une extension peut avoir plusieurs étiquettes (`co.uk`, `com.tr`). */
const TLD_RE = /^[a-z0-9-]{2,24}(\.[a-z0-9-]{2,24})?$/;

function costOf(catalogue: Map<string, TldPrice>, tld: string): TldPrice | null {
  const entry = catalogue.get(tld);
  if (!entry || typeof entry.registerPrice !== 'number' || !Number.isFinite(entry.registerPrice)) return null;
  return entry;
}

let lastSync: { at: number; result: SyncResult } = { at: 0, result: { ok: false } };
let inflight: Promise<SyncResult> | null = null;
/* Pannes consécutives : la passerelle DNA tombe parfois plusieurs minutes d'affilée (504,
   « TLD catalogue unreachable »). Réessayer toutes les minutes depuis chaque page vue ne la
   répare pas et sature la passerelle ; on espace les tentatives. */
let consecutiveFailures = 0;
const BACKOFF_MAX_MS = 15 * 60 * 1000;

function failureBackoffMs(): number {
  if (consecutiveFailures <= 0) return 0;
  const step = 60_000 * 2 ** Math.min(consecutiveFailures - 1, 4);
  return Math.min(step, BACKOFF_MAX_MS);
}

/**
 * Aligne les variantes du produit domaine sur la grille DNA.
 *
 * Idempotent et sûr en concurrence : deux appels simultanés partagent la même exécution, et un
 * échec ne modifie rien (on ne supprime pas un prix valide parce que DNA n'a pas répondu).
 */
export async function syncDomainPrices(force = false): Promise<SyncResult> {
  /* Un succès se garde dix minutes ; un échec une minute seulement, pour ne pas laisser une
     panne passagère bloquer les prix pendant dix minutes. */
  const ttl = lastSync.result.ok ? SYNC_TTL_MS : Math.max(60_000, failureBackoffMs());
  if (!force && Date.now() - lastSync.at < ttl) return lastSync.result;
  if (inflight) return inflight;

  inflight = (async (): Promise<SyncResult> => {
    const done = (result: SyncResult): SyncResult => {
      lastSync = { at: Date.now(), result };
      /* Une panne de la passerelle compte ; une erreur de configuration ou d'écriture aussi,
         mais un simple `product_missing` ne mérite pas d'attendre quinze minutes. */
      consecutiveFailures = result.ok ? 0 : consecutiveFailures + 1;
      inflight = null;
      return result;
    };
    if (!isSupabaseConfigured()) return done({ ok: false, reason: 'not_configured' });

    /* Écriture de prix : clé de service. La lecture publique ne peut pas modifier une variante
       (RLS), et un prix qui ne s'écrit pas est un prix qui n'existe pas. */
    let sb;
    try {
      sb = createAdminClient();
    } catch {
      return done({ ok: false, reason: 'not_configured' });
    }

    const { data: product } = await sb
      .from('products')
      .select('id, base_currency, metadata')
      .eq('slug', DOMAIN_SLUG)
      .maybeSingle();
    if (!product) return done({ ok: false, reason: 'product_missing' });

    const currency = String(product.base_currency || 'USD').toUpperCase();
    const fetched = await fetchTldCatalogueDetailed(currency);
    if (!fetched.ok || !fetched.items) {
      console.warn('Domain price sync: DNA unavailable, prices kept', fetched.status ?? '', fetched.error ?? '');
      return done({
        ok: false,
        reason: 'gateway_unavailable',
        currency,
        detail: fetched.error ?? 'unknown',
        status: fetched.status,
        priceGroup: fetched.priceGroup ?? null,
        accountSuspended: fetched.accountSuspended === true,
      });
    }

    const byTld = new Map<string, TldPrice>();
    let excludedUnsupported = 0;
    let excludedNoPrice = 0;
    for (const entry of fetched.items) {
      const tld = String(entry.name || '').replace(/^\./, '').toLowerCase();
      if (!TLD_RE.test(tld)) {
        excludedUnsupported += 1;
        continue;
      }
      if (entry.registerPrice == null || !Number.isFinite(Number(entry.registerPrice))) {
        excludedNoPrice += 1;
        continue;
      }
      byTld.set(tld, entry);
    }

    const { data: variants } = await sb
      .from('product_variants')
      .select('id, name_en, name_fr, sku, price_override_minor, active, position, attributes')
      .eq('product_id', product.id);

    type VariantRow = NonNullable<typeof variants>[number];
    const existing = new Map<string, VariantRow>();
    let maxPosition = 0;
    for (const variant of variants ?? []) {
      const attributes = (variant.attributes && typeof variant.attributes === 'object' ? variant.attributes : {}) as Record<string, unknown>;
      const tld = tldOfName(variant.name_en || variant.name_fr, attributes);
      if (tld) existing.set(tld, variant);
      maxPosition = Math.max(maxPosition, Number(variant.position) || 0);
    }

    /* La marge est un réglage de la boutique (Admin › Réglages › Noms de domaine), pas une
       variable d'environnement : le propriétaire la change sans redéploiement. */
    const margin = (await loadDomainDefaults(sb).catch(() => null))?.marginPercent ?? marginPercent();
    const pricedAt = new Date().toISOString().slice(0, 10);
    const now = new Date().toISOString();
    const updates: Record<string, unknown>[] = [];
    const inserts: Record<string, unknown>[] = [];
    let created = 0;
    let updated = 0;
    let dropped = 0;
    let excludedNoYear = 0;
    let cheapest: number | null = null;

    /* 1. Ce que DNA vend : on crée ou on met à jour. */
    const catalogue = Array.from(byTld.values()).sort((a, b) => Number(a.registerPrice) - Number(b.registerPrice));
    for (const entry of catalogue) {
      const tld = String(entry.name).replace(/^\./, '').toLowerCase();
      const cost = costOf(byTld, tld);
      if (!cost) continue;
      const previous = existing.get(tld);
      const attributes = (previous?.attributes && typeof previous.attributes === 'object' ? previous.attributes : {}) as Record<string, unknown>;

      /* Une extension qui n'accepte pas une inscription d'un an ne peut pas être vendue :
         notre tunnel enregistre toujours un an. */
      const periods = Array.isArray(cost.registrationPeriods) ? cost.registrationPeriods.map(Number) : [];
      if (periods.length > 0 && !periods.includes(1)) {
        excludedNoYear += 1;
        if (previous && previous.active !== false) {
          updates.push({ ...previous, product_id: product.id, active: false, attributes: { ...attributes, tld: `.${tld}` }, updated_at: now });
          dropped += 1;
        }
        continue;
      }

      /* Une extension à mandataire (trustee) coûte le prix d'enregistrement PLUS le mandataire :
         l'ignorer, c'est vendre à perte sur ces extensions. */
      const trustee = cost.isTrusteeRequired ? Number(cost.trusteePrice ?? 0) : 0;
      const costRegister = Number(cost.registerPrice) + (Number.isFinite(trustee) ? trustee : 0);
      const price = salePriceMinor(costRegister, margin);
      const renewal = cost.renewPrice != null ? salePriceMinor(Number(cost.renewPrice), margin) : null;
      const nextAttributes = {
        ...attributes,
        tld: `.${tld}`,
        renewal_minor: renewal,
        cost_register_minor: Math.round(costRegister * 100),
        cost_renew_minor: cost.renewPrice != null ? Math.round(Number(cost.renewPrice) * 100) : null,
        trustee_included: cost.isTrusteeRequired === true,
        is_require_document: cost.isRequireDocument === true,
        /* L'extension vend-elle la confidentialité WHOIS ? Lu dans la grille, jamais supposé. */
        privacy_available: cost.isPrivacyAvailable === true,
        priced_at: pricedAt,
        priced_currency: currency,
        price_source: 'domainnameapi',
        /* La sélection « en avant » est un réglage commercial : elle est conservée telle quelle. */
        featured: previous ? attributes.featured === true : false,
      };

      if (!previous) {
        inserts.push({
          product_id: product.id,
          name_en: `.${tld}`,
          name_fr: `.${tld}`,
          sku: `DOM-${tld.replace(/\./g, '-').toUpperCase()}`,
          price_override_minor: price,
          active: true,
          position: (maxPosition += 1),
          attributes: nextAttributes,
          updated_at: now,
        });
        created += 1;
        cheapest = cheapest === null || price < cheapest ? price : cheapest;
        continue;
      }

      const unchanged =
        previous.active !== false
        && Number(previous.price_override_minor) === price
        && Number(attributes.renewal_minor ?? NaN) === Number(renewal ?? NaN)
        && attributes.is_require_document === nextAttributes.is_require_document;
      if (unchanged) {
        cheapest = cheapest === null || price < cheapest ? price : cheapest;
        continue;
      }
      updates.push({ ...previous, product_id: product.id, price_override_minor: price, active: true, attributes: nextAttributes, updated_at: now });
      updated += 1;
      cheapest = cheapest === null || price < cheapest ? price : cheapest;
    }

    /* 2. Ce que DNA ne vend plus : on désactive, on ne supprime pas (l'historique de commande
       garde la ligne). */
    for (const [tld, variant] of Array.from(existing.entries())) {
      if (byTld.has(tld)) continue;
      if (variant.active === false) continue;
      const attributes = (variant.attributes && typeof variant.attributes === 'object' ? variant.attributes : {}) as Record<string, unknown>;
      updates.push({ ...variant, product_id: product.id, active: false, attributes: { ...attributes, tld: `.${tld}` }, updated_at: now });
      dropped += 1;
    }

    /* Écriture par paquets, et en deux passes : les lignes existantes (avec `id`) d'un côté,
       les nouvelles de l'autre. Un lot mixte dépend d'un comportement de PostgREST sur les
       colonnes absentes, deux lots homogènes, non. */
    const batches: { rows: Record<string, unknown>[]; existing: boolean }[] = [
      { rows: updates, existing: true },
      { rows: inserts, existing: false },
    ];
    /* Un paquet en échec ne doit pas emporter les autres : on note l'erreur, on continue, et
       on écrit quand même les compteurs. Un seul lot fautif laissait auparavant la page sur un
       catalogue périmé, sans autre trace qu'un 500. */
    const writeErrors: string[] = [];
    for (const batch of batches) {
      for (let index = 0; index < batch.rows.length; index += UPSERT_CHUNK) {
        const chunk = batch.rows.slice(index, index + UPSERT_CHUNK);
        const { error } = await sb
          .from('product_variants')
          .upsert(chunk, batch.existing ? { onConflict: 'id' } : { ignoreDuplicates: true });
        if (error) {
          const sample = chunk.slice(0, 3).map((row) => row.sku ?? row.name_en ?? row.id ?? '?').join(', ');
          writeErrors.push(`${error.message} (${sample}${chunk.length > 3 ? `, +${chunk.length - 3}` : ''})`);
          console.error('Domain variant write failed', error.message, sample);
        }
      }
    }

    /* Ce qui est réellement en base fait foi pour les compteurs : `created` compte les
       tentatives, pas les lignes écrites. */
    const { count: activeVariants } = await sb
      .from('product_variants')
      .select('id', { count: 'exact', head: true })
      .eq('product_id', product.id)
      .eq('active', true);

    if (cheapest !== null) {
      const metadata = (product.metadata && typeof product.metadata === 'object' ? product.metadata : {}) as Record<string, unknown>;
      await sb
        .from('products')
        .update({
          base_price_minor: cheapest,
          metadata: {
            ...metadata,
            price_source: 'domainnameapi',
            priced_at: pricedAt,
            priced_currency: currency,
            catalogue_total: fetched.totalCount ?? null,
            catalogue_returned: fetched.items.length,
            catalogue_sellable: activeVariants ?? byTld.size - excludedNoYear,
            catalogue_excluded: {
              no_price: excludedNoPrice,
              no_one_year: excludedNoYear,
              unsupported: excludedUnsupported,
            },
            price_group: fetched.priceGroup ?? null,
          },
          updated_at: new Date().toISOString(),
        })
        .eq('id', product.id);
    }

    return done({
      ok: writeErrors.length === 0,
      ...(writeErrors.length ? { reason: 'write_failed' as const, detail: writeErrors[0] } : {}),
      currency,
      created,
      updated,
      dropped,
      priceGroup: fetched.priceGroup ?? null,
      catalogueTotal: fetched.totalCount ?? null,
      catalogueReturned: fetched.items.length,
      activeVariants: activeVariants ?? null,
      writeErrors,
      excludedNoPrice,
      excludedNoYear,
      excludedUnsupported,
    });
  })().catch((error) => {
    console.error('Domain price sync failed', error instanceof Error ? error.message : 'unknown');
    inflight = null;
    lastSync = { at: Date.now(), result: { ok: false } };
    return { ok: false } as SyncResult;
  });

  return inflight;
}

/**
 * Âge de la grille réellement servie aux clients.
 *
 * Une synchronisation qui échoue ne casse rien (les prix restent ceux de la base), mais une
 * grille qui vieillit finit par vendre à perte. Ce contrôle rend l'âge visible pour que le cron
 * puisse alerter avant que le problème ne se voie en facture.
 */
export async function domainCatalogueHealth(): Promise<{ pricedAt: string | null; ageHours: number | null; stale: boolean }> {
  if (!isSupabaseConfigured()) return { pricedAt: null, ageHours: null, stale: false };
  try {
    const sb = createPublicClient();
    const { data } = await sb.from('products').select('metadata').eq('slug', DOMAIN_SLUG).maybeSingle();
    const metadata = (data?.metadata && typeof data.metadata === 'object' ? data.metadata : {}) as Record<string, unknown>;
    const pricedAt = typeof metadata.priced_at === 'string' ? metadata.priced_at : null;
    if (!pricedAt) return { pricedAt: null, ageHours: null, stale: true };
    const ageHours = Math.max(0, (Date.now() - new Date(pricedAt).getTime()) / 3_600_000);
    return { pricedAt, ageHours, stale: ageHours > 72 };
  } catch {
    return { pricedAt: null, ageHours: null, stale: false };
  }
}

/** Dernier résultat de synchronisation : sert au diagnostic admin, pas au rendu client. */
export function lastSyncResult(): { at: number; result: SyncResult } {
  return lastSync;
}

/** Grille vendable telle qu'elle est en base (donc telle que le tunnel la facture). */
export async function loadDomainOffer(): Promise<DomainOffer> {
  if (!isSupabaseConfigured()) return { productId: null, currency: 'USD', pricedAt: null, tiers: [], catalogueTotal: null };
  const sb = createPublicClient();
  const { data: product } = await sb
    .from('products')
    .select('id, base_currency, status, metadata')
    .eq('slug', DOMAIN_SLUG)
    .maybeSingle();
  if (!product || product.status !== 'published') {
    return { productId: null, currency: 'USD', pricedAt: null, tiers: [], catalogueTotal: null };
  }
  const metadata = (product.metadata && typeof product.metadata === 'object' ? product.metadata : {}) as Record<string, unknown>;
  const catalogueTotal = typeof metadata.catalogue_total === 'number' ? metadata.catalogue_total : null;

  const { data: variants } = await sb
    .from('product_variants')
    .select('id, name_en, name_fr, price_override_minor, attributes, position')
    .eq('product_id', product.id)
    .eq('active', true)
    .order('price_override_minor', { ascending: true });

  const currency = String(product.base_currency || 'USD').toUpperCase();
  const tiers: DomainTier[] = [];
  let pricedAt: string | null = null;

  for (const variant of variants ?? []) {
    const attributes = (variant.attributes && typeof variant.attributes === 'object' ? variant.attributes : {}) as Record<string, unknown>;
    const tld = tldOfName(variant.name_en || variant.name_fr, attributes);
    if (!TLD_RE.test(tld)) continue;
    const price = variant.price_override_minor === null || variant.price_override_minor === undefined
      ? null
      : Number(variant.price_override_minor);
    /* Un TLD sans prix n'est pas proposé : la boutique ne vend pas ce qu'elle ne peut pas
       facturer. */
    if (price === null || price <= 0) continue;
    const renewal = Number(attributes.renewal_minor ?? NaN);
    const stamp = typeof attributes.priced_at === 'string' ? attributes.priced_at : null;
    if (stamp && (!pricedAt || stamp > pricedAt)) pricedAt = stamp;
    tiers.push({
      variantId: String(variant.id),
      tld: `.${tld}`,
      name: variant.name_en || variant.name_fr || `.${tld}`,
      priceMinor: price,
      renewalMinor: Number.isFinite(renewal) && renewal > 0 ? renewal : null,
      currency,
      needsDocuments: attributes.is_require_document === true,
      featured: attributes.featured === true,
    });
  }

  /* Les extensions mises en avant d'abord (c'est la sélection commerciale), puis par prix. */
  tiers.sort((a, b) => Number(b.featured) - Number(a.featured) || (a.priceMinor ?? 0) - (b.priceMinor ?? 0));
  return { productId: product.id, currency, pricedAt, tiers, catalogueTotal };
}

/**
 * Extensions vérifiées en une recherche : celles mises en avant, plafonnées à 30 parce que DNA
 * refuse un lot plus large. Si aucune n'est marquée, on prend les 30 moins chères — jamais une
 * liste en dur.
 */
export function featuredTiers(tiers: DomainTier[]): DomainTier[] {
  const featured = tiers.filter((tier) => tier.featured);
  const pool = featured.length > 0 ? featured : tiers;
  return pool.slice(0, MAX_FEATURED);
}
