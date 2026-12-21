/**
 * Publication quality gate.
 *
 * The AI importer published products with an empty long description, a single image and no
 * physical parameters, because the only precondition checked was "an active supplier exists".
 * The same rules are now enforced server-side (product create/update) and shown in the admin
 * form, so an incomplete listing can neither be published nor silently reach the storefront.
 */

export interface ProductQualityInput {
  product_type: string;
  title_en?: string | null;
  title_fr?: string | null;
  description_en?: string | null;
  description_fr?: string | null;
  image_url?: string | null;
  gallery?: string[] | null;
  weight_grams?: number | null;
  length_mm?: number | null;
  width_mm?: number | null;
  height_mm?: number | null;
  min_order_quantity?: number | null;
  /** A bundle of physical items ships even though its type is not physical. */
  requires_shipping?: boolean;
  /** Active delivery files. A digital product without one has nothing to deliver. */
  file_count?: number | null;
}

export interface ProductQualityIssue {
  field: string;
  fr: string;
  en: string;
  /** Physical parameters are only required for shipped products. */
  blocking: boolean;
}

const MIN_DESCRIPTION = 240;

function wordCount(value: string | null | undefined): number {
  return String(value ?? '').trim().split(/\s+/).filter(Boolean).length;
}

function images(p: ProductQualityInput): number {
  const gallery = Array.isArray(p.gallery) ? p.gallery.filter((u) => /^https?:\/\//i.test(String(u))) : [];
  const main = p.image_url && /^https?:\/\//i.test(String(p.image_url)) ? 1 : 0;
  return gallery.length + main;
}

export function productQualityIssues(p: ProductQualityInput): ProductQualityIssue[] {
  const issues: ProductQualityIssue[] = [];
  /* Un lot peut contenir des articles physiques : il doit alors fournir poids et dimensions,
     comme un produit expédié, sinon l'étiquette de transport est impossible à produire. */
  const physical = p.product_type === 'physical_dropship' || p.requires_shipping === true;
  const digital = p.product_type.startsWith('digital') && p.requires_shipping !== true;

  if (!String(p.title_fr ?? '').trim()) {
    issues.push({ field: 'title_fr', fr: 'Le titre français est vide.', en: 'The French title is empty.', blocking: true });
  }
  if (String(p.title_fr ?? '').trim() && p.title_fr === p.title_en) {
    issues.push({
      field: 'title_fr',
      fr: 'Le titre français est identique au titre anglais.',
      en: 'The French title is identical to the English title.',
      blocking: false,
    });
  }

  const descEn = String(p.description_en ?? '').trim();
  const descFr = String(p.description_fr ?? '').trim();
  if (!descEn) {
    issues.push({ field: 'description_en', fr: 'La description longue anglaise est vide.', en: 'The long English description is empty.', blocking: true });
  } else if (descEn.length < MIN_DESCRIPTION || wordCount(descEn) < 40) {
    issues.push({
      field: 'description_en',
      fr: `La description anglaise est trop courte (${wordCount(descEn)} mots, 40 minimum).`,
      en: `The English description is too short (${wordCount(descEn)} words, 40 minimum).`,
      blocking: true,
    });
  }
  if (!descFr) {
    issues.push({ field: 'description_fr', fr: 'La description longue française est vide.', en: 'The long French description is empty.', blocking: true });
  } else if (descFr.length < MIN_DESCRIPTION || wordCount(descFr) < 40) {
    issues.push({
      field: 'description_fr',
      fr: `La description française est trop courte (${wordCount(descFr)} mots, 40 minimum).`,
      en: `The French description is too short (${wordCount(descFr)} words, 40 minimum).`,
      blocking: true,
    });
  }
  if (descEn && descFr && descEn === descFr && wordCount(descEn) > 0) {
    issues.push({
      field: 'description_fr',
      fr: 'La description française est la copie de la description anglaise.',
      en: 'The French description is a copy of the English one.',
      blocking: false,
    });
  }

  if (!images(p)) {
    issues.push({ field: 'image_url', fr: 'Aucune image produit.', en: 'No product image.', blocking: true });
  }

  if (digital && !(Number(p.file_count ?? 0) > 0)) {
    issues.push({
      field: 'file_count',
      fr: 'Aucun fichier de téléchargement actif : le client paierait sans rien recevoir.',
      en: 'No active download file: the customer would pay and receive nothing.',
      blocking: true,
    });
  }

  if (physical) {
    if (!p.weight_grams || Number(p.weight_grams) <= 0) {
      issues.push({ field: 'weight_grams', fr: 'Le poids (en grammes) est manquant.', en: 'The weight (grams) is missing.', blocking: true });
    }
    const dims = [p.length_mm, p.width_mm, p.height_mm];
    if (dims.some((v) => !v || Number(v) <= 0)) {
      issues.push({
        field: 'length_mm',
        fr: 'Les dimensions (L × l × H) sont incomplètes.',
        en: 'The dimensions (L × W × H) are incomplete.',
        blocking: false,
      });
    }
    if (!p.min_order_quantity || Number(p.min_order_quantity) <= 0) {
      issues.push({
        field: 'min_order_quantity',
        fr: 'La quantité minimum de commande est manquante.',
        en: 'The minimum order quantity is missing.',
        blocking: false,
      });
    }
  }

  return issues;
}

/** Issues that make publication impossible (empty copy, no image, no weight on a shipped product). */
export function blockingQualityIssues(p: ProductQualityInput): ProductQualityIssue[] {
  return productQualityIssues(p).filter((i) => i.blocking);
}

/** Human-readable refusal message, French first (the admin UI is bilingual). */
export function qualityRefusalMessage(issues: ProductQualityIssue[], locale: 'fr' | 'en' = 'fr'): string {
  const list = issues.map((i) => (locale === 'fr' ? i.fr : i.en)).join(' ');
  return locale === 'fr'
    ? `Publication refusée, la fiche est incomplète. ${list}`
    : `Publication refused, the listing is incomplete. ${list}`;
}
