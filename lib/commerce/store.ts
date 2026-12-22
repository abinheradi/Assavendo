import { unstable_cache } from 'next/cache';
import { createAdminClient, createPublicClient, isSupabaseConfigured } from '../supabase/admin';
import { createClient as createCookieClient } from '../supabase/server';
import { getFxRate } from '../rates';
import { pickZoneForCountry } from './regions';
import { expressRateMinor, normalizeStepGrams, shippedWeightGrams } from '../shipping/rates';
import { publicImageUrl } from '../media/public-image';
import { currencyExponent } from '../money';
import {
  DEFAULT_PUBLIC_SETTINGS,
  isDigitalType,
  isPhysicalType,
  isServiceType,
  productQuantityRule,
  type AvailabilityRow,
  type CartState,
  type ProductRow,
  type PublicSettings,
  type TierRow,
  type VariantRow,
} from './types';
import {
  applyDisplayRounding,
  convertMinor,
  evaluateCoupon,
  tieredPrice,
  validateQuantity,
  type CouponLine,
  type CouponLike,
  type Issue,
  type TierBreakdown,
} from './pricing';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

async function loadPublicSettings(): Promise<PublicSettings> {
  if (!isSupabaseConfigured()) return DEFAULT_PUBLIC_SETTINGS;
  try {
    const sb = createPublicClient();
    const { data, error } = await sb.rpc('av_public_settings');
    if (error || !data) return DEFAULT_PUBLIC_SETTINGS;
    return { ...DEFAULT_PUBLIC_SETTINGS, ...(data as Partial<PublicSettings>) };
  } catch {
    return DEFAULT_PUBLIC_SETTINGS;
  }
}

/** Store settings change rarely: caching removes one database call per page bootstrap. */
export const getPublicSettings = unstable_cache(loadPublicSettings, ['store:settings:v1'], {
  revalidate: 60,
  tags: ['settings'],
});

export interface CatalogProduct extends ProductRow {
  variants: VariantRow[];
  tiers: TierRow[];
  availableQuantity: number | null;
}

const PUBLISHED_SELECT =
  'id,slug,sku,title_en,title_fr,description_en,description_fr,short_description_en,short_description_fr,product_type,kind,status,active,visible,b2b_only,category_id,base_price_minor,compare_at_price_minor,base_currency,unit_label,allow_fractional,min_order_quantity,order_multiple,max_order_quantity,pack_size,tier_mode,track_inventory,backorder_allowed,inventory_count,supplier_id,weight_grams,requires_shipping,length_mm,width_mm,height_mm,origin_country,warranty_months,processing_days,hs_code,cost_price_minor,image_url,gallery,video_urls,tags,tax_class,publish_at,unpublish_at,specs,metadata,customer_input_kind,customer_input_label_fr,customer_input_label_en,customer_input_help_fr,customer_input_help_en,created_at,updated_at,categories(slug,name_en,name_fr)';

/** Loads published products with active variants, quantity tiers and live availability. */
async function loadPublishedCatalog(): Promise<CatalogProduct[]> {
  if (!isSupabaseConfigured()) return [];
  const sb = createPublicClient();
  const nowIso = new Date().toISOString();
  const { data: products, error } = await sb
    .from('products')
    .select(PUBLISHED_SELECT)
    .eq('status', 'published')
    .eq('visible', true)
    .eq('b2b_only', false)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error || !products) return [];
  const visible = (products as unknown as ProductRow[]).filter(
    (p) => (!p.publish_at || p.publish_at <= nowIso) && (!p.unpublish_at || p.unpublish_at > nowIso),
  );
  if (!visible.length) return [];
  const ids = visible.map((p) => p.id);
  const [variantsRes, tiersRes, availabilityRes] = await Promise.all([
    sb.from('product_variants').select('id,product_id,name_en,name_fr,sku,price_override_minor,active,position,attributes').in('product_id', ids).eq('active', true).order('position'),
    sb.from('product_price_tiers').select('id,product_id,variant_id,min_quantity,max_quantity,unit_price_minor').in('product_id', ids),
    /* La disponibilité est calculée par une fonction : la vue `product_availability` ne pouvait
       pas voir les réservations sous RLS et annonçait un stock plus élevé qu'il ne l'était. */
    sb.rpc('av_product_availability', { p_ids: ids }),
  ]);
  const variants = (variantsRes.data ?? []) as VariantRow[];
  const tiers = (tiersRes.data ?? []) as TierRow[];
  const availability = new Map<string, AvailabilityRow>(
    ((availabilityRes.data ?? []) as AvailabilityRow[]).map((a) => [a.product_id, a]),
  );
  return visible.map((p) => {
    const av = availability.get(p.id);
    let quantity: number | null = null;
    if (p.track_inventory) {
      /* La fonction renvoie déjà la quantité disponible (stock − réservations). Si elle ne
         répond pas pour ce produit, on retombe sur le stock connu du produit, sans réservations
         (elles sont alors invisibles) : c'est le seul repli dont on dispose. */
      const available = av ? Number(av.available_quantity ?? 0) : Number(p.inventory_count ?? 0);
      quantity = p.backorder_allowed ? null : Math.max(0, Math.floor(available));
    }
    /* Photos and videos are capped separately: slicing the merged list at 20 used to drop
       every video as soon as a listing had twenty pictures. */
    const photos = (Array.isArray(p.gallery) ? p.gallery : []).filter((item): item is string => typeof item === 'string');
    const videos = (Array.isArray((p as unknown as { video_urls?: unknown }).video_urls)
      ? ((p as unknown as { video_urls: string[] }).video_urls)
      : []
    ).filter((item): item is string => typeof item === 'string' && /^https?:\/\//i.test(item));
    return {
      ...p,
      /* Supplier CDN pictures are rewritten to our own media route before they reach the markup:
         the marketplace hostname must never appear in the shop, the page source or og:image. */
      gallery: [...photos.slice(0, 20).map((url) => publicImageUrl(url) ?? url), ...videos.slice(0, 6)],
      tags: Array.isArray(p.tags) ? p.tags : [],
      metadata: p.metadata ?? {},
      variants: variants.filter((v) => v.product_id === p.id),
      tiers: tiers.filter((t) => t.product_id === p.id),
      availableQuantity: quantity,
    };
  });
}

export interface StoreCategory {
  id: string;
  slug: string;
  name_en: string;
  name_fr: string;
  parent_id: string | null;
  active: boolean;
  sort_order: number;
  /** Category role: what a listing in it is, and which characteristics it documents. */
  product_type?: string | null;
  unit_label?: string | null;
  attribute_schema?: unknown;
}

/** All active categories — roots and subcategories — for the storefront filters. */
/**
 * Public storefront reads are cached for a minute: the catalogue is identical for
 * every visitor, so this removes 4 database round-trips per page view (and keeps
 * the site responsive on mobile networks) without serving stale prices for long.
 */
export const getPublishedCatalog = unstable_cache(loadPublishedCatalog, ['store:catalog:v1'], {
  revalidate: 60,
  tags: ['catalog'],
});

/**
 * Slugs vendus hors catalogue. Le nom de domaine n'est plus une fiche produit : le client
 * cherche puis achète depuis l'écran « Domaines ». Le produit reste en base parce qu'il porte
 * les variantes (donc les prix) dont le tunnel de commande a besoin — il n'est simplement
 * jamais listé, ni indexé, ni accessible par son URL.
 */
const INTERNAL_SLUGS = new Set(['nom-de-domaine']);

function withoutInternal(catalog: CatalogProduct[]): CatalogProduct[] {
  return catalog.filter((product) => !INTERNAL_SLUGS.has(product.slug));
}

async function loadListedCatalog(): Promise<CatalogProduct[]> {
  return withoutInternal(await loadPublishedCatalog());
}

/** Catalogue des pages publiques : sans les lignes techniques. */
export const getListedCatalog = unstable_cache(loadListedCatalog, ['store:catalog:listed:v1'], {
  revalidate: 60,
  tags: ['catalog'],
});

/** Catalogue complet, lignes techniques comprises : réservé au calcul des paniers. */
export const getPricingCatalog = unstable_cache(loadPublishedCatalog, ['store:catalog:pricing:v1'], {
  revalidate: 60,
  tags: ['catalog'],
});

async function loadStoreCategories(): Promise<StoreCategory[]> {
  if (!isSupabaseConfigured()) return [];
  const sb = createPublicClient();
  const { data, error } = await sb
    .from('categories')
    .select('id,slug,name_en,name_fr,parent_id,active,sort_order,product_type,unit_label,attribute_schema')
    .eq('active', true)
    .order('sort_order');
  if (error || !data) return [];
  return data as StoreCategory[];
}

export const getStoreCategories = unstable_cache(loadStoreCategories, ['store:categories:v1'], {
  revalidate: 300,
  tags: ['categories'],
});

export function categoryOf(p: ProductRow): { slug: string; name_en: string; name_fr: string } | null {
  const c = p.categories;
  if (!c) return null;
  return Array.isArray(c) ? c[0] ?? null : c;
}

export function localizedTitle(p: { title_fr: string; title_en: string }, locale: string): string {
  return locale === 'fr' ? p.title_fr || p.title_en : p.title_en || p.title_fr;
}

/** Serializes a catalog product for the storefront (no secrets, localized fields). */
export function publicProduct(p: CatalogProduct, locale: string) {
  const variants = p.variants.map((v) => {
    /* A domain is sold for one year and renewed at a different price: the variant carries it,
       so the picker can state it instead of hiding it in the small print. */
    const attrs = (v.attributes && typeof v.attributes === 'object' ? v.attributes : {}) as Record<string, unknown>;
    const renewal = Number(attrs.renewal_minor);
    return {
      id: v.id,
      name: locale === 'fr' ? v.name_fr || v.name_en : v.name_en || v.name_fr,
      sku: v.sku,
      priceMinor: v.price_override_minor === null ? null : Number(v.price_override_minor),
      renewalMinor: Number.isFinite(renewal) && renewal > 0 ? renewal : null,
      currency: p.base_currency,
    };
  });
  const baseUnitMinor = Number(p.base_price_minor);
  const tiers = p.tiers
    .filter((t) => t.variant_id === null)
    .map((t) => ({
      min: Number(t.min_quantity),
      max: t.max_quantity === null ? null : Number(t.max_quantity),
      unitPriceMinor: Number(t.unit_price_minor),
    }))
    .sort((a, b) => a.min - b.min);
  const compare = p.compare_at_price_minor === null ? null : Number(p.compare_at_price_minor);
  return {
    id: p.id,
    slug: p.slug,
    sku: p.sku,
    categoryId: p.category_id,
    specs: p.specs && typeof p.specs === 'object' && !Array.isArray(p.specs) ? (p.specs as Record<string, string>) : {},
    type: p.product_type,
    /* Products that need the buyer's own value (a domain name) say so here, with their own
       wording, so the product page can render the right field. */
    customerInputKind: p.customer_input_kind ?? null,
    customerInputLabel: locale === 'fr'
      ? p.customer_input_label_fr || p.customer_input_label_en || ''
      : p.customer_input_label_en || p.customer_input_label_fr || '',
    customerInputHelp: locale === 'fr'
      ? p.customer_input_help_fr || p.customer_input_help_en || ''
      : p.customer_input_help_en || p.customer_input_help_fr || '',
    title: localizedTitle(p, locale),
    shortDescription: locale === 'fr' ? p.short_description_fr || p.description_fr : p.short_description_en || p.description_en,
    description: locale === 'fr' ? p.description_fr : p.description_en,
    category: categoryOf(p),
    image: publicImageUrl(p.image_url) ?? null,
    gallery: p.gallery.map((url) => publicImageUrl(url) ?? url),
    basePriceMinor: baseUnitMinor,
    compareAtPriceMinor: compare && compare > baseUnitMinor ? compare : null,
    baseCurrency: p.base_currency,
    unitLabel: p.unit_label,
    minOrderQuantity: Number(p.min_order_quantity),
    orderMultiple: Number(p.order_multiple),
    maxOrderQuantity: p.max_order_quantity === null ? null : Number(p.max_order_quantity),
    allowFractional: p.allow_fractional,
    packSize: Number(p.pack_size) || 1,
    tierMode: p.tier_mode,
    tiers,
    variants,
    /* Shipping facts: the buyer must see the weight, the size, where it ships from and how long
       handling takes before choosing the delivery country. */
    supplierId: p.supplier_id,
    weightGrams: p.weight_grams ?? null,
    dimensions: p.length_mm || p.width_mm || p.height_mm
      ? { lengthMm: p.length_mm ?? null, widthMm: p.width_mm ?? null, heightMm: p.height_mm ?? null }
      : null,
    originCountry: p.origin_country ?? null,
    shippingOrigins: Array.isArray((p.metadata ?? {}).supplier_shipping_origins)
      ? ((p.metadata as Record<string, unknown>).supplier_shipping_origins as unknown[]).filter((code): code is string => typeof code === 'string' && /^[A-Z]{2}$/.test(code))
      : [],
    warrantyMonths: p.warranty_months ?? null,
    processingDays: p.processing_days ?? null,
    trackInventory: p.track_inventory,
    availableQuantity: p.availableQuantity,
    backorderAllowed: p.backorder_allowed,
    taxClass: p.tax_class,
    tags: p.tags,
    createdAt: p.created_at,
  };
}

export interface PricedLine {
  key: string;
  itemId: string;
  productId: string;
  variantId: string | null;
  slug: string;
  sku: string | null;
  title: string;
  variantName: string | null;
  type: ProductRow['product_type'];
  image: string | null;
  categoryId: string | null;
  quantity: number;
  unitLabel: string;
  minOrderQuantity: number;
  orderMultiple: number;
  maxOrderQuantity: number | null;
  packSize: number;
  listUnitPriceMinor: number;
  effectiveUnitPriceMinor: number;
  lineTotalMinor: number;
  savedMinor: number;
  tierApplied: boolean;
  appliedTier: { min: number; max: number | null; unitPriceMinor: number } | null;
  nextTier: { min: number; unitPriceMinor: number; remaining: number } | null;
  tierMode: 'all_units' | 'progressive';
  currency: string;
  availableQuantity: number | null;
  physical: boolean;
  /** Unit weight in grams (parcel weight = weight × quantity). */
  weightGrams: number | null;
  supplierId: string | null;
  serviceRequiresBrief: boolean;
  /** Value supplied by the buyer for this line, already normalised by the database. */
  customerInput: string | null;
  /** Set when the product requires such a value, so the cart can offer the field. */
  customerInputKind: 'domain' | 'text' | null;
  customerInputLabel: string;
  customerInputHelp: string;
  issues: Issue[];
}

export interface ShippingGroup {
  key: string;
  type: 'digital' | 'service' | 'physical';
  supplierId: string | null;
  supplierName: string | null;
  lineKeys: string[];
  subtotalMinor: number;
  shippingMinor: number;
  freeShipping: boolean;
  minDays: number | null;
  maxDays: number | null;
  destinationCountry: string | null;
}

export interface CartPricing {
  cartId: string | null;
  currency: string;
  baseCurrency: string;
  countryCode: string | null;
  fxRate: number;
  appliedRate: number;
  fxSource: string;
  fxRateAt: string | null;
  fxMarginPercent: number;
  fxAvailable: boolean;
  merged: boolean;
  lines: PricedLine[];
  issues: Issue[];
  shippingGroups: ShippingGroup[];
  subtotalMinor: number;
  discountMinor: number;
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
  display: {
    subtotalMinor: number;
    discountMinor: number;
    shippingMinor: number;
    taxMinor: number;
    totalMinor: number;
  };
  appliedCoupon: { code: string; kind: string; label: string } | null;
  couponRejected: { code: string; reason: string } | null;
  itemCount: number;
}

/** A carrier the buyer picked at checkout, already quoted (supplier rate or express zone). */
export interface ShippingOverride {
  supplierId: string | null;
  amountMinor: number;
  minDays: number | null;
  maxDays: number | null;
  /** Carrier name, kept on the shipping group and the order. */
  carrier: string | null;
  method: 'supplier' | 'express';
}

interface PricedCartInput {
  cart: CartState;
  catalog: CatalogProduct[];
  locale: string;
  settings: PublicSettings;
  coupon?: CouponLike | null;
  couponContext?: { customerRedemptions?: number; hasPriorPaidOrder?: boolean };
  precomputedFx?: { rate: number; source: string; rateAt: string | null } | null;
  shippingOverride?: ShippingOverride | null;
}

/**
 * Pure cart pricing engine: every amount is recomputed server-side from catalog data.
 * Coupon stacking, quantity tiers, MOQ/multiples, deliverability and shipping are all derived
 * from database rows — never from browser-supplied prices.
 */
export async function priceCart(input: PricedCartInput): Promise<CartPricing> {
  const { cart, catalog, locale, settings } = input;
  const byId = new Map(catalog.map((p) => [p.id, p]));
  const issues: Issue[] = [];
  const currency = /^[A-Z]{3}$/.test(cart.currency) ? cart.currency : settings.base_currency;
  const countryCode = cart.country_code && /^[A-Z]{2}$/.test(cart.country_code) ? cart.country_code : null;

  let baseCurrency = settings.base_currency;
  const bases = new Set<string>();
  const lines: PricedLine[] = [];

  for (const item of cart.items) {
    const product = byId.get(item.product_id);
    const lineKey = item.line_key;
    if (!product) {
      issues.push({ code: 'product_unavailable', severity: 'error', lineKey });
      continue;
    }
    bases.add(product.base_currency.toUpperCase());
    const variant = item.variant_id ? product.variants.find((v) => v.id === item.variant_id) ?? null : null;
    if (item.variant_id && !variant) {
      issues.push({ code: 'variant_unavailable', severity: 'error', lineKey });
      continue;
    }
    const quantity = Number(item.quantity);
    const customerInput = item.customer_input ? String(item.customer_input) : null;
    const rule = productQuantityRule(product);
    const lineIssues: Issue[] = [];
    const validity = validateQuantity(rule, quantity);
    if (!validity.ok) {
      lineIssues.push({ code: validity.code, severity: 'error', lineKey, params: { ...validity.params, suggestion: validity.suggestion } });
    }
    if (product.availableQuantity !== null && quantity > product.availableQuantity) {
      lineIssues.push({
        code: product.availableQuantity > 0 ? 'insufficient_stock' : 'out_of_stock',
        severity: 'error',
        lineKey,
        params: { available: product.availableQuantity },
      });
    }
    /* Un domaine est facturé au prix de SON extension, lu chez DNA. Sans ce prix (grille pas
       encore synchronisée, extension retirée), on bloque la ligne au lieu de retomber sur le
       prix d'appel du produit, qui n'est qu'un affichage. */
    if (product.slug === 'nom-de-domaine' && (variant?.price_override_minor === null || variant?.price_override_minor === undefined)) {
      issues.push({ code: 'price_unavailable', severity: 'error', lineKey });
      continue;
    }
    const unitBase = variant?.price_override_minor !== null && variant?.price_override_minor !== undefined
      ? Number(variant.price_override_minor)
      : Number(product.base_price_minor);
    const tiers = product.tiers.filter((t) => (t.variant_id ?? null) === (item.variant_id ?? null));
    const breakdown: TierBreakdown = tieredPrice(unitBase, tiers, validity.ok ? quantity : rule.min, product.tier_mode);
    const tierApplied = breakdown.savedMinor > 0 || breakdown.appliedTier !== null;
    /* A service that needs a domain cannot be priced without it: the line stays in the cart
       but blocks checkout until the buyer fills the field. */
    if (product.customer_input_kind && !customerInput) {
      lineIssues.push({ code: 'customer_input_required', severity: 'error', lineKey });
    }
    const slug = product.slug;
    lines.push({
      key: lineKey,
      itemId: item.id,
      productId: product.id,
      variantId: variant?.id ?? null,
      slug,
      sku: variant?.sku ?? product.sku,
      title: localizedTitle(product, locale),
      variantName: variant ? (locale === 'fr' ? variant.name_fr || variant.name_en : variant.name_en || variant.name_fr) : null,
      type: product.product_type,
      image: publicImageUrl(product.image_url) ?? null,
      categoryId: product.category_id,
      quantity,
      unitLabel: product.unit_label,
      minOrderQuantity: rule.min,
      orderMultiple: rule.multiple,
      maxOrderQuantity: rule.max,
      packSize: Number(product.pack_size) || 1,
      listUnitPriceMinor: Math.round(unitBase),
      effectiveUnitPriceMinor: breakdown.effectiveUnitPriceMinor,
      lineTotalMinor: breakdown.amountMinor,
      savedMinor: breakdown.savedMinor,
      tierApplied,
      appliedTier: breakdown.appliedTier,
      nextTier: breakdown.nextTier,
      tierMode: product.tier_mode,
      currency: product.base_currency.toUpperCase(),
      availableQuantity: product.availableQuantity,
      /* Le type donne la règle générale ; le drapeau couvre le lot qui contient du physique. */
      physical: product.requires_shipping === true || isPhysicalType(product.product_type),
      weightGrams: product.weight_grams ?? null,
      supplierId: product.supplier_id,
      serviceRequiresBrief: isServiceType(product.product_type),
      customerInput,
      customerInputKind: (product.customer_input_kind ?? null) as 'domain' | 'text' | null,
      customerInputLabel: locale === 'fr'
        ? product.customer_input_label_fr || product.customer_input_label_en || ''
        : product.customer_input_label_en || product.customer_input_label_fr || '',
      customerInputHelp: locale === 'fr'
        ? product.customer_input_help_fr || product.customer_input_help_en || ''
        : product.customer_input_help_en || product.customer_input_help_fr || '',
      issues: lineIssues,
    });
    issues.push(...lineIssues);
  }

  if (bases.size > 1) {
    issues.push({ code: 'mixed_base_currencies', severity: 'error' });
  }
  if (bases.size === 1) baseCurrency = Array.from(bases)[0];

  const subtotalMinor = lines.reduce((sum, l) => sum + l.lineTotalMinor, 0);

  // Coupon evaluation in accounting currency (base).
  let discountMinor = 0;
  let appliedCoupon: CartPricing['appliedCoupon'] = null;
  let couponRejected: CartPricing['couponRejected'] = null;
  const couponCode = cart.coupon_code ? cart.coupon_code.toUpperCase() : null;
  if (couponCode && input.coupon) {
    const couponLines: CouponLine[] = lines.map((l) => ({
      key: l.key,
      productId: l.productId,
      productType: l.type,
      categoryId: l.categoryId,
      lineTotalMinor: l.lineTotalMinor,
      tierApplied: l.tierApplied,
    }));
    const result = evaluateCoupon(input.coupon, couponLines, {
      baseCurrency,
      customerRedemptions: input.couponContext?.customerRedemptions,
      hasPriorPaidOrder: input.couponContext?.hasPriorPaidOrder,
    });
    if (result.ok) {
      discountMinor = result.discountMinor;
      appliedCoupon = {
        code: input.coupon.code,
        kind: input.coupon.kind,
        label: locale === 'fr' ? input.coupon.description_fr || input.coupon.code : input.coupon.description_en || input.coupon.code,
      };
    } else {
      couponRejected = { code: input.coupon.code, reason: result.code };
      issues.push({ code: result.code, severity: 'warning', params: { code: input.coupon.code } });
    }
  } else if (couponCode && !input.coupon) {
    couponRejected = { code: couponCode, reason: 'coupon_not_found' };
    issues.push({ code: 'coupon_not_found', severity: 'warning', params: { code: couponCode } });
  }

  // Shipping and fulfillment groups.
  const physicalLines = lines.filter((l) => l.physical);
  const groups: ShippingGroup[] = [];
  const digitalLines = lines.filter((l) => isDigitalType(l.type));
  const serviceLines = lines.filter((l) => isServiceType(l.type));
  const addGroup = (g: ShippingGroup) => groups.push(g);
  if (digitalLines.length) {
    addGroup({
      key: 'digital',
      type: 'digital',
      supplierId: null,
      supplierName: null,
      lineKeys: digitalLines.map((l) => l.key),
      subtotalMinor: digitalLines.reduce((s, l) => s + l.lineTotalMinor, 0),
      shippingMinor: 0,
      freeShipping: true,
      minDays: 0,
      maxDays: 0,
      destinationCountry: null,
    });
  }
  if (serviceLines.length) {
    addGroup({
      key: 'service',
      type: 'service',
      supplierId: null,
      supplierName: null,
      lineKeys: serviceLines.map((l) => l.key),
      subtotalMinor: serviceLines.reduce((s, l) => s + l.lineTotalMinor, 0),
      shippingMinor: 0,
      freeShipping: true,
      minDays: null,
      maxDays: null,
      destinationCountry: null,
    });
  }

  let shippingMinor = 0;
  const override = input.shippingOverride ?? null;
  if (physicalLines.length && override) {
    /* The buyer chose a carrier: its quoted price replaces the zone rule, and the group keeps the
       transit times and the carrier name the checkout displays and the order stores. */
    const overridden = physicalLines.filter((line) => !override.supplierId || line.supplierId === override.supplierId);
    const supplierId = override.supplierId;
    const lines = overridden.length ? overridden : physicalLines;
    shippingMinor += override.amountMinor;
    addGroup({
      key: `physical:${supplierId ?? 'any'}`,
      type: 'physical',
      supplierId,
      supplierName: null,
      lineKeys: lines.map((l) => l.key),
      subtotalMinor: lines.reduce((sum, l) => sum + l.lineTotalMinor, 0),
      shippingMinor: override.amountMinor,
      freeShipping: override.amountMinor === 0,
      minDays: override.minDays,
      maxDays: override.maxDays,
      destinationCountry: countryCode,
    });
  } else if (physicalLines.length) {
    if (!countryCode) {
      issues.push({ code: 'shipping_country_required', severity: 'error' });
    } else {
      const supplierIds = Array.from(new Set(physicalLines.map((l) => l.supplierId).filter((s): s is string => Boolean(s))));
      if (supplierIds.length !== new Set(physicalLines.map((l) => l.supplierId)).size || supplierIds.includes(null as unknown as string)) {
        issues.push({ code: 'physical_missing_supplier', severity: 'error' });
      }
      const sb = createPublicClient();
      const [{ data: zones }, { data: suppliers }] = await Promise.all([
        sb
          .from('shipping_zones')
          .select('id,supplier_id,name,country_codes,amount_minor,price_per_kg_minor,billing_step_grams,base_currency,min_delivery_days,max_delivery_days,free_shipping_threshold_minor')
          .eq('active', true)
          .in('supplier_id', supplierIds.length ? supplierIds : ['00000000-0000-0000-0000-000000000000']),
        sb.from('suppliers').select('id,name,status').in('id', supplierIds.length ? supplierIds : ['00000000-0000-0000-0000-000000000000']),
      ]);
      const supplierNames = new Map((suppliers ?? []).map((s: { id: string; name: string }) => [s.id, s.name]));
      for (const supplierId of supplierIds) {
        const linesForSupplier = physicalLines.filter((l) => l.supplierId === supplierId);
        const supplierSubtotal = linesForSupplier.reduce((s, l) => s + l.lineTotalMinor, 0);
        /* A specific zone always wins over a worldwide one: "Tanzania $3" still applies
           next to "ALL $9", and ALL only serves the destinations nobody priced. */
        const matches = pickZoneForCountry(((zones ?? []) as Array<{
          id: string; supplier_id: string; name: string; country_codes: string[]; amount_minor: number | string;
          price_per_kg_minor: number | string | null; billing_step_grams: number | string | null;
          base_currency: string; min_delivery_days: number; max_delivery_days: number; free_shipping_threshold_minor: number | string | null;
        }>).filter((z) => z.supplier_id === supplierId), countryCode);
        if (matches.length !== 1) {
          issues.push({
            code: matches.length ? 'shipping_zone_ambiguous' : 'shipping_unavailable',
            severity: 'error',
            params: { supplier: supplierNames.get(supplierId) ?? supplierId },
          });
          addGroup({
            key: `physical:${supplierId}`,
            type: 'physical',
            supplierId,
            supplierName: supplierNames.get(supplierId) ?? null,
            lineKeys: linesForSupplier.map((l) => l.key),
            subtotalMinor: supplierSubtotal,
            shippingMinor: 0,
            freeShipping: false,
            minDays: null,
            maxDays: null,
            destinationCountry: countryCode,
          });
          continue;
        }
        const zone = matches[0];
        /* Express rules are billed on the real parcel weight: every line counts its quantity. */
        const weight = shippedWeightGrams(
          linesForSupplier.map((line) => ({ weightGrams: line.weightGrams, quantity: line.quantity })),
        );
        const zoneAmount = expressRateMinor(
          {
            baseMinor: Number(zone.amount_minor),
            pricePerKgMinor: Number(zone.price_per_kg_minor ?? 0),
            stepGrams: normalizeStepGrams(zone.billing_step_grams),
          },
          weight.grams,
        );
        const threshold = zone.free_shipping_threshold_minor === null ? null : Number(zone.free_shipping_threshold_minor);
        const freeShipping = threshold !== null && supplierSubtotal >= threshold;
        const zoneShipping = freeShipping ? 0 : zoneAmount;
        shippingMinor += zoneShipping;
        addGroup({
          key: `physical:${supplierId}`,
          type: 'physical',
          supplierId,
          supplierName: supplierNames.get(supplierId) ?? null,
          lineKeys: linesForSupplier.map((l) => l.key),
          subtotalMinor: supplierSubtotal,
          shippingMinor: zoneShipping,
          freeShipping,
          minDays: Number(zone.min_delivery_days),
          maxDays: Number(zone.max_delivery_days),
          destinationCountry: countryCode,
        });
      }
    }
  }

  // FX: convert to display currency using the live rate + FX margin.
  const sameCurrency = currency === baseCurrency;
  let fxRate = 1;
  let fxSource = 'same-currency';
  let fxRateAt: string | null = null;
  let fxAvailable = true;
  if (!sameCurrency) {
    try {
      const fx = input.precomputedFx ?? (await getFxRate(baseCurrency, currency));
      fxRate = fx.rate;
      fxSource = fx.source;
      fxRateAt = fx.rateAt;
    } catch {
      fxAvailable = false;
      fxRate = 1;
      fxSource = 'unavailable';
      issues.push({ code: 'fx_unavailable', severity: 'warning', params: { currency } });
    }
  }
  const fxMarginPercent = Number(settings.fx_margin_percent ?? 0) || 0;
  const appliedRate = fxRate * (1 + fxMarginPercent / 100);
  const convert = (minor: number) => {
    if (!fxAvailable && !sameCurrency) return minor;
    return convertMinor(minor, baseCurrency, currency, appliedRate);
  };

  const rawDisplaySubtotal = Math.max(0, convert(subtotalMinor));
  const rawDisplayDiscount = Math.min(rawDisplaySubtotal, Math.max(0, convert(discountMinor)));
  const rawDisplayShipping = Math.max(0, convert(shippingMinor));
  const taxMinor = 0; // Tax engine is intentionally manual until a tax provider is validated (CDC §3.6).
  /* Charm rounding exists to make *converted* foreign prices readable. Applied to
     the store's own currency it made the sticker price differ from the amount
     actually charged (19.98 shown, 18.00 charged), so it is skipped there: the
     price shown is always the price paid. */
  const rounding = sameCurrency ? 'none' : settings.display_rounding;
  const displaySubtotalMinor = applyDisplayRounding(rawDisplaySubtotal, currency, rounding);
  const displayDiscountMinor = rawDisplayDiscount;
  const displayShippingMinor = applyDisplayRounding(rawDisplayShipping, currency, rounding);
  const displayTaxMinor = 0;
  const displayTotalMinor = Math.max(0, displaySubtotalMinor - displayDiscountMinor + displayShippingMinor + displayTaxMinor);
  const totalMinor = Math.max(0, subtotalMinor - discountMinor + shippingMinor + taxMinor);

  return {
    cartId: cart.id,
    currency,
    baseCurrency,
    countryCode,
    fxRate,
    appliedRate,
    fxSource,
    fxRateAt,
    fxMarginPercent,
    fxAvailable,
    merged: Boolean(cart.merged),
    lines,
    issues,
    shippingGroups: groups,
    subtotalMinor,
    discountMinor,
    shippingMinor,
    taxMinor,
    totalMinor,
    display: {
      subtotalMinor: displaySubtotalMinor,
      discountMinor: displayDiscountMinor,
      shippingMinor: displayShippingMinor,
      taxMinor: displayTaxMinor,
      totalMinor: displayTotalMinor,
    },
    appliedCoupon,
    couponRejected,
    itemCount: lines.length,
  };
}

function rpcErrorMessage(error: { message?: string } | null): string {
  const message = error?.message ?? 'RPC failed';
  const match = message.match(/[a-z_]+/i);
  return match ? match[0] : message;
}

/** Builds a Supabase client suitable for cart RPCs: cookie-auth when signed in, anon otherwise. */
async function cartClient() {
  try {
    const server = await createCookieClient();
    const { data } = await server.auth.getUser();
    if (data?.user) return server;
  } catch {
    // no session cookie context -> fall through to anon client
  }
  return createPublicClient();
}

export async function readCart(token: string | null): Promise<CartState | null> {
  if (!isSupabaseConfigured()) return null;
  if (!isUuid(token)) return null;
  const sb = await cartClient();
  const { data, error } = await sb.rpc('av_cart_get', { p_token: token });
  if (error || !data) return null;
  return data as CartState;
}

export async function cartMutation(
  action: 'add' | 'set' | 'input' | 'remove' | 'clear' | 'currency' | 'country' | 'coupon',
  token: string | null,
  payload: Record<string, unknown>,
): Promise<{ cart?: CartState; error?: string }> {
  if (!isSupabaseConfigured()) return { error: 'not_configured' };
  if (!isUuid(token)) return { error: 'cart_token_required' };
  const sb = await cartClient();
  const rpc = {
    add: ['av_cart_add', { p_token: token, p_product_id: payload.productId, p_variant_id: payload.variantId ?? null, p_quantity: payload.quantity, p_customer_input: payload.customerInput ?? null }],
    set: ['av_cart_set_line', { p_token: token, p_item_id: payload.itemId, p_quantity: payload.quantity }],
    input: ['av_cart_set_input', { p_token: token, p_item_id: payload.itemId, p_input: payload.customerInput ?? null }],
    remove: ['av_cart_remove', { p_token: token, p_item_id: payload.itemId }],
    clear: ['av_cart_clear', { p_token: token }],
    currency: ['av_cart_set_currency', { p_token: token, p_currency: payload.currency }],
    country: ['av_cart_set_country', { p_token: token, p_country: payload.country ?? null }],
    coupon: ['av_cart_set_coupon', { p_token: token, p_code: payload.code ?? null }],
  } as const;
  const [fn, args] = rpc[action];
  const { data, error } = await sb.rpc(fn, args as never);
  if (error) return { error: rpcErrorMessage(error) };
  return { cart: data as CartState };
}

export async function loadCoupon(code: string | null): Promise<CouponLike | null> {
  if (!code || !isSupabaseConfigured()) return null;
  /* Lecture serveur uniquement : la fonction n'est plus exécutable avec la clé anonyme, sans quoi
     n'importe qui pouvait interroger la base de codes en direct. */
  const sb = createAdminClient();
  const { data, error } = await sb.rpc('av_get_coupon', { p_code: code });
  if (error || !data) return null;
  return data as CouponLike;
}

export interface CartWithPricing {
  cart: CartState;
  pricing: CartPricing;
  settings: PublicSettings;
}

/** Loads a cart from the database and prices it entirely server-side. */
export async function getCartWithPricing(
  token: string | null,
  locale: string,
  options?: { shippingOverride?: ShippingOverride | null },
): Promise<CartWithPricing | null> {
  const [cart, settings] = await Promise.all([readCart(token), getPublicSettings()]);
  if (!cart) return null;
  const [catalog, coupon] = await Promise.all([getPricingCatalog(), loadCoupon(cart.coupon_code)]);
  let couponContext: { customerRedemptions?: number; hasPriorPaidOrder?: boolean } | undefined;
  if (coupon && isSupabaseConfigured()) {
    try {
      const session = await cartClient();
      const { data: userData } = await session.auth.getUser();
      const email = userData?.user?.email ?? null;
      if (email) {
        /* L'e-mail vient de la session ; la lecture, elle, passe par le rôle serveur : ces deux
           fonctions prennent un e-mail en paramètre et ne doivent pas être joignables en direct,
           sinon elles servent à savoir qui a déjà commandé. */
        const sb = createAdminClient();
        const [{ data: count }, { data: prior }] = await Promise.all([
          sb.rpc('av_coupon_customer_redemptions', { p_coupon_id: coupon.id, p_email: email }),
          sb.rpc('av_has_prior_paid_order', { p_email: email }),
        ]);
        couponContext = {
          customerRedemptions: typeof count === 'number' ? count : undefined,
          hasPriorPaidOrder: Boolean(prior),
        };
      }
    } catch {
      couponContext = undefined;
    }
  }
  const pricing = await priceCart({
    cart,
    catalog,
    locale,
    settings,
    coupon,
    couponContext,
    shippingOverride: options?.shippingOverride ?? null,
  });
  return { cart, pricing, settings };
}

/** Converts a display-currency minor amount back to base currency minor units. */
export function displayToBaseMinor(displayMinor: number, currency: string, baseCurrency: string, appliedRate: number): number {
  if (currency === baseCurrency) return Math.round(displayMinor);
  const expDiff = 10 ** (currencyExponent(baseCurrency) - currencyExponent(currency));
  return appliedRate > 0 ? Math.round((displayMinor * expDiff) / appliedRate) : 0;
}

export interface StoreShippingZone {
  id: string;
  supplier_id: string;
  name: string;
  country_codes: string[] | null;
  amount_minor: number;
  price_per_kg_minor: number;
  billing_step_grams: number;
  base_currency: string;
  min_delivery_days: number | null;
  max_delivery_days: number | null;
  free_shipping_threshold_minor: number | null;
}

/**
 * Active shipping rules, per supplier. The product page shows the delivery windows a buyer can
 * actually get: without this the listing promised nothing and a destination with no rule failed
 * at checkout instead of being announced beforehand.
 */
async function loadShippingZones(): Promise<StoreShippingZone[]> {
  if (!isSupabaseConfigured()) return [];
  try {
    const sb = createPublicClient();
    const { data, error } = await sb
      .from('shipping_zones')
      .select('id,supplier_id,name,country_codes,amount_minor,price_per_kg_minor,billing_step_grams,base_currency,min_delivery_days,max_delivery_days,free_shipping_threshold_minor')
      .eq('active', true)
      .order('amount_minor');
    if (error || !data) return [];
    return (data as unknown as StoreShippingZone[]).map((zone) => ({
      ...zone,
      amount_minor: Number(zone.amount_minor),
      price_per_kg_minor: Number(zone.price_per_kg_minor ?? 0),
      billing_step_grams: normalizeStepGrams(zone.billing_step_grams),
      min_delivery_days: zone.min_delivery_days === null ? null : Number(zone.min_delivery_days),
      max_delivery_days: zone.max_delivery_days === null ? null : Number(zone.max_delivery_days),
      free_shipping_threshold_minor: zone.free_shipping_threshold_minor === null ? null : Number(zone.free_shipping_threshold_minor),
    }));
  } catch {
    return [];
  }
}

/**
 * Shipping rules, uncached.
 *
 * A price change must reach the checkout immediately: a carrier edited by the operator, or a
 * weight rate, cannot wait for a cache entry to expire — the buyer would be quoted the old price.
 */
export async function getShippingZonesLive(): Promise<StoreShippingZone[]> {
  return loadShippingZones();
}

export const getShippingZones = unstable_cache(loadShippingZones, ['store:zones:v1'], {
  revalidate: 60,
  tags: ['shipping'],
});
