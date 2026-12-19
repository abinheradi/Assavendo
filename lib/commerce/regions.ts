import { ISO_COUNTRIES } from './iso-countries';

/**
 * "All countries" is stored as a single token instead of 249 codes: it stays valid when the
 * ISO list grows, keeps the admin tables readable, and every reader below treats it as
 * "matches any destination".
 */
export const WORLDWIDE_TOKEN = 'ALL';

/** Words accepted for "the whole world" in the admin fields (FR/EN + a few neighbours). */
const WORLDWIDE_WORDS = new Set([
  'ALL', '*', 'WORLDWIDE', 'WORLD', 'GLOBAL', 'MONDE', 'MONDIAL', 'TOUS', 'TOUT',
  'INTERNATIONAL', 'PLANETE', 'DUNIA', 'WELT', 'MONDO', 'TODO', 'TUM',
]);

/** "FR, BE, ALL" / "all" / "*" / "monde" → ['ALL'] (a worldwide rule supersedes any list). */
export function normalizeCountryCodes(input: string | string[] | null | undefined): string[] {
  const raw = Array.isArray(input) ? input : typeof input === 'string' ? input.split(/[\s,;|/]+/) : [];
  const tokens = raw
    .map((value) => String(value ?? '').trim().toUpperCase())
    .filter(Boolean);
  const worldwide = tokens.some((token) => WORLDWIDE_WORDS.has(token));
  if (worldwide) return [WORLDWIDE_TOKEN];
  return Array.from(new Set(tokens.filter((token) => /^[A-Z]{2}$/.test(token))));
}

/** True when the list means "every destination". */
export function isWorldwide(codes: string[] | null | undefined): boolean {
  return Array.isArray(codes) && codes.some((code) => WORLDWIDE_WORDS.has(String(code).trim().toUpperCase()));
}

/** A zone covers a destination when it is worldwide or lists the code explicitly. */
export function zoneCoversCountry(codes: string[] | null | undefined, countryCode: string | null | undefined): boolean {
  const country = String(countryCode ?? '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) return false;
  if (isWorldwide(codes)) return true;
  return Array.isArray(codes) && codes.some((code) => String(code).trim().toUpperCase() === country);
}

/** Expands a stored list for display / selectors; worldwide becomes the full ISO table. */
export function expandCountryCodes(codes: string[] | null | undefined): string[] {
  if (!Array.isArray(codes)) return [];
  return isWorldwide(codes) ? [...ISO_COUNTRIES] : codes.map((code) => String(code).trim().toUpperCase()).filter(Boolean);
}

/** Human label for admin tables: "Tous les pays" instead of a 249-code list. */
export function describeCountries(codes: string[] | null | undefined, lang: 'fr' | 'en' = 'fr', max = 6): string {
  if (isWorldwide(codes)) return lang === 'fr' ? 'Tous les pays' : 'All countries';
  const list = Array.isArray(codes) ? codes : [];
  if (!list.length) return lang === 'fr' ? 'Aucun pays' : 'No country';
  if (list.length <= max) return list.join(', ');
  return lang === 'fr'
    ? `${list.slice(0, max).join(', ')} +${list.length - max}`
    : `${list.slice(0, max).join(', ')} +${list.length - max}`;
}

/**
 * Picks the rate to apply among the zones covering a destination: an explicit country list
 * always beats a worldwide rule, so a local tariff survives next to "ALL". Returns the
 * competing zones (empty = nothing covers the destination, >1 = genuinely ambiguous).
 */
export function pickZoneForCountry<T extends { country_codes: string[] | null }>(zones: T[], countryCode: string | null | undefined): T[] {
  const candidates = zones.filter((zone) => zoneCoversCountry(zone.country_codes, countryCode));
  const specific = candidates.filter((zone) => !isWorldwide(zone.country_codes));
  return specific.length ? specific : candidates;
}

/** Does this token look like a worldwide keyword (used by form validation)? */
export function isWorldwideWord(token: string): boolean {
  return WORLDWIDE_WORDS.has(String(token ?? '').trim().toUpperCase());
}

/** English/French country name for a code, used by the storefront shipping facts. */
export function countryName(code: string | null | undefined, locale: 'fr' | 'en' = 'fr'): string {
  const iso = String(code ?? '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(iso)) return String(code ?? '');
  try {
    return new Intl.DisplayNames([locale === 'fr' ? 'fr' : 'en'], { type: 'region' }).of(iso) ?? iso;
  } catch {
    return iso;
  }
}
