'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Locale } from '../../lib/i18n';
import { formatMinor } from '../../lib/format';
import { DEFAULT_PUBLIC_SETTINGS, type PublicSettings } from '../../lib/commerce/types';
import { detectCountry } from '../../lib/geo-detect';
import type { ShippingChoice } from '../../lib/shipping/types';

export interface CartLineClient {
  key: string;
  itemId: string;
  productId: string;
  variantId: string | null;
  slug: string;
  sku: string | null;
  title: string;
  variantName: string | null;
  type: string;
  image: string | null;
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
  tierMode: string;
  currency: string;
  availableQuantity: number | null;
  physical: boolean;
  supplierId: string | null;
  /** Value supplied by the buyer (domain name), already normalised server-side. */
  customerInput: string | null;
  customerInputKind: 'domain' | 'text' | null;
  customerInputLabel: string;
  customerInputHelp: string;
  issues: Array<{ code: string; severity: string; lineKey?: string; params?: Record<string, string | number> }>;
}

export interface ShippingGroupClient {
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

export interface CartPricingClient {
  currency: string;
  baseCurrency: string;
  countryCode: string | null;
  fxRate: number;
  appliedRate: number;
  fxSource: string;
  fxRateAt: string | null;
  fxAvailable: boolean;
  merged?: boolean;
  lines: CartLineClient[];
  issues: Array<{ code: string; severity: string; lineKey?: string; params?: Record<string, string | number> }>;
  shippingGroups: ShippingGroupClient[];
  subtotalMinor: number;
  discountMinor: number;
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
  display: { subtotalMinor: number; discountMinor: number; shippingMinor: number; taxMinor: number; totalMinor: number };
  appliedCoupon: { code: string; kind: string; label: string } | null;
  couponRejected: { code: string; reason: string } | null;
  itemCount: number;
}

interface StoreContextValue {
  locale: Locale;
  currency: string;
  baseCurrency: string;
  country: string | null;
  rate: number;
  appliedRate: number;
  rateAt: string | null;
  fxAvailable: boolean;
  theme: 'light' | 'dark';
  pricing: CartPricingClient | null;
  cartBusy: boolean;
  /** True while the delivery country is being saved and re-priced. */
  countryBusy: boolean;
  cartOpen: boolean;
  searchOpen: boolean;
  setCartOpen: (open: boolean) => void;
  setSearchOpen: (open: boolean) => void;
  setTheme: (theme: 'light' | 'dark') => void;
  setCurrency: (currency: string) => Promise<void>;
  setCountry: (country: string | null) => Promise<void>;
  addToCart: (productId: string, quantity: number, variantId?: string | null, customerInput?: string | null) => Promise<{ ok: boolean; error?: string }>;
  updateLine: (itemId: string, quantity: number) => Promise<void>;
  /** Saves the buyer's value on an existing line (domain name), with server-side validation. */
  setLineInput: (itemId: string, customerInput: string | null) => Promise<{ ok: boolean; error?: string }>;
  removeLine: (itemId: string) => Promise<void>;
  clearCart: () => Promise<void>;
  applyCoupon: (code: string | null) => Promise<void>;
  refreshCart: () => Promise<void>;
  formatPrice: (baseMinor: number | null | undefined, currency?: string) => string;
  /** Converts a base-currency amount into the display currency (minor units). */
  convertFromBase: (baseMinor: number | null | undefined) => number;
  /** Converts an amount from any currency into the display currency (minor units). */
  convertMinor: (amountMinor: number | null | undefined, fromCurrency: string | null | undefined) => number;
  /** The shipping service the buyer picked, kept across pages until checkout. */
  shippingChoice: ShippingChoice | null;
  setShippingChoice: (choice: ShippingChoice | null) => void;
  onCurrencyChange?: (currency: string) => void;
  settings: PublicSettings;
}

const StoreContext = createContext<StoreContextValue | null>(null);

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}

const COUNTRY_LOCALE_KEY = 'av_country';
const CURRENCY_LOCALE_KEY = 'av_currency';
/* The currency is stored together with the country it was chosen for: a euro choice made six
   months ago must not survive a move to another country. */
const CURRENCY_COUNTRY_KEY = 'av_currency_country';
const THEME_KEY = 'av_theme';
const SHIPPING_KEY = 'av_shipping_choice';
const SHIPPING_COUNTRY_KEY = 'av_shipping_choice_country';

/** One year cookie so the *next* server render already knows the visitor's country. */
function writeCountryCookie(country: string | null): void {
  try {
    document.cookie = country
      ? `av_country=${country}; path=/; max-age=31536000; samesite=lax`
      : 'av_country=; path=/; max-age=0; samesite=lax';
  } catch {
    // cookie blocked: the client-side detection still applies for this visit
  }
}

/** Reads one of our own cookies (the server used to hand the country back; the shell is cached now). */
function readCookie(name: string): string | null {
  try {
    const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function StoreProvider({
  locale,
  initialCurrency,
  initialCountry,
  initialSettings,
  children,
}: {
  locale: Locale;
  initialCurrency?: string;
  initialCountry?: string | null;
  initialSettings?: PublicSettings;
  children: React.ReactNode;
}) {
  const [settings, setSettings] = useState<PublicSettings>(initialSettings ?? DEFAULT_PUBLIC_SETTINGS);
  const [currency, setCurrencyState] = useState(initialCurrency || initialSettings?.base_currency || 'USD');
  const [baseCurrency, setBaseCurrency] = useState(initialCurrency || 'USD');
  const [country, setCountryState] = useState<string | null>(initialCountry ?? null);
  const [rate, setRate] = useState(1);
  const [appliedRate, setAppliedRate] = useState(1);
  const [rateAt, setRateAt] = useState<string | null>(null);
  const [fxAvailable, setFxAvailable] = useState(true);
  const [theme, setThemeState] = useState<'light' | 'dark'>('light');
  const [pricing, setPricing] = useState<CartPricingClient | null>(null);
  const [countryBusy, setCountryBusy] = useState(false);
  const [cartBusy, setCartBusy] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [shippingChoice, setShippingChoiceState] = useState<ShippingChoice | null>(null);
  const bootstrapped = useRef(false);

  const applyConfig = useCallback((cfg: {
    currency?: string; baseCurrency?: string; appliedRate?: number; rate?: number;
    rateAt?: string | null; source?: string; fxAvailable?: boolean; country?: string | null;
  }) => {
    if (cfg.currency) setCurrencyState(cfg.currency);
    if (cfg.baseCurrency) setBaseCurrency(cfg.baseCurrency);
    if (typeof cfg.appliedRate === 'number' && Number.isFinite(cfg.appliedRate)) setAppliedRate(cfg.appliedRate);
    if (typeof cfg.rate === 'number' && Number.isFinite(cfg.rate)) setRate(cfg.rate);
    if (cfg.rateAt !== undefined) setRateAt(cfg.rateAt);
    if (typeof cfg.fxAvailable === 'boolean') setFxAvailable(cfg.fxAvailable);
    if (cfg.country !== undefined) setCountryState(cfg.country);
  }, []);

  /* A shipping choice belongs to a destination: the same carrier name does not mean the same
     service (or the same price) for another country, so it is dropped when the country changes. */
  useEffect(() => {
    try {
      const raw = readStored(SHIPPING_KEY);
      const storedFor = readStored(SHIPPING_COUNTRY_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { method?: string; carrier?: string } | null;
      if (!parsed || (parsed.method !== 'supplier' && parsed.method !== 'express') || typeof parsed.carrier !== 'string') return;
      if (storedFor && country && storedFor !== country) return;
      setShippingChoiceState({ method: parsed.method, carrier: parsed.carrier });
    } catch {
      // ignore malformed storage
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setShippingChoice = useCallback((choice: ShippingChoice | null) => {
    setShippingChoiceState(choice);
    try {
      if (!choice) {
        window.localStorage.removeItem(SHIPPING_KEY);
        window.localStorage.removeItem(SHIPPING_COUNTRY_KEY);
        return;
      }
      window.localStorage.setItem(SHIPPING_KEY, JSON.stringify(choice));
      window.localStorage.setItem(SHIPPING_COUNTRY_KEY, country ?? '');
    } catch {
      // ignore storage failure
    }
  }, [country]);

  const loadConfig = useCallback(async (nextCurrency: string | null, nextCountry: string | null) => {
    const params = new URLSearchParams();
    if (nextCurrency) params.set('currency', nextCurrency);
    if (nextCountry) params.set('country', nextCountry);
    try {
      const res = await fetch(`/api/config?${params.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (res.ok) applyConfig(data);
    } catch {
      // keep previous config
    }
  }, [applyConfig]);

  const refreshCart = useCallback(async () => {
    try {
      const res = await fetch(`/api/cart?locale=${locale}`, { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data.pricing) setPricing(data.pricing as CartPricingClient);
    } catch {
      // ignore transient errors
    }
  }, [locale]);

  // Boot: stored theme, detected/stored country & currency, cart hydration.
  useEffect(() => {
    if (bootstrapped.current) return;
    bootstrapped.current = true;
    const storedTheme = readStored(THEME_KEY);
    const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    const nextTheme = storedTheme === 'dark' || storedTheme === 'light' ? storedTheme : prefersDark ? 'dark' : 'light';
    setThemeState(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    const storedCountry = readStored(COUNTRY_LOCALE_KEY);
    const storedCurrency = readStored(CURRENCY_LOCALE_KEY);
    const storedCurrencyCountry = readStored(CURRENCY_COUNTRY_KEY);
    /* Time zone first: a carrier or VPN can make the IP say "France" to a buyer in Tanzania. */
    const detected = detectCountry();
    const cookieCountry = readCookie(COUNTRY_LOCALE_KEY);
    const country = storedCountry ?? detected ?? cookieCountry ?? initialCountry ?? null;
    writeCountryCookie(country);
    /* A currency chosen for another country is ignored, so prices follow the real location. */
    const keepCurrency = storedCurrency && storedCurrencyCountry === (country ?? '') ? storedCurrency : null;
    void loadConfig(keepCurrency, country);
    void refreshCart();
  }, [initialCountry, loadConfig, refreshCart]);

  /* La coquille du document est servie une seule fois, en français, pour rester cachable —
     mais un lecteur d'écran et un traducteur lisent l'attribut `lang` du DOM. On le remet donc
     dans la langue réellement affichée dès que le client est monté. */
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  // Keep cart in sync with account sign-in/out (server merges guest cart on login).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshCart();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refreshCart]);

  const setTheme = useCallback((next: 'light' | 'dark') => {
    setThemeState(next);
    document.documentElement.dataset.theme = next;
    try {
      window.localStorage.setItem(THEME_KEY, next);
    } catch {
      // ignore storage failure
    }
  }, []);

  const cartAction = useCallback(async (body: Record<string, unknown>) => {
    setCartBusy(true);
    try {
      const res = await fetch(`/api/cart?locale=${locale}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) return { ok: false, error: String(data.error || 'Error') };
      if (data.pricing) setPricing(data.pricing as CartPricingClient);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error' };
    } finally {
      setCartBusy(false);
    }
  }, [locale]);

  const setCurrency = useCallback(async (next: string) => {
    if (!/^[A-Z]{3}$/.test(next)) return;
    setCurrencyState(next);
    try {
      window.localStorage.setItem(CURRENCY_LOCALE_KEY, next);
      window.localStorage.setItem(CURRENCY_COUNTRY_KEY, country ?? '');
    } catch {
      // ignore
    }
    await loadConfig(next, country);
    if (pricing) await cartAction({ action: 'currency', currency: next });
  }, [cartAction, country, loadConfig, pricing]);

  const setCountry = useCallback(async (next: string | null) => {
    /* The select and the shipping total update immediately: waiting for the
       round-trip made the chosen country look unselected for a few seconds. */
    const previous = country;
    setCountryState(next);
    setCountryBusy(true);
    try {
      if (next) window.localStorage.setItem(COUNTRY_LOCALE_KEY, next);
      else window.localStorage.removeItem(COUNTRY_LOCALE_KEY);
      writeCountryCookie(next);
    } catch {
      // ignore
    }
    const result = await cartAction({ action: 'country', country: next });
    if (!result.ok) setCountryState(previous);
    setCountryBusy(false);
  }, [cartAction, country]);

  /* The cart is quoted in ONE currency: the visitor's. Without this the cart stayed in the
     currency of the session that created it (usually USD) while the shop displayed the local one,
     so the summary mixed both (a converted amount printed with the base symbol). */
  const currencySync = useRef<string | null>(null);
  useEffect(() => {
    if (!pricing || !currency) return;
    if (String(pricing.currency || '').toUpperCase() === currency.toUpperCase()) return;
    if (currencySync.current === currency) return;
    currencySync.current = currency;
    void cartAction({ action: 'currency', currency });
  }, [pricing, currency, cartAction]);

  /* The detected country also becomes the cart's delivery country (shipping zones and prices
     depend on it). Runs once, and only when the cart has no country yet. */
  const countrySynced = useRef(false);
  useEffect(() => {
    if (countrySynced.current || !pricing || !country) return;
    countrySynced.current = true;
    if (pricing.countryCode) return;
    void setCountry(country);
  }, [pricing, country, setCountry]);

  const addToCart = useCallback(async (productId: string, quantity: number, variantId: string | null = null, customerInput: string | null = null) => {
    const result = await cartAction({ action: 'add', productId, variantId, quantity, customerInput });
    if (result.ok) setCartOpen(true);
    return result;
  }, [cartAction]);

  /* One conversion routine for the whole storefront: an amount is displayed in the visitor's
     currency, whatever currency it was quoted in (supplier quotes are always in the base one). */
  const convertMinor = useCallback((amountMinor: number | null | undefined, fromCurrency: string | null | undefined) => {
    const valueMinor = Number(amountMinor ?? 0);
    const from = String(fromCurrency || baseCurrency).toUpperCase();
    if (from === currency) return Math.round(valueMinor);
    return Math.round(valueMinor * appliedRate * 10 ** (currencyExponentSafe(currency) - currencyExponentSafe(from)));
  }, [appliedRate, baseCurrency, currency]);

  const value = useMemo<StoreContextValue>(() => ({
    locale,
    settings,
    currency,
    baseCurrency,
    country,
    rate,
    appliedRate,
    rateAt,
    fxAvailable,
    theme,
    pricing,
    cartBusy,
    countryBusy,
    cartOpen,
    searchOpen,
    setCartOpen,
    setSearchOpen,
    setTheme,
    setCurrency,
    setCountry,
    addToCart,
    updateLine: async (itemId, quantity) => { await cartAction({ action: 'set', itemId, quantity }); },
    setLineInput: (itemId, customerInput) => cartAction({ action: 'input', itemId, customerInput }),
    removeLine: async (itemId) => { await cartAction({ action: 'remove', itemId }); },
    clearCart: async () => { await cartAction({ action: 'clear' }); },
    applyCoupon: async (code) => { await cartAction({ action: 'coupon', code }); },
    refreshCart,
    convertFromBase: (baseMinor) => convertMinor(baseMinor, baseCurrency),
    convertMinor,
    shippingChoice,
    setShippingChoice,
    formatPrice: (amountMinor, currencyOverride) => formatMinor(convertMinor(amountMinor, currencyOverride), currency, locale),
  }), [
    locale, settings, currency, baseCurrency, country, rate, appliedRate, rateAt, fxAvailable, theme, pricing,
    cartBusy, cartOpen, searchOpen, setTheme, setCurrency, setCountry, addToCart, cartAction, refreshCart,
    shippingChoice, setShippingChoice, convertMinor,
  ]);

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

function currencyExponentSafe(currencyCode: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency: currencyCode }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}
