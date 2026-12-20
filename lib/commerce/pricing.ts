import { currencyExponent } from '../money';
import type { ProductType, QuantityRule, TierRow } from './types';

export type IssueSeverity = 'error' | 'warning' | 'info';

export interface Issue {
  code: string;
  severity: IssueSeverity;
  lineKey?: string;
  params?: Record<string, string | number>;
}

export interface TierBreakdown {
  mode: 'all_units' | 'progressive';
  /** Total amount in minor units for the requested quantity (before FX). */
  amountMinor: number;
  /** Effective unit price in minor units (rounded for display/reporting). */
  effectiveUnitPriceMinor: number;
  /** The highest tier reached, if any. */
  appliedTier: { min: number; max: number | null; unitPriceMinor: number } | null;
  /** Savings compared to the base unit price. */
  savedMinor: number;
  /** Next tier that would unlock at a higher quantity. */
  nextTier: { min: number; unitPriceMinor: number; remaining: number } | null;
}

export function normalizeTiers(tiers: TierRow[]): { min: number; max: number | null; unitPriceMinor: number }[] {
  return tiers
    .map((t) => ({
      min: Number(t.min_quantity),
      max: t.max_quantity === null || t.max_quantity === undefined ? null : Number(t.max_quantity),
      unitPriceMinor: Math.round(Number(t.unit_price_minor)),
    }))
    .filter((t) => Number.isFinite(t.min) && t.min > 0 && Number.isFinite(t.unitPriceMinor) && t.unitPriceMinor >= 0)
    .sort((a, b) => a.min - b.min);
}

/**
 * Computes the price of `quantity` units using the product's quantity tier grid.
 * - `all_units`: once a threshold is reached, every unit gets the tier's unit price (default).
 * - `progressive`: each tranche of quantity keeps its own price.
 */
export function tieredPrice(
  baseUnitMinor: number,
  rawTiers: TierRow[],
  quantity: number,
  mode: 'all_units' | 'progressive' = 'all_units',
): TierBreakdown {
  const tiers = normalizeTiers(rawTiers);
  const base = Math.max(0, Math.round(baseUnitMinor));
  const qty = Math.max(0, Number(quantity) || 0);

  if (!tiers.length || qty <= 0) {
    return {
      mode,
      amountMinor: Math.round(base * qty),
      effectiveUnitPriceMinor: base,
      appliedTier: null,
      savedMinor: 0,
      nextTier: tiers.length ? { min: tiers[0].min, unitPriceMinor: tiers[0].unitPriceMinor, remaining: Math.max(0, tiers[0].min - qty) } : null,
    };
  }

  if (mode === 'progressive') {
    // Each tranche of quantity keeps its own price; quantities below the first tier use the base price.
    let amount = 0;
    let cursor = 0; // quantity already priced
    let currentPrice = base;
    for (const tier of tiers) {
      if (cursor >= qty) break;
      if (cursor < tier.min) {
        const gap = Math.min(tier.min, qty) - cursor;
        amount += gap * currentPrice;
        cursor += gap;
      }
      const tierEnd = tier.max === null ? qty : Math.min(tier.max, qty);
      if (tierEnd > cursor) {
        amount += (tierEnd - cursor) * tier.unitPriceMinor;
        cursor = tierEnd;
      }
      currentPrice = tier.unitPriceMinor;
    }
    if (cursor < qty) amount += (qty - cursor) * currentPrice;
    const effective = Math.round(amount / qty);
    const next = tiers.find((t) => t.min > qty) ?? null;
    return {
      mode,
      amountMinor: Math.round(amount),
      effectiveUnitPriceMinor: effective,
      appliedTier: tiers.filter((t) => t.min <= qty).at(-1) ?? null,
      savedMinor: Math.max(0, Math.round(qty * base - amount)),
      nextTier: next ? { min: next.min, unitPriceMinor: next.unitPriceMinor, remaining: next.min - qty } : null,
    };
  }

  // all_units mode: pick the highest tier whose range includes the quantity.
  let applied: { min: number; max: number | null; unitPriceMinor: number } | null = null;
  for (const tier of tiers) {
    if (qty < tier.min) break;
    if (tier.max !== null && qty > tier.max) continue;
    applied = tier;
  }
  // If quantity is beyond the last tier's max but tiers are open-ended, fall back to the last reached tier.
  if (!applied) {
    const reached = tiers.filter((t) => t.min <= qty);
    applied = reached.length ? reached[reached.length - 1] : null;
  }
  const unit = applied ? applied.unitPriceMinor : base;
  const amount = Math.round(unit * qty);
  const nextTierCandidate = tiers.find((t) => t.min > qty) ?? null;
  return {
    mode,
    amountMinor: amount,
    effectiveUnitPriceMinor: unit,
    appliedTier: applied,
    savedMinor: Math.max(0, Math.round(qty * base - amount)),
    nextTier: nextTierCandidate
      ? { min: nextTierCandidate.min, unitPriceMinor: nextTierCandidate.unitPriceMinor, remaining: nextTierCandidate.min - qty }
      : null,
  };
}

export type QuantityValidity =
  | { ok: true }
  | {
      ok: false;
      code: 'quantity_invalid' | 'below_minimum' | 'above_maximum' | 'not_multiple' | 'not_fractional';
      params: Record<string, string | number>;
      suggestion: number;
    };

/** Server-side quantity validation against MOQ, maximum and order multiple rules. */
export function validateQuantity(rule: QuantityRule, rawQuantity: number): QuantityValidity {
  const q = Number(rawQuantity);
  if (!Number.isFinite(q) || q <= 0) {
    return { ok: false, code: 'quantity_invalid', params: { min: rule.min }, suggestion: rule.min };
  }
  if (!rule.allowFractional && !Number.isInteger(q)) {
    const rounded = Math.max(rule.min, Math.round(q));
    return { ok: false, code: 'not_fractional', params: { unit: rule.unitLabel }, suggestion: alignQuantity(rule, rounded) };
  }
  if (q < rule.min) {
    return { ok: false, code: 'below_minimum', params: { min: rule.min, unit: rule.unitLabel }, suggestion: alignQuantity(rule, rule.min) };
  }
  if (rule.max !== null && q > rule.max) {
    return { ok: false, code: 'above_maximum', params: { max: rule.max, unit: rule.unitLabel }, suggestion: alignQuantity(rule, rule.max) };
  }
  if (rule.multiple > 1) {
    const remainder = Math.round((q / rule.multiple) * 1e6) / 1e6;
    if (Math.abs(remainder - Math.round(remainder)) > 1e-6) {
      return {
        ok: false,
        code: 'not_multiple',
        params: { multiple: rule.multiple, unit: rule.unitLabel },
        suggestion: alignQuantity(rule, q),
      };
    }
  }
  return { ok: true };
}

/** Smallest quantity >= target that complies with the rule (min + multiple + max). */
export function alignQuantity(rule: QuantityRule, target: number): number {
  let q = Math.max(rule.min, Number(target) || 0);
  if (rule.multiple > 1) {
    const steps = Math.ceil((q - rule.min) / rule.multiple - 1e-9);
    q = rule.min + steps * rule.multiple;
  }
  if (!rule.allowFractional) q = Math.round(q);
  if (rule.max !== null && q > rule.max) {
    // Step down to the largest valid quantity <= max.
    if (rule.multiple > 1) {
      const downSteps = Math.floor((rule.max - rule.min) / rule.multiple + 1e-9);
      q = rule.min + Math.max(0, downSteps) * rule.multiple;
    } else {
      q = rule.max;
    }
  }
  return Math.round(q * 1000) / 1000;
}

/** Converts minor units between currencies with different exponents. */
export function convertMinor(
  amountMinor: number,
  fromCurrency: string,
  toCurrency: string,
  rate: number,
): number {
  if (!Number.isFinite(rate) || rate <= 0) return NaN;
  const fromExp = currencyExponent(fromCurrency);
  const toExp = currencyExponent(toCurrency);
  return Math.round(Number(amountMinor) * rate * 10 ** (toExp - fromExp));
}

export type RoundingStrategy = 'none' | 'nearest_unit' | 'ending_99';

/** Applies the configured display rounding strategy to a display-currency minor amount. */
export function applyDisplayRounding(amountMinor: number, currency: string, strategy: string | undefined): number {
  /* Zéro reste zéro : « arrondi au ,99 » transformait une livraison nulle en 0,99 sur un
     panier de services, et le paiement refusait ensuite le total. */
  if (amountMinor <= 0) return 0;
  const exp = currencyExponent(currency);
  if (exp === 0 || !strategy || strategy === 'none') return Math.max(0, Math.round(amountMinor));
  const factor = 10 ** exp;
  if (strategy === 'nearest_unit') {
    return Math.max(0, Math.round(amountMinor / factor) * factor);
  }
  if (strategy === 'ending_99') {
    const major = Math.floor(amountMinor / factor);
    const candidate = major * factor + (factor - 1);
    return candidate >= amountMinor ? candidate : (major + 1) * factor + (factor - 1);
  }
  return Math.max(0, Math.round(amountMinor));
}

export interface CouponLike {
  id: string;
  code: string;
  description_en?: string;
  description_fr?: string;
  kind: 'percentage' | 'fixed_amount';
  value: number | string;
  currency: string | null;
  applies_to: 'all' | 'product_types' | 'categories' | 'products';
  product_types: string[];
  category_ids: string[];
  product_ids: string[];
  min_subtotal_minor: number | string;
  max_discount_minor: number | string | null;
  stackable_with_tiers: boolean;
  first_order_only: boolean;
  max_redemptions: number | null;
  max_per_customer: number | null;
  starts_at: string | null;
  ends_at: string | null;
  active: boolean;
  redemption_count?: number | string;
}

export interface CouponLine {
  key: string;
  productId: string;
  productType: ProductType;
  categoryId: string | null;
  /** Subtotal for the line in base minor units, after tier pricing. */
  lineTotalMinor: number;
  /** True when a quantity tier reduced the unit price for this line. */
  tierApplied: boolean;
}

export type CouponResult =
  | { ok: true; discountMinor: number }
  | { ok: false; code: string };

/** Evaluates a coupon deterministically against the current priced lines. Returns base minor discount. */
export function evaluateCoupon(
  coupon: CouponLike,
  lines: CouponLine[],
  context: { baseCurrency: string; now?: Date; customerRedemptions?: number; hasPriorPaidOrder?: boolean },
): CouponResult {
  const now = context.now ?? new Date();
  if (!coupon.active) return { ok: false, code: 'coupon_inactive' };
  if (coupon.starts_at && new Date(coupon.starts_at) > now) return { ok: false, code: 'coupon_not_started' };
  if (coupon.ends_at && new Date(coupon.ends_at) <= now) return { ok: false, code: 'coupon_expired' };
  if (coupon.max_redemptions !== null && Number(coupon.redemption_count ?? 0) >= coupon.max_redemptions) {
    return { ok: false, code: 'coupon_limit_reached' };
  }
  if (coupon.max_per_customer !== null && Number(context.customerRedemptions ?? 0) >= coupon.max_per_customer) {
    return { ok: false, code: 'coupon_per_customer_limit' };
  }
  if (coupon.first_order_only && context.hasPriorPaidOrder) return { ok: false, code: 'coupon_first_order_only' };
  if (coupon.kind === 'fixed_amount' && coupon.currency && coupon.currency.toUpperCase() !== context.baseCurrency.toUpperCase()) {
    return { ok: false, code: 'coupon_currency_mismatch' };
  }

  const eligible = lines.filter((line) => {
    if (coupon.applies_to === 'all') return true;
    if (coupon.applies_to === 'product_types') return coupon.product_types.includes(line.productType);
    if (coupon.applies_to === 'products') return coupon.product_ids.includes(line.productId);
    if (coupon.applies_to === 'categories') return line.categoryId !== null && coupon.category_ids.includes(line.categoryId);
    return false;
  });
  if (!eligible.length) return { ok: false, code: 'coupon_no_eligible_items' };

  const eligibleSubtotal = eligible.reduce((sum, l) => sum + l.lineTotalMinor, 0);
  if (eligibleSubtotal < Number(coupon.min_subtotal_minor ?? 0)) return { ok: false, code: 'coupon_min_subtotal' };

  if (!coupon.stackable_with_tiers && eligible.some((l) => l.tierApplied)) {
    return { ok: false, code: 'coupon_not_stackable_with_tiers' };
  }

  let discount = 0;
  if (coupon.kind === 'percentage') {
    const pct = Math.min(100, Math.max(0, Number(coupon.value)));
    discount = Math.round((eligibleSubtotal * pct) / 100);
  } else {
    discount = Math.round(Number(coupon.value));
  }
  if (coupon.max_discount_minor !== null && coupon.max_discount_minor !== undefined) {
    discount = Math.min(discount, Number(coupon.max_discount_minor));
  }
  discount = Math.max(0, Math.min(discount, eligibleSubtotal));
  if (discount <= 0) return { ok: false, code: 'coupon_no_eligible_items' };
  return { ok: true, discountMinor: discount };
}
