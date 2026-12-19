/**
 * Supplier measurement parsing.
 *
 * Marketplaces expose weight and dimensions in three different ways: dedicated numeric fields
 * (CJ gives grams and millimetres), package DTOs whose unit is undocumented, and free text in
 * the specification list (« Weight: 200g », « Package Size: 167*77*66(mm) »). Only values that
 * carry a unit — or that a documented field states — are trusted here; anything ambiguous is
 * left empty rather than published as a wrong shipping weight.
 */

export interface Measurements {
  weightGrams: number | null;
  lengthMm: number | null;
  widthMm: number | null;
  heightMm: number | null;
}

export const EMPTY_MEASUREMENTS: Measurements = { weightGrams: null, lengthMm: null, widthMm: null, heightMm: null };

const WEIGHT_RE = /(\d+(?:[.,]\d+)?)\s*(kg|kgs|kilogrammes?|kilos?|g|gr|grammes?|grams?|lbs?|pounds?)\b/i;

/** Weight text → grams. `null` when no unit is present (a bare number is not a weight). */
export function parseWeightGrams(raw: string | null | undefined): number | null {
  if (typeof raw !== 'string') return null;
  const match = WEIGHT_RE.exec(raw.replace(/\u00a0/g, ' '));
  if (!match) return null;
  const value = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return null;
  const unit = match[2].toLowerCase();
  let grams = value;
  if (/^k/.test(unit)) grams = value * 1000;
  else if (/^(lb|pound)/.test(unit)) grams = value * 453.592;
  grams = Math.round(grams);
  /* A 40 kg phone stand is a unit error, not a fact. */
  return grams >= 1 && grams <= 60_000 ? grams : null;
}

const DIMENSION_UNITS: Record<string, number> = { mm: 1, millimetre: 1, millimeter: 1, cm: 10, centimetre: 10, centimeter: 10, m: 1000, inch: 25.4, in: 25.4, '"': 25.4 };
const TRIPLE_RE = /(\d+(?:[.,]\d+)?)\s*(?:[x×*]\s*(\d+(?:[.,]\d+)?))\s*(?:[x×*]\s*(\d+(?:[.,]\d+)?))\s*(mm|millim[eè]tres?|centim[eè]tres?|cm|m|inch(?:es)?|in\b|")?/i;

function toMm(value: number, unit: string | undefined, assumeCm: boolean): number {
  if (unit) {
    const factor = DIMENSION_UNITS[unit.toLowerCase().replace(/s$/, '')] ?? (unit.includes('"') ? 25.4 : 1);
    return Math.round(value * factor);
  }
  return Math.round(value * (assumeCm ? 10 : 1));
}

/**
 * Dimensions text → millimetres (length, width, height).
 *
 * When the text carries no unit the convention of the source decides: a bare « 30x45x23 » from a
 * specification sheet is millimetres for CJ and centimetres for AliExpress, which is why the
 * caller says which assumption applies.
 */
export function parseDimensionsMm(raw: string | null | undefined, assumeCm = false): Omit<Measurements, 'weightGrams'> {
  const out = { lengthMm: null as number | null, widthMm: null as number | null, heightMm: null as number | null };
  if (typeof raw !== 'string') return out;
  const match = TRIPLE_RE.exec(raw.replace(/\u00a0/g, ' '));
  if (!match) return out;
  const length = Number(match[1].replace(',', '.'));
  const width = Number(match[2].replace(',', '.'));
  const height = Number(match[3].replace(',', '.'));
  if (![length, width, height].every((value) => Number.isFinite(value) && value > 0)) return out;
  const unit = match[4] ?? undefined;
  out.lengthMm = toMm(length, unit, assumeCm);
  out.widthMm = toMm(width, unit, assumeCm);
  out.heightMm = toMm(height, unit, assumeCm);
  /* Nothing sells with a 4-metre phone case: reject obvious unit mistakes. */
  const biggest = Math.max(out.lengthMm, out.widthMm, out.heightMm);
  if (biggest > 3000) return { lengthMm: null, widthMm: null, heightMm: null };
  return out;
}

/** Weight and dimensions read from the supplier's own specification rows. */
export function measurementsFromSpecs(
  specs: Array<{ label: string; value: string }>,
  options: { assumeCm?: boolean } = {},
): Measurements {
  const result: Measurements = { ...EMPTY_MEASUREMENTS };
  for (const spec of specs) {
    const label = spec.label.toLowerCase();
    const value = spec.value;
    if (result.weightGrams === null && /weight|poids/.test(label)) {
      result.weightGrams = parseWeightGrams(value);
    }
    const looksLikeDimensions = /size|dimension|mesure|measure|package/.test(label);
    if (looksLikeDimensions && result.lengthMm === null) {
      const dims = parseDimensionsMm(value, options.assumeCm ?? false);
      if (dims.lengthMm !== null) Object.assign(result, dims);
    }
  }
  return result;
}

/** Warranty in months, only when the supplier states it explicitly. */
export function parseWarrantyMonths(freeText: string | null | undefined): number | null {
  if (typeof freeText !== 'string' || !freeText) return null;
  const match = /warrant(?:y|ies)[^\d]{0,24}(\d{1,2})\s*(months?|mois|years?|ans?|an)\b/i.exec(freeText);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return null;
  const months = /year|an/i.test(match[2]) ? value * 12 : value;
  return months >= 1 && months <= 120 ? months : null;
}

/** Processing window from a supplier string such as « 3-5 » or « 2~4 days ». */
export function parseDeliveryCycle(raw: string | null | undefined): { min: number; max: number } | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const range = /(\d{1,3})\s*[-~–]\s*(\d{1,3})/.exec(raw);
  if (range) {
    const min = Number(range[1]);
    const max = Number(range[2]);
    if (min >= 0 && max >= min && max <= 120) return { min, max };
    return null;
  }
  const single = /(\d{1,3})/.exec(raw);
  if (single) {
    const days = Number(single[1]);
    if (days >= 0 && days <= 120) return { min: days, max: days };
  }
  return null;
}

/**
 * Weight given as a bare number by a supplier field whose unit the API does not document.
 *
 * AliExpress returns `gross_weight` without a unit and both conventions exist in the wild
 * (0.2 meaning 200 g, or 200 meaning 200 g). Values up to 50 are read as kilograms, above as
 * grams — the only split where both readings stay plausible for the goods we sell.
 */
export function weightFromBareNumber(value: unknown): number | null {
  const numeric = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[^\d.]/g, ''));
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  const grams = numeric <= 50 ? Math.round(numeric * 1000) : Math.round(numeric);
  return grams >= 1 && grams <= 60_000 ? grams : null;
}
