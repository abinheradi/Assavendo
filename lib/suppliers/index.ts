import { aliexpressMissingEnv, importFromAliexpress } from './aliexpress';
import { cjMissingEnv, importFromCj } from './cj';
import { SupplierImportError, type ImportedProduct, type SupplierConfig, type SupplierKey } from './types';

export * from './types';

export function supplierConfigs(): SupplierConfig[] {
  const aliexpress = aliexpressMissingEnv();
  const cj = cjMissingEnv();
  return [
    {
      key: 'aliexpress',
      label: 'AliExpress (Open Platform)',
      configured: aliexpress.length === 0,
      missing: aliexpress,
    },
    {
      key: 'cj',
      label: 'CJ Dropshipping (API v2)',
      configured: cj.length === 0,
      missing: cj,
    },
  ];
}

/** Detects the supplier from a product link. */
export function detectSupplier(url: string): SupplierKey | null {
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    host = '';
  }
  if (host.includes('aliexpress.')) return 'aliexpress';
  if (host.includes('cjdropshipping.')) return 'cj';
  if (!host) {
    if (/^CJ[A-Za-z0-9]+-[A-Za-z0-9]+/i.test(url)) return 'cj';
    if (/^\d{10,20}$/.test(url.trim())) return 'aliexpress';
  }
  return null;
}

/**
 * Fetches the authoritative product record from the supplier's own API.
 * Nothing here guesses: every field comes from the supplier response.
 */
export async function importSupplierProduct(rawUrl: string): Promise<ImportedProduct> {
  const url = rawUrl.trim();
  if (!url) throw new SupplierImportError('Collez un lien produit AliExpress ou CJ.', 'missing_url');
  const supplier = detectSupplier(url);
  if (!supplier) {
    throw new SupplierImportError(
      'Fournisseur non reconnu : seuls les liens AliExpress et CJ Dropshipping sont pris en charge par les API officielles.',
      'unsupported_supplier',
    );
  }
  return supplier === 'aliexpress' ? importFromAliexpress(url) : importFromCj(url);
}

/**
 * Turns the imported record into the notes block appended to a product description.
 *
 * The supplier's own name and page used to be written here, which invited the buyer to purchase
 * the item cheaper at the source. The record is still traceable: the link and the import date
 * live in `products.metadata` and in the admin product screen, never in the public description.
 */
export function specsToText(product: ImportedProduct, fr: boolean): string {
  const lines: string[] = [];
  /* The specification rows are written to `products.specs` and rendered in the product's own
     « Fiche technique »: repeating them inside the description made every imported listing show
     the same text twice, with a « Détail : » line for each paragraph of the supplier description. */
  if (product.variants.length > 1) {
    lines.push('');
    lines.push(fr ? 'Variantes disponibles :' : 'Available variants:');
    for (const variant of product.variants.slice(0, 20)) lines.push(`• ${variant.name}`);
  }
  return lines.join('\n');
}
