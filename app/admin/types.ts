/* Shared types, constants and the store-settings form model for the admin console. */

export type TabId =
  | 'overview'
  | 'products'
  | 'orders'
  | 'messages'
  | 'alerts'
  | 'coupons'
  | 'customers'
  | 'suppliers'
  | 'ai'
  | 'shipping'
  | 'fulfillment'
  | 'settings'
  | 'security';

/** Runtime list of panels, used to validate the ?tab= value in the URL. */
export const TAB_IDS: TabId[] = [
  'overview',
  'products',
  'orders',
  'messages',
  'alerts',
  'coupons',
  'customers',
  'suppliers',
  'ai',
  'shipping',
  'fulfillment',
  'settings',
  'security',
];

export type Row = Record<string, any>;

export interface SettingRow {
  key: string;
  value: any;
  updated_at?: string | null;
}

export interface ProductRow extends Row {
  id: string;
  slug: string;
  sku: string | null;
  title_en: string;
  title_fr: string;
  product_type: string;
  kind?: string;
  status: string;
  visible: boolean;
  b2b_only: boolean;
  category_id: string | null;
  supplier_id: string | null;
  base_price_minor: number;
  compare_at_price_minor: number | null;
  base_currency: string;
  unit_label: string;
  min_order_quantity: number | string;
  order_multiple: number | string;
  max_order_quantity: number | string | null;
  pack_size: number | string;
  tier_mode?: string;
  allow_fractional?: boolean;
  track_inventory: boolean;
  backorder_allowed?: boolean;
  inventory_count: number | null;
  weight_grams?: number | null;
  cost_price_minor?: number | null;
  margin_percent?: number | string | null;
  tax_class?: string;
  tags?: string[];
  gallery?: string[];
  image_url: string | null;
  publish_at?: string | null;
  unpublish_at?: string | null;
  created_at?: string;
}

export interface OrderRow extends Row {
  id: string;
  order_number: string | null;
  status: string;
  payment_status: string;
  fulfillment_status: string;
  total_minor: number;
  base_currency: string;
  display_currency: string | null;
  display_total_minor: number | null;
  shipping_total_minor: number | null;
  discount_minor?: number | null;
  refunded_minor?: number | null;
  shipping_country: string | null;
  customer_email: string | null;
  locale: string | null;
  created_at: string;
}

export interface MessageRow extends Row {
  id: string;
  created_at: string;
  locale: string;
  name: string;
  email: string;
  phone?: string | null;
  website?: string | null;
  problem_slug?: string | null;
  problem_title?: string | null;
  test_tool?: string | null;
  test_target?: string | null;
  message: string;
  source: string;
  status: string;
  admin_note?: string | null;
}

export interface CustomerRow {
  id: string;
  email: string | null;
  full_name: string | null;
  role: string;
  preferred_locale: string | null;
  created_at: string;
  orders_count: number;
  paid_total_minor: number;
  last_order_at: string | null;
}

export interface AuditRow {
  id: number;
  actor_id: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  metadata: Record<string, any> | null;
  created_at: string;
}

export interface Stats {
  products: number;
  publishedProducts: number;
  orders: number;
  customers: number;
  paidOrders: number;
  revenue30BaseMinor: number;
  revenueTotalBaseMinor: number;
  pendingFulfilment: number;
  newMessages: number;
  activeSuppliers: number;
  activeZones: number;
}

export interface DashboardData {
  products: ProductRow[];
  suppliers: Row[];
  shippingZones: Row[];
  fulfillments: Row[];
  settings: SettingRow[];
  orders: OrderRow[];
  categories: Row[];
  coupons: Row[];
  quotes: Row[];
  contactRequests: MessageRow[];
  customers: CustomerRow[];
  audit: AuditRow[];
  stats: Stats;
  admin: { email: string };
}

export interface AdminCtx {
  data: DashboardData;
  settings: SettingsState;
  api: (path: string, method: string, body?: unknown) => Promise<any>;
  toast: (kind: 'success' | 'error' | 'info', message: string) => void;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  reload: () => Promise<void>;
  reloadSettings: () => Promise<void>;
  go: (tab: TabId) => void;
  uploadFile: (file: File, productId: string) => Promise<{ bucket: string; path: string; size: number; mime: string }>;
  uploadMedia: (file: File, productId: string) => Promise<{ url: string; path: string; contentType: string }>;
  signOut: () => Promise<void>;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

export const PRODUCT_TYPES: Array<[string, string]> = [
  ['digital_download', 'Digital download'],
  ['digital_license', 'Digital licence'],
  ['digital_subscription', 'Digital subscription'],
  ['web_service', 'Web service'],
  ['physical_dropship', 'Physical product (dropship)'],
  ['bundle', 'Bundle'],
];

export const PRODUCT_STATUSES: Array<[string, string]> = [
  ['draft', 'Draft'],
  ['pending_review', 'Pending review'],
  ['published', 'Published'],
  ['suspended', 'Suspended'],
  ['archived', 'Archived'],
];

export const ORDER_STATUSES = ['pending', 'paid', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded'];
export const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'refunded', 'partial_refund', 'disputed'];
export const FULFILLMENT_STATUSES = ['unfulfilled', 'partial', 'fulfilled', 'cancelled'];
export const MESSAGE_STATUSES = ['new', 'read', 'answered', 'archived'];
export const COUPON_APPLIES = [
  ['all', 'All products'],
  ['product_types', 'Selected product types'],
  ['categories', 'Selected categories'],
  ['products', 'Selected products'],
] as const;
export const TAX_CLASSES = ['standard', 'reduced', 'zero', 'exempt', 'digital', 'service'];
export const FULFILLMENT_NEXT: Record<string, string[]> = {
  pending: ['submitted', 'failed', 'cancelled'],
  submitted: ['accepted', 'failed', 'cancelled'],
  accepted: ['shipped', 'failed'],
  shipped: ['delivered', 'failed'],
  failed: ['submitted', 'cancelled'],
  delivered: [],
  cancelled: [],
};

export const SHIPPING_STATUS = ['pending', 'submitted', 'accepted', 'shipped', 'delivered', 'failed', 'cancelled'];

export function titleCase(value: string | null | undefined): string {
  const s = String(value ?? '').replaceAll('_', ' ').trim();
  if (!s) return '—';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function statusChipClass(value: string | null | undefined): string {
  const v = String(value ?? '').toLowerCase();
  if (['paid', 'active', 'delivered', 'published', 'fulfilled', 'answered', 'live'].includes(v)) return 'ok';
  if (['pending', 'draft', 'processing', 'paused', 'partial', 'pending_review', 'submitted', 'accepted', 'shipped', 'new', 'read', 'test_mode_until_stripe_configured'].includes(v)) return 'warn';
  if (['cancelled', 'refunded', 'failed', 'suspended', 'archived', 'partial_refund', 'disputed'].includes(v)) return 'danger';
  if (['unfulfilled', 'unpaid'].includes(v)) return 'muted';
  return 'muted';
}

/* -------------------------------------------------------------------------- */
/* Settings form model                                                         */
/* -------------------------------------------------------------------------- */

export interface SettingsState {
  base_currency: string;
  default_locale: string;
  enabled_locales: string[];
  fx_margin_percent: string;
  display_rounding: string;
  quote_ttl_minutes: string;
  reservation_ttl_minutes: string;
  default_margin_percent: string;
  tax_mode: string;
  checkout_status: string;
  quote_country_hint: string;
  dropshipping_enabled: boolean;
  coupons_stack_with_tiers: boolean;
  launch_scope: string;
  business_model: string;
  store_country: string;
  store_legal_name: string;
  store_company_number: string;
  store_registered_address: string;
  store_vat_number: string;
  store_vat_rate: string;
  store_contact_email: string;
  domain_nameservers: string;
  domain_default_period: string;
  domain_lock_after_register: boolean;
  domain_privacy_after_register: boolean;
  domain_renewal_horizon_days: string;
  /** Marge sur le tarif revendeur des extensions, en pourcentage. */
  domain_margin_percent: string;
}

export const DEFAULT_SETTINGS: SettingsState = {
  base_currency: 'USD',
  default_locale: 'fr',
  enabled_locales: ['fr', 'en'],
  fx_margin_percent: '0',
  display_rounding: 'none',
  quote_ttl_minutes: '15',
  reservation_ttl_minutes: '15',
  default_margin_percent: '0',
  tax_mode: 'manual_review_required',
  checkout_status: 'test_mode_until_stripe_configured',
  quote_country_hint: 'GB',
  dropshipping_enabled: false,
  coupons_stack_with_tiers: false,
  launch_scope: 'international',
  business_model: 'single_entity',
  store_country: 'GB',
  store_legal_name: '',
  store_company_number: '',
  store_registered_address: '',
  store_vat_number: '',
  store_vat_rate: '0',
  store_contact_email: '',
  domain_nameservers: 'tr.apiname.com,eu.apiname.com',
  domain_default_period: '1',
  domain_lock_after_register: true,
  domain_privacy_after_register: true,
  domain_renewal_horizon_days: '14',
  domain_margin_percent: '25',
};

function asText(value: unknown, fallback = ''): string {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return fallback;
}

function asBool(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

export function parseSettings(rows: SettingRow[] | undefined | null): SettingsState {
  const read = (key: string, fallback: unknown): unknown => {
    const found = (rows ?? []).find((r) => r.key === key);
    return found ? found.value : fallback;
  };
  const localesRaw = read('enabled_locales', ['fr', 'en']);
  const locales = Array.isArray(localesRaw)
    ? Array.from(new Set(localesRaw.filter((x): x is string => x === 'fr' || x === 'en')))
    : ['fr', 'en'];
  return {
    base_currency: asText(read('base_currency', 'USD'), 'USD').toUpperCase(),
    default_locale: asText(read('default_locale', 'fr'), 'fr'),
    enabled_locales: locales.length ? locales : ['fr', 'en'],
    fx_margin_percent: asText(read('fx_margin_percent', 0), '0'),
    display_rounding: asText(read('display_rounding', 'none'), 'none'),
    quote_ttl_minutes: asText(read('quote_ttl_minutes', 15), '15'),
    reservation_ttl_minutes: asText(read('reservation_ttl_minutes', 15), '15'),
    default_margin_percent: asText(read('default_margin_percent', 0), '0'),
    tax_mode: asText(read('tax_mode', 'manual_review_required'), 'manual_review_required'),
    checkout_status: asText(read('checkout_status', 'test_mode_until_stripe_configured'), 'test_mode_until_stripe_configured'),
    quote_country_hint: asText(read('quote_country_hint', 'GB'), 'GB').toUpperCase(),
    dropshipping_enabled: asBool(read('dropshipping_enabled', false)),
    coupons_stack_with_tiers: asBool(read('coupons_stack_with_tiers', false)),
    launch_scope: asText(read('launch_scope', 'international'), 'international'),
    business_model: asText(read('business_model', 'single_entity'), 'single_entity'),
    store_country: asText(read('store_country', 'GB'), 'GB').toUpperCase(),
    store_legal_name: asText(read('store_legal_name', '')),
    store_company_number: asText(read('store_company_number', '')),
    store_registered_address: asText(read('store_registered_address', '')),
    store_vat_number: asText(read('store_vat_number', '')),
    store_vat_rate: asText(read('store_vat_rate', 0), '0'),
    store_contact_email: asText(read('store_contact_email', '')),
    domain_nameservers: asText(read('domain_nameservers', 'tr.apiname.com,eu.apiname.com'), 'tr.apiname.com,eu.apiname.com'),
    domain_default_period: asText(read('domain_default_period', 1), '1'),
    domain_lock_after_register: asBool(read('domain_lock_after_register', true), true),
    domain_privacy_after_register: asBool(read('domain_privacy_after_register', true), true),
    domain_renewal_horizon_days: asText(read('domain_renewal_horizon_days', 14), '14'),
    domain_margin_percent: asText(read('domain_margin_percent', 25), '25'),
  };
}

function num(value: string): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** Canonical representation used for dirty detection and change payloads. */
export function canonicalSettings(state: SettingsState): Record<string, any> {
  return {
    base_currency: state.base_currency.trim().toUpperCase(),
    default_locale: state.default_locale,
    enabled_locales: [...state.enabled_locales].sort(),
    fx_margin_percent: num(state.fx_margin_percent),
    display_rounding: state.display_rounding,
    quote_ttl_minutes: Math.trunc(num(state.quote_ttl_minutes)),
    reservation_ttl_minutes: Math.trunc(num(state.reservation_ttl_minutes)),
    default_margin_percent: num(state.default_margin_percent),
    tax_mode: state.tax_mode,
    checkout_status: state.checkout_status,
    quote_country_hint: state.quote_country_hint.trim().toUpperCase(),
    dropshipping_enabled: state.dropshipping_enabled,
    coupons_stack_with_tiers: state.coupons_stack_with_tiers,
    launch_scope: state.launch_scope,
    business_model: state.business_model,
    store_country: state.store_country.trim().toUpperCase(),
    store_legal_name: state.store_legal_name.trim(),
    store_company_number: state.store_company_number.trim(),
    store_registered_address: state.store_registered_address.trim(),
    store_vat_number: state.store_vat_number.trim(),
    store_vat_rate: num(state.store_vat_rate),
    store_contact_email: state.store_contact_email.trim().toLowerCase(),
    domain_nameservers: state.domain_nameservers.trim().toLowerCase(),
    domain_default_period: Math.trunc(num(state.domain_default_period)),
    domain_lock_after_register: state.domain_lock_after_register,
    domain_privacy_after_register: state.domain_privacy_after_register,
    domain_renewal_horizon_days: Math.trunc(num(state.domain_renewal_horizon_days)),
    domain_margin_percent: num(state.domain_margin_percent),
  };
}

/** Keys edited through the settings form. Base currency is handled by the conversion flow. */
export const EDITABLE_SETTING_KEYS: Array<keyof SettingsState> = [
  'domain_nameservers',
  'domain_default_period',
  'domain_lock_after_register',
  'domain_privacy_after_register',
  'domain_renewal_horizon_days',
  'domain_margin_percent',
  'default_locale',
  'enabled_locales',
  'fx_margin_percent',
  'display_rounding',
  'quote_ttl_minutes',
  'reservation_ttl_minutes',
  'default_margin_percent',
  'tax_mode',
  'checkout_status',
  'quote_country_hint',
  'dropshipping_enabled',
  'coupons_stack_with_tiers',
  'launch_scope',
  'business_model',
  'store_country',
  'store_legal_name',
  'store_company_number',
  'store_registered_address',
  'store_vat_number',
  'store_contact_email',
];

export function changedSettingKeys(current: SettingsState, baseline: SettingsState): Array<keyof SettingsState> {
  const a = canonicalSettings(current);
  const b = canonicalSettings(baseline);
  return EDITABLE_SETTING_KEYS.filter((key) => JSON.stringify(a[key]) !== JSON.stringify(b[key]));
}

export function settingsPayload(current: SettingsState, keys: Array<keyof SettingsState>): Array<{ key: string; value: unknown }> {
  const canonical = canonicalSettings(current);
  return keys.map((key) => ({ key, value: canonical[key] }));
}

export interface SettingsErrors {
  [key: string]: string;
}

export function validateSettings(state: SettingsState, lang: 'en' | 'fr' = 'en'): SettingsErrors {
  const fr = lang === 'fr';
  const errors: SettingsErrors = {};
  if (!state.enabled_locales.length) errors.enabled_locales = fr ? 'Activez au moins une langue de la boutique.' : 'Enable at least one storefront language.';
  if (!state.enabled_locales.includes(state.default_locale)) {
    errors.default_locale = fr ? 'La langue par défaut doit faire partie des langues activées.' : 'The default language must be one of the enabled languages.';
  }
  const fx = Number(state.fx_margin_percent);
  if (!Number.isFinite(fx) || fx < 0 || fx > 50) errors.fx_margin_percent = fr ? 'Saisissez une valeur entre 0 et 50.' : 'Enter a value between 0 and 50.';
  const qttl = Number(state.quote_ttl_minutes);
  if (!Number.isInteger(qttl) || qttl < 1 || qttl > 240) errors.quote_ttl_minutes = fr ? 'Saisissez un nombre entier de minutes entre 1 et 240.' : 'Enter a whole number of minutes between 1 and 240.';
  const rttl = Number(state.reservation_ttl_minutes);
  if (!Number.isInteger(rttl) || rttl < 5 || rttl > 120) errors.reservation_ttl_minutes = fr ? 'Saisissez un nombre entier de minutes entre 5 et 120.' : 'Enter a whole number of minutes between 5 and 120.';
  const margin = Number(state.default_margin_percent);
  if (!Number.isFinite(margin) || margin < 0 || margin > 500) errors.default_margin_percent = fr ? 'Saisissez une valeur entre 0 et 500.' : 'Enter a value between 0 and 500.';
  if (!/^[A-Z]{2}$/.test(state.store_country.trim())) errors.store_country = fr ? 'Utilisez un code pays ISO à deux lettres.' : 'Use a two-letter ISO country code.';
  if (!/^[A-Z]{2}$/.test(state.quote_country_hint.trim())) errors.quote_country_hint = fr ? 'Utilisez un code pays ISO à deux lettres.' : 'Use a two-letter ISO country code.';
  if (state.store_legal_name.trim().length > 200) errors.store_legal_name = fr ? '200 caractères maximum.' : '200 characters maximum.';
  if (state.store_company_number.trim().length > 40) errors.store_company_number = fr ? '40 caractères maximum.' : '40 characters maximum.';
  if (state.store_registered_address.trim().length > 400) errors.store_registered_address = fr ? '400 caractères maximum.' : '400 characters maximum.';
  if (state.store_vat_number.trim().length > 40) errors.store_vat_number = fr ? '40 caractères maximum.' : '40 characters maximum.';
  const email = state.store_contact_email.trim();
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email))) {
    errors.store_contact_email = fr ? 'Saisissez une adresse e-mail valide (nom@domaine.tld).' : 'Enter a valid email address (name@domain.tld).';
  }
  return errors;
}

export function lastSettingsUpdate(rows: SettingRow[] | undefined | null): string | null {
  let latest: string | null = null;
  for (const row of rows ?? []) {
    if (row.updated_at && (!latest || row.updated_at > latest)) latest = row.updated_at;
  }
  return latest;
}
