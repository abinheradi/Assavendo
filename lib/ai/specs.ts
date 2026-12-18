/**
 * Deterministic extraction of supplier parameters.
 *
 * Sourcing pages list the technical parameters as free text ("net weight: 294g",
 * "Dimension: 127*88*65mm", "Garantie (jaar): 1-jaar", "Land van herkomst: Fujian,
 * China"). Models rarely copy those into structured fields — and when the copywriting
 * provider fails the draft falls back to the raw listing, so the parameters must be read
 * from the text itself instead of being lost.
 */

export interface ExtractedSpecs {
  weight_grams: number | null;
  length_mm: number | null;
  width_mm: number | null;
  height_mm: number | null;
  origin_country: string | null;
  warranty_months: number | null;
  moq: number | null;
  pack_size: number | null;
  hs_code: string | null;
  barcode: string | null;
  /** "Name: value" pairs exactly as displayed by the supplier (max 40 entries). */
  attributes: Record<string, string>;
}

const EMPTY: ExtractedSpecs = {
  weight_grams: null,
  length_mm: null,
  width_mm: null,
  height_mm: null,
  origin_country: null,
  warranty_months: null,
  moq: null,
  pack_size: null,
  hs_code: null,
  barcode: null,
  attributes: {},
};

const COUNTRY_CODES: Record<string, string> = {
  china: 'CN', chine: 'CN', cny: 'CN', fujian: 'CN', guangdong: 'CN', shenzhen: 'CN', zhejiang: 'CN', yiwu: 'CN',
  'hong kong': 'HK', taiwan: 'TW', japon: 'JP', japan: 'JP', 'south korea': 'KR', korea: 'KR', coree: 'KR',
  india: 'IN', inde: 'IN', vietnam: 'VN', 'viet nam': 'VN', thailand: 'TH', thailande: 'TH', indonesia: 'ID',
  malaysia: 'MY', singapore: 'SG', turkey: 'TR', turquie: 'TR', 'united states': 'US', usa: 'US', 'etats-unis': 'US',
  'united kingdom': 'GB', uk: 'GB', 'royaume-uni': 'GB', england: 'GB', germany: 'DE', allemagne: 'DE',
  france: 'FR', italy: 'IT', italie: 'IT', spain: 'ES', espagne: 'ES', netherlands: 'NL', 'pays-bas': 'NL',
  poland: 'PL', pologne: 'PL', portugal: 'PT', belgium: 'BE', belgique: 'BE', switzerland: 'CH', suisse: 'CH',
  'united arab emirates': 'AE', emirates: 'AE', dubai: 'AE', uae: 'AE', 'saudi arabia': 'SA', egypt: 'EG',
  egypte: 'EG', morocco: 'MA', maroc: 'MA', 'south africa': 'ZA', 'afrique du sud': 'ZA', kenya: 'KE',
  tanzania: 'TZ', tanzanie: 'TZ', uganda: 'UG', rwanda: 'RW', ethiopia: 'ET', nigeria: 'NG', brazil: 'BR',
  bresil: 'BR', mexico: 'MX', mexique: 'MX', canada: 'CA', australia: 'AU', australie: 'AU', pakistan: 'PK',
  bangladesh: 'BD', sri: 'LK', philippines: 'PH', taiwan2: 'TW',
};

const WEIGHT_UNIT_TO_GRAMS: Record<string, number> = {
  mg: 0.001,
  g: 1,
  gr: 1,
  gram: 1,
  grams: 1,
  gramme: 1,
  grammes: 1,
  kg: 1000,
  kgs: 1000,
  kilo: 1000,
  kilos: 1000,
  kilogram: 1000,
  kilograms: 1000,
  oz: 28.3495,
  ounce: 28.3495,
  ounces: 28.3495,
  lb: 453.592,
  lbs: 453.592,
  pound: 453.592,
  pounds: 453.592,
};

const DIMENSION_UNIT_TO_MM: Record<string, number> = {
  mm: 1,
  millimeter: 1,
  millimetre: 1,
  cm: 10,
  centimeter: 10,
  centimetre: 10,
  m: 1000,
  meter: 1000,
  metre: 1000,
  in: 25.4,
  inch: 25.4,
  inches: 25.4,
};

/** "12,5" / "12.5" / "1 234,5" → 12.5 / 1234.5 */
function toNumber(raw: string): number | null {
  const cleaned = raw.replace(/\s|\u00a0/g, '').replace(/,(?=\d{1,2}$)/, '.');
  const n = Number(cleaned.replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function round(value: number, digits = 0): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function firstNumber(patterns: RegExp[], text: string): { value: number; unit: string } | null {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const value = toNumber(match[1] ?? '');
    if (value === null) continue;
    return { value, unit: (match[2] ?? '').toLowerCase() };
  }
  return null;
}

export function countryToIso2(name: string | null | undefined): string | null {
  const raw = String(name ?? '').trim();
  if (!raw) return null;
  if (/^[A-Za-z]{2}$/.test(raw)) return raw.toUpperCase();
  const parts = raw.toLowerCase().split(/[,/()]/).map((x) => x.trim()).filter(Boolean);
  for (const part of parts.reverse()) {
    if (COUNTRY_CODES[part]) return COUNTRY_CODES[part];
    const words = part.split(/\s+/);
    for (const word of words) {
      if (COUNTRY_CODES[word]) return COUNTRY_CODES[word];
    }
  }
  return null;
}

/** Canonical fields that can be re-labelled per source. */
export const MAPPABLE_FIELDS = [
  'weight_grams',
  'dimensions',
  'origin_country',
  'warranty_months',
  'moq',
  'pack_size',
  'hs_code',
  'barcode',
] as const;

export type ParameterMapping = Record<string, string[] | string>;

const BUILTIN_LABELS: Record<(typeof MAPPABLE_FIELDS)[number], string> = {
  weight_grams: 'net\\s*weight|netto\\s*gewicht|weight|poids(?:\\s*net)?|gewicht|peso|重量',
  dimensions: 'dimension(?:s)?|size|abmessungen|ma(?:ß|ss)e|afmetingen|dimensi[oó]n',
  origin_country: 'land\\s*van\\s*herkomst|country\\s*of\\s*origin|origin|pays\\s*d[’\']origine|provenance|herkunftsland|原产地|产地',
  warranty_months: 'garantie|warranty|guarantee|garantía',
  moq: 'moq|minimum\\s*order(?:\\s*quantity)?|min\\.?\\s*order|commande\\s*minimum|quantité\\s*minimale',
  pack_size: 'pack\\s*of|lot\\s*de|paquet\\s*de|set\\s*of|pack\\s*size',
  hs_code: 'hs\\s*code|customs\\s*code|code\\s*sh|taric',
  barcode: 'ean|upc|gtin|barcode|code[-\\s]?barre',
};

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Alternation of labels for one canonical field: the source-specific labels configured on the
 * supplier come first, then the built-in FR/EN/DE/NL vocabulary.
 */
export function labelPattern(field: (typeof MAPPABLE_FIELDS)[number], mapping?: ParameterMapping): string {
  const raw = mapping?.[field];
  const custom = (Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split('|') : [])
    .map((label) => String(label ?? '').trim())
    .filter((label) => label.length >= 2 && label.length <= 60)
    .slice(0, 12)
    .map((label) => escapeRegex(label).replace(/\s+/g, '\\s*'));
  return [...custom, BUILTIN_LABELS[field]].join('|');
}

/**
 * Parses the supplier parameter block (and the summary) into structured values.
 * `mapping` adapts the reading to the vocabulary of one source (see suppliers.parameter_mapping).
 */
export function extractSpecs(
  specs: string | null | undefined,
  summary?: string | null,
  mapping?: ParameterMapping,
): ExtractedSpecs {
  const source = `${specs ?? ''}\n${summary ?? ''}`.replace(/\\\*/g, ' x ').replace(/\\/g, ' ');
  if (!source.trim()) return { ...EMPTY, attributes: {} };
  const text = source.replace(/\u00a0/g, ' ');

  const attributes: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*([^:：]{2,50})\s*[:：]\s*(.{1,180})$/);
    if (!match) continue;
    const key = match[1].replace(/\s+/g, ' ').trim().slice(0, 50);
    const value = match[2].replace(/\s+/g, ' ').trim().slice(0, 180);
    if (!key || !value) continue;
    if (Object.keys(attributes).length >= 40) break;
    attributes[key] = value;
  }

  /* ---- Weight ---- */
  const weightLabels = labelPattern('weight_grams', mapping);
  const weight = firstNumber([
    new RegExp(`(?:${weightLabels})\\s*[:：]?\\s*([\\d.,]+)\\s*(kg|kgs|g|gr|grams?|grammes?|mg|oz|lbs?|pounds?)\\b`, 'i'),
    new RegExp(`([\\d.,]+)\\s*(kg|kgs|g|gr|grams?|grammes?|oz|lbs?|pounds?)\\b[^\\n]{0,24}?(?:${weightLabels})\\b`, 'i'),
  ], text);
  let weightGrams: number | null = null;
  if (weight) {
    const factor = WEIGHT_UNIT_TO_GRAMS[weight.unit];
    if (factor) {
      const grams = round(weight.value * factor);
      /* Guards against unit mix-ups (a lamp is not 59 g, a cable is not 12 kg). */
      if (grams >= 1 && grams <= 200_000) weightGrams = grams;
    }
  }

  /* ---- Dimensions ---- */
  let dims: [number, number, number] | null = null;
  const dimensionLabels = labelPattern('dimensions', mapping);
  const dimensionPattern = new RegExp(
    `([\\d.,]+)\\s*(?:x|×|\\*|by)\\s*([\\d.,]+)\\s*(?:x|×|\\*|by)\\s*([\\d.,]+)\\s*(mm|cm|m|in|inch|inches|″|")?\\b`,
    'i',
  );
  /* A labelled line wins over a bare "12x8x6cm" found elsewhere in the text. */
  const labelledDimensions = new RegExp(`(?:${dimensionLabels})\\s*[:：]?\\s*([^\\n]{4,60})`, 'i').exec(text);
  const dimMatch = (labelledDimensions ? dimensionPattern.exec(labelledDimensions[1]) : null) ?? dimensionPattern.exec(text);
  if (dimMatch) {
    const unit = (dimMatch[4] ?? 'mm').toLowerCase();
    const factor = DIMENSION_UNIT_TO_MM[unit] ?? 1;
    const a = toNumber(dimMatch[1]);
    const b = toNumber(dimMatch[2]);
    const c = toNumber(dimMatch[3]);
    if (a !== null && b !== null && c !== null) {
      const values = [a * factor, b * factor, c * factor].map((v) => round(v)).sort((x, y) => y - x);
      if (values.every((v) => v >= 1 && v <= 5000)) dims = [values[0], values[1], values[2]];
    }
  }

  /* ---- Origin ---- */
  const originMatch = new RegExp(`(?:${labelPattern('origin_country', mapping)})\\s*[:：]?\\s*([^\\n;,]{2,60})`, 'i').exec(text);
  const originCountry = countryToIso2(originMatch?.[1] ?? null);

  /* ---- Warranty ---- */
  let warrantyMonths: number | null = null;
  const warrantyMatch = new RegExp(
    `(?:${labelPattern('warranty_months', mapping)})\\b[^\\n\\d]{0,30}(\\d{1,2})\\s*[- ]?\\s*(an|ans|année|années|year|years|jaar|jahre|mois|month|months)?`,
    'i',
  ).exec(text);
  if (warrantyMatch) {
    const amount = toNumber(warrantyMatch[1]);
    const unit = (warrantyMatch[2] ?? '').toLowerCase();
    if (amount !== null) {
      const months = /mois|month/.test(unit) ? amount : amount * 12;
      if (months >= 0 && months <= 240) warrantyMonths = round(months);
    }
  }

  /* ---- MOQ / pack ---- */
  const moqMatch = new RegExp(`(?:${labelPattern('moq', mapping)})\\s*[:：]?\\s*([\\d.,]+)`, 'i').exec(text);
  const moqValue = toNumber(moqMatch?.[1] ?? '');
  const moq = moqValue !== null && moqValue >= 1 && moqValue <= 100_000 ? Math.floor(moqValue) : null;

  const packMatch = new RegExp(`(?:${labelPattern('pack_size', mapping)})\\s*[:：]?\\s*(\\d{1,4})\\b`, 'i').exec(text);
  const packValue = toNumber(packMatch?.[1] ?? '');
  const packSize = packValue !== null && packValue >= 1 && packValue <= 1000 ? Math.floor(packValue) : null;

  /* ---- Compliance ---- */
  const hsMatch = new RegExp(`(?:${labelPattern('hs_code', mapping)})\\s*[:：]?\\s*([\\d.\\s]{6,16})`, 'i').exec(text);
  const hsCode = hsMatch ? hsMatch[1].replace(/[^\d]/g, '').slice(0, 12) || null : null;

  const barcodeMatch = new RegExp(`(?:${labelPattern('barcode', mapping)})\\s*[:：]?\\s*(\\d[\\d\\s]{7,15})`, 'i').exec(text);
  const barcode = barcodeMatch ? barcodeMatch[1].replace(/\D/g, '').slice(0, 14) || null : null;

  return {
    weight_grams: weightGrams,
    length_mm: dims ? dims[0] : null,
    width_mm: dims ? dims[1] : null,
    height_mm: dims ? dims[2] : null,
    origin_country: originCountry,
    warranty_months: warrantyMonths,
    moq,
    pack_size: packSize,
    hs_code: hsCode,
    barcode,
    attributes,
  };
}

export interface ExtractedTier {
  min_quantity: number;
  max_quantity: number | null;
  /** Unit price in the supplier currency, as displayed. */
  unit_price: number;
}

const CURRENCY_HINT = '(?:EUR|USD|GBP|TZS|KES|\\u20ac|\\$|\\u00a3)';

/**
 * Reads the volume price ladder published by marketplaces
 * ("1-39 units €12.20 / from 40 units €11.11 / 40+ pcs $11.11").
 * Only ordered, decreasing ladders are returned: a wrong tier directly changes the
 * selling price, so ambiguous text is ignored rather than guessed.
 */
export function extractPriceTiers(specs: string | null | undefined, summary?: string | null): ExtractedTier[] {
  const text = `${specs ?? ''}\n${summary ?? ''}`.replace(/\\\*/g, ' x ').replace(/\u00a0/g, ' ');
  if (!text.trim()) return [];
  const found: ExtractedTier[] = [];

  /* "1-39 units: 12.20 EUR" / "40 – 99 pcs €11.11" */
  const rangePattern = new RegExp(
    `([\\d.,]+)\\s*(?:-|–|—|to|a|à|tot)\\s*([\\d.,]+)\\s*(?:units?|pcs|pieces?|pi[eè]ces?|stuks|sets?)[^\\d\\n]{0,24}?([\\d.,]+)\\s*${CURRENCY_HINT}`,
    'gi',
  );
  /* "from 40 units: 11.11 EUR" / "à partir de 40 pièces : 11,11 €" */
  const openPattern = new RegExp(
    `(?:from|d[eè]s|à partir de|starting at|vanaf)\\s*([\\d.,]+)\\s*(?:units?|pcs|pieces?|pi[eè]ces?|stuks|sets?)[^\\d\\n]{0,24}?([\\d.,]+)\\s*${CURRENCY_HINT}`,
    'gi',
  );
  /* "11.11 EUR for 40 units" */
  const reversePattern = new RegExp(
    `([\\d.,]+)\\s*${CURRENCY_HINT}\\s*(?:each|per unit|par unit[eé]|l'unit[eé])?[^\\d\\n]{0,18}?(?:from|for|d[eè]s|à partir de|pour|vanaf)\\s*([\\d.,]+)\\s*(?:units?|pcs|pieces?|pi[eè]ces?)`,
    'gi',
  );
  /* "40+ pieces: $9.90" (currency before the amount) */
  const qtyFirstCurrencyPattern = new RegExp(
    `([\\d.,]+)\\s*\\+?\\s*(?:units?|pcs|pieces?|pi[eè]ces?|stuks)[^\\d\\n]{0,18}?${CURRENCY_HINT}\\s*([\\d.,]+)`,
    'gi',
  );
  /* "40+ pieces: $9.90" / "40 pièces : 9,90 €" */
  const qtyFirstPattern = new RegExp(
    `([\\d.,]+)\\s*\\+?\\s*(?:units?|pcs|pieces?|pi[eè]ces?|stuks)[^\\d\\n]{0,18}?([\\d.,]+)\\s*${CURRENCY_HINT}`,
    'gi',
  );

  const ranges: ExtractedTier[] = [];
  for (const match of Array.from(text.matchAll(rangePattern))) {
    const min = toNumber(match[1]);
    const max = toNumber(match[2]);
    const price = toNumber(match[3]);
    if (min === null || max === null || price === null) continue;
    if (min < 1 || max < min || min > 100_000) continue;
    ranges.push({ min_quantity: Math.floor(min), max_quantity: Math.floor(max), unit_price: price });
  }
  /* A quantity already covered by an explicit range is not a separate step. */
  const coveredByRange = (min: number) =>
    ranges.some((r) => min >= r.min_quantity && (r.max_quantity === null || min <= r.max_quantity));
  for (const range of ranges) found.push(range);
  for (const match of Array.from(text.matchAll(openPattern))) {
    const min = toNumber(match[1]);
    const price = toNumber(match[2]);
    if (min === null || price === null || min < 1 || min > 100_000) continue;
    found.push({ min_quantity: Math.floor(min), max_quantity: null, unit_price: price });
  }
  for (const match of Array.from(text.matchAll(reversePattern))) {
    const price = toNumber(match[1]);
    const min = toNumber(match[2]);
    if (min === null || price === null || min < 1 || min > 100_000) continue;
    if (coveredByRange(Math.floor(min))) continue;
    found.push({ min_quantity: Math.floor(min), max_quantity: null, unit_price: price });
  }
  for (const match of Array.from(text.matchAll(qtyFirstPattern))) {
    const min = toNumber(match[1]);
    const price = toNumber(match[2]);
    if (min === null || price === null || min < 1 || min > 100_000) continue;
    if (coveredByRange(Math.floor(min))) continue;
    found.push({ min_quantity: Math.floor(min), max_quantity: null, unit_price: price });
  }

  for (const match of Array.from(text.matchAll(qtyFirstCurrencyPattern))) {
    const min = toNumber(match[1]);
    const price = toNumber(match[2]);
    if (min === null || price === null || min < 1 || min > 100_000) continue;
    if (coveredByRange(Math.floor(min))) continue;
    found.push({ min_quantity: Math.floor(min), max_quantity: null, unit_price: price });
  }

  const seen = new Set<number>();
  const ladder = found
    .filter((t) => {
      if (seen.has(t.min_quantity)) return false;
      seen.add(t.min_quantity);
      return true;
    })
    .sort((a, b) => a.min_quantity - b.min_quantity)
    .slice(0, 5);
  /* Each step must be cheaper than the previous one, otherwise the text is not a ladder. */
  for (let i = 1; i < ladder.length; i++) {
    if (ladder[i].unit_price >= ladder[i - 1].unit_price) return [];
  }
  return ladder;
}
