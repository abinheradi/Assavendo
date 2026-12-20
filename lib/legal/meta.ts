/**
 * Lightweight metadata and helpers for the public legal pages.
 * Kept free of the legal document bodies so server routes (checkout consent
 * versioning) can import it without bundling ~330 KB of text.
 */

export type LegalDocId = 'terms' | 'privacy' | 'shipping' | 'returns';

export const LEGAL_DOCS: LegalDocId[] = ['terms', 'privacy', 'shipping', 'returns'];

/** Date of the published legal documents (ISO, UTC). */
export const LEGAL_UPDATED_AT = '2026-12-16';

/** Version identifier stored with each order's consent record (app/api/checkout/route.ts). */
export const LEGAL_VERSION = `legal-${LEGAL_UPDATED_AT}`;

/** Public, canonical storefront URL shown in the legal documents (matches APP_URL in production). */
export const OFFICIAL_SITE = 'https://www.assavendo.store';

/** Verified store operator details (Companies House 17155782), used if the back office fields are empty. */
export const LEGAL_DEFAULTS = {
  legalName: 'AL-HADDAD FOR TRADING AND CONTRACTING LIMITED',
  companyNumber: '17155782',
  registeredAddress: 'Unit 7 Initial Business Centre, Wilson Business Park, Manchester, England, M40 8WN',
  contactEmail: 'contact@assavendo.store',
  registry: 'Companies House',
  country: 'GB',
};

export interface LegalDocContent {
  title: string;
  eyebrow: string;
  summary: string;
  body: string;
}

export interface IdentityRow {
  label: string;
  value: string;
  href?: string;
}

export interface TocEntry {
  id: string;
  number: string;
  label: string;
}

export function isLegalDoc(value: unknown): value is LegalDocId {
  return value === 'terms' || value === 'privacy' || value === 'shipping' || value === 'returns';
}

/** Formats the legal "last updated" date for display, e.g. "16 décembre 2026". */
export function legalUpdatedLabel(locale: 'fr' | 'en'): string {
  const date = new Date(`${LEGAL_UPDATED_AT}T12:00:00Z`);
  if (locale === 'fr') {
    const months = [
      'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
      'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
    ];
    return `${date.getUTCDate()} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
  }
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  return `${date.getUTCDate()} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/**
 * Turns an ALL-CAPS registered address into readable title case while keeping
 * postcode / alphanumeric tokens (M40, 8WN) as filed. Returns the input unchanged
 * when it already contains lower-case letters.
 */
export function readableAddress(raw: string): string {
  const value = raw.trim();
  if (!value || /[a-z]/.test(value)) return value;
  if (!/^[A-Z0-9 ,.&'/-]+$/.test(value)) return value;
  return value
    .split(/\s+/)
    .map((token) => {
      if (/\d/.test(token)) return token;
      if (token.length <= 2 && /^[A-Z]+$/.test(token)) return token;
      return token.charAt(0) + token.slice(1).toLowerCase();
    })
    .join(' ');
}

/**
 * Derives a stable, unique anchor and a display label from a numbered heading
 * such as "1. IDENTITÉ DU VENDEUR" or "14.2 bis. Produits physiques".
 */
export function headingParts(text: string, fallbackIndex: number): TocEntry {
  const trimmed = text.trim();
  const m = /^(\d+(?:\.\d+)?(?:\s+bis)?)\.\s+(.+)$/.exec(trimmed);
  if (m) {
    const id = 'sec-' + m[1].replace(/\s+bis$/i, '-bis').replace(/\./g, '-').replace(/\s+/g, '');
    return { id, number: m[1].replace(/\s+/g, ' '), label: m[2] };
  }
  const slug = trimmed
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return { id: `sec-${slug || fallbackIndex}`, number: '', label: trimmed };
}

/** Extracts the table of contents (all level-2 headings) from a legal document body. */
export function extractToc(body: string): TocEntry[] {
  const entries: TocEntry[] = [];
  for (const line of body.split('\n')) {
    if (line.startsWith('## ')) entries.push(headingParts(line.slice(3), entries.length + 1));
  }
  return entries;
}
