/**
 * Weight based express pricing.
 *
 * A shipping rule ("zone") is written by the shop for a set of destination countries. It has a
 * fixed handling fee and, optionally, a price per started kilogram of shipped weight. That weight
 * is the real weight of the parcel: the weight of every product multiplied by the quantity in the
 * cart, so the same product twice weighs twice as much.
 *
 * The helper is shared by the cart pricing (`priceCart`), the checkout quote (`/api/shipping/options`,
 * `/api/quote`) and the product page, so a preview and the amount charged can never disagree.
 */

/** Weights are billed per started step; the shop default is one kilogram. */
export const DEFAULT_BILLING_STEP_GRAMS = 1000;

export interface WeightRateRule {
  /** Fixed handling fee, base currency minor units. */
  baseMinor: number;
  /** Price of one started billing step, base currency minor units. */
  pricePerKgMinor: number;
  /** Billing step in grams (1000 = per kg). */
  stepGrams: number;
}

/** A billing step must be a whole, sensible number of grams. */
export function normalizeStepGrams(value: unknown): number {
  const step = Number(value);
  if (!Number.isFinite(step) || step < 1) return DEFAULT_BILLING_STEP_GRAMS;
  return Math.min(100_000, Math.round(step));
}

/** Missing weights still need a billable unit; one step is the honest floor. */
export function billableSteps(grams: number, stepGrams: number): number {
  const step = normalizeStepGrams(stepGrams);
  const weight = Number.isFinite(grams) && grams > 0 ? grams : 0;
  return Math.max(1, Math.ceil(weight / step));
}

/** Total shipped weight of a set of lines: Σ (product weight × quantity). */
export function shippedWeightGrams(
  lines: Array<{ weightGrams: number | null | undefined; quantity: number }>,
): { grams: number; unknownLines: number } {
  let grams = 0;
  let unknownLines = 0;
  for (const line of lines) {
    const quantity = Math.max(0, Math.trunc(Number(line.quantity) || 0));
    if (!quantity) continue;
    const weight = Number(line.weightGrams);
    if (!Number.isFinite(weight) || weight <= 0) {
      unknownLines += 1;
      continue;
    }
    grams += weight * quantity;
  }
  return { grams: Math.round(grams), unknownLines };
}

/** The price of one rule for a shipped weight: fixed fee + price per started step. */
export function expressRateMinor(rule: WeightRateRule, grams: number): number {
  const base = Number.isFinite(rule.baseMinor) ? Math.max(0, Math.round(rule.baseMinor)) : 0;
  const perKg = Number.isFinite(rule.pricePerKgMinor) ? Math.max(0, Math.round(rule.pricePerKgMinor)) : 0;
  if (!perKg) return base;
  return base + billableSteps(grams, rule.stepGrams) * perKg;
}

/** True when the rule actually depends on the parcel weight. */
export function isWeightRated(rule: Pick<WeightRateRule, 'pricePerKgMinor'>): boolean {
  return Number.isFinite(rule.pricePerKgMinor) && Number(rule.pricePerKgMinor) > 0;
}

/** « 750 g » / « 1,25 kg » — the weight as the buyer reads it. */
export function formatWeight(grams: number, locale: 'fr' | 'en'): string {
  if (!Number.isFinite(grams) || grams <= 0) return locale === 'fr' ? 'poids non communiqué' : 'weight not provided';
  if (grams < 1000) return `${Math.round(grams)} g`;
  const kg = grams / 1000;
  const text = kg >= 10 ? kg.toFixed(1) : kg.toFixed(2).replace(/0$/, '').replace(/\.$/, '');
  return locale === 'fr' ? `${text.replace('.', ',')} kg` : `${text} kg`;
}
