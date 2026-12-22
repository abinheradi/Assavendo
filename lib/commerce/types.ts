export type ProductType =
  | 'digital_download'
  | 'digital_license'
  | 'digital_subscription'
  | 'web_service'
  | 'physical_dropship'
  | 'bundle';

export type ProductStatus = 'draft' | 'pending_review' | 'published' | 'suspended' | 'archived';

export const PRODUCT_TYPES: ProductType[] = [
  'digital_download',
  'digital_license',
  'digital_subscription',
  'web_service',
  'physical_dropship',
  'bundle',
];

export const PRODUCT_STATUSES: ProductStatus[] = ['draft', 'pending_review', 'published', 'suspended', 'archived'];

export function isDigitalType(type: ProductType): boolean {
  return type === 'digital_download' || type === 'digital_license' || type === 'digital_subscription' || type === 'bundle';
}

export function isPhysicalType(type: ProductType): boolean {
  return type === 'physical_dropship';
}

export function isServiceType(type: ProductType): boolean {
  return type === 'web_service';
}

export type TierMode = 'all_units' | 'progressive';

export interface ProductRow {
  id: string;
  slug: string;
  sku: string | null;
  title_en: string;
  title_fr: string;
  description_en: string;
  description_fr: string;
  short_description_en: string;
  short_description_fr: string;
  product_type: ProductType;
  kind: string;
  status: ProductStatus;
  active: boolean;
  visible: boolean;
  b2b_only: boolean;
  category_id: string | null;
  base_price_minor: number | string;
  compare_at_price_minor: number | string | null;
  base_currency: string;
  unit_label: string;
  allow_fractional: boolean;
  min_order_quantity: number | string;
  order_multiple: number | string;
  max_order_quantity: number | string | null;
  pack_size: number | string;
  tier_mode: TierMode;
  track_inventory: boolean;
  backorder_allowed: boolean;
  inventory_count: number | null;
  supplier_id: string | null;
  weight_grams: number | null;
  /** Force une livraison même sur un type numérique (lot d'articles physiques). */
  requires_shipping: boolean;
  cost_price_minor: number | string | null;
  image_url: string | null;
  gallery: string[];
  tags: string[];
  tax_class: string;
  publish_at: string | null;
  unpublish_at: string | null;
  /** Category attributes and supplier parameters, key → value. */
  specs?: Record<string, unknown> | null;
  /** Some services need a value from the buyer (a domain name); null when they do not. */
  customer_input_kind?: 'domain' | 'text' | null;
  customer_input_label_fr?: string;
  customer_input_label_en?: string;
  customer_input_help_fr?: string;
  customer_input_help_en?: string;
  /** Supplier shipping facts: written at import, shown on the product page. */
  length_mm?: number | null;
  width_mm?: number | null;
  height_mm?: number | null;
  origin_country?: string | null;
  warranty_months?: number | null;
  processing_days?: number | null;
  hs_code?: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  categories?: { slug: string; name_en: string; name_fr: string } | { slug: string; name_en: string; name_fr: string }[] | null;
}

export interface VariantRow {
  id: string;
  product_id: string;
  name_en: string;
  name_fr: string;
  sku: string | null;
  price_override_minor: number | string | null;
  active: boolean;
  position: number;
  attributes: Record<string, unknown>;
}

export interface TierRow {
  id: string;
  product_id: string;
  variant_id: string | null;
  min_quantity: number | string;
  max_quantity: number | string | null;
  unit_price_minor: number | string;
}

/**
 * Réponse de `av_product_availability`.
 *
 * La fonction ne renvoie plus que la quantité réellement disponible (stock moins réservations,
 * plancher 0). Elle exposait `inventory_count` et `reserved_quantity` : le stock brut d'un
 * produit, y compris ses réservations en cours, était donc lisible par n'importe quel visiteur
 * via l'API publique — une information de gestion, pas une information de vitrine.
 */
export interface AvailabilityRow {
  product_id: string;
  available_quantity: number | string | null;
}

export interface CartItemRow {
  id: string;
  product_id: string;
  variant_id: string | null;
  line_key: string;
  quantity: number | string;
  /** Free value supplied by the buyer for this line (e.g. the domain to register). */
  customer_input?: string | null;
}

export interface CartState {
  id: string;
  currency: string;
  country_code: string | null;
  coupon_code: string | null;
  items: CartItemRow[];
  merged?: boolean;
}

export interface PublicSettings {
  base_currency: string;
  default_locale: string;
  enabled_locales: string[];
  quote_ttl_minutes: number;
  fx_margin_percent: number;
  display_rounding: string;
  tax_mode: string;
  coupons_stack_with_tiers: boolean;
  dropshipping_enabled: boolean;
  store_country: string;
  legal_name: string;
  company_number: string;
  registered_address: string;
  vat_number: string;
  contact_email: string;
  launch_scope: string;
  business_model: string;
  checkout_status: string;
  quote_country_hint: string;
}

export const DEFAULT_PUBLIC_SETTINGS: PublicSettings = {
  base_currency: 'USD',
  default_locale: 'fr',
  enabled_locales: ['fr', 'en'],
  quote_ttl_minutes: 15,
  fx_margin_percent: 0,
  display_rounding: 'none',
  tax_mode: 'manual_review_required',
  coupons_stack_with_tiers: false,
  dropshipping_enabled: false,
  store_country: 'GB',
  legal_name: '',
  company_number: '',
  registered_address: '',
  vat_number: '',
  contact_email: '',
  launch_scope: 'international',
  business_model: 'single_entity',
  checkout_status: 'test_mode_until_stripe_configured',
  quote_country_hint: 'GB',
};

export interface QuantityRule {
  min: number;
  max: number | null;
  multiple: number;
  allowFractional: boolean;
  unitLabel: string;
}

export function productQuantityRule(p: {
  min_order_quantity?: number | string;
  max_order_quantity?: number | string | null;
  order_multiple?: number | string;
  allow_fractional?: boolean;
  unit_label?: string;
}): QuantityRule {
  const min = Number(p.min_order_quantity ?? 1) || 1;
  const maxRaw = p.max_order_quantity;
  const max = maxRaw === null || maxRaw === undefined || maxRaw === '' ? null : Number(maxRaw);
  const multiple = Number(p.order_multiple ?? 1) || 1;
  return {
    min,
    max: max !== null && Number.isFinite(max) && max > 0 ? max : null,
    multiple,
    allowFractional: Boolean(p.allow_fractional),
    unitLabel: p.unit_label || 'unit',
  };
}
