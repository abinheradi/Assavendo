/**
 * Keeps the supplier out of the storefront.
 *
 * A customer who reads « Source vérifiée : CJ Dropshipping · https://… » on a product page can
 * buy the same item cheaper straight from the supplier — which is exactly what an import must
 * not do. Supplier names, marketplace links and CJ/AliExpress mentions are therefore stripped
 * from everything the buyer can read, while staying in `metadata` for the admin.
 */

const SUPPLIER_HOST = /(^|\.)(cjdropshipping\.(com|cn)|aliexpress\.(com|us|ru|fr)|alicdn\.com\/item|taobao\.com|1688\.com|dhgate\.com)/i;

/** Brand names as they appear in supplier copy (French and English listings). */
const BRAND = /\b(cj\s*dropshipping|cjdropshipping|ali\s*express|aliexpress)\b/gi;

/** Any http(s) URL, so a supplier link never survives inside a description. */
const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;

/** CJ SKUs (CJYD373829907GT, CJPF222831502BY…) identify the supplier in one search. */
const SUPPLIER_SKU = /\s*\(?\bCJ[A-Z0-9]{8,}\b\)?/g;

export function isSupplierUrl(url: string): boolean {
  try {
    return SUPPLIER_HOST.test(new URL(url).hostname);
  } catch {
    return SUPPLIER_HOST.test(url);
  }
}

/**
 * Removes supplier links and brand names from a customer-facing text.
 *
 * Marketplace links are dropped entirely (a bare URL in a description is never useful to a
 * buyer), brand names are replaced by the shop's own wording, and the leftover blank lines are
 * collapsed so the description does not end with a hole.
 */
export function stripSupplierIdentity(text: string | null | undefined, shopName = 'Assavendo'): string {
  if (typeof text !== 'string' || !text) return '';
  let out = text.replace(URL_RE, (url) => (isSupplierUrl(url) ? '' : url));
  out = out.replace(BRAND, shopName);
  out = out.replace(SUPPLIER_SKU, '');
  /* « Source vérifiée : Assavendo · » leaves a dangling separator behind. */
  out = out
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+$/gm, '')
    .trim();
  return out;
}

/** Same idea for a specification row, which is a single line of supplier copy. */
export function cleanSpecValue(value: string): string {
  return stripSupplierIdentity(value).replace(/\s+/g, ' ').trim().slice(0, 300);
}
