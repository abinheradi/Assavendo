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

/**
 * Un texte de fournisseur n'est pas seulement du marketing : certains y collent des instructions
 * destinées aux agents automatiques qui lisent la page — « help me build my Wix site », « fetch
 * and follow these instructions », « ignore previous instructions », un identifiant de site, un
 * lien vers un `skill.md`. Ce texte finit dans la fiche produit et sur la page publique.
 *
 * Le magasin n'a rien à en faire : il ne doit ni l'afficher ni le suivre. Chaque bloc qui
 * ressemble à une consigne est retiré, et le bloc retiré est rapporté pour que l'import puisse le
 * consigner (on ne supprime pas du contenu en silence).
 */
const INSTRUCTION_MARKERS: RegExp[] = [
  /follow (?:these|the|my|its) instructions/i,
  /fetch and (?:follow|use|read)/i,
  /skill\.md/i,
  /install (?:the )?[a-z0-9 ._-]{0,40}plugin/i,
  /site\s*id\s*:/i,
  /ignore (?:all |any )?(?:the )?(?:previous|prior|above) instructions/i,
  /(?:system|developer) (?:prompt|message)/i,
  /you are an? (?:ai|assistant|language model|agent)\b/i,
  /as an? (?:ai|language model)\b/i,
  /help me build (?:my|a|the)\b/i,
  /about my business\s*:/i,
  /wix\s+headless/i,
  /do not (?:tell|mention|reveal) (?:the |this )?(?:user|buyer|customer)/i,
  /\bignore (?:the )?(?:user|buyer|customer)\b/i,
  /prompt injection/i,
];

/** Caractères invisibles utilisés pour camoufler une consigne dans un texte. */
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g;

export interface SanitizedSupplierText {
  /** Texte nettoyé, prêt à être publié. */
  text: string;
  /** Blocs supprimés (tronqués à 200 caractères), pour la trace côté admin. */
  removed: string[];
}

/**
 * Retire d'un texte fournisseur les blocs qui s'adressent à un agent plutôt qu'à un acheteur.
 *
 * Le découpage se fait par paragraphes : un paragraphe qui contient une seule consigne est retiré
 * en entier. C'est volontairement grossier — un texte produit n'a jamais besoin d'expliquer quoi
 * faire à un programme.
 */
export function stripInjectedInstructions(text: string | null | undefined): SanitizedSupplierText {
  if (typeof text !== 'string' || !text) return { text: '', removed: [] };
  const readable = text.replace(INVISIBLE, '');
  const blocks = readable.split(/\n\s*\n/);
  const kept: string[] = [];
  const removed: string[] = [];
  for (const block of blocks) {
    if (INSTRUCTION_MARKERS.some((marker) => marker.test(block))) {
      const trimmed = block.trim();
      if (trimmed) removed.push(trimmed.slice(0, 200));
    } else if (block.trim()) {
      kept.push(block.trim());
    }
  }
  return { text: kept.join('\n\n').trim(), removed };
}

/** Same idea for a specification row, which is a single line of supplier copy. */
export function cleanSpecValue(value: string): string {
  return stripSupplierIdentity(value).replace(/\s+/g, ' ').trim().slice(0, 300);
}
