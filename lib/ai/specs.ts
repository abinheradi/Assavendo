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

/** Parses the supplier parameter block (and the summary) into structured values. */
export function extractSpecs(specs: string | null | undefined, summary?: string | null): ExtractedSpecs {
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
  const weight = firstNumber([
    /(?:net\s*weight|netto\s*gewicht|weight|poids(?:\s*net)?|gewicht|peso|重量|重量（g）)\s*[:：]?\s*([\d.,]+)\s*(kg|kgs|g|gr|grams?|grammes?|mg|oz|lbs?|pounds?)\b/i,
    /([\d.,]+)\s*(kg|kgs|g|gr|grams?|grammes?|oz|lbs?|pounds?)\b[^\n]{0,24}?(?:net\s*weight|poids|weight)\b/i,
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
  const dimMatch = text.match(
    /([\d.,]+)\s*(?:x|×|\*|by)\s*([\d.,]+)\s*(?:x|×|\*|by)\s*([\d.,]+)\s*(mm|cm|m|in|inch|inches|″|")?\b/i,
  );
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
  const originMatch = text.match(
    /(?:land\s*van\s*herkomst|country\s*of\s*origin|origin|pays\s*d['’]origine|provenance|herkunftsland|原产地|产地)\s*[:：]?\s*([^\n;,]{2,60})/i,
  );
  const originCountry = countryToIso2(originMatch?.[1] ?? null);

  /* ---- Warranty ---- */
  let warrantyMonths: number | null = null;
  const warrantyMatch = text.match(
    /(?:garantie|warranty|guarantee|garantía)\b[^\n\d]{0,30}(\d{1,2})\s*[- ]?\s*(an|ans|année|années|year|years|jaar|jahre|mois|month|months)?/i,
  );
  if (warrantyMatch) {
    const amount = toNumber(warrantyMatch[1]);
    const unit = (warrantyMatch[2] ?? '').toLowerCase();
    if (amount !== null) {
      const months = /mois|month/.test(unit) ? amount : amount * 12;
      if (months >= 0 && months <= 240) warrantyMonths = round(months);
    }
  }

  /* ---- MOQ / pack ---- */
  const moqMatch = text.match(
    /(?:moq|minimum\s*order\s*(?:quantity)?|min\.?\s*order|commande\s*minimum|quantité\s*minimale)\s*[:：]?\s*([\d.,]+)/i,
  );
  const moqValue = toNumber(moqMatch?.[1] ?? '');
  const moq = moqValue !== null && moqValue >= 1 && moqValue <= 100_000 ? Math.floor(moqValue) : null;

  const packMatch = text.match(/(?:pack\s*of|lot\s*de|paquet\s*de|set\s*of|pack\s*size)\s*[:：]?\s*(\d{1,4})\b/i);
  const packValue = toNumber(packMatch?.[1] ?? '');
  const packSize = packValue !== null && packValue >= 1 && packValue <= 1000 ? Math.floor(packValue) : null;

  /* ---- Compliance ---- */
  const hsMatch = text.match(/(?:hs\s*code|customs\s*code|code\s*sh|taric)\s*[:：]?\s*([\d.\s]{6,16})/i);
  const hsCode = hsMatch ? hsMatch[1].replace(/[^\d]/g, '').slice(0, 12) || null : null;

  const barcodeMatch = text.match(/(?:ean|upc|gtin|barcode|code[-\s]?barre)\s*[:：]?\s*(\d[\d\s]{7,15})/i);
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
