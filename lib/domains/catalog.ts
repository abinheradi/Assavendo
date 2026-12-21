/**
 * Grille de vente des extensions.
 *
 * Un seul principe : **le prix vient de DomainNameAPI**, jamais d'une saisie manuelle. La
 * passerelle Render lit la liste de prix revendeur (`/v1/products/tlds`), on applique la marge
 * configurée, et le résultat est écrit sur la variante de l'extension. Une extension que DNA
 * ne tarife pas est retirée de la vente : on ne peut pas livrer ce qu'on ne sait pas facturer.
 *
 * Tant que la synchronisation n'a pas abouti, aucune extension n'a de prix et rien n'est
 * achetable. C'est volontaire : mieux vaut « tarifs indisponibles » qu'un prix inventé.
 *
 * Le produit « nom de domaine » reste une ligne technique (il porte les variantes, donc les
 * prix, et le tunnel de commande existant), mais il n'est plus listé dans la boutique : le
 * client achète depuis l'écran « Domaines ».
 */
import { createAdminClient, createPublicClient, isSupabaseConfigured } from '../supabase/admin';
import { fetchTldCatalogueDetailed, type TldPrice } from './dna';
import { salePriceMinor } from './pricing';

export const DOMAIN_SLUG = 'nom-de-domaine';

/** Marge appliquée au tarif revendeur. 0 par défaut : le prix de vente suit le coût DNA. */
const DEFAULT_MARGIN = 0;
/* Une grille de prix ne bouge pas d'une minute à l'autre ; inutile d'interroger DNA à chaque
   recherche. La passerelle garde elle-même la liste une heure. */
const SYNC_TTL_MS = 10 * 60 * 1000;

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
}

export interface DomainOffer {
  productId: string | null;
  currency: string;
  pricedAt: string | null;
  tiers: DomainTier[];
}

export interface SyncResult {
  ok: boolean;
  reason?: 'not_configured' | 'product_missing' | 'gateway_unavailable';
  /** Raison précise de l'échec : code renvoyé par la passerelle, statut HTTP, suspension. */
  detail?: string;
  status?: number;
  priceGroup?: string | null;
  accountSuspended?: boolean;
  currency?: string;
  updated?: number;
  dropped?: number;
}

function tldOfName(name: string | null | undefined, attributes: Record<string, unknown> | null): string {
  const attribute = attributes && typeof attributes === 'object' ? attributes.tld : null;
  const raw = typeof attribute === 'string' && attribute ? attribute : name || '';
  return String(raw).replace(/^\./, '').toLowerCase().trim();
}

function costOf(catalogue: Map<string, TldPrice>, tld: string): TldPrice | null {
  const entry = catalogue.get(tld);
  if (!entry || typeof entry.registerPrice !== 'number' || !Number.isFinite(entry.registerPrice)) return null;
  return entry;
}

let lastSync: { at: number; result: SyncResult } = { at: 0, result: { ok: false } };
let inflight: Promise<SyncResult> | null = null;

/**
 * Aligne les variantes du produit domaine sur la grille DNA.
 *
 * Idempotent et sûr en concurrence : deux appels simultanés partagent la même exécution, et
 * un échec ne modifie rien (on ne supprime pas un prix valide parce que DNA n'a pas répondu).
 */
export async function syncDomainPrices(force = false): Promise<SyncResult> {
  /* Un succès se garde dix minutes ; un échec une minute seulement, pour ne pas laisser une
     panne passagère bloquer les prix pendant dix minutes. */
  const ttl = lastSync.result.ok ? SYNC_TTL_MS : 60_000;
  if (!force && Date.now() - lastSync.at < ttl) return lastSync.result;
  if (inflight) return inflight;

  inflight = (async (): Promise<SyncResult> => {
    const done = (result: SyncResult): SyncResult => {
      lastSync = { at: Date.now(), result };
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
      return done({
        ok: false,
        reason: 'gateway_unavailable',
        currency,
        error: undefined,
        detail: fetched.error ?? 'unknown',
        status: fetched.status,
        priceGroup: fetched.priceGroup ?? null,
        accountSuspended: fetched.accountSuspended === true,
      } as SyncResult);
    }
    const catalogue = fetched.items;

    const byTld = new Map<string, TldPrice>();
    for (const entry of catalogue) byTld.set(String(entry.name || '').replace(/^\./, '').toLowerCase(), entry);

    const { data: variants } = await sb
      .from('product_variants')
      .select('id, name_en, name_fr, price_override_minor, active, attributes')
      .eq('product_id', product.id);

    const margin = marginPercent();
    const pricedAt = new Date().toISOString().slice(0, 10);
    let updated = 0;
    let dropped = 0;
    let cheapest: number | null = null;

    for (const variant of variants ?? []) {
      const attributes = (variant.attributes && typeof variant.attributes === 'object' ? variant.attributes : {}) as Record<string, unknown>;
      const tld = tldOfName(variant.name_en || variant.name_fr, attributes);
      if (!tld) continue;
      const cost = costOf(byTld, tld);
      if (!cost) {
        /* DNA ne vend pas cette extension : on la retire plutôt que de garder un prix qui ne
           correspond à rien. Le nom reste cherchable ailleurs, la ligne n'est simplement plus
           proposée à l'achat. */
        if (variant.active !== false) {
          await sb.from('product_variants').update({ active: false }).eq('id', variant.id);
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
        trustee_included: cost.isTrusteeRequired === true,
        cost_renew_minor: cost.renewPrice != null ? Math.round(Number(cost.renewPrice) * 100) : null,
        priced_at: pricedAt,
        priced_currency: currency,
        price_source: 'domainnameapi',
        is_require_document: cost.isRequireDocument === true,
      };
      const unchanged =
        variant.active !== false
        && Number(variant.price_override_minor) === price
        && Number(attributes.renewal_minor ?? NaN) === Number(renewal ?? NaN);
      if (unchanged) {
        cheapest = cheapest === null || price < cheapest ? price : cheapest;
        continue;
      }
      const { error } = await sb
        .from('product_variants')
        .update({ price_override_minor: price, active: true, attributes: nextAttributes })
        .eq('id', variant.id);
      if (error) {
        console.error('Domain price update failed', tld, error.message);
        continue;
      }
      updated += 1;
      cheapest = cheapest === null || price < cheapest ? price : cheapest;
    }

    if (cheapest !== null) {
      const metadata = (product.metadata && typeof product.metadata === 'object' ? product.metadata : {}) as Record<string, unknown>;
      await sb
        .from('products')
        .update({
          base_price_minor: cheapest,
          metadata: { ...metadata, price_source: 'domainnameapi', priced_at: pricedAt, priced_currency: currency },
          updated_at: new Date().toISOString(),
        })
        .eq('id', product.id);
    }

    return done({ ok: true, currency, updated, dropped, priceGroup: fetched.priceGroup ?? null });
  })().catch((error) => {
    console.error('Domain price sync failed', error instanceof Error ? error.message : 'unknown');
    inflight = null;
    lastSync = { at: Date.now(), result: { ok: false } };
    return { ok: false } as SyncResult;
  });

  return inflight;
}

/** Dernier résultat de synchronisation : sert au diagnostic admin, pas au rendu client. */
export function lastSyncResult(): { at: number; result: SyncResult } {
  return lastSync;
}

/** Grille vendable telle qu'elle est en base (donc telle que le tunnel la facture). */
export async function loadDomainOffer(): Promise<DomainOffer> {
  if (!isSupabaseConfigured()) return { productId: null, currency: 'USD', pricedAt: null, tiers: [] };
  const sb = createPublicClient();
  const { data: product } = await sb
    .from('products')
    .select('id, base_currency, status, metadata')
    .eq('slug', DOMAIN_SLUG)
    .maybeSingle();
  if (!product || product.status !== 'published') {
    return { productId: null, currency: 'USD', pricedAt: null, tiers: [] };
  }

  const { data: variants } = await sb
    .from('product_variants')
    .select('id, name_en, name_fr, price_override_minor, attributes, position')
    .eq('product_id', product.id)
    .eq('active', true)
    .order('position');

  const currency = String(product.base_currency || 'USD').toUpperCase();
  const tiers: DomainTier[] = [];
  let pricedAt: string | null = null;

  for (const variant of variants ?? []) {
    const attributes = (variant.attributes && typeof variant.attributes === 'object' ? variant.attributes : {}) as Record<string, unknown>;
    const tld = tldOfName(variant.name_en || variant.name_fr, attributes);
    if (!/^[a-z0-9-]{2,24}$/.test(tld)) continue;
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
    });
  }

  tiers.sort((a, b) => (a.priceMinor ?? 0) - (b.priceMinor ?? 0));
  return { productId: product.id, currency, pricedAt, tiers };
}
